import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

const MAX_MINUTES = 15

async function myLiveSession() {
  const { readSession } = await import('./session.server')
  const me = await readSession()
  if (!me) throw new Error('Sign in first.')
  const { db } = await import('#/db/client')
  const s = await import('#/db/schema')
  const { and, desc, eq, gt, isNull } = await import('drizzle-orm')
  const d = db()
  const [c] = await d.select().from(s.channels).where(eq(s.channels.ownerId, me.id)).limit(1)
  if (!c) throw new Error('Start your channel first.')
  const [l] = await d
    .select()
    .from(s.liveSessions)
    .where(and(eq(s.liveSessions.channelId, c.id), isNull(s.liveSessions.endedAt), gt(s.liveSessions.lastHeartbeatAt, new Date(Date.now() - 90_000))))
    .orderBy(desc(s.liveSessions.startedAt))
    .limit(1)
  return { c, l: l ?? null }
}

/**
 * Starts a Backstage moment and returns the WHIP address for the real picture (owner only). Needs a live coin, a show
 * on air, and the studio camera on air (not a phone).
 */
export const startBackstage = createServerFn({ method: 'POST' })
  .validator((d: unknown) => z.object({ minutes: z.number().int().min(1).max(MAX_MINUTES) }).parse(d))
  .handler(async ({ data }) => {
    const { c, l } = await myLiveSession()
    if (c.coinStatus !== 'live') throw new Error('Launch your coin first: Backstage is for the people who hold it.')
    if (!l) throw new Error('Go live first.')
    if (l.programInputId) throw new Error('Cut to your studio camera first.')
    const { closeBackstage } = await import('./backstage.server')
    if (l.backstageInputId) await closeBackstage(l) // a stale one from an earlier moment
    const { createLiveInput, getPublishUrl } = await import('./video.server')
    const inputId = await createLiveInput(`${c.slug}/backstage`)
    const until = new Date(Date.now() + data.minutes * 60_000)
    const { db } = await import('#/db/client')
    const { liveSessions } = await import('#/db/schema')
    const { eq } = await import('drizzle-orm')
    await db().update(liveSessions).set({ backstageInputId: inputId, backstageUntil: until }).where(eq(liveSessions.id, l.id))
    return { publishUrl: await getPublishUrl(inputId), until: until.toISOString() }
  })

export const endBackstage = createServerFn({ method: 'POST' }).handler(async () => {
  const { l } = await myLiveSession()
  if (l) {
    const { closeBackstage } = await import('./backstage.server')
    await closeBackstage(l)
  }
  return { ok: true as const }
})

export type BackstagePass =
  | { open: true; playUrl: string; until: string }
  | { open: false; reason: 'none' | 'signin' | 'short'; heldUsd: number; doorUsd: number; ticker: string | null; until: string | null }

/** A viewer's way in: the Backstage playback address when they hold enough of the channel's coin. */
export const getBackstage = createServerFn({ method: 'GET' })
  .validator((d: unknown) => z.object({ slug: z.string().min(1).max(64) }).parse(d))
  .handler(async ({ data }): Promise<BackstagePass> => {
    const { db } = await import('#/db/client')
    const s = await import('#/db/schema')
    const { and, desc, eq, gt, isNull } = await import('drizzle-orm')
    const d = db()
    const [row] = await d
      .select({ l: s.liveSessions, c: s.channels })
      .from(s.liveSessions)
      .innerJoin(s.channels, eq(s.channels.id, s.liveSessions.channelId))
      .where(and(eq(s.channels.slug, data.slug.toLowerCase()), isNull(s.liveSessions.endedAt), gt(s.liveSessions.lastHeartbeatAt, new Date(Date.now() - 90_000))))
      .orderBy(desc(s.liveSessions.startedAt))
      .limit(1)
    const { backstageOn } = await import('./backstage.server')
    const door = Number(row?.c.doorUsd ?? 0)
    const ticker = row?.c.coinTicker ?? null
    if (!row || !backstageOn(row.l)) return { open: false, reason: 'none', heldUsd: 0, doorUsd: door, ticker, until: null }
    const until = row.l.backstageUntil!.toISOString()
    const { readSession } = await import('./session.server')
    const me = await readSession()
    if (!me) return { open: false, reason: 'signin', heldUsd: 0, doorUsd: door, ticker, until }
    // The creator always gets in to their own Backstage.
    let heldForPass: string | null = null
    if (row.c.ownerId !== me.id) {
      if (row.c.coinStatus !== 'live' || !row.c.coinCurve || !row.c.coinAddress || !row.c.coinPair) {
        return { open: false, reason: 'short', heldUsd: 0, doorUsd: door, ticker, until }
      }
      const { readCoin, holdingUsd, isPairKey, isChainKey } = await import('./coin.server')
      if (!isPairKey(row.c.coinPair)) return { open: false, reason: 'short', heldUsd: 0, doorUsd: door, ticker, until }
      const chain = isChainKey(row.c.coinChain) ? row.c.coinChain : 'base'
      const coin = await readCoin(chain, row.c.coinCurve as `0x${string}`, row.c.coinPair)
      const h = await holdingUsd(chain, row.c.coinAddress as `0x${string}`, me.wallet as `0x${string}`, coin.priceUsd)
      if (h.usd < door) return { open: false, reason: 'short', heldUsd: h.usd, doorUsd: door, ticker, until }
      heldForPass = h.usd.toFixed(2)
    }
    // Record the pass: chat checks it instead of reading the chain on every poll. It ends with the moment.
    await d
      .insert(s.backstagePasses)
      .values({ liveSessionId: row.l.id, moment: row.l.backstageInputId!, userId: me.id, heldUsd: heldForPass })
      .onConflictDoNothing()
    const { whepUrl } = await import('./video.server')
    return { open: true, playUrl: whepUrl(row.l.backstageInputId!), until }
  })

// ---------- Holders-only chat ----------

/** The channel's live session while a Backstage moment runs, or null. */
async function momentOf(slug: string) {
  const { db } = await import('#/db/client')
  const s = await import('#/db/schema')
  const { and, desc, eq, gt, isNull } = await import('drizzle-orm')
  const [row] = await db()
    .select({ l: s.liveSessions, c: s.channels })
    .from(s.liveSessions)
    .innerJoin(s.channels, eq(s.channels.id, s.liveSessions.channelId))
    .where(and(eq(s.channels.slug, slug.toLowerCase()), isNull(s.liveSessions.endedAt), gt(s.liveSessions.lastHeartbeatAt, new Date(Date.now() - 90_000))))
    .orderBy(desc(s.liveSessions.startedAt))
    .limit(1)
  const { backstageOn } = await import('./backstage.server')
  return row && backstageOn(row.l) ? row : null
}

/** The signed-in viewer, when they hold a pass for this moment (or own the channel). */
async function insider(slug: string) {
  const { readSession } = await import('./session.server')
  const me = await readSession()
  if (!me) return null
  const row = await momentOf(slug)
  if (!row) return null
  if (row.c.ownerId === me.id) return { me, row, isHost: true }
  const { db } = await import('#/db/client')
  const s = await import('#/db/schema')
  const { and, eq } = await import('drizzle-orm')
  const [pass] = await db()
    .select({ id: s.backstagePasses.id })
    .from(s.backstagePasses)
    .where(and(eq(s.backstagePasses.moment, row.l.backstageInputId!), eq(s.backstagePasses.userId, me.id)))
    .limit(1)
  return pass ? { me, row, isHost: false } : null
}

export type ChatMessage = { id: string; body: string; at: string; name: string; handle: string; avatarUrl: string | null; host: boolean; mine: boolean }
export type BackstageChat = { open: false } | { open: true; isHost: boolean; inside: number; messages: ChatMessage[]; hidden: string[] }

/** Chat for the current moment: messages after `after` (ISO time), newest last. Only for pass holders and the host. */
export const getBackstageChat = createServerFn({ method: 'GET' })
  .validator((d: unknown) => z.object({ slug: z.string().min(1).max(64), after: z.string().datetime().nullable() }).parse(d))
  .handler(async ({ data }): Promise<BackstageChat> => {
    const who = await insider(data.slug)
    if (!who) return { open: false }
    const { db } = await import('#/db/client')
    const s = await import('#/db/schema')
    const { and, asc, count, eq, gt } = await import('drizzle-orm')
    const moment = who.row.l.backstageInputId!
    const d = db()
    const [rows, [n], hiddenRows] = await Promise.all([
      d
        .select({ m: s.backstageMessages, u: s.users })
        .from(s.backstageMessages)
        .innerJoin(s.users, eq(s.users.id, s.backstageMessages.userId))
        .where(
          and(
            eq(s.backstageMessages.moment, moment),
            eq(s.backstageMessages.hidden, false),
            data.after ? gt(s.backstageMessages.createdAt, new Date(data.after)) : undefined,
          ),
        )
        .orderBy(asc(s.backstageMessages.createdAt))
        .limit(200),
      d.select({ n: count() }).from(s.backstagePasses).where(eq(s.backstagePasses.moment, moment)),
      // Hidden messages, so viewers who already have them drop them too.
      d
        .select({ id: s.backstageMessages.id })
        .from(s.backstageMessages)
        .where(and(eq(s.backstageMessages.moment, moment), eq(s.backstageMessages.hidden, true))),
    ])
    return {
      open: true,
      isHost: who.isHost,
      inside: Number(n?.n ?? 0),
      hidden: hiddenRows.map((h) => h.id),
      messages: rows.map(({ m, u }) => ({
        id: m.id,
        body: m.body,
        at: m.createdAt.toISOString(),
        name: u.displayName,
        handle: u.handle,
        avatarUrl: u.avatarUrl,
        host: u.id === who.row.c.ownerId,
        mine: u.id === who.me.id,
      })),
    }
  })

/** Post to the moment's chat: pass holders and the host, 280 characters, one message per person every 2 seconds. */
export const postBackstageMessage = createServerFn({ method: 'POST' })
  .validator((d: unknown) => z.object({ slug: z.string().min(1).max(64), body: z.string().trim().min(1).max(280) }).parse(d))
  .handler(async ({ data }) => {
    const who = await insider(data.slug)
    if (!who) throw new Error('Backstage chat is for holders while Backstage is on.')
    const { db } = await import('#/db/client')
    const s = await import('#/db/schema')
    const { and, eq, gt } = await import('drizzle-orm')
    const moment = who.row.l.backstageInputId!
    const d = db()
    const [recent] = await d
      .select({ id: s.backstageMessages.id })
      .from(s.backstageMessages)
      .where(and(eq(s.backstageMessages.moment, moment), eq(s.backstageMessages.userId, who.me.id), gt(s.backstageMessages.createdAt, new Date(Date.now() - 2000))))
      .limit(1)
    if (recent) throw new Error('One message every 2 seconds.')
    await d.insert(s.backstageMessages).values({ liveSessionId: who.row.l.id, moment, userId: who.me.id, body: data.body })
    return { ok: true as const }
  })

/** The host hides a message from the moment's chat. */
export const hideBackstageMessage = createServerFn({ method: 'POST' })
  .validator((d: unknown) => z.object({ slug: z.string().min(1).max(64), id: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const who = await insider(data.slug)
    if (!who?.isHost) throw new Error('Only the host can hide messages.')
    const { db } = await import('#/db/client')
    const s = await import('#/db/schema')
    const { and, eq } = await import('drizzle-orm')
    await db()
      .update(s.backstageMessages)
      .set({ hidden: true })
      .where(and(eq(s.backstageMessages.id, data.id), eq(s.backstageMessages.moment, who.row.l.backstageInputId!)))
    return { ok: true as const }
  })
