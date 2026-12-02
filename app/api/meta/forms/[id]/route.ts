import { NextRequest, NextResponse } from 'next/server'
import { adminServiceClient, errorJson } from '@/lib/meta/admin-route'
import { processLead } from '@/lib/meta/ingest'
import type { MetaCrmField, MetaProgramme } from '@/lib/types/meta'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

// 'list' = list only: contacts go to a list named after the form, no pipeline.
const PROGRAMMES: (MetaProgramme | 'list' | null)[] = ['summer', 'gapyear', 'university', 'list', null]

/**
 * Save a form's programme and/or field mapping. With reprocess: true, its
 * leads that were waiting on a programme (or are dry runs) are run again so
 * the change takes effect on leads already received, not just new ones.
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { supabase, error } = await adminServiceClient()
  if (error) return error
  const { id } = await params
  const body = (await request.json().catch(() => ({}))) as {
    programme?: MetaProgramme | 'list' | null
    field_map?: Record<string, MetaCrmField>
    reprocess?: boolean
  }

  const patch: Record<string, unknown> = {}
  if (body.programme !== undefined) {
    if (!PROGRAMMES.includes(body.programme)) return NextResponse.json({ error: 'Unknown programme' }, { status: 400 })
    patch.programme = body.programme === 'list' ? null : body.programme
    patch.programme_confirmed = body.programme !== null
  }
  if (body.field_map) patch.field_map = body.field_map
  if (Object.keys(patch).length) {
    const { error: e } = await supabase.from('meta_lead_forms').update(patch).eq('form_id', id)
    if (e) return errorJson(e)
  }

  let reprocessed = 0
  let remaining = 0
  if (body.reprocess) {
    const started = Date.now()
    const { data: leads } = await supabase
      .from('meta_leads')
      .select('id')
      .eq('form_id', id)
      .in('status', ['needs_programme', 'dry_run'])
      .order('received_at', { ascending: true })
      .limit(500)
    for (const l of leads ?? []) {
      if (Date.now() - started > 50_000) {
        remaining++
        continue
      }
      const r = await processLead(supabase, l.id as string, { from: ['needs_programme', 'dry_run'] })
      if (r.ok) reprocessed++
    }
  }
  return NextResponse.json({ ok: true, reprocessed, remaining })
}
