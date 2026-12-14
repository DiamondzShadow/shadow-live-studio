import { Link, useLocation } from '@tanstack/react-router'
import { SignIn } from './SignIn'
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import type { LiveShow } from '#/lib/shows.functions'

export type Theme = 'night' | 'day'

/** Runs before paint: stored choice, else day from 6:00 to 17:59 local time. */
export const THEME_INIT_SCRIPT = `(function(){try{var s=localStorage.getItem('sl-theme');var h=new Date().getHours();var t=(s==='day'||s==='night')?s:((h>=6&&h<18)?'day':'night');document.documentElement.setAttribute('data-theme',t);}catch(e){document.documentElement.setAttribute('data-theme','night');}})();`

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>('night')
  useEffect(() => {
    const t = document.documentElement.getAttribute('data-theme')
    setTheme(t === 'day' ? 'day' : 'night')
  }, [])
  const next: Theme = theme === 'night' ? 'day' : 'night'
  return (
    <button
      type="button"
      className="theme-toggle label"
      aria-label={`Switch to ${next} mode`}
      onClick={() => {
        document.documentElement.setAttribute('data-theme', next)
        try {
          localStorage.setItem('sl-theme', next)
        } catch {
          /* private mode: the switch still works for this visit */
        }
        setTheme(next)
      }}
    >
      {theme === 'night' ? 'Day mode' : 'Night mode'}
    </button>
  )
}

export function Masthead({ user }: { user: { handle: string } | null }) {
  return (
    <header className="masthead">
      <Link to="/" className="brand">
        Shadow Live
      </Link>
      <nav className="masthead-nav" aria-label="Main">
        {TABS.map((t) => (
          <Link key={t.to} to={t.to} className="label" activeOptions={{ exact: t.to === '/' }}>
            {t.label}
          </Link>
        ))}
      </nav>
      <span className="masthead-right">
        {user ? (
          <Link to="/pass" className="label accent" style={{ textDecoration: 'none' }}>
            @{user.handle}
          </Link>
        ) : (
          <SignIn />
        )}
        <span className="label mute" aria-hidden>
          ·
        </span>
        <ThemeToggle />
      </span>
    </header>
  )
}

export function Photo({
  src,
  alt,
  tilt = -1.5,
  shade = false,
  className = '',
  style,
  children,
}: {
  src: string
  alt: string
  tilt?: number
  shade?: boolean
  className?: string
  style?: CSSProperties
  children?: ReactNode
}) {
  return (
    <div className={`photo${shade ? ' shade' : ''} ${className}`} style={{ ['--tilt' as string]: `${tilt}deg`, ...style }}>
      <img src={src} alt={alt} loading="lazy" decoding="async" />
      {children}
    </div>
  )
}

/** Channel avatar in a ring. Falls back to the channel's initial. */
export function Ring({ name, avatarUrl, live = false, size }: { name: string; avatarUrl: string | null; live?: boolean; size?: number }) {
  const style = size ? { width: size, height: size, fontSize: Math.round(size * 0.4) } : undefined
  return (
    <div className={`ring${live ? ' live' : ''}`} style={style}>
      <div className="face">{avatarUrl ? <img src={avatarUrl} alt="" /> : <span aria-hidden>{name.slice(0, 1)}</span>}</div>
      {live && <span className="tag">LIVE</span>}
    </div>
  )
}

const TABS = [
  { to: '/', label: 'Live' },
  { to: '/discover', label: 'Discover' },
  { to: '/pass', label: 'Pass' },
  { to: '/studio', label: 'Studio' },
] as const

export function TabBar() {
  const path = useLocation({ select: (l) => l.pathname })
  // A phone filming for a studio does not need the app's navigation.
  if (path.startsWith('/cam/')) return null
  return (
    <nav className="tabbar" aria-label="Main">
      {TABS.map((t) => (
        <Link key={t.to} to={t.to} className="label" activeOptions={{ exact: t.to === '/' }}>
          {t.label}
        </Link>
      ))}
    </nav>
  )
}

const fmtInt = new Intl.NumberFormat('en-US')
export const formatCount = (n: number) => fmtInt.format(n)

export function formatUsd(v: string | number) {
  const n = typeof v === 'string' ? Number(v) : v
  return Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`
}

/** "FRI 9:00 PM" style, in the viewer's time zone. */
export function formatShowTime(iso: string) {
  const d = new Date(iso)
  const day = d.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase()
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  return `${day} ${time}`
}

export function timeAgo(iso: string) {
  const s = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 1000))
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}M`
  if (s < 86400) return `${Math.round(s / 3600)}H`
  return `${Math.round(s / 86400)}D`
}

/** Stage art used when a channel has not uploaded its own cover yet. */
export const ART = {
  cypher: '/photos/hero-cypher.webp',
  backstage: '/photos/backstage.webp',
  crowd: '/photos/crowd.webp',
  stage: '/photos/stage.webp',
  hands: '/photos/hands.webp',
  portrait: '/photos/kai.webp',
} as const

/** Section opener: a small label over the section rule (hairline at Night, ink rule by Day). */
export function Kicker({ children, tone = 'mute' }: { children: ReactNode; tone?: 'mute' | 'accent' | 'live' }) {
  return <p className={`kicker label ${tone}`}>{children}</p>
}

/** A channel in a list: ring, name, what is on, and a right-hand note. */
export function ChannelRow({
  slug,
  name,
  avatarUrl,
  live = false,
  show,
  meta,
}: {
  slug: string
  name: string
  avatarUrl: string | null
  live?: boolean
  show?: string
  meta?: string
}) {
  return (
    <Link to="/c/$slug" params={{ slug }} className="chan-row">
      <Ring name={name} avatarUrl={avatarUrl} live={live} size={40} />
      <span className="chan-row-text">
        <span className="chan-row-name">{name}</span>
        {show && <span className="italic chan-row-show">{show}</span>}
      </span>
      {meta && <span className="label accent">{meta}</span>}
    </Link>
  )
}

/** A live show in a grid: photo with the channel ring, title, channel and count, coin. */
export function ShowTile({ show, art, tilt, wide = true }: { show: LiveShow; art: string; tilt: number; wide?: boolean }) {
  const c = show.channel
  return (
    <Link to="/c/$slug" params={{ slug: c.slug }} className={`tile${wide ? ' wide' : ''}`}>
      <Photo src={c.coverUrl ?? art} alt="" shade tilt={tilt}>
        <Ring name={c.name} avatarUrl={c.avatarUrl} live />
      </Photo>
      <p className="italic tile-title">{show.title}</p>
      <p className="label mute" style={{ margin: 0 }}>
        {c.name} · {formatCount(show.viewerCount)} in
      </p>
      {c.coinTicker && <p className="label accent tile-coin">${c.coinTicker}</p>}
    </Link>
  )
}

