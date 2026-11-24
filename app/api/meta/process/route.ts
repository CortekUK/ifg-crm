import { NextResponse } from 'next/server'
import { adminServiceClient, errorJson } from '@/lib/meta/admin-route'
import { processDueLeads } from '@/lib/meta/ingest'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Process due leads for up to ~45s. Called in a loop by imports. */
export async function POST() {
  const { supabase, error } = await adminServiceClient()
  if (error) return error
  try {
    return NextResponse.json(await processDueLeads(supabase, { budgetMs: 45_000, limit: 150 }))
  } catch (err) {
    return errorJson(err)
  }
}
