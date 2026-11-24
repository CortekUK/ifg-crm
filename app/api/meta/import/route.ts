import { NextRequest, NextResponse } from 'next/server'
import { adminServiceClient, errorJson } from '@/lib/meta/admin-route'
import { importRecords } from '@/lib/meta/ingest'
import type { MetaLeadRecord } from '@/lib/meta/csv'
import type { MetaProgramme } from '@/lib/types/meta'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * Meta CSV import, sent from the browser in chunks (the file is parsed there).
 *
 *   { preview: true, leadgen_ids, emails }
 *       → how many are already stored as Meta leads, and how many are
 *         already contacts. Writes nothing.
 *   { records, quiet, dryRun, formProgrammes }
 *       → stores the leads (duplicates skipped; dryRun stores them as dry
 *         runs that create nothing). Processing follows through
 *         /api/meta/process.
 */
export async function POST(request: NextRequest) {
  const { supabase, error } = await adminServiceClient()
  if (error) return error
  const body = (await request.json().catch(() => ({}))) as {
    preview?: boolean
    leadgen_ids?: string[]
    emails?: string[]
    records?: MetaLeadRecord[]
    quiet?: boolean
    dryRun?: boolean
    formProgrammes?: Record<string, MetaProgramme | null>
  }

  try {
    if (body.preview) {
      const ids = (body.leadgen_ids ?? []).slice(0, 1000)
      const emails = [...new Set((body.emails ?? []).map((e) => e.toLowerCase().trim()).filter(Boolean))].slice(0, 1000)
      const [stored, contacts] = await Promise.all([
        ids.length
          ? supabase.from('meta_leads').select('leadgen_id').in('leadgen_id', ids)
          : Promise.resolve({ data: [] as { leadgen_id: string }[] }),
        emails.length
          ? supabase.from('contacts').select('email').in('email', emails)
          : Promise.resolve({ data: [] as { email: string }[] }),
      ])
      return NextResponse.json({
        alreadyImported: (stored.data ?? []).length,
        existingContacts: (contacts.data ?? []).length,
      })
    }

    const records = (body.records ?? []).slice(0, 1000)
    if (records.length === 0) return NextResponse.json({ error: 'No records' }, { status: 400 })
    const r = await importRecords(supabase, records, {
      quiet: body.quiet !== false,
      dryRun: body.dryRun === true,
      formProgrammes: body.formProgrammes ?? {},
    })
    return NextResponse.json({ inserted: r.inserted.length, duplicates: r.duplicates })
  } catch (err) {
    return errorJson(err)
  }
}
