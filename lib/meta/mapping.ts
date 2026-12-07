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
  age: 'Age',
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
  if (/\bage\b|how old/.test(t)) return 'age'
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
    // Age is not a contact field; leadAgeRange() reads it for the deal criteria.
    if (!value || target === 'ignore' || target === 'age') continue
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

// ---------------------------------------------------------------------------
// Deal criteria (IFG, Dec 2026): a lead only gets a deal when it has a first
// and last name, email, phone, state or location, and an age in its
// programme's range. Otherwise it is still a contact, with no deal or emails.
// ---------------------------------------------------------------------------

export const QUALIFYING_AGES: Record<MetaProgramme, [number, number]> = {
  summer: [14, 18],
  gapyear: [17, 21],
  university: [17, 21],
}

export const NOT_QUALIFIED_PREFIX = 'Not qualified for a deal: '

/** Full years between a yyyy-mm-dd birth date and `at`. */
export function ageOn(dob: string, at: Date): number {
  const [y, m, d] = dob.split('-').map(Number)
  let age = at.getUTCFullYear() - y
  if (at.getUTCMonth() + 1 < m || (at.getUTCMonth() + 1 === m && at.getUTCDate() < d)) age--
  return age
}

/**
 * The age range a free-text answer allows: "18", "20 years old", "18-20",
 * "24+", a date of birth, or a bare birth year ("2011 male"). Null when it
 * holds no age.
 */
export function parseAgeAnswer(raw: string | null | undefined, at: Date): [number, number] | null {
  const v = (raw ?? '').trim().toLowerCase()
  if (!v) return null
  const dob = parseMetaDate(v)
  if (dob) {
    const a = ageOn(dob, at)
    return [a, a]
  }
  const nums = (v.match(/\d+/g) ?? []).map(Number)
  const ages = nums.filter((n) => n < 100)
  if (ages.length === 0) {
    // A birth year alone: the age is right give or take one.
    const year = nums.find((n) => n >= 1900 && n <= at.getUTCFullYear())
    if (year == null) return null
    const a = at.getUTCFullYear() - year
    return [a - 1, a]
  }
  if (ages.length === 1 && /\d\s*\+/.test(v)) return [ages[0], 99]
  if (ages.length >= 2 && /\d\s*(-|\u2013|to)\s*\d/.test(v)) {
    return [Math.min(ages[0], ages[1]), Math.max(ages[0], ages[1])]
  }
  return [ages[0], ages[0]]
}

/** The lead's age range: an age question first, then the date of birth. */
export function leadAgeRange(
  fieldData: MetaFieldDatum[] | null | undefined,
  fieldMap: Record<string, MetaCrmField>,
  contact: Pick<ContactInput, 'date_of_birth'>,
  at: Date,
): [number, number] | null {
  // Forms saved before Age existed have the age question as 'ignore', so
  // fall back to the question's name when nothing is mapped to Age.
  const mapped = Object.values(fieldMap).includes('age')
  for (const datum of fieldData ?? []) {
    const target = mapped ? fieldMap[datum.name] ?? guessCrmField(datum.name) : guessCrmField(datum.name)
    if (target !== 'age') continue
    const range = parseAgeAnswer(first(datum), at)
    if (range) return range
  }
  if (contact.date_of_birth) {
    const a = ageOn(contact.date_of_birth, at)
    return [a, a]
  }
  return null
}

function ageText([lo, hi]: [number, number]): string {
  if (hi >= 99) return `${lo}+`
  return lo === hi ? String(lo) : `${lo}-${hi}`
}

/**
 * What stops a lead from getting a deal in `programme`, in plain words.
 * Empty means it qualifies. An age range only qualifies when all of it is
 * inside the programme's range.
 */
export function qualificationProblems(
  contact: Pick<ContactInput, 'first_name' | 'last_name' | 'email' | 'phone' | 'state' | 'country'>,
  ageRange: [number, number] | null,
  programme: MetaProgramme,
): string[] {
  const problems: string[] = []
  if (!contact.first_name) problems.push('no first name')
  if (!contact.last_name) problems.push('no last name')
  if (!contact.email) problems.push('no email')
  if (!contact.phone) problems.push('no phone')
  if (!contact.state && !contact.country) problems.push('no state or location')
  const [lo, hi] = QUALIFYING_AGES[programme]
  const needs = `${PROGRAMME_LABELS[programme]} needs ${lo} to ${hi}`
  if (!ageRange) problems.push(`no age (${needs})`)
  else if (ageRange[0] < lo || ageRange[1] > hi) problems.push(`age ${ageText(ageRange)} (${needs})`)
  return problems
}

/** A lead that became a contact but got no deal because it missed the criteria. */
export function isNotQualified(lead: { status: string; deal_id: string | null; error: string | null }): boolean {
  return lead.status === 'processed' && !lead.deal_id && !!lead.error?.startsWith(NOT_QUALIFIED_PREFIX)
}

/** The reasons part of a not-qualified lead's message. */
export function notQualifiedReasons(error: string | null): string {
  return (error ?? '').slice(NOT_QUALIFIED_PREFIX.length).replace(/\.$/, '')
}

/**
 * Which answers broke the deal criteria, by question key, with a short tag
 * for the lead view: "No last name", "Outside 17 to 21". Criteria with no
 * answer at all (no phone question answered) have no key; see the reasons.
 */
export function answerIssues(
  fieldData: MetaFieldDatum[] | null | undefined,
  fieldMap: Record<string, MetaCrmField>,
  programme: MetaProgramme,
  at: Date,
): Record<string, string> {
  const issues: Record<string, string> = {}
  const data = fieldData ?? []
  const contact = fieldDataToContact(data, fieldMap)
  const target = (key: string) => fieldMap[key] ?? guessCrmField(key)

  for (const d of data) {
    const t = target(d.name)
    if (t !== 'full_name' && t !== 'first_name' && t !== 'last_name') continue
    if (!contact.first_name) issues[d.name] = 'No first name'
    else if (!contact.last_name && t !== 'first_name') issues[d.name] = 'No last name'
  }

  // The answer the age check read, picked the same way as leadAgeRange().
  const ageMapped = Object.values(fieldMap).includes('age')
  const ageAnswers = data.filter((d) => (ageMapped ? target(d.name) : guessCrmField(d.name)) === 'age')
  const ageKey =
    ageAnswers.find((d) => parseAgeAnswer(first(d), at))?.name ??
    (contact.date_of_birth ? data.find((d) => target(d.name) === 'date_of_birth')?.name : undefined) ??
    ageAnswers[0]?.name
  if (ageKey) {
    const [lo, hi] = QUALIFYING_AGES[programme]
    const range = leadAgeRange(data, fieldMap, contact, at)
    if (!range) issues[ageKey] = 'Not a clear age'
    else if (range[0] < lo || range[1] > hi) issues[ageKey] = `Outside ${lo} to ${hi}`
  }
  return issues
}
