import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

export type Studio = {
  channel: { slug: string; name: string; tagline: string | null } | null
  live: { sessionId: string; title: string; startedAt: string } | null
} | null

/** The signed-in creator's channel and any show that is on. Null when signed out. */
export const getStudio = createServerFn({ method: 'GET' }).handler(async (): Promise<Studio> => {
  const { readSession } = await import('./session.server')
  const me = await readSession()
  if (!me) return null
  const { db } = await import('#/db/client')
  const s = await import('#/db/schema')
  const { and, desc, eq, isNull } = await import('drizzle-orm')
  const d = db()
  const [c] = await d.select().from(s.channels).where(eq(s.channels.ownerId, me.id)).limit(1)
  if (!c) return { channel: null, live: null }
  const [l] = await d
    .select()
    .from(s.liveSessions)
    .where(and(eq(s.liveSessions.channelId, c.id), isNull(s.liveSessions.endedAt)))
    .orderBy(desc(s.liveSessions.startedAt))
    .limit(1)
  return {
    channel: { slug: c.slug, name: c.name, tagline: c.tagline },
    live: l ? { sessionId: l.id, title: l.title, startedAt: l.startedAt.toISOString() } : null,
  }
})

/** Words that would collide with app routes or read as official. */
const RESERVED = new Set([
  'admin', 'api', 'app', 'c', 'discover', 'help', 'live', 'login', 'pass', 'settings', 'shadow', 'shadowlive', 'shadowtv',
  'studio', 'support', 'diamondz', 'doggydiamondz', 'official', 'staff', 'team', 'www',
])

const createInput = z.object({
  name: z.string().trim().min(2).max(40),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9](?:[a-z0-9-]{1,30}[a-z0-9])$/, 'Use 3 to 32 letters, numbers or dashes.'),
  tagline: z.string().trim().max(120).optional(),
})

/** One channel per person. The handle becomes the link: /c/<handle>. */
export const createChannel = createServerFn({ method: 'POST' })
  .validator((data: unknown) => createInput.parse(data))
  .handler(async ({ data }) => {
    const { readSession } = await import('./session.server')
    const me = await readSession()
    if (!me) throw new Error('Sign in to start a channel.')
    if (RESERVED.has(data.slug)) throw new Error('That handle is taken. Pick another.')
    const { db } = await import('#/db/client')
    const { channels } = await import('#/db/schema')
    const { eq, or } = await import('drizzle-orm')
    const d = db()
    const [clash] = await d
      .select({ ownerId: channels.ownerId, slug: channels.slug })
      .from(channels)
      .where(or(eq(channels.ownerId, me.id), eq(channels.slug, data.slug)))
      .limit(1)
    if (clash?.ownerId === me.id) throw new Error('You already have a channel.')
    if (clash) throw new Error('That handle is taken. Pick another.')
    const rows = await d
      .insert(channels)
      .values({ ownerId: me.id, slug: data.slug, name: data.name, tagline: data.tagline || null })
      .onConflictDoNothing()
      .returning({ slug: channels.slug })
    if (!rows[0]) throw new Error('That handle is taken. Pick another.')
    return { slug: rows[0].slug }
  })

async function myChannel() {
  const { readSession } = await import('./session.server')
  const me = await readSession()
  if (!me) throw new Error('Sign in to go live.')
  const { db } = await import('#/db/client')
  const { channels } = await import('#/db/schema')
  const { eq } = await import('drizzle-orm')
  const [c] = await db().select().from(channels).where(eq(channels.ownerId, me.id)).limit(1)
  if (!c) throw new Error('Start a channel first.')
  return c
}

/** Owner only: the WHIP URL for the channel's live input (created on first use). */
export const prepareGoLive = createServerFn({ method: 'POST' }).handler(async () => {
  const c = await myChannel()
  const video = await import('./video.server')
  let inputId = c.streamInputId
  if (!inputId) {
    inputId = await video.createLiveInput(c.slug)
    const { db } = await import('#/db/client')
    const { channels } = await import('#/db/schema')
    const { and, eq, isNull } = await import('drizzle-orm')
    const rows = await db()
      .update(channels)
      .set({ streamInputId: inputId })
      .where(and(eq(channels.id, c.id), isNull(channels.streamInputId)))
      .returning({ id: channels.streamInputId })
    if (!rows[0]) {
      // Another tab created it first; use that one.
      const [again] = await db().select({ id: channels.streamInputId }).from(channels).where(eq(channels.id, c.id)).limit(1)
      inputId = again!.id!
    }
  }
  return { publishUrl: await video.getPublishUrl(inputId) }
})

/** Called once the camera is reaching the video service. Ends any earlier open show first. */
export const startShow = createServerFn({ method: 'POST' })
  .validator((data: unknown) => z.object({ title: z.string().trim().min(1).max(80) }).parse(data))
  .handler(async ({ data }) => {
    const c = await myChannel()
    if (!c.streamInputId) throw new Error('Press Go live again.')
    const { db } = await import('#/db/client')
    const { liveSessions } = await import('#/db/schema')
    const { and, eq, isNull } = await import('drizzle-orm')
    const d = db()
    const now = new Date()
    const ended = await d
      .update(liveSessions)
      .set({ endedAt: now })
      .where(and(eq(liveSessions.channelId, c.id), isNull(liveSessions.endedAt)))
      .returning({ id: liveSessions.id, backstageInputId: liveSessions.backstageInputId })
    const { closeBackstage } = await import('./backstage.server')
    for (const s of ended) if (s.backstageInputId) await closeBackstage(s)
    const [row] = await d
      .insert(liveSessions)
      .values({ channelId: c.id, title: data.title, streamInputId: c.streamInputId, startedAt: now, lastHeartbeatAt: now })
      .returning({ id: liveSessions.id })
    return { sessionId: row.id }
  })

/** The studio pings every 20 s while on air. */
export const heartbeat = createServerFn({ method: 'POST' })
  .validator((data: unknown) => z.object({ sessionId: z.string().uuid() }).parse(data))
  .handler(async ({ data }) => {
    const c = await myChannel()
    const { db } = await import('#/db/client')
    const { liveSessions } = await import('#/db/schema')
    const { and, eq, isNull } = await import('drizzle-orm')
    const rows = await db()
      .update(liveSessions)
      .set({ lastHeartbeatAt: new Date() })
      .where(and(eq(liveSessions.id, data.sessionId), eq(liveSessions.channelId, c.id), isNull(liveSessions.endedAt)))
      .returning({ id: liveSessions.id, backstageInputId: liveSessions.backstageInputId, backstageUntil: liveSessions.backstageUntil })
    // A Backstage moment the studio didn't end (tab closed, crash) is closed 30 s after its time runs out.
    const r = rows[0]
    if (r?.backstageInputId && r.backstageUntil && r.backstageUntil.getTime() < Date.now() - 30_000) {
      const { closeBackstage } = await import('./backstage.server')
      await closeBackstage(r)
    }
    return { onAir: rows.length > 0 }
  })

export const endShow = createServerFn({ method: 'POST' }).handler(async () => {
  const c = await myChannel()
  const { db } = await import('#/db/client')
  const { liveSessions } = await import('#/db/schema')
  const { and, eq, isNull } = await import('drizzle-orm')
  const ended = await db()
    .update(liveSessions)
    .set({ endedAt: new Date() })
    .where(and(eq(liveSessions.channelId, c.id), isNull(liveSessions.endedAt)))
    .returning({ id: liveSessions.id, backstageInputId: liveSessions.backstageInputId, relayIngressId: liveSessions.relayIngressId, relayEgressId: liveSessions.relayEgressId })
  const { closeBackstage } = await import('./backstage.server')
  for (const s of ended) if (s.backstageInputId) await closeBackstage(s)
  // Stop sending to Kick/Twitch with the show.
  const { stopRelayFor } = await import('./relay.server')
  for (const s of ended) if (s.relayIngressId || s.relayEgressId) await stopRelayFor(s.id, s.relayIngressId, s.relayEgressId).catch(() => {})
  return { ok: true as const }
})
