import { createFileRoute } from '@tanstack/react-router'
import { COMPANY, LegalPage, type LegalDoc } from '#/components/Legal'

const PRIVACY: LegalDoc = {
  title: 'Privacy Policy',
  lede: 'What Shadow Live collects, why, and how you stay in control of it.',
  sections: [
    ['Who we are', `Shadow Live (shadowtv.diamondz.one) is run by ${COMPANY}. This policy explains how we handle information when you use Shadow Live.`],
    ['What we collect', 'Your wallet address; the handle, name and photo you choose; channels you follow; shows, chat messages and posts you create; and basic device and log information our hosting provider records to keep the service running.'],
    ['Connected platforms', 'When you connect Kick, Twitch or TikTok, we receive the access you approve: your account name, and the stream key or posting permission needed to send your show. We store these encrypted, use them only to do what you asked, and delete them when you disconnect.'],
    ['What is public', 'Your channel page, handle, shows and wall posts are public. Coin purchases and other blockchain transactions are public by nature. Backstage chat is visible to the people inside that moment.'],
    ['How we use it', 'To run your account, stream and record shows, show who is live, check Backstage access, pay creators, keep Shadow Live safe, and answer you. We don’t sell your information.'],
    ['Who we share with', 'Service providers that run Shadow Live for us (hosting, video, database), the platforms you connect on your instruction, and authorities when the law requires it.'],
    ['Keeping and deleting', 'We keep information while your account is active and as needed to run the service and meet legal duties. Ask us to delete your account and we’ll remove your profile, content and connected-platform data, except what’s on a blockchain, which no one can erase.'],
    ['Your choices', 'Edit your profile, disconnect platforms, or ask for a copy or deletion of your information at any time.'],
    ['Children', 'Shadow Live is for people 18 and older. We don’t knowingly collect information from children.'],
    ['Contact', 'Privacy questions and requests: privacy@diamondz.one'],
  ],
}

export const Route = createFileRoute('/privacy')({
  head: () => ({ meta: [{ title: 'Privacy Policy · Shadow Live' }] }),
  component: () => <LegalPage doc={PRIVACY} />,
})
