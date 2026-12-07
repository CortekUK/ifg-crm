'use client'

import type { ReactNode } from 'react'
import Link from 'next/link'
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { useToast } from '@/lib/hooks/use-toast'
import { useMetaForms, useMetaLead, useMetaLeadAction } from '@/lib/hooks/useMeta'
import {
  PROGRAMME_LABELS,
  QUALIFYING_AGES,
  answerIssues,
  answerRows,
  effectiveFieldMap,
  isNotQualified,
  notQualifiedReasons,
} from '@/lib/meta/mapping'
import type { MetaProgramme } from '@/lib/types/meta'
import { LeadStatusBadge, PlatformBadge, ProgrammeBadge, PROGRAMME_ORDER, fmtDateTime } from './shared'
import { AlertTriangle, ExternalLink, Loader2, RotateCw, User, Briefcase, FlaskConical, UserX } from 'lucide-react'

function Row({ label, issue, children }: { label: string; issue?: string; children: ReactNode }) {
  return (
    <div
      className={cn(
        'flex items-start justify-between gap-4 border-b border-border/60 py-2 last:border-0',
        // An answer that broke the deal criteria.
        issue && '-mx-3 border-l-2 border-l-amber-500 bg-amber-50 px-3 dark:bg-amber-500/10',
      )}
    >
      <span className="shrink-0 pt-0.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</span>
      <span className="flex flex-col items-end gap-1 break-words text-right text-sm text-foreground">
        <span>{children ?? '—'}</span>
        {issue && <IssueTag>{issue}</IssueTag>}
      </span>
    </div>
  )
}

function IssueTag({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center rounded-md bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
      {children}
    </span>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-1">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>
      <div className="rounded-lg border bg-card px-3">{children}</div>
    </section>
  )
}

export function MetaLeadDetailSheet({
  leadId,
  onClose,
  isAdmin,
}: {
  leadId: string | null
  onClose: () => void
  isAdmin: boolean
}) {
  const { data: lead, isLoading } = useMetaLead(leadId)
  const { data: forms = [] } = useMetaForms()
  const action = useMetaLeadAction()
  const { toast } = useToast()
  const form = forms.find((f) => f.form_id === lead?.form_id)
  const answers = answerRows(lead?.field_data, form?.questions ?? [])

  const run = async (v: Parameters<typeof action.mutateAsync>[0], done: string) => {
    try {
      const r = await action.mutateAsync(v)
      if (r.ok) toast({ title: done })
      else toast({ title: 'Not processed', description: r.error, variant: 'destructive' })
    } catch (err) {
      toast({ title: 'Something went wrong', description: err instanceof Error ? err.message : String(err), variant: 'destructive' })
    }
  }

  const preview = lead?.dry_run_preview
  const notQualified = !!lead && isNotQualified(lead)
  // Mark the answers that broke the deal criteria (also on a dry-run preview).
  const issues =
    lead?.programme && (notQualified || (lead.status === 'dry_run' && preview?.not_qualified?.length))
      ? answerIssues(
          lead.field_data,
          effectiveFieldMap(form?.questions ?? [], form?.field_map, (lead.field_data ?? []).map((d) => d.name)),
          lead.programme,
          new Date(lead.lead_created_at ?? lead.received_at),
        )
      : {}

  return (
    <Sheet open={!!leadId} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
        {isLoading || !lead ? (
          <div className="space-y-3 p-6">
            <Skeleton className="h-6 w-1/2" />
            <Skeleton className="h-40 w-full" />
          </div>
        ) : (
          <>
            <SheetHeader className="border-b">
              <div className="flex flex-wrap items-center gap-2">
                <PlatformBadge platform={lead.platform} />
                <ProgrammeBadge programme={lead.programme} listOnly={lead.programme_source === 'list'} />
                <LeadStatusBadge status={lead.status} notQualified={notQualified} />
              </div>
              <SheetTitle className="text-lg">{lead.full_name || lead.email || 'Meta lead'}</SheetTitle>
              <SheetDescription>Submitted {fmtDateTime(lead.lead_created_at)}</SheetDescription>
            </SheetHeader>

            <div className="space-y-5 p-4">
              {notQualified && (
                <div className="space-y-1.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                  <div className="flex items-center gap-2 font-medium">
                    <UserX className="h-4 w-4" /> Not qualified for a deal
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {notQualifiedReasons(lead.error).split(/, (?![^(]*\))/).map((r) => (
                      <IssueTag key={r}>{r.charAt(0).toUpperCase() + r.slice(1)}</IssueTag>
                    ))}
                  </div>
                  <p className="text-xs opacity-80">
                    The contact is in the CRM, but no deal was created and no emails were sent.
                    {lead.programme &&
                      ` ${PROGRAMME_LABELS[lead.programme]} needs a first and last name, email, phone, state or location, and age ${QUALIFYING_AGES[lead.programme][0]} to ${QUALIFYING_AGES[lead.programme][1]}.`}
                  </p>
                </div>
              )}

              {lead.error && !notQualified && (
                <div className="flex gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{lead.error}</span>
                </div>
              )}

              {lead.status === 'dry_run' && (
                <div className="space-y-2 rounded-lg border border-violet-200 bg-violet-50 p-3 text-sm text-violet-900 dark:border-violet-500/30 dark:bg-violet-500/10 dark:text-violet-200">
                  <div className="flex items-center gap-2 font-medium">
                    <FlaskConical className="h-4 w-4" /> Dry run: nothing was created
                  </div>
                  <p>This page is not live yet. If it were, this lead would:</p>
                  {preview && (
                    <ul className="list-disc space-y-0.5 pl-5">
                      <li>{preview.existing_contact ? 'update the existing contact' : 'create a new contact'} ({String(preview.contact.email)})</li>
                      <li>
                        {preview.would_create_deal
                          ? `create a deal in ${preview.pipeline}`
                          : preview.not_qualified?.length
                            ? `not create a deal: not qualified (${preview.not_qualified.join(', ')})`
                            : preview.existing_deal_in_pipeline
                              ? `not create a deal (already has one in ${preview.pipeline})`
                              : preview.programme
                                ? 'not create a deal: no active form automation for this programme'
                                : 'not create a deal: no programme yet'}
                      </li>
                      <li>join lists: {preview.lists.join(', ')}</li>
                      <li>get tags: {preview.tags.join(', ')}</li>
                    </ul>
                  )}
                </div>
              )}

              <Section title="Answers">
                {answers.length === 0 ? (
                  <p className="py-3 text-sm text-muted-foreground">
                    Not fetched from Meta yet. The answers appear once the CRM can read this lead.
                  </p>
                ) : (
                  answers.map((a) => (
                    <Row key={a.key} label={a.label} issue={issues[a.key]}>
                      {a.value}
                    </Row>
                  ))
                )}
              </Section>

              <Section title="Ad">
                <Row label="Campaign">{lead.campaign_name}</Row>
                <Row label="Ad set">{lead.adset_name}</Row>
                <Row label="Ad">{lead.ad_name}</Row>
                <Row label="Form">{lead.form_name ?? lead.form_id}</Row>
                <Row label="Organic">{lead.is_organic == null ? '—' : lead.is_organic ? 'Yes' : 'No'}</Row>
                <Row label="Meta lead id">
                  <span className="font-mono text-xs">{lead.leadgen_id}</span>
                </Row>
              </Section>

              <Section title="CRM">
                <Row label="Programme">
                  {lead.programme
                    ? PROGRAMME_LABELS[lead.programme]
                    : lead.programme_source === 'list'
                      ? `List only: ${lead.form_name ?? 'form list'}`
                      : 'Not decided'}
                  {lead.programme_source && lead.programme_source !== 'list' && (
                    <span className="ml-1 text-xs text-muted-foreground">
                      ({{ form: 'from form', campaign: 'from campaign name', manual: 'set by hand', hold: 'decide later' }[lead.programme_source] ?? lead.programme_source})
                    </span>
                  )}
                </Row>
                <Row label="Pipeline">{lead.deal?.pipeline?.name}</Row>
                <Row label="Owner">{lead.deal?.deal_owner?.full_name}</Row>
                <Row label="Arrived by">
                  {{ webhook: 'Live (webhook)', poll: 'Catch-up sync', backfill: 'Pulled past leads', csv: 'CSV import', test: 'Test' }[lead.origin]}
                  {lead.quiet && <span className="ml-1 text-xs text-muted-foreground">(no automation emails)</span>}
                </Row>
                <Row label="Processed">{fmtDateTime(lead.processed_at)}</Row>
              </Section>

              <div className="flex flex-wrap gap-2">
                {lead.contact_id && (
                  <Button asChild variant="outline" size="sm">
                    <Link href={`/contacts?id=${lead.contact_id}`}>
                      <User className="mr-1.5 h-4 w-4" /> Open contact <ExternalLink className="ml-1 h-3 w-3" />
                    </Link>
                  </Button>
                )}
                {lead.deal_id && (
                  <Button asChild variant="outline" size="sm">
                    <Link href={`/pipelines?dealId=${lead.deal_id}`}>
                      <Briefcase className="mr-1.5 h-4 w-4" /> Open deal <ExternalLink className="ml-1 h-3 w-3" />
                    </Link>
                  </Button>
                )}
              </div>

              {isAdmin && (
                <section className="space-y-3 rounded-lg border p-3">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Admin</h3>
                  <div className="space-y-1.5">
                    <p className="text-sm">Programme</p>
                    <Select
                      value={lead.programme ?? undefined}
                      onValueChange={(v) =>
                        run({ id: lead.id, action: 'set_programme', programme: v as MetaProgramme }, 'Programme saved')
                      }
                      disabled={action.isPending}
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="Choose a programme" />
                      </SelectTrigger>
                      <SelectContent>
                        {PROGRAMME_ORDER.map((p) => (
                          <SelectItem key={p} value={p}>{PROGRAMME_LABELS[p]}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-xs text-muted-foreground">
                      Creates the deal in that programme&apos;s pipeline. A deal already in another pipeline stays where it is.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {(['failed', 'needs_programme', 'pending', 'dry_run'].includes(lead.status) || notQualified) && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={action.isPending}
                        onClick={() => run({ id: lead.id, action: 'reprocess' }, 'Lead run again')}
                      >
                        {action.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <RotateCw className="mr-1.5 h-4 w-4" />}
                        {notQualified ? 'Check again' : 'Try again'}
                      </Button>
                    )}
                    {notQualified && (
                      <Button
                        size="sm"
                        disabled={action.isPending}
                        onClick={() => {
                          if (window.confirm('Create the deal anyway? It assigns a recruiter and starts the automation emails to this address.')) {
                            run({ id: lead.id, action: 'create_deal' }, 'Deal created')
                          }
                        }}
                      >
                        Create deal anyway
                      </Button>
                    )}
                    {lead.status === 'dry_run' && (
                      <Button
                        size="sm"
                        disabled={action.isPending}
                        onClick={() => {
                          if (window.confirm('Process this lead for real? It creates the contact and deal and starts the automation emails to this address.')) {
                            run({ id: lead.id, action: 'process_live' }, 'Processed for real')
                          }
                        }}
                      >
                        Process for real
                      </Button>
                    )}
                  </div>
                </section>
              )}
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}
