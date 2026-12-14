import { ClientOnly, HeadContent, Link, Scripts, createRootRoute } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { AutoConnect, ThirdwebProvider } from 'thirdweb/react'
import { wallets } from '#/components/SignIn'
import { thirdwebClient } from '#/lib/thirdweb'
import { getShell } from '#/lib/shell.functions'
import { ART, Masthead, Photo, TabBar, THEME_INIT_SCRIPT } from '#/components/ui'
import appCss from '../styles.css?url'

const FONTS =
  'https://fonts.googleapis.com/css2?family=Archivo+Narrow:wght@700&family=Bodoni+Moda:ital,opsz,wght@0,6..96,500;1,6..96,400;1,6..96,900&family=DM+Sans:wght@400;500&family=Fraunces:ital,opsz,wght@0,9..144,900;1,9..144,400;1,9..144,900&family=IBM+Plex+Mono:wght@500&family=Six+Caps&display=swap'

export const Route = createRootRoute({
  loader: () => getShell(),
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
      { title: 'Shadow Live' },
      { name: 'description', content: 'Live shows where fans own a piece of the show. Hold a channel’s coin to get Backstage.' },
      { name: 'theme-color', content: '#0c0b0a' },
      { property: 'og:title', content: 'Shadow Live' },
      { property: 'og:description', content: 'Live shows where fans own a piece of the show.' },
      { property: 'og:image', content: ART.cypher },
    ],
    links: [
      { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
      { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossOrigin: 'anonymous' },
      { rel: 'stylesheet', href: FONTS },
      { rel: 'stylesheet', href: appCss },
    ],
  }),
  shellComponent: RootDocument,
  notFoundComponent: NotFound,
})

function RootDocument({ children }: { children: ReactNode }) {
  const shell = Route.useLoaderData()
  return (
    <html lang="en" data-theme="night" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <HeadContent />
      </head>
      <body>
        <ThirdwebProvider>
          {/* A signed-in visitor's wallet reconnects on load, so buy buttons can ask it to sign. */}
          {shell?.user && (
            <ClientOnly>
              <AutoConnect client={thirdwebClient} wallets={wallets} />
            </ClientOnly>
          )}
          {shell?.preview && <div className="preview-bar label">Preview · sample data</div>}
          <div className="app">
            <Masthead user={shell?.user ?? null} />
            {children}
          </div>
          <TabBar />
        </ThirdwebProvider>
        <Scripts />
      </body>
    </html>
  )
}

function NotFound() {
  return (
    <main>
      <section className="hero">
        <Photo src={ART.stage} alt="An empty stage with one spotlight on a microphone" shade tilt={1} />
        <div className="over">
          <p className="label accent">Nothing on this channel</p>
          <h1 className="display" style={{ fontSize: 52 }}>
            Wrong stage.
          </h1>
          <p className="body" style={{ maxWidth: 300 }}>
            This page does not exist. The shows that are on right now are one tap away.
          </p>
          <Link to="/discover" className="cta" style={{ marginTop: 22 }}>
            <span className="display">See who is live</span>
            <span className="label">Discover</span>
          </Link>
        </div>
      </section>
    </main>
  )
}
