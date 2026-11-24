import { createHmac, timingSafeEqual } from 'node:crypto'

/**
 * Meta signs every webhook body with the app secret:
 *   X-Hub-Signature-256: sha256=<hex HMAC-SHA256 of the raw body>
 *
 * Must be computed over the exact bytes received, before any JSON parsing.
 */
export function verifyMetaSignature(rawBody: string, header: string | null, appSecret: string): boolean {
  if (!header?.startsWith('sha256=')) return false
  const expected = createHmac('sha256', appSecret).update(rawBody, 'utf8').digest()
  let given: Buffer
  try {
    given = Buffer.from(header.slice(7), 'hex')
  } catch {
    return false
  }
  return given.length === expected.length && timingSafeEqual(given, expected)
}
