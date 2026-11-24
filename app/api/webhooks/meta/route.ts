import { NextRequest, NextResponse, after } from 'next/server'
import { getServiceClient } from '@/lib/forms/process-submission'
import { metaConfig } from '@/lib/meta/config'
import { verifyMetaSignature } from '@/lib/meta/signature'
import { recordWebhookLeads, processDueLeads, type WebhookLeadChange } from '@/lib/meta/ingest'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
// The 200 goes back as soon as the leads are stored; this is the budget for
// fetching and processing them afterwards.
export const maxDuration = 60

/**
 * Meta Lead Ads webhook (Page → leadgen).
 *
 * GET  is Meta's one-off handshake when the webhook is registered in the app
 *      dashboard: echo hub.challenge if hub.verify_token matches ours.
 * POST is a new lead. It carries only ids, so we:
 *        1. check X-Hub-Signature-256 against the app secret (an unsigned
 *           endpoint that creates contacts is an open door),
 *        2. store the lead id (deduplicated) and answer 200 straight away,
 *           because Meta retries slow or failing deliveries,
 *        3. fetch and process it after the response. Anything that fails
 *           there is retried by /api/cron/meta-sync.
 */

export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams
  const { verifyToken } = metaConfig()
  if (p.get('hub.mode') === 'subscribe' && verifyToken && p.get('hub.verify_token') === verifyToken) {
    return new NextResponse(p.get('hub.challenge') ?? '', { status: 200, headers: { 'Content-Type': 'text/plain' } })
  }
  return NextResponse.json({ error: 'Verification failed' }, { status: 403 })
}

interface LeadgenPayload {
  object?: string
  entry?: {
    id?: string
    time?: number
    changes?: { field?: string; value?: WebhookLeadChange & { page_id?: string } }[]
  }[]
}

export async function POST(request: NextRequest) {
  const { appSecret } = metaConfig()
  if (!appSecret) {
    console.error('meta webhook: META_APP_SECRET is not set; refusing unsigned delivery')
    return NextResponse.json({ error: 'Not configured' }, { status: 503 })
  }

  const raw = await request.text()
  if (!verifyMetaSignature(raw, request.headers.get('x-hub-signature-256'), appSecret)) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
  }

  let body: LeadgenPayload
  try {
    body = JSON.parse(raw)
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const changes: WebhookLeadChange[] = []
  for (const entry of body.entry ?? []) {
    for (const change of entry.changes ?? []) {
      if (change.field !== 'leadgen' || !change.value?.leadgen_id) continue
      changes.push({ ...change.value, page_id: change.value.page_id ?? entry.id ?? null })
    }
  }
  if (changes.length === 0) return NextResponse.json({ ok: true, leads: 0 })

  const supabase = getServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Server configuration error' }, { status: 500 })

  let ids: string[]
  try {
    ids = await recordWebhookLeads(supabase, changes)
  } catch (err) {
    // Not stored: a 500 makes Meta deliver it again, which is what we want.
    console.error('meta webhook: store failed', err)
    return NextResponse.json({ error: 'Store failed' }, { status: 500 })
  }

  if (ids.length) {
    after(async () => {
      try {
        await processDueLeads(supabase, { budgetMs: 50_000, ids })
      } catch (err) {
        console.error('meta webhook: background processing failed (cron will retry)', err)
      }
    })
  }
  return NextResponse.json({ ok: true, leads: changes.length, new: ids.length })
}
