'use client'

import { Suspense, useState } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { PageHeader } from '@/components/shared/PageHeader'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useCurrentUser } from '@/lib/hooks/useCurrentUser'
import { useMetaStatus } from '@/lib/hooks/useMeta'
import { MetaLeadsTab } from '@/components/meta/MetaLeadsTab'
import { MetaReportsTab } from '@/components/meta/MetaReportsTab'
import { MetaFormsTab } from '@/components/meta/MetaFormsTab'
import { MetaConnectionTab } from '@/components/meta/MetaConnectionTab'
import { MetaImportDialog } from '@/components/meta/MetaImportDialog'
import { FileUp, Loader2 } from 'lucide-react'

const ADMIN_TABS = ['reports', 'forms', 'connection'] as const

/**
 * Meta Lead Ads inside the CRM. Recruiters see the lead list; admins also get
 * reporting, form mapping, CSV import and the connection status.
 */
function MetaPageInner() {
  const pathname = usePathname()
  const params = useSearchParams()
  const { data: user, isLoading } = useCurrentUser()
  const isAdmin = user?.role === 'admin' || user?.role === 'super_admin'
  const { data: status } = useMetaStatus(isAdmin)
  const [importOpen, setImportOpen] = useState(false)

  const requested = params.get('tab') ?? 'leads'
  const tab = !isAdmin && (ADMIN_TABS as readonly string[]).includes(requested) ? 'leads' : requested
  const setTab = (t: string) => {
    const next = new URLSearchParams(params.toString())
    if (t === 'leads') next.delete('tab')
    else next.set('tab', t)
    // Browser-only URL change: the tab switches at once, no server round trip.
    window.history.replaceState(null, '', `${pathname}${next.size ? `?${next}` : ''}`)
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    )
  }

  const needsSetup =
    isAdmin && status && (!status.configured.appSecret || !status.configured.accessToken || status.token?.ok === false)

  return (
    <div className="space-y-4">
      <PageHeader
        subtitle="Leads from Facebook and Instagram lead ads, sorted by programme and campaign, and added to the CRM automatically."
        actions={
          isAdmin ? (
            <Button variant="secondary" onClick={() => setImportOpen(true)}>
              <FileUp className="mr-1.5 h-4 w-4" /> Import CSV
            </Button>
          ) : undefined
        }
      />

      {needsSetup && tab !== 'connection' && (
        <button
          type="button"
          onClick={() => setTab('connection')}
          className="w-full rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-left text-sm text-amber-900 hover:bg-amber-100 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
        >
          The Meta connection is not finished, so new leads cannot be read from Meta yet. CSV import works meanwhile.
          <span className="ml-1 font-medium underline">See what is missing</span>
        </button>
      )}

      <Tabs value={tab} onValueChange={setTab}>
        {isAdmin && (
          <TabsList variant="line" className="mb-3">
            <TabsTrigger value="leads">Leads</TabsTrigger>
            <TabsTrigger value="reports">Reports</TabsTrigger>
            <TabsTrigger value="forms">Forms</TabsTrigger>
            <TabsTrigger value="connection">Connection</TabsTrigger>
          </TabsList>
        )}
        <TabsContent value="leads">
          <MetaLeadsTab
            isAdmin={isAdmin}
            onImport={isAdmin ? () => setImportOpen(true) : undefined}
            onSetup={isAdmin ? () => setTab('connection') : undefined}
          />
        </TabsContent>
        {isAdmin && (
          <>
            <TabsContent value="reports"><MetaReportsTab /></TabsContent>
            <TabsContent value="forms"><MetaFormsTab canReachMeta={!!status?.token?.ok} /></TabsContent>
            <TabsContent value="connection"><MetaConnectionTab /></TabsContent>
          </>
        )}
      </Tabs>

      {isAdmin && <MetaImportDialog open={importOpen} onOpenChange={setImportOpen} />}
    </div>
  )
}

export default function MetaPage() {
  return (
    <Suspense fallback={null}>
      <MetaPageInner />
    </Suspense>
  )
}
