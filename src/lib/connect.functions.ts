import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

export type Destination = {
  platform: 'kick' | 'twitch' | 'tiktok'
  connected: boolean
  accountName: string | null
  enabled: boolean
  /** Kick/Twitch: the show is going out there right now. */
  sending: boolean
}

/** The signed-in creator's "Also stream to" rows. Never includes keys or tokens. */
export const getDestinations = createServerFn({ method: 'GET' }).handler(async (): Promise<Destination[]> => {
  const { readSession } = await import('./session.server')
  const me = await readSession()
  const order = ['kick', 'twitch', 'tiktok'] as const
  if (!me) return order.map((platform) => ({ platform, connected: false, accountName: null, enabled: false, sending: false }))
  const { db } = await import('#/db/client')
  const s = await import('#/db/schema')
  const { eq } = await import('drizzle-orm')
  const rows = await db()
    .select({ platform: s.connections.platform, accountName: s.connections.accountName, enabled: s.connections.enabled })
    .from(s.connections)
    .where(eq(s.connections.userId, me.id))
  // Sending = this show's LiveKit egress is active.
  let active = false
  const { myLiveSession } = await import('./relay.server')
  const live = await myLiveSession(me.id)
  if (live?.relayEgressId) {
    const { egressInfo } = await import('./livekit.server')
    const info = await egressInfo(live.relayEgressId).catch(() => null)
    active = info?.status === 'EGRESS_ACTIVE'
  }
  return order.map((platform) => {
    const r = rows.find((x) => x.platform === platform)
    const enabled = !!r?.enabled
    return { platform, connected: !!r, accountName: r?.accountName ?? null, enabled, sending: active && enabled && platform !== 'tiktok' }
  })
})

/** Turn a connected destination on or off. */
export const setDestination = createServerFn({ method: 'POST' })
  .validator((d: unknown) => z.object({ platform: z.enum(['kick', 'twitch', 'tiktok']), enabled: z.boolean() }).parse(d))
  .handler(async ({ data }) => {
    const { readSession } = await import('./session.server')
    const me = await readSession()
    if (!me) throw new Error('Sign in first.')
    const { db } = await import('#/db/client')
    const s = await import('#/db/schema')
    const { and, eq } = await import('drizzle-orm')
    const [r] = await db()
      .update(s.connections)
      .set({ enabled: data.enabled, updatedAt: new Date() })
      .where(and(eq(s.connections.userId, me.id), eq(s.connections.platform, data.platform)))
      .returning({ id: s.connections.id })
    if (!r) throw new Error('Connect it first.')
    // Mid-show: add or remove this destination on the running relay. No relay yet: the studio starts one.
    let needsRelay = false
    if (data.platform !== 'tiktok') {
      const { myLiveSession, rtmpTargets } = await import('./relay.server')
      const live = await myLiveSession(me.id)
      if (live?.relayEgressId) {
        const [t] = await rtmpTargets(me.id, data.platform)
        if (t) {
          const { updateEgressUrls } = await import('./livekit.server')
          await updateEgressUrls(live.relayEgressId, data.enabled ? [t.url] : [], data.enabled ? [] : [t.url]).catch(() => {})
        }
      } else if (live && data.enabled) needsRelay = true
    }
    return { ok: true as const, needsRelay }
  })

/**
 * Disconnect (Figma D1/D2): stop sending there now, sign Shadow Live out of the platform where it keeps a login
 * (TikTok), and delete the connection: stream key, tokens and account name. Twitch's Developer Agreement asks for
 * exactly this on disconnect. Past TikTok post records stay; they hold no keys.
 */
export const disconnectDestination = createServerFn({ method: 'POST' })
  .validator((d: unknown) => z.object({ platform: z.enum(['kick', 'twitch', 'tiktok']) }).parse(d))
  .handler(async ({ data }) => {
    const { readSession } = await import('./session.server')
    const me = await readSession()
    if (!me) throw new Error('Sign in first.')
    const { db } = await import('#/db/client')
    const s = await import('#/db/schema')
    const { and, eq } = await import('drizzle-orm')
    const where = and(eq(s.connections.userId, me.id), eq(s.connections.platform, data.platform))
    const [c] = await db().select().from(s.connections).where(where)
    if (!c) return { ok: true as const }

    if (data.platform !== 'tiktok') {
      // Mid-show: take this destination off the running relay before its key is gone.
      const { myLiveSession, rtmpTargets } = await import('./relay.server')
      const live = await myLiveSession(me.id)
      if (live?.relayEgressId) {
        const [t] = await rtmpTargets(me.id, data.platform)
        if (t) {
          const { updateEgressUrls, egressInfo } = await import('./livekit.server')
          try {
            await updateEgressUrls(live.relayEgressId, [], [t.url])
          } catch {
            // Only go on if the relay has already stopped; otherwise it may still be sending there (Macroscope, PR #16).
            const info = await egressInfo(live.relayEgressId).catch(() => null)
            const running = !info || ['EGRESS_STARTING', 'EGRESS_ACTIVE', 'EGRESS_ENDING'].includes(String(info.status))
            if (running) throw new Error(`Couldn't stop sending to ${data.platform === 'kick' ? 'Kick' : 'Twitch'} just now. Try again in a moment.`)
          }
        }
      }
    } else {
      // TikTok keeps a login with us: revoke it at TikTok too (best effort; the row is deleted either way).
      const { env } = await import('cloudflare:workers')
      const { open } = await import('./connect.server')
      const token = c.accessTokenEnc ? await open(c.accessTokenEnc).catch(() => null) : null
      if (token)
        await fetch('https://open.tiktokapis.com/v2/oauth/revoke/', {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ client_key: env.TIKTOK_CLIENT_KEY ?? '', client_secret: env.TIKTOK_CLIENT_SECRET ?? '', token }),
        }).catch(() => {})
    }
    await db().delete(s.connections).where(where)
    return { ok: true as const }
  })
