'use client'

import { useMemo, useState } from 'react'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Skeleton } from '@/components/ui/skeleton'
import { TablePagination } from '@/components/ui/table-pagination'
import { useDebouncedValue } from '@/lib/hooks/useDebouncedValue'
import { useMetaLeads, useMetaReport } from '@/lib/hooks/useMeta'
import { PROGRAMME_LABELS } from '@/lib/meta/mapping'
import { cn } from '@/lib/utils'
import type { MetaLeadFilters, MetaPlatform, MetaProgramme } from '@/lib/types/meta'
import { MetaLeadDetailSheet } from './MetaLeadDetailSheet'
import {
  LeadStatusBadge,
  PlatformIcon,
  ProgrammeBadge,
  PROGRAMME_ORDER,
  RANGE_OPTIONS,
  fmtDateTime,
  rangeStart,
  type RangeValue,
} from './shared'
import { Search, Inbox } from 'lucide-react'

type ProgrammeFilter = MetaProgramme | 'unassigned' | 'all'

/**
 * The lead list, laid out like Meta's Leads Center: programme tabs across
 * the top, filters in one row, then the leads newest first. Paged on the
 * server so it stays quick with thousands of leads.
 */
export function MetaLeadsTab({ isAdmin }: { isAdmin: boolean }) {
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

  return (
    <div className="space-y-3">
      {/* Programme tabs */}
      <div className="flex gap-1 overflow-x-auto border-b scrollbar-hide">
        {tabs.map((t) => (
          <button
            key={t.value}
            type="button"
            onClick={() => reset(setProgramme)(t.value)}
            className={cn(
              '-mb-px flex shrink-0 items-center gap-2 border-b-2 px-3 py-2 text-sm font-medium transition-colors',
              programme === t.value
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {t.label}
            {t.count !== undefined && (
              <span className="rounded-full bg-muted px-1.5 py-0.5 text-[11px] tabular-nums text-muted-foreground">{t.count}</span>
            )}
          </button>
        ))}
      </div>

      {/* Filters, one row */}
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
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
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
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
            <SelectTrigger className="sm:w-[170px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Any status</SelectItem>
              <SelectItem value="processed">In CRM</SelectItem>
              <SelectItem value="attention">Needs attention</SelectItem>
              <SelectItem value="pending">Waiting</SelectItem>
              <SelectItem value="dry_run">Dry run</SelectItem>
            </SelectContent>
          </Select>
          <Select value={range} onValueChange={(v) => reset(setRange)(v as RangeValue)}>
            <SelectTrigger className="sm:w-[150px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              {RANGE_OPTIONS.map((r) => (
                <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Table */}
      <div className={cn('rounded-xl border bg-card transition-opacity', isFetching && !isLoading && 'opacity-70')}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Lead</TableHead>
              <TableHead className="hidden md:table-cell">Programme</TableHead>
              <TableHead className="hidden lg:table-cell">Campaign / ad</TableHead>
              <TableHead className="hidden xl:table-cell">Form</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="hidden sm:table-cell">Owner</TableHead>
              <TableHead className="hidden md:table-cell">Submitted</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              Array.from({ length: 6 }).map((_, i) => (
                <TableRow key={i}>
                  {Array.from({ length: 7 }).map((__, j) => (
                    <TableCell key={j}><Skeleton className="h-5 w-full max-w-[160px]" /></TableCell>
                  ))}
                </TableRow>
              ))
            ) : leads.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7}>
                  <div className="flex flex-col items-center justify-center gap-2 py-14 text-center text-muted-foreground">
                    <Inbox className="h-8 w-8" />
                    <p className="text-sm font-medium">No Meta leads here</p>
                    <p className="max-w-sm text-xs">
                      Leads from Facebook and Instagram lead ads appear here as they arrive.
                      {isAdmin && ' To bring in older leads, use Import CSV or pull them from a form on the Forms tab.'}
                    </p>
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              leads.map((l) => (
                <TableRow key={l.id} className="cursor-pointer" onClick={() => setOpenId(l.id)}>
                  <TableCell>
                    <div className="flex items-center gap-2.5">
                      <PlatformIcon platform={l.platform} className="h-5 w-5 shrink-0" />
                      <div className="min-w-0">
                        <div className="truncate font-medium text-foreground">{l.full_name || l.email || 'Not fetched yet'}</div>
                        <div className="truncate text-xs text-muted-foreground">
                          {[l.email, l.phone].filter(Boolean).join(' · ') || '—'}
                        </div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="hidden md:table-cell"><ProgrammeBadge programme={l.programme} /></TableCell>
                  <TableCell className="hidden max-w-[220px] lg:table-cell">
                    <div className="truncate text-sm">{l.campaign_name ?? '—'}</div>
                    <div className="truncate text-xs text-muted-foreground">{l.ad_name ?? ''}</div>
                  </TableCell>
                  <TableCell className="hidden max-w-[180px] truncate text-sm xl:table-cell">{l.form_name ?? '—'}</TableCell>
                  <TableCell><LeadStatusBadge status={l.status} /></TableCell>
                  <TableCell className="hidden text-sm sm:table-cell">
                    {l.deal?.deal_owner?.full_name ?? <span className="text-muted-foreground">—</span>}
                  </TableCell>
                  <TableCell className="hidden whitespace-nowrap text-sm text-muted-foreground md:table-cell">
                    {fmtDateTime(l.lead_created_at)}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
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
