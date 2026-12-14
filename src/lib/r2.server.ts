import { env } from 'cloudflare:workers'

/** R2 through its S3 API: short-lived signed GET links (SigV4 query signing, region "auto"). */
const enc = new TextEncoder()
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')
const sha256 = async (s: string) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)))
async function hmac(key: ArrayBuffer | Uint8Array<ArrayBuffer>, s: string) {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return crypto.subtle.sign('HMAC', k, enc.encode(s))
}

export function r2Ready() {
  return !!(env.R2_ACCESS_KEY_ID && env.R2_SECRET_ACCESS_KEY && env.R2_BUCKET && env.R2_ENDPOINT)
}

export function r2Config() {
  if (!r2Ready()) throw new Error('Recording storage is not set up yet')
  return { accessKey: env.R2_ACCESS_KEY_ID!, secret: env.R2_SECRET_ACCESS_KEY!, bucket: env.R2_BUCKET!, endpoint: env.R2_ENDPOINT!.replace(/\/$/, '') }
}

export async function signedGetUrl(key: string, seconds = 3600) {
  const c = r2Config()
  const host = new URL(c.endpoint).host
  const now = new Date()
  const amzDate = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  const day = amzDate.slice(0, 8)
  const scope = `${day}/auto/s3/aws4_request`
  const path = `/${c.bucket}/${key.split('/').map(encodeURIComponent).join('/')}`
  const q = new URLSearchParams({
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${c.accessKey}/${scope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(seconds),
    'X-Amz-SignedHeaders': 'host',
  })
  q.sort()
  const canonical = ['GET', path, q.toString().replace(/\+/g, '%20'), `host:${host}\n`, 'host', 'UNSIGNED-PAYLOAD'].join('\n')
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, await sha256(canonical)].join('\n')
  let k = await hmac(new Uint8Array(enc.encode(`AWS4${c.secret}`)), day)
  k = await hmac(k, 'auto')
  k = await hmac(k, 's3')
  k = await hmac(k, 'aws4_request')
  const sig = hex(await hmac(k, toSign))
  return `${c.endpoint}${path}?${q.toString().replace(/\+/g, '%20')}&X-Amz-Signature=${sig}`
}
