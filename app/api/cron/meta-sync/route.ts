import { NextRequest, NextResponse } from 'next/server'
import { getServiceClient } from '@/lib/forms/process-submission'
import { pollRecentLeads, processDueLeads, syncPagesAndForms } from '@/lib/meta/ingest'
import { metaConfig } from '@/lib/meta/config'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

/**
 * Every 10 minutes (vercel.json):
 *   0. pick up Pages and forms created since the last run, so a new
 *      campaign's form is watched without anyone clicking "Find pages";
 *   1. ask Meta for any lead newer than our last look on each known form, so a
 *      missed webhook arrives late rather than never;
 *   2. process every lead that is due: new ones, and failed ones whose retry
 *      time has come. A lead that failed because access was missing goes
 *      through on its own once access is granted.
 *
 * Auth mirrors the other cron routes.
 */
export async function GET(request: NextRequest) {
  const authHeader = request.headers.get('authorization')
  const cronSecret = process.env.CRON_SECRET
  const isVercelCron = request.headers.get('x-vercel-cron') === '1'
  const hasValidSecret = cronSecret && authHeader === `Bearer ${cronSecret}`
  const isDevelopment = process.env.NODE_ENV === 'development'
  if (!isVercelCron && !hasValidSecret && !isDevelopment) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const supabase = getServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Server configuration error' }, { status: 500 })

  try {
    let sync: { pages: number; forms: number; errors: string[] } | { error: string } | null = null
    if (metaConfig().accessToken) {
      try {
        sync = await syncPagesAndForms(supabase)
      } catch (err) {
        // Not fatal: the forms already known are still polled below.
        sync = { error: err instanceof Error ? err.message : String(err) }
      }
    }
    const poll = await pollRecentLeads(supabase, 60_000)
    const work = await processDueLeads(supabase, { budgetMs: 200_000, limit: 300 })
    return NextResponse.json({ success: true, sync, poll, work })
  } catch (error) {
    console.error('meta sync cron failed:', error)
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 },
    )
  }
}
