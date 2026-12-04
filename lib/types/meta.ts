/** Meta Lead Ads, as stored by migration 274. */

export type MetaProgramme = 'summer' | 'gapyear' | 'university'

export type MetaPlatform = 'facebook' | 'instagram' | 'messenger' | 'audience_network' | 'unknown'

export type MetaLeadStatus =
  | 'pending'
  | 'processing'
  | 'processed'
  | 'needs_programme'
  | 'dry_run'
  | 'failed'

export type MetaLeadOrigin = 'webhook' | 'poll' | 'backfill' | 'csv' | 'test'

/** One answer as Meta sends it: `{ name: 'email', values: ['a@b.com'] }`. */
export interface MetaFieldDatum {
  name: string
  values: string[]
}

export interface MetaPage {
  page_id: string
  name: string | null
  is_live: boolean
  subscribed_at: string | null
  last_webhook_at: string | null
  created_at: string
  updated_at: string
}

export interface MetaFormQuestion {
  key: string
  label?: string
  type?: string
  options?: { key: string; value: string }[]
}

/** CRM fields a Meta question can feed. */
export type MetaCrmField =
  | 'full_name'
  | 'first_name'
  | 'last_name'
  | 'email'
  | 'phone'
  | 'date_of_birth'
  | 'gender'
  | 'country'
  | 'state'
  | 'position'
  | 'graduation_year'
  | 'expected_year_of_entry'
  | 'length_of_stay'
  | 'age'
  | 'ignore'

export interface MetaLeadForm {
  form_id: string
  page_id: string | null
  name: string | null
  status: string | null
  questions: MetaFormQuestion[]
  programme: MetaProgramme | null
  programme_confirmed: boolean
  field_map: Record<string, MetaCrmField>
  last_polled_at: string
  synced_at: string | null
  created_at: string
  updated_at: string
}

export interface MetaDryRunPreview {
  contact: Record<string, string | null>
  programme: MetaProgramme | null
  programme_source: string | null
  pipeline: string | null
  existing_contact: boolean
  existing_deal_in_pipeline: boolean
  would_create_deal: boolean
  /** Why the lead misses IFG's deal criteria; empty or absent when it qualifies. */
  not_qualified?: string[]
  tags: string[]
  lists: string[]
}

export interface MetaLead {
  id: string
  leadgen_id: string
  page_id: string | null
  form_id: string | null
  form_name: string | null
  ad_id: string | null
  ad_name: string | null
  adset_id: string | null
  adset_name: string | null
  campaign_id: string | null
  campaign_name: string | null
  platform: MetaPlatform
  is_organic: boolean | null
  lead_created_at: string | null
  field_data: MetaFieldDatum[] | null
  full_name: string | null
  email: string | null
  phone: string | null
  programme: MetaProgramme | null
  programme_source: string | null
  origin: MetaLeadOrigin
  status: MetaLeadStatus
  quiet: boolean
  error: string | null
  attempts: number
  next_attempt_at: string
  dry_run_preview: MetaDryRunPreview | null
  contact_id: string | null
  deal_id: string | null
  form_submission_id: string | null
  received_at: string
  processed_at: string | null
  updated_at: string
  // Joined
  deal?: {
    id: string
    pipeline_id: string | null
    deal_owner?: { id: string; full_name: string | null } | null
    pipeline?: { id: string; name: string } | null
  } | null
}

export interface MetaLeadFilters {
  search?: string
  programme?: MetaProgramme | 'unassigned' | 'all'
  platform?: MetaPlatform | 'all'
  status?: MetaLeadStatus | 'attention' | 'not_qualified' | 'all'
  campaignId?: string | 'all'
  formId?: string | 'all'
  dateFrom?: string
  dateTo?: string
  page?: number
  pageSize?: number
}

export interface MetaReport {
  total: number
  processed: number
  needs_programme: number
  failed: number
  pending: number
  with_deal: number
  by_programme: { programme: MetaProgramme | null; count: number }[]
  by_platform: { platform: MetaPlatform; count: number }[]
  by_day: { day: string; programme: MetaProgramme | null; count: number }[]
  by_campaign: {
    campaign_id: string | null
    campaign_name: string | null
    programme: MetaProgramme | null
    total: number
    facebook: number
    instagram: number
    other: number
    with_deal: number
    needs_attention: number
    first_lead_at: string
    last_lead_at: string
  }[]
}

export interface MetaConnectionStatus {
  configured: {
    appSecret: boolean
    verifyToken: boolean
    accessToken: boolean
  }
  graphVersion: string
  webhookUrl: string
  verifyToken: string | null
  token: {
    ok: boolean
    error?: string
    name?: string
    id?: string
    scopes?: string[]
    missingScopes?: string[]
    expiresAt?: string | null
  } | null
  pages: (MetaPage & { reachable?: boolean; leadsAccess?: boolean | null })[]
  lastWebhookAt: string | null
  counts: { pending: number; failed: number; dryRun: number }
}
