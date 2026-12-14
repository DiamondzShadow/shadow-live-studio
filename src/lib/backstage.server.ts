/**
 * Backstage moments. While one runs, the creator's real picture goes to a fresh live input whose playback address only
 * holders receive; the public stream shows a blurred, silent picture and a countdown. The input is deleted when the
 * moment ends (by the creator, by time, by End show, or by the next heartbeat after the studio went away).
 */
import type { liveSessions } from '#/db/schema'

type Session = typeof liveSessions.$inferSelect

/** Ends a Backstage moment: clears it on the session and deletes its input. Safe to call twice. */
export async function closeBackstage(s: Pick<Session, 'id' | 'backstageInputId'>) {
  const { db } = await import('#/db/client')
  const { liveSessions } = await import('#/db/schema')
  const { eq } = await import('drizzle-orm')
  await db().update(liveSessions).set({ backstageUntil: null, backstageInputId: null }).where(eq(liveSessions.id, s.id))
  if (s.backstageInputId) {
    const { deleteLiveInput } = await import('./video.server')
    await deleteLiveInput(s.backstageInputId).catch(() => {})
  }
}

/** True while the moment is running. */
export const backstageOn = (s: Pick<Session, 'backstageUntil' | 'backstageInputId'>) =>
  !!s.backstageInputId && !!s.backstageUntil && s.backstageUntil.getTime() > Date.now()
