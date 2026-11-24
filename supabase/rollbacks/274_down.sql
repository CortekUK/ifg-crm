-- Rollback for migration 274 (Meta Lead Ads).
--
-- Drops only what 274 created. Contacts, deals, lists, tags and
-- form_submissions created FROM Meta leads are ordinary CRM rows and stay:
-- deleting them here would remove real people the team may already be
-- working. To find them afterwards: contacts tagged "Meta Ads", or
-- form_submissions.form_source = 'meta'.
--
-- Revert the code first (or at least remove META_* env vars), otherwise the
-- webhook keeps receiving leads and fails to store them.

DROP FUNCTION IF EXISTS public.meta_form_counts();
DROP FUNCTION IF EXISTS public.meta_lead_report(TIMESTAMPTZ, TIMESTAMPTZ, BOOLEAN);
DROP TABLE IF EXISTS public.meta_leads;
DROP TABLE IF EXISTS public.meta_lead_forms;
DROP TABLE IF EXISTS public.meta_pages;
