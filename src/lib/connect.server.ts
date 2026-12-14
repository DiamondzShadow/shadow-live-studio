import { env } from 'cloudflare:workers'

/**
 * "Also stream to": Connect Kick, Twitch and TikTok with Shadow Live's own apps (never another brand's).
 *
 * Kick and Twitch: we read the account and its stream key once, at Connect, and keep only those (encrypted). No
 * OAuth session is kept, so nothing to refresh or validate hourly. TikTok: we keep the refresh token (encrypted) to
 * post shows later. Docs: docs.kick.com (OAuth 2.1 + PKCE, scope streamkey:read, GET /public/v1/channels),
 * dev.twitch.tv (channel:read:stream_key, GET /helix/streams/key), developers.tiktok.com (Login Kit web).
 */
export type Platform = 'kick' | 'twitch' | 'tiktok'
export const PLATFORMS: Platform[] = ['kick', 'twitch', 'tiktok']

export const isPlatform = (p: string): p is Platform => (PLATFORMS as string[]).includes(p)

/** Callback addresses registered in each app: the live site and the preview. */
const ORIGINS = ['https://shadowtv.diamondz.one', 'https://shadowtv-preview.diamondz.one']
export function callbackOrigin(requestUrl: string) {
  const o = new URL(requestUrl).origin
  return ORIGINS.includes(o) ? o : ORIGINS[env.PREVIEW === '1' ? 1 : 0]
}
export const callbackUrl = (origin: string, p: Platform) => `${origin}/api/connect/${p}/callback`

// ---------- encryption (AES-GCM, CONNECT_KEY) ----------

const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u))
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
let keyP: Promise<CryptoKey> | null = null
function key() {
  if (!env.CONNECT_KEY) throw new Error('CONNECT_KEY is not set')
  keyP ??= crypto.subtle.importKey('raw', unb64(env.CONNECT_KEY), 'AES-GCM', false, ['encrypt', 'decrypt'])
  return keyP
}
export async function seal(plain: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(), new TextEncoder().encode(plain)))
  return `v1.${b64(iv)}.${b64(ct)}`
}
export async function open(sealed: string) {
  const [v, iv, ct] = sealed.split('.')
  if (v !== 'v1') throw new Error('Unknown sealed format')
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await key(), unb64(ct)))
}

// ---------- PKCE ----------

const b64url = (u: Uint8Array) => b64(u).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
export function newVerifier() {
  return b64url(crypto.getRandomValues(new Uint8Array(48)))
}
async function challenge(verifier: string) {
  return b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))))
}

// ---------- per platform ----------

function creds(p: Platform) {
  const c =
    p === 'kick'
      ? { id: env.KICK_CLIENT_ID, secret: env.KICK_CLIENT_SECRET }
      : p === 'twitch'
        ? { id: env.TWITCH_CLIENT_ID, secret: env.TWITCH_CLIENT_SECRET }
        : { id: env.TIKTOK_CLIENT_KEY, secret: env.TIKTOK_CLIENT_SECRET }
  if (!c.id || !c.secret) throw new Error(`${p} is not set up on this server`)
  return c as { id: string; secret: string }
}

/** The platform's sign-in page for this Connect. */
export async function authorizeUrl(p: Platform, origin: string, state: string, verifier: string | null) {
  const { id } = creds(p)
  const redirect = callbackUrl(origin, p)
  if (p === 'kick') {
    const u = new URL('https://id.kick.com/oauth/authorize')
    u.search = new URLSearchParams({
      client_id: id,
      response_type: 'code',
      redirect_uri: redirect,
      scope: 'user:read channel:read streamkey:read',
      state,
      code_challenge: await challenge(verifier!),
      code_challenge_method: 'S256',
    }).toString()
    return u.toString()
  }
  if (p === 'twitch') {
    const u = new URL('https://id.twitch.tv/oauth2/authorize')
    u.search = new URLSearchParams({
      client_id: id,
      response_type: 'code',
      redirect_uri: redirect,
      scope: 'channel:read:stream_key',
      state,
    }).toString()
    return u.toString()
  }
  const u = new URL('https://www.tiktok.com/v2/auth/authorize/')
  u.search = new URLSearchParams({
    client_key: id,
    response_type: 'code',
    redirect_uri: redirect,
    scope: 'user.info.basic,video.upload,video.publish',
    state,
  }).toString()
  return u.toString()
}

export type Linked = {
  accountId: string
  accountName: string
  ingestUrl: string | null
  streamKey: string | null
  refreshToken: string | null
  refreshExpiresAt: Date | null
}

async function form(url: string, body: Record<string, string>) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) })
  const j = (await r.json().catch(() => ({}))) as any
  if (!r.ok || j.error) throw new Error(`${new URL(url).host} token exchange failed (${r.status} ${j.error ?? ''})`.trim())
  return j
}

/** Trade the sign-in code for the account and what we need to send shows there. */
export async function exchange(p: Platform, origin: string, code: string, verifier: string | null): Promise<Linked> {
  const { id, secret } = creds(p)
  const redirect = callbackUrl(origin, p)
  if (p === 'kick') {
    const t = await form('https://id.kick.com/oauth/token', {
      grant_type: 'authorization_code',
      client_id: id,
      client_secret: secret,
      redirect_uri: redirect,
      code,
      code_verifier: verifier!,
    })
    // No params: the signed-in user's own channel, including stream.url and stream.key (streamkey:read).
    const r = await fetch('https://api.kick.com/public/v1/channels', { headers: { authorization: `Bearer ${t.access_token}` } })
    const j = (await r.json().catch(() => ({}))) as any
    const ch = j?.data?.[0]
    if (!r.ok || !ch) throw new Error(`Kick channel read failed (${r.status})`)
    // We keep no Kick token: revoke it now.
    await fetch(`https://id.kick.com/oauth/revoke?token=${encodeURIComponent(t.access_token)}&token_hint_type=access_token`, { method: 'POST' }).catch(() => {})
    return {
      accountId: String(ch.broadcaster_user_id ?? ch.slug),
      accountName: `kick.com/${ch.slug}`,
      ingestUrl: ch.stream?.url ?? null,
      streamKey: ch.stream?.key ?? null,
      refreshToken: null,
      refreshExpiresAt: null,
    }
  }
  if (p === 'twitch') {
    const t = await form('https://id.twitch.tv/oauth2/token', {
      grant_type: 'authorization_code',
      client_id: id,
      client_secret: secret,
      redirect_uri: redirect,
      code,
    })
    const h = { authorization: `Bearer ${t.access_token}`, 'client-id': id }
    const u = (await (await fetch('https://api.twitch.tv/helix/users', { headers: h })).json()) as any
    const me = u?.data?.[0]
    if (!me) throw new Error('Twitch account read failed')
    const k = await fetch(`https://api.twitch.tv/helix/streams/key?broadcaster_id=${me.id}`, { headers: h })
    const kj = (await k.json().catch(() => ({}))) as any
    if (k.status === 403) throw new Error(kj.message || 'Twitch says this account must finish its stream setup first.')
    const streamKey = kj?.data?.[0]?.stream_key
    if (!streamKey) throw new Error(`Twitch stream key read failed (${k.status})`)
    // We keep no Twitch token (so no OAuth session to validate hourly): revoke it now.
    await fetch('https://id.twitch.tv/oauth2/revoke', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: id, token: t.access_token }),
    }).catch(() => {})
    return {
      accountId: me.id,
      accountName: `twitch.tv/${me.login}`,
      ingestUrl: 'rtmps://ingest.global-contribute.live-video.net/app',
      streamKey,
      refreshToken: null,
      refreshExpiresAt: null,
    }
  }
  const t = await form('https://open.tiktokapis.com/v2/oauth/token/', {
    grant_type: 'authorization_code',
    client_key: id,
    client_secret: secret,
    redirect_uri: redirect,
    code,
  })
  const r = await fetch('https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name', {
    headers: { authorization: `Bearer ${t.access_token}` },
  })
  const j = (await r.json().catch(() => ({}))) as any
  const u = j?.data?.user
  return {
    accountId: t.open_id ?? u?.open_id,
    accountName: u?.display_name ? `TikTok · ${u.display_name}` : 'TikTok',
    ingestUrl: null,
    streamKey: null,
    refreshToken: t.refresh_token ?? null,
    refreshExpiresAt: t.refresh_expires_in ? new Date(Date.now() + Number(t.refresh_expires_in) * 1000) : null,
  }
}
