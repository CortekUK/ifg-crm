'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import { NOT_QUALIFIED_PREFIX } from '@/lib/meta/mapping'
import type {
  MetaConnectionStatus,
  MetaCrmField,
  MetaLead,
  MetaLeadFilters,
  MetaLeadForm,
  MetaProgramme,
  MetaReport,
} from '@/lib/types/meta'

const LEAD_SELECT = `
  *,
  deal:deals(
    id,
    pipeline_id,
    deal_owner:profiles!deals_deal_owner_id_fkey(id, full_name),
    pipeline:pipelines(id, name)
  )
`

/** PostgREST or() syntax breaks on commas and brackets; drop them. */
function safeTerm(s: string) {
  return s.replace(/[,()*%\\]/g, ' ').trim()
}

/** One server-side page of Meta leads, with the total for pagination. */
export function useMetaLeads(filters: MetaLeadFilters) {
  return useQuery({
    queryKey: ['meta-leads', filters],
    placeholderData: (prev) => prev,
    queryFn: async () => {
      const supabase = createClient()
      const page = filters.page ?? 1
      const size = filters.pageSize ?? 25
      let q = supabase
        .from('meta_leads')
        .select(LEAD_SELECT, { count: 'exact' })
        .order('lead_created_at', { ascending: false })
        .range((page - 1) * size, page * size - 1)

      if (filters.programme === 'unassigned') q = q.is('programme', null)
      else if (filters.programme && filters.programme !== 'all') q = q.eq('programme', filters.programme)
      if (filters.platform && filters.platform !== 'all') q = q.eq('platform', filters.platform)
      if (filters.status === 'attention') q = q.in('status', ['needs_programme', 'failed'])
      else if (filters.status === 'not_qualified') {
        q = q.eq('status', 'processed').is('deal_id', null).like('error', `${NOT_QUALIFIED_PREFIX}%`)
      }
      else if (filters.status && filters.status !== 'all') q = q.eq('status', filters.status)
      if (filters.campaignId && filters.campaignId !== 'all') {
        q = filters.campaignId === 'none' ? q.is('campaign_id', null) : q.eq('campaign_id', filters.campaignId)
      }
      if (filters.formId && filters.formId !== 'all') q = q.eq('form_id', filters.formId)
      if (filters.dateFrom) q = q.gte('lead_created_at', filters.dateFrom)
      if (filters.dateTo) q = q.lt('lead_created_at', filters.dateTo)
      const term = safeTerm(filters.search ?? '')
      if (term) q = q.or(`full_name.ilike.%${term}%,email.ilike.%${term}%,phone.ilike.%${term}%`)

      const { data, error, count } = await q
      if (error) throw error
      return { leads: (data ?? []) as MetaLead[], total: count ?? 0 }
    },
  })
}

export function useMetaLead(id: string | null) {
  return useQuery({
    queryKey: ['meta-lead', id],
    enabled: !!id,
    queryFn: async () => {
      const supabase = createClient()
      const { data, error } = await supabase.from('meta_leads').select(LEAD_SELECT).eq('id', id!).single()
      if (error) throw error
      return data as MetaLead
    },
  })
}

export function useMetaReport(
  range: { from?: string | null; to?: string | null; includeDryRun?: boolean } = {},
) {
  return useQuery({
    queryKey: ['meta-report', range.from ?? null, range.to ?? null, !!range.includeDryRun],
    queryFn: async () => {
      const supabase = createClient()
      const { data, error } = await supabase.rpc('meta_lead_report', {
        p_from: range.from ?? null,
        p_to: range.to ?? null,
        p_include_dry_run: !!range.includeDryRun,
      })
      if (error) throw error
      return data as MetaReport
    },
  })
}

export function useMetaForms() {
  return useQuery({
    queryKey: ['meta-forms'],
    queryFn: async () => {
      const supabase = createClient()
      const { data, error } = await supabase
        .from('meta_lead_forms')
        .select('*')
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as MetaLeadForm[]
    },
  })
}

/** Lead counts per form, for the Forms tab. */
export function useMetaFormCounts() {
  return useQuery({
    queryKey: ['meta-form-counts'],
    queryFn: async () => {
      const supabase = createClient()
      const { data, error } = await supabase.rpc('meta_form_counts')
      if (error) throw error
      const out: Record<string, { total: number; waiting: number }> = {}
      for (const r of (data ?? []) as { form_id: string | null; total: number; waiting: number }[]) {
        out[r.form_id ?? 'none'] = { total: Number(r.total), waiting: Number(r.waiting) }
      }
      return out
    },
  })
}

export function useMetaStatus(enabled = true) {
  return useQuery({
    queryKey: ['meta-status'],
    enabled,
    queryFn: async () => {
      const res = await fetch('/api/meta/status', { cache: 'no-store' })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Could not load Meta status')
      return (await res.json()) as MetaConnectionStatus
    },
  })
}

async function post<T>(url: string, body: unknown, method = 'POST'): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json.error ?? `Request failed (${res.status})`)
  return json as T
}

function useInvalidateMeta() {
  const qc = useQueryClient()
  return () => {
    for (const key of ['meta-leads', 'meta-lead', 'meta-report', 'meta-forms', 'meta-form-counts', 'meta-status']) {
      qc.invalidateQueries({ queryKey: [key] })
    }
  }
}

export function useMetaLeadAction() {
  const invalidate = useInvalidateMeta()
  return useMutation({
    mutationFn: (v: { id: string; action: 'set_programme' | 'reprocess' | 'process_live' | 'create_deal'; programme?: MetaProgramme }) =>
      post<{ ok: boolean; status?: string; error?: string }>(`/api/meta/leads/${v.id}`, v),
    onSettled: invalidate,
  })
}

export function useUpdateMetaForm() {
  const invalidate = useInvalidateMeta()
  return useMutation({
    mutationFn: (v: {
      formId: string
      programme?: MetaProgramme | 'list' | null
      field_map?: Record<string, MetaCrmField>
      reprocess?: boolean
    }) => post<{ reprocessed: number; remaining: number }>(`/api/meta/forms/${v.formId}`, v, 'PATCH'),
    onSettled: invalidate,
  })
}

export function useMetaPageAction() {
  const invalidate = useInvalidateMeta()
  return useMutation({
    mutationFn: (v: { page_id: string; action: 'subscribe' | 'set_live'; is_live?: boolean }) =>
      post<{ ok: boolean }>('/api/meta/pages', v),
    onSettled: invalidate,
  })
}

export function useMetaSync() {
  const invalidate = useInvalidateMeta()
  return useMutation({
    mutationFn: () => post<{ pages: number; forms: number; errors: string[] }>('/api/meta/sync', {}),
    onSettled: invalidate,
  })
}

/**
 * Process due leads in ~45 second rounds until none are left, reporting
 * progress. Used after a backfill or CSV import.
 */
export async function drainMetaQueue(onProgress?: (done: number, remaining: number) => void) {
  let done = 0
  for (let round = 0; round < 200; round++) {
    const r = await post<{ processed: number; failed: number; remaining: number }>('/api/meta/process', {})
    done += r.processed + r.failed
    onProgress?.(done, r.remaining)
    if (r.remaining === 0 || r.processed + r.failed === 0) break
  }
  return done
}

export async function backfillMetaForm(
  formId: string,
  quiet: boolean,
  onProgress?: (stored: number) => void,
) {
  let after: string | null = null
  let stored = 0
  let duplicates = 0
  for (let round = 0; round < 100; round++) {
    const r: { stored: number; duplicates: number; next: string | null } = await post('/api/meta/backfill', {
      form_id: formId,
      quiet,
      after,
    })
    stored += r.stored
    duplicates += r.duplicates
    onProgress?.(stored)
    if (!r.next) break
    after = r.next
  }
  return { stored, duplicates }
}

export { post as metaPost }
