import { Link, createFileRoute } from '@tanstack/react-router'
import { ART, ChannelRow, Kicker, Photo, Ring, ShowTile, formatCount, formatShowTime, formatUsd } from '#/components/ui'
import { getLiveFeed, type LiveShow, type UpcomingShow } from '#/lib/shows.functions'

export const Route = createFileRoute('/')({
  loader: () => getLiveFeed(),
  component: LiveFeed,
})

const TILE_ART = [ART.stage, ART.hands, ART.backstage, ART.crowd]

/**
 * Phone: stories, the featured show, also live, starting soon.
 * Desktop: live rail on the left, the featured show in the middle, more rooms on the right.
 */
function LiveFeed() {
  const { live, upcoming } = Route.useLoaderData()
  const [top, ...rest] = live

  return (
    <main className="home">
      {live.length > 0 && (
        <div className="stories phone-only" role="list" aria-label="Live now">
          {live.map((s) => (
            <Link key={s.sessionId} to="/c/$slug" params={{ slug: s.channel.slug }} className="story" role="listitem">
              <Ring name={s.channel.name} avatarUrl={s.channel.avatarUrl} live />
              <span className="label">{s.channel.name}</span>
            </Link>
          ))}
        </div>
      )}

      <aside className="home-left desk-only">
        <Kicker tone="live">Live now</Kicker>
        {live.length === 0 ? (
          <p className="body">Nobody is on air this minute. Channels show up here the second they go live.</p>
        ) : (
          live.map((s) => (
            <ChannelRow
              key={s.sessionId}
              slug={s.channel.slug}
              name={s.channel.name}
              avatarUrl={s.channel.avatarUrl}
              live
              show={s.title}
              meta={`${formatCount(s.viewerCount)} in`}
            />
          ))
        )}
        <StartingSoon shows={upcoming} />
      </aside>

      <div className="home-main">{top ? <Featured show={top} /> : <EmptyStage />}</div>

      <aside className="home-right">
        {rest.length > 0 ? (
          <>
            <Kicker>Also live</Kicker>
            <div className="phone-only">
              {rest.map((s) => (
                <Link key={s.sessionId} to="/c/$slug" params={{ slug: s.channel.slug }} className="list-item">
                  <span>
                    <span className="italic" style={{ fontSize: 19 }}>
                      {s.title}
                    </span>
                    <br />
                    <span className="label mute">{s.channel.name}</span>
                  </span>
                  <span className="label accent">{formatCount(s.viewerCount)} in</span>
                </Link>
              ))}
            </div>
            <div className="rail-tiles desk-only">
              {rest.slice(0, 3).map((s, i) => (
                <ShowTile key={s.sessionId} show={s} art={TILE_ART[i % TILE_ART.length]} tilt={i % 2 ? 1.5 : -1.5} />
              ))}
            </div>
          </>
        ) : (
          <CreatorInvite />
        )}
      </aside>

      <div className="phone-only">
        <StartingSoon shows={upcoming} heading />
      </div>
    </main>
  )
}

function Featured({ show }: { show: LiveShow }) {
  const c = show.channel
  return (
    <section className="hero feature">
      <Photo src={c.coverUrl ?? ART.cypher} alt={`${c.name} live`} shade tilt={-2} />
      <div className="over">
        <p className="label accent">
          Live · {formatCount(show.viewerCount)} watching · {c.name}
        </p>
        <h1 className="display feature-title">{show.title}</h1>
        {c.coinTicker ? (
          <p className="body">
            Hold {formatUsd(c.doorUsd)} of ${c.coinTicker} to get into Backstage.
          </p>
        ) : (
          <p className="body">Free to watch. Backstage opens when {c.name} launches a coin.</p>
        )}
        <div className="feature-act">
          {c.coinTicker && (
            <span className="feature-door desk-only">
              <span className="num accent">{formatUsd(c.doorUsd)}</span>
              <span className="label">
                opens
                <br />
                Backstage
              </span>
            </span>
          )}
          <Link to="/c/$slug" params={{ slug: c.slug }} className="cta">
            <span className="display">Watch {c.name}</span>
            <span className="label">Live now</span>
          </Link>
        </div>
      </div>
    </section>
  )
}

function EmptyStage() {
  return (
    <section className="hero feature">
      <Photo src={ART.stage} alt="An empty stage with one spotlight on a microphone" shade tilt={1.5} />
      <div className="over">
        <p className="label accent">Nobody is live this minute</p>
        <h1 className="display feature-title">
          The stage
          <br />
          is set.
        </h1>
        <p className="body" style={{ maxWidth: 420 }}>
          The second a creator goes live, their show takes over this screen. Fans who hold their coin get Backstage.
        </p>
        <div className="feature-act">
          <Link to="/discover" className="cta">
            <span className="display">See every channel</span>
            <span className="label">Discover</span>
          </Link>
        </div>
      </div>
    </section>
  )
}

/** Right rail when only one show (or none) is on: the creator door. */
function CreatorInvite() {
  return (
    <div className="desk-only">
      <Kicker>For creators</Kicker>
      <Photo src={ART.portrait} alt="A host on a lit stage" tilt={1.5} className="invite-photo" />
      <p className="italic" style={{ fontSize: 22, margin: '18px 0 8px' }}>
        Your fans already show up.
      </p>
      <p className="body">Start a channel, go live from your phone, and give the people who back you a door into Backstage.</p>
      <Link to="/studio" className="link">
        Open the studio →
      </Link>
    </div>
  )
}

function StartingSoon({ shows, heading = false }: { shows: UpcomingShow[]; heading?: boolean }) {
  if (shows.length === 0) return null
  return (
    <section className={heading ? 'pad' : 'rail-section'} style={heading ? { marginTop: 34 } : undefined}>
      {heading ? (
        <h2 className="display" style={{ fontSize: 30 }}>
          Starting soon
        </h2>
      ) : (
        <Kicker>Starting soon</Kicker>
      )}
      {shows.map((s) => (
        <Link key={s.id} to="/c/$slug" params={{ slug: s.channel.slug }} className="list-item soon">
          <span>
            <span className="label accent">{formatShowTime(s.startsAt)}</span>
            <br />
            <span className="italic" style={{ fontSize: 19 }}>
              {s.title}
            </span>
            <br />
            <span className="body" style={{ fontSize: 12 }}>
              {s.channel.name}
            </span>
          </span>
        </Link>
      ))}
    </section>
  )
}
