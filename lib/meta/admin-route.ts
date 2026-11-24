import { NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { requireAdmin } from '@/lib/supabase/require-admin'
import { getServiceClient } from '@/lib/forms/process-submission'

/**
 * Shared guard for the /api/meta admin routes: admin session required, then
 * a service-role client (processing writes contacts, deals and lists, which
 * the same code does for website forms with the service role).
 */
export async function adminServiceClient(): Promise<
  { supabase: SupabaseClient; error?: undefined } | { supabase?: undefined; error: NextResponse }
> {
  const denied = await requireAdmin()
  if (denied) return { error: denied }
  const supabase = getServiceClient()
  if (!supabase) return { error: NextResponse.json({ error: 'Server configuration error' }, { status: 500 }) }
  return { supabase }
}

export function errorJson(err: unknown, status = 500) {
  return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status })
}
