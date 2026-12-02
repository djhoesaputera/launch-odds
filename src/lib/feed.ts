import type { Launch } from './types.ts'

const PROFILES_URL = 'https://api.dexscreener.com/token-profiles/latest/v1'
const PAIRS_URL = (mint: string) => `https://api.dexscreener.com/latest/dex/tokens/${mint}`

interface DexPair {
  chainId: string
  dexId: string
  pairAddress: string
  baseToken: { address: string; name: string; symbol: string }
  priceUsd?: string
  marketCap?: number
  fdv?: number
  pairCreatedAt?: number
  liquidity?: { usd?: number }
  url: string
}

/** Deterministic PRNG so the demo feed is stable across reloads. */
function mulberry32(seed: number) {
  let a = seed
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const DEMO_NAMES: [string, string][] = [
  ['MoonCat', 'MOONCAT'],
  ['SolPup', 'PUP'],
  ['TurboPepe', 'TPEPE'],
  ['DegenDuck', 'DUCK'],
  ['RocketRex', 'REX'],
  ['LuckyLlama', 'LLAMA'],
  ['BananaBoi', 'NANA'],
  ['CyberKong', 'KONG'],
]

function fakeMint(rand: () => number): string {
  const chars = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
  let s = ''
  for (let i = 0; i < 44; i++) s += chars[Math.floor(rand() * chars.length)]
  return s
}

/** Clearly-labelled demo feed used when the live API is unreachable. */
export function demoLaunches(now: number): Launch[] {
  const rand = mulberry32(20261202)
  return DEMO_NAMES.map(([name, symbol], i): Launch => {
    const ageHours = 1 + rand() * 20
    const launchedAt = now - ageHours * 3_600_000
    // Market cap drifts upward with age, with noise — some cross $100k.
    const base = 8_000 + rand() * 30_000
    const growth = 1 + ageHours * (0.15 + rand() * 0.35)
    const marketCapUsd = Math.round(base * growth)
    const migrated = marketCapUsd > 90_000 && rand() > 0.4
    return {
      mint: fakeMint(rand),
      symbol,
      name,
      launchedAt,
      marketCapUsd,
      priceUsd: marketCapUsd / 1_000_000_000,
      dexId: migrated ? 'pumpswap' : 'pumpfun',
      pairAddress: fakeMint(rand),
      url: 'https://dexscreener.com/solana/' + fakeMint(rand).slice(0, 8),
      source: 'demo',
    }
  }).sort((a, b) => b.launchedAt - a.launchedAt)
}

async function fetchJson<T>(url: string, timeoutMs = 8000): Promise<T> {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(url, { signal: ctrl.signal })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return (await res.json()) as T
  } finally {
    clearTimeout(t)
  }
}

interface TokenProfile {
  chainId: string
  tokenAddress: string
  url: string
  description?: string
}

/** Live feed: newest Solana token profiles from DexScreener, enriched with pair data. */
export async function liveLaunches(now: number): Promise<Launch[]> {
  const profiles = await fetchJson<TokenProfile[]>(PROFILES_URL)
  const sol = profiles.filter((p) => p.chainId === 'solana').slice(0, 10)
  if (sol.length === 0) throw new Error('no solana profiles')
  const out: Launch[] = []
  for (const p of sol) {
    try {
      const data = await fetchJson<{ pairs?: DexPair[] }>(PAIRS_URL(p.tokenAddress), 6000)
      const pairs = (data.pairs ?? []).filter((x) => x.chainId === 'solana')
      if (pairs.length === 0) continue
      pairs.sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0))
      const pair = pairs[0]
      out.push({
        mint: p.tokenAddress,
        symbol: pair.baseToken.symbol,
        name: pair.baseToken.name,
        launchedAt: pair.pairCreatedAt ?? now - 3_600_000,
        marketCapUsd: pair.marketCap ?? pair.fdv ?? 0,
        priceUsd: Number(pair.priceUsd ?? 0),
        dexId: pair.dexId,
        pairAddress: pair.pairAddress,
        url: pair.url,
        source: 'live',
      })
    } catch {
      // one bad mint must not kill the whole feed
    }
  }
  if (out.length === 0) throw new Error('no pairs resolved')
  return out.sort((a, b) => b.launchedAt - a.launchedAt)
}

export interface FeedResult {
  launches: Launch[]
  mode: 'live' | 'demo'
  fetchedAt: number
}

export async function loadFeed(now: number): Promise<FeedResult> {
  try {
    const launches = await liveLaunches(now)
    return { launches, mode: 'live', fetchedAt: now }
  } catch {
    return { launches: demoLaunches(now), mode: 'demo', fetchedAt: now }
  }
}
