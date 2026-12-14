import { env } from 'cloudflare:workers'
import { neon } from '@neondatabase/serverless'
import { drizzle } from 'drizzle-orm/neon-http'
import * as schema from './schema'

/** Server-only. Neon's HTTP driver: one fetch per query, no pooled socket, fits Workers. */
export function db() {
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL is not set')
  return drizzle(neon(env.DATABASE_URL), { schema })
}
