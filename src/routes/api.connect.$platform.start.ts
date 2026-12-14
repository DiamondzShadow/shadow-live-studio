import { createFileRoute } from '@tanstack/react-router'

/** Starts "Connect Kick / Twitch / TikTok": remembers the attempt, then sends the creator to the platform's sign-in. */
export const Route = createFileRoute('/api/connect/$platform/start')({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const { isPlatform, callbackOrigin, newVerifier, authorizeUrl } = await import('#/lib/connect.server')
        const origin = callbackOrigin(request.url)
        if (!isPlatform(params.platform)) return new Response('Not found', { status: 404 })
        const { readSession } = await import('#/lib/session.server')
        const me = await readSession()
        if (!me) return Response.redirect(`${origin}/studio?connect_error=signin`, 302)
        const { db } = await import('#/db/client')
        const s = await import('#/db/schema')
        const { lt } = await import('drizzle-orm')
        const d = db()
        // Forget attempts older than ten minutes.
        await d.delete(s.connectStates).where(lt(s.connectStates.createdAt, new Date(Date.now() - 10 * 60_000)))
        const state = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '')
        const verifier = params.platform === 'kick' ? newVerifier() : null
        await d.insert(s.connectStates).values({ state, userId: me.id, platform: params.platform, codeVerifier: verifier, returnOrigin: origin })
        try {
          return Response.redirect(await authorizeUrl(params.platform, origin, state, verifier), 302)
        } catch (e) {
          return Response.redirect(`${origin}/studio?connect_error=${encodeURIComponent(e instanceof Error ? e.message : 'setup')}`, 302)
        }
      },
    },
  },
})
