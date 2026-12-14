import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

const addressSchema = z.string().regex(/^0x[0-9a-fA-F]{40}$/)

const cookieBase = { httpOnly: true, secure: true, sameSite: 'lax' as const, path: '/' }

/** Step 1: the server writes the sign-in message and remembers its nonce in a short cookie. */
export const getLoginPayload = createServerFn({ method: 'POST' })
  .validator((data: unknown) => z.object({ address: addressSchema, chainId: z.number().int().optional() }).parse(data))
  .handler(async ({ data }) => {
    const { setCookie } = await import('@tanstack/react-start/server')
    const { auth, NONCE_COOKIE } = await import('./session.server')
    const payload = await auth().generatePayload({ address: data.address, chainId: data.chainId })
    setCookie(NONCE_COOKIE, payload.nonce, { ...cookieBase, maxAge: 600 })
    return payload
  })

const payloadSchema = z.object({
  domain: z.string(),
  address: addressSchema,
  statement: z.string(),
  uri: z.string().optional(),
  version: z.string(),
  chain_id: z.string().optional(),
  nonce: z.string(),
  issued_at: z.string(),
  expiration_time: z.string(),
  invalid_before: z.string(),
  resources: z.array(z.string()).optional(),
})

/** Step 2: verify the signed message, create the account on first sign-in, set the session cookie. */
export const doLogin = createServerFn({ method: 'POST' })
  .validator((data: unknown) => z.object({ payload: payloadSchema, signature: z.string().regex(/^0x[0-9a-fA-F]+$/) }).parse(data))
  .handler(async ({ data }) => {
    const { getCookie, setCookie, deleteCookie } = await import('@tanstack/react-start/server')
    const { auth, NONCE_COOKIE, SESSION_COOKIE, SESSION_SECONDS } = await import('./session.server')
    const expected = getCookie(NONCE_COOKIE)
    const a = auth((nonce) => !!expected && nonce === expected)
    const verified = await a.verifyPayload({ payload: data.payload, signature: data.signature as `0x${string}` })
    deleteCookie(NONCE_COOKIE, { path: '/' })
    if (!verified.valid) throw new Error('Sign-in could not be verified. Try again.')

    const wallet = verified.payload.address.toLowerCase()
    await ensureUser(wallet)
    const jwt = await a.generateJWT({ payload: verified.payload })
    setCookie(SESSION_COOKIE, jwt, { ...cookieBase, maxAge: SESSION_SECONDS })
    return { ok: true as const }
  })

/** True when the session cookie is valid and belongs to this address. */
export const isLoggedIn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => z.object({ address: addressSchema }).parse(data))
  .handler(async ({ data }) => {
    const { readSession } = await import('./session.server')
    const user = await readSession()
    return !!user && user.wallet === data.address.toLowerCase()
  })

export const doLogout = createServerFn({ method: 'POST' }).handler(async () => {
  const { deleteCookie } = await import('@tanstack/react-start/server')
  const { SESSION_COOKIE } = await import('./session.server')
  deleteCookie(SESSION_COOKIE, { path: '/' })
  return { ok: true as const }
})

export const getSession = createServerFn({ method: 'GET' }).handler(async () => {
  const { readSession } = await import('./session.server')
  return readSession()
})

/** First sign-in creates the account with a handle from the wallet; the person can rename it later. */
async function ensureUser(wallet: string) {
  const { db } = await import('#/db/client')
  const { users } = await import('#/db/schema')
  const { eq } = await import('drizzle-orm')
  const d = db()
  const [existing] = await d.select({ id: users.id }).from(users).where(eq(users.wallet, wallet)).limit(1)
  if (existing) return existing.id
  for (const len of [6, 10, 40]) {
    const handle = `fan-${wallet.slice(2, 2 + len)}`
    const rows = await d
      .insert(users)
      .values({ wallet, handle, displayName: handle })
      .onConflictDoNothing()
      .returning({ id: users.id })
    if (rows[0]) return rows[0].id
    const [again] = await d.select({ id: users.id }).from(users).where(eq(users.wallet, wallet)).limit(1)
    if (again) return again.id
  }
  throw new Error('Could not create the account. Try again.')
}

/** Follow or unfollow a channel. Signed-in only. */
export const toggleFollow = createServerFn({ method: 'POST' })
  .validator((data: unknown) => z.object({ slug: z.string().min(1).max(64) }).parse(data))
  .handler(async ({ data }) => {
    const { readSession } = await import('./session.server')
    const user = await readSession()
    if (!user) throw new Error('Sign in to follow.')
    const { db } = await import('#/db/client')
    const { channels, follows } = await import('#/db/schema')
    const { and, eq } = await import('drizzle-orm')
    const d = db()
    const [c] = await d.select({ id: channels.id }).from(channels).where(eq(channels.slug, data.slug.toLowerCase())).limit(1)
    if (!c) throw new Error('Channel not found.')
    const where = and(eq(follows.userId, user.id), eq(follows.channelId, c.id))
    const [row] = await d.select().from(follows).where(where).limit(1)
    if (row) {
      await d.delete(follows).where(where)
      return { following: false }
    }
    await d.insert(follows).values({ userId: user.id, channelId: c.id }).onConflictDoNothing()
    return { following: true }
  })
