import { createFileRoute, notFound, useLoaderData, useRouter } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { LivePlayer } from '#/components/LivePlayer'
import { SignIn } from '#/components/SignIn'
import { ART, Kicker, Photo, Ring, formatCount, formatUsd, timeAgo } from '#/components/ui'
import { toggleFollow } from '#/lib/auth.functions'
import { getProgram } from '#/lib/cameras.functions'
import { getChannel } from '#/lib/shows.functions'
import { getChannelCoin } from '#/lib/coin.functions'
import { getBackstage, type BackstagePass } from '#/lib/backstage.functions'
import { BackstageChat } from '#/components/BackstageChat'
import { useSideSlot } from '#/lib/sideSlot'
import { createPortal } from 'react-dom'
import { ChannelCoinCard } from '#/components/Coin'

export const Route = createFileRoute('/c/$slug')({
  loader: async ({ params }) => {
    const [channel, coin] = await Promise.all([
      getChannel({ data: { slug: params.slug } }),
      getChannelCoin({ data: { slug: params.slug } }).catch(() => null),
    ])
    if (!channel) throw notFound()
    return { ...channel, coin }
  },
  head: ({ loaderData }) => ({ meta: [{ title: loaderData ? `${loaderData.name} · Shadow Live` : 'Shadow Live' }] }),
  component: ChannelPage,
})

const LADDER = [
  ['Call-in seat', 'Talk to the host live on air'],
  ['Name in the credits', 'Your name rolls at the end of the season'],
  ['Producer table', 'The host decides this one'],
] as const

/**
 * Phone: player (or cover), identity, stats, then tracks, Top 8 and the wall.
 * Desktop: a cover banner and a name strip, then the player and wall beside Top 8 and the door ladder.
 */
function ChannelPage() {
  const c = Route.useLoaderData()
  const playing = !!c.live?.playUrl
  const signedIn = useLoaderData({ from: '__root__', select: (d) => !!d.user })

  return (
    <main className={`channel${playing ? ' is-live' : ''}`}>
      <div className="ch-cover">
        <Photo src={c.coverUrl ?? ART.stage} alt={`${c.name} cover`} shade tilt={-1} className="cover" />
      </div>

      {playing && c.live && (
        <section className="ch-media">
          <ProgramPlayer slug={c.slug} initial={c.live.playUrl!} poster={c.coverUrl ?? undefined} title={c.live.title} hostName={c.name} />
          <p className="label accent" style={{ marginTop: 12 }}>
            On now · {c.live.title} · {formatCount(c.live.viewerCount)} watching
          </p>
        </section>
      )}

      <section className="ch-strip">
        <div className={`identity${playing ? ' after-player' : ''}`}>
          <div className="ch-ring">
            <div className={`ring${c.live ? ' live' : ''}`}>
              <div className="face">{c.avatarUrl ? <img src={c.avatarUrl} alt="" /> : <span aria-hidden>{c.name.slice(0, 1)}</span>}</div>
              {c.live && <span className="tag">LIVE</span>}
            </div>
          </div>
          <div style={{ minWidth: 0 }}>
            <h1 className="display ch-name">{c.name}</h1>
            <p className="label accent" style={{ margin: '8px 0 0' }}>
              @{c.owner.handle}
              {c.coinTicker ? ` · $${c.coinTicker}` : ''}
            </p>
          </div>
        </div>

        <div className="ch-stats">
          <Stat value={formatCount(c.followers)} label="Following" />
          <Stat value={c.coinTicker ? `$${c.coinTicker}` : '—'} label="Coin" />
          <Stat value={formatUsd(c.doorUsd)} label="Backstage door" />
        </div>

        <div className="ch-follow">
          <FollowButton slug={c.slug} following={c.viewerFollows} />
        </div>

        {c.tagline && <p className="body ch-tagline">{c.tagline}</p>}

        {c.live && !playing && (
          <p className="label accent ch-tagline">
            Live now · {c.live.title} · {formatCount(c.live.viewerCount)} watching
          </p>
        )}
      </section>

      <aside className="ch-side">
        <div id="bs-side" className="bs-slot" />
        {c.coin && (
          <section>
            <ChannelCoinCard coin={c.coin} hostName={c.name} signedIn={signedIn} />
          </section>
        )}
        <section>
          <Kicker>Now playing on {c.name}’s page</Kicker>
          {c.tracks.length === 0 ? (
            <p className="body">No tracks yet. Creators add their own songs here, and can keep some for holders only.</p>
          ) : (
            c.tracks.map((t) => (
              <div key={t.id} className="list-item">
                <span className="italic" style={{ fontSize: 19 }}>
                  {t.title}
                </span>
                <span className={`label ${t.holdersOnly ? 'accent' : 'mute'}`}>{t.holdersOnly ? 'Holders only' : 'Free'}</span>
              </div>
            ))
          )}
        </section>

        <section>
          <h2 className="display section-title">{c.name}’s Top 8</h2>
          <p className="body">
            {c.coinTicker
              ? `The eight biggest holders of $${c.coinTicker} show up here.`
              : `The eight biggest holders show up here once ${c.name} launches a coin.`}
          </p>
        </section>

        <section>
          <h2 className="display section-title">What holding opens</h2>
          <div className="door">
            <span className="num accent">{formatUsd(c.doorUsd)}</span>
            <span className="door-text">
              <span className="italic">Backstage</span>
              <span className="body">Holders-only stream and chat</span>
            </span>
            <span className="label accent">{c.coinTicker ? 'Open' : 'Soon'}</span>
          </div>
          {LADDER.map(([title, detail]) => (
            <div key={title} className="door locked">
              <span className="num">—</span>
              <span className="door-text">
                <span className="italic">{title}</span>
                <span className="body">{detail}</span>
              </span>
              <span className="label mute">Soon</span>
            </div>
          ))}
        </section>
      </aside>

      <section className="ch-wall">
        <h2 className="display section-title">{c.name}’s wall</h2>
        {c.wall.length === 0 ? (
          <p className="body">Nobody has posted yet. Be the first after the next show.</p>
        ) : (
          c.wall.map((p) => (
            <article key={p.id} className="wall-post">
              <div style={{ width: 36, flex: '0 0 36px' }}>
                <Ring name={p.author.displayName} avatarUrl={p.author.avatarUrl} size={36} />
              </div>
              <div>
                <p style={{ margin: 0, fontWeight: 500, fontSize: 13 }}>
                  {p.author.displayName} <span className="label mute">{timeAgo(p.createdAt)}</span>
                </p>
                <p className="body" style={{ margin: '4px 0 0' }}>
                  {p.body}
                </p>
              </div>
            </article>
          ))
        )}
      </section>
    </main>
  )
}

/** Follows the studio's cuts: asks every 4 s which camera is on air and switches the picture. */
/**
 * Follows the studio's cuts (asks every 4 s which camera is on air). During a Backstage moment, holders switch to the
 * Backstage picture; everyone else keeps the public one (blurred by the studio) and sees what gets them in.
 */
function ProgramPlayer({
  slug,
  initial,
  poster,
  title,
  hostName,
}: {
  slug: string
  initial: string
  poster?: string
  title: string
  hostName: string
}) {
  const [src, setSrc] = useState(initial)
  const [until, setUntil] = useState<string | null>(null)
  const [pass, setPass] = useState<BackstagePass | null>(null)
  // Desktop: the chat goes to the top of the right column, beside the picture (Figma C5).
  const sideSlot = useSideSlot('bs-side')
  const inside = useRef(false)
  const [, tick] = useState(0)

  useEffect(() => {
    let off = false
    const poll = async () => {
      const r = await getProgram({ data: { slug } }).catch(() => null)
      if (!r || off) return
      setUntil(r.backstageUntil)
      if (r.backstageUntil) {
        if (!inside.current) {
          const p = await getBackstage({ data: { slug } }).catch(() => null)
          if (off) return
          setPass(p)
          if (p?.open) {
            inside.current = true
            setSrc(p.playUrl)
          }
        }
        if (inside.current) return
      } else {
        inside.current = false
        setPass(null)
      }
      if (r.playUrl) setSrc(r.playUrl)
    }
    void poll()
    const t = setInterval(poll, 4000)
    return () => {
      off = true
      clearInterval(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug])

  // The countdown.
  useEffect(() => {
    if (!until) return
    const t = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [until])

  const left = until ? Math.max(0, Math.ceil((Date.parse(until) - Date.now()) / 1000)) : 0
  const clock = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`
  const money = (n: number) => `$${n >= 100 ? Math.round(n) : n.toFixed(2)}`

  return (
    <div className="program">
      <LivePlayer key={src} src={src} poster={poster} title={title} />
      {until && pass?.open && <span className="backstage-tag label">Backstage · holders · {clock}</span>}
      {until && pass?.open && (
        <div className="bs-under">
          <p className="italic bs-title">{hostName} is backstage with holders.</p>
          {sideSlot ? createPortal(<BackstageChat slug={slug} />, sideSlot) : <BackstageChat slug={slug} />}
        </div>
      )}
      {until && pass && !pass.open && pass.reason !== 'none' && (
        <div className="backstage-gate">
          <p className="label accent">Backstage · {clock} left</p>
          <p className="italic backstage-line">
            {pass.reason === 'signin'
              ? `${hostName} went Backstage. Sign in and hold ${money(pass.doorUsd)}${pass.ticker ? ` of $${pass.ticker}` : ''} to get in.`
              : `You hold ${money(pass.heldUsd)}. ${money(Math.max(0, pass.doorUsd - pass.heldUsd))} more${pass.ticker ? ` of $${pass.ticker}` : ''} gets you in.`}
          </p>
          <a className="link" href="#coin">
            Back {hostName} →
          </a>
        </div>
      )}
    </div>
  )
}

function FollowButton({ slug, following }: { slug: string; following: boolean }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const signedIn = useLoaderData({ from: '__root__', select: (d) => !!d.user })
  if (!signedIn) return <SignIn label="Sign in to follow" />
  return (
    <>
      <button
        type="button"
        className={`follow label${following ? ' on' : ''}`}
        disabled={busy}
        onClick={async () => {
          setBusy(true)
          setErr(null)
          try {
            await toggleFollow({ data: { slug } })
            await router.invalidate()
          } catch (e) {
            setErr(e instanceof Error ? e.message : 'Try again.')
          } finally {
            setBusy(false)
          }
        }}
      >
        {following ? 'Following' : 'Follow'}
      </button>
      {err && <p className="label live">{err}</p>}
    </>
  )
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div>
      <div className="num stat-num">
        {value}
      </div>
      <div className="label mute" style={{ marginTop: 4 }}>
        {label}
      </div>
    </div>
  )
}
