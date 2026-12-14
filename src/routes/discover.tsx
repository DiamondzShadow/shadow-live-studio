import { Link, createFileRoute } from '@tanstack/react-router'
import { ART, Kicker, Photo, ShowTile, formatCount, formatShowTime } from '#/components/ui'
import { getDiscover } from '#/lib/shows.functions'

export const Route = createFileRoute('/discover')({
  loader: () => getDiscover(),
  head: () => ({ meta: [{ title: 'Discover · Shadow Live' }] }),
  component: Discover,
})

const TILT = [-2.5, 2, 1.5, -2]
const ART_CYCLE = [ART.hands, ART.stage, ART.backstage, ART.cypher]

/** Phone: biggest room, live grid, starting soon. Desktop: biggest room beside the schedule, then a row of live rooms. */
function Discover() {
  const { live, upcoming } = Route.useLoaderData()
  const [biggest, ...others] = live

  return (
    <main className="discover">
      <section className="disc-feature">
        {biggest ? (
          <Link to="/c/$slug" params={{ slug: biggest.channel.slug }} className="hero feature" style={{ textDecoration: 'none' }}>
            <Photo src={biggest.channel.coverUrl ?? ART.crowd} alt={`${biggest.channel.name} live`} shade tilt={-1.5} />
            <div className="over">
              <p className="label live">Live · {formatCount(biggest.viewerCount)} in · biggest room right now</p>
              <h1 className="display feature-title">{biggest.title}</h1>
              <p className="label accent">
                {biggest.channel.name}
                {biggest.channel.coinTicker ? ` · $${biggest.channel.coinTicker}` : ''}
              </p>
            </div>
          </Link>
        ) : (
          <div className="hero feature">
            <Photo src={ART.crowd} alt="A packed room facing a bright stage" shade tilt={-1.5} />
            <div className="over">
              <p className="label accent">Discover</p>
              <h1 className="display feature-title">Every room, in one place.</h1>
              <p className="body" style={{ maxWidth: 440 }}>
                No channel is live right now. Live shows and the next ones on the schedule show up here.
              </p>
            </div>
          </div>
        )}
      </section>

      {others.length > 0 && (
        <section className="disc-live">
          <h2 className="display section-title">Live now</h2>
          <div className="tile-grid">
            {others.map((s, i) => (
              <ShowTile key={s.sessionId} show={s} art={ART_CYCLE[i % 4]} tilt={TILT[i % 4]} wide={false} />
            ))}
          </div>
        </section>
      )}

      <section className="disc-soon">
        <Kicker>Starting soon</Kicker>
        {upcoming.length === 0 ? (
          <p className="body">Nothing on the schedule yet. Creators add their next show from the studio.</p>
        ) : (
          upcoming.map((s) => (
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
              <span className="label">Their page →</span>
            </Link>
          ))
        )}
      </section>
    </main>
  )
}
