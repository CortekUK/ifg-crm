/**
 * Meta lead export files (Leads Center "Download" or Ads Manager "Download
 * leads"), parsed into the same shape the API returns.
 *
 * Two quirks of those files:
 *   - Ads Manager writes UTF-16 little-endian, tab-separated. Read as UTF-8
 *     it is a column of nulls. decodeMetaExport() handles both encodings, and
 *     parseCSV already detects tabs.
 *   - Ids carry a type prefix ("l:123" lead, "ag:" ad, "as:" ad set, "c:"
 *     campaign, "f:" form) and phones a "p:" prefix. Stripped, so a lead
 *     imported from CSV has the same id as the one the API returns and the
 *     two can never both be stored.
 */
import { parseCSV } from '@/lib/utils/csv'
import { normalisePlatform } from './mapping'
import type { MetaFieldDatum, MetaPlatform } from '@/lib/types/meta'

export interface MetaLeadRecord {
  leadgen_id: string
  created_time: string | null
  ad_id: string | null
  ad_name: string | null
  adset_id: string | null
  adset_name: string | null
  campaign_id: string | null
  campaign_name: string | null
  form_id: string | null
  form_name: string | null
  page_id: string | null
  is_organic: boolean | null
  platform: MetaPlatform
  field_data: MetaFieldDatum[]
}

/** Columns that describe the lead rather than answer a question. */
const META_COLUMNS = new Set([
  'id', 'created_time', 'ad_id', 'ad_name', 'adset_id', 'adset_name',
  'campaign_id', 'campaign_name', 'form_id', 'form_name', 'is_organic',
  'platform', 'page_id', 'page_name', 'lead_status', 'inbox_url',
  'retailer_item_id', 'partner_name', 'vehicle', 'home_listing',
  'lead_id', 'leadgen_id', 'date_created', 'created',
])

export function decodeMetaExport(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  // No BOM but every other byte null in the first line: UTF-16LE anyway.
  const sample = bytes.subarray(0, Math.min(bytes.length, 200))
  let nulls = 0
  for (let i = 1; i < sample.length; i += 2) if (sample[i] === 0) nulls++
  if (sample.length > 8 && nulls > sample.length / 4) return new TextDecoder('utf-16le').decode(bytes)
  return new TextDecoder('utf-8').decode(bytes)
}

function stripIdPrefix(v: string | undefined): string | null {
  const t = (v ?? '').trim()
  if (!t) return null
  return t.replace(/^[a-z]{1,3}:/i, '') || null
}

function text(v: string | undefined): string | null {
  const t = (v ?? '').trim()
  return t || null
}

function toIsoTime(v: string | undefined): string | null {
  const t = (v ?? '').trim()
  if (!t) return null
  // "2026-09-14T10:22:01+0100" is what Meta writes; Date wants "+01:00".
  const fixed = t.replace(/([+-]\d{2})(\d{2})$/, '$1:$2')
  const d = new Date(fixed)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

export interface MetaExportParseResult {
  leads: MetaLeadRecord[]
  /** Rows with no usable answers at all, skipped. */
  skipped: number
  questionColumns: string[]
}

export function parseMetaExport(raw: string): MetaExportParseResult {
  const { headers, rows } = parseCSV(raw)
  const keys = headers.map((h) => h.trim().replace(/^\uFEFF/, '').toLowerCase())
  const idx = (name: string) => keys.indexOf(name)
  const questionCols = keys
    .map((k, i) => ({ k, i }))
    .filter(({ k }) => k && !META_COLUMNS.has(k))

  const leads: MetaLeadRecord[] = []
  let skipped = 0

  for (const row of rows) {
    const get = (name: string) => {
      const i = idx(name)
      return i >= 0 ? row[i] : undefined
    }
    const field_data: MetaFieldDatum[] = []
    for (const { k, i } of questionCols) {
      const v = (row[i] ?? '').trim()
      if (!v) continue
      field_data.push({ name: headers[i].trim(), values: [k.includes('phone') ? v.replace(/^p:/i, '') : v] })
    }
    if (field_data.length === 0) {
      skipped++
      continue
    }

    const email = field_data.find((d) => /e-?mail/i.test(d.name))?.values[0]?.toLowerCase()
    const formId = stripIdPrefix(get('form_id'))
    const leadgenId =
      stripIdPrefix(get('id') ?? get('lead_id') ?? get('leadgen_id')) ??
      // An export without ids still must not import the same person twice.
      `csv:${formId ?? 'form'}:${email ?? field_data.map((d) => d.values[0]).join('|')}`

    const organic = text(get('is_organic'))
    leads.push({
      leadgen_id: leadgenId,
      created_time: toIsoTime(get('created_time') ?? get('date_created') ?? get('created')),
      ad_id: stripIdPrefix(get('ad_id')),
      ad_name: text(get('ad_name')),
      adset_id: stripIdPrefix(get('adset_id')),
      adset_name: text(get('adset_name')),
      campaign_id: stripIdPrefix(get('campaign_id')),
      campaign_name: text(get('campaign_name')),
      form_id: formId,
      form_name: text(get('form_name')),
      page_id: stripIdPrefix(get('page_id')),
      is_organic: organic == null ? null : organic === '1' || organic.toLowerCase() === 'true',
      platform: normalisePlatform(get('platform')),
      field_data,
    })
  }

  return { leads, skipped, questionColumns: questionCols.map(({ i }) => headers[i].trim()) }
}
