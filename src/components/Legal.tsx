/** Terms and Privacy pages (Figma L1, L2): a contents column on desktop, numbered sections. */
export type LegalDoc = { title: string; lede: string; sections: [string, string][] }

export const COMPANY = 'Shadow Diamondz Global Entertainment Group, Inc.'
const EMAIL = /([a-z]+@diamondz\.one)/

function withMail(text: string) {
  const parts = text.split(EMAIL)
  return parts.map((p, i) => (EMAIL.test(p) ? <a key={i} href={`mailto:${p}`}>{p}</a> : p))
}

export function LegalPage({ doc }: { doc: LegalDoc }) {
  const id = (i: number) => `s${i + 1}`
  return (
    <main className="legal">
      <nav className="legal-contents" aria-label="Contents">
        <span className="label mute">Contents</span>
        {doc.sections.map(([h], i) => (
          <a key={h} href={`#${id(i)}`}>
            {String(i + 1).padStart(2, '0')}&nbsp;&nbsp;{h}
          </a>
        ))}
      </nav>
      <article className="legal-doc">
        <p className="label accent">Legal · Effective December 14, 2026</p>
        <h1 className="display legal-title">{doc.title}</h1>
        <p className="italic legal-lede">{doc.lede}</p>
        {doc.sections.map(([h, body], i) => (
          <section key={h} id={id(i)} className="legal-sec">
            <h2>
              <span className="label accent">{String(i + 1).padStart(2, '0')}</span>
              <span className="display">{h}</span>
            </h2>
            <p>{withMail(body)}</p>
          </section>
        ))}
        <p className="label mute legal-foot">© 2026 {COMPANY}</p>
      </article>
    </main>
  )
}
