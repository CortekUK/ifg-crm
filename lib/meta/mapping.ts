/**
 * Pure translation of a Meta lead into CRM terms. No database, no network, so
 * it runs the same on the server, in the CSV import dialog, and in
 * scripts/verify-meta-mapping.mjs.
 */
import type { ContactInput } from '@/lib/forms/process-submission'
import type {
  MetaCrmField,
  MetaFieldDatum,
  MetaFormQuestion,
  MetaPlatform,
  MetaProgramme,
} from '@/lib/types/meta'

export const PROGRAMME_LABELS: Record<MetaProgramme, string> = {
  summer: 'Summer Residency',
  gapyear: 'Gap Year',
  university: 'University',
}

export const PLATFORM_LABELS: Record<MetaPlatform, string> = {
  facebook: 'Facebook',
  instagram: 'Instagram',
  messenger: 'Messenger',
  audience_network: 'Audience Network',
  unknown: 'Meta',
}

export const CRM_FIELD_LABELS: Record<MetaCrmField, string> = {
  full_name: 'Full name',
  first_name: 'First name',
  last_name: 'Last name',
  email: 'Email',
  phone: 'Phone',
  date_of_birth: 'Date of birth',
  gender: 'Gender',
  country: 'Country',
  state: 'State / region',
  position: 'Position',
  graduation_year: 'Graduation year',
  expected_year_of_entry: 'Year of entry',
  length_of_stay: 'Length of stay',
  ignore: 'Keep on the lead only',
}

/** Meta sends fb / ig in the API and the CSV; accept the long forms too. */
export function normalisePlatform(raw: unknown): MetaPlatform {
  const v = String(raw ?? '').trim().toLowerCase()
  if (v === 'fb' || v === 'facebook') return 'facebook'
  if (v === 'ig' || v === 'instagram') return 'instagram'
  if (v === 'msgr' || v === 'messenger' || v === 'ms') return 'messenger'
  if (v === 'an' || v === 'audience_network' || v === 'audience network') return 'audience_network'
  return 'unknown'
}

/**
 * The programme a lead belongs to, guessed from names Jake gives his forms,
 * campaigns, ad sets and ads. The first text that names a programme wins, so
 * pass them most-specific first (form, then campaign, ad set, ad).
 *
 * Only a guess: a form's programme confirmed on the Forms tab always beats it.
 */
export function guessProgramme(...texts: (string | null | undefined)[]): MetaProgramme | null {
  for (const raw of texts) {
    const t = (raw ?? '').toLowerCase()
    if (!t) continue
    if (/\bgap\b|gap[\s_-]?year|gapyear/.test(t)) return 'gapyear'
    if (/summer|residency/.test(t)) return 'summer'
    if (/universit|\buni\b|college|uclan|degree|scholarship/.test(t)) return 'university'
  }
  return null
}

/** Meta's standard question keys, which mean the same thing on every form. */
const STANDARD_KEYS: Record<string, MetaCrmField> = {
  full_name: 'full_name',
  first_name: 'first_name',
  last_name: 'last_name',
  email: 'email',
  work_email: 'email',
  phone_number: 'phone',
  phone: 'phone',
  work_phone_number: 'phone',
  date_of_birth: 'date_of_birth',
  dob: 'date_of_birth',
  gender: 'gender',
  country: 'country',
  state: 'state',
  province: 'state',
}

/**
 * Best guess for one question, from its key and label. Custom questions are
 * whatever Jake typed, so this reads the wording; the Forms tab overrides it.
 */
export function guessCrmField(key: string, label?: string | null): MetaCrmField {
  const k = key.trim().toLowerCase()
  if (STANDARD_KEYS[k]) return STANDARD_KEYS[k]
  const t = `${k.replace(/_/g, ' ')} ${(label ?? '').toLowerCase()}`
  if (/e-?mail/.test(t)) return 'email'
  if (/phone|mobile|whats ?app|contact number/.test(t)) return 'phone'
  if (/date of birth|\bdob\b|birthday|birth date/.test(t)) return 'date_of_birth'
  if (/graduat/.test(t)) return 'graduation_year'
  if (/year of entry|entry year|start year|intake|when .*start|which year/.test(t)) return 'expected_year_of_entry'
  if (/length of stay|how long|duration|weeks/.test(t)) return 'length_of_stay'
  if (/position|play(ing)? role|where do you play/.test(t)) return 'position'
  if (/gender|\bsex\b/.test(t)) return 'gender'
  if (/country|nationality|where .*from/.test(t)) return 'country'
  if (/\bstate\b|region|county|province/.test(t)) return 'state'
  if (/first name/.test(t)) return 'first_name'
  if (/last name|surname|family name/.test(t)) return 'last_name'
  if (/full name|^name\b|your name/.test(t)) return 'full_name'
  return 'ignore'
}

/** The effective map for a form: saved choices first, guesses for the rest. */
export function effectiveFieldMap(
  questions: MetaFormQuestion[],
  saved: Record<string, MetaCrmField> | null | undefined,
  extraKeys: string[] = [],
): Record<string, MetaCrmField> {
  const map: Record<string, MetaCrmField> = {}
  for (const q of questions) map[q.key] = saved?.[q.key] ?? guessCrmField(q.key, q.label)
  // Answers on a lead whose form we never fetched (no API access, or a CSV).
  for (const key of extraKeys) if (!(key in map)) map[key] = saved?.[key] ?? guessCrmField(key)
  return map
}

/**
 * Multiple-choice answers sometimes arrive as the option key ("centre_back")
 * rather than its text. Turn a bare snake_case key into words; leave real
 * text alone.
 */
export function readableAnswer(value: string): string {
  const v = value.trim()
  if (/^[a-z0-9]+(_[a-z0-9]+)+$/.test(v)) {
    const words = v.replace(/_/g, ' ')
    return words.charAt(0).toUpperCase() + words.slice(1)
  }
  return v
}

/**
 * Dates of birth come as 2007-05-21, 05/21/2007 (Meta is US-first) or, from
 * a spreadsheet, 21/05/2007. Returns yyyy-mm-dd, or null when it can't tell.
 */
export function parseMetaDate(raw: string | null | undefined): string | null {
  const v = (raw ?? '').trim()
  if (!v) return null
  let m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (m) return iso(+m[1], +m[2], +m[3])
  m = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/)
  if (m) {
    const a = +m[1]
    const b = +m[2]
    const y = +m[3]
    // Month-first unless that is impossible.
    if (a > 12 && b <= 12) return iso(y, b, a)
    return iso(y, a, b)
  }
  return null
}

function iso(y: number, mo: number, d: number): string | null {
  if (y < 1900 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) return null
  const dt = new Date(Date.UTC(y, mo - 1, d))
  if (dt.getUTCMonth() !== mo - 1) return null
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/** "p:+447700900123" in Meta's CSV export; plain in the API. */
export function cleanPhone(raw: string | null | undefined): string | null {
  const v = (raw ?? '').trim().replace(/^p:/i, '').trim()
  return v || null
}

function first(datum: MetaFieldDatum | undefined): string | null {
  const v = datum?.values?.find((x) => typeof x === 'string' && x.trim())
  return v ? v.trim() : null
}

/**
 * Turn Meta answers into the processor's ContactInput. A field answered by
 * two questions keeps the first non-empty answer.
 */
export function fieldDataToContact(
  fieldData: MetaFieldDatum[] | null | undefined,
  fieldMap: Record<string, MetaCrmField>,
): ContactInput {
  const out: ContactInput = {
    first_name: null,
    last_name: null,
    email: null,
    phone: null,
    date_of_birth: null,
    gender: null,
    country: null,
    state: null,
    position: null,
    expected_year_of_entry: null,
    length_of_stay: null,
    graduation_year: null,
  }
  let fullName: string | null = null

  for (const datum of fieldData ?? []) {
    const target = fieldMap[datum.name] ?? guessCrmField(datum.name)
    const value = first(datum)
    if (!value || target === 'ignore') continue
    switch (target) {
      case 'full_name':
        fullName ??= value
        break
      case 'email':
        out.email ??= value.toLowerCase()
        break
      case 'phone':
        out.phone ??= cleanPhone(value)
        break
      case 'date_of_birth':
        out.date_of_birth ??= parseMetaDate(value)
        break
      case 'gender':
        out.gender ??= value.toLowerCase().startsWith('f') ? 'female'
          : value.toLowerCase().startsWith('m') ? 'male'
          : readableAnswer(value)
        break
      default:
        if (out[target] == null) out[target] = readableAnswer(value)
    }
  }

  if (fullName && (!out.first_name || !out.last_name)) {
    const parts = fullName.split(/\s+/).filter(Boolean)
    out.first_name ??= parts[0] ?? null
    out.last_name ??= parts.length > 1 ? parts.slice(1).join(' ') : null
  }
  return out
}

/** The display name for a lead row. */
export function leadDisplayName(contact: Pick<ContactInput, 'first_name' | 'last_name'>): string | null {
  const n = `${contact.first_name ?? ''} ${contact.last_name ?? ''}`.trim()
  return n || null
}

/** Every answer as label / value pairs, for the lead detail view. */
export function answerRows(
  fieldData: MetaFieldDatum[] | null | undefined,
  questions: MetaFormQuestion[] = [],
): { key: string; label: string; value: string }[] {
  const labels = new Map(questions.map((q) => [q.key, q.label || q.key]))
  return (fieldData ?? []).map((d) => ({
    key: d.name,
    label: labels.get(d.name) ?? humaniseKey(d.name),
    value: (d.values ?? []).map(readableAnswer).join(', '),
  }))
}

export function humaniseKey(key: string): string {
  const words = key.replace(/[_?]+/g, ' ').replace(/\s+/g, ' ').trim()
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : key
}
