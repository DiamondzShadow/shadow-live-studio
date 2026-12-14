import { env } from 'cloudflare:workers'

/**
 * LiveKit Cloud, used only to send shows out (Cloudflare Stream can't restream WebRTC inputs). The studio publishes a
 * second copy of its picture to a WHIP ingress; a participant egress transcodes it once and pushes RTMP(S) to each
 * connected Kick/Twitch. Twirp JSON API, HS256 access tokens.
 */
const enc = new TextEncoder()
const b64url = (b: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(b instanceof Uint8Array ? b : new Uint8Array(b))))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')

function cfg() {
  if (!env.LIVEKIT_URL || !env.LIVEKIT_API_KEY || !env.LIVEKIT_API_SECRET) throw new Error('LiveKit is not set up on this server')
  return { api: env.LIVEKIT_URL.replace(/^wss:/, 'https:'), key: env.LIVEKIT_API_KEY, secret: env.LIVEKIT_API_SECRET }
}

async function token(video: Record<string, unknown>) {
  const { key, secret } = cfg()
  const now = Math.floor(Date.now() / 1000)
  const head = b64url(enc.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })))
  const body = b64url(enc.encode(JSON.stringify({ iss: key, sub: 'shadow-live', nbf: now - 10, exp: now + 600, video })))
  const k = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = b64url(await crypto.subtle.sign('HMAC', k, enc.encode(`${head}.${body}`)))
  return `${head}.${body}.${sig}`
}

async function twirp<T>(method: string, body: unknown, video: Record<string, unknown>): Promise<T> {
  const r = await fetch(`${cfg().api}/twirp/${method}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${await token(video)}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const j = (await r.json().catch(() => ({}))) as any
  if (!r.ok) throw new Error(`LiveKit ${method.split('/')[1]} failed (${r.status} ${j?.msg ?? ''})`.trim())
  return j as T
}

/** A WHIP ingress for this show's relay room: the studio sends its picture here, untouched (no transcoding). */
export async function createWhipIngress(room: string) {
  const r = await twirp<{ ingress_id: string; url: string; stream_key: string }>(
    'livekit.Ingress/CreateIngress',
    { input_type: 'WHIP_INPUT', name: room, room_name: room, participant_identity: 'studio', participant_name: 'Studio', enable_transcoding: false },
    { ingressAdmin: true },
  )
  return { ingressId: r.ingress_id, whipUrl: r.url, streamKey: r.stream_key }
}

export async function deleteIngress(ingressId: string) {
  await twirp('livekit.Ingress/DeleteIngress', { ingress_id: ingressId }, { ingressAdmin: true }).catch(() => {})
}

/**
 * Transcode the studio's picture once and push it to every RTMP(S) url. Kick: H.264, CBR, ≤8 Mbps, ≤1080p60, 2 s
 * keyframes; Twitch likewise. 720p30 at 3.5 Mbps fits both and keeps transcode cost low.
 */
export async function startEgress(room: string, urls: string[], recordKey?: string) {
  // Recording (for TikTok after the show) goes in the same transcode as the Kick/Twitch outputs.
  let file_outputs: unknown[] | undefined
  if (recordKey) {
    const { r2Config } = await import('./r2.server')
    const c = r2Config()
    file_outputs = [
      {
        file_type: 'MP4',
        filepath: recordKey,
        s3: { access_key: c.accessKey, secret: c.secret, bucket: c.bucket, endpoint: c.endpoint, region: 'auto', force_path_style: true },
      },
    ]
  }
  const r = await twirp<{ egress_id: string }>(
    'livekit.Egress/StartParticipantEgress',
    {
      room_name: room,
      identity: 'studio',
      screen_share: false,
      // Always include the stream output (even with no urls) so Kick/Twitch can be added mid-show.
      stream_outputs: [{ protocol: 'RTMP', urls }],
      ...(file_outputs ? { file_outputs } : {}),
      advanced: { width: 1280, height: 720, framerate: 30, video_codec: 'H264_MAIN', video_bitrate: 3500, key_frame_interval: 2, audio_codec: 'AAC', audio_bitrate: 128 },
    },
    { roomRecord: true },
  )
  return r.egress_id
}

export async function updateEgressUrls(egressId: string, add: string[], remove: string[]) {
  await twirp('livekit.Egress/UpdateStream', { egress_id: egressId, add_output_urls: add, remove_output_urls: remove }, { roomRecord: true })
}

export async function stopEgress(egressId: string) {
  await twirp('livekit.Egress/StopEgress', { egress_id: egressId }, { roomRecord: true }).catch(() => {})
}

/** EGRESS_STARTING / EGRESS_ACTIVE / EGRESS_ENDING / EGRESS_COMPLETE / EGRESS_FAILED …, with per-url stream status. */
export async function egressInfo(egressId: string) {
  const r = await twirp<{ items?: any[] }>('livekit.Egress/ListEgress', { egress_id: egressId }, { roomRecord: true })
  return r.items?.[0] ?? null
}
