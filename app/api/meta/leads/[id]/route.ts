import { NextRequest, NextResponse } from 'next/server'
import { adminServiceClient, errorJson } from '@/lib/meta/admin-route'
import { processLead } from '@/lib/meta/ingest'
import { isNotQualified } from '@/lib/meta/mapping'
import type { MetaProgramme } from '@/lib/types/meta'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const ANY = ['pending', 'failed', 'needs_programme', 'dry_run', 'processed']

/**
 * Lead actions (admin):
 *   { action: 'set_programme', programme }  choose the programme by hand; the
 *        lead is run again, creating its deal in that programme's pipeline.
 *        An existing deal in another pipeline is left where it is.
 *   { action: 'reprocess' }                  try again now (also re-checks a
 *        lead that missed the deal criteria)
 *   { action: 'process_live' }               a dry-run lead, for real
 *   { action: 'create_deal' }                a lead that missed the deal
 *        criteria gets its deal anyway
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { supabase, error } = await adminServiceClient()
  if (error) return error
  const { id } = await params
  const body = (await request.json().catch(() => ({}))) as { action?: string; programme?: MetaProgramme }

  try {
    if (body.action === 'set_programme') {
      if (!body.programme || !['summer', 'gapyear', 'university'].includes(body.programme)) {
        return NextResponse.json({ error: 'Unknown programme' }, { status: 400 })
      }
      await supabase
        .from('meta_leads')
        .update({ programme: body.programme, programme_source: 'manual', next_attempt_at: new Date().toISOString() })
        .eq('id', id)
      return NextResponse.json(await processLead(supabase, id, { from: ANY }))
    }
    if (body.action === 'reprocess' || body.action === 'create_deal') {
      const { data: lead } = await supabase.from('meta_leads').select('status, deal_id, error').eq('id', id).maybeSingle()
      if (!lead) return NextResponse.json({ error: 'Lead not found' }, { status: 404 })
      const notQualified = isNotQualified(lead)
      if (body.action === 'create_deal') {
        if (!notQualified) return NextResponse.json({ error: 'Only a lead that missed the deal criteria can get a deal this way' }, { status: 400 })
        return NextResponse.json(await processLead(supabase, id, { from: ['processed'], ignoreQualification: true }))
      }
      await supabase.from('meta_leads').update({ next_attempt_at: new Date().toISOString() }).eq('id', id)
      const from = ['pending', 'failed', 'needs_programme', 'dry_run', ...(notQualified ? ['processed'] : [])]
      return NextResponse.json(await processLead(supabase, id, { from }))
    }
    if (body.action === 'process_live') {
      return NextResponse.json(await processLead(supabase, id, { from: ['dry_run'], forceLive: true }))
    }
  } catch (err) {
    return errorJson(err)
  }
  return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
}
