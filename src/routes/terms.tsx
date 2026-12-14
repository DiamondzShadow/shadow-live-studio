import { createFileRoute } from '@tanstack/react-router'
import { COMPANY, LegalPage, type LegalDoc } from '#/components/Legal'

const TERMS: LegalDoc = {
  title: 'Terms of Service',
  lede: 'The rules for going live, holding a creator’s coin and stepping Backstage on Shadow Live.',
  sections: [
    ['Who we are', `Shadow Live (shadowtv.diamondz.one) is run by ${COMPANY} (“we”). By signing in or using Shadow Live you agree to these terms.`],
    ['Your account', 'You sign in with a crypto wallet. You must be 18 or older. Keep your wallet and devices secure; actions taken with your wallet are yours. You choose your handle and must not impersonate anyone.'],
    ['Going live and your content', 'You own what you broadcast, post and say on Shadow Live. You give us permission to stream, store, show and send it, including to platforms you connect, so we can run the service. Don’t broadcast anything you don’t have the rights to.'],
    ['Channel coins', 'Creators can launch a coin for their channel through Doggy Diamondz Launch on Base, Arbitrum or Robinhood Chain. Coins are digital tokens, not shares or investments, and their prices move. Blockchain transactions are final. Fees are shown before you confirm. Nothing on Shadow Live is financial advice.'],
    ['Backstage', 'Backstage moments are open to people holding the creator’s coin above the amount the creator sets. Access is checked when you enter and ends with the moment. Holders-only chat follows the same rules as the rest of Shadow Live.'],
    ['Connected platforms', 'When you connect Kick, Twitch or TikTok, we send your shows there on your instruction and keep the access you approved. Those platforms’ own rules apply to what appears there. Disconnect any time in your studio or in that platform’s settings.'],
    ['Rules', 'No illegal content, scams, harassment, hateful conduct, sexual content involving minors, or content that breaks others’ rights. We may hide content, end a show, pause Backstage or close an account that breaks these rules.'],
    ['Changes and availability', 'We update Shadow Live and these terms as the service grows. We’ll post the new date here; using Shadow Live after a change means you accept it. The service is provided as is, and we may change or stop features.'],
    ['Liability', `To the extent the law allows, ${COMPANY} is not liable for indirect losses, for token price changes, or for losses from blockchain networks, wallets or connected platforms we don’t control.`],
    ['Contact', 'Questions about these terms: legal@diamondz.one'],
  ],
}

export const Route = createFileRoute('/terms')({
  head: () => ({ meta: [{ title: 'Terms of Service · Shadow Live' }] }),
  component: () => <LegalPage doc={TERMS} />,
})
