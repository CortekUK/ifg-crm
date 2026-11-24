import { NextRequest, NextResponse } from 'next/server'
import { adminServiceClient, errorJson } from '@/lib/meta/admin-route'
import { backfillForm } from '@/lib/meta/ingest'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * Pull a form's past leads from Meta. Stores them only; the page then calls
 * /api/meta/process until nothing is left, showing progress. Resumable via
 * `after` when a large form takes longer than one request.
 */
export async function POST(request: NextRequest) {
  const { supabase, error } = await adminServiceClient()
  if (error) return error
  const body = (await request.json().catch(() => ({}))) as { form_id?: string; quiet?: boolean; after?: string | null }
  if (!body.form_id) return NextResponse.json({ error: 'form_id is required' }, { status: 400 })
  try {
    const r = await backfillForm(supabase, body.form_id, {
      quiet: body.quiet !== false,
      after: body.after ?? null,
      budgetMs: 40_000,
    })
    return NextResponse.json(r)
  } catch (err) {
    return errorJson(err, 502)
  }
}
