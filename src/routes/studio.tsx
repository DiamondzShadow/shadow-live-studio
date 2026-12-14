import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { Cameras } from '#/components/Cameras'
import { StudioCoinPanel } from '#/components/Coin'
import { endBackstage, startBackstage } from '#/lib/backstage.functions'
import { makeBlurTrack } from '#/lib/blur'
import { BackstageChat } from '#/components/BackstageChat'
import { useSideSlot } from '#/lib/sideSlot'
import { AlsoStreamTo } from '#/components/AlsoStreamTo'
import { PostToTikTok } from '#/components/PostToTikTok'
import { createPortal } from 'react-dom'
import { getStudioCoin, type StudioCoin } from '#/lib/coin.functions'
import { SignIn } from '#/components/SignIn'
import { ART, Photo } from '#/components/ui'
import { createChannel, endShow, getStudio, heartbeat, prepareGoLive, startShow, type Studio } from '#/lib/studio.functions'
import { whipPublish, type WhipSession } from '#/lib/whip'
import { relayLive, startRelay } from '#/lib/relay.functions'

export const Route = createFileRoute('/studio')({
  loader: async () => {
    const [studio, coin] = await Promise.all([getStudio(), getStudioCoin().catch(() => null)])
    return { studio, coin }
  },
  head: () => ({ meta: [{ title: 'Studio · Shadow Live' }] }),
  component: StudioPage,
})

function StudioPage() {
  const { studio, coin } = Route.useLoaderData()
  if (!studio) return <SignedOut />
  if (!studio.channel) return <StartChannel />
  return <GoLive studio={studio} coin={coin} />
}

function SignedOut() {
  return (
    <main>
      <section className="hero">
        <Photo src={ART.portrait} alt="A host on a lit stage" shade tilt={-2} />
        <div className="over">
          <p className="label accent">For creators</p>
          <h1 className="display" style={{ fontSize: 46, margin: '8px 0 14px' }}>
            Your fans already show up.
          </h1>
          <p className="body" style={{ maxWidth: 320 }}>
            Start a channel, go live from your phone or laptop, and give the people who back you a door into Backstage.
          </p>
          <div style={{ marginTop: 18 }}>
            <SignIn variant="cta" label="Sign in to start" />
          </div>
        </div>
      </section>
    </main>
  )
}

function StartChannel() {
  const router = useRouter()
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [slugTouched, setSlugTouched] = useState(false)
  const [tagline, setTagline] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const suggested = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
  const handle = slugTouched ? slug : suggested

  return (
    <main className="pad studio-start" style={{ paddingTop: 10 }}>
      <div className="studio-start-form">
      <p className="label accent">Studio · start your channel</p>
      <h1 className="display" style={{ fontSize: 44, margin: '8px 0 22px' }}>
        Name your stage.
      </h1>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          setErr(null)
          try {
            await createChannel({ data: { name, slug: handle, tagline } })
            await router.invalidate()
          } catch (e) {
            setErr(e instanceof Error ? e.message.replace(/^.*?:\s*/, '') : 'Try again.')
          } finally {
            setBusy(false)
          }
        }}
      >
        <Field label="Channel name">
          <input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="Kai Rivers" maxLength={40} required />
        </Field>
        <Field label={`Your link · shadowtv.diamondz.one/c/${handle || 'handle'}`}>
          <input
            className="field"
            value={handle}
            onChange={(e) => {
              setSlugTouched(true)
              setSlug(e.target.value.toLowerCase())
            }}
            placeholder="kai"
            maxLength={32}
            required
          />
        </Field>
        <Field label="One line about the show (optional)">
          <input className="field" value={tagline} onChange={(e) => setTagline(e.target.value)} placeholder="The crowd picks the beat." maxLength={120} />
        </Field>
        {err && (
          <p className="label live" role="alert">
            {err}
          </p>
        )}
        <button type="submit" className="cta" disabled={busy || name.trim().length < 2 || handle.length < 3} style={{ marginTop: 14 }}>
          <span className="display">{busy ? 'Starting…' : 'Start my channel'}</span>
          <span className="label">Free</span>
        </button>
      </form>
      </div>
      <Photo src={ART.portrait} alt="A host on a lit stage" tilt={1.5} className="studio-start-photo desk-only" />
    </main>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={{ display: 'block', marginBottom: 22 }}>
      <span className="label mute" style={{ display: 'block', marginBottom: 6 }}>
        {label}
      </span>
      {children}
    </label>
  )
}

type Phase = 'idle' | 'connecting' | 'live' | 'ending'

/** Camera preview, Go live and End show. The camera goes out over WHIP to the channel's live input. */
function GoLive({ studio, coin }: { studio: NonNullable<Studio>; coin: StudioCoin | null }) {
  const c = studio.channel!
  const router = useRouter()
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const whipRef = useRef<WhipSession | null>(null)
  const sessionRef = useRef<string | null>(studio.live?.sessionId ?? null)
  const [hasCam, setHasCam] = useState(false)
  /** The camera and mic start only when the creator presses Turn on camera (Figma K1/K2). */
  const [camOn, setCamOn] = useState(false)
  const [facing, setFacing] = useState<'user' | 'environment'>('user')
  const [camErr, setCamErr] = useState<string | null>(null)
  const [title, setTitle] = useState(studio.live?.title ?? '')
  const [phase, setPhase] = useState<Phase>('idle')
  const [err, setErr] = useState<string | null>(null)
  const [since, setSince] = useState<number | null>(null)
  const [, tick] = useState(0)
  // Backstage moment: the real picture goes to backRef; the public stream shows blurRef's picture, silent.
  const backRef = useRef<WhipSession | null>(null)
  const blurRef = useRef<{ track: MediaStreamTrack; stop: () => void } | null>(null)
  const [backUntil, setBackUntil] = useState<number | null>(null)
  const [backInside, setBackInside] = useState(0)
  const sideSlot = useSideSlot('bs-studio-side')
  const [backBusy, setBackBusy] = useState(false)
  const coinLive = coin?.status === 'live'

  // "Also stream to": a second copy of the public picture to LiveKit, which sends it to Kick/Twitch. It mirrors the
  // public stream exactly (camera flips, Backstage blur and silence).
  const relayRef = useRef<WhipSession | null>(null)
  const pubVideo = async (t: MediaStreamTrack) => {
    await whipRef.current?.replaceVideoTrack(t).catch(() => {})
    await relayRef.current?.replaceVideoTrack(t).catch(() => {})
  }
  const pubAudio = async (t: MediaStreamTrack | null) => {
    await whipRef.current?.replaceAudioTrack(t).catch(() => {})
    await relayRef.current?.replaceAudioTrack(t).catch(() => {})
  }
  const ensureRelay = async () => {
    const s = streamRef.current
    if (!s || relayRef.current) return
    try {
      const r = await startRelay()
      if (!r) return
      // Start from what the public stream is sending right now (blur during Backstage).
      const out = new MediaStream()
      const v = blurRef.current?.track ?? s.getVideoTracks()[0]
      if (v) out.addTrack(v)
      const a = blurRef.current ? null : s.getAudioTracks()[0]
      if (a) out.addTrack(a)
      let asked = false
      relayRef.current = await whipPublish(
        r.whipUrl,
        out,
        async (state) => {
          if (state === 'live' && !asked) {
            asked = true
            // The relay participant takes a moment to appear in the room: try for ~30 s.
            let last = ''
            for (let i = 0; i < 10; i++) {
              const ok = await relayLive().catch((e) => ({ sending: false, error: e instanceof Error ? e.message : '' }))
              if (ok?.sending) return
              if (ok && 'error' in ok && ok.error) last = ok.error
              await new Promise((res) => setTimeout(res, 3000))
            }
            setErr(`Kick, Twitch and the TikTok recording did not start${last ? ` (${last})` : ''}. Your show here is fine.`)
          } else if (state === 'error') {
            relayRef.current = null
            setErr('Lost the connection to Kick/Twitch. Your show here is fine.')
          }
        },
        r.streamKey,
      )
    } catch (e) {
      setErr(e instanceof Error ? e.message.replace(/^.*?:\s*/, '') : 'Could not start Kick/Twitch.')
    }
  }
  const endRelay = () => {
    relayRef.current?.stop()
    relayRef.current = null
  }

  const restorePublic = async () => {
    const s = streamRef.current
    if (whipRef.current && s) {
      const v = s.getVideoTracks()[0]
      const a = s.getAudioTracks()[0]
      if (v) await pubVideo(v)
      await pubAudio(a ?? null)
    }
    blurRef.current?.stop()
    blurRef.current = null
  }

  const endBack = async () => {
    setBackBusy(true)
    await restorePublic()
    backRef.current?.stop()
    backRef.current = null
    setBackUntil(null)
    await endBackstage().catch(() => {})
    setBackBusy(false)
  }

  const startBack = async () => {
    const s = streamRef.current
    if (!s || !whipRef.current || !videoRef.current) return
    setErr(null)
    setBackBusy(true)
    try {
      const { publishUrl, until } = await startBackstage({ data: { minutes: 5 } })
      const untilMs = Date.parse(until)
      backRef.current = await whipPublish(publishUrl, s, (state) => {
        if (state === 'error') {
          setErr('Backstage lost its connection. Your show is still on.')
          void endBack()
        }
      })
      blurRef.current = makeBlurTrack(videoRef.current, untilMs)
      await pubVideo(blurRef.current.track)
      await pubAudio(null)
      setBackUntil(untilMs)
    } catch (e) {
      setErr(e instanceof Error ? e.message.replace(/^.*?:\s*/, '') : 'Could not start Backstage.')
      await restorePublic()
      backRef.current?.stop()
      backRef.current = null
    } finally {
      setBackBusy(false)
    }
  }

  // The moment ends on time.
  useEffect(() => {
    if (!backUntil) return
    const t = setTimeout(() => void endBack(), Math.max(0, backUntil - Date.now()))
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [backUntil])

  // Camera: (re)open on flip. While on air, swap the outgoing track in place.
  useEffect(() => {
    if (!camOn) return
    let cancelled = false
    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: true })
      .then(async (s) => {
        if (cancelled) return s.getTracks().forEach((t) => t.stop())
        const old = streamRef.current
        if (whipRef.current && old) {
          const v = s.getVideoTracks()[0]
          // During Backstage the public stream keeps its blur (it follows the preview); the real picture flips.
          if (backRef.current) await backRef.current.replaceVideoTrack(v)
          else await pubVideo(v)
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
        setCamErr(null)
      })
      .catch(() => setCamErr('Allow camera and microphone to go live.'))
    return () => {
      cancelled = true
    }
  }, [facing, camOn])

  // Stop everything when leaving the page.
  useEffect(
    () => () => {
      backRef.current?.stop()
      blurRef.current?.stop()
      whipRef.current?.stop()
      relayRef.current?.stop()
      streamRef.current?.getTracks().forEach((t) => t.stop())
    },
    [],
  )

  // Heartbeat + on-air clock.
  useEffect(() => {
    if (phase !== 'live') return
    const beat = setInterval(async () => {
      const id = sessionRef.current
      if (!id) return
      const r = await heartbeat({ data: { sessionId: id } }).catch(() => null)
      if (r && !r.onAir) setErr('This show was ended somewhere else.')
    }, 20000)
    const clock = setInterval(() => tick((n) => n + 1), 1000)
    return () => {
      clearInterval(beat)
      clearInterval(clock)
    }
  }, [phase])

  const goLive = async () => {
    const stream = streamRef.current
    if (!stream) return
    setErr(null)
    setPhase('connecting')
    try {
      const { publishUrl } = await prepareGoLive()
      let started = false
      whipRef.current = await whipPublish(publishUrl, stream, async (state) => {
        if (state === 'live' && !started) {
          started = true
          try {
            const r = await startShow({ data: { title: title.trim() || `${c.name} live` } })
            sessionRef.current = r.sessionId
            setSince(Date.now())
            setPhase('live')
            void router.invalidate()
            void ensureRelay()
          } catch (e) {
            setErr(e instanceof Error ? e.message : 'Could not start the show.')
            whipRef.current?.stop()
            setPhase('idle')
          }
        } else if (state === 'error') {
          setErr('The connection dropped. Check your network and press Go live again.')
          whipRef.current = null
          endRelay()
          if (started) await endShow().catch(() => {})
          setPhase('idle')
        }
      })
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not reach the video service.')
      setPhase('idle')
    }
  }

  const stop = async () => {
    setPhase('ending')
    backRef.current?.stop()
    backRef.current = null
    blurRef.current?.stop()
    blurRef.current = null
    setBackUntil(null)
    whipRef.current?.stop()
    whipRef.current = null
    endRelay()
    await endShow().catch(() => {})
    sessionRef.current = null
    setSince(null)
    setPhase('idle')
    void router.invalidate()
  }

  const elapsed = since ? Math.floor((Date.now() - since) / 1000) : 0
  const clock = `${Math.floor(elapsed / 3600)}:${String(Math.floor((elapsed % 3600) / 60)).padStart(2, '0')}:${String(elapsed % 60).padStart(2, '0')}`

  // Backstage on: under the camera on phones (Figma C3), beside it on desktop (C6).
  const backOn = backUntil ? (
    <div className="backstage-box on">
      <div className="bs-studio-head">
        <span className="label accent">
          Backstage · {Math.floor(Math.max(0, backUntil - Date.now()) / 60000)}:
          {String(Math.floor((Math.max(0, backUntil - Date.now()) % 60000) / 1000)).padStart(2, '0')} left
        </span>
        <span className="label mute">
          {backInside} {backInside === 1 ? 'holder' : 'holders'} inside
        </span>
      </div>
      <p className="italic bs-title">Your holders see you. Everyone else sees a blur and a countdown.</p>
      <button type="button" className="cta" onClick={endBack} disabled={backBusy}>
        <span className="display">{backBusy ? 'Ending…' : 'End Backstage'}</span>
        <span className="label">Back to everyone</span>
      </button>
      <BackstageChat slug={c.slug} host onInside={setBackInside} />
    </div>
  ) : null

  return (
    <main className="studio">
      <div className="studio-bar">
        <span className={`label${phase === 'live' ? ' live on-air' : ' mute'}`}>{phase === 'live' ? `On air · ${clock}${backUntil ? ` · Backstage · ${backInside} inside` : ''}` : 'Off air'}</span>
        <span className="label">Studio · {c.name}</span>
      </div>
      <div className="studio-main">
      <section className="pad" style={{ paddingTop: 6 }}>
        <p className="label accent phone-only">Studio · {c.name}</p>
        <div className="monitor">
          <video ref={videoRef} autoPlay muted playsInline style={{ transform: facing === 'user' ? 'scaleX(-1)' : undefined }} />
          {!camOn ? (
            <div className="monitor-off">
              <p className="label mute">Camera off</p>
              <p className="italic monitor-off-line">Turn it on when you’re ready.</p>
              <button type="button" className="monitor-off-btn label" onClick={() => setCamOn(true)}>
                Turn on camera
              </button>
            </div>
          ) : (
            !hasCam && <p className="label mute monitor-msg">{camErr ?? 'Starting camera…'}</p>
          )}
          <span className={`monitor-tag label${phase === 'live' ? ' on' : ''}`}>
            {phase === 'live' ? `On air · ${clock}${backUntil ? ' · Backstage' : ''}` : phase === 'connecting' ? 'Connecting…' : 'Preview'}
          </span>
        </div>
        <div className="row" style={{ marginTop: 10 }}>
          <button type="button" className="theme-toggle label" disabled={!camOn} onClick={() => setFacing((f) => (f === 'user' ? 'environment' : 'user'))}>
            Flip camera
          </button>
          <Link to="/c/$slug" params={{ slug: c.slug }} className="label mute" style={{ textDecoration: 'none' }}>
            Your page →
          </Link>
        </div>
      </section>

      <PostToTikTok show={phase === 'idle'} />

      <hr className="rule" />

      <section className="pad">
        <label style={{ display: 'block' }}>
          <span className="label mute" style={{ display: 'block', marginBottom: 6 }}>
            Tonight's show
          </span>
          <input
            className="field"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Night Market Cypher"
            maxLength={80}
            disabled={phase !== 'idle'}
          />
        </label>
        {err && (
          <p className="label live" role="alert" style={{ marginTop: 14 }}>
            {err}
          </p>
        )}
        {phase === 'live' || phase === 'ending' ? (
          <button type="button" className="cta live-cta" onClick={stop} disabled={phase === 'ending'} style={{ marginTop: 18 }}>
            <span className="display">{phase === 'ending' ? 'Ending…' : 'End show'}</span>
            <span className="label on-air">On air</span>
          </button>
        ) : (
          <button type="button" className="cta" onClick={goLive} disabled={!hasCam || phase === 'connecting'} style={{ marginTop: 18 }}>
            <span className="display">{phase === 'connecting' ? 'Connecting…' : 'Go live'}</span>
            <span className="label">Sub-second to viewers</span>
          </button>
        )}
        {phase === 'live' && backUntil && !sideSlot && backOn}
        {phase === 'live' && backUntil && sideSlot && createPortal(backOn, sideSlot)}
        {phase === 'live' && !backUntil && (
          <div className="backstage-box">
            {coinLive ? (
              <>
                <p className="label accent">Start a Backstage moment · 5 min</p>
                <p className="italic backstage-line">Non-holders get a blur and a countdown. Your holders stay with you.</p>
                <button type="button" className="cta" onClick={startBack} disabled={backBusy}>
                  <span className="display">{backBusy ? 'Opening…' : 'Go Backstage'}</span>
                  <span className="label">Holders of ${coin?.ticker}</span>
                </button>
              </>
            ) : (
              <p className="body small">Launch your coin to open Backstage: a few minutes only the people who hold it can see.</p>
            )}
          </div>
        )}
        {studio.live && phase === 'idle' && (
          <p className="body" style={{ marginTop: 14 }}>
            Your last show is still marked live. Going live again replaces it.
          </p>
        )}
      </section>

      <hr className="rule" />

      <Cameras onAir={phase === 'live'} />

      <hr className="rule" />

      <AlsoStreamTo onAir={phase === 'live'} onNeedRelay={() => void ensureRelay()} />
      </div>

      <aside className="studio-side">
        <div id="bs-studio-side" className="bs-slot" />
        {coin && <StudioCoinPanel initial={coin} channelName={c.name} />}
      </aside>
    </main>
  )
}
