import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

/** Signed call to our media service (cut + TikTok upload on the VM). */
async function media(method: 'GET' | 'POST', path: string, body?: unknown) {
  const { env } = await import('cloudflare:workers')
  if (!env.SL_MEDIA_SECRET) throw new Error('Posting to TikTok is not set up yet.')
  const base = env.MEDIA_API_URL ?? 'https://launchpad-api.diamondz.one'
  const text = body ? JSON.stringify(body) : ''
  const ts = String(Date.now())
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.SL_MEDIA_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = [...new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(`${ts}.${method}.${path}.${text}`)))]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
  const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', 'x-sl-ts': ts, 'x-sl-sig': sig }, body: text || undefined })
  return (await r.json().catch(() => ({}))) as { status?: string; error?: string }
}

async function me() {
  const { readSession } = await import('./session.server')
  const u = await readSession()
  if (!u) throw new Error('Sign in first.')
  return u
}

/** The creator's latest show with a recording (last 7 days), finishing the recording once LiveKit has written it. */
async function latestRecording(userId: string) {
  const { db } = await import('#/db/client')
  const s = await import('#/db/schema')
  const { and, desc, eq, gt, isNotNull } = await import('drizzle-orm')
  const [row] = await db()
    .select({ l: s.liveSessions })
    .from(s.liveSessions)
    .innerJoin(s.channels, eq(s.channels.id, s.liveSessions.channelId))
    .where(and(eq(s.channels.ownerId, userId), isNotNull(s.liveSessions.endedAt), isNotNull(s.liveSessions.recordingKey), gt(s.liveSessions.endedAt, new Date(Date.now() - 7 * 86400_000))))
    .orderBy(desc(s.liveSessions.endedAt))
    .limit(1)
  const l = row?.l
  if (!l) return null
  if (l.recordingStatus === 'recording' && l.recordingEgressId) {
    const { egressInfo } = await import('./livekit.server')
    const info = await egressInfo(l.recordingEgressId).catch(() => null)
    const file = info?.file_results?.[0] ?? info?.file
    if (info?.status === 'EGRESS_COMPLETE' && file) {
      const seconds = Math.floor(Number(file.duration ?? 0) / 1e9)
      await db().update(s.liveSessions).set({ recordingStatus: 'ready', recordingSeconds: seconds }).where(eq(s.liveSessions.id, l.id))
      return { ...l, recordingStatus: 'ready', recordingSeconds: seconds }
    }
    if (info?.status === 'EGRESS_FAILED' || info?.status === 'EGRESS_ABORTED') {
      await db().update(s.liveSessions).set({ recordingStatus: 'failed' }).where(eq(s.liveSessions.id, l.id))
      return { ...l, recordingStatus: 'failed' }
    }
  }
  return l
}

export type TikTokPostState =
  | { show: false }
  | {
      show: true
      sessionId: string
      title: string
      recording: 'recording' | 'ready' | 'failed'
      seconds: number
      previewUrl: string | null
      creator: { nickname: string; username: string; privacyOptions: string[]; commentDisabled: boolean; duetDisabled: boolean; stitchDisabled: boolean; maxSeconds: number } | null
      creatorError: string | null
      post: { id: string; status: string; error: string | null } | null
    }

/** What the studio's "Post to TikTok" (Figma T1/T3) needs after a show. */
export const getTikTokPost = createServerFn({ method: 'GET' }).handler(async (): Promise<TikTokPostState> => {
  const u = await me()
  const { db } = await import('#/db/client')
  const s = await import('#/db/schema')
  const { and, desc, eq } = await import('drizzle-orm')
  const [conn] = await db()
    .select({ id: s.connections.id })
    .from(s.connections)
    .where(and(eq(s.connections.userId, u.id), eq(s.connections.platform, 'tiktok')))
    .limit(1)
  if (!conn) return { show: false }
  const l = await latestRecording(u.id)
  if (!l) return { show: false }
  const [post] = await db().select().from(s.tiktokPosts).where(eq(s.tiktokPosts.liveSessionId, l.id)).orderBy(desc(s.tiktokPosts.createdAt)).limit(1)
  let creator = null
  let creatorError: string | null = null
  if (l.recordingStatus === 'ready' && (!post || post.status === 'failed')) {
    try {
      const { tiktokAccess, creatorInfo } = await import('./tiktok.server')
      creator = await creatorInfo(await tiktokAccess(u.id))
    } catch (e) {
      creatorError = e instanceof Error ? e.message : 'TikTok is not answering.'
    }
  }
  let previewUrl: string | null = null
  if (l.recordingStatus === 'ready') {
    const { signedGetUrl } = await import('./r2.server')
    previewUrl = await signedGetUrl(l.recordingKey!, 3600).catch(() => null)
  }
  return {
    show: true,
    sessionId: l.id,
    title: l.title,
    recording: (l.recordingStatus as 'recording' | 'ready' | 'failed') ?? 'recording',
    seconds: l.recordingSeconds ?? 0,
    previewUrl,
    creator,
    creatorError,
    post: post ? { id: post.id, status: post.status, error: post.error } : null,
  }
})

const postInput = z.object({
  sessionId: z.string().uuid(),
  startSeconds: z.number().int().min(0),
  durationSeconds: z.number().int().min(3).max(600),
  caption: z.string().max(2200),
  privacy: z.string().min(1),
  allowComment: z.boolean(),
  allowDuet: z.boolean(),
  allowStitch: z.boolean(),
  promotes: z.boolean(),
})

/** Post the chosen part to TikTok (Direct Post). Checks the choices against TikTok's creator_info first. */
export const postToTikTok = createServerFn({ method: 'POST' })
  .validator((d: unknown) => postInput.parse(d))
  .handler(async ({ data }) => {
    const u = await me()
    const l = await latestRecording(u.id)
    if (!l || l.id !== data.sessionId || l.recordingStatus !== 'ready') throw new Error('This recording is not ready yet.')
    if (data.startSeconds + data.durationSeconds > (l.recordingSeconds ?? 0) + 1) throw new Error('That part runs past the end of the show.')
    const { tiktokAccess, creatorInfo } = await import('./tiktok.server')
    const token = await tiktokAccess(u.id)
    const info = await creatorInfo(token)
    if (!info.privacyOptions.includes(data.privacy)) throw new Error('Pick who can see it again.')
    if (data.durationSeconds > info.maxSeconds) throw new Error(`TikTok takes up to ${Math.floor(info.maxSeconds / 60)} minutes from you.`)
    const { db } = await import('#/db/client')
    const s = await import('#/db/schema')
    const [post] = await db()
      .insert(s.tiktokPosts)
      .values({
        userId: u.id,
        liveSessionId: l.id,
        startSeconds: data.startSeconds,
        durationSeconds: data.durationSeconds,
        caption: data.caption,
        privacy: data.privacy,
        allowComment: data.allowComment && !info.commentDisabled,
        allowDuet: data.allowDuet && !info.duetDisabled,
        allowStitch: data.allowStitch && !info.stitchDisabled,
        promotes: data.promotes,
      })
      .returning()
    const r = await media('POST', '/api/partner/shadowlive/tiktok-post', {
      postId: post.id,
      recordingKey: l.recordingKey,
      startSeconds: data.startSeconds,
      durationSeconds: data.durationSeconds,
      accessToken: token,
      postInfo: {
        title: data.caption,
        privacy_level: data.privacy,
        disable_comment: !(data.allowComment && !info.commentDisabled),
        disable_duet: !(data.allowDuet && !info.duetDisabled),
        disable_stitch: !(data.allowStitch && !info.stitchDisabled),
        // "This post promotes something": the creator's own brand ("Promotional content" label).
        brand_organic_toggle: data.promotes,
        brand_content_toggle: false,
      },
    })
    const { eq } = await import('drizzle-orm')
    if (r.status === 'failed' || !r.status) {
      await db().update(s.tiktokPosts).set({ status: 'failed', error: r.error ?? 'Could not start the post', updatedAt: new Date() }).where(eq(s.tiktokPosts.id, post.id))
      throw new Error(r.error ?? 'Could not start the post.')
    }
    return { id: post.id }
  })

/** Follow a post: asks the media service, keeps our row in step. */
export const getTikTokPostStatus = createServerFn({ method: 'GET' })
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const u = await me()
    const { db } = await import('#/db/client')
    const s = await import('#/db/schema')
    const { and, eq } = await import('drizzle-orm')
    const [post] = await db().select().from(s.tiktokPosts).where(and(eq(s.tiktokPosts.id, data.id), eq(s.tiktokPosts.userId, u.id))).limit(1)
    if (!post) throw new Error('Not found')
    if (post.status === 'posted' || post.status === 'drafted' || post.status === 'failed') return { status: post.status, error: post.error }
    const r = await media('GET', `/api/partner/shadowlive/tiktok-post/${post.id}`)
    if (r.status && r.status !== post.status) {
      await db().update(s.tiktokPosts).set({ status: r.status, error: r.error ?? null, updatedAt: new Date() }).where(eq(s.tiktokPosts.id, post.id))
    }
    return { status: r.status ?? post.status, error: r.error ?? null }
  })
