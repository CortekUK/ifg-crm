import { NextRequest, NextResponse } from 'next/server'
import { adminServiceClient, errorJson } from '@/lib/meta/admin-route'
import { subscribePage } from '@/lib/meta/graph'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Page actions:
 *   { page_id, action: 'subscribe' }            app → Page leadgen webhook
 *   { page_id, action: 'set_live', is_live }    leave or enter dry run
 */
export async function POST(request: NextRequest) {
  const { supabase, error } = await adminServiceClient()
  if (error) return error
  const body = (await request.json().catch(() => ({}))) as { page_id?: string; action?: string; is_live?: boolean }
  if (!body.page_id) return NextResponse.json({ error: 'page_id is required' }, { status: 400 })

  if (body.action === 'subscribe') {
    try {
      await subscribePage(body.page_id)
      await supabase.from('meta_pages').upsert({ page_id: body.page_id }, { onConflict: 'page_id', ignoreDuplicates: true })
      await supabase.from('meta_pages').update({ subscribed_at: new Date().toISOString() }).eq('page_id', body.page_id)
      return NextResponse.json({ ok: true })
    } catch (err) {
      return errorJson(err, 502)
    }
  }

  if (body.action === 'set_live') {
    const { error: e } = await supabase
      .from('meta_pages')
      .update({ is_live: !!body.is_live })
      .eq('page_id', body.page_id)
    if (e) return errorJson(e)
    return NextResponse.json({ ok: true })
  }

  return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
}
