/**
 * Where channel coins can live: the Doggy Diamondz Launch social factories on Base (default), Arbitrum and Robinhood
 * Chain, and what a coin can be backed with on each. Shared by the server and the browser (no secrets here).
 * Gold is Base only: on Robinhood Chain it would be the GLD stock token, which launches from the Dex site only.
 */
type Address = `0x${string}`
type Pair = { label: string; sub: string; symbol: string; address: Address; decimals: number }

export const CHAINS = {
  base: {
    id: 8453,
    name: 'Base',
    factory: '0xe27C16D5Db4cB2C4E78e6255C1e4e1Ffa7D0Cd11' as Address,
    /** CreatorPayVault: holds creator pay for each pay account until its linked wallet claims it. */
    payVault: '0xEA954A946aC3993a659110308C58Bf19e3d72b90' as Address,
    /** LaunchFeeHook: the 1% fee on every Uniswap v4 trade of a graduated coin (0.5% creator / 0.3% treasury / 0.2% SDM). */
    feeHook: '0x6c9458d1455F66A38db5F1368344e9a1bd04E044' as Address,
    explorer: 'https://basescan.org',
    publicRpc: 'https://mainnet.base.org',
    pairs: {
      dollars: { label: 'Dollars', sub: 'USDC · steadiest', symbol: 'USDC', address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', decimals: 6 },
      eth: { label: 'Ether', sub: 'WETH', symbol: 'WETH', address: '0x4200000000000000000000000000000000000006', decimals: 18 },
      gold: { label: 'Gold', sub: 'PAXG', symbol: 'PAXG', address: '0xe904AEA5E1b110c9174728fA2efFc8aeD19E98Ef', decimals: 18 },
    } as Record<string, Pair>,
  },
  arbitrum: {
    id: 42161,
    name: 'Arbitrum',
    factory: '0xC909437a3825f1D64FF900ba36049625F5B6D4E6' as Address,
    /** CreatorPayVault: holds creator pay for each pay account until its linked wallet claims it. */
    payVault: '0x37c4dC77812BfFc6494a61B19562254082707F3e' as Address,
    /** LaunchFeeHook: the 1% fee on every Uniswap v4 trade of a graduated coin (0.5% creator / 0.3% treasury / 0.2% SDM). */
    feeHook: '0xd2B98AfbEee1c547933BD0Df9B9f416CD77D6044' as Address,
    explorer: 'https://arbiscan.io',
    publicRpc: 'https://arb1.arbitrum.io/rpc',
    pairs: {
      dollars: { label: 'Dollars', sub: 'USDC · steadiest', symbol: 'USDC', address: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831', decimals: 6 },
      eth: { label: 'Ether', sub: 'WETH', symbol: 'WETH', address: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1', decimals: 18 },
    } as Record<string, Pair>,
  },
  robinhood: {
    id: 4663,
    name: 'Robinhood Chain',
    factory: '0xf120dAF10cC61522765b847b484D18D0038271b9' as Address,
    /** CreatorPayVault: holds creator pay for each pay account until its linked wallet claims it. */
    payVault: '0xdFf011fce8aab7BDb4c22dF5D13271380fb81173' as Address,
    /** LaunchFeeHook: the 1% fee on every Uniswap v4 trade of a graduated coin (0.5% creator / 0.3% treasury / 0.2% SDM). */
    feeHook: '0xfd7B3Aa951e5Bc073A391B819E92EE033e86E044' as Address,
    explorer: 'https://robinhoodchain.blockscout.com',
    publicRpc: 'https://rpc.mainnet.chain.robinhood.com',
    pairs: {
      dollars: { label: 'Dollars', sub: 'USDG · steadiest', symbol: 'USDG', address: '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168', decimals: 6 },
      eth: { label: 'Ether', sub: 'WETH', symbol: 'WETH', address: '0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73', decimals: 18 },
    } as Record<string, Pair>,
  },
} as const

export type ChainKey = keyof typeof CHAINS
export const CHAIN_KEYS = Object.keys(CHAINS) as ChainKey[]
export const isChainKey = (v: unknown): v is ChainKey => typeof v === 'string' && v in CHAINS
export const pairOf = (chain: ChainKey, pair: string): Pair | null => CHAINS[chain].pairs[pair] ?? null
export const MULTICALL3 = '0xcA11bde05977b3631167028862bE2a173976CA11' as Address
