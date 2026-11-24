'use client'

import { useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { decodeMetaExport, parseMetaExport, type MetaLeadRecord } from '@/lib/meta/csv'
import { PROGRAMME_LABELS, guessProgramme } from '@/lib/meta/mapping'
import { drainMetaQueue, metaPost } from '@/lib/hooks/useMeta'
import type { MetaProgramme } from '@/lib/types/meta'
import { PROGRAMME_ORDER } from './shared'
import { FileUp, Loader2 } from 'lucide-react'

const NONE = '__none'

interface FormGroup {
  key: string
  name: string
  count: number
  campaigns: string[]
}

/**
 * Import a lead export downloaded from Meta (Leads Center or Ads Manager).
 * For leads Meta no longer serves through the API, and for bringing real
 * leads in before API access is granted. Leads go through exactly the same
 * processing as live ones.
 */
export function MetaImportDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient()
  const fileRef = useRef<HTMLInputElement>(null)
  const [fileName, setFileName] = useState<string | null>(null)
  const [records, setRecords] = useState<MetaLeadRecord[]>([])
  const [skipped, setSkipped] = useState(0)
  const [programmes, setProgrammes] = useState<Record<string, MetaProgramme | null>>({})
  const [preview, setPreview] = useState<{ alreadyImported: number; existingContacts: number } | null>(null)
  const [startAutomations, setStartAutomations] = useState(false)
  // On by default: the first import of a file is a preview. Unticking it
  // creates real contacts and deals in the CRM.
  const [dryRun, setDryRun] = useState(true)
  const [phase, setPhase] = useState<'pick' | 'review' | 'importing' | 'done'>('pick')
  const [progress, setProgress] = useState('')
  const [error, setError] = useState<string | null>(null)

  const groups: FormGroup[] = useMemo(() => {
    const m = new Map<string, FormGroup>()
    for (const r of records) {
      const key = r.form_id ?? `name:${r.form_name}`
      const g = m.get(key) ?? { key, name: r.form_name ?? (r.form_id ? `Form ${r.form_id}` : 'Unnamed form'), count: 0, campaigns: [] }
      g.count++
      if (r.campaign_name && !g.campaigns.includes(r.campaign_name)) g.campaigns.push(r.campaign_name)
      m.set(key, g)
    }
    return [...m.values()].sort((a, b) => b.count - a.count)
  }, [records])

  const reset = () => {
    setFileName(null)
    setRecords([])
    setSkipped(0)
    setProgrammes({})
    setPreview(null)
    setStartAutomations(false)
    setDryRun(true)
    setPhase('pick')
    setProgress('')
    setError(null)
    if (fileRef.current) fileRef.current.value = ''
  }

  const onFile = async (file: File) => {
    setError(null)
    try {
      const parsed = parseMetaExport(decodeMetaExport(await file.arrayBuffer()))
      if (parsed.leads.length === 0) {
        setError('No leads found in this file. Use the CSV downloaded from Meta Leads Center or Ads Manager.')
        return
      }
      setFileName(file.name)
      setRecords(parsed.leads)
      setSkipped(parsed.skipped)
      const guesses: Record<string, MetaProgramme | null> = {}
      for (const r of parsed.leads) {
        const key = r.form_id ?? `name:${r.form_name}`
        if (!(key in guesses)) guesses[key] = guessProgramme(r.form_name, r.campaign_name, r.adset_name, r.ad_name)
      }
      setProgrammes(guesses)
      setPhase('review')
      const emails = parsed.leads
        .map((l) => l.field_data.find((d) => /e-?mail/i.test(d.name))?.values[0])
        .filter(Boolean) as string[]
      setPreview(
        await metaPost('/api/meta/import', {
          preview: true,
          leadgen_ids: parsed.leads.map((l) => l.leadgen_id).slice(0, 1000),
          emails: emails.slice(0, 1000),
        }),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const runImport = async () => {
    setError(null)
    setPhase('importing')
    try {
      let inserted = 0
      let duplicates = 0
      for (let i = 0; i < records.length; i += 300) {
        const r = await metaPost<{ inserted: number; duplicates: number }>('/api/meta/import', {
          records: records.slice(i, i + 300),
          quiet: !startAutomations,
          dryRun,
          formProgrammes: programmes,
        })
        inserted += r.inserted
        duplicates += r.duplicates
        setProgress(`Stored ${Math.min(i + 300, records.length)} of ${records.length}…`)
      }
      setProgress(`${inserted} new, ${duplicates} already imported. Adding to the CRM…`)
      const done = await drainMetaQueue((n, left) => setProgress(`${n} processed, ${left} to go…`))
      setProgress(
        dryRun
          ? `${inserted} lead${inserted === 1 ? '' : 's'} stored as a dry run (${duplicates} already here). Nothing was created: open a lead to see what it would do.`
          : `${inserted} lead${inserted === 1 ? '' : 's'} imported (${duplicates} already here), ${done} processed.`,
      )
      setPhase('done')
      for (const k of ['meta-leads', 'meta-report', 'meta-forms', 'meta-form-counts', 'meta-status']) {
        qc.invalidateQueries({ queryKey: [k] })
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setPhase('review')
    }
  }

  const busy = phase === 'importing'

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (busy) return
        if (!o) reset()
        onOpenChange(o)
      }}
    >
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Import leads from Meta</DialogTitle>
          <DialogDescription>
            Upload the file downloaded from Meta Leads Center or Ads Manager (CSV or the tab-separated export). Each lead
            is labelled as Meta, given its programme, and added to contacts, lists and the pipeline.
          </DialogDescription>
        </DialogHeader>

        {phase === 'pick' && (
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed p-8 text-center text-sm text-muted-foreground hover:bg-muted/40"
          >
            <FileUp className="h-8 w-8" />
            Choose a Meta lead export
          </button>
        )}
        <input
          ref={fileRef}
          type="file"
          accept=".csv,.tsv,.txt,text/csv"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void onFile(f)
          }}
        />

        {phase !== 'pick' && (
          <div className="space-y-4">
            <div className="rounded-lg bg-muted/50 p-3 text-sm">
              <div className="font-medium">{fileName}</div>
              <div className="text-muted-foreground">
                {records.length} lead{records.length === 1 ? '' : 's'}
                {skipped ? `, ${skipped} empty row${skipped === 1 ? '' : 's'} skipped` : ''}
                {preview && (
                  <>
                    {' · '}
                    {preview.alreadyImported} already imported · {preview.existingContacts} already contacts (they are updated, not duplicated)
                  </>
                )}
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-sm font-medium">Programme for each form</p>
              {groups.map((g) => (
                <div key={g.key} className="flex flex-col gap-2 rounded-lg border p-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">{g.name}</div>
                    <div className="truncate text-xs text-muted-foreground">
                      {g.count} lead{g.count === 1 ? '' : 's'}
                      {g.campaigns.length ? ` · ${g.campaigns.slice(0, 2).join(', ')}${g.campaigns.length > 2 ? '…' : ''}` : ''}
                    </div>
                  </div>
                  <Select
                    value={programmes[g.key] ?? NONE}
                    onValueChange={(v) => setProgrammes((p) => ({ ...p, [g.key]: v === NONE ? null : (v as MetaProgramme) }))}
                    disabled={busy || phase === 'done'}
                  >
                    <SelectTrigger className="h-8 sm:w-[180px]"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>Decide later</SelectItem>
                      {PROGRAMME_ORDER.map((p) => (
                        <SelectItem key={p} value={p}>{PROGRAMME_LABELS[p]}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ))}
              <p className="text-xs text-muted-foreground">
                &quot;Decide later&quot; still creates the contact; the deal is created when you choose the programme.
              </p>
            </div>

            <label className="flex items-start gap-2 rounded-lg border border-violet-300 bg-violet-50 p-3 text-sm dark:border-violet-500/30 dark:bg-violet-500/10">
              <Checkbox checked={dryRun} onCheckedChange={(v) => setDryRun(v === true)} disabled={busy || phase === 'done'} />
              <span>
                Dry run
                <span className="block text-xs text-muted-foreground">
                  Store the leads and show what each would do, without creating any contact or deal. Untick to import for
                  real; leads from a dry run are then converted, not duplicated.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2 rounded-lg border p-3 text-sm">
              <Checkbox checked={startAutomations} onCheckedChange={(v) => setStartAutomations(v === true)} disabled={busy || phase === 'done'} />
              <span>
                Start the automation emails for these leads
                <span className="block text-xs text-muted-foreground">
                  Off by default: deals are created without sending a welcome sequence to people who enquired some time ago,
                  and recruiters don&apos;t get one alert per lead.
                </span>
              </span>
            </label>
          </div>
        )}

        {progress && <p className="text-sm text-muted-foreground">{progress}</p>}
        {error && <p className="text-sm text-red-600">{error}</p>}

        <DialogFooter>
          {phase === 'done' ? (
            <Button onClick={() => { reset(); onOpenChange(false) }}>Close</Button>
          ) : (
            <>
              <Button variant="outline" disabled={busy} onClick={() => { reset(); onOpenChange(false) }}>Cancel</Button>
              {phase !== 'pick' && (
                <Button onClick={runImport} disabled={busy}>
                  {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                  {dryRun ? 'Dry run' : 'Import'} {records.length} lead{records.length === 1 ? '' : 's'}
                </Button>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
