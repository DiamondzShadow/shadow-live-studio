import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

/**
 * A little gas for the signed-in wallet on a chain, before a buy, a pay link or a claim. Wallets made by signing in
 * with X, email or Google start with no ETH. The launch API only sends gas to a nearly empty wallet, once per person
 * per chain per day; the answer says whether it did.
 */
export const topUpGas = createServerFn({ method: 'POST' })
  .validator((d: unknown) => z.object({ chain: z.enum(['base', 'arbitrum', 'robinhood']) }).parse(d))
  .handler(async ({ data }) => {
    const { readSession } = await import('./session.server')
    const me = await readSession()
    if (!me) throw new Error('Sign in first.')
    const { requestGas, CHAINS } = await import('./coin.server')
    const a = await requestGas(me.id, me.wallet, CHAINS[data.chain].id).catch(() => null)
    return { status: a?.status ?? 'paused' } as { status: 'enough' | 'sent' | 'limit' | 'paused' }
  })
