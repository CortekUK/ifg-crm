'use client'

import { cn } from '@/lib/utils'
import { PLATFORM_LABELS, PROGRAMME_LABELS } from '@/lib/meta/mapping'
import type { MetaLeadStatus, MetaPlatform, MetaProgramme } from '@/lib/types/meta'

/**
 * Programme colours: fixed per programme (never by rank), validated for
 * colour-blind separation in both themes. Charts read them as CSS variables
 * set by PROGRAMME_VARS on a wrapper.
 */
export const PROGRAMME_VARS =
  '[--meta-university:#3B82F6] [--meta-gapyear:#10B981] [--meta-summer:#F59E0B] [--meta-none:#94A3B8] ' +
  'dark:[--meta-gapyear:#059669] dark:[--meta-summer:#D97706] dark:[--meta-none:#64748B]'

export const PROGRAMME_ORDER: MetaProgramme[] = ['summer', 'gapyear', 'university']

export function programmeVar(p: MetaProgramme | null) {
  return `var(--meta-${p ?? 'none'})`
}

export function ProgrammeBadge({
  programme,
  listOnly,
  className,
}: {
  programme: MetaProgramme | null
  listOnly?: boolean
  className?: string
}) {
  if (!programme && listOnly) {
    return (
      <span
        className={cn(
          'inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-2 py-0.5 text-xs font-medium whitespace-nowrap text-muted-foreground',
          className,
        )}
      >
        List only
      </span>
    )
  }
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap',
        programme ? 'border-border bg-background text-foreground' : 'border-dashed border-amber-400 text-amber-700 dark:text-amber-400',
        PROGRAMME_VARS,
        className,
      )}
    >
      <span className="h-2 w-2 rounded-full" style={{ background: programmeVar(programme) }} />
      {programme ? PROGRAMME_LABELS[programme] : 'No programme'}
    </span>
  )
}

function FacebookGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="12" fill="#1877F2" />
      <path
        fill="#fff"
        d="M13.4 19.5v-6.2h2.1l.3-2.4h-2.4V9.4c0-.7.2-1.2 1.2-1.2h1.3V6.1c-.2 0-1-.1-1.9-.1-1.9 0-3.2 1.2-3.2 3.3v1.8H8.7v2.4h2.1v6.2h2.6z"
      />
    </svg>
  )
}

function InstagramGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="meta-ig" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#FEDA75" />
          <stop offset=".35" stopColor="#FA7E1E" />
          <stop offset=".6" stopColor="#D62976" />
          <stop offset="1" stopColor="#4F5BD5" />
        </linearGradient>
      </defs>
      <rect width="24" height="24" rx="6" fill="url(#meta-ig)" />
      <rect x="5.5" y="5.5" width="13" height="13" rx="4" fill="none" stroke="#fff" strokeWidth="1.7" />
      <circle cx="12" cy="12" r="3.1" fill="none" stroke="#fff" strokeWidth="1.7" />
      <circle cx="16.3" cy="7.7" r="1" fill="#fff" />
    </svg>
  )
}

function OtherGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="12" fill="#64748B" />
      <circle cx="12" cy="12" r="4" fill="#fff" />
    </svg>
  )
}

export function PlatformIcon({ platform, className = 'h-4 w-4' }: { platform: MetaPlatform; className?: string }) {
  if (platform === 'facebook') return <FacebookGlyph className={className} />
  if (platform === 'instagram') return <InstagramGlyph className={className} />
  return <OtherGlyph className={className} />
}

export function PlatformBadge({ platform }: { platform: MetaPlatform }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap">
      <PlatformIcon platform={platform} />
      {PLATFORM_LABELS[platform]}
    </span>
  )
}

const STATUS: Record<MetaLeadStatus, { label: string; className: string }> = {
  processed: { label: 'In CRM', className: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400' },
  needs_programme: { label: 'Needs programme', className: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-400' },
  failed: { label: 'Failed', className: 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-400' },
  pending: { label: 'Waiting', className: 'bg-slate-100 text-slate-700 dark:bg-slate-500/15 dark:text-slate-300' },
  processing: { label: 'Processing', className: 'bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-400' },
  dry_run: { label: 'Dry run', className: 'bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300' },
}

/** In the CRM as a contact, but no deal: it missed IFG's deal criteria. */
const NOT_QUALIFIED = { label: 'Not qualified', className: STATUS.needs_programme.className }

export function LeadStatusBadge({
  status,
  notQualified,
  title,
}: {
  status: MetaLeadStatus
  notQualified?: boolean
  title?: string
}) {
  const s = notQualified ? NOT_QUALIFIED : STATUS[status]
  return (
    <span title={title} className={cn('inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap', s.className)}>
      {s.label}
    </span>
  )
}

export function fmtDateTime(iso: string | null | undefined) {
  if (!iso) return '—'
  return new Date(iso).toLocaleString(undefined, {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  })
}

/** "24 Nov, 23:31" this year, "24 Nov 2025" before: fits a table column. */
export function fmtShortDateTime(iso: string | null | undefined) {
  if (!iso) return '—'
  const d = new Date(iso)
  if (d.getFullYear() !== new Date().getFullYear()) {
    return d.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' })
  }
  return d.toLocaleString(undefined, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
}

export function fmtDate(iso: string | null | undefined) {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' })
}

/** Date-range presets shared by the Leads, Campaigns and Reports tabs. */
export const RANGE_OPTIONS = [
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: '90d', label: 'Last 90 days' },
  { value: 'year', label: 'This year' },
  { value: 'all', label: 'All time' },
] as const
export type RangeValue = (typeof RANGE_OPTIONS)[number]['value']

export function rangeStart(range: RangeValue): string | null {
  const now = new Date()
  if (range === 'all') return null
  if (range === 'year') return new Date(Date.UTC(now.getUTCFullYear(), 0, 1)).toISOString()
  const days = range === '7d' ? 7 : range === '30d' ? 30 : 90
  return new Date(now.getTime() - days * 86_400_000).toISOString()
}
