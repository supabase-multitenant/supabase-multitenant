import { createHash, generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto'

/**
 * Supabase's newer keys for a project: publishable and secret API keys, and an ES256 signing key for
 * sessions. Ported from upstream's `docker/utils/add-new-auth-keys.sh`, so a project set up here is
 * configured the same way as a self-hosted one. The legacy anon and service_role keys keep working:
 * the HS256 secret stays in both key sets.
 */
const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')

export type OpaqueKind = 'publishable' | 'secret'

export const OPAQUE_ENV: Record<OpaqueKind, string> = {
  publishable: 'SUPABASE_PUBLISHABLE_KEY',
  secret: 'SUPABASE_SECRET_KEY',
}

export function opaqueKey(kind: OpaqueKind): string {
  const intermediate = `sb_${kind}_${randomBytes(17).toString('base64url').slice(0, 22)}`
  const checksum = createHash('sha256').update(`supabase-self-hosted|${intermediate}`).digest('base64url')
  return `${intermediate}_${checksum.slice(0, 8)}`
}

/** The signing key pair and what depends on it: both key sets and the two ES256 API keys. */
export function signingKeys(jwtSecret: string, now = Math.floor(Date.now() / 1000)): Record<string, string> {
  if (!jwtSecret) throw new Error('Refusing to make signing keys without a JWT secret')
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const jwk = privateKey.export({ format: 'jwk' })
  const kid = randomUUID()
  const ec = { kty: 'EC', kid, use: 'sig', alg: 'ES256', ext: true, crv: jwk.crv, x: jwk.x, y: jwk.y }
  const oct = { kty: 'oct', k: Buffer.from(jwtSecret).toString('base64url'), alg: 'HS256' }
  const apiKey = (role: string) => {
    const data = `${b64({ alg: 'ES256', typ: 'JWT', kid })}.${b64({ role, iss: 'supabase', iat: now, exp: now + 5 * 365 * 86400 })}`
    return `${data}.${sign('SHA256', Buffer.from(data), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`
  }
  return {
    JWT_KEYS: JSON.stringify([{ ...ec, key_ops: ['sign', 'verify'], d: jwk.d }, oct]),
    JWT_JWKS: JSON.stringify({ keys: [{ ...ec, key_ops: ['verify'] }, oct] }),
    ANON_KEY_ASYMMETRIC: apiKey('anon'),
    SERVICE_ROLE_KEY_ASYMMETRIC: apiKey('service_role'),
  }
}

export function newApiKeys(jwtSecret: string): Record<string, string> {
  return { ...signingKeys(jwtSecret), SUPABASE_PUBLISHABLE_KEY: opaqueKey('publishable'), SUPABASE_SECRET_KEY: opaqueKey('secret') }
}

/** The lines upstream ships commented out, and the service each belongs to. */
const KEY_LINES: Array<[service: string, name: string]> = [
  ['auth', 'GOTRUE_JWT_KEYS'],
  ['realtime', 'API_JWT_JWKS'],
  ['storage', 'JWT_JWKS'],
  ['functions', 'SUPABASE_JWKS'],
]

/**
 * Turns on the key lines of the services a compose file has; a project runs only some of them.
 * Throws if a service is there and cannot be given its keys.
 */
export function enableKeyLines(compose: string): string {
  let out = compose
  for (const [service, name] of KEY_LINES) {
    out = out.replace(new RegExp(`^([ \\t]*)#[ \\t]*(${name}:)`, 'm'), '$1$2')
    const present = new RegExp(`^  ${service}:[ \\t]*$`, 'm').test(out)
    if (present && !new RegExp(`^[ \\t]*${name}:`, 'm').test(out)) throw new Error(`The compose file has no ${name} line`)
  }
  if (/^  rest:[ \t]*$/m.test(out) && !/PGRST_JWT_SECRET:.*JWT_JWKS/.test(out)) {
    throw new Error('The compose file does not give PostgREST the key set')
  }
  return out
}
