-- Migration 274: Meta Lead Ads come into the CRM.
--
-- Jake (IFG's head of media) runs Instant Form lead ads on Facebook and
-- Instagram. Until now those leads were downloaded from Meta and typed in by
-- hand: 62 contacts with source 'facebook' between 28 Oct and 23 Nov 2026,
-- almost all by one recruiter. This stores every Meta lead as it arrives and
-- hands it to the same processor the website forms use, so contacts, lists,
-- tags, pipelines and automations behave exactly as they do for a form.
--
-- Three tables, all new. Nothing existing is altered:
--
--   meta_pages       Facebook Pages we receive leads from. A page starts in
--                    DRY RUN (is_live = false): its leads are stored and shown
--                    with what they WOULD do, but create no contact, no deal
--                    and send no email. An admin switches a page live. This is
--                    what lets us test against our own page, with Meta's lead
--                    testing tool, on the production CRM without emailing
--                    anyone.
--   meta_lead_forms  Each Instant Form, its questions, which programme it
--                    feeds (summer / gapyear / university, the same ids the
--                    form automations match on) and how its custom questions
--                    map onto CRM fields.
--   meta_leads       Every lead, deduplicated by Meta's lead id, with its
--                    attribution (platform, campaign, ad set, ad, form), its
--                    answers, and the contact / deal / submission it produced.
--
-- Writes come from the webhook and cron with the service role (bypasses RLS).
-- Staff read, as with form_submissions; only admins change anything.
--
-- Undo: supabase/rollbacks/274_down.sql

-- ---------------------------------------------------------------------------
-- Pages
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.meta_pages (
  page_id          TEXT PRIMARY KEY,
  name             TEXT,
  -- false = dry run. New pages are never live until an admin says so.
  is_live          BOOLEAN NOT NULL DEFAULT false,
  subscribed_at    TIMESTAMPTZ,
  last_webhook_at  TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON COLUMN public.meta_pages.is_live IS
  'false = dry run: leads are stored and previewed but create no contact, deal or email.';

-- ---------------------------------------------------------------------------
-- Lead forms
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.meta_lead_forms (
  form_id          TEXT PRIMARY KEY,
  page_id          TEXT REFERENCES public.meta_pages(page_id) ON DELETE SET NULL,
  name             TEXT,
  status           TEXT,
  questions        JSONB NOT NULL DEFAULT '[]'::jsonb,
  -- summer | gapyear | university, or NULL when nobody has said yet.
  programme        TEXT CHECK (programme IS NULL OR programme IN ('summer', 'gapyear', 'university')),
  -- true once an admin picked the programme (an automatic guess stays false).
  programme_confirmed BOOLEAN NOT NULL DEFAULT false,
  -- { "<meta question key>": "<crm field>" }, for custom questions.
  field_map        JSONB NOT NULL DEFAULT '{}'::jsonb,
  -- The cron catch-up only asks Meta for leads newer than this, so a form
  -- found for the first time is NOT backfilled automatically: pulling old
  -- leads is an explicit admin action.
  last_polled_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  synced_at        TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Leads
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.meta_leads (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Meta's lead id. Meta retries webhooks, the cron polls and a CSV can be
  -- imported twice; this is what keeps every one of those to a single lead.
  leadgen_id          TEXT NOT NULL UNIQUE,
  page_id             TEXT,
  form_id             TEXT,
  form_name           TEXT,
  ad_id               TEXT,
  ad_name             TEXT,
  adset_id            TEXT,
  adset_name          TEXT,
  campaign_id         TEXT,
  campaign_name       TEXT,
  platform            TEXT NOT NULL DEFAULT 'unknown'
                      CHECK (platform IN ('facebook', 'instagram', 'messenger', 'audience_network', 'unknown')),
  is_organic          BOOLEAN,
  -- When the person submitted the form (Meta's created_time), so a
  -- backfilled lead sorts and reports on its real date, not import day.
  lead_created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- [{ "name": "email", "values": ["..."] }, ...] exactly as Meta sends it.
  field_data          JSONB,
  -- Copied out of field_data so the table can be searched and shown fast.
  full_name           TEXT,
  email               TEXT,
  phone               TEXT,
  programme           TEXT CHECK (programme IS NULL OR programme IN ('summer', 'gapyear', 'university')),
  -- How the programme was decided: form | campaign | manual
  programme_source    TEXT,
  origin              TEXT NOT NULL DEFAULT 'webhook'
                      CHECK (origin IN ('webhook', 'poll', 'backfill', 'csv', 'test')),
  -- pending          waiting to be fetched / processed
  -- processing       claimed by a worker (reclaimed if stuck)
  -- processed        contact (and deal, if a programme) created
  -- needs_programme  contact created, no deal: nobody can tell the programme
  -- dry_run          page is not live; see dry_run_preview
  -- failed           see error; retried with backoff
  status              TEXT NOT NULL DEFAULT 'pending'
                      CHECK (status IN ('pending', 'processing', 'processed', 'needs_programme', 'dry_run', 'failed')),
  -- Backfilled and imported leads create the deal but start no automation
  -- emails and send no new-lead alert unless the admin chose otherwise: a
  -- welcome sequence arriving weeks after somebody filled in a form, or 143
  -- alerts in a minute, is worse than none.
  quiet               BOOLEAN NOT NULL DEFAULT false,
  error               TEXT,
  attempts            INTEGER NOT NULL DEFAULT 0,
  next_attempt_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  locked_at           TIMESTAMPTZ,
  dry_run_preview     JSONB,
  contact_id          UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  deal_id             UUID REFERENCES public.deals(id) ON DELETE SET NULL,
  form_submission_id  UUID REFERENCES public.form_submissions(id) ON DELETE SET NULL,
  received_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at        TIMESTAMPTZ,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- The list is shown newest first and filtered by programme / campaign /
-- platform; reports group by the same. Sized for thousands of leads a month.
CREATE INDEX IF NOT EXISTS meta_leads_created_idx ON public.meta_leads (lead_created_at DESC);
CREATE INDEX IF NOT EXISTS meta_leads_programme_idx ON public.meta_leads (programme);
CREATE INDEX IF NOT EXISTS meta_leads_campaign_idx ON public.meta_leads (campaign_id);
CREATE INDEX IF NOT EXISTS meta_leads_form_idx ON public.meta_leads (form_id);
CREATE INDEX IF NOT EXISTS meta_leads_email_idx ON public.meta_leads (lower(email));
CREATE INDEX IF NOT EXISTS meta_leads_contact_idx ON public.meta_leads (contact_id);
CREATE INDEX IF NOT EXISTS meta_leads_work_idx
  ON public.meta_leads (next_attempt_at)
  WHERE status IN ('pending', 'processing', 'failed');

-- updated_at upkeep (update_updated_at_column already exists).
DROP TRIGGER IF EXISTS trg_meta_pages_updated_at ON public.meta_pages;
CREATE TRIGGER trg_meta_pages_updated_at BEFORE UPDATE ON public.meta_pages
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
DROP TRIGGER IF EXISTS trg_meta_lead_forms_updated_at ON public.meta_lead_forms;
CREATE TRIGGER trg_meta_lead_forms_updated_at BEFORE UPDATE ON public.meta_lead_forms
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
DROP TRIGGER IF EXISTS trg_meta_leads_updated_at ON public.meta_leads;
CREATE TRIGGER trg_meta_leads_updated_at BEFORE UPDATE ON public.meta_leads
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- ---------------------------------------------------------------------------
-- RLS: staff read, admins write. Players see nothing.
-- ---------------------------------------------------------------------------
ALTER TABLE public.meta_pages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meta_lead_forms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meta_leads ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS meta_pages_select ON public.meta_pages;
CREATE POLICY meta_pages_select ON public.meta_pages
  FOR SELECT TO authenticated USING ((SELECT is_staff()));
DROP POLICY IF EXISTS meta_pages_admin_write ON public.meta_pages;
CREATE POLICY meta_pages_admin_write ON public.meta_pages
  FOR ALL TO authenticated USING ((SELECT is_admin())) WITH CHECK ((SELECT is_admin()));

DROP POLICY IF EXISTS meta_lead_forms_select ON public.meta_lead_forms;
CREATE POLICY meta_lead_forms_select ON public.meta_lead_forms
  FOR SELECT TO authenticated USING ((SELECT is_staff()));
DROP POLICY IF EXISTS meta_lead_forms_admin_write ON public.meta_lead_forms;
CREATE POLICY meta_lead_forms_admin_write ON public.meta_lead_forms
  FOR ALL TO authenticated USING ((SELECT is_admin())) WITH CHECK ((SELECT is_admin()));

DROP POLICY IF EXISTS meta_leads_select ON public.meta_leads;
CREATE POLICY meta_leads_select ON public.meta_leads
  FOR SELECT TO authenticated USING ((SELECT is_staff()));
DROP POLICY IF EXISTS meta_leads_admin_write ON public.meta_leads;
CREATE POLICY meta_leads_admin_write ON public.meta_leads
  FOR ALL TO authenticated USING ((SELECT is_admin())) WITH CHECK ((SELECT is_admin()));

-- ---------------------------------------------------------------------------
-- Reporting: counted in the database so the page stays fast at thousands of
-- leads. SECURITY INVOKER, so the caller's RLS applies.
-- ---------------------------------------------------------------------------
-- Reports leave dry runs out (test leads are not leads); the Leads tab's
-- counts include them so they match the list beneath.
CREATE OR REPLACE FUNCTION public.meta_lead_report(
  p_from TIMESTAMPTZ DEFAULT NULL,
  p_to   TIMESTAMPTZ DEFAULT NULL,
  p_include_dry_run BOOLEAN DEFAULT false
) RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH l AS (
    SELECT *, lead_created_at AS at
    FROM meta_leads
    WHERE (p_include_dry_run OR status <> 'dry_run')
      AND (p_from IS NULL OR lead_created_at >= p_from)
      AND (p_to   IS NULL OR lead_created_at <  p_to)
  )
  SELECT jsonb_build_object(
    'total',            (SELECT count(*) FROM l),
    'processed',        (SELECT count(*) FROM l WHERE status = 'processed'),
    'needs_programme',  (SELECT count(*) FROM l WHERE status = 'needs_programme'),
    'failed',           (SELECT count(*) FROM l WHERE status = 'failed'),
    'pending',          (SELECT count(*) FROM l WHERE status IN ('pending', 'processing')),
    'with_deal',        (SELECT count(*) FROM l WHERE deal_id IS NOT NULL),
    'by_programme', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('programme', programme, 'count', n) ORDER BY n DESC)
      FROM (SELECT programme, count(*) n FROM l GROUP BY programme) s), '[]'::jsonb),
    'by_platform', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('platform', platform, 'count', n) ORDER BY n DESC)
      FROM (SELECT platform, count(*) n FROM l GROUP BY platform) s), '[]'::jsonb),
    'by_day', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('day', d, 'programme', programme, 'count', n) ORDER BY d)
      FROM (SELECT date_trunc('day', at)::date d, programme, count(*) n FROM l GROUP BY 1, 2) s), '[]'::jsonb),
    'by_campaign', COALESCE((
      SELECT jsonb_agg(row_to_json(s)::jsonb ORDER BY s.total DESC)
      FROM (
        SELECT
          campaign_id,
          max(campaign_name) AS campaign_name,
          -- A campaign normally feeds one programme; the most common wins.
          mode() WITHIN GROUP (ORDER BY programme) AS programme,
          count(*) AS total,
          count(*) FILTER (WHERE platform = 'facebook')  AS facebook,
          count(*) FILTER (WHERE platform = 'instagram') AS instagram,
          count(*) FILTER (WHERE platform NOT IN ('facebook', 'instagram')) AS other,
          count(*) FILTER (WHERE deal_id IS NOT NULL) AS with_deal,
          count(*) FILTER (WHERE status IN ('needs_programme', 'failed')) AS needs_attention,
          min(at) AS first_lead_at,
          max(at) AS last_lead_at
        FROM l
        GROUP BY campaign_id
      ) s), '[]'::jsonb)
  );
$$;

GRANT EXECUTE ON FUNCTION public.meta_lead_report(TIMESTAMPTZ, TIMESTAMPTZ, BOOLEAN) TO authenticated;

-- Leads per form, and how many are waiting on a programme or are dry runs,
-- for the Forms tab.
CREATE OR REPLACE FUNCTION public.meta_form_counts()
RETURNS TABLE (form_id TEXT, total BIGINT, waiting BIGINT)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT form_id,
         count(*) AS total,
         count(*) FILTER (WHERE status IN ('needs_programme', 'dry_run')) AS waiting
  FROM meta_leads
  GROUP BY form_id;
$$;

GRANT EXECUTE ON FUNCTION public.meta_form_counts() TO authenticated;
