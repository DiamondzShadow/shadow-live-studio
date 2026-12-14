import { createServerFn } from '@tanstack/react-start'

/** Everything the layout needs on every page: who is signed in, and whether this is the preview site. */
export const getShell = createServerFn({ method: 'GET' }).handler(async () => {
  const { env } = await import('cloudflare:workers')
  const { readSession } = await import('./session.server')
  const user = await readSession().catch(() => null)
  return { user, preview: env.PREVIEW === '1' }
})
