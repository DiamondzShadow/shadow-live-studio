/**
 * The one place that talks to the video service (Cloudflare Stream).
 * Each channel owns one live input. Creators publish to it from the browser over WHIP and viewers
 * play it over WHEP (sub-second). Stream does not record or repackage WHIP input as HLS, so a
 * WHIP show is live-only. Swapping providers means changing this file.
 */
import { env } from 'cloudflare:workers'

const API = 'https://api.cloudflare.com/client/v4'

type LiveInput = {
  uid: string
  webRTC?: { url: string }
  status?: { current?: { state?: string } } | null
}

async function cf<T>(path: string, init?: RequestInit): Promise<T> {
  if (!env.CF_STREAM_TOKEN || !env.CF_ACCOUNT_ID) throw new Error('Video service is not configured')
  const res = await fetch(`${API}/accounts/${env.CF_ACCOUNT_ID}/stream${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${env.CF_STREAM_TOKEN}`, 'content-type': 'application/json', ...init?.headers },
  })
  const body = (await res.json().catch(() => null)) as { success?: boolean; result?: T; errors?: { message: string }[] } | null
  if (!res.ok || !body?.success) throw new Error(`Video service error (${res.status}): ${body?.errors?.[0]?.message ?? 'unknown'}`)
  return body.result as T
}

/** Creates the channel's live input. */
export async function createLiveInput(channelSlug: string): Promise<string> {
  const input = await cf<LiveInput>('/live_inputs', {
    method: 'POST',
    body: JSON.stringify({ meta: { name: `shadow-live/${channelSlug}` } }),
  })
  return input.uid
}

/** The WHIP publish URL. It carries the input's secret key, so only the channel owner ever receives it. */
export async function getPublishUrl(inputId: string): Promise<string> {
  const input = await cf<LiveInput>(`/live_inputs/${inputId}`)
  if (!input.webRTC?.url) throw new Error('Video service did not return a publish URL')
  return input.webRTC.url
}

/** True while the creator's video is reaching Stream. */
export async function isInputConnected(inputId: string): Promise<boolean> {
  const input = await cf<LiveInput>(`/live_inputs/${inputId}`)
  return input.status?.current?.state === 'connected'
}

/** Public WHEP playback endpoint for a live input (plays while the creator is connected). */
export function whepUrl(inputId: string): string {
  return `https://${env.STREAM_CUSTOMER_HOST}/${inputId}/webRTC/play`
}

/** Removes a live input (used when a phone camera is deleted). */
export async function deleteLiveInput(inputId: string): Promise<void> {
  const res = await fetch(`${API}/accounts/${env.CF_ACCOUNT_ID}/stream/live_inputs/${inputId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${env.CF_STREAM_TOKEN}` },
  })
  if (!res.ok && res.status !== 404) throw new Error(`Video service error (${res.status})`)
}
