'use client'

import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { ErrorState } from '@/components/ui/error-state'
import { useToast } from '@/lib/hooks/use-toast'
import { useMetaPageAction, useMetaStatus, useMetaSync } from '@/lib/hooks/useMeta'
import { cn } from '@/lib/utils'
import { fmtDateTime } from './shared'
import { CheckCircle2, Copy, Loader2, RefreshCw, XCircle, AlertTriangle, Link2 } from 'lucide-react'

function Check({ ok, warn, label, children }: { ok: boolean; warn?: boolean; label: string; children?: ReactNode }) {
  return (
    <div className="flex items-start gap-3 border-b py-3 last:border-0">
      {ok ? (
        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" aria-label="OK" />
      ) : warn ? (
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" aria-label="Warning" />
      ) : (
        <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" aria-label="Missing" />
      )}
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium">{label}</div>
        {children && <div className="mt-0.5 break-words text-xs text-muted-foreground">{children}</div>}
      </div>
    </div>
  )
}

function CopyField({ label, value }: { label: string; value: string }) {
  const { toast } = useToast()
  return (
    <div className="space-y-1">
      <div className="text-xs font-medium text-muted-foreground">{label}</div>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded-md border bg-muted/50 px-2 py-1.5 text-xs">{value}</code>
        <Button
          variant="outline"
          size="icon"
          className="h-8 w-8 shrink-0"
          aria-label={`Copy ${label}`}
          onClick={async () => {
            await navigator.clipboard.writeText(value)
            toast({ title: 'Copied' })
          }}
        >
          <Copy className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  )
}

/**
 * Is the integration healthy, and what is left to set up. Everything a
 * person needs to finish the Meta side (webhook URL, verify token) is here
 * to copy, and every gap is named rather than showing up later as leads
 * that silently never arrive.
 */
export function MetaConnectionTab() {
  const { data, isLoading, error, refetch, isFetching } = useMetaStatus()
  const pageAction = useMetaPageAction()
  const sync = useMetaSync()
  const { toast } = useToast()

  if (isLoading) return <Skeleton className="h-80 w-full" />
  if (error || !data) {
    return <ErrorState title="Could not load the connection status" message={error?.message} onRetry={() => refetch()} isRetrying={isFetching} />
  }

  const t = data.token
  const missing = t?.missingScopes ?? []

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <CardTitle className="text-sm font-semibold">Setup checklist</CardTitle>
          <Button variant="ghost" size="sm" onClick={() => refetch()} disabled={isFetching}>
            <RefreshCw className={cn('mr-1.5 h-4 w-4', isFetching && 'animate-spin')} /> Check again
          </Button>
        </CardHeader>
        <CardContent>
          <Check ok={data.configured.appSecret} label="App secret (META_APP_SECRET)">
            Used to check every webhook really comes from Meta. Without it the webhook accepts nothing.
          </Check>
          <Check ok={data.configured.verifyToken} label="Webhook verify token (META_WEBHOOK_VERIFY_TOKEN)">
            Pasted into the Meta app when registering the webhook.
          </Check>
          <Check ok={!!t?.ok} label="Access token (META_ACCESS_TOKEN)">
            {!data.configured.accessToken
              ? 'Not set. Leads can still be received and imported from CSV, but not read from Meta.'
              : t?.ok
                ? `Works, as ${t.name ?? t.id}.`
                : t?.error}
          </Check>
          {t?.ok && (
            <Check ok={missing.length === 0} warn={!t.scopes} label="Token permissions">
              {!t.scopes
                ? 'Meta did not say which permissions this token has.'
                : missing.length
                  ? `Missing: ${missing.join(', ')}`
                  : 'Everything lead retrieval needs.'}
            </Check>
          )}
          <Check ok={!!data.lastWebhookAt} warn label="Webhook deliveries">
            {data.lastWebhookAt ? `Last lead notification ${fmtDateTime(data.lastWebhookAt)}.` : 'None received yet.'}
          </Check>
          <Check ok={data.counts.failed === 0} warn label="Lead backlog">
            {data.counts.pending} waiting · {data.counts.failed} failed (retried automatically) · {data.counts.dryRun} dry run
          </Check>
        </CardContent>
      </Card>

      <div className="space-y-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold">Meta app webhook</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-xs text-muted-foreground">
              In the Meta app: Webhooks → Page → subscribe to <code>leadgen</code>, using these values.
            </p>
            <CopyField label="Callback URL" value={data.webhookUrl} />
            {data.verifyToken && <CopyField label="Verify token" value={data.verifyToken} />}
            <p className="text-xs text-muted-foreground">Graph API {data.graphVersion}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-semibold">Pages</CardTitle>
            <Button
              variant="ghost"
              size="sm"
              disabled={!t?.ok || sync.isPending}
              onClick={async () => {
                try {
                  const r = await sync.mutateAsync()
                  toast({ title: `Found ${r.pages} page${r.pages === 1 ? '' : 's'} and ${r.forms} form${r.forms === 1 ? '' : 's'}` })
                } catch (err) {
                  toast({ title: 'Could not reach Meta', description: err instanceof Error ? err.message : String(err), variant: 'destructive' })
                }
              }}
            >
              {sync.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1.5 h-4 w-4" />}
              Find pages
            </Button>
          </CardHeader>
          <CardContent className="space-y-2">
            {data.pages.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground">
                No pages yet. A page appears when its first lead arrives, or with Find pages once the token works.
              </p>
            ) : (
              data.pages.map((p) => (
                <div key={p.page_id} className="space-y-2 rounded-lg border p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">{p.name ?? `Page ${p.page_id}`}</div>
                      <div className="font-mono text-[11px] text-muted-foreground">{p.page_id}</div>
                    </div>
                    <label className="flex shrink-0 items-center gap-2 text-sm">
                      <span className={p.is_live ? 'font-medium text-emerald-700 dark:text-emerald-400' : 'text-violet-700 dark:text-violet-300'}>
                        {p.is_live ? 'Live' : 'Dry run'}
                      </span>
                      <Switch
                        checked={p.is_live}
                        disabled={pageAction.isPending}
                        onCheckedChange={(v) => {
                          const msg = v
                            ? 'Go live? New leads from this page will create contacts and deals and start automation emails. Leads already in dry run stay as they are.'
                            : 'Back to dry run? New leads from this page will be stored but create nothing.'
                          if (window.confirm(msg)) pageAction.mutate({ page_id: p.page_id, action: 'set_live', is_live: v })
                        }}
                      />
                    </label>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span>
                      {p.subscribed_at ? `Webhook subscribed ${fmtDateTime(p.subscribed_at)}` : 'Webhook not subscribed from here'}
                      {p.last_webhook_at && ` · last lead ${fmtDateTime(p.last_webhook_at)}`}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7"
                      disabled={!t?.ok || pageAction.isPending}
                      onClick={async () => {
                        try {
                          await pageAction.mutateAsync({ page_id: p.page_id, action: 'subscribe' })
                          toast({ title: 'Page subscribed to lead notifications' })
                        } catch (err) {
                          toast({ title: 'Meta refused', description: err instanceof Error ? err.message : String(err), variant: 'destructive' })
                        }
                      }}
                    >
                      <Link2 className="mr-1 h-3.5 w-3.5" /> Subscribe
                    </Button>
                  </div>
                </div>
              ))
            )}
            <p className="text-xs text-muted-foreground">
              New pages start in dry run: leads are stored and show what they would do, but nothing is created and no
              email is sent. Switch a page to live when it is the real IFG page.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
