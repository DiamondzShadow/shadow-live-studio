import { useEffect, useState } from 'react'
import { disconnectDestination, getDestinations, setDestination, type Destination } from '#/lib/connect.functions'

const NAME = { kick: 'Kick', twitch: 'Twitch', tiktok: 'TikTok' } as const
const INVITE = {
  kick: 'Sign in with Kick. We set it up for you.',
  twitch: 'Sign in with Twitch. We set it up for you.',
  tiktok: 'Posts each show to your TikTok when it ends. You pick who sees it.',
} as const

/**
 * Studio "Also stream to" (Figma E1/E2, desktop E3: under the cameras). Connect signs in with the platform; we keep
 * the stream key encrypted on our server. Turn on/off is the creator's choice per platform.
 */
export function AlsoStreamTo({ onAir, onNeedRelay }: { onAir: boolean; onNeedRelay?: () => void }) {
  const [rows, setRows] = useState<Destination[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  /** The platform whose Disconnect confirm is open (Figma D2). */
  const [confirming, setConfirming] = useState<Destination['platform'] | null>(null)

  const load = () => getDestinations().then(setRows).catch(() => setRows([]))
  // While on air, refresh so Sending shows up once Kick/Twitch actually receive the show.
  useEffect(() => {
    if (!onAir) return
    const t = setInterval(() => void load(), 8000)
    void load()
    return () => clearInterval(t)
  }, [onAir])
  useEffect(() => {
    void load()
    // The platform sent the creator back here: say how it went, then clean the address bar.
    const q = new URLSearchParams(window.location.search)
    const ok = q.get('connected')
    const err = q.get('connect_error')
    if (ok && ok in NAME) setNote({ ok: true, text: `${NAME[ok as keyof typeof NAME]} is connected.` })
    else if (err)
      setNote({
        ok: false,
        text:
          err === 'signin'
            ? 'Sign in on Shadow Live first, then connect.'
            : err === 'expired'
              ? 'That took too long. Press Connect again.'
              : err === 'cancelled' || err === 'access_denied'
                ? 'Connect was cancelled.'
                : `Couldn't connect: ${err}`,
      })
    if (ok || err) window.history.replaceState(null, '', window.location.pathname + window.location.hash)
  }, [])

  const toggle = async (d: Destination) => {
    setBusy(d.platform)
    try {
      const r = await setDestination({ data: { platform: d.platform, enabled: !d.enabled } })
      if (r.needsRelay) onNeedRelay?.()
      await load()
    } catch (e) {
      setNote({ ok: false, text: e instanceof Error ? e.message.replace(/^.*?:\s*/, '') : 'Try again.' })
    } finally {
      setBusy(null)
    }
  }

  const disconnect = async (d: Destination) => {
    setBusy(d.platform)
    try {
      await disconnectDestination({ data: { platform: d.platform } })
      setConfirming(null)
      setNote({
        ok: true,
        text: d.platform === 'tiktok' ? 'TikTok is disconnected. We signed out of your TikTok.' : `${NAME[d.platform]} is disconnected. We deleted your stream key.`,
      })
      await load()
    } catch (e) {
      setNote({ ok: false, text: e instanceof Error ? e.message.replace(/^.*?:\s*/, '') : 'Try again.' })
    } finally {
      setBusy(null)
    }
  }

  const status = (d: Destination) => {
    if (!d.connected) return { text: 'Not connected', tone: 'mute' }
    if (!d.enabled) return { text: 'Off', tone: 'mute' }
    if (d.platform === 'tiktok') return { text: 'After the show', tone: 'accent' }
    if (d.sending) return { text: 'Sending', tone: 'live' }
    return { text: onAir ? 'Starting' : 'On', tone: 'accent' }
  }
  const on = rows?.filter((d) => d.sending).length ?? 0

  return (
    <section className="dest pad" id="also-stream-to" aria-label="Also stream to">
      <div className="dest-kicker">
        <span className="label">{onAir ? 'Also streaming to' : 'Also stream to'}</span>
        <span className="label mute">{onAir ? `${on} sending` : 'Your public picture'}</span>
      </div>
      {!onAir && <p className="dest-intro">Go live here and on Kick and Twitch at once, and post the show to TikTok when it ends. Connect each one once.</p>}
      {note && (
        <p className={`label ${note.ok ? 'accent' : 'live'} dest-note`} role="status">
          {note.text}
        </p>
      )}
      {(rows ?? (['kick', 'twitch', 'tiktok'] as const).map((platform) => ({ platform, connected: false, accountName: null, enabled: false, sending: false }))).map((d) => {
        const st = status(d)
        return (
          <div key={d.platform} className="dest-row">
            {d.sending && <span className="dest-dot" aria-hidden />}
            <div className="dest-text">
              <span className="italic dest-name">{NAME[d.platform]}</span>
              <span className="dest-detail">{d.connected ? `Connected as ${d.accountName}` : INVITE[d.platform]}</span>
              {d.connected && confirming !== d.platform && (
                <button type="button" className="label mute dest-disconnect" onClick={() => setConfirming(d.platform)}>
                  Disconnect
                </button>
              )}
              {d.connected && confirming === d.platform && (
                <div className="dest-confirm" role="group" aria-label={`Disconnect ${NAME[d.platform]}`}>
                  <p>
                    Disconnect {NAME[d.platform]}?{' '}
                    {d.platform === 'tiktok'
                      ? 'We sign out of your TikTok and stop posting there.'
                      : 'We delete your stream key and stop sending there.'}{' '}
                    Connect again any time.
                  </p>
                  <div className="dest-confirm-btns">
                    <button type="button" className="label accent dest-confirm-yes" onClick={() => disconnect(d)} disabled={busy === d.platform}>
                      {busy === d.platform ? 'Disconnecting…' : 'Disconnect'}
                    </button>
                    <button type="button" className="label mute dest-confirm-no" onClick={() => setConfirming(null)}>
                      Keep it
                    </button>
                  </div>
                </div>
              )}
            </div>
            <span className={`label ${st.tone}`}>{st.text}</span>
            {d.connected ? (
              <button type="button" className="label accent dest-action" onClick={() => toggle(d)} disabled={busy === d.platform}>
                {d.enabled ? 'Turn off' : 'Turn on'}
              </button>
            ) : (
              <a className="label accent dest-action" href={`/api/connect/${d.platform}/start`}>
                Connect
              </a>
            )}
          </div>
        )
      })}
      <p className="dest-foot">
        We send your public picture, never Backstage. During Backstage, Kick and Twitch see the blur and the countdown, with no links. TikTok gets the
        show after it ends. Disconnect any time.
      </p>
    </section>
  )
}
