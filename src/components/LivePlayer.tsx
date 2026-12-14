import { useEffect, useRef, useState } from 'react'

/**
 * Plays a live show over WHEP (WebRTC, sub-second). Starts muted because browsers block autoplay
 * with sound; one tap turns it on. If the creator is not sending yet, it retries quietly.
 */
export function LivePlayer({ src, poster, title, compact = false }: { src: string; poster?: string; title: string; compact?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null)
  const [state, setState] = useState<'loading' | 'playing' | 'waiting'>('loading')
  const [muted, setMuted] = useState(true)

  useEffect(() => {
    const video = ref.current
    if (!video) return
    let stopped = false
    let pc: RTCPeerConnection | null = null
    let resource: string | null = null
    let retry: ReturnType<typeof setTimeout> | null = null

    const cleanup = () => {
      if (resource) void fetch(resource, { method: 'DELETE' }).catch(() => {})
      resource = null
      pc?.close()
      pc = null
    }

    const again = () => {
      if (stopped) return
      cleanup()
      setState('waiting')
      retry = setTimeout(connect, 4000)
    }

    async function connect() {
      if (stopped) return
      try {
        const peer = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }], bundlePolicy: 'max-bundle' })
        pc = peer
        peer.addTransceiver('video', { direction: 'recvonly' })
        peer.addTransceiver('audio', { direction: 'recvonly' })
        const media = new MediaStream()
        peer.ontrack = (e) => {
          media.addTrack(e.track)
          if (video!.srcObject !== media) video!.srcObject = media
          video!.play().catch(() => {})
        }
        peer.onconnectionstatechange = () => {
          if (peer.connectionState === 'failed' || peer.connectionState === 'disconnected') again()
        }
        const offer = await peer.createOffer()
        await peer.setLocalDescription(offer)
        const res = await fetch(src, { method: 'POST', headers: { 'Content-Type': 'application/sdp' }, body: offer.sdp })
        if (!res.ok) return again()
        const loc = res.headers.get('location')
        resource = loc ? new URL(loc, res.url).toString() : null
        await peer.setRemoteDescription({ type: 'answer', sdp: await res.text() })
      } catch {
        again()
      }
    }

    const onPlaying = () => setState('playing')
    video.addEventListener('playing', onPlaying)
    void connect()

    return () => {
      stopped = true
      if (retry) clearTimeout(retry)
      video.removeEventListener('playing', onPlaying)
      cleanup()
    }
  }, [src])

  return (
    <div className={`player${compact ? ' compact' : ''}`}>
      <video ref={ref} poster={poster} muted={compact || muted} playsInline autoPlay aria-label={`${title}, live`} />
      {state !== 'playing' && <p className="label mute player-msg">{state === 'waiting' ? 'Waiting for the picture…' : 'Tuning in…'}</p>}
      {!compact && <span className="monitor-tag label on">Live</span>}
      {!compact && muted && (
        <button type="button" className="player-sound label" onClick={() => setMuted(false)}>
          Tap for sound
        </button>
      )}
    </div>
  )
}
