import type { Launch, Market, Portfolio } from './types.ts'
import { STARTING_BALANCE } from './types.ts'

const PORTFOLIO_KEY = 'launchodds:portfolio:v1'
const MARKETS_KEY = 'launchodds:markets:v1'
const IDENTITY_KEY = 'launchodds:identity:v1'

export function loadPortfolio(): Portfolio {
  try {
    const raw = localStorage.getItem(PORTFOLIO_KEY)
    if (raw) {
      const p = JSON.parse(raw) as Portfolio
      if (typeof p.balanceUsd === 'number' && Array.isArray(p.positions)) return p
    }
  } catch {
    /* corrupted storage: start fresh */
  }
  return { balanceUsd: STARTING_BALANCE, positions: [], trades: [], settled: [] }
}

export function savePortfolio(p: Portfolio): void {
  localStorage.setItem(PORTFOLIO_KEY, JSON.stringify(p))
}

export function resetPortfolio(): Portfolio {
  const p: Portfolio = { balanceUsd: STARTING_BALANCE, positions: [], trades: [], settled: [] }
  savePortfolio(p)
  return p
}

/** Seed LMSR state per market so prices start near 50/50 with a realistic tilt. */
function seedQ(marketId: string, progress: number): { qYes: number; qNo: number } {
  let h = 0
  for (let i = 0; i < marketId.length; i++) h = (h * 31 + marketId.charCodeAt(i)) >>> 0
  const jitter = (h % 21) - 10
  const qYes = 55 + Math.round(progress * 60) + jitter
  const qNo = 105 - Math.round(progress * 60) - jitter
  return { qYes: Math.max(10, qYes), qNo: Math.max(10, qNo) }
}

/** Create (or restore) the two auto-markets for a launch. */
export function marketsForLaunch(launch: Launch, saved: Record<string, Market>): Market[] {
  const deadlineAt = launch.launchedAt + 24 * 3_600_000
  const progress = Math.min(1, launch.marketCapUsd / 100_000)
  const defs: { id: string; kind: 'mcap' | 'migrate'; question: string; targetUsd: number }[] = [
    {
      id: `${launch.mint}:mcap100k`,
      kind: 'mcap',
      question: `Will $${launch.symbol} reach $100k market cap within 24h of launch?`,
      targetUsd: 100_000,
    },
    {
      id: `${launch.mint}:migrate`,
      kind: 'migrate',
      question: `Will $${launch.symbol} migrate to PumpSwap within 24h of launch?`,
      targetUsd: 100_000,
    },
  ]
  return defs.map((d) => {
    const existing = saved[d.id]
    if (existing) return existing
    const { qYes, qNo } = seedQ(d.id, d.kind === 'mcap' ? progress : progress * 0.7)
    return {
      id: d.id,
      mint: launch.mint,
      symbol: launch.symbol,
      tokenName: launch.name,
      kind: d.kind,
      question: d.question,
      targetUsd: d.targetUsd,
      createdAt: launch.launchedAt,
      deadlineAt,
      qYes,
      qNo,
      volumeUsd: 0,
      resolved: false,
      outcome: null,
      resolutionReason: null,
      resolvedAt: null,
    }
  })
}

export function loadSavedMarkets(): Record<string, Market> {
  try {
    return (JSON.parse(localStorage.getItem(MARKETS_KEY) ?? '{}') as Record<string, Market>) ?? {}
  } catch {
    return {}
  }
}

export function saveMarkets(markets: Market[]): void {
  const rec: Record<string, Market> = {}
  for (const m of markets) rec[m.id] = m
  const prev = loadSavedMarkets()
  localStorage.setItem(MARKETS_KEY, JSON.stringify({ ...prev, ...rec }))
}

export interface Identity {
  address: string
  label: string
}

export function loadIdentity(): Identity | null {
  try {
    const raw = localStorage.getItem(IDENTITY_KEY)
    return raw ? (JSON.parse(raw) as Identity) : null
  } catch {
    return null
  }
}

export function saveIdentity(id: Identity): void {
  localStorage.setItem(IDENTITY_KEY, JSON.stringify(id))
}

export function clearIdentity(): void {
  localStorage.removeItem(IDENTITY_KEY)
}

export interface DemoTrader {
  name: string
  pnlUsd: number
  volumeUsd: number
  wins: number
  trades: number
}

export const DEMO_TRADERS: DemoTrader[] = [
  { name: 'solana_sniper', pnlUsd: 1842, volumeUsd: 12400, wins: 14, trades: 21 },
  { name: 'mcap_hunter', pnlUsd: 1207, volumeUsd: 9800, wins: 11, trades: 18 },
  { name: 'pumpfun_pete', pnlUsd: 640, volumeUsd: 7300, wins: 9, trades: 16 },
  { name: 'degen_dana', pnlUsd: 210, volumeUsd: 5100, wins: 7, trades: 13 },
  { name: 'rug_watcher', pnlUsd: -180, volumeUsd: 4200, wins: 5, trades: 12 },
  { name: 'paper_hands', pnlUsd: -512, volumeUsd: 3900, wins: 4, trades: 11 },
]
