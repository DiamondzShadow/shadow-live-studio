import { createFileRoute, notFound } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { getCamera, joinCamera, pingCamera } from '#/lib/cameras.functions'
import { whipPublish, type WhipSession } from '#/lib/whip'

export const Route = createFileRoute('/cam/$token')({
  loader: async ({ params }) => {
    if (!/^[A-Za-z0-9_-]{32}$/.test(params.token)) throw notFound()
    const cam = await getCamera({ data: { token: params.token } })
    if (!cam) throw notFound()
    return cam
  },
  head: ({ loaderData }) => ({ meta: [{ title: loaderData ? `${loaderData.cameraName} · ${loaderData.channelName}` : 'Camera' }, { name: 'robots', content: 'noindex' }] }),
  component: CameraPage,
})

type Phase = 'idle' | 'connecting' | 'sending' | 'error'

function CameraPage() {
  const cam = Route.useLoaderData()
  const { token } = Route.useParams()
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const whipRef = useRef<WhipSession | null>(null)
  const [facing, setFacing] = useState<'user' | 'environment'>('environment')
  const [hasCam, setHasCam] = useState(false)
  const [phase, setPhase] = useState<Phase>('idle')
  const [onAir, setOnAir] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: true })
      .then(async (s) => {
        if (cancelled) return s.getTracks().forEach((t) => t.stop())
        const old = streamRef.current
        if (whipRef.current && old) {
          const v = s.getVideoTracks()[0]
          await whipRef.current.replaceVideoTrack(v)
          old.getVideoTracks().forEach((t) => {
            old.removeTrack(t)
            t.stop()
          })
          old.addTrack(v)
          s.getAudioTracks().forEach((t) => t.stop())
        } else {
          old?.getTracks().forEach((t) => t.stop())
          streamRef.current = s
        }
        if (videoRef.current) videoRef.current.srcObject = streamRef.current
        setHasCam(true)
      })
      .catch(() => setMsg('Allow the camera and microphone to send video to the studio.'))
    return () => {
      cancelled = true
    }
  }, [facing])

  // Ping while sending; the answer is the tally light.
  useEffect(() => {
    if (phase !== 'sending') return
    let lock: { release: () => Promise<void> } | null = null
    ;(navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock
      ?.request('screen')
      .then((l) => (lock = l))
      .catch(() => {})
    const ping = async () => {
      const r = await pingCamera({ data: { token } }).catch(() => null)
      if (!r) return
      if (r.gone) {
        setMsg('The creator removed this camera.')
        stop()
        return
      }
      setOnAir(r.onAir)
    }
    void ping()
    const t = setInterval(ping, 5000)
    return () => {
      clearInterval(t)
      void lock?.release().catch(() => {})
    }
  }, [phase, token])

  useEffect(
    () => () => {
      whipRef.current?.stop()
      streamRef.current?.getTracks().forEach((t) => t.stop())
    },
    [],
  )

  const start = async () => {
    const stream = streamRef.current
    if (!stream) return
    setMsg(null)
    setPhase('connecting')
    try {
      const { publishUrl } = await joinCamera({ data: { token } })
      whipRef.current = await whipPublish(publishUrl, stream, (s) => {
        if (s === 'live') setPhase('sending')
        else if (s === 'error') {
          whipRef.current = null
          setOnAir(false)
          setPhase('error')
          setMsg('The connection dropped. Check your signal and start again.')
        }
      })
    } catch (e) {
      setPhase('error')
      setMsg(e instanceof Error ? e.message : 'Could not reach the studio.')
    }
  }

  function stop() {
    whipRef.current?.stop()
    whipRef.current = null
    setOnAir(false)
    setPhase('idle')
    void pingCamera({ data: { token, leaving: true } }).catch(() => {})
  }

  const tally = phase === 'sending' ? (onAir ? 'on' : 'standby') : 'off'

  return (
    <main className={`cam tally-${tally}`}>
      <section className="pad" style={{ paddingTop: 6 }}>
        <p className="label accent">
          Camera for {cam.channelName} · {cam.cameraName}
        </p>
        <div className="monitor cam-monitor">
          <video ref={videoRef} autoPlay muted playsInline style={{ transform: facing === 'user' ? 'scaleX(-1)' : undefined }} />
          {!hasCam && <p className="label mute monitor-msg">{msg ?? 'Starting camera…'}</p>}
          <span className={`monitor-tag label${tally === 'on' ? ' on' : ''}`}>
            {tally === 'on' ? 'On air' : tally === 'standby' ? 'Standing by' : phase === 'connecting' ? 'Connecting…' : 'Not sending'}
          </span>
        </div>
        <div className="row" style={{ marginTop: 10 }}>
          <button type="button" className="theme-toggle label" onClick={() => setFacing((f) => (f === 'user' ? 'environment' : 'user'))}>
            Flip camera
          </button>
          <span className="label mute">{tally === 'on' ? 'Viewers are watching this camera' : tally === 'standby' ? 'The studio can cut to you' : ''}</span>
        </div>
      </section>

      <section className="pad" style={{ marginTop: 22 }}>
        {msg && hasCam && (
          <p className="label live" role="alert">
            {msg}
          </p>
        )}
        {phase === 'sending' ? (
          <button type="button" className="cta" onClick={stop} style={{ marginTop: 10 }}>
            <span className="display">Stop camera</span>
            <span className="label">Sending</span>
          </button>
        ) : (
          <button type="button" className="cta" onClick={start} disabled={!hasCam || phase === 'connecting'} style={{ marginTop: 10 }}>
            <span className="display">{phase === 'connecting' ? 'Connecting…' : 'Start camera'}</span>
            <span className="label">Sends to the studio</span>
          </button>
        )}
        <p className="body" style={{ marginTop: 16 }}>
          Keep this page open and your phone steady. The creator picks which camera viewers see; this screen turns red when it is yours.
        </p>
      </section>
    </main>
  )
}
