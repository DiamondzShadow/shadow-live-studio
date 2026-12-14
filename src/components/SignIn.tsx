import { ClientOnly, useRouter } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { ConnectButton, darkTheme, lightTheme } from 'thirdweb/react'
import { createWallet, inAppWallet } from 'thirdweb/wallets'
import { doLogin, doLogout, getLoginPayload, isLoggedIn } from '#/lib/auth.functions'
import { authChain, thirdwebClient } from '#/lib/thirdweb'

export const wallets = [
  inAppWallet({ auth: { options: ['x', 'twitch', 'google', 'discord', 'email', 'passkey'] } }),
  createWallet('io.metamask'),
  createWallet('com.coinbase.wallet'),
  createWallet('me.rainbow'),
]

const night = darkTheme({
  fontFamily: "'DM Sans', system-ui, sans-serif",
  colors: {
    modalBg: '#0c0b0a',
    borderColor: 'rgba(237,230,218,0.2)',
    separatorLine: 'rgba(237,230,218,0.2)',
    primaryText: '#ede6da',
    secondaryText: 'rgba(237,230,218,0.6)',
    accentText: '#c4902a',
    accentButtonBg: '#c4902a',
    accentButtonText: '#0c0b0a',
    primaryButtonBg: '#c4902a',
    primaryButtonText: '#0c0b0a',
    secondaryButtonBg: '#161412',
    secondaryButtonText: '#ede6da',
    connectedButtonBg: '#161412',
    connectedButtonBgHover: '#1f1c19',
  },
})

const day = lightTheme({
  fontFamily: "'DM Sans', system-ui, sans-serif",
  colors: {
    modalBg: '#ece5d8',
    borderColor: 'rgba(21,18,15,0.28)',
    separatorLine: 'rgba(21,18,15,0.28)',
    primaryText: '#15120f',
    secondaryText: 'rgba(21,18,15,0.6)',
    accentText: '#c3301c',
    accentButtonBg: '#15120f',
    accentButtonText: '#ece5d8',
    primaryButtonBg: '#15120f',
    primaryButtonText: '#ece5d8',
    secondaryButtonBg: '#e2dacc',
    secondaryButtonText: '#15120f',
    connectedButtonBg: '#e2dacc',
    connectedButtonBgHover: '#d9d0c0',
  },
})

function useTheme() {
  const [t, setT] = useState<'night' | 'day'>('night')
  useEffect(() => {
    const read = () => setT(document.documentElement.getAttribute('data-theme') === 'day' ? 'day' : 'night')
    read()
    const obs = new MutationObserver(read)
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => obs.disconnect()
  }, [])
  return t
}

/** Sign-in for the whole app. `variant="cta"` renders the big action bar. */
export function SignIn({ variant = 'label', label = 'Sign in' }: { variant?: 'label' | 'cta'; label?: string }) {
  return (
    <ClientOnly fallback={<span className="label mute">{label}</span>}>
      <SignInButton variant={variant} label={label} />
    </ClientOnly>
  )
}

function SignInButton({ variant, label }: { variant: 'label' | 'cta'; label: string }) {
  const router = useRouter()
  const theme = useTheme()
  return (
    <ConnectButton
      client={thirdwebClient}
      chain={authChain}
      wallets={wallets}
      theme={theme === 'day' ? day : night}
      connectModal={{ title: 'Sign in to Shadow Live', size: 'compact', showThirdwebBranding: false }}
      connectButton={{ label, className: variant === 'cta' ? 'tw-cta' : 'tw-label' }}
      detailsButton={{ className: variant === 'cta' ? 'tw-cta' : 'tw-label' }}
      auth={{
        getLoginPayload: ({ address, chainId }) => getLoginPayload({ data: { address, chainId } }),
        doLogin: async (params) => {
          await doLogin({ data: params })
          await router.invalidate()
        },
        isLoggedIn: (address) => isLoggedIn({ data: { address } }),
        doLogout: async () => {
          await doLogout()
          await router.invalidate()
        },
      }}
    />
  )
}
