import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

/** The creator's coin as the studio shows it. */
export type StudioCoin = {
  status: 'none' | 'launching' | 'live' | 'failed'
  chain: import('./chains').ChainKey
  name: string | null
  ticker: string | null
  pair: string | null
  doorUsd: string
  tx: string | null
  error: string | null
  curve: string | null
  token: string | null
  state: import('./coin.server').CoinState | null
}

async function myChannel() {
  const { readSession } = await import('./session.server')
  const me = await readSession()
  if (!me) throw new Error('Sign in first.')
  const { db } = await import('#/db/client')
  const s = await import('#/db/schema')
  const { eq } = await import('drizzle-orm')
  const [c] = await db().select().from(s.channels).where(eq(s.channels.ownerId, me.id)).limit(1)
  if (!c) throw new Error('Start your channel first.')
  return { me, c }
}

type ChannelRow = typeof import('#/db/schema').channels.$inferSelect

async function studioCoinOf(c: ChannelRow): Promise<StudioCoin> {
  const status = (c.coinStatus ?? 'none') as StudioCoin['status']
  let state: StudioCoin['state'] = null
  if (status === 'live' && c.coinCurve && c.coinPair) {
    const { readCoin, isPairKey, isChainKey } = await import('./coin.server')
    const chain = isChainKey(c.coinChain) ? c.coinChain : 'base'
    if (isPairKey(c.coinPair)) state = await readCoin(chain, c.coinCurve as `0x${string}`, c.coinPair).catch(() => null)
  }
  const { isChainKey } = await import('./chains')
  return {
    status,
    chain: isChainKey(c.coinChain) ? c.coinChain : 'base',
    name: c.coinName,
    ticker: c.coinTicker,
    pair: c.coinPair,
    doorUsd: c.doorUsd,
    tx: c.coinTx,
    error: c.coinError,
    curve: c.coinCurve,
    token: c.coinAddress,
    state,
  }
}

/** Applies the launch API's answer to the channel. */
async function apply(channelId: string, a: import('./coin.server').LaunchAnswer) {
  const { db } = await import('#/db/client')
  const s = await import('#/db/schema')
  const { eq } = await import('drizzle-orm')
  const set: Partial<ChannelRow> = {}
  if (a.status === 'launched' && a.curve && a.token) {
    Object.assign(set, { coinStatus: 'live', coinCurve: a.curve, coinAddress: a.token, coinLaunchedAt: new Date(), coinError: null })
    if (a.tx) set.coinTx = a.tx
  } else if (a.status === 'sent' || a.status === 'launching') {
    Object.assign(set, { coinStatus: 'launching', coinTx: a.tx ?? null })
  } else if (a.status === 'rejected' || a.status === 'failed') {
    Object.assign(set, { coinStatus: 'failed', coinError: a.reason ?? 'The launch did not go through.' })
  } else {
    // unavailable / unknown: leave it launching; the studio asks again
    return
  }
  await db().update(s.channels).set(set).where(eq(s.channels.id, channelId))
}

const launchInput = z.object({
  name: z.string().trim().min(2).max(32),
  symbol: z
    .string()
    .trim()
    .transform((v) => v.replace(/^\$/, '').toUpperCase())
    .pipe(z.string().regex(/^[A-Z][A-Z0-9]{1,9}$/, 'The ticker is 2 to 10 letters or digits, starting with a letter.')),
  chain: z.enum(['base', 'arbitrum', 'robinhood']).default('base'),
  pair: z.enum(['dollars', 'eth', 'gold']),
  doorUsd: z.union([z.literal(5), z.literal(10), z.literal(25), z.literal(50)]),
})

/** Coin pages link back here; the launch API only stores links on this origin. */
const SITE_ORIGIN = 'https://shadowtv.diamondz.one'
const RETRY_WAIT_MS = 60_000
const UNSEEN_TIMEOUT_MS = 2 * 60_000

/** Launch the channel's coin on Base. The creator pays nothing now; the $5 fee comes out of the first earnings. */
export const launchCoin = createServerFn({ method: 'POST' })
  .validator((d: unknown) => launchInput.parse(d))
  .handler(async ({ data }): Promise<StudioCoin> => {
    const { me, c } = await myChannel()
    const { env } = await import('cloudflare:workers')
    if (env.PREVIEW === '1') {
      const { PREVIEW_NO_MONEY } = await import('./coin.server')
      throw new Error(PREVIEW_NO_MONEY)
    }
    if (c.coinStatus === 'live' || c.coinStatus === 'launching') throw new Error('This channel already has a coin.')
    const { db } = await import('#/db/client')
    const s = await import('#/db/schema')
    const { and, eq, or, isNull, lt } = await import('drizzle-orm')
    const requestId = crypto.randomUUID()
    const retryAfter = new Date(Date.now() - RETRY_WAIT_MS)
    // Claim the launch: only one press wins, even from two tabs, and a retry waits a minute after the last attempt.
    const claimed = await db()
      .update(s.channels)
      .set({
        coinStatus: 'launching',
        coinRequestId: requestId,
        coinRequestedAt: new Date(),
        coinName: data.name,
        coinTicker: data.symbol,
        coinPair: data.pair,
        coinChain: data.chain,
        doorUsd: String(data.doorUsd),
        coinError: null,
        coinTx: null,
      })
      .where(
        and(
          eq(s.channels.id, c.id),
          or(isNull(s.channels.coinStatus), eq(s.channels.coinStatus, 'failed')),
          or(isNull(s.channels.coinRequestedAt), lt(s.channels.coinRequestedAt, retryAfter)),
        ),
      )
      .returning({ id: s.channels.id })
    if (claimed.length === 0) {
      if (c.coinRequestedAt && c.coinRequestedAt > retryAfter) throw new Error('Give it a minute before trying again.')
      throw new Error('This channel already has a coin.')
    }

    const { requestLaunch, CHAINS } = await import('./coin.server')
    try {
      const answer = await requestLaunch({
        requestId,
        userId: me.id,
        name: data.name,
        symbol: data.symbol,
        pair: data.pair,
        chainId: CHAINS[data.chain].id,
        description: c.tagline ?? `${c.name} on Shadow Live`,
        // A fixed public origin, never the request's Host header.
        channelUrl: `${SITE_ORIGIN}/c/${c.slug}`,
      })
      await apply(c.id, answer)
    } catch {
      // No answer is not a "no": the launch API may have got the request and be launching now. Stay "launching";
      // the studio asks the API about this request id, and it times out only if the API never saw it.
    }
    const [fresh] = await db().select().from(s.channels).where(eq(s.channels.id, c.id)).limit(1)
    return studioCoinOf(fresh)
  })

/** The studio's view of the coin; while launching it asks the launch API for news first. */
export const getStudioCoin = createServerFn({ method: 'GET' }).handler(async (): Promise<StudioCoin | null> => {
  const { readSession } = await import('./session.server')
  if (!(await readSession())) return null
  const { c } = await myChannel().catch(() => ({ c: null }))
  if (!c) return null
  if (c.coinStatus === 'launching' && c.coinRequestId) {
    const { launchStatus } = await import('./coin.server')
    let a = await launchStatus(c.coinRequestId).catch(() => null)
    // The API has no record of this request: it never arrived. Once that has been true for a while, it failed.
    if (a?.status === 'unknown' && c.coinRequestedAt && Date.now() - c.coinRequestedAt.getTime() > UNSEEN_TIMEOUT_MS) {
      a = { status: 'failed', reason: "The launch request didn't reach the launch service. Nothing was charged. Try again." }
    }
    if (a) {
      await apply(c.id, a)
      const { db } = await import('#/db/client')
      const s = await import('#/db/schema')
      const { eq } = await import('drizzle-orm')
      const [fresh] = await db().select().from(s.channels).where(eq(s.channels.id, c.id)).limit(1)
      return studioCoinOf(fresh)
    }
  }
  return studioCoinOf(c)
})

export type ChannelCoin = {
  ticker: string
  name: string | null
  doorUsd: number
  state: import('./coin.server').CoinState | null
  /** The signed-in viewer's holding, when signed in. */
  mine: { tokens: number; usd: number; wallet: string } | null
}

/** Public coin numbers for a channel page, plus the viewer's holding. Null when the channel has no live coin. */
export const getChannelCoin = createServerFn({ method: 'GET' })
  .validator((d: unknown) => z.object({ slug: z.string().min(1).max(64) }).parse(d))
  .handler(async ({ data }): Promise<ChannelCoin | null> => {
    const { db } = await import('#/db/client')
    const s = await import('#/db/schema')
    const { eq } = await import('drizzle-orm')
    const [c] = await db().select().from(s.channels).where(eq(s.channels.slug, data.slug)).limit(1)
    if (!c || c.coinStatus !== 'live' || !c.coinCurve || !c.coinAddress || !c.coinTicker || !c.coinPair) return null
    const { readCoin, holdingUsd, isPairKey, isChainKey } = await import('./coin.server')
    if (!isPairKey(c.coinPair)) return null
    const chain = isChainKey(c.coinChain) ? c.coinChain : 'base'
    const state = await readCoin(chain, c.coinCurve as `0x${string}`, c.coinPair).catch(() => null)
    let mine: ChannelCoin['mine'] = null
    const { readSession } = await import('./session.server')
    const me = await readSession()
    if (me && state) {
      const h = await holdingUsd(chain, c.coinAddress as `0x${string}`, me.wallet as `0x${string}`, state.priceUsd).catch(() => null)
      if (h) mine = { ...h, wallet: me.wallet }
    }
    return { ticker: c.coinTicker, name: c.coinName, doorUsd: Number(c.doorUsd), state, mine }
  })
