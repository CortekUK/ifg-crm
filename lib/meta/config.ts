/**
 * Meta Lead Ads configuration, read from the environment only.
 *
 * None of these values are stored in the database or sent to the browser
 * (apart from the webhook verify token, which an admin needs to paste into
 * the Meta app dashboard and which proves nothing on its own):
 *
 *   META_APP_SECRET            Signs every webhook. Without it the webhook
 *                              refuses everything, because an unsigned lead
 *                              endpoint lets anyone create contacts.
 *   META_WEBHOOK_VERIFY_TOKEN  Our own random string. Meta echoes it once when
 *                              the webhook is registered.
 *   META_ACCESS_TOKEN          The IFG CRM system user's token, used to read
 *                              leads, forms and page details.
 *   META_GRAPH_VERSION         Optional, defaults below.
 */

/** The newest version Meta's Graph API Explorer offered on 24 Nov 2026. Override with META_GRAPH_VERSION. */
export const DEFAULT_GRAPH_VERSION = 'v27.0'

/**
 * The token permissions Meta's lead-retrieval guide lists. Anything missing
 * is shown on the Connection tab, so a half-granted token is obvious instead
 * of showing up as leads quietly failing to fetch.
 */
export const REQUIRED_SCOPES = [
  'leads_retrieval',
  'ads_management',
  'pages_show_list',
  'pages_read_engagement',
  'pages_manage_ads',
  'pages_manage_metadata',
] as const

export function metaConfig() {
  const version = (process.env.META_GRAPH_VERSION || DEFAULT_GRAPH_VERSION).trim()
  return {
    appSecret: process.env.META_APP_SECRET?.trim() || null,
    verifyToken: process.env.META_WEBHOOK_VERIFY_TOKEN?.trim() || null,
    accessToken: process.env.META_ACCESS_TOKEN?.trim() || null,
    graphVersion: version.startsWith('v') ? version : `v${version}`,
  }
}

/** The public URL Meta should post leads to. */
export function metaWebhookUrl(): string {
  const base = (process.env.NEXT_PUBLIC_APP_URL || 'https://ifg-crm.vercel.app').replace(/\/+$/, '')
  const withScheme = /^https?:\/\//.test(base) ? base : `https://${base}`
  return `${withScheme}/api/webhooks/meta`
}
