import { createServerFn } from '@tanstack/react-start'

/** The signed-in creator's channel, when its coin is live. */
async function myLiveCoin() {
  const { readSession } = await import('./session.server')
  const me = await readSession()
  if (!me) throw new Error('Sign in first.')
  const { db } = await import('#/db/client')
  const s = await import('#/db/schema')
  const { eq } = await import('drizzle-orm')
  const [c] = await db().select().from(s.channels).where(eq(s.channels.ownerId, me.id)).limit(1)
  if (!c || c.coinStatus !== 'live' || !c.coinCurve || !c.coinPair) return { me, c: null }
  return { me, c }
}

export type MyPay = import('./coin.server').CreatorPay & { myWallet: string }

/** Where the creator's pay is: on the curve, in the vault, and which wallet the vault pays. */
export const getCreatorPay = createServerFn({ method: 'GET' }).handler(async (): Promise<MyPay | null> => {
  const { me, c } = await myLiveCoin()
  if (!c) return null
  const { readPay, readCoin, payAccountOf, isChainKey, isPairKey } = await import('./coin.server')
  const chain = isChainKey(c.coinChain) ? c.coinChain : 'base'
  if (!isPairKey(c.coinPair)) return null
  const coin = await readCoin(chain, c.coinCurve as `0x${string}`, c.coinPair)
  const pay = await readPay(chain, c.coinCurve as `0x${string}`, c.coinPair, coin.token as `0x${string}`, payAccountOf(me.id), coin.quote.usd)
  return { ...pay, myWallet: me.wallet }
})

/**
 * A fresh attestor signature tying the creator's pay account to the wallet they signed in with, for their coin's
 * chain. The creator sends link() from that wallet; the vault pays it after a 1-day delay.
 */
export const getLinkSignature = createServerFn({ method: 'POST' }).handler(async () => {
  const { me, c } = await myLiveCoin()
  if (!c) throw new Error('Launch your coin first.')
  const { requestLinks, payAccountOf, CHAINS, isChainKey, chainClient, VAULT_ABI } = await import('./coin.server')
  const chain = isChainKey(c.coinChain) ? c.coinChain : 'base'
  const account = payAccountOf(me.id)

  // Already linked on chain: nothing to sign, and no call to the launch API.
  const [linked] = (await chainClient(chain).readContract({ address: CHAINS[chain].payVault, abi: VAULT_ABI, functionName: 'links', args: [account] })) as readonly [string, bigint]
  if (linked && !/^0x0{40}$/i.test(linked)) throw new Error('Your account is already linked.')

  // One signing request per channel per 30 s (claimed atomically, so parallel calls can't slip through).
  const { db } = await import('#/db/client')
  const s = await import('#/db/schema')
  const { and, eq, isNull, lt, or } = await import('drizzle-orm')
  const claimed = await db()
    .update(s.channels)
    .set({ payLinkRequestedAt: new Date() })
    .where(and(eq(s.channels.id, c.id), or(isNull(s.channels.payLinkRequestedAt), lt(s.channels.payLinkRequestedAt, new Date(Date.now() - 30_000)))))
    .returning({ id: s.channels.id })
  if (claimed.length === 0) throw new Error('Give it 30 seconds before trying again.')

  const r = await requestLinks(me.id, me.wallet)
  if (!r?.chains) throw new Error(r?.error ?? 'Linking is paused for a moment. Try again soon.')
  // Never trust a key the API sends back for a different user.
  if (r.account.toLowerCase() !== account.toLowerCase()) throw new Error('Linking is paused for a moment. Try again soon.')
  const one = r.chains.find((x) => x.chainId === CHAINS[chain].id)
  if (!one) throw new Error('Linking is paused for a moment. Try again soon.')
  return { account, wallet: me.wallet, entry: one }
})
