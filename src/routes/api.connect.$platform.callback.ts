import { createFileRoute } from '@tanstack/react-router'

/**
 * The platform sends the creator back here after sign-in. We check the attempt (same person, under ten minutes,
 * used once), read the account and stream key, keep them encrypted, and return to the studio.
 */
export const Route = createFileRoute('/api/connect/$platform/callback')({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const { isPlatform, callbackOrigin, exchange, seal } = await import('#/lib/connect.server')
        const origin = callbackOrigin(request.url)
        const back = (q: string) => Response.redirect(`${origin}/studio?${q}#also-stream-to`, 302)
        if (!isPlatform(params.platform)) return new Response('Not found', { status: 404 })
        const url = new URL(request.url)
        const state = url.searchParams.get('state') ?? ''
        const code = url.searchParams.get('code')
        const { db } = await import('#/db/client')
        const s = await import('#/db/schema')
        const { and, eq, gt } = await import('drizzle-orm')
        const d = db()
        // Use the attempt once, whatever happens next.
        const [attempt] = await d
          .delete(s.connectStates)
          .where(and(eq(s.connectStates.state, state), eq(s.connectStates.platform, params.platform), gt(s.connectStates.createdAt, new Date(Date.now() - 10 * 60_000))))
          .returning()
        if (!attempt) return back('connect_error=expired')
        const { readSession } = await import('#/lib/session.server')
        const me = await readSession()
        if (!me || me.id !== attempt.userId) return back('connect_error=signin')
        if (!code) return back(`connect_error=${encodeURIComponent(url.searchParams.get('error_description') || url.searchParams.get('error') || 'cancelled')}`)
        try {
          const l = await exchange(params.platform, attempt.returnOrigin, code, attempt.codeVerifier)
          const row = {
            accountId: l.accountId,
            accountName: l.accountName,
            ingestUrl: l.ingestUrl,
            streamKeyEnc: l.streamKey ? await seal(l.streamKey) : null,
            refreshTokenEnc: l.refreshToken ? await seal(l.refreshToken) : null,
            refreshExpiresAt: l.refreshExpiresAt,
            updatedAt: new Date(),
          }
          await d
            .insert(s.connections)
            // First connect turns it on (connecting is the creator saying "use this"); reconnecting keeps their choice.
            .values({ userId: me.id, platform: params.platform, ...row, enabled: true })
            .onConflictDoUpdate({ target: [s.connections.userId, s.connections.platform], set: row })
          return back(`connected=${params.platform}`)
        } catch (e) {
          const msg = (e instanceof Error ? e.message : 'failed').replace(/https?:\/\/\S+/g, '').slice(0, 140)
          return back(`connect_error=${encodeURIComponent(msg)}`)
        }
      },
    },
  },
})
