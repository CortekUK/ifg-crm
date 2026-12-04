import type { SupabaseClient } from '@supabase/supabase-js'
import { processFormSubmission } from '@/lib/forms/process-submission'
import { FORM_LABELS } from '@/lib/forms/forms-config'
import { computeApplicationRouting, findOrCreateList, addContactToLists } from '@/lib/forms/lead-routing'
import { metaConfig } from './config'
import {
  MetaGraphError,
  fetchForm,
  fetchFormLeads,
  fetchLead,
  listPageForms,
  listPages,
  type GraphForm,
  type GraphLead,
} from './graph'
import {
  PLATFORM_LABELS,
  effectiveFieldMap,
  fieldDataToContact,
  guessProgramme,
  leadAgeRange,
  leadDisplayName,
  normalisePlatform,
  NOT_QUALIFIED_PREFIX,
  qualificationProblems,
} from './mapping'
import type { MetaLeadRecord } from './csv'
import type {
  MetaDryRunPreview,
  MetaFieldDatum,
  MetaFormQuestion,
  MetaLeadOrigin,
  MetaProgramme,
} from '@/lib/types/meta'

/**
 * Everything between "Meta told us about a lead" and "the lead is a contact
 * with a deal". The webhook, the cron, the backfill and the CSV import all
 * store leads through here and process them through processLead(), which
 * hands the person to processFormSubmission: the exact path a website form
 * takes. A Meta lead therefore gets the same contact dedup, lists, tags,
 * pipeline deal, round-robin owner and automation as a form lead.
 */

/** Every Meta lead joins this list, alongside the usual routing lists. */
export const META_LIST = 'Meta Leads'
export const META_TAG = 'Meta Ads'

const STALE_LOCK_MS = 10 * 60_000

// ---------------------------------------------------------------------------
// Storing
// ---------------------------------------------------------------------------

export interface WebhookLeadChange {
  leadgen_id: string
  page_id?: string | null
  form_id?: string | null
  ad_id?: string | null
  created_time?: number | null
}

/**
 * Record webhook notifications. Fast on purpose: Meta expects a 200 within a
 * few seconds and retries otherwise. Returns the ids of leads not seen before.
 */
export async function recordWebhookLeads(
  supabase: SupabaseClient,
  changes: WebhookLeadChange[],
): Promise<string[]> {
  if (changes.length === 0) return []
  const now = new Date().toISOString()

  const pageIds = [...new Set(changes.map((c) => c.page_id).filter(Boolean))] as string[]
  if (pageIds.length) {
    // ignoreDuplicates keeps is_live untouched on a page we already know.
    await supabase
      .from('meta_pages')
      .upsert(pageIds.map((page_id) => ({ page_id })), { onConflict: 'page_id', ignoreDuplicates: true })
    await supabase.from('meta_pages').update({ last_webhook_at: now }).in('page_id', pageIds)
  }

  const rows = changes.map((c) => ({
    leadgen_id: String(c.leadgen_id),
    page_id: c.page_id ? String(c.page_id) : null,
    form_id: c.form_id ? String(c.form_id) : null,
    ad_id: c.ad_id ? String(c.ad_id) : null,
    lead_created_at: c.created_time ? new Date(c.created_time * 1000).toISOString() : now,
    origin: 'webhook' as const,
    status: 'pending' as const,
  }))
  const { data, error } = await supabase
    .from('meta_leads')
    .upsert(rows, { onConflict: 'leadgen_id', ignoreDuplicates: true })
    .select('id')
  if (error) throw new Error(`Could not store Meta leads: ${error.message}`)
  return (data ?? []).map((r) => r.id as string)
}

function rowFromGraph(g: GraphLead, pageId: string | null) {
  const createdAt = g.created_time ? toIso(g.created_time) : null
  return {
    // Omitted rather than nulled, so a fetch never wipes the webhook's time.
    ...(createdAt ? { lead_created_at: createdAt } : {}),
    leadgen_id: String(g.id),
    page_id: pageId,
    form_id: g.form_id ?? null,
    ad_id: g.ad_id ?? null,
    ad_name: g.ad_name ?? null,
    adset_id: g.adset_id ?? null,
    adset_name: g.adset_name ?? null,
    campaign_id: g.campaign_id ?? null,
    campaign_name: g.campaign_name ?? null,
    platform: normalisePlatform(g.platform),
    is_organic: typeof g.is_organic === 'boolean' ? g.is_organic : null,
    field_data: g.field_data ?? [],
  }
}

function rowFromRecord(r: MetaLeadRecord) {
  return {
    leadgen_id: r.leadgen_id,
    page_id: r.page_id,
    form_id: r.form_id,
    form_name: r.form_name,
    ad_id: r.ad_id,
    ad_name: r.ad_name,
    adset_id: r.adset_id,
    adset_name: r.adset_name,
    campaign_id: r.campaign_id,
    campaign_name: r.campaign_name,
    platform: r.platform,
    is_organic: r.is_organic,
    lead_created_at: r.created_time ?? new Date().toISOString(),
    field_data: r.field_data,
  }
}

function toIso(t: string): string | null {
  const d = new Date(t.replace(/([+-]\d{2})(\d{2})$/, '$1:$2'))
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

/**
 * Store leads that arrive with their answers already (poll, backfill, CSV).
 * Existing leads are left alone, so re-running any of these is harmless.
 */
export async function storeFullLeads(
  supabase: SupabaseClient,
  leads: { graph?: GraphLead; record?: MetaLeadRecord; pageId?: string | null }[],
  origin: MetaLeadOrigin,
  quiet: boolean,
): Promise<{ inserted: string[]; duplicates: number }> {
  if (leads.length === 0) return { inserted: [], duplicates: 0 }
  const now = new Date().toISOString()
  const rows = leads.map((l) => ({
    // Every row carries the same keys: a multi-row upsert nulls missing ones.
    lead_created_at: now,
    ...(l.graph ? rowFromGraph(l.graph, l.pageId ?? null) : rowFromRecord(l.record!)),
    origin,
    quiet,
    status: 'pending' as const,
  }))
  // Two rows with one id in the same batch would fail the whole upsert.
  const unique = [...new Map(rows.map((r) => [r.leadgen_id, r])).values()]
  const inserted: string[] = []
  for (let i = 0; i < unique.length; i += 200) {
    const { data, error } = await supabase
      .from('meta_leads')
      .upsert(unique.slice(i, i + 200), { onConflict: 'leadgen_id', ignoreDuplicates: true })
      .select('id')
    if (error) throw new Error(`Could not store Meta leads: ${error.message}`)
    inserted.push(...(data ?? []).map((r) => r.id as string))
  }
  return { inserted, duplicates: rows.length - inserted.length }
}

// ---------------------------------------------------------------------------
// Forms
// ---------------------------------------------------------------------------

interface FormRow {
  form_id: string
  page_id: string | null
  name: string | null
  questions: MetaFormQuestion[]
  programme: MetaProgramme | null
  programme_confirmed: boolean
  field_map: Record<string, string>
}

async function upsertGraphForm(supabase: SupabaseClient, f: GraphForm, pageId: string | null) {
  const { data: existing } = await supabase
    .from('meta_lead_forms')
    .select('programme, programme_confirmed')
    .eq('form_id', f.id)
    .maybeSingle()
  const row: Record<string, unknown> = {
    form_id: f.id,
    page_id: pageId,
    name: f.name ?? null,
    status: f.status ?? null,
    questions: f.questions ?? [],
    synced_at: new Date().toISOString(),
  }
  // A confirmed form (including "list only") keeps the admin's choice.
  if (!existing?.programme && !existing?.programme_confirmed) row.programme = guessProgramme(f.name)
  // A form seen for the first time: look back a day on its first poll, so
  // leads it took before the CRM found it are not skipped.
  if (!existing) row.last_polled_at = new Date(Date.now() - 24 * 3600_000).toISOString()
  await supabase.from('meta_lead_forms').upsert(row, { onConflict: 'form_id' })
}

/** The form a lead came from, fetching it from Meta the first time it is seen. */
async function loadForm(
  supabase: SupabaseClient,
  formId: string | null,
  pageId: string | null,
  fallbackName: string | null,
): Promise<FormRow | null> {
  if (!formId) return null
  const { data } = await supabase.from('meta_lead_forms').select('*').eq('form_id', formId).maybeSingle()
  if (data) {
    if (!data.name && fallbackName) {
      await supabase.from('meta_lead_forms').update({ name: fallbackName }).eq('form_id', formId)
      data.name = fallbackName
    }
    return data as FormRow
  }

  if (pageId) {
    await supabase.from('meta_pages').upsert({ page_id: pageId }, { onConflict: 'page_id', ignoreDuplicates: true })
  }
  let created = false
  if (metaConfig().accessToken) {
    try {
      await upsertGraphForm(supabase, await fetchForm(formId, pageId), pageId)
      created = true
    } catch (err) {
      console.error('meta: form fetch failed', formId, err)
    }
  }
  if (!created) {
    // No API access yet (e.g. a CSV import). Keep what we know so the Forms
    // tab can still map it to a programme.
    await supabase.from('meta_lead_forms').upsert(
      { form_id: formId, page_id: pageId, name: fallbackName, programme: guessProgramme(fallbackName) },
      { onConflict: 'form_id', ignoreDuplicates: true },
    )
  }
  const { data: after } = await supabase.from('meta_lead_forms').select('*').eq('form_id', formId).maybeSingle()
  return (after as FormRow) ?? null
}

// ---------------------------------------------------------------------------
// Processing
// ---------------------------------------------------------------------------

interface LeadRow {
  id: string
  leadgen_id: string
  page_id: string | null
  form_id: string | null
  form_name: string | null
  ad_name: string | null
  adset_name: string | null
  campaign_id: string | null
  campaign_name: string | null
  platform: string
  field_data: MetaFieldDatum[] | null
  programme: MetaProgramme | null
  programme_source: string | null
  origin: MetaLeadOrigin
  status: string
  quiet: boolean
  attempts: number
  lead_created_at: string | null
}

function backoff(attempts: number, permanent: boolean): string {
  // Access problems clear when someone fixes the access, not in a minute, so
  // they retry every few hours rather than hammering Meta.
  const minutes = permanent ? 360 : Math.min(2 ** Math.max(0, attempts - 1), 360)
  return new Date(Date.now() + minutes * 60_000).toISOString()
}

const NEVER = '9999-12-31T00:00:00Z'

async function fail(supabase: SupabaseClient, lead: LeadRow, error: string, retryAt: string) {
  await supabase
    .from('meta_leads')
    .update({ status: 'failed', error, next_attempt_at: retryAt, locked_at: null })
    .eq('id', lead.id)
}

export interface ProcessLeadOptions {
  /** Process for real even if the page is in dry run (admin action). */
  forceLive?: boolean
  /** Statuses this call may pick the lead up from. */
  from?: string[]
  /** Create the deal even if the lead misses the deal criteria (admin action). */
  ignoreQualification?: boolean
}

/**
 * Process one lead. Claims it first (an atomic status change), so the
 * webhook's background run and the cron can never both create its deal.
 */
export async function processLead(
  supabase: SupabaseClient,
  leadId: string,
  opts: ProcessLeadOptions = {},
): Promise<{ ok: boolean; status?: string; error?: string }> {
  const from = opts.from ?? ['pending', 'failed']
  const { data: claimed } = await supabase
    .from('meta_leads')
    .update({ status: 'processing', locked_at: new Date().toISOString() })
    .eq('id', leadId)
    .in('status', from)
    .select('*')
    .maybeSingle()
  if (!claimed) return { ok: false, error: 'Lead is not in a state that can be processed now' }
  const lead = claimed as LeadRow
  await supabase.from('meta_leads').update({ attempts: lead.attempts + 1 }).eq('id', lead.id)
  lead.attempts += 1

  try {
    // 1. The answers. A webhook only carries the id.
    if (!lead.field_data) {
      if (!metaConfig().accessToken) {
        await fail(supabase, lead, 'META_ACCESS_TOKEN is not set, so the lead cannot be read from Meta yet.', backoff(lead.attempts, true))
        return { ok: false, error: 'No access token' }
      }
      try {
        const g = await fetchLead(lead.leadgen_id, lead.page_id)
        const patch = rowFromGraph(g, lead.page_id)
        await supabase.from('meta_leads').update(patch).eq('id', lead.id)
        Object.assign(lead, patch)
      } catch (err) {
        const e = err instanceof MetaGraphError ? err : null
        const msg = err instanceof Error ? err.message : String(err)
        await fail(supabase, lead, msg, backoff(lead.attempts, !(e?.transient ?? true)))
        return { ok: false, error: msg }
      }
    }

    // 2. Its form, programme and field mapping.
    const form = await loadForm(supabase, lead.form_id, lead.page_id, lead.form_name)
    if (form?.name && form.name !== lead.form_name) {
      lead.form_name = form.name
      await supabase.from('meta_leads').update({ form_name: form.name }).eq('id', lead.id)
    }
    // Who decides the programme, strongest first: a choice made on this lead,
    // a programme confirmed on its form, an explicit "decide later" from the
    // CSV import, then guesses from the form and campaign names.
    let programme: MetaProgramme | null = null
    let programmeSource: string | null = null
    if (lead.programme_source === 'manual' && lead.programme) {
      programme = lead.programme
      programmeSource = 'manual'
    } else if (form?.programme && form.programme_confirmed) {
      programme = form.programme
      programmeSource = 'form'
    } else if (form && form.programme_confirmed && !form.programme) {
      // "List only" form: contact and list, no pipeline.
      programmeSource = 'list'
    } else if (lead.programme_source === 'hold') {
      programmeSource = 'hold'
    } else if (form?.programme) {
      programme = form.programme
      programmeSource = 'form'
    } else {
      programme = guessProgramme(lead.form_name, lead.campaign_name, lead.adset_name, lead.ad_name)
      programmeSource = programme ? 'campaign' : null
    }

    const fieldData = lead.field_data ?? []
    const fieldMap = effectiveFieldMap(
      form?.questions ?? [],
      form?.field_map as never,
      fieldData.map((d) => d.name),
    )
    const contact = fieldDataToContact(fieldData, fieldMap)
    await supabase
      .from('meta_leads')
      .update({
        programme,
        programme_source: programmeSource,
        full_name: leadDisplayName(contact),
        email: contact.email,
        phone: contact.phone,
      })
      .eq('id', lead.id)

    if (!contact.email) {
      await fail(supabase, lead, 'This lead has no email address, so it cannot become a contact. Its answers are kept here.', NEVER)
      return { ok: false, error: 'No email' }
    }

    // Only a lead that meets IFG's criteria gets a deal; the rest stay contacts.
    const notQualified = programme && !opts.ignoreQualification
      ? qualificationProblems(
          contact,
          leadAgeRange(fieldData, fieldMap, contact, new Date(lead.lead_created_at ?? Date.now())),
          programme,
        )
      : []

    // 3. Dry run: show what would happen, touch nothing.
    // A CSV import is an explicit admin action, so it is live; a dry-run
    // import ('test') never is, whatever its page.
    let live = opts.forceLive || lead.origin === 'csv'
    if (!live && lead.page_id && lead.origin !== 'test') {
      const { data: page } = await supabase.from('meta_pages').select('is_live').eq('page_id', lead.page_id).maybeSingle()
      live = !!page?.is_live
    }
    if (!live) {
      const preview = await buildPreview(supabase, contact, programme, programmeSource, lead.platform, formListName(programmeSource, form), notQualified)
      await supabase
        .from('meta_leads')
        .update({ status: 'dry_run', dry_run_preview: preview, error: null, locked_at: null, processed_at: new Date().toISOString() })
        .eq('id', lead.id)
      return { ok: true, status: 'dry_run' }
    }

    // 4. For real: the same processor as a website form.
    const platform = normalisePlatform(lead.platform)
    const result = await processFormSubmission({
      formId: programme ?? 'meta',
      formName: programme ? FORM_LABELS[programme] : 'Meta lead',
      formSource: 'meta',
      contact,
      rawPayload: {
        leadgen_id: lead.leadgen_id,
        platform,
        page_id: lead.page_id,
        form_id: lead.form_id,
        form_name: lead.form_name,
        campaign_id: lead.campaign_id,
        campaign_name: lead.campaign_name,
        adset_name: lead.adset_name,
        ad_name: lead.ad_name,
        field_data: fieldData,
        // Shown by the Form Submissions table's name search.
        firstName: contact.first_name,
        lastName: contact.last_name,
        email: contact.email,
      },
      contactSource: platform === 'instagram' ? 'instagram' : 'facebook',
      tags: [
        { name: META_TAG, category: 'source' },
        ...(platform === 'facebook' || platform === 'instagram'
          ? [{ name: PLATFORM_LABELS[platform], category: 'source' }]
          : []),
      ],
      quiet: lead.quiet,
      skipDeal: notQualified.length > 0,
      supabase,
    })

    if (!result.ok || !result.contactId) {
      await fail(supabase, lead, result.error ?? 'Processing failed', backoff(lead.attempts, false))
      return { ok: false, error: result.error }
    }

    await findOrCreateList(supabase, META_LIST, 'Leads from Meta lead ads (Facebook and Instagram)')
    const lists = [META_LIST]
    const formList = formListName(programmeSource, form)
    if (formList) {
      await findOrCreateList(supabase, formList, `Leads from the Meta lead form "${formList}"`)
      lists.push(formList)
    }
    await addContactToLists(supabase, result.contactId, lists)

    const status = programme || formList ? 'processed' : 'needs_programme'
    await supabase
      .from('meta_leads')
      .update({
        status,
        contact_id: result.contactId,
        deal_id: result.dealId ?? null,
        form_submission_id: result.submissionId ?? null,
        error: notQualified.length
          ? `${NOT_QUALIFIED_PREFIX}${notQualified.join(', ')}.`
          : programme && !result.dealId
            ? 'No active form automation matches this programme, so no deal was created.'
            : null,
        dry_run_preview: null,
        locked_at: null,
        processed_at: new Date().toISOString(),
      })
      .eq('id', lead.id)
    return { ok: true, status }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    await fail(supabase, lead, msg, backoff(lead.attempts, false))
    return { ok: false, error: msg }
  }
}

/** The automation (and so the pipeline) a programme's leads go to. */
async function automationFor(supabase: SupabaseClient, programme: MetaProgramme | null) {
  if (!programme) return null
  const { data } = await supabase
    .from('automations')
    .select('id, name, pipeline_id, automation_type, config, pipeline:pipelines(name)')
    .eq('is_active', true)
    .eq('trigger_type', 'form_submission')
  for (const a of data ?? []) {
    const cfg = (a.config ?? {}) as { form_ids?: string[]; form_id?: string }
    const ids = cfg.form_ids?.length ? cfg.form_ids : cfg.form_id ? [cfg.form_id] : []
    if (ids.includes(programme) && a.pipeline_id && a.automation_type !== 'list_assignment') {
      const pipeline = Array.isArray(a.pipeline) ? a.pipeline[0] : a.pipeline
      return { pipelineId: a.pipeline_id as string, pipelineName: (pipeline as { name?: string } | null)?.name ?? a.name }
    }
  }
  return null
}

async function buildPreview(
  supabase: SupabaseClient,
  contact: ReturnType<typeof fieldDataToContact>,
  programme: MetaProgramme | null,
  programmeSource: string | null,
  platform: string,
  formList: string | null = null,
  notQualified: string[] = [],
): Promise<MetaDryRunPreview> {
  const { data: existing } = await supabase
    .from('contacts')
    .select('id')
    .eq('email', contact.email!)
    .maybeSingle()
  const target = await automationFor(supabase, programme)
  let existingDeal = false
  if (existing && target) {
    const { data: d } = await supabase
      .from('deals')
      .select('id')
      .eq('contact_id', existing.id)
      .eq('pipeline_id', target.pipelineId)
      .limit(1)
    existingDeal = (d ?? []).length > 0
  }
  const gender = contact.gender === 'male' || contact.gender === 'female' ? contact.gender : null
  const year = parseInt(String(contact.graduation_year || contact.expected_year_of_entry || '').replace(/\D/g, ''), 10)
  const routing = computeApplicationRouting({
    formId: programme ?? 'meta',
    gender,
    graduationYear: year >= 1900 && year <= 2100 ? year : null,
    state: contact.state,
    position: contact.position,
  })
  const p = normalisePlatform(platform)
  return {
    contact: { ...contact } as Record<string, string | null>,
    programme,
    programme_source: programmeSource,
    pipeline: target?.pipelineName ?? null,
    existing_contact: !!existing,
    existing_deal_in_pipeline: existingDeal,
    would_create_deal: !!target && !existingDeal && notQualified.length === 0,
    not_qualified: notQualified,
    tags: [META_TAG, ...(p === 'facebook' || p === 'instagram' ? [PLATFORM_LABELS[p]] : []), ...routing.tags.map((t) => t.name)],
    lists: [
      META_LIST,
      ...(formList ? [formList] : []),
      ...routing.lists,
      ...(target ? [`${target.pipelineName} (pipeline list)`] : []),
    ],
  }
}

/** The list a "list only" form's leads go to: the form's own name. */
function formListName(programmeSource: string | null, form: FormRow | null): string | null {
  if (programmeSource !== 'list') return null
  return form?.name?.trim() || null
}

/**
 * Work through due leads until the time budget runs out. Used by the cron,
 * the webhook's background step and the import progress loop.
 */
export async function processDueLeads(
  supabase: SupabaseClient,
  opts: { budgetMs: number; limit?: number; ids?: string[] },
): Promise<{ processed: number; failed: number; remaining: number }> {
  const started = Date.now()
  // Reclaim leads a crashed run left mid-way.
  await supabase
    .from('meta_leads')
    .update({ status: 'pending', locked_at: null })
    .eq('status', 'processing')
    .lt('locked_at', new Date(Date.now() - STALE_LOCK_MS).toISOString())

  let q = supabase
    .from('meta_leads')
    .select('id')
    .in('status', ['pending', 'failed'])
    .lte('next_attempt_at', new Date().toISOString())
    .order('next_attempt_at', { ascending: true })
    .limit(opts.limit ?? 200)
  if (opts.ids?.length) q = q.in('id', opts.ids)
  const { data } = await q

  let processed = 0
  let failed = 0
  for (const row of data ?? []) {
    if (Date.now() - started > opts.budgetMs) break
    const r = await processLead(supabase, row.id as string)
    if (r.ok) processed++
    else failed++
  }

  const { count } = await supabase
    .from('meta_leads')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'pending')
    .lte('next_attempt_at', new Date().toISOString())
  return { processed, failed, remaining: count ?? 0 }
}

// ---------------------------------------------------------------------------
// Talking to Meta in bulk
// ---------------------------------------------------------------------------

/**
 * Catch-up: ask Meta for leads on every known form since we last asked.
 * Webhooks get missed (a deploy, an outage, Meta itself); this is what makes
 * a missed one arrive a few minutes late rather than never.
 */
export async function pollRecentLeads(
  supabase: SupabaseClient,
  budgetMs: number,
): Promise<{ forms: number; stored: number; errors: string[] }> {
  if (!metaConfig().accessToken) return { forms: 0, stored: 0, errors: [] }
  const started = Date.now()
  const { data: forms } = await supabase
    .from('meta_lead_forms')
    .select('form_id, page_id, last_polled_at')
    .not('page_id', 'is', null)
    .order('last_polled_at', { ascending: true })
  let stored = 0
  let done = 0
  const errors: string[] = []
  for (const f of forms ?? []) {
    if (Date.now() - started > budgetMs) break
    const runStartedAt = new Date().toISOString()
    // Five minutes of overlap: a lead created as we last polled is not lost.
    const since = Math.floor(new Date(f.last_polled_at).getTime() / 1000) - 300
    try {
      let after: string | undefined
      for (let page = 0; page < 5; page++) {
        const r = await fetchFormLeads(f.form_id, f.page_id, { sinceUnix: since, after })
        const res = await storeFullLeads(
          supabase,
          r.leads.map((graph) => ({ graph, pageId: f.page_id })),
          'poll',
          false,
        )
        stored += res.inserted.length
        if (!r.next) break
        after = r.next
      }
      await supabase.from('meta_lead_forms').update({ last_polled_at: runStartedAt }).eq('form_id', f.form_id)
      done++
    } catch (err) {
      errors.push(`${f.form_id}: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
  return { forms: done, stored, errors }
}

/**
 * Pull a form's past leads (Meta keeps them available for a limited time).
 * Resumable: returns a cursor when the time budget ran out first.
 */
export async function backfillForm(
  supabase: SupabaseClient,
  formId: string,
  opts: { quiet: boolean; after?: string | null; budgetMs: number },
): Promise<{ fetched: number; stored: number; duplicates: number; next: string | null }> {
  const started = Date.now()
  const { data: form } = await supabase.from('meta_lead_forms').select('page_id').eq('form_id', formId).maybeSingle()
  const pageId = (form?.page_id as string | null) ?? null
  let after = opts.after ?? undefined
  let fetched = 0
  let stored = 0
  let duplicates = 0
  for (;;) {
    const r = await fetchFormLeads(formId, pageId, { after })
    fetched += r.leads.length
    const res = await storeFullLeads(supabase, r.leads.map((graph) => ({ graph, pageId })), 'backfill', opts.quiet)
    stored += res.inserted.length
    duplicates += res.duplicates
    if (!r.next) return { fetched, stored, duplicates, next: null }
    after = r.next
    if (Date.now() - started > opts.budgetMs) return { fetched, stored, duplicates, next: after }
  }
}

/** Discover the token's Pages and their lead forms. */
export async function syncPagesAndForms(
  supabase: SupabaseClient,
): Promise<{ pages: number; forms: number; errors: string[] }> {
  const pages = await listPages()
  const errors: string[] = []
  let forms = 0
  for (const p of pages) {
    await supabase.from('meta_pages').upsert({ page_id: p.id }, { onConflict: 'page_id', ignoreDuplicates: true })
    await supabase.from('meta_pages').update({ name: p.name ?? null }).eq('page_id', p.id)
    try {
      const list = await listPageForms(p.id)
      for (const f of list) await upsertGraphForm(supabase, f, p.id)
      forms += list.length
    } catch (err) {
      errors.push(`${p.name ?? p.id}: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
  return { pages: pages.length, forms, errors }
}

/** Store a CSV export and return the new lead ids for processing. */
export async function importRecords(
  supabase: SupabaseClient,
  records: MetaLeadRecord[],
  opts: { quiet: boolean; dryRun?: boolean; formProgrammes: Record<string, MetaProgramme | null> },
): Promise<{ inserted: string[]; duplicates: number }> {
  // The programme chosen per form in the import dialog is a confirmed choice.
  for (const [formKey, programme] of Object.entries(opts.formProgrammes)) {
    if (!programme) continue
    const sample = records.find((r) => (r.form_id ?? `name:${r.form_name}`) === formKey)
    if (!sample?.form_id) continue
    await supabase.from('meta_lead_forms').upsert(
      { form_id: sample.form_id, name: sample.form_name, programme, programme_confirmed: true },
      { onConflict: 'form_id' },
    )
  }
  const res = await storeFullLeads(
    supabase,
    records.map((record) => ({ record })),
    opts.dryRun ? 'test' : 'csv',
    opts.quiet,
  )

  // Importing for real a file that was first imported as a dry run: the
  // leads already exist (as dry runs), so promote them rather than skip them.
  if (!opts.dryRun && res.duplicates > 0) {
    const ids = records.map((r) => r.leadgen_id)
    for (let i = 0; i < ids.length; i += 200) {
      const { data } = await supabase
        .from('meta_leads')
        .update({ origin: 'csv', status: 'pending', quiet: opts.quiet, next_attempt_at: new Date().toISOString() })
        .in('leadgen_id', ids.slice(i, i + 200))
        .eq('origin', 'test')
        .eq('status', 'dry_run')
        .select('id')
      const promoted = (data ?? []).map((r) => r.id as string)
      res.inserted.push(...promoted)
      res.duplicates -= promoted.length
    }
  }

  // Apply the dialog's choice to each new lead: a programme is a decision made
  // by hand, and "decide later" must not be overridden by a name guess.
  const byKey = new Map<string, string[]>()
  for (const r of records) {
    const key = r.form_id ?? `name:${r.form_name}`
    if (!(key in opts.formProgrammes)) continue
    byKey.set(key, [...(byKey.get(key) ?? []), r.leadgen_id])
  }
  for (const [key, ids] of byKey) {
    const programme = opts.formProgrammes[key]
    for (let i = 0; i < ids.length; i += 200) {
      await supabase
        .from('meta_leads')
        .update(programme ? { programme, programme_source: 'manual' } : { programme: null, programme_source: 'hold' })
        .in('leadgen_id', ids.slice(i, i + 200))
        .eq('status', 'pending')
    }
  }
  return res
}
