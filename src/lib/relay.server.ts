/** Shared "Also stream to" relay helpers (server only). */

/**
 * The RTMP(S) base to push to. Kick's API gives the bare host (rtmps://<id>.global-contribute.live-video.net); Kick's
 * own setup uses …:443/app, so add the app path when it's missing. Twitch's is already …/app.
 */
export function ingestBase(platform: string, url: string) {
  const u = url.trim().replace(/\/+$/, '')
  if (platform === 'kick' && !/\/app$/.test(u)) return `${u.replace(/:443$/, '')}:443/app`
  return u
}
export async function myLiveSession(userId: string) {
  const { db } = await import('#/db/client')
  const s = await import('#/db/schema')
  const { and, desc, eq, isNull } = await import('drizzle-orm')
  const [row] = await db()
    .select({ l: s.liveSessions })
    .from(s.liveSessions)
    .innerJoin(s.channels, eq(s.channels.id, s.liveSessions.channelId))
    .where(and(eq(s.channels.ownerId, userId), isNull(s.liveSessions.endedAt)))
    .orderBy(desc(s.liveSessions.startedAt))
    .limit(1)
  return row?.l ?? null
}

/** The RTMP(S) urls (ingest + stream key) of the creator's Kick/Twitch connections, enabled ones only unless `platform` given. */
export async function rtmpTargets(userId: string, platform?: 'kick' | 'twitch') {
  const { db } = await import('#/db/client')
  const s = await import('#/db/schema')
  const { and, eq, inArray } = await import('drizzle-orm')
  const { open } = await import('./connect.server')
  const rows = await db()
    .select()
    .from(s.connections)
    .where(and(eq(s.connections.userId, userId), platform ? eq(s.connections.platform, platform) : inArray(s.connections.platform, ['kick', 'twitch'])))
  const out: { platform: string; url: string }[] = []
  for (const r of rows) {
    if (!platform && !r.enabled) continue
    if (!r.ingestUrl || !r.streamKeyEnc) continue
    out.push({ platform: r.platform, url: `${ingestBase(r.platform, r.ingestUrl)}/${await open(r.streamKeyEnc)}` })
  }
  return out
}

/** Stop sending and forget the relay on this live session. */
export async function stopRelayFor(sessionId: string, ingressId: string | null, egressId: string | null) {
  const { stopEgress, deleteIngress } = await import('./livekit.server')
  if (egressId) await stopEgress(egressId)
  if (ingressId) await deleteIngress(ingressId)
  const { db } = await import('#/db/client')
  const s = await import('#/db/schema')
  const { eq } = await import('drizzle-orm')
  await db().update(s.liveSessions).set({ relayRoom: null, relayIngressId: null, relayEgressId: null }).where(eq(s.liveSessions.id, sessionId))
}

/** TikTok is connected and turned on: record the show so it can be posted after. */
export async function wantsRecording(userId: string) {
  const { r2Ready } = await import('./r2.server')
  if (!r2Ready()) return false
  const { db } = await import('#/db/client')
  const s = await import('#/db/schema')
  const { and, eq } = await import('drizzle-orm')
  const [r] = await db()
    .select({ id: s.connections.id })
    .from(s.connections)
    .where(and(eq(s.connections.userId, userId), eq(s.connections.platform, 'tiktok'), eq(s.connections.enabled, true)))
    .limit(1)
  return !!r
}
