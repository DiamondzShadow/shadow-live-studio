import { ClientOnly, useRouter } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { defineChain, getContract, prepareContractCall, readContract, sendAndConfirmTransaction, toUnits } from 'thirdweb'
import { arbitrum, base } from 'thirdweb/chains'
import { useActiveAccount, useActiveWalletChain, useSwitchActiveWalletChain } from 'thirdweb/react'
import { getStudioCoin, launchCoin, type ChannelCoin, type StudioCoin } from '#/lib/coin.functions'
import { getCreatorPay, getLinkSignature, type MyPay } from '#/lib/pay.functions'
import { topUpGas } from '#/lib/gas.functions'
import { CHAINS, CHAIN_KEYS, type ChainKey } from '#/lib/chains'
import { thirdwebClient } from '#/lib/thirdweb'
import { SignIn } from './SignIn'
import { Kicker, formatUsd } from './ui'

/** thirdweb chain per coin chain. VITE_*_RPC point at local forks in tests only. */
const THIRDWEB_CHAIN = {
  base: import.meta.env.VITE_BASE_RPC ? defineChain({ id: 8453, rpc: import.meta.env.VITE_BASE_RPC }) : base,
  arbitrum: import.meta.env.VITE_ARB_RPC ? defineChain({ id: 42161, rpc: import.meta.env.VITE_ARB_RPC }) : arbitrum,
  robinhood: defineChain({
    id: 4663,
    name: 'Robinhood Chain',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpc: import.meta.env.VITE_RH_RPC || CHAINS.robinhood.publicRpc,
    blockExplorers: [{ name: 'Blockscout', url: CHAINS.robinhood.explorer }],
  }),
} as const

/** One line on each chain, shown under its name in the picker. */
const CHAIN_SUB: Record<ChainKey, string> = { base: 'Default · gold too', arbitrum: 'Dollars or ETH', robinhood: 'Dollars or ETH' }
type PairKey = 'dollars' | 'eth' | 'gold'
const DOORS = [5, 10, 25, 50] as const
const BUYS = [5, 10, 25, 50] as const

const money = (n: number) =>
  n >= 1000 ? `$${Math.round(n).toLocaleString('en-US')}` : n >= 1 ? `$${n.toFixed(2)}` : n > 0 ? `$${n.toPrecision(2)}` : '$0'

/** Tiny prices read better as "$0.0₅32": the subscript counts the zeros after the point. */
function price(n: number) {
  if (!(n > 0)) return '$0'
  if (n >= 0.01) return money(n)
  const zeros = Math.floor(-Math.log10(n))
  const digits = Math.round(n * 10 ** (zeros + 2))
  const sub = String(zeros - 1)
    .split('')
    .map((d) => '₀₁₂₃₄₅₆₇₈₉'[Number(d)])
    .join('')
  return `$0.0${sub}${digits}`
}

function daysLeft(iso: string) {
  const ms = new Date(iso).getTime() - Date.now()
  if (ms <= 0) return 'closed'
  const h = Math.floor(ms / 3_600_000)
  return h >= 48 ? `${Math.floor(h / 24)} days left` : h >= 1 ? `${h} hours left` : `${Math.max(1, Math.floor(ms / 60_000))} min left`
}

/**
 * Wallets made by signing in with X, email or Google start with no ETH. Before a transaction, ask for a little gas
 * on the coin's chain; the server only sends it to a nearly empty wallet, once per person per chain per day.
 */
async function ensureGas(chain: ChainKey, chainName: string, setBusy: (s: string | null) => void) {
  setBusy(`Checking gas on ${chainName}…`)
  const r = await topUpGas({ data: { chain } }).catch(() => null)
  if (r?.status === 'sent') setBusy(`Added a little gas on ${chainName}…`)
}
const NO_GAS = /insufficient funds|gas required exceeds|exceeds balance/i
const noGasText = (chainName: string) =>
  `This wallet needs a little ETH on ${chainName} for gas. We top up empty wallets once a day; add a few cents of ETH to go now.`

const scan = (chain: ChainKey, tx: string) => `${CHAINS[chain].explorer}/tx/${tx}`
const tokenPage = (chainId: number, curve: string) => `https://dex.diamondz.one/launch/${chainId}/${curve}`

// ---------------------------------------------------------------------------------------------------------------
// Studio: launch the coin, then watch it

export function StudioCoinPanel({ initial, channelName }: { initial: StudioCoin; channelName: string }) {
  const [coin, setCoin] = useState(initial)

  // While a launch is in flight, ask every 3 s.
  useEffect(() => {
    if (coin.status !== 'launching') return
    const t = setInterval(async () => {
      const c = await getStudioCoin().catch(() => null)
      if (c) setCoin(c)
    }, 3000)
    return () => clearInterval(t)
  }, [coin.status])

  if (coin.status === 'live' && coin.state) return <CoinDesk coin={coin} />
  if (coin.status === 'live') return <p className="body">Your coin is live. Its numbers are loading; refresh in a moment.</p>
  if (coin.status === 'launching')
    return (
      <section className="coin-panel" aria-live="polite">
        <Kicker tone="accent">Your coin · ${coin.ticker}</Kicker>
        <p className="italic coin-big">Launching on {CHAINS[coin.chain].name}…</p>
        <p className="body">This takes a few seconds. You can keep this page open or come back later.</p>
        {coin.tx && (
          <a className="link" href={scan(coin.chain, coin.tx)} target="_blank" rel="noreferrer">
            See the transaction →
          </a>
        )}
      </section>
    )
  return <LaunchForm channelName={channelName} failed={coin.status === 'failed' ? coin : null} onDone={setCoin} />
}

function LaunchForm({ channelName, failed, onDone }: { channelName: string; failed: StudioCoin | null; onDone: (c: StudioCoin) => void }) {
  // Suggested ticker: the last word's letters ("Kai Rivers" → RIVERS), else all the name's letters. Tickers start with a letter.
  const words = channelName.split(/\s+/).map((w) => w.replace(/[^A-Za-z]/g, '')).filter(Boolean)
  const lastWord = words[words.length - 1] ?? ''
  const suggestedTicker = (lastWord.length >= 2 ? lastWord : words.join('')).toUpperCase().slice(0, 6)
  const [name, setName] = useState(failed?.name ?? channelName.replace(/[^A-Za-z0-9 '&-]/g, '').slice(0, 32))
  const [symbol, setSymbol] = useState(failed?.ticker ?? suggestedTicker)
  const [chainKey, setChainKey] = useState<ChainKey>(failed?.chain ?? 'base')
  const [pair, setPair] = useState<PairKey>((failed?.pair as PairKey) ?? 'dollars')
  const pairs = Object.entries(CHAINS[chainKey].pairs) as [PairKey, { label: string; sub: string }][]
  const pickChain = (k: ChainKey) => {
    setChainKey(k)
    if (!CHAINS[k].pairs[pair]) setPair('dollars') // gold is Base only
  }
  const [door, setDoor] = useState<(typeof DOORS)[number]>(Number(failed?.doorUsd ?? 10) as 10)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(failed?.error ?? null)
  const tick = symbol.replace(/^\$/, '').toUpperCase()

  return (
    <form
      className="coin-panel"
      onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        setErr(null)
        try {
          const c = await launchCoin({ data: { name, symbol: tick, chain: chainKey, pair, doorUsd: door } })
          onDone(c)
          if (c.status === 'failed') setErr(c.error)
        } catch (e) {
          setErr(e instanceof Error ? e.message.replace(/^.*?:\s*/, '') : 'Try again.')
        } finally {
          setBusy(false)
        }
      }}
    >
      <Kicker tone="accent">Your channel coin</Kicker>
      <p className="italic coin-big">Your fans already show up. Now they can own a piece of the show.</p>
      <p className="body">
        One coin for your channel. Fans who hold it get into Backstage, and you earn on every trade. Nothing to pay today.
      </p>

      <Step n="01" title="Name it" />
      <div className="coin-row">
        <label className="coin-field">
          <span className="label mute">Coin name</span>
          <input className="field" value={name} onChange={(e) => setName(e.target.value)} maxLength={32} required />
        </label>
        <label className="coin-field coin-ticker">
          <span className="label mute">Ticker</span>
          <input
            className="field"
            value={tick ? `$${tick}` : ''}
            onChange={(e) => setSymbol(e.target.value.replace(/[^A-Za-z0-9]/g, '').slice(0, 10))}
            placeholder="$KAI"
            required
          />
        </label>
      </div>

      <Step n="02" title="Where it lives" />
      <div className="coin-choices" role="radiogroup" aria-label="Chain">
        {CHAIN_KEYS.map((k) => (
          <button key={k} type="button" role="radio" aria-checked={chainKey === k} className={`choice${chainKey === k ? ' on' : ''}`} onClick={() => pickChain(k)}>
            <span className="italic">{CHAINS[k].name}</span>
            <span className="label mute">{CHAIN_SUB[k]}</span>
          </button>
        ))}
      </div>
      <p className="body small">Fans buy with money on {CHAINS[chainKey].name}. Pick where most of your fans already hold.</p>

      <Step n="03" title="Back it with" />
      <div className="coin-choices" role="radiogroup" aria-label="What backs the coin">
        {pairs.map(([key, p]) => (
          <button key={key} type="button" role="radio" aria-checked={pair === key} className={`choice${pair === key ? ' on' : ''}`} onClick={() => setPair(key)}>
            <span className="italic">{p.label}</span>
            <span className="label mute">{p.sub}</span>
          </button>
        ))}
      </div>

      <Step n="04" title="Set your Backstage door" />
      <div className="coin-amounts" role="radiogroup" aria-label="Backstage door">
        {DOORS.map((d) => (
          <button key={d} type="button" role="radio" aria-checked={door === d} className={`amount num${door === d ? ' on' : ''}`} onClick={() => setDoor(d)}>
            ${d}
          </button>
        ))}
      </div>
      <p className="body small">
        Fans holding ${door} or more of {tick ? `$${tick}` : 'your coin'} get in. The bar follows the price, so it stays ${door}.
      </p>

      <Kicker>What you earn</Kicker>
      <div className="coin-earn">
        <div>
          <div className="num stat-num">0.4%</div>
          <div className="label mute">of every trade</div>
          <p className="body small">From the first buy, while it raises its first $10,000.</p>
        </div>
        <div>
          <div className="num stat-num">0.5%</div>
          <div className="label mute">after it graduates</div>
          <p className="body small">At $10,000 raised it moves to its full market on Uniswap, and your cut goes up.</p>
        </div>
      </div>
      <p className="body small">
        Your pay is held for your Shadow Live account and opens 30 days after the coin graduates. If it doesn't raise $10,000
        within 7 days, buyers can take their money back.
      </p>

      {err && (
        <p className="label live" role="alert">
          {err}
        </p>
      )}
      <button type="submit" className="cta" disabled={busy || name.trim().length < 2 || tick.length < 2}>
        <span className="display">{busy ? 'Launching…' : `Launch ${tick ? `$${tick}` : 'my coin'} on ${CHAINS[chainKey].name}`}</span>
        <span className="label">Nothing to pay today</span>
      </button>
      <p className="body small mute-text">The $5 launch fee comes out of your first earnings.</p>
    </form>
  )
}

function Step({ n, title }: { n: string; title: string }) {
  return (
    <div className="coin-step">
      <span className="num accent">{n}</span>
      <span className="display">{title}</span>
    </div>
  )
}

/** S8: the creator's live coin. */
function CoinDesk({ coin }: { coin: StudioCoin }) {
  const st = coin.state!
  const pct = Math.min(100, (st.raisedUsd / Math.max(1, st.graduationUsd)) * 100)
  return (
    <section className="coin-panel">
      <Kicker tone="accent">
        Your coin · ${coin.ticker} · {st.graduated ? 'graduated' : daysLeft(st.deadline)}
      </Kicker>
      <div className="coin-stats">
        <Stat value={money(st.creatorEarnedUsd)} label="Earned so far" />
        <Stat value={price(st.priceUsd)} label="Price" />
        <Stat value={formatUsd(coin.doorUsd)} label="Backstage door" />
      </div>
      {st.launchFeeLeftUsd > 0.005 && (
        <p className="body small">
          Your first $5 of pay covers the launch fee. {money(st.launchFeeLeftUsd)} to go, then every trade pays you.
        </p>
      )}
      <Kicker>{st.graduated ? 'Graduated' : 'Next goal · graduate'}</Kicker>
      <div className="coin-goal">
        <span className="num accent coin-goal-num">{money(st.raisedUsd)}</span>
        <span className="label mute">/ {money(st.graduationUsd)} raised</span>
      </div>
      <div className="meter">
        <span style={{ width: `${pct}%` }} />
      </div>
      <p className="body small">
        {st.graduated
          ? 'It trades on Uniswap now. You earn 0.5% of every trade there.'
          : st.refundOpen
            ? 'The 7-day window closed before graduation. Holders can take their money back from the coin page.'
            : `At ${money(st.graduationUsd)} raised, $${coin.ticker} moves to its full market and your cut goes up to 0.5%.`}
      </p>
      <p className="body small">
        <a className="link" href={tokenPage(st.chainId, st.curve)} target="_blank" rel="noreferrer">
          ${coin.ticker} on Doggy Diamondz →
        </a>
      </p>
      <ClientOnly fallback={null}>
        <CreatorPayPanel ticker={coin.ticker} />
      </ClientOnly>
    </section>
  )
}

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

/**
 * The creator's pay: what is building up on the curve, what sits in the CreatorPayVault for their account, and the
 * wallet the vault pays. Link, move and claim are transactions from the creator's own wallet on the coin's chain.
 */
function CreatorPayPanel({ ticker }: { ticker: string | null }) {
  const [pay, setPay] = useState<MyPay | null | undefined>(undefined)
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ tone: 'live' | 'accent'; text: string } | null>(null)
  const account = useActiveAccount()
  const walletChain = useActiveWalletChain()
  const switchChain = useSwitchActiveWalletChain()

  const load = () =>
    getCreatorPay()
      .then(setPay)
      .catch(() => setPay(null))
  useEffect(() => {
    void load()
  }, [])

  if (pay === undefined) return <p className="body small">Loading your pay…</p>
  if (!pay) return null

  const chain = THIRDWEB_CHAIN[pay.chain]
  const now = Date.parse(pay.chainNow) // the contracts' clock, not this device's
  const mine = (a: string) => a.toLowerCase() === pay.myWallet.toLowerCase()
  const linkedToMe = !!pay.link && mine(pay.link.wallet)
  const claimOpen = !!pay.link && Date.parse(pay.link.claimableAt) <= now
  const canMove = pay.graduated && !pay.paidToVault && !!pay.payReadyAt && Date.parse(pay.payReadyAt) <= now && pay.onCurveUsd > 0
  const held = BigInt(pay.heldRaw)
  const heldTok = BigInt(pay.heldTokenRaw)
  const hf = pay.hookFees
  const feeQuote = hf ? BigInt(hf.quoteRaw) : 0n
  const feeTok = hf ? BigInt(hf.tokenRaw) : 0n
  const coins = (raw: bigint) => `${Math.round(Number(raw) / 1e18).toLocaleString('en-US')} $${ticker}`
  /** Dollars plus any coin tokens, e.g. "$12.40 + 31,200 $KAI". */
  const both = (usd: number, tok: bigint) => (tok > 0n ? `${money(usd)} + ${coins(tok)}` : money(usd))

  /** Sends one transaction from the signed-in wallet on the coin's chain, then reloads. */
  const send = async (label: string, tx: () => Promise<Parameters<typeof sendAndConfirmTransaction>[0]['transaction']>, done: string) => {
    setMsg(null)
    if (!account) return setMsg({ tone: 'live', text: 'Reconnecting your wallet… try again in a moment.' })
    if (!mine(account.address)) return setMsg({ tone: 'live', text: `Switch your wallet to ${pay.myWallet}, the one you signed in with.` })
    try {
      if (walletChain?.id !== chain.id) {
        setBusy(`Switching to ${pay.chainName}…`)
        await switchChain(chain)
      }
      await ensureGas(pay.chain, pay.chainName, setBusy)
      setBusy(label)
      await sendAndConfirmTransaction({ account, transaction: await tx() })
      setMsg({ tone: 'accent', text: done })
      await load()
    } catch (e) {
      const m = e instanceof Error ? e.message : ''
      setMsg({
        tone: 'live',
        text: /reject|denied|cancel/i.test(m)
          ? 'Cancelled in your wallet.'
          : NO_GAS.test(m)
            ? noGasText(pay.chainName)
            : m.replace(/^.*?:\s*/, '').slice(0, 160) || 'That did not go through. Try again.',
      })
    } finally {
      setBusy(null)
    }
  }

  const vault = getContract({ client: thirdwebClient, chain, address: pay.vault })
  const curve = getContract({ client: thirdwebClient, chain, address: pay.curve })

  const doLink = () =>
    send(
      'Confirm the link in your wallet…',
      async () => {
        const r = await getLinkSignature()
        if (r.entry.status !== 'ready') throw new Error(r.entry.status === 'unavailable' ? 'Linking is paused for a moment. Try again soon.' : 'Your account is already linked.')
        return prepareContractCall({
          contract: vault,
          method: 'function link(bytes32 account, address wallet, uint256 deadline, bytes sig)',
          params: [r.account, r.wallet, BigInt(r.entry.deadline), r.entry.sig],
        })
      },
      'Linked. Your wallet can collect pay from tomorrow, once the 1-day safety delay passes.',
    )
  const doMove = () =>
    send(
      'Confirm in your wallet…',
      async () => prepareContractCall({ contract: curve, method: 'function payCreatorsToVault() returns (uint256)', params: [] }),
      'Your pay moved into your account.',
    )
  const doClaim = () =>
    send(
      'Confirm the claim in your wallet…',
      async () =>
        prepareContractCall({
          contract: vault,
          method: 'function claim(bytes32[] accounts, address[] tokens) returns (uint256)',
          // Claim every token the account holds: the backing token and, from trading fees, the coin itself.
          params: [[pay.account], [...(held > 0n ? [pay.quote.address] : []), ...(heldTok > 0n ? [pay.token.address] : [])]],
        }),
      `Claimed. It's in your wallet.`,
    )
  const doCollect = () =>
    send(
      'Confirm in your wallet…',
      async () =>
        prepareContractCall({
          contract: getContract({ client: thirdwebClient, chain, address: hf!.key.hooks }),
          method: 'function distribute((address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks) key)',
          params: [hf!.key],
        }),
      'Collected. Your trading fees are in your account.',
    )

  return (
    <div className="pay-panel">
      <Kicker>Your pay</Kicker>

      <div className="pay-row">
        <div>
          <div className="num stat-num">{money(pay.onCurveUsd)}</div>
          <div className="label mute">Building up on ${ticker}</div>
        </div>
        <p className="body small">
          {pay.paidToVault
            ? 'Already moved into your account.'
            : !pay.graduated
              ? `Moves into your account 30 days after $${ticker} graduates.`
              : canMove
                ? 'Ready to move into your account.'
                : `Moves into your account on ${fmtDate(pay.payReadyAt!)}.`}
        </p>
      </div>
      {canMove && (
        <button type="button" className="cta" onClick={doMove} disabled={!!busy}>
          <span className="display">{busy ?? `Move ${money(pay.onCurveUsd)} to your account`}</span>
          <span className="label">{pay.chainName}</span>
        </button>
      )}

      {hf && (
        <>
          <div className="pay-row">
            <div>
              <div className="num stat-num">{money(hf.quoteUsd)}</div>
              <div className="label mute">Trading fees{feeTok > 0n ? ` + ${coins(feeTok)}` : ''}</div>
            </div>
            <p className="body small">
              Your half of the 1% fee on every Uniswap trade of ${ticker}. Collect it into your account any time; the rest
              goes to Doggy Diamondz and the SDM buyback.
            </p>
          </div>
          {(feeQuote > 0n || feeTok > 0n) && (
            <button type="button" className="cta" onClick={doCollect} disabled={!!busy}>
              <span className="display">{busy ?? `Collect ${both(hf.quoteUsd, feeTok)}`}</span>
              <span className="label">{pay.chainName}</span>
            </button>
          )}
        </>
      )}

      <div className="pay-row">
        <div>
          <div className="num stat-num">{money(pay.heldUsd)}</div>
          <div className="label mute">In your account{heldTok > 0n ? ` + ${coins(heldTok)}` : ''}</div>
        </div>
        <p className="body small">
          {!pay.link
            ? (held > 0n || heldTok > 0n) && pay.sweepableAt
              ? `Link a wallet to collect it. Unlinked pay goes to the SDM buyback on ${fmtDate(pay.sweepableAt)}.`
              : 'Link a wallet now so your pay can reach you. Pay nobody links goes to the SDM buyback 90 days after it lands.'
            : !linkedToMe
              ? `Pays ${pay.link.wallet}, not the wallet you're signed in with. Sign in with that wallet to claim.`
              : !claimOpen
                ? `Pays ${pay.link.wallet}. Claimable from ${fmtDate(pay.link.claimableAt)} (a 1-day safety delay after linking).`
                : `Pays ${pay.link.wallet}.`}
        </p>
      </div>

      {!pay.link && (
        <>
          <button type="button" className="cta" onClick={doLink} disabled={!!busy}>
            <span className="display">{busy ?? 'Link my wallet'}</span>
            <span className="label">{pay.chainName}</span>
          </button>
          <p className="body small mute-text">Links {pay.myWallet}, the wallet you signed in with. Cents of gas on {pay.chainName}.</p>
        </>
      )}
      {linkedToMe && claimOpen && (held > 0n || heldTok > 0n) && (
        <button type="button" className="cta" onClick={doClaim} disabled={!!busy}>
          <span className="display">{busy ?? `Claim ${both(pay.heldUsd, heldTok)}`}</span>
          <span className="label">{heldTok > 0n && held > 0n ? `${pay.quote.symbol} + $${ticker}` : heldTok > 0n ? `$${ticker}` : pay.quote.symbol}</span>
        </button>
      )}
      {msg && (
        <p className={`label ${msg.tone}`} role="status">
          {msg.text}
        </p>
      )}
    </div>
  )
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div>
      <div className="num stat-num">{value}</div>
      <div className="label mute" style={{ marginTop: 4 }}>
        {label}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------------------------------------------
// Channel page: the coin and the buy sheet (S4)

export function ChannelCoinCard({ coin, hostName, signedIn }: { coin: ChannelCoin; hostName: string; signedIn: boolean }) {
  const st = coin.state
  if (!st) return null
  const held = coin.mine?.usd ?? 0
  const open = held >= coin.doorUsd
  const pct = Math.min(100, (st.raisedUsd / Math.max(1, st.graduationUsd)) * 100)

  return (
    <section className="coin-card" id="coin">
      <Kicker tone="accent">
        ${coin.ticker} · {st.priceStale && st.pair !== 'dollars' ? 'price paused' : price(st.priceUsd)} · on {st.chainName}
      </Kicker>
      {st.priceStale && (
        <p className="body small">The {st.quote.symbol} price feed is catching up, so buys are paused for a moment.</p>
      )}

      {signedIn && coin.mine && (
        <div className="coin-hold">
          <div className="row">
            <span className="label">You hold {money(held)}</span>
            <span className="label accent">{open ? 'Backstage open' : `${money(coin.doorUsd - held)} to Backstage`}</span>
          </div>
          <div className="meter">
            <span style={{ width: `${Math.min(100, (held / coin.doorUsd) * 100)}%` }} />
          </div>
        </div>
      )}

      {st.graduated ? (
        <p className="body">
          ${coin.ticker} graduated and trades on Uniswap.{' '}
          <a className="link" href={tokenPage(st.chainId, st.curve)} target="_blank" rel="noreferrer">
            Trade it on Doggy Diamondz →
          </a>
        </p>
      ) : st.refundOpen ? (
        <p className="body">
          ${coin.ticker} didn't reach {money(st.graduationUsd)} in 7 days, so holders can take their money back.{' '}
          <a className="link" href={tokenPage(st.chainId, st.curve)} target="_blank" rel="noreferrer">
            Get your refund →
          </a>
        </p>
      ) : (
        <>
          <div className="coin-goal">
            <span className="num coin-goal-num">{money(st.raisedUsd)}</span>
            <span className="label mute">
              / {money(st.graduationUsd)} to graduate · {daysLeft(st.deadline)}
            </span>
          </div>
          <div className="meter">
            <span style={{ width: `${pct}%` }} />
          </div>
          <ClientOnly fallback={null}>
            <BuySheet coin={coin} hostName={hostName} signedIn={signedIn} />
          </ClientOnly>
        </>
      )}
    </section>
  )
}

function BuySheet({ coin, hostName, signedIn }: { coin: ChannelCoin; hostName: string; signedIn: boolean }) {
  const st = coin.state!
  const router = useRouter()
  const account = useActiveAccount()
  const walletChain = useActiveWalletChain()
  const switchChain = useSwitchActiveWalletChain()
  const held = coin.mine?.usd ?? 0
  const toDoor = Math.max(0, coin.doorUsd - held)
  // Fees take a little off every buy (more in a coin's first minute), so suggest an amount that clears the door.
  const suggested = BUYS.find((b) => b * 0.97 >= toDoor) ?? 50
  const [usd, setUsd] = useState<number>(suggested)
  const [preview, setPreview] = useState<bigint | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ tone: 'live' | 'accent'; text: string } | null>(null)

  const chain = THIRDWEB_CHAIN[st.chain]
  const quote = getContract({ client: thirdwebClient, chain, address: st.quote.address })
  const curve = getContract({ client: thirdwebClient, chain, address: st.curve })
  const amount = () => {
    const units = usd / Math.max(st.quote.usd, 1e-9)
    return toUnits(units.toFixed(Math.min(st.quote.decimals, 8)), st.quote.decimals)
  }

  useEffect(() => {
    let off = false
    readContract({ contract: curve, method: 'function quoteBuy(uint256) view returns (uint256)', params: [amount()] })
      .then((v) => !off && setPreview(v))
      .catch(() => !off && setPreview(null))
    return () => {
      off = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usd, st.curve])

  const tokensOut = preview != null ? Number(preview) / 1e18 : null
  const feeUsd = (usd * st.buyFeeBps) / 10_000
  const hostCut = (usd * st.creatorFeeBps) / 10_000

  const buy = async () => {
    if (!account) return
    setMsg(null)
    try {
      if (walletChain?.id !== chain.id) {
        setBusy(`Switching to ${st.chainName}…`)
        await switchChain(chain)
      }
      const amt = amount()
      const bal = await readContract({ contract: quote, method: 'function balanceOf(address) view returns (uint256)', params: [account.address] })
      if (bal < amt) {
        setMsg({ tone: 'live', text: `This wallet needs ${money(usd)} of ${st.quote.symbol} on ${st.chainName} to buy.` })
        return
      }
      await ensureGas(st.chain, st.chainName, setBusy)
      const allowance = await readContract({
        contract: quote,
        method: 'function allowance(address,address) view returns (uint256)',
        params: [account.address, st.curve],
      })
      if (allowance < amt) {
        setBusy(`Approve ${st.quote.symbol} in your wallet…`)
        await sendAndConfirmTransaction({
          account,
          transaction: prepareContractCall({ contract: quote, method: 'function approve(address,uint256) returns (bool)', params: [st.curve, amt] }),
        })
      }
      const out = await readContract({ contract: curve, method: 'function quoteBuy(uint256) view returns (uint256)', params: [amt] })
      if (out === 0n) {
        setMsg({ tone: 'live', text: 'Buys are closed on this coin right now.' })
        return
      }
      setBusy(`Confirm the buy in your wallet…`)
      await sendAndConfirmTransaction({
        account,
        transaction: prepareContractCall({
          contract: curve,
          method: 'function buy(uint256,uint256) returns (uint256)',
          params: [amt, (out * 97n) / 100n], // 3% slippage room
        }),
      })
      setMsg({ tone: 'accent', text: `Bought ${money(usd)} of $${coin.ticker}. Your holding above is up to date.` })
      await router.invalidate()
    } catch (e) {
      const m = e instanceof Error ? e.message : ''
      setMsg({
        tone: 'live',
        text: /reject|denied|cancel/i.test(m)
          ? 'Cancelled in your wallet. Nothing was spent.'
          : NO_GAS.test(m)
            ? noGasText(st.chainName)
            : 'The buy did not go through. Nothing was spent. Try again.',
      })
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="buy-sheet">
      <p className="display buy-title">{toDoor > 0 ? `${money(toDoor)} more opens the door.` : `Back ${hostName}.`}</p>
      <div className="coin-amounts" role="radiogroup" aria-label="Amount">
        {BUYS.map((b) => (
          <button key={b} type="button" role="radio" aria-checked={usd === b} className={`amount num${usd === b ? ' on' : ''}`} onClick={() => setUsd(b)}>
            ${b}
          </button>
        ))}
      </div>
      <div className="buy-lines">
        <div className="row">
          <span className="body">You get about</span>
          <span className="buy-val">{tokensOut != null ? `${Math.round(tokensOut).toLocaleString('en-US')} $${coin.ticker}` : '—'}</span>
        </div>
        <div className="row">
          <span className="body">Fees{st.earlyFeeBps > 0 ? ' (first-minute fee on)' : ''}</span>
          <span className="buy-val">
            {money(feeUsd)} · {(st.buyFeeBps / 100).toFixed(st.buyFeeBps % 100 ? 1 : 0)}%
          </span>
        </div>
        <div className="row">
          <span className="body">Paid in</span>
          <span className="buy-val">
            {st.quote.symbol} on {st.chainName}
          </span>
        </div>
        <div className="row">
          <span className="body">
            {hostName} earns from this trade{st.launchFeeLeftUsd > 0.005 ? ' (first $5 covers their launch fee)' : ''}
          </span>
          <span className="buy-val accent">{money(hostCut)}</span>
        </div>
      </div>
      {!signedIn ? (
        <SignIn variant="cta" label={`Sign in to back ${hostName}`} />
      ) : !account ? (
        <p className="body">Reconnecting your wallet…</p>
      ) : (
        <button type="button" className="cta" onClick={buy} disabled={!!busy}>
          <span className="display">{busy ?? `Buy ${money(usd)} of $${coin.ticker}`}</span>
          <span className="label">{st.chainName}</span>
        </button>
      )}
      {msg && (
        <p className={`label ${msg.tone}`} role="status">
          {msg.text}
        </p>
      )}
      <p className="body small mute-text">
        Paid from your wallet. Coin prices move up and down. In a coin's first minute, buys pay an early fee and each wallet
        can put in up to $250.
      </p>
    </div>
  )
}
