export type Outcome = 'YES' | 'NO'
export type MarketKind = 'mcap' | 'migrate'

export interface Launch {
  mint: string
  symbol: string
  name: string
  launchedAt: number // ms epoch
  marketCapUsd: number
  priceUsd: number
  dexId: string
  pairAddress: string
  url: string
  source: 'live' | 'demo'
}

export interface Market {
  id: string
  mint: string
  symbol: string
  tokenName: string
  kind: MarketKind
  question: string
  targetUsd: number
  createdAt: number
  deadlineAt: number
  qYes: number // LMSR outstanding YES shares
  qNo: number // LMSR outstanding NO shares
  volumeUsd: number
  resolved: boolean
  outcome: Outcome | null
  resolutionReason: string | null
  resolvedAt: number | null
}

export interface Position {
  marketId: string
  outcome: Outcome
  shares: number
  costUsd: number
}

export interface Trade {
  id: string
  at: number
  marketId: string
  question: string
  outcome: Outcome
  shares: number
  pricePerShare: number
  totalUsd: number
  side: 'BUY' | 'SELL'
}

export interface Portfolio {
  balanceUsd: number
  positions: Position[]
  trades: Trade[]
  settled: { marketId: string; question: string; outcome: Outcome; payoutUsd: number; at: number }[]
}

export const STARTING_BALANCE = 10000
export const LMSR_B = 100

export function fmtUsd(n: number): string {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`
  if (n >= 1000) return `$${(n / 1000).toFixed(1)}k`
  return `$${n.toFixed(2)}`
}

export function fmtPct(n: number): string {
  return `${(n * 100).toFixed(1)}%`
}

export function timeLeft(ms: number): string {
  if (ms <= 0) return 'ended'
  const h = Math.floor(ms / 3_600_000)
  const m = Math.floor((ms % 3_600_000) / 60_000)
  return `${h}h ${m}m`
}
