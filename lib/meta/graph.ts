import { createHmac } from 'node:crypto'
import { metaConfig } from './config'
import type { MetaFieldDatum, MetaFormQuestion } from '@/lib/types/meta'

/**
 * A thin, read-mostly client for the Graph API calls lead ads need. The only
 * write is subscribing a Page to the leadgen webhook.
 *
 * Every call sends appsecret_proof when the app secret is known, so the
 * integration keeps working if "Require app secret" is switched on in the
 * app's advanced settings (Meta recommends it).
 */

export class MetaGraphError extends Error {
  code?: number
  subcode?: number
  status: number
  constructor(message: string, status: number, code?: number, subcode?: number) {
    super(message)
    this.name = 'MetaGraphError'
    this.status = status
    this.code = code
    this.subcode = subcode
  }
  /** Worth retrying later (rate limit, Meta outage), as opposed to access. */
  get transient(): boolean {
    return this.status >= 500 || [1, 2, 4, 17, 32, 341, 613, 80005].includes(this.code ?? -1)
  }
}

/** Plain-English reason, shown on the lead and the Connection tab. */
function friendly(code: number | undefined, subcode: number | undefined, message: string): string {
  if (code === 190 && /page access token/i.test(message)) {
    return `The token cannot act for this Page: check the Page is assigned to it and it has pages_show_list. (${message})`
  }
  if (code === 190) return `Meta token is invalid or expired. Generate a new token. (${message})`
  if (code === 10 || code === 200 || code === 283 || (code !== undefined && code >= 200 && code < 300)) {
    return `Meta refused access: the token is missing a permission or leads access on the Page. (${message})`
  }
  if (code === 100 && subcode === 33) {
    return `Meta says this does not exist or the token cannot see it (usually missing Page or leads access). (${message})`
  }
  if (code === 4 || code === 17 || code === 32 || code === 613 || code === 80005) {
    return `Meta rate limit reached; will retry. (${message})`
  }
  return message
}

type Params = Record<string, string | number | undefined>

async function call<T>(
  path: string,
  opts: { token?: string | null; params?: Params; method?: 'GET' | 'POST' } = {},
): Promise<T> {
  const cfg = metaConfig()
  const token = opts.token ?? cfg.accessToken
  if (!token) throw new MetaGraphError('META_ACCESS_TOKEN is not set', 0)

  const url = new URL(`https://graph.facebook.com/${cfg.graphVersion}/${path.replace(/^\//, '')}`)
  const params: Params = { ...opts.params, access_token: token }
  if (cfg.appSecret) params.appsecret_proof = createHmac('sha256', cfg.appSecret).update(token).digest('hex')

  const body = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined) continue
    if (opts.method === 'POST') body.set(k, String(v))
    else url.searchParams.set(k, String(v))
  }

  let res: Response
  try {
    res = await fetch(url, {
      method: opts.method ?? 'GET',
      body: opts.method === 'POST' ? body : undefined,
      cache: 'no-store',
      signal: AbortSignal.timeout(15_000),
    })
  } catch (err) {
    throw new MetaGraphError(`Could not reach Meta: ${err instanceof Error ? err.message : String(err)}`, 503)
  }
  const json = (await res.json().catch(() => null)) as
    | (T & { error?: { message?: string; code?: number; error_subcode?: number } })
    | null
  if (!res.ok || !json || json.error) {
    const e = json?.error
    const msg = e?.message || `Meta returned HTTP ${res.status}`
    throw new MetaGraphError(friendly(e?.code, e?.error_subcode, msg), res.status, e?.code, e?.error_subcode)
  }
  return json
}

// ---------------------------------------------------------------------------
// Page tokens
// ---------------------------------------------------------------------------

const pageTokenCache = new Map<string, { token: string; at: number }>()

/**
 * Meta reads leads, forms and webhook subscriptions with a Page token only
 * ("This method must be called with a Page Access Token"). The CRM's token
 * mints one for each Page it manages. /me/accounts returns them with just
 * pages_show_list; asking the Page itself needs pages_read_engagement too,
 * so that is only the fallback. If both fail, the CRM's own token is used
 * and Meta's error says what is missing.
 */
export async function pageToken(pageId: string | null | undefined): Promise<string | null> {
  const cfg = metaConfig()
  if (!pageId) return cfg.accessToken
  const hit = pageTokenCache.get(pageId)
  if (hit && Date.now() - hit.at < 30 * 60_000) return hit.token
  try {
    const r = await call<{ data: { id: string; access_token?: string }[] }>('me/accounts', {
      params: { fields: 'id,access_token', limit: 100 },
    })
    for (const p of r.data ?? []) {
      if (p.access_token) pageTokenCache.set(p.id, { token: p.access_token, at: Date.now() })
    }
    const found = pageTokenCache.get(pageId)
    if (found) return found.token
  } catch {
    /* fall through */
  }
  try {
    const r = await call<{ access_token?: string }>(pageId, { params: { fields: 'access_token' } })
    if (r.access_token) {
      pageTokenCache.set(pageId, { token: r.access_token, at: Date.now() })
      return r.access_token
    }
  } catch {
    /* fall through */
  }
  return cfg.accessToken
}

// ---------------------------------------------------------------------------
// Leads
// ---------------------------------------------------------------------------

export interface GraphLead {
  id: string
  created_time?: string
  ad_id?: string
  ad_name?: string
  adset_id?: string
  adset_name?: string
  campaign_id?: string
  campaign_name?: string
  form_id?: string
  platform?: string
  is_organic?: boolean
  field_data?: MetaFieldDatum[]
}

const FULL_LEAD_FIELDS =
  'id,created_time,ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name,form_id,platform,is_organic,field_data'
const BASIC_LEAD_FIELDS = 'id,created_time,ad_id,form_id,field_data'

/**
 * Read one lead. If Meta rejects one of the attribution fields (a version
 * change, or no ad account access), read the answers alone rather than
 * losing the lead: the person matters more than the campaign name.
 */
export async function fetchLead(leadgenId: string, pageId?: string | null): Promise<GraphLead> {
  const token = await pageToken(pageId)
  try {
    return await call<GraphLead>(leadgenId, { token, params: { fields: FULL_LEAD_FIELDS } })
  } catch (err) {
    if (err instanceof MetaGraphError && err.code === 100 && err.subcode !== 33) {
      return call<GraphLead>(leadgenId, { token, params: { fields: BASIC_LEAD_FIELDS } })
    }
    throw err
  }
}

/** One page of a form's leads, optionally only those after a Unix time. */
export async function fetchFormLeads(
  formId: string,
  pageId: string | null,
  opts: { sinceUnix?: number; after?: string; limit?: number } = {},
): Promise<{ leads: GraphLead[]; next: string | null }> {
  const token = await pageToken(pageId)
  const params: Params = { fields: FULL_LEAD_FIELDS, limit: opts.limit ?? 100, after: opts.after }
  if (opts.sinceUnix) {
    params.filtering = JSON.stringify([{ field: 'time_created', operator: 'GREATER_THAN', value: opts.sinceUnix }])
  }
  const r = await call<{ data: GraphLead[]; paging?: { cursors?: { after?: string }; next?: string } }>(
    `${formId}/leads`,
    { token, params },
  )
  return { leads: r.data ?? [], next: r.paging?.next ? (r.paging.cursors?.after ?? null) : null }
}

// ---------------------------------------------------------------------------
// Forms and pages
// ---------------------------------------------------------------------------

export interface GraphForm {
  id: string
  name?: string
  status?: string
  questions?: MetaFormQuestion[]
}

export async function fetchForm(formId: string, pageId?: string | null): Promise<GraphForm> {
  const token = await pageToken(pageId)
  return call<GraphForm>(formId, { token, params: { fields: 'id,name,status,questions' } })
}

export async function listPageForms(pageId: string): Promise<GraphForm[]> {
  const token = await pageToken(pageId)
  const out: GraphForm[] = []
  let after: string | undefined
  for (let i = 0; i < 10; i++) {
    const r = await call<{ data: GraphForm[]; paging?: { cursors?: { after?: string }; next?: string } }>(
      `${pageId}/leadgen_forms`,
      { token, params: { fields: 'id,name,status,questions', limit: 100, after } },
    )
    out.push(...(r.data ?? []))
    if (!r.paging?.next) break
    after = r.paging.cursors?.after
  }
  return out
}

export interface GraphPage {
  id: string
  name?: string
  tasks?: string[]
}

/** Pages the token can act for (a system user's assigned Pages). */
export async function listPages(): Promise<GraphPage[]> {
  const r = await call<{ data: GraphPage[] }>('me/accounts', { params: { fields: 'id,name,tasks', limit: 100 } })
  return r.data ?? []
}

/** Subscribe our app to a Page's leadgen events. Idempotent on Meta's side. */
export async function subscribePage(pageId: string): Promise<void> {
  const token = await pageToken(pageId)
  await call<{ success: boolean }>(`${pageId}/subscribed_apps`, {
    token,
    method: 'POST',
    params: { subscribed_fields: 'leadgen' },
  })
}

export async function tokenIdentity(): Promise<{ id: string; name?: string }> {
  return call<{ id: string; name?: string }>('me', { params: { fields: 'id,name' } })
}

export async function tokenScopes(): Promise<string[]> {
  const r = await call<{ data: { permission: string; status: string }[] }>('me/permissions')
  return (r.data ?? []).filter((p) => p.status === 'granted').map((p) => p.permission)
}
