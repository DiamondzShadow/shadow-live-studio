import { Link, createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { SignIn } from '#/components/SignIn'
import { ART, Kicker, Photo, Ring } from '#/components/ui'
import { doLogout } from '#/lib/auth.functions'
import { getMyPass, type MyPass } from '#/lib/pass.functions'

export const Route = createFileRoute('/pass')({
  loader: () => getMyPass(),
  head: () => ({ meta: [{ title: 'Your pass · Shadow Live' }] }),
  component: Pass,
})

const DOORS = [
  ['Backstage', 'Holders-only stream and chat'],
  ['Call-in seat', 'Talk to the host live on air'],
  ['Name in the credits', 'Your name rolls at the end of the season'],
  ['Producer table', 'Each creator decides this one'],
] as const

function Pass() {
  const pass = Route.useLoaderData()
  return (
    <main className={`pass${pass ? ' signed-in' : ''}`}>
      <div className="pass-main">{pass ? <SignedIn pass={pass} /> : <SignedOut />}</div>

      <section className="pass-side">
        <Kicker>What holding a coin opens</Kicker>
        {DOORS.map(([title, detail], i) => (
          <div key={title} className="list-item" style={{ alignItems: 'center' }}>
            <span style={{ display: 'flex', gap: 16, alignItems: 'baseline' }}>
              <span className={`num ${i === 0 ? 'accent' : ''}`} style={{ fontSize: 30, opacity: i === 0 ? 1 : 0.45 }}>
                0{i + 1}
              </span>
              <span>
                <span className="italic" style={{ fontSize: 19 }}>
                  {title}
                </span>
                <br />
                <span className="body" style={{ fontSize: 12 }}>
                  {detail}
                </span>
              </span>
            </span>
          </div>
        ))}
      </section>
    </main>
  )
}

function SignedOut() {
  return (
    <section className="hero">
      <Photo src={ART.crowd} alt="A packed room facing a bright stage" shade tilt={-1} />
      <div className="over">
        <p className="label accent">Your pass</p>
        <h1 className="display" style={{ fontSize: 50, margin: '8px 0 14px' }}>
          Your rank,
          <br />
          your doors.
        </h1>
        <p className="body" style={{ maxWidth: 320 }}>
          Sign in with X, Twitch, Google, email or a wallet. Your pass keeps the channels you follow, your watch streaks and the doors your
          coins open.
        </p>
        <div style={{ marginTop: 18 }}>
          <SignIn variant="cta" label="Sign in" />
        </div>
      </div>
    </section>
  )
}

function SignedIn({ pass }: { pass: NonNullable<MyPass> }) {
  const [busy, setBusy] = useState(false)
  const { user, following } = pass
  return (
    <>
      <section style={{ position: 'relative' }}>
        <Photo src={ART.crowd} alt="" shade tilt={-1} className="cover" style={{ height: 230 }} />
        <div className="pad identity">
          <div style={{ flex: '0 0 96px' }}>
            <Ring name={user.displayName} avatarUrl={user.avatarUrl} size={96} />
          </div>
          <div style={{ minWidth: 0 }}>
            <h1 className="display" style={{ fontSize: 40 }}>
              {user.displayName}
            </h1>
            <p className="label accent" style={{ margin: '8px 0 0' }}>
              @{user.handle}
            </p>
          </div>
        </div>
      </section>

      <section className="pad" style={{ marginTop: 22 }}>
        <p className="label mute">Signed in with</p>
        <p className="body" style={{ wordBreak: 'break-all', margin: '4px 0 0', fontFamily: 'var(--f-label)', fontSize: 12 }}>
          {user.wallet}
        </p>
      </section>

      <hr className="rule" />

      <section className="pad">
        <h2 className="display" style={{ fontSize: 30 }}>
          Channels you follow
        </h2>
        {following.length === 0 ? (
          <p className="body">
            None yet. Follow a channel from its page and it shows up here, with a ring when it goes live.{' '}
            <Link to="/discover" className="link">
              Find a channel
            </Link>
          </p>
        ) : (
          following.map((c) => (
            <Link key={c.slug} to="/c/$slug" params={{ slug: c.slug }} className="list-item" style={{ alignItems: 'center' }}>
              <span style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
                <span style={{ flex: '0 0 40px' }}>
                  <Ring name={c.name} avatarUrl={c.avatarUrl} live={c.live} size={40} />
                </span>
                <span className="italic" style={{ fontSize: 19 }}>
                  {c.name}
                </span>
              </span>
              <span className={`label ${c.live ? 'accent' : 'mute'}`}>{c.live ? 'Live now' : c.coinTicker ? `$${c.coinTicker}` : ''}</span>
            </Link>
          ))
        )}
      </section>

      <section className="pad" style={{ marginTop: 26 }}>
        <button
          type="button"
          className="label mute theme-toggle"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            await doLogout()
            window.location.assign('/')
          }}
        >
          Sign out
        </button>
      </section>
    </>
  )
}
