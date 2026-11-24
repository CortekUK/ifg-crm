import { NextResponse } from 'next/server'
import { adminServiceClient } from '@/lib/meta/admin-route'
import { REQUIRED_SCOPES, metaConfig, metaWebhookUrl } from '@/lib/meta/config'
import { tokenIdentity, tokenScopes } from '@/lib/meta/graph'
import type { MetaConnectionStatus, MetaPage } from '@/lib/types/meta'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Connection health for the Meta tab: env, token, pages, backlog. */
export async function GET() {
  const { supabase, error } = await adminServiceClient()
  if (error) return error
  const cfg = metaConfig()

  let token: MetaConnectionStatus['token'] = null
  if (cfg.accessToken) {
    try {
      const me = await tokenIdentity()
      let scopes: string[] | undefined
      try {
        scopes = await tokenScopes()
      } catch {
        scopes = undefined
      }
      token = {
        ok: true,
        id: me.id,
        name: me.name,
        scopes,
        missingScopes: scopes ? REQUIRED_SCOPES.filter((s) => !scopes!.includes(s)) : undefined,
      }
    } catch (err) {
      token = { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  }

  const [{ data: pages }, pending, failed, dryRun] = await Promise.all([
    supabase.from('meta_pages').select('*').order('created_at', { ascending: true }),
    supabase.from('meta_leads').select('id', { count: 'exact', head: true }).in('status', ['pending', 'processing']),
    supabase.from('meta_leads').select('id', { count: 'exact', head: true }).eq('status', 'failed'),
    supabase.from('meta_leads').select('id', { count: 'exact', head: true }).eq('status', 'dry_run'),
  ])
  const pageRows = (pages ?? []) as MetaPage[]
  const lastWebhookAt =
    pageRows.map((p) => p.last_webhook_at).filter(Boolean).sort().at(-1) ?? null

  const body: MetaConnectionStatus = {
    configured: {
      appSecret: !!cfg.appSecret,
      verifyToken: !!cfg.verifyToken,
      accessToken: !!cfg.accessToken,
    },
    graphVersion: cfg.graphVersion,
    webhookUrl: metaWebhookUrl(),
    verifyToken: cfg.verifyToken,
    token,
    pages: pageRows,
    lastWebhookAt,
    counts: { pending: pending.count ?? 0, failed: failed.count ?? 0, dryRun: dryRun.count ?? 0 },
  }
  return NextResponse.json(body)
}
