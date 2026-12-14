import { env } from 'cloudflare:workers'

/**
 * TikTok Content Posting (developers.tiktok.com): refresh the creator's access (refresh tokens rotate, 180 days),
 * read creator_info (nickname, privacy options, max duration, comment/duet/stitch off), which TikTok requires the
 * post screen to show.
 */
export async function tiktokAccess(userId: string) {
  const { db } = await import('#/db/client')
  const s = await import('#/db/schema')
  const { and, eq } = await import('drizzle-orm')
  const { open, seal } = await import('./connect.server')
  const [c] = await db()
    .select()
    .from(s.connections)
    .where(and(eq(s.connections.userId, userId), eq(s.connections.platform, 'tiktok')))
    .limit(1)
  if (!c?.refreshTokenEnc) throw new Error('Connect TikTok first.')
  // Reuse the access token while it has more than 5 minutes left: refreshing on every call could race (the refresh
  // token rotates) and drop the connection.
  if (c.accessTokenEnc && c.accessExpiresAt && c.accessExpiresAt.getTime() - Date.now() > 5 * 60_000) return await open(c.accessTokenEnc)
  const r = await fetch('https://open.tiktokapis.com/v2/oauth/token/', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_key: env.TIKTOK_CLIENT_KEY ?? '',
      client_secret: env.TIKTOK_CLIENT_SECRET ?? '',
      grant_type: 'refresh_token',
      refresh_token: await open(c.refreshTokenEnc),
    }),
  })
  const j = (await r.json().catch(() => ({}))) as any
  if (!r.ok || !j.access_token) throw new Error('TikTok needs you to connect again.')
  // The refresh token rotates: keep the new one.
  if (j.refresh_token) {
    await db()
      .update(s.connections)
      .set({
        refreshTokenEnc: await seal(j.refresh_token),
        accessTokenEnc: await seal(j.access_token),
        accessExpiresAt: new Date(Date.now() + Number(j.expires_in ?? 7200) * 1000),
        refreshExpiresAt: j.refresh_expires_in ? new Date(Date.now() + Number(j.refresh_expires_in) * 1000) : c.refreshExpiresAt,
        updatedAt: new Date(),
      })
      .where(eq(s.connections.id, c.id))
  }
  return j.access_token as string
}

export type CreatorInfo = {
  nickname: string
  username: string
  privacyOptions: string[]
  commentDisabled: boolean
  duetDisabled: boolean
  stitchDisabled: boolean
  maxSeconds: number
}

export async function creatorInfo(accessToken: string): Promise<CreatorInfo> {
  const r = await fetch('https://open.tiktokapis.com/v2/post/publish/creator_info/query/', {
    method: 'POST',
    headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json; charset=UTF-8' },
  })
  const j = (await r.json().catch(() => ({}))) as any
  const d = j?.data
  if (!r.ok || !d) throw new Error(j?.error?.message || 'TikTok creator info failed')
  return {
    nickname: d.creator_nickname ?? '',
    username: d.creator_username ?? '',
    privacyOptions: d.privacy_level_options ?? [],
    commentDisabled: !!d.comment_disabled,
    duetDisabled: !!d.duet_disabled,
    stitchDisabled: !!d.stitch_disabled,
    maxSeconds: Math.min(Number(d.max_video_post_duration_sec ?? 600), 600),
  }
}
