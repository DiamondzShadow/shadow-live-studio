import { env } from 'cloudflare:workers'
import { getCookie, getRequestHost } from '@tanstack/react-start/server'
import { createAuth } from 'thirdweb/auth'
import { privateKeyToAccount } from 'thirdweb/wallets'
import { thirdwebClient } from './thirdweb'

export const SESSION_COOKIE = 'sl_session'
export const NONCE_COOKIE = 'sl_nonce'
export const SESSION_SECONDS = 60 * 60 * 24 * 30

/** One auth instance per request: the SIWE domain must be the host the person sees. */
export function auth(nonceCheck?: (nonce: string) => boolean) {
  if (!env.AUTH_PRIVATE_KEY) throw new Error('AUTH_PRIVATE_KEY is not set')
  return createAuth({
    domain: getRequestHost(),
    client: thirdwebClient,
    adminAccount: privateKeyToAccount({ client: thirdwebClient, privateKey: env.AUTH_PRIVATE_KEY }),
    login: {
      statement: 'Sign in to Shadow Live.',
      payloadExpirationTimeSeconds: 600,
      ...(nonceCheck
        ? { nonce: { generate: () => crypto.randomUUID(), validate: nonceCheck } }
        : { nonce: { generate: () => crypto.randomUUID(), validate: () => false } }),
    },
    jwt: { expirationTimeSeconds: SESSION_SECONDS },
  })
}

export type SessionUser = {
  id: string
  wallet: string
  handle: string
  displayName: string
  avatarUrl: string | null
}

/** Reads and verifies the session cookie. Null when missing, expired or tampered with. */
export async function readSession(): Promise<SessionUser | null> {
  const jwt = getCookie(SESSION_COOKIE)
  if (!jwt) return null
  const result = await auth().verifyJWT({ jwt })
  if (!result.valid) return null
  const wallet = String(result.parsedJWT.sub ?? '').toLowerCase()
  if (!/^0x[0-9a-f]{40}$/.test(wallet)) return null
  const { db } = await import('#/db/client')
  const { users } = await import('#/db/schema')
  const { eq } = await import('drizzle-orm')
  const [u] = await db().select().from(users).where(eq(users.wallet, wallet)).limit(1)
  if (!u) return null
  return { id: u.id, wallet: u.wallet, handle: u.handle, displayName: u.displayName, avatarUrl: u.avatarUrl }
}
