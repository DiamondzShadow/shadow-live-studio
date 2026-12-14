import { createServerFn } from '@tanstack/react-start'

export type MyPass = {
  user: { handle: string; displayName: string; wallet: string; avatarUrl: string | null; createdAt: string }
  following: { slug: string; name: string; avatarUrl: string | null; coinTicker: string | null; live: boolean }[]
} | null

/** The signed-in person's pass: who they are and the channels they follow. Null when signed out. */
export const getMyPass = createServerFn({ method: 'GET' }).handler(async (): Promise<MyPass> => {
  const { readSession } = await import('./session.server')
  const me = await readSession()
  if (!me) return null
  const { db } = await import('#/db/client')
  const s = await import('#/db/schema')
  const { desc, eq, sql } = await import('drizzle-orm')
  const d = db()
  const [u] = await d.select().from(s.users).where(eq(s.users.id, me.id)).limit(1)
  if (!u) return null
  const rows = await d
    .select({
      slug: s.channels.slug,
      name: s.channels.name,
      avatarUrl: s.channels.avatarUrl,
      coinTicker: sql<string | null>`case when ${s.channels.coinStatus} is null or ${s.channels.coinStatus} = 'live' then ${s.channels.coinTicker} end`,
      live: sql<boolean>`exists (select 1 from ${s.liveSessions} where ${s.liveSessions.channelId} = ${s.channels.id} and ${s.liveSessions.endedAt} is null)`,
    })
    .from(s.follows)
    .innerJoin(s.channels, eq(s.channels.id, s.follows.channelId))
    .where(eq(s.follows.userId, me.id))
    .orderBy(desc(s.follows.createdAt))
    .limit(50)
  return {
    user: { handle: u.handle, displayName: u.displayName, wallet: u.wallet, avatarUrl: u.avatarUrl, createdAt: u.createdAt.toISOString() },
    following: rows.map((r) => ({ ...r, live: Boolean(r.live) })),
  }
})
