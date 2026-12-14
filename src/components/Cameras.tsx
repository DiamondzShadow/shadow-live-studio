import { useCallback, useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { LivePlayer } from './LivePlayer'
import { addCamera, listCameras, removeCamera, setProgram, type StudioCamera } from '#/lib/cameras.functions'

/**
 * Phone cameras in the studio. Each phone joins from a QR code and sends its own feed; the creator
 * picks which one viewers see. `program` is the on-air camera id (null = this device).
 */
export function Cameras({ onAir }: { onAir: boolean }) {
  const [cams, setCams] = useState<StudioCamera[]>([])
  const [program, setProg] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [invite, setInvite] = useState<{ name: string; url: string; svg: string } | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    const list = await listCameras().catch(() => null)
    if (list) setCams(list)
  }, [])

  useEffect(() => {
    void refresh()
    const t = setInterval(refresh, 5000)
    return () => clearInterval(t)
  }, [refresh])

  // A show ending resets the cut to this device.
  useEffect(() => {
    if (!onAir) setProg(null)
  }, [onAir])

  const showInvite = async (camName: string, token: string) => {
    const url = `${window.location.origin}/cam/${token}`
    const svg = await QRCode.toString(url, { type: 'svg', margin: 1, color: { dark: '#0c0b0a', light: '#ede6da' } })
    setInvite({ name: camName, url, svg })
  }

  const cut = async (cameraId: string | null) => {
    setErr(null)
    setBusy(cameraId ?? 'studio')
    try {
      await setProgram({ data: { cameraId } })
      setProg(cameraId)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not switch.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="pad">
      <div className="row">
        <h2 className="display" style={{ fontSize: 28 }}>
          Cameras
        </h2>
        <span className="label mute">{cams.filter((c) => c.connected).length + 1} connected</span>
      </div>
      <p className="body" style={{ marginTop: 6 }}>
        Add phones as extra angles. Each one scans a code, then you cut between them while you are live.
      </p>

      <div className="cams">
        <div className={`cam-tile${program === null ? ' program' : ''}`}>
          <div className="cam-thumb label mute">This device</div>
          <p className="italic cam-name">Studio camera</p>
          <button type="button" className="label cam-btn" disabled={!onAir || program === null || busy !== null} onClick={() => cut(null)}>
            {program === null ? (onAir ? 'On air' : 'Main camera') : 'Put on air'}
          </button>
        </div>
        {cams.map((c) => (
          <div key={c.id} className={`cam-tile${program === c.id ? ' program' : ''}`}>
            {c.playUrl ? <LivePlayer src={c.playUrl} title={c.name} compact /> : <div className="cam-thumb label mute">Waiting for the phone…</div>}
            <p className="italic cam-name">{c.name}</p>
            <div className="row">
              <button
                type="button"
                className="label cam-btn"
                disabled={!onAir || !c.connected || program === c.id || busy !== null}
                onClick={() => cut(c.id)}
              >
                {program === c.id ? 'On air' : c.connected ? 'Put on air' : 'Not connected'}
              </button>
              <span style={{ display: 'flex', gap: 12 }}>
                <button type="button" className="label theme-toggle" onClick={() => showInvite(c.name, c.token)}>
                  Code
                </button>
                <button
                  type="button"
                  className="label theme-toggle"
                  disabled={program === c.id}
                  onClick={async () => {
                    await removeCamera({ data: { id: c.id } }).catch(() => {})
                    void refresh()
                  }}
                >
                  Remove
                </button>
              </span>
            </div>
          </div>
        ))}
      </div>

      {err && (
        <p className="label live" role="alert">
          {err}
        </p>
      )}

      {invite ? (
        <div className="invite">
          <div className="qr" dangerouslySetInnerHTML={{ __html: invite.svg }} />
          <div>
            <p className="label accent">Scan with the phone · {invite.name}</p>
            <p className="body" style={{ wordBreak: 'break-all', fontFamily: 'var(--f-label)', fontSize: 11 }}>
              {invite.url}
            </p>
            <div style={{ display: 'flex', gap: 16 }}>
              <button type="button" className="label theme-toggle" onClick={() => navigator.clipboard?.writeText(invite.url)}>
                Copy link
              </button>
              <button type="button" className="label theme-toggle" onClick={() => setInvite(null)}>
                Done
              </button>
            </div>
            <p className="body" style={{ fontSize: 12 }}>
              Anyone with this code can send video to this camera slot, never to your channel. Remove the camera to cancel it.
            </p>
          </div>
        </div>
      ) : adding ? (
        <form
          className="row"
          style={{ marginTop: 16, alignItems: 'flex-end' }}
          onSubmit={async (e) => {
            e.preventDefault()
            setErr(null)
            try {
              const r = await addCamera({ data: { name } })
              setAdding(false)
              setName('')
              await refresh()
              await showInvite(name, r.token)
            } catch (e) {
              setErr(e instanceof Error ? e.message : 'Could not add the camera.')
            }
          }}
        >
          <input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="Wide shot" maxLength={30} autoFocus />
          <button type="submit" className="label theme-toggle" disabled={!name.trim()}>
            Add
          </button>
        </form>
      ) : (
        <button type="button" className="cta" style={{ marginTop: 16 }} onClick={() => setAdding(true)} disabled={cams.length >= 6}>
          <span className="display">Add a phone camera</span>
          <span className="label">QR code</span>
        </button>
      )}
    </section>
  )
}
