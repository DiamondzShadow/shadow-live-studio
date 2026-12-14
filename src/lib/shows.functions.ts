import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

/** What a live card needs. Dates go over the wire as ISO strings. */
export type LiveShow = {
  sessionId: string
  title: string
  viewerCount: number
  startedAt: string
  backstageUntil: string | null
  /** WHEP playback URL while the video is on air; null for shows without a live input. */
  playUrl: string | null
  channel: {
    slug: string
    name: string
    avatarUrl: string | null
    coverUrl: string | null
    coinTicker: string | null
    doorUsd: string
  }
}

export type UpcomingShow = {
  id: string
  title: string
  startsAt: string
  channel: { slug: string; name: string }
}

const iso = (d: Date | null) => (d ? d.toISOString() : null)

/** A ticker shows on the site only once its coin is live (a launch in progress or one that failed shows nothing). */
const shownTicker = (c: { coinTicker: string | null; coinStatus: string | null }) => (c.coinStatus && c.coinStatus !== 'live' ? null : c.coinTicker)

/** A show with a live input counts as on air only while the studio keeps pinging (90 s grace). */
async function onAirWhere(ls: typeof import('#/db/schema').liveSessions) {
  const { and, gt, isNull, or } = await import('drizzle-orm')
  return and(isNull(ls.endedAt), or(isNull(ls.streamInputId), gt(ls.lastHeartbeatAt, new Date(Date.now() - 90_000))))
}

async function playUrl(inputId: string | null) {
  if (!inputId) return null
  const { whepUrl } = await import('./video.server')
  return whepUrl(inputId)
}

async function liveShows(limit: number): Promise<LiveShow[]> {
  const { db } = await import('#/db/client')
  const { channels, liveSessions } = await import('#/db/schema')
  const { desc, eq } = await import('drizzle-orm')
  const rows = await db()
    .select({ s: liveSessions, c: channels })
    .from(liveSessions)
    .innerJoin(channels, eq(channels.id, liveSessions.channelId))
    .where(await onAirWhere(liveSessions))
    .orderBy(desc(liveSessions.viewerCount), desc(liveSessions.startedAt))
    .limit(limit)
  return Promise.all(rows.map(async ({ s, c }) => ({
    sessionId: s.id,
    title: s.title,
    viewerCount: s.viewerCount,
    startedAt: s.startedAt.toISOString(),
    backstageUntil: iso(s.backstageUntil),
    playUrl: await playUrl(s.programInputId ?? s.streamInputId),
    channel: {
      slug: c.slug,
      name: c.name,
      avatarUrl: c.avatarUrl,
      coverUrl: c.coverUrl,
      coinTicker: shownTicker(c),
      doorUsd: c.doorUsd,
    },
  })))
}

async function upcomingShows(limit: number): Promise<UpcomingShow[]> {
  const { db } = await import('#/db/client')
  const { channels, scheduledShows } = await import('#/db/schema')
  const { asc, eq, gt } = await import('drizzle-orm')
  const rows = await db()
    .select({ s: scheduledShows, c: channels })
    .from(scheduledShows)
    .innerJoin(channels, eq(channels.id, scheduledShows.channelId))
    .where(gt(scheduledShows.startsAt, new Date()))
    .orderBy(asc(scheduledShows.startsAt))
    .limit(limit)
  return rows.map(({ s, c }) => ({
    id: s.id,
    title: s.title,
    startsAt: s.startsAt.toISOString(),
    channel: { slug: c.slug, name: c.name },
  }))
}

/** Home: the biggest live room up top, the rest as the stories row. */
export const getLiveFeed = createServerFn({ method: 'GET' }).handler(async () => {
  const [live, upcoming] = await Promise.all([liveShows(12), upcomingShows(3)])
  return { live, upcoming }
})

export const getDiscover = createServerFn({ method: 'GET' }).handler(async () => {
  const [live, upcoming] = await Promise.all([liveShows(40), upcomingShows(10)])
  return { live, upcoming }
})

export type ChannelPage = {
  slug: string
  name: string
  tagline: string | null
  avatarUrl: string | null
  coverUrl: string | null
  coinTicker: string | null
  coinChain: string | null
  doorUsd: string
  owner: { handle: string; displayName: string }
  followers: number
  /** Whether the signed-in viewer follows this channel (false when signed out). */
  viewerFollows: boolean
  live: { sessionId: string; title: string; viewerCount: number; playUrl: string | null } | null
  tracks: { id: string; title: string; durationS: number | null; holdersOnly: boolean }[]
  wall: { id: string; body: string; createdAt: string; author: { handle: string; displayName: string; avatarUrl: string | null } }[]
}

export const getChannel = createServerFn({ method: 'GET' })
  .validator((data: unknown) => z.object({ slug: z.string().min(1).max(64) }).parse(data))
  .handler(async ({ data }): Promise<ChannelPage | null> => {
    const { db } = await import('#/db/client')
    const s = await import('#/db/schema')
    const { and, count, desc, eq } = await import('drizzle-orm')
    const d = db()
    const [row] = await d
      .select({ c: s.channels, u: s.users })
      .from(s.channels)
      .innerJoin(s.users, eq(s.users.id, s.channels.ownerId))
      .where(eq(s.channels.slug, data.slug.toLowerCase()))
      .limit(1)
    if (!row) return null
    const c = row.c
    const { readSession } = await import('./session.server')
    const viewer = await readSession().catch(() => null)
    const [live, tracks, wall, [{ n }], mine] = await Promise.all([
      d
        .select()
        .from(s.liveSessions)
        .where(and(eq(s.liveSessions.channelId, c.id), await onAirWhere(s.liveSessions)))
        .orderBy(desc(s.liveSessions.startedAt))
        .limit(1),
      d.select().from(s.tracks).where(eq(s.tracks.channelId, c.id)).orderBy(desc(s.tracks.createdAt)).limit(10),
      d
        .select({ p: s.wallPosts, a: s.users })
        .from(s.wallPosts)
        .innerJoin(s.users, eq(s.users.id, s.wallPosts.authorId))
        .where(and(eq(s.wallPosts.channelId, c.id), eq(s.wallPosts.hidden, false)))
        .orderBy(desc(s.wallPosts.createdAt))
        .limit(20),
      d.select({ n: count() }).from(s.follows).where(eq(s.follows.channelId, c.id)),
      viewer
        ? d.select({ u: s.follows.userId }).from(s.follows).where(and(eq(s.follows.channelId, c.id), eq(s.follows.userId, viewer.id))).limit(1)
        : Promise.resolve([]),
    ])
    return {
      slug: c.slug,
      name: c.name,
      tagline: c.tagline,
      avatarUrl: c.avatarUrl,
      coverUrl: c.coverUrl,
      coinTicker: shownTicker(c),
      coinChain: c.coinChain,
      doorUsd: c.doorUsd,
      owner: { handle: row.u.handle, displayName: row.u.displayName },
      followers: Number(n),
      viewerFollows: mine.length > 0,
      live: live[0]
        ? { sessionId: live[0].id, title: live[0].title, viewerCount: live[0].viewerCount, playUrl: await playUrl(live[0].programInputId ?? live[0].streamInputId) }
        : null,
      tracks: tracks.map((t) => ({ id: t.id, title: t.title, durationS: t.durationS, holdersOnly: t.holdersOnly })),
      wall: wall.map(({ p, a }) => ({
        id: p.id,
        body: p.body,
        createdAt: p.createdAt.toISOString(),
        author: { handle: a.handle, displayName: a.displayName, avatarUrl: a.avatarUrl },
      })),
    }
  })
