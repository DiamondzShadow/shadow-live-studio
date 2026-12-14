import { createServerFn } from '@tanstack/react-start'

async function me() {
  const { readSession } = await import('./session.server')
  const u = await readSession()
  if (!u) throw new Error('Sign in first.')
  return u
}

/**
 * The studio is live and has Kick or Twitch turned on: open a LiveKit WHIP ingress for a second copy of the picture.
 * Returns null when nothing is turned on.
 */
export const startRelay = createServerFn({ method: 'POST' }).handler(async () => {
  const u = await me()
  const { myLiveSession, rtmpTargets, stopRelayFor, wantsRecording } = await import('./relay.server')
  const live = await myLiveSession(u.id)
  if (!live) throw new Error('Go live first.')
  if (!(await rtmpTargets(u.id)).length && !(await wantsRecording(u.id))) return null
  // A fresh ingress each time (a reload loses the old one's key).
  if (live.relayIngressId || live.relayEgressId) await stopRelayFor(live.id, live.relayIngressId, live.relayEgressId)
  const { createWhipIngress } = await import('./livekit.server')
  const room = `sl-${live.id}`
  const ing = await createWhipIngress(room)
  const { db } = await import('#/db/client')
  const s = await import('#/db/schema')
  const { eq } = await import('drizzle-orm')
  await db().update(s.liveSessions).set({ relayRoom: room, relayIngressId: ing.ingressId, relayEgressId: null }).where(eq(s.liveSessions.id, live.id))
  return { whipUrl: ing.whipUrl, streamKey: ing.streamKey }
})

/** The relay copy is flowing: start sending it to every turned-on destination (once). */
export const relayLive = createServerFn({ method: 'POST' }).handler(async () => {
  const u = await me()
  const { myLiveSession, rtmpTargets, wantsRecording } = await import('./relay.server')
  const live = await myLiveSession(u.id)
  if (!live?.relayRoom) return { sending: false }
  if (live.relayEgressId) return { sending: true }
  const urls = (await rtmpTargets(u.id)).map((t) => t.url)
  // Record once per show (a reconnect mid-show keeps the first recording).
  const record = !live.recordingKey && (await wantsRecording(u.id))
  if (!urls.length && !record) return { sending: false }
  const recordKey = record ? `recordings/${live.id}.mp4` : undefined
  const { startEgress } = await import('./livekit.server')
  let egressId: string
  try {
    egressId = await startEgress(live.relayRoom, urls, recordKey)
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'LiveKit refused'
    // A destination LiveKit won't take must not stop the others or the recording: retry once without the outputs,
    // then add them one by one so only the bad one is left out.
    if (urls.length && !/participant|not found|does not exist/i.test(msg)) {
      try {
        egressId = await startEgress(live.relayRoom, [], recordKey)
        const { updateEgressUrls } = await import('./livekit.server')
        for (const u of urls) await updateEgressUrls(egressId, [u], []).catch(() => {})
      } catch {
        return { sending: false, error: msg }
      }
    } else {
      // The participant may not be in the room yet: the studio retries.
      return { sending: false, error: msg }
    }
  }
  const { db } = await import('#/db/client')
  const s = await import('#/db/schema')
  const { eq } = await import('drizzle-orm')
  await db()
    .update(s.liveSessions)
    .set({ relayEgressId: egressId, ...(recordKey ? { recordingKey: recordKey, recordingStatus: 'recording', recordingEgressId: egressId } : {}) })
    .where(eq(s.liveSessions.id, live.id))
  return { sending: true }
})

export const stopRelay = createServerFn({ method: 'POST' }).handler(async () => {
  const u = await me()
  const { myLiveSession, stopRelayFor } = await import('./relay.server')
  const live = await myLiveSession(u.id)
  if (live && (live.relayIngressId || live.relayEgressId)) await stopRelayFor(live.id, live.relayIngressId, live.relayEgressId)
  return { ok: true as const }
})
