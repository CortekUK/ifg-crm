'use client'

import { useMemo, useState } from 'react'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Skeleton } from '@/components/ui/skeleton'
import { TablePagination } from '@/components/ui/table-pagination'
import { useDebouncedValue } from '@/lib/hooks/useDebouncedValue'
import { useMetaLeads, useMetaReport } from '@/lib/hooks/useMeta'
import { PROGRAMME_LABELS, isNotQualified, notQualifiedReasons } from '@/lib/meta/mapping'
import { cn } from '@/lib/utils'
import type { MetaLeadFilters, MetaPlatform, MetaProgramme } from '@/lib/types/meta'
import { MetaLeadDetailSheet } from './MetaLeadDetailSheet'
import {
  LeadStatusBadge,
  PlatformIcon,
  ProgrammeBadge,
  PROGRAMME_ORDER,
  PROGRAMME_VARS,
  RANGE_OPTIONS,
  programmeVar,
  fmtDateTime,
  fmtShortDateTime,
  rangeStart,
  type RangeValue,
} from './shared'
import { Button } from '@/components/ui/button'
import { Search, Inbox, FileUp, PlugZap } from 'lucide-react'

type ProgrammeFilter = MetaProgramme | 'unassigned' | 'all'

/**
 * The lead list, laid out like Meta's Leads Center: one panel with
 * programme chips, filters in one row, then the leads newest first. Paged on the
 * server so it stays quick with thousands of leads.
 */
export function MetaLeadsTab({
  isAdmin,
  onImport,
  onSetup,
}: {
  isAdmin: boolean
  onImport?: () => void
  onSetup?: () => void
}) {
  const [programme, setProgramme] = useState<ProgrammeFilter>('all')
  const [platform, setPlatform] = useState<MetaPlatform | 'all'>('all')
  const [status, setStatus] = useState<MetaLeadFilters['status']>('all')
  const [campaignId, setCampaignId] = useState('all')
  const [range, setRange] = useState<RangeValue>('all')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [openId, setOpenId] = useState<string | null>(null)
  const debounced = useDebouncedValue(search, 300)

  const filters: MetaLeadFilters = useMemo(
    () => ({
      programme,
      platform,
      status,
      campaignId,
      dateFrom: rangeStart(range) ?? undefined,
      search: debounced,
      page,
      pageSize,
    }),
    [programme, platform, status, campaignId, range, debounced, page, pageSize],
  )
  const { data, isLoading, isFetching } = useMetaLeads(filters)
  // All-time counts for the tabs and the campaign list, dry runs included so
  // they match the list.
  const { data: report } = useMetaReport({ includeDryRun: true })

  const counts = useMemo(() => {
    const by: Record<string, number> = {}
    for (const r of report?.by_programme ?? []) by[r.programme ?? 'unassigned'] = r.count
    return by
  }, [report])
  const campaigns = report?.by_campaign ?? []

  const reset = <T,>(set: (v: T) => void) => (v: T) => {
    set(v)
    setPage(1)
  }

  const tabs: { value: ProgrammeFilter; label: string; count?: number }[] = [
    { value: 'all', label: 'All leads', count: report?.total },
    ...PROGRAMME_ORDER.map((p) => ({ value: p as ProgrammeFilter, label: PROGRAMME_LABELS[p], count: counts[p] ?? 0 })),
    ...(counts.unassigned ? [{ value: 'unassigned' as const, label: 'No programme', count: counts.unassigned }] : []),
  ]

  const leads = data?.leads ?? []
  const filtered =
    programme !== 'all' || platform !== 'all' || status !== 'all' || campaignId !== 'all' || range !== 'all' || !!debounced
  // Nothing has ever arrived: show the getting-started panel, not an empty grid.
  const noLeadsAtAll = !isLoading && report !== undefined && report.total === 0 && !filtered

  const clearFilters = () => {
    setProgramme('all')
    setPlatform('all')
    setStatus('all')
    setCampaignId('all')
    setRange('all')
    setSearch('')
    setPage(1)
  }

  if (noLeadsAtAll) {
    return (
      <div className="rounded-xl border bg-card px-6 py-16">
        <div className="mx-auto flex max-w-md flex-col items-center text-center">
          <div className="flex items-center gap-2">
            <PlatformIcon platform="facebook" className="h-10 w-10" />
            <PlatformIcon platform="instagram" className="h-10 w-10" />
          </div>
          <h3 className="mt-5 text-lg font-semibold text-foreground">No Meta leads yet</h3>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            When someone fills in an Instant Form on Facebook or Instagram, they appear here within seconds, sorted
            by programme and added to contacts, lists and the right pipeline.
          </p>
          {isAdmin && (
            <div className="mt-6 flex flex-col gap-2 sm:flex-row">
              {onImport && (
                <Button onClick={onImport}>
                  <FileUp className="mr-1.5 h-4 w-4" /> Import a Meta CSV
                </Button>
              )}
              {onSetup && (
                <Button variant="outline" onClick={onSetup}>
                  <PlugZap className="mr-1.5 h-4 w-4" /> Check the connection
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <div className="overflow-hidden rounded-xl border bg-card">
        {/* Programme chips */}
        <div className="flex gap-2 overflow-x-auto border-b px-4 py-3 scrollbar-hide">
          {tabs.map((t) => {
            const active = programme === t.value
            return (
              <button
                key={t.value}
                type="button"
                onClick={() => reset(setProgramme)(t.value)}
                className={cn(
                  'flex shrink-0 items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors',
                  PROGRAMME_VARS,
                  active
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                {t.value !== 'all' && (
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ background: programmeVar(t.value === 'unassigned' ? null : t.value) }}
                  />
                )}
                {t.label}
                {t.count !== undefined && (
                  <span
                    className={cn(
                      'rounded-full px-1.5 text-[11px] tabular-nums',
                      active ? 'bg-primary-foreground/20' : 'bg-muted',
                    )}
                  >
                    {t.count}
                  </span>
                )}
              </button>
            )
          })}
        </div>

        {/* Filters, one row */}
        <div className="flex flex-col gap-2 border-b px-4 py-3 lg:flex-row lg:items-center">
          <div className="relative flex-1 lg:max-w-xs">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setPage(1)
              }}
              placeholder="Search name, email or phone"
              className="pl-9"
            />
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap lg:ml-auto">
            <Select value={platform} onValueChange={(v) => reset(setPlatform)(v as MetaPlatform | 'all')}>
              <SelectTrigger className="sm:w-[150px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All platforms</SelectItem>
                <SelectItem value="facebook">Facebook</SelectItem>
                <SelectItem value="instagram">Instagram</SelectItem>
                <SelectItem value="messenger">Messenger</SelectItem>
                <SelectItem value="unknown">Not stated</SelectItem>
              </SelectContent>
            </Select>
            <Select value={campaignId} onValueChange={reset(setCampaignId)}>
              <SelectTrigger className="sm:w-[200px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All campaigns</SelectItem>
                {campaigns.map((c) => (
                  <SelectItem key={c.campaign_id ?? 'none'} value={c.campaign_id ?? 'none'}>
                    {c.campaign_name ?? (c.campaign_id ? `Campaign ${c.campaign_id}` : 'No campaign recorded')}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={status ?? 'all'} onValueChange={(v) => reset(setStatus)(v as MetaLeadFilters['status'])}>
              <SelectTrigger className="sm:w-[160px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Any status</SelectItem>
                <SelectItem value="processed">In CRM</SelectItem>
                <SelectItem value="not_qualified">Not qualified</SelectItem>
                <SelectItem value="attention">Needs attention</SelectItem>
                <SelectItem value="pending">Waiting</SelectItem>
                <SelectItem value="dry_run">Dry run</SelectItem>
              </SelectContent>
            </Select>
            <Select value={range} onValueChange={(v) => reset(setRange)(v as RangeValue)}>
              <SelectTrigger className="sm:w-[140px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                {RANGE_OPTIONS.map((r) => (
                  <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Table */}
        <div className={cn('transition-opacity', isFetching && !isLoading && 'opacity-70')}>
          <Table className="table-fixed">
            <TableHeader className="bg-muted/40">
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-4 text-xs uppercase tracking-wide text-muted-foreground">Lead</TableHead>
                <TableHead className="hidden w-[180px] text-xs uppercase tracking-wide text-muted-foreground md:table-cell">Programme</TableHead>
                <TableHead className="hidden w-[200px] text-xs uppercase tracking-wide text-muted-foreground xl:table-cell">Campaign / ad</TableHead>
                <TableHead className="hidden w-[170px] text-xs uppercase tracking-wide text-muted-foreground min-[1700px]:table-cell">Form</TableHead>
                <TableHead className="w-[140px] text-xs uppercase tracking-wide text-muted-foreground">Status</TableHead>
                <TableHead className="hidden w-[150px] text-xs uppercase tracking-wide text-muted-foreground 2xl:table-cell">Owner</TableHead>
                <TableHead className="hidden w-[170px] pr-5 text-right text-xs uppercase tracking-wide text-muted-foreground lg:table-cell">Submitted</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <TableRow key={i}>
                    {Array.from({ length: 7 }).map((__, j) => (
                      <TableCell key={j} className="py-3"><Skeleton className="h-5 w-full max-w-[160px]" /></TableCell>
                    ))}
                  </TableRow>
                ))
              ) : leads.length === 0 ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={7} className="whitespace-normal">
                    <div className="mx-auto flex max-w-sm flex-col items-center justify-center gap-2 py-14 text-center text-muted-foreground">
                      <Inbox className="h-8 w-8" />
                      <p className="text-sm font-medium text-foreground">No leads match these filters</p>
                      <Button variant="link" size="sm" onClick={clearFilters}>Clear filters</Button>
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                leads.map((l) => (
                  <TableRow key={l.id} className="cursor-pointer" onClick={() => setOpenId(l.id)}>
                    <TableCell className="py-3 pl-4">
                      <div className="flex items-center gap-3">
                        <PlatformIcon platform={l.platform} className="h-7 w-7 shrink-0" />
                        <div className="min-w-0">
                          <div className="truncate font-medium text-foreground">{l.full_name || l.email || 'Not fetched yet'}</div>
                          <div className="truncate text-xs text-muted-foreground">
                            {[l.email, l.phone].filter(Boolean).join(' · ') || '—'}
                          </div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="hidden md:table-cell"><ProgrammeBadge programme={l.programme} listOnly={l.programme_source === 'list'} /></TableCell>
                    <TableCell className="hidden xl:table-cell">
                      <div className="truncate text-sm">{l.campaign_name ?? '—'}</div>
                      <div className="truncate text-xs text-muted-foreground">{l.ad_name ?? ''}</div>
                    </TableCell>
                    <TableCell className="hidden truncate text-sm text-muted-foreground min-[1700px]:table-cell" title={l.form_name ?? undefined}>{l.form_name ?? '—'}</TableCell>
                    <TableCell>
                      <LeadStatusBadge
                        status={l.status}
                        notQualified={isNotQualified(l)}
                        title={isNotQualified(l) ? notQualifiedReasons(l.error) : undefined}
                      />
                    </TableCell>
                    <TableCell className="hidden truncate text-sm 2xl:table-cell">
                      {l.deal?.deal_owner?.full_name ?? <span className="text-muted-foreground">—</span>}
                    </TableCell>
                    <TableCell className="hidden pr-5 text-right text-sm tabular-nums text-muted-foreground lg:table-cell" title={fmtDateTime(l.lead_created_at)}>
                      {fmtShortDateTime(l.lead_created_at)}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </div>

      {(data?.total ?? 0) > 0 && (
        <TablePagination
          page={page}
          pageSize={pageSize}
          total={data?.total ?? 0}
          onPageChange={setPage}
          onPageSizeChange={(n) => {
            setPageSize(n)
            setPage(1)
          }}
          label="leads"
        />
      )}

      <MetaLeadDetailSheet leadId={openId} onClose={() => setOpenId(null)} isAdmin={isAdmin} />
    </div>
  )
}
