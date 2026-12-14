import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

/** A phone counts as connected while its last ping is under 30 s old. */
const CONNECTED_MS = 30_000

const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{32}$/)

function newToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(24))
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function ownChannel() {
  const { readSession } = await import('./session.server')
  const me = await readSession()
  if (!me) throw new Error('Sign in first.')
  const { db } = await import('#/db/client')
  const { channels } = await import('#/db/schema')
  const { eq } = await import('drizzle-orm')
  const [c] = await db().select().from(channels).where(eq(channels.ownerId, me.id)).limit(1)
  if (!c) throw new Error('Start a channel first.')
  return c
}

export type StudioCamera = { id: string; name: string; token: string; connected: boolean; playUrl: string | null; inputId: string | null }

/** The creator's phone cameras with their live state and a preview URL. */
export const listCameras = createServerFn({ method: 'GET' }).handler(async (): Promise<StudioCamera[]> => {
  const c = await ownChannel()
  const { db } = await import('#/db/client')
  const { cameras } = await import('#/db/schema')
  const { asc, eq } = await import('drizzle-orm')
  const { whepUrl } = await import('./video.server')
  const rows = await db().select().from(cameras).where(eq(cameras.channelId, c.id)).orderBy(asc(cameras.createdAt))
  const now = Date.now()
  return rows.map((r) => {
    const connected = !!r.lastSeenAt && now - r.lastSeenAt.getTime() < CONNECTED_MS
    return {
      id: r.id,
      name: r.name,
      token: r.token,
      connected,
      inputId: r.streamInputId,
      playUrl: connected && r.streamInputId ? whepUrl(r.streamInputId) : null,
    }
  })
})

export const addCamera = createServerFn({ method: 'POST' })
  .validator((data: unknown) => z.object({ name: z.string().trim().min(1).max(30) }).parse(data))
  .handler(async ({ data }) => {
    const c = await ownChannel()
    const { db } = await import('#/db/client')
    const { cameras } = await import('#/db/schema')
    const { count, eq } = await import('drizzle-orm')
    const d = db()
    const [{ n }] = await d.select({ n: count() }).from(cameras).where(eq(cameras.channelId, c.id))
    if (Number(n) >= 6) throw new Error('Six phone cameras is the most a channel can have.')
    const [row] = await d.insert(cameras).values({ channelId: c.id, name: data.name, token: newToken() }).returning({ id: cameras.id, token: cameras.token })
    return row
  })

export const removeCamera = createServerFn({ method: 'POST' })
  .validator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ data }) => {
    const c = await ownChannel()
    const { db } = await import('#/db/client')
    const { cameras, liveSessions } = await import('#/db/schema')
    const { and, eq, isNull } = await import('drizzle-orm')
    const d = db()
    const [cam] = await d.select().from(cameras).where(and(eq(cameras.id, data.id), eq(cameras.channelId, c.id))).limit(1)
    if (!cam) return { ok: true as const }
    if (cam.streamInputId) {
      // If this phone is on air, cut back to the studio camera first.
      await d
        .update(liveSessions)
        .set({ programInputId: null })
        .where(and(eq(liveSessions.channelId, c.id), isNull(liveSessions.endedAt), eq(liveSessions.programInputId, cam.streamInputId)))
      const { deleteLiveInput } = await import('./video.server')
      await deleteLiveInput(cam.streamInputId).catch(() => {})
    }
    await d.delete(cameras).where(eq(cameras.id, cam.id))
    return { ok: true as const }
  })

/** Cut to a camera. `cameraId: null` = the studio's own camera. Only during an open show. */
export const setProgram = createServerFn({ method: 'POST' })
  .validator((data: unknown) => z.object({ cameraId: z.string().uuid().nullable() }).parse(data))
  .handler(async ({ data }) => {
    const c = await ownChannel()
    const { db } = await import('#/db/client')
    const { cameras, liveSessions } = await import('#/db/schema')
    const { and, eq, isNull } = await import('drizzle-orm')
    const d = db()
    let inputId: string | null = null
    if (data.cameraId) {
      const [cam] = await d.select().from(cameras).where(and(eq(cameras.id, data.cameraId), eq(cameras.channelId, c.id))).limit(1)
      if (!cam?.streamInputId) throw new Error('That phone is not sending yet.')
      inputId = cam.streamInputId
    }
    const rows = await d
      .update(liveSessions)
      .set({ programInputId: inputId })
      .where(and(eq(liveSessions.channelId, c.id), isNull(liveSessions.endedAt)))
      .returning({ id: liveSessions.id })
    if (!rows.length) throw new Error('Go live first, then switch cameras.')
    return { ok: true as const }
  })

/** Public: what a channel's viewers should be playing right now. */
export const getProgram = createServerFn({ method: 'GET' })
  .validator((data: unknown) => z.object({ slug: z.string().min(1).max(64) }).parse(data))
  .handler(async ({ data }) => {
    const { db } = await import('#/db/client')
    const { channels, liveSessions } = await import('#/db/schema')
    const { and, desc, eq, gt, isNull } = await import('drizzle-orm')
    const [row] = await db()
      .select({ s: liveSessions })
      .from(liveSessions)
      .innerJoin(channels, eq(channels.id, liveSessions.channelId))
      .where(
        and(eq(channels.slug, data.slug.toLowerCase()), isNull(liveSessions.endedAt), gt(liveSessions.lastHeartbeatAt, new Date(Date.now() - 90_000))),
      )
      .orderBy(desc(liveSessions.startedAt))
      .limit(1)
    const input = row ? (row.s.programInputId ?? row.s.streamInputId) : null
    if (!input) return { playUrl: null, backstageUntil: null }
    const { whepUrl } = await import('./video.server')
    const { backstageOn } = await import('./backstage.server')
    // Public: only when Backstage ends. Its playback address goes out through getBackstage, to holders.
    return { playUrl: whepUrl(input), backstageUntil: backstageOn(row!.s) ? row!.s.backstageUntil!.toISOString() : null }
  })

async function cameraByToken(token: string) {
  const { db } = await import('#/db/client')
  const { cameras, channels } = await import('#/db/schema')
  const { eq } = await import('drizzle-orm')
  const [row] = await db()
    .select({ cam: cameras, channel: channels })
    .from(cameras)
    .innerJoin(channels, eq(channels.id, cameras.channelId))
    .where(eq(cameras.token, token))
    .limit(1)
  return row ?? null
}

/** Public (the token is the credential): who this phone is filming for. */
export const getCamera = createServerFn({ method: 'GET' })
  .validator((data: unknown) => z.object({ token: tokenSchema }).parse(data))
  .handler(async ({ data }) => {
    const row = await cameraByToken(data.token)
    if (!row) return null
    return { cameraName: row.cam.name, channelName: row.channel.name, channelSlug: row.channel.slug }
  })

/** Public (token): the WHIP URL for this phone's own input, created on first connect. */
export const joinCamera = createServerFn({ method: 'POST' })
  .validator((data: unknown) => z.object({ token: tokenSchema }).parse(data))
  .handler(async ({ data }) => {
    const row = await cameraByToken(data.token)
    if (!row) throw new Error('This camera link is no longer active. Ask the creator for a new QR code.')
    const video = await import('./video.server')
    let inputId = row.cam.streamInputId
    if (!inputId) {
      inputId = await video.createLiveInput(`${row.channel.slug}/cam-${row.cam.id.slice(0, 8)}`)
      const { db } = await import('#/db/client')
      const { cameras } = await import('#/db/schema')
      const { and, eq, isNull } = await import('drizzle-orm')
      const updated = await db()
        .update(cameras)
        .set({ streamInputId: inputId })
        .where(and(eq(cameras.id, row.cam.id), isNull(cameras.streamInputId)))
        .returning({ id: cameras.streamInputId })
      if (!updated[0]) {
        await video.deleteLiveInput(inputId).catch(() => {})
        const again = await cameraByToken(data.token)
        inputId = again!.cam.streamInputId!
      }
    }
    return { publishUrl: await video.getPublishUrl(inputId) }
  })

/** Public (token): the phone pings while sending; the answer tells it whether it is on air. */
export const pingCamera = createServerFn({ method: 'POST' })
  .validator((data: unknown) => z.object({ token: tokenSchema, leaving: z.boolean().optional() }).parse(data))
  .handler(async ({ data }) => {
    const row = await cameraByToken(data.token)
    if (!row) return { onAir: false, gone: true }
    const { db } = await import('#/db/client')
    const { cameras, liveSessions } = await import('#/db/schema')
    const { and, eq, isNull } = await import('drizzle-orm')
    const d = db()
    await d.update(cameras).set({ lastSeenAt: data.leaving ? null : new Date() }).where(eq(cameras.id, row.cam.id))
    if (!row.cam.streamInputId) return { onAir: false, gone: false }
    const [live] = await d
      .select({ p: liveSessions.programInputId })
      .from(liveSessions)
      .where(and(eq(liveSessions.channelId, row.channel.id), isNull(liveSessions.endedAt)))
      .limit(1)
    return { onAir: !!live && live.p === row.cam.streamInputId, gone: false }
  })
