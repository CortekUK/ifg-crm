'use client'

import { useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ErrorState } from '@/components/ui/error-state'
import { useMetaReport } from '@/lib/hooks/useMeta'
import { PROGRAMME_LABELS } from '@/lib/meta/mapping'
import { cn } from '@/lib/utils'
import type { MetaProgramme, MetaReport } from '@/lib/types/meta'
import {
  PlatformIcon,
  ProgrammeBadge,
  PROGRAMME_ORDER,
  PROGRAMME_VARS,
  RANGE_OPTIONS,
  fmtDate,
  programmeVar,
  rangeStart,
  type RangeValue,
} from './shared'

const tooltipStyle = {
  backgroundColor: 'var(--color-card, white)',
  border: '1px solid var(--color-border, #E5E7EB)',
  borderRadius: '8px',
  color: 'var(--color-card-foreground, #1f2937)',
  fontSize: '12px',
}

type Key = MetaProgramme | 'none'
const SERIES: { key: Key; label: string }[] = [
  ...PROGRAMME_ORDER.map((p) => ({ key: p as Key, label: PROGRAMME_LABELS[p] })),
  { key: 'none', label: 'No programme' },
]

function Tile({ label, value, sub, isLoading, accent }: { label: string; value: number | string; sub?: string; isLoading?: boolean; accent?: string }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        {accent && <span className="h-2.5 w-2.5 rounded-full" style={{ background: accent }} />}
        {label}
      </div>
      {isLoading ? (
        <Skeleton className="mt-2 h-8 w-16" />
      ) : (
        <div className="mt-1 text-2xl font-bold tabular-nums text-foreground">{value}</div>
      )}
      {sub && !isLoading && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}
    </div>
  )
}

/** Days for short ranges, weeks for long ones, so the bars stay readable. */
function bucket(report: MetaReport | undefined, weekly: boolean) {
  const rows = new Map<string, Record<Key, number> & { label: string }>()
  for (const d of report?.by_day ?? []) {
    const date = new Date(d.day + 'T00:00:00Z')
    if (weekly) date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7))
    const key = date.toISOString().slice(0, 10)
    const row =
      rows.get(key) ??
      ({ label: date.toLocaleDateString(undefined, { day: '2-digit', month: 'short' }), summer: 0, gapyear: 0, university: 0, none: 0 } as Record<Key, number> & { label: string })
    row[(d.programme ?? 'none') as Key] += d.count
    rows.set(key, row)
  }
  return [...rows.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, v]) => v)
}

const pct = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : '0%')

export function MetaReportsTab() {
  const [range, setRange] = useState<RangeValue>('30d')
  const from = rangeStart(range)
  const { data, isLoading, error, refetch, isFetching } = useMetaReport({ from })

  const total = data?.total ?? 0
  const byProgramme = useMemo(() => {
    const m: Record<string, number> = {}
    for (const r of data?.by_programme ?? []) m[r.programme ?? 'none'] = r.count
    return m
  }, [data])
  const byPlatform = useMemo(() => {
    const m: Record<string, number> = {}
    for (const r of data?.by_platform ?? []) m[r.platform] = r.count
    return m
  }, [data])

  const weekly = range === '90d' || range === 'year' || range === 'all'
  const series = useMemo(() => bucket(data, weekly), [data, weekly])
  const shownSeries = SERIES.filter((s) => s.key !== 'none' || (byProgramme.none ?? 0) > 0)

  return (
    <div className={cn('space-y-4', PROGRAMME_VARS)}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          Lead counts from Meta lead ads. Clicks, reach and spend stay in Meta Ads Manager.
        </p>
        <Select value={range} onValueChange={(v) => setRange(v as RangeValue)}>
          <SelectTrigger className="w-[150px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            {RANGE_OPTIONS.map((r) => (
              <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {error && (
        <ErrorState title="Could not load the report" message={error.message} onRetry={() => refetch()} isRetrying={isFetching} compact />
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="Meta leads" value={total} isLoading={isLoading} sub={`${data?.with_deal ?? 0} with a deal`} />
        {PROGRAMME_ORDER.map((p) => (
          <Tile
            key={p}
            label={PROGRAMME_LABELS[p]}
            accent={programmeVar(p)}
            value={byProgramme[p] ?? 0}
            sub={`${pct(byProgramme[p] ?? 0, total)} of leads`}
            isLoading={isLoading}
          />
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold">Leads per {weekly ? 'week' : 'day'}, by programme</CardTitle>
            <div className="flex flex-wrap gap-x-4 gap-y-1 pt-1">
              {shownSeries.map((s) => (
                <span key={s.key} className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span className="h-2.5 w-2.5 rounded-sm" style={{ background: programmeVar(s.key === 'none' ? null : s.key) }} />
                  {s.label}
                </span>
              ))}
            </div>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-[240px] w-full" />
            ) : series.length === 0 ? (
              <div className="grid h-[240px] place-items-center text-sm text-muted-foreground">No Meta leads in this period.</div>
            ) : (
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={series} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="currentColor" className="text-border" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} minTickGap={12} />
                  <YAxis tick={{ fontSize: 11 }} tickLine={false} axisLine={false} allowDecimals={false} />
                  <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'rgba(148,163,184,0.12)' }} />
                  {shownSeries.map((s, i) => (
                    <Bar
                      key={s.key}
                      dataKey={s.key}
                      name={s.label}
                      stackId="leads"
                      fill={programmeVar(s.key === 'none' ? null : s.key)}
                      stroke="var(--color-card, #fff)"
                      strokeWidth={2}
                      maxBarSize={28}
                      radius={i === shownSeries.length - 1 ? [4, 4, 0, 0] : 0}
                    />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold">Where the leads came from</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {(['facebook', 'instagram'] as const).map((p) => (
              <div key={p} className="flex items-center gap-3 rounded-lg border p-3">
                <PlatformIcon platform={p} className="h-8 w-8" />
                <div className="flex-1">
                  <div className="text-sm font-medium capitalize">{p}</div>
                  <div className="text-xs text-muted-foreground">{pct(byPlatform[p] ?? 0, total)} of leads</div>
                </div>
                {isLoading ? <Skeleton className="h-7 w-10" /> : (
                  <div className="text-2xl font-bold tabular-nums">{byPlatform[p] ?? 0}</div>
                )}
              </div>
            ))}
            {total - (byPlatform.facebook ?? 0) - (byPlatform.instagram ?? 0) > 0 && (
              <p className="text-xs text-muted-foreground">
                {total - (byPlatform.facebook ?? 0) - (byPlatform.instagram ?? 0)} from Messenger or with no platform recorded.
              </p>
            )}
            <div className="grid grid-cols-2 gap-2 pt-1 text-center">
              <div className="rounded-lg bg-muted/50 p-2">
                <div className="text-lg font-semibold tabular-nums">{data?.needs_programme ?? 0}</div>
                <div className="text-[11px] text-muted-foreground">need a programme</div>
              </div>
              <div className="rounded-lg bg-muted/50 p-2">
                <div className="text-lg font-semibold tabular-nums">{data?.failed ?? 0}</div>
                <div className="text-[11px] text-muted-foreground">failed</div>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-semibold">By campaign</CardTitle>
        </CardHeader>
        <CardContent className="px-0 pb-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-6">Campaign</TableHead>
                <TableHead>Programme</TableHead>
                <TableHead className="text-right">Leads</TableHead>
                <TableHead className="hidden text-right sm:table-cell">Facebook</TableHead>
                <TableHead className="hidden text-right sm:table-cell">Instagram</TableHead>
                <TableHead className="hidden text-right md:table-cell">With deal</TableHead>
                <TableHead className="hidden pr-6 text-right lg:table-cell">Last lead</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow><TableCell colSpan={7}><Skeleton className="h-6 w-full" /></TableCell></TableRow>
              ) : (data?.by_campaign ?? []).length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="whitespace-normal py-8 text-center text-sm text-muted-foreground">No campaigns in this period.</TableCell>
                </TableRow>
              ) : (
                data!.by_campaign.map((c) => (
                  <TableRow key={c.campaign_id ?? 'none'}>
                    <TableCell className="max-w-[280px] pl-6">
                      <div className="truncate font-medium">{c.campaign_name ?? (c.campaign_id ? `Campaign ${c.campaign_id}` : 'No campaign recorded')}</div>
                      {c.needs_attention > 0 && (
                        <div className="text-xs text-amber-700 dark:text-amber-400">{c.needs_attention} need attention</div>
                      )}
                    </TableCell>
                    <TableCell><ProgrammeBadge programme={c.programme} /></TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">{c.total}</TableCell>
                    <TableCell className="hidden text-right tabular-nums sm:table-cell">{c.facebook}</TableCell>
                    <TableCell className="hidden text-right tabular-nums sm:table-cell">{c.instagram}</TableCell>
                    <TableCell className="hidden text-right tabular-nums md:table-cell">{c.with_deal}</TableCell>
                    <TableCell className="hidden pr-6 text-right text-sm text-muted-foreground lg:table-cell">{fmtDate(c.last_lead_at)}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  )
}
