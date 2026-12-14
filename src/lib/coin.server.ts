import { env } from 'cloudflare:workers'
import { createPublicClient, defineChain, encodeAbiParameters, formatUnits, http, keccak256, parseAbi, type Address, type Hex } from 'viem'
import { arbitrum, base } from 'viem/chains'
import { CHAINS, MULTICALL3, pairOf, type ChainKey } from './chains'

/**
 * Channel coins live on Base (default), Arbitrum or Robinhood Chain, launched by the Doggy Diamondz Launch social
 * factories. Shadow Live never holds a key that can launch: it asks the launch API (on the VM that holds the launch
 * bot key) with a signed request.
 */

export { CHAINS, isChainKey, type ChainKey } from './chains'
export type PairKey = 'dollars' | 'eth' | 'gold'
export const isPairKey = (v: unknown): v is PairKey => v === 'dollars' || v === 'eth' || v === 'gold'

const launchApi = () => (env.LAUNCH_API_URL ?? 'https://launchpad-api.diamondz.one').replace(/\/$/, '')

async function hmacHex(secret: string, msg: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(msg))
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export type LaunchAnswer = { status: 'sent' | 'launching' | 'launched' | 'rejected' | 'failed' | 'unavailable' | 'unknown'; tx?: string; curve?: string; token?: string; reason?: string; chainId?: number }

/** Signed call to the launch API: x-sl-sig = HMAC(secret, `${ts}.${METHOD}.${path}.${body}`). */
async function partner<T = LaunchAnswer>(method: 'GET' | 'POST', path: string, body = ''): Promise<T> {
  // The preview never launches real coins, links wallets or sends gas (owner 12-14): those happen on shadowtv.diamondz.one.
  if (env.PREVIEW === '1') throw new Error(PREVIEW_NO_MONEY)
  const secret = env.SL_PARTNER_SECRET
  if (!secret) throw new Error('SL_PARTNER_SECRET is not set')
  const ts = String(Date.now())
  const res = await fetch(launchApi() + path, {
    method,
    headers: { 'content-type': 'text/plain', 'x-sl-ts': ts, 'x-sl-sig': await hmacHex(secret, `${ts}.${method}.${path}.${body}`) },
    body: method === 'POST' ? body : undefined,
  })
  const json = (await res.json().catch(() => null)) as T | null
  if (!json) throw new Error(`launch API answered ${res.status}`)
  return json
}

export function requestLaunch(p: { requestId: string; userId: string; name: string; symbol: string; pair: PairKey; chainId: number; description: string; channelUrl: string }) {
  return partner('POST', '/api/partner/shadowlive/launch', JSON.stringify(p))
}

export function launchStatus(requestId: string) {
  return partner('GET', `/api/partner/shadowlive/launch/${requestId}`)
}

// ---------- Reading a coin ----------

export const CURVE_ABI = parseAbi([
  'function token() view returns (address)',
  'function quote() view returns (address)',
  'function spotPrice() view returns (uint256)',
  'function realQuoteReserve() view returns (uint256)',
  'function migrationReserve() view returns (uint256)',
  'function tokensSold() view returns (uint256)',
  'function migrated() view returns (bool)',
  'function deadline() view returns (uint256)',
  'function creatorFees() view returns (uint256)',
  'function creatorPot() view returns (uint256)',
  'function refundOpen() view returns (bool)',
  'function creatorFeeBps() view returns (uint256)',
  'function protocolFeeBps() view returns (uint256)',
  'function sdmFeeBps() view returns (uint256)',
  'function earlyFeeBps() view returns (uint256)',
  'function launchFeeOwed() view returns (uint256)',
  'function quoteBuy(uint256 quoteIn) view returns (uint256)',
  'function buy(uint256 quoteIn, uint256 minTokensOut) returns (uint256)',
])
export const ERC20_ABI = parseAbi([
  'function balanceOf(address) view returns (uint256)',
  'function approve(address, uint256) returns (bool)',
  'function allowance(address, address) view returns (uint256)',
])
const FACTORY_ABI = parseAbi(['function usdToQuoteNorm(address quote, uint256 usd) view returns (uint256)'])

const robinhood = defineChain({
  id: 4663,
  name: 'Robinhood Chain',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: [CHAINS.robinhood.publicRpc] } },
  contracts: { multicall3: { address: MULTICALL3 } },
})
const VIEM_CHAIN = { base, arbitrum, robinhood } as const
/** Alchemy (or other) RPC per chain from secrets; the public RPC otherwise. */
const rpcOf = (k: ChainKey) => ({ base: env.BASE_RPC_URL, arbitrum: env.ARB_RPC_URL, robinhood: env.RH_RPC_URL })[k] || CHAINS[k].publicRpc

const makeClient = (k: ChainKey) => createPublicClient({ chain: VIEM_CHAIN[k], transport: http(rpcOf(k), { timeout: 8000 }) })
const clients = new Map<ChainKey, ReturnType<typeof makeClient>>()
export function chainClient(k: ChainKey) {
  let c = clients.get(k)
  if (!c) clients.set(k, (c = makeClient(k)))
  return c
}

export type CoinState = {
  chain: ChainKey
  chainId: number
  chainName: string
  curve: string
  token: string
  pair: PairKey
  quote: { symbol: string; address: string; decimals: number; usd: number }
  priceUsd: number
  /** Money in the curve, in dollars, and what it needs to graduate to Uniswap v4. */
  raisedUsd: number
  graduationUsd: number
  graduated: boolean
  /** When the 7-day window ends. If it hasn't graduated by then, holders can take a refund. */
  deadline: string
  refundOpen: boolean
  /** Creator pay so far (after the $5 launch fee), in dollars. Paid out after graduation and the pay delay. */
  creatorEarnedUsd: number
  /** Creator's cut of every curve trade, in basis points. */
  creatorFeeBps: number
  /** Every fee on a buy right now (creator + Doggy Diamondz + SDM, plus the early fee in a coin's first minute). */
  buyFeeBps: number
  earlyFeeBps: number
  /** Launch fee still owed, in dollars: the creator's first fees pay it off before they count as pay. */
  launchFeeLeftUsd: number
  /** The pair's price feed is stale: dollar figures for non-dollar pairs are unknown, and buys are paused. */
  priceStale: boolean
}

/** Live numbers for a channel coin. One multicall. */
export async function readCoin(chain: ChainKey, curve: Address, pair: PairKey): Promise<CoinState> {
  const c = chainClient(chain)
  const q = pairOf(chain, pair)
  if (!q) throw new Error(`no ${pair} pair on ${chain}`)
  const call = (functionName: string) => ({ address: curve, abi: CURVE_ABI, functionName }) as const
  const r = await c.multicall({
    allowFailure: false,
    contracts: [
      call('token'),
      call('spotPrice'),
      call('realQuoteReserve'),
      call('migrationReserve'),
      call('migrated'),
      call('deadline'),
      call('creatorFees'),
      call('creatorPot'),
      call('refundOpen'),
      call('creatorFeeBps'),
      call('protocolFeeBps'),
      call('sdmFeeBps'),
      call('earlyFeeBps'),
      call('launchFeeOwed'),
    ] as any,
  })
  const [token, spot, reserve, migration, migrated, deadline, fees, pot, refund, creatorBps, protocolBps, sdmBps, earlyBps, feeOwed] = r as [
    Address, bigint, bigint, bigint, boolean, bigint, bigint, bigint, boolean, bigint, bigint, bigint, bigint, bigint,
  ]
  // The pair's dollar price from the factory's oracle. It reverts while the price feed is stale: then a dollar pair
  // counts as $1 and anything else as unpriced, instead of the whole coin failing to load.
  const perDollar = (await c
    .readContract({ address: CHAINS[chain].factory, abi: FACTORY_ABI, functionName: 'usdToQuoteNorm', args: [q.address, 10n ** 18n] })
    .catch(() => null)) as bigint | null
  // perDollar = quote (18dp) worth $1, so one quote unit is worth 1 / perDollar dollars.
  const quoteUsd = perDollar && perDollar > 0n ? 1e18 / Number(perDollar) : pair === 'dollars' ? 1 : 0
  const native = (v: bigint) => Number(formatUnits(v, q.decimals))
  const norm = (v: bigint) => Number(formatUnits(v, 18))
  return {
    chain,
    chainId: CHAINS[chain].id,
    chainName: CHAINS[chain].name,
    curve,
    token,
    pair,
    quote: { symbol: q.symbol, address: q.address, decimals: q.decimals, usd: quoteUsd },
    priceUsd: norm(spot) * quoteUsd,
    // At graduation the curve empties into the pool, so a graduated coin counts as fully raised.
    raisedUsd: migrated ? norm(migration) * quoteUsd : native(reserve) * quoteUsd,
    graduationUsd: norm(migration) * quoteUsd,
    graduated: migrated,
    deadline: new Date(Number(deadline) * 1000).toISOString(),
    refundOpen: refund,
    creatorEarnedUsd: native(migrated ? pot : fees) * quoteUsd,
    creatorFeeBps: Number(creatorBps),
    buyFeeBps: Number(creatorBps + protocolBps + sdmBps + earlyBps),
    earlyFeeBps: Number(earlyBps),
    launchFeeLeftUsd: native(feeOwed) * quoteUsd,
    priceStale: perDollar == null,
  }
}

/** Dollar value of a wallet's coin holding. */
export async function holdingUsd(chain: ChainKey, token: Address, wallet: Address, priceUsd: number) {
  const bal = (await chainClient(chain).readContract({ address: token, abi: ERC20_ABI, functionName: 'balanceOf', args: [wallet] })) as bigint
  const tokens = Number(formatUnits(bal, 18))
  return { tokens, usd: tokens * priceUsd }
}

// ---------- Creator pay ----------

/** The creator's CreatorPayVault account: keccak256(abi.encode("shadowlive", <user id>)), the key the launch set. */
export const payAccountOf = (userId: string): Hex =>
  keccak256(encodeAbiParameters([{ type: 'string' }, { type: 'string' }], ['shadowlive', userId]))

export type LinkSignature =
  | { chainId: number; chain: string; vault: string; status: 'linked' | 'linked-elsewhere'; linkedWallet: string; claimableAt: number }
  | { chainId: number; chain: string; vault: string; status: 'ready'; deadline: number; sig: Hex }
  | { chainId: number; chain: string; vault: string; status: 'unavailable' }

/** The attestor's signatures tying this user's pay account to `wallet` (their signed-in wallet), per chain. */
export function requestLinks(userId: string, wallet: string) {
  return partner<{ account: Hex; wallet: string; chains: LinkSignature[]; error?: string }>(
    'POST',
    '/api/partner/shadowlive/link',
    JSON.stringify({ userId, wallet }),
  )
}

export const VAULT_ABI = parseAbi([
  'function links(bytes32) view returns (address wallet, uint64 claimableAt)',
  'function balanceOf(bytes32, address) view returns (uint256)',
  'function pendingSince(bytes32, address) view returns (uint256)',
  'function link(bytes32 account, address wallet, uint256 deadline, bytes sig)',
  'function claim(bytes32[] accounts, address[] tokens) returns (uint256)',
])
const PAY_CURVE_ABI = parseAbi([
  'function migrated() view returns (bool)',
  'function graduatedAt() view returns (uint256)',
  'function payDelay() view returns (uint256)',
  'function paidToVault() view returns (bool)',
  'function creatorPot() view returns (uint256)',
  'function creatorFees() view returns (uint256)',
  'function payCreatorsToVault() returns (uint256)',
  'function graduator() view returns (address)',
])
const GRADUATOR_ABI = parseAbi([
  'function keyFor(address token, address quote) view returns ((address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks))',
])
export const HOOK_ABI = parseAbi([
  'function accrued(bytes32 id, address currency) view returns (uint256)',
  'function distribute((address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks) key)',
])
/** The creator's share of the hook's 1% fee (CREATOR_BPS / BPS on every live hook). */
const HOOK_CREATOR_SHARE = 5_000n
export type PoolKey = { currency0: Address; currency1: Address; fee: number; tickSpacing: number; hooks: Address }

export type CreatorPay = {
  chain: ChainKey
  chainId: number
  chainName: string
  vault: string
  account: Hex
  curve: string
  quote: { symbol: string; address: string; decimals: number }
  /** Who the vault pays. Null until the creator links a wallet. */
  link: { wallet: string; claimableAt: string } | null
  /** Pay sitting in the vault for this account, ready to claim once the link is past its 1-day delay. */
  heldRaw: string
  heldUsd: number
  /** When unlinked held pay can be swept to the SDM buyback (90 days after its last payment). Null when nothing is held. */
  sweepableAt: string | null
  /** Pay still on the curve: before graduation it builds up; after, it moves to the vault once payReadyAt passes. */
  onCurveUsd: number
  graduated: boolean
  payReadyAt: string | null
  paidToVault: boolean
  /** The coin itself: Uniswap trading fees are paid partly in it, so the vault can hold some. */
  token: { address: string; decimals: number }
  heldTokenRaw: string
  /**
   * After graduation: the creator's half of the 1% Uniswap v4 fee waiting in the hook, in each of the pool's two
   * currencies. `distribute(key)` moves it into the vault (and the rest to the treasury and SDM buyback).
   */
  hookFees: { key: PoolKey; quoteRaw: string; quoteUsd: number; tokenRaw: string } | null
  /** The chain's latest block time: the contracts' clock, used for every "is it time yet" check. */
  chainNow: string
}

export async function readPay(chain: ChainKey, curve: Address, pair: PairKey, token: Address, account: Hex, quoteUsd: number): Promise<CreatorPay> {
  const c = chainClient(chain)
  const q = pairOf(chain, pair)
  if (!q) throw new Error(`no ${pair} pair on ${chain}`)
  const vault = CHAINS[chain].payVault
  const r = (await c.multicall({
    allowFailure: false,
    contracts: [
      { address: vault, abi: VAULT_ABI, functionName: 'links', args: [account] },
      { address: vault, abi: VAULT_ABI, functionName: 'balanceOf', args: [account, q.address] },
      { address: vault, abi: VAULT_ABI, functionName: 'pendingSince', args: [account, q.address] },
      { address: curve, abi: PAY_CURVE_ABI, functionName: 'migrated' },
      { address: curve, abi: PAY_CURVE_ABI, functionName: 'graduatedAt' },
      { address: curve, abi: PAY_CURVE_ABI, functionName: 'payDelay' },
      { address: curve, abi: PAY_CURVE_ABI, functionName: 'paidToVault' },
      { address: curve, abi: PAY_CURVE_ABI, functionName: 'creatorPot' },
      { address: curve, abi: PAY_CURVE_ABI, functionName: 'creatorFees' },
      { address: vault, abi: VAULT_ABI, functionName: 'balanceOf', args: [account, token] },
      { address: vault, abi: VAULT_ABI, functionName: 'pendingSince', args: [account, token] },
      { address: curve, abi: PAY_CURVE_ABI, functionName: 'graduator' },
    ] as any,
  })) as unknown[]
  const block = await c.getBlock()
  const [link, held, since, migrated, gradAt, delay, paid, pot, fees, heldTok, sinceTok, graduator] = r as [
    readonly [Address, bigint], bigint, bigint, boolean, bigint, bigint, boolean, bigint, bigint, bigint, bigint, Address,
  ]

  // Uniswap v4 trading fees waiting in the hook (graduated coins only).
  let hookFees: CreatorPay['hookFees'] = null
  if (migrated && !/^0x0{40}$/i.test(graduator)) {
    const key = (await c.readContract({ address: graduator, abi: GRADUATOR_ABI, functionName: 'keyFor', args: [token, q.address] })) as PoolKey
    const id = keccak256(
      encodeAbiParameters(
        [{ type: 'address' }, { type: 'address' }, { type: 'uint24' }, { type: 'int24' }, { type: 'address' }],
        [key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks],
      ),
    )
    const [aQuote, aToken] = (await c.multicall({
      allowFailure: false,
      contracts: [
        { address: key.hooks, abi: HOOK_ABI, functionName: 'accrued', args: [id, q.address] },
        { address: key.hooks, abi: HOOK_ABI, functionName: 'accrued', args: [id, token] },
      ] as any,
    })) as [bigint, bigint]
    const myQuote = (aQuote * HOOK_CREATOR_SHARE) / 10_000n
    const myToken = (aToken * HOOK_CREATOR_SHARE) / 10_000n
    hookFees = {
      key: { currency0: key.currency0, currency1: key.currency1, fee: Number(key.fee), tickSpacing: Number(key.tickSpacing), hooks: key.hooks },
      quoteRaw: myQuote.toString(),
      quoteUsd: Number(formatUnits(myQuote, q.decimals)) * quoteUsd,
      tokenRaw: myToken.toString(),
    }
  }
  // Unlinked pay can be swept 90 days after its last payment, per token: show the earliest.
  const sinces = [held > 0n ? since : 0n, heldTok > 0n ? sinceTok : 0n].filter((x) => x > 0n)
  const firstSince = sinces.length ? sinces.reduce((a, b) => (a < b ? a : b)) : 0n
  const native = (v: bigint) => Number(formatUnits(v, q.decimals))
  const zero = '0x0000000000000000000000000000000000000000'
  return {
    chain,
    chainId: CHAINS[chain].id,
    chainName: CHAINS[chain].name,
    vault,
    account,
    curve,
    quote: { symbol: q.symbol, address: q.address, decimals: q.decimals },
    link: link[0] && link[0] !== zero ? { wallet: link[0], claimableAt: new Date(Number(link[1]) * 1000).toISOString() } : null,
    heldRaw: held.toString(),
    heldUsd: native(held) * quoteUsd,
    sweepableAt: firstSince > 0n ? new Date((Number(firstSince) + 90 * 86_400) * 1000).toISOString() : null,
    onCurveUsd: paid ? 0 : native(migrated ? pot : fees) * quoteUsd,
    graduated: migrated,
    payReadyAt: migrated ? new Date((Number(gradAt) + Number(delay)) * 1000).toISOString() : null,
    paidToVault: paid,
    token: { address: token, decimals: 18 },
    heldTokenRaw: heldTok.toString(),
    hookFees,
    chainNow: new Date(Number(block.timestamp) * 1000).toISOString(),
  }
}

// ---------- Gas top-ups ----------

export type GasAnswer = { status: 'enough' | 'sent' | 'limit' | 'paused'; tx?: string; error?: string }

/** Asks the launch API's drip wallet for a little gas for `wallet` on `chainId` (it checks the balance and limits). */
export function requestGas(userId: string, wallet: string, chainId: number) {
  return partner<GasAnswer>('POST', '/api/partner/shadowlive/gas', JSON.stringify({ userId, wallet, chainId }))
}

export const PREVIEW_NO_MONEY = 'This is the preview: coins launch on shadowtv.diamondz.one.'
