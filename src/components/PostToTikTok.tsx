import { useEffect, useState } from 'react'
import { getTikTokPost, getTikTokPostStatus, postToTikTok, type TikTokPostState } from '#/lib/tiktok.functions'

/**
 * After a show: post part of it to the creator's TikTok (Figma T1 phone, T3 desktop; picked "in the studio").
 * TikTok's content-sharing rules: show the creator's nickname, a preview, "Who can see this" with no default,
 * Comment/Duet/Stitch unticked, promotion disclosure off, the Music Usage Confirmation line, consent before posting.
 */
const PRIVACY: Record<string, string> = {
  PUBLIC_TO_EVERYONE: 'Everyone',
  MUTUAL_FOLLOW_FRIENDS: 'Friends',
  FOLLOWER_OF_CREATOR: 'Followers',
  SELF_ONLY: 'Only me',
}
const STEP: Record<string, string> = {
  queued: 'Getting your clip ready…',
  cutting: 'Cutting your clip…',
  uploading: 'Sending it to TikTok…',
  processing: 'TikTok is processing it…',
}
const hms = (s: number) => `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`

export function PostToTikTok({ show }: { show: boolean }) {
  const [st, setSt] = useState<TikTokPostState | null>(null)
  const [start, setStart] = useState(0)
  const [len, setLen] = useState(600)
  const [picking, setPicking] = useState(false)
  const [caption, setCaption] = useState('')
  const [privacy, setPrivacy] = useState('')
  const [allow, setAllow] = useState({ comment: false, duet: false, stitch: false })
  const [promotes, setPromotes] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [postStatus, setPostStatus] = useState<{ id: string; status: string; error: string | null } | null>(null)

  const load = () =>
    getTikTokPost()
      .then((s) => {
        setSt(s)
        if (s.show) {
          setPostStatus(s.post)
          const max = Math.min(s.creator?.maxSeconds ?? 600, s.seconds || 600)
          setLen((l) => Math.min(l, max) || max)
        }
      })
      .catch(() => setSt({ show: false }))

  useEffect(() => {
    if (show) void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show])

  // The recording takes a few seconds to finish after the show.
  useEffect(() => {
    if (!st?.show || st.recording !== 'recording') return
    const t = setTimeout(() => void load(), 5000)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st])

  // Follow a post until it's up.
  useEffect(() => {
    if (!postStatus || ['posted', 'drafted', 'failed'].includes(postStatus.status)) return
    const t = setTimeout(async () => {
      const r = await getTikTokPostStatus({ data: { id: postStatus.id } }).catch(() => null)
      if (r) setPostStatus({ ...postStatus, status: r.status, error: r.error ?? null })
    }, 4000)
    return () => clearTimeout(t)
  }, [postStatus])

  if (!show || !st?.show) return null
  const c = st.creator
  const total = st.seconds
  const max = Math.min(c?.maxSeconds ?? 600, total || 600)
  const end = Math.min(start + len, total)

  const post = async () => {
    if (!privacy || !c) return
    setBusy(true)
    setErr(null)
    try {
      const r = await postToTikTok({
        data: {
          sessionId: st.sessionId,
          startSeconds: start,
          durationSeconds: Math.max(3, end - start),
          caption,
          privacy,
          allowComment: allow.comment,
          allowDuet: allow.duet,
          allowStitch: allow.stitch,
          promotes,
        },
      })
      setPostStatus({ id: r.id, status: 'queued', error: null })
    } catch (e) {
      setErr(e instanceof Error ? e.message.replace(/^.*?:\s*/, '') : 'Try again.')
    } finally {
      setBusy(false)
    }
  }

  const head = (
    <div className="tt-kicker">
      <span className="label">Post to TikTok</span>
      {c && <span className="label accent">TikTok · {c.username || c.nickname}</span>}
    </div>
  )

  if (st.recording === 'recording')
    return (
      <section className="tt pad" aria-label="Post to TikTok">
        {head}
        <p className="tt-note">Saving your show. This takes a few seconds.</p>
      </section>
    )
  if (st.recording === 'failed')
    return (
      <section className="tt pad" aria-label="Post to TikTok">
        {head}
        <p className="tt-note">This show’s recording didn’t save, so it can’t go to TikTok. Your next show will.</p>
      </section>
    )
  if (postStatus && postStatus.status !== 'failed')
    return (
      <section className="tt pad" aria-label="Post to TikTok">
        {head}
        <p className="italic tt-big">
          {postStatus.status === 'posted'
            ? 'Posted to your TikTok.'
            : postStatus.status === 'drafted'
              ? 'Sent to your TikTok inbox.'
              : STEP[postStatus.status] ?? 'Working on it…'}
        </p>
        <p className="tt-note">
          {postStatus.status === 'drafted'
            ? 'Open TikTok and tap the notification in your inbox to finish posting it. TikTok sends it there until it approves Shadow Live to post directly.'
            : postStatus.status === 'posted'
            ? privacy === 'SELF_ONLY' || !privacy
              ? 'Open TikTok to see it. Until TikTok approves Shadow Live, posts are visible only to you.'
              : 'Open TikTok to see it.'
            : 'It can take a few minutes to show on your TikTok. You can leave this page.'}
        </p>
      </section>
    )

  return (
    <section className="tt pad" aria-label="Post to TikTok">
      {head}
      {st.previewUrl && (
        <video className="tt-preview" src={`${st.previewUrl}#t=${start},${end}`} controls muted playsInline preload="metadata" />
      )}
      <div className="tt-field">
        <span className="label mute">Part of the show · up to {Math.floor(max / 60)}:{String(max % 60).padStart(2, '0')}</span>
        <div className="tt-value-row">
          <span className="italic tt-value">
            {hms(start)} – {hms(end)} of {hms(total)}
          </span>
          <button type="button" className="label accent tt-link" onClick={() => setPicking((p) => !p)}>
            {picking ? 'Done' : 'Change'}
          </button>
        </div>
        {picking && (
          <div className="tt-pick">
            <label className="label mute">
              Start {hms(start)}
              <input type="range" min={0} max={Math.max(0, total - 3)} step={1} value={start} onChange={(e) => setStart(Math.min(Number(e.target.value), Math.max(0, total - 3)))} />
            </label>
            <label className="label mute">
              Length {hms(len)}
              <input type="range" min={3} max={max} step={1} value={len} onChange={(e) => setLen(Number(e.target.value))} />
            </label>
          </div>
        )}
      </div>
      <label className="tt-field">
        <span className="label mute">Caption</span>
        <div className="tt-value-row">
          <input className="tt-input" value={caption} maxLength={2200} onChange={(e) => setCaption(e.target.value)} placeholder="Say what happened tonight" />
          <span className="label accent">{caption.length} / 2200</span>
        </div>
      </label>
      <label className="tt-field">
        <span className="label mute">Who can see this *</span>
        <select className="tt-input tt-select" value={privacy} onChange={(e) => setPrivacy(e.target.value)} disabled={!c}>
          <option value="" disabled>
            Choose who can see this
          </option>
          {(c?.privacyOptions ?? []).map((o) => (
            <option key={o} value={o}>
              {PRIVACY[o] ?? o}
            </option>
          ))}
        </select>
      </label>
      <span className="label mute">Let people</span>
      {(
        [
          ['comment', 'Comment', c?.commentDisabled],
          ['duet', 'Duet', c?.duetDisabled],
          ['stitch', 'Stitch', c?.stitchDisabled],
        ] as const
      ).map(([k, name, off]) => (
        <label key={k} className={`tt-check${off ? ' off' : ''}`}>
          <input type="checkbox" checked={allow[k]} disabled={!!off} onChange={(e) => setAllow((a) => ({ ...a, [k]: e.target.checked }))} />
          <span>
            <span className="tt-check-name">{name}</span>
            {off && <span className="tt-check-note">Turned off in your TikTok settings</span>}
          </span>
        </label>
      ))}
      <hr className="tt-rule" />
      <label className="tt-check">
        <input type="checkbox" checked={promotes} onChange={(e) => setPromotes(e.target.checked)} />
        <span>
          <span className="tt-check-name">This post promotes something</span>
          <span className="tt-check-note">Turn on to disclose your brand or a paid partnership. TikTok labels the post.</span>
        </span>
      </label>
      <p className="tt-consent">By posting, you agree to TikTok’s Music Usage Confirmation.</p>
      {st.creatorError && (
        <p className="label live" role="alert">
          {st.creatorError}
        </p>
      )}
      {(err || postStatus?.status === 'failed') && (
        <p className="label live" role="alert">
          {err ?? postStatus?.error ?? 'That didn’t post. Try again.'}
        </p>
      )}
      <button type="button" className="cta" onClick={post} disabled={!privacy || busy || !c}>
        <span className="display">{busy ? 'Starting…' : 'Post to TikTok'}</span>
        <span className="label">{privacy ? `To ${c?.username || c?.nickname || 'TikTok'}` : 'Pick who sees it'}</span>
      </button>
      <p className="tt-note">It can take a few minutes to show on your TikTok. We’ll tell you when it’s up.</p>
    </section>
  )
}
