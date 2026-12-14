/**
 * Minimal WHIP publisher: offer → POST application/sdp → answer, with teardown by DELETE on the
 * session resource. Adapted from the Crabs in a Barrel publisher, which already handled redirects
 * and ICE servers advertised in `Link` headers (RFC 9725 §4.6).
 */

export type WhipState = 'connecting' | 'live' | 'error' | 'ended'

export type WhipSession = {
  stop: () => void
  /** Swap the outgoing video track (front/back camera) without renegotiating. */
  replaceVideoTrack: (track: MediaStreamTrack) => Promise<void>
  /** Swap the outgoing audio; null sends silence. */
  replaceAudioTrack: (track: MediaStreamTrack | null) => Promise<void>
}

function parseIceParam(attrs: string, name: string): string | undefined {
  return attrs.match(new RegExp(`${name}\\s*=\\s*"([^"]+)"`, 'i'))?.[1] ?? attrs.match(new RegExp(`${name}\\s*=\\s*([^;\\s,]+)`, 'i'))?.[1]
}

function parseLinkIceServers(linkHeader: string | null): RTCIceServer[] {
  if (!linkHeader) return []
  const parts: string[] = []
  let depth = 0
  let inQuote = false
  let buf = ''
  for (const ch of linkHeader) {
    if (ch === '"') inQuote = !inQuote
    else if (!inQuote && ch === '<') depth++
    else if (!inQuote && ch === '>') depth--
    if (ch === ',' && !inQuote && depth === 0) {
      parts.push(buf)
      buf = ''
    } else buf += ch
  }
  if (buf.trim()) parts.push(buf)
  const out: RTCIceServer[] = []
  for (const raw of parts) {
    const bracket = raw.match(/<([^>]+)>\s*(.*)/)
    let url: string
    let attrs: string
    if (bracket) {
      url = bracket[1].trim()
      attrs = bracket[2]
    } else {
      const trimmed = raw.trim()
      const semi = trimmed.indexOf(';')
      if (semi < 0) continue
      url = trimmed.slice(0, semi).trim()
      attrs = trimmed.slice(semi)
    }
    if (!/^(stun|turn|turns):/i.test(url) || !/rel\s*=\s*"?ice-server"?/i.test(attrs)) continue
    const server: RTCIceServer = { urls: url }
    const u = parseIceParam(attrs, 'username')
    const c = parseIceParam(attrs, 'credential')
    if (u) server.username = u
    if (c) server.credential = c
    out.push(server)
  }
  return out
}

const FALLBACK_ICE: RTCIceServer[] = [{ urls: 'stun:stun.cloudflare.com:3478' }]

function iceComplete(pc: RTCPeerConnection, timeoutMs: number): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve()
  return new Promise((resolve) => {
    const to = setTimeout(resolve, timeoutMs)
    pc.addEventListener('icegatheringstatechange', () => {
      if (pc.iceGatheringState === 'complete') {
        clearTimeout(to)
        resolve()
      }
    })
  })
}

/** `bearer`: some WHIP services (LiveKit ingress) take the stream key as a Bearer token. */
export async function whipPublish(url: string, stream: MediaStream, onState: (s: WhipState) => void, bearer?: string): Promise<WhipSession> {
  const pc = new RTCPeerConnection({ iceServers: FALLBACK_ICE, bundlePolicy: 'max-bundle' })
  for (const track of stream.getTracks()) pc.addTransceiver(track, { direction: 'sendonly', streams: [stream] })

  let stopped = false
  let liveTimer: ReturnType<typeof setTimeout> | null = null
  const connected = () => pc.connectionState === 'connected' || pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed'
  const markLive = () => {
    if (stopped) return
    if (liveTimer) clearTimeout(liveTimer)
    onState('live')
  }

  pc.onconnectionstatechange = () => {
    if (stopped) return
    const s = pc.connectionState
    if (s === 'connected') markLive()
    else if (s === 'failed') onState('error')
    else if (s === 'disconnected' || s === 'closed') onState('ended')
  }
  pc.oniceconnectionstatechange = () => {
    if (stopped) return
    if (connected()) markLive()
    else if (pc.iceConnectionState === 'failed') onState('error')
  }

  onState('connecting')
  const offer = await pc.createOffer()
  await pc.setLocalDescription(offer)
  await iceComplete(pc, 5000)

  let res: Response
  try {
    res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/sdp', ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) }, body: pc.localDescription?.sdp ?? offer.sdp ?? '' })
  } catch (e) {
    pc.close()
    throw new Error(`Could not reach the video service: ${e instanceof Error ? e.message : String(e)}`)
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => '')
    pc.close()
    throw new Error(`The video service refused the stream (${res.status}${detail ? `: ${detail.slice(0, 140)}` : ''})`)
  }

  // Relay (ICE) servers the service offers. Services format these differently (LiveKit's are not all accepted by
  // browsers): keep the ones this browser takes, and never fail the stream over them.
  const linkIce = parseLinkIceServers(res.headers.get('link'))
  if (linkIce.length) {
    const base = pc.getConfiguration()
    try {
      pc.setConfiguration({ ...base, iceServers: [...linkIce, ...FALLBACK_ICE] })
    } catch {
      const ok = linkIce.filter((srv) => {
        try {
          new RTCPeerConnection({ iceServers: [srv] }).close()
          return true
        } catch {
          return false
        }
      })
      try {
        if (ok.length) pc.setConfiguration({ ...base, iceServers: [...ok, ...FALLBACK_ICE] })
      } catch {
        /* keep the fallback servers */
      }
    }
  }
  const answer = await res.text()
  const loc = res.headers.get('location')
  const resource = loc ? new URL(loc, res.url).toString() : null
  await pc.setRemoteDescription({ type: 'answer', sdp: answer })

  liveTimer = setTimeout(() => {
    if (stopped || connected()) return
    stopped = true
    try {
      pc.close()
    } catch {
      /* already closed */
    }
    onState('error')
  }, 30000)

  return {
    stop: () => {
      stopped = true
      if (liveTimer) clearTimeout(liveTimer)
      if (resource) void fetch(resource, { method: 'DELETE', headers: bearer ? { Authorization: `Bearer ${bearer}` } : {} }).catch(() => {})
      try {
        pc.close()
      } catch {
        /* already closed */
      }
      onState('ended')
    },
    replaceVideoTrack: async (track) => {
      const sender = pc.getSenders().find((s) => s.track?.kind === 'video') ?? pc.getSenders().find((s) => !s.track)
      if (!sender) throw new Error('No video sender to replace')
      await sender.replaceTrack(track)
    },
    replaceAudioTrack: async (track) => {
      const sender = pc.getTransceivers().find((t) => t.receiver.track.kind === 'audio')?.sender
      if (!sender) return
      await sender.replaceTrack(track)
    },
  }
}
