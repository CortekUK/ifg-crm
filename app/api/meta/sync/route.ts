import { NextResponse } from 'next/server'
import { adminServiceClient, errorJson } from '@/lib/meta/admin-route'
import { syncPagesAndForms } from '@/lib/meta/ingest'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Find the token's Pages and their lead forms. Safe to run any time. */
export async function POST() {
  const { supabase, error } = await adminServiceClient()
  if (error) return error
  try {
    return NextResponse.json(await syncPagesAndForms(supabase))
  } catch (err) {
    return errorJson(err, 502)
  }
}
