import { useEffect, useRef, useState } from 'react'
import { Ring } from '#/components/ui'
import { getBackstageChat, hideBackstageMessage, postBackstageMessage, type ChatMessage } from '#/lib/backstage.functions'

/**
 * Holders-only chat for a Backstage moment (Figma: SL/Chat line, SL/Chat composer; frames C1 fan, C3 studio).
 * Asks for new messages every 2.5 s; the server only answers pass holders and the host. Messages are plain text.
 *
 * `host` is the studio view: Hide on every fan message, the inside count shown by the studio (onInside), and its
 * own placeholder and note.
 */
export function BackstageChat({ slug, host = false, onInside }: { slug: string; host?: boolean; onInside?: (n: number) => void }) {
  const [open, setOpen] = useState(false)
  const [isHost, setIsHost] = useState(false)
  const [inside, setInside] = useState(0)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const last = useRef<string | null>(null)
  const list = useRef<HTMLDivElement>(null)

  const poll = async () => {
    const r = await getBackstageChat({ data: { slug, after: last.current } }).catch(() => null)
    if (!r) return
    setOpen(r.open)
    if (!r.open) return
    setIsHost(r.isHost)
    setInside(r.inside)
    onInside?.(r.inside)
    if (r.hidden.length) {
      const gone = new Set(r.hidden)
      setMessages((m) => (m.some((x) => gone.has(x.id)) ? m.filter((x) => !gone.has(x.id)) : m))
    }
    if (r.messages.length) {
      last.current = r.messages[r.messages.length - 1].at
      setMessages((m) => {
        const seen = new Set(m.map((x) => x.id))
        return [...m, ...r.messages.filter((x) => !seen.has(x.id))].slice(-200)
      })
    }
  }

  useEffect(() => {
    void poll()
    const t = setInterval(poll, 2500)
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug])

  // Keep the newest message in view.
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight })
  }, [messages.length])

  if (!open) return null

  const send = async () => {
    const body = text.trim()
    if (!body || busy) return
    setBusy(true)
    setErr(null)
    try {
      await postBackstageMessage({ data: { slug, body } })
      // Clear only what was sent: anything typed meanwhile stays.
      setText((t) => (t.trim() === body ? '' : t))
      await poll()
    } catch (e) {
      setErr(e instanceof Error ? e.message.replace(/^.*?:\s*/, '') : 'Try again.')
    } finally {
      setBusy(false)
    }
  }

  const hide = async (id: string) => {
    await hideBackstageMessage({ data: { slug, id } }).catch(() => null)
    setMessages((m) => m.filter((x) => x.id !== id))
  }

  return (
    <section className="bs-chat" aria-label="Backstage chat">
      <div className="bs-chat-head">
        <span className="label accent">Backstage chat · holders only</span>
        {!host && <span className="label mute">{inside} inside</span>}
      </div>
      <div className="bs-chat-list" ref={list} aria-live="polite">
        {messages.length === 0 ? (
          <p className="bs-empty">Nobody has said anything yet. Say hi.</p>
        ) : (
          messages.map((m) => (
            <div key={m.id} className={`bs-line${m.mine && !m.host ? ' mine' : ''}`}>
              <Ring name={m.name} avatarUrl={m.avatarUrl} size={36} />
              <div className="bs-text">
                <span className="bs-name">
                  {m.mine ? 'You' : m.name}
                  {m.host && <span className="bs-host">Host</span>}
                </span>
                <span className="bs-body">{m.body}</span>
              </div>
              {isHost && !m.host && (
                <button type="button" className="label bs-hide" onClick={() => hide(m.id)} aria-label={`Hide ${m.name}'s message`}>
                  Hide
                </button>
              )}
            </div>
          ))
        )}
      </div>
      <form
        className="bs-composer"
        onSubmit={(e) => {
          e.preventDefault()
          void send()
        }}
      >
        <input
          className="bs-input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={280}
          placeholder={host ? 'Talk to your holders' : 'Say something to the room'}
          aria-label="Message"
        />
        <button type="submit" className="label bs-send" disabled={busy || !text.trim()}>
          Send
        </button>
      </form>
      {err && (
        <p className="label live" role="alert">
          {err}
        </p>
      )}
      <p className="bs-note">
        {host
          ? 'Hide takes a message away for everyone inside. Only holders read and post here.'
          : 'Only holders read and post here. It closes with the moment.'}
      </p>
    </section>
  )
}
