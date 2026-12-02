'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useToast } from '@/lib/hooks/use-toast'
import {
  backfillMetaForm,
  drainMetaQueue,
  useMetaFormCounts,
  useMetaForms,
  useMetaSync,
  useUpdateMetaForm,
} from '@/lib/hooks/useMeta'
import { useQueryClient } from '@tanstack/react-query'
import { CRM_FIELD_LABELS, PROGRAMME_LABELS, effectiveFieldMap, humaniseKey } from '@/lib/meta/mapping'
import type { MetaCrmField, MetaLeadForm, MetaProgramme } from '@/lib/types/meta'
import { PROGRAMME_ORDER, fmtDateTime } from './shared'
import { Download, Loader2, RefreshCw, SlidersHorizontal } from 'lucide-react'

const NONE = '__none'
const LIST = 'list'

/**
 * Each Instant Form, the programme its leads go to, and how its questions
 * map onto contact fields. Choosing a programme here is the confirmed answer;
 * until then the CRM guesses from the form and campaign names.
 */
export function MetaFormsTab({ canReachMeta }: { canReachMeta: boolean }) {
  const { data: forms = [], isLoading } = useMetaForms()
  const { data: counts = {} } = useMetaFormCounts()
  const update = useUpdateMetaForm()
  const sync = useMetaSync()
  const qc = useQueryClient()
  const { toast } = useToast()
  const [mapping, setMapping] = useState<MetaLeadForm | null>(null)
  const [pulling, setPulling] = useState<MetaLeadForm | null>(null)

  const setProgramme = async (f: MetaLeadForm, value: string) => {
    const programme = value === NONE ? null : (value as MetaProgramme | 'list')
    try {
      const r = await update.mutateAsync({ formId: f.form_id, programme, reprocess: true })
      toast({
        title: 'Programme saved',
        description: r.reprocessed
          ? `${r.reprocessed} waiting lead${r.reprocessed === 1 ? '' : 's'} from this form run again.`
          : undefined,
      })
    } catch (err) {
      toast({ title: 'Could not save', description: err instanceof Error ? err.message : String(err), variant: 'destructive' })
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          Choose which programme each form feeds. Leads go to that programme&apos;s pipeline and automation.
        </p>
        <Button
          variant="outline"
          size="sm"
          disabled={!canReachMeta || sync.isPending}
          title={canReachMeta ? undefined : 'Needs the Meta access token (Connection tab)'}
          onClick={async () => {
            try {
              const r = await sync.mutateAsync()
              toast({
                title: `Found ${r.forms} form${r.forms === 1 ? '' : 's'} on ${r.pages} page${r.pages === 1 ? '' : 's'}`,
                description: r.errors.length ? r.errors.join('\n') : undefined,
                variant: r.errors.length ? 'destructive' : 'default',
              })
            } catch (err) {
              toast({ title: 'Could not reach Meta', description: err instanceof Error ? err.message : String(err), variant: 'destructive' })
            }
          }}
        >
          {sync.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1.5 h-4 w-4" />}
          Sync forms from Meta
        </Button>
      </div>

      <div className="rounded-xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Form</TableHead>
              <TableHead>Programme</TableHead>
              <TableHead className="hidden text-right sm:table-cell">Leads</TableHead>
              <TableHead className="hidden md:table-cell">Status</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow><TableCell colSpan={5}><Skeleton className="h-6 w-full" /></TableCell></TableRow>
            ) : forms.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="whitespace-normal py-10 text-center text-sm text-muted-foreground">
                  No forms yet. They appear when the first lead arrives, when a CSV is imported, or with Sync forms from Meta.
                </TableCell>
              </TableRow>
            ) : (
              forms.map((f) => {
                const c = counts[f.form_id]
                return (
                  <TableRow key={f.form_id}>
                    <TableCell className="max-w-[280px]">
                      <div className="truncate font-medium">{f.name ?? `Form ${f.form_id}`}</div>
                      <div className="font-mono text-[11px] text-muted-foreground">{f.form_id}</div>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <Select
                          value={f.programme ?? (f.programme_confirmed ? LIST : NONE)}
                          onValueChange={(v) => setProgramme(f, v)}
                          disabled={update.isPending}
                        >
                          <SelectTrigger className="h-8 w-[170px]"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value={NONE}>Not set</SelectItem>
                            {PROGRAMME_ORDER.map((p) => (
                              <SelectItem key={p} value={p}>{PROGRAMME_LABELS[p]}</SelectItem>
                            ))}
                            <SelectItem value={LIST}>List only (no pipeline)</SelectItem>
                          </SelectContent>
                        </Select>
                        {f.programme && !f.programme_confirmed && (
                          <span className="text-[11px] text-amber-700 dark:text-amber-400" title="Guessed from the form name. Pick it to confirm.">guess</span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="hidden text-right tabular-nums sm:table-cell">
                      {c?.total ?? 0}
                      {c?.waiting ? <div className="text-[11px] text-amber-700 dark:text-amber-400">{c.waiting} waiting</div> : null}
                    </TableCell>
                    <TableCell className="hidden text-sm capitalize text-muted-foreground md:table-cell">
                      {f.status?.toLowerCase() ?? '—'}
                      {f.synced_at && <div className="text-[11px] normal-case">synced {fmtDateTime(f.synced_at)}</div>}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="sm" onClick={() => setMapping(f)}>
                          <SlidersHorizontal className="mr-1.5 h-4 w-4" /> Fields
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={!canReachMeta || !f.page_id}
                          title={!canReachMeta ? 'Needs the Meta access token' : !f.page_id ? 'Page unknown (imported from CSV): sync forms first' : undefined}
                          onClick={() => setPulling(f)}
                        >
                          <Download className="mr-1.5 h-4 w-4" /> Pull past leads
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })
            )}
          </TableBody>
        </Table>
      </div>

      <FieldMapDialog form={mapping} onClose={() => setMapping(null)} />
      <PullDialog
        form={pulling}
        onClose={() => setPulling(null)}
        onDone={() => {
          for (const k of ['meta-leads', 'meta-report', 'meta-form-counts', 'meta-status']) qc.invalidateQueries({ queryKey: [k] })
        }}
      />
    </div>
  )
}

const TARGETS = Object.keys(CRM_FIELD_LABELS) as MetaCrmField[]

function FieldMapDialog({ form, onClose }: { form: MetaLeadForm | null; onClose: () => void }) {
  const update = useUpdateMetaForm()
  const { toast } = useToast()
  const [draft, setDraft] = useState<Record<string, MetaCrmField>>({})
  const [loadedFor, setLoadedFor] = useState<string | null>(null)

  if (form && loadedFor !== form.form_id) {
    setLoadedFor(form.form_id)
    setDraft(effectiveFieldMap(form.questions ?? [], form.field_map))
  }
  const keys = form ? Object.keys(draft) : []
  const labelFor = (k: string) => form?.questions?.find((q) => q.key === k)?.label || humaniseKey(k)

  return (
    <Dialog open={!!form} onOpenChange={(o) => { if (!o) { onClose(); setLoadedFor(null) } }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Field mapping</DialogTitle>
          <DialogDescription>
            {form?.name ?? 'Form'}: which contact field each question fills. Standard questions are matched
            automatically; check the custom ones.
          </DialogDescription>
        </DialogHeader>
        {keys.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            The questions are not known yet. They load when the CRM can read the form from Meta. Leads still come in
            meanwhile, matched by question name.
          </p>
        ) : (
          <div className="space-y-2">
            {keys.map((k) => (
              <div key={k} className="flex flex-col gap-1 rounded-lg border p-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">{labelFor(k)}</div>
                  <div className="truncate font-mono text-[11px] text-muted-foreground">{k}</div>
                </div>
                <Select value={draft[k]} onValueChange={(v) => setDraft((d) => ({ ...d, [k]: v as MetaCrmField }))}>
                  <SelectTrigger className="h-8 sm:w-[200px]"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {TARGETS.map((t) => (
                      <SelectItem key={t} value={t}>{CRM_FIELD_LABELS[t]}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ))}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button
            disabled={!form || keys.length === 0 || update.isPending}
            onClick={async () => {
              if (!form) return
              try {
                await update.mutateAsync({ formId: form.form_id, field_map: draft })
                toast({ title: 'Mapping saved', description: 'Applies to new leads from this form.' })
                onClose()
                setLoadedFor(null)
              } catch (err) {
                toast({ title: 'Could not save', description: err instanceof Error ? err.message : String(err), variant: 'destructive' })
              }
            }}
          >
            {update.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            Save mapping
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function PullDialog({ form, onClose, onDone }: { form: MetaLeadForm | null; onClose: () => void; onDone: () => void }) {
  const [startAutomations, setStartAutomations] = useState(false)
  const [phase, setPhase] = useState<'idle' | 'fetching' | 'processing' | 'done'>('idle')
  const [progress, setProgress] = useState('')
  const [error, setError] = useState<string | null>(null)

  const close = () => {
    if (phase === 'fetching' || phase === 'processing') return
    setPhase('idle')
    setProgress('')
    setError(null)
    setStartAutomations(false)
    onClose()
  }

  const start = async () => {
    if (!form) return
    setError(null)
    try {
      setPhase('fetching')
      const r = await backfillMetaForm(form.form_id, !startAutomations, (n) => setProgress(`${n} new leads fetched…`))
      setPhase('processing')
      setProgress(`${r.stored} new, ${r.duplicates} already here. Adding to the CRM…`)
      const done = await drainMetaQueue((n, left) => setProgress(`${n} processed, ${left} to go…`))
      setProgress(`${r.stored} new lead${r.stored === 1 ? '' : 's'} fetched, ${r.duplicates} already here, ${done} processed.`)
      setPhase('done')
      onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setPhase('idle')
    }
  }

  return (
    <Dialog open={!!form} onOpenChange={(o) => !o && close()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Pull past leads</DialogTitle>
          <DialogDescription>
            Fetch every lead Meta still holds for {form?.name ?? 'this form'}. Leads already in the CRM are skipped, and
            contacts are matched by email, so nobody is added twice.
          </DialogDescription>
        </DialogHeader>
        <label className="flex items-start gap-2 rounded-lg border p-3 text-sm">
          <Checkbox checked={startAutomations} onCheckedChange={(v) => setStartAutomations(v === true)} disabled={phase !== 'idle'} />
          <span>
            Start the automation emails for these leads
            <span className="block text-xs text-muted-foreground">
              Off by default: deals are created, but people who enquired weeks ago don&apos;t get a welcome sequence today,
              and recruiters don&apos;t get one alert per lead.
            </span>
          </span>
        </label>
        {progress && <p className="text-sm text-muted-foreground">{progress}</p>}
        {error && <p className="text-sm text-red-600">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={close} disabled={phase === 'fetching' || phase === 'processing'}>
            {phase === 'done' ? 'Close' : 'Cancel'}
          </Button>
          {phase !== 'done' && (
            <Button onClick={start} disabled={phase !== 'idle'}>
              {phase !== 'idle' && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              Pull leads
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
