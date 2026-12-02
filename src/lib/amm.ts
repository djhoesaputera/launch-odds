import { LMSR_B, type Market, type Outcome } from './types.ts'

/**
 * Logarithmic Market Scoring Rule (LMSR) — the pricing engine for every
 * LaunchOdds market. One transparent formula, no black box:
 *   C(qY, qN) = b * ln(e^(qY/b) + e^(qN/b))
 *   price(YES) = e^(qY/b) / (e^(qY/b) + e^(qN/b))
 * Buying x YES shares from state (qY, qN) costs C(qY+x, qN) - C(qY, qN).
 * A winning share pays out exactly $1 at resolution, so prices are always
 * in (0, 1) and always sum to $1 across YES+NO.
 */
export function lmsrCost(qYes: number, qNo: number, b: number = LMSR_B): number {
  const a = qYes / b
  const c = qNo / b
  const m = Math.max(a, c)
  return b * (m + Math.log(Math.exp(a - m) + Math.exp(c - m)))
}

export function priceYes(market: Market): number {
  const a = market.qYes / LMSR_B
  const c = market.qNo / LMSR_B
  const m = Math.max(a, c)
  const ey = Math.exp(a - m)
  const en = Math.exp(c - m)
  return ey / (ey + en)
}

export function priceNo(market: Market): number {
  return 1 - priceYes(market)
}

export function priceOf(market: Market, outcome: Outcome): number {
  return outcome === 'YES' ? priceYes(market) : priceNo(market)
}

/** Cost in paper USDC to buy `shares` of `outcome` at the current state. */
export function buyCost(market: Market, outcome: Outcome, shares: number): number {
  if (shares <= 0) return 0
  const qY = outcome === 'YES' ? market.qYes + shares : market.qYes
  const qN = outcome === 'NO' ? market.qNo + shares : market.qNo
  return lmsrCost(qY, qN) - lmsrCost(market.qYes, market.qNo)
}

/** Proceeds in paper USDC from selling `shares` of `outcome`. */
export function sellProceeds(market: Market, outcome: Outcome, shares: number): number {
  if (shares <= 0) return 0
  const qY = outcome === 'YES' ? Math.max(0, market.qYes - shares) : market.qYes
  const qN = outcome === 'NO' ? Math.max(0, market.qNo - shares) : market.qNo
  return lmsrCost(market.qYes, market.qNo) - lmsrCost(qY, qN)
}

/** Max shares of `outcome` affordable with `budgetUsd` (binary search, exact). */
export function maxAffordableShares(market: Market, outcome: Outcome, budgetUsd: number): number {
  let lo = 0
  let hi = 1
  while (buyCost(market, outcome, hi) <= budgetUsd && hi < 1_000_000) hi *= 2
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2
    if (buyCost(market, outcome, mid) <= budgetUsd) lo = mid
    else hi = mid
  }
  return Math.floor(lo * 100) / 100
}

/** Apply a buy to a market, returning the updated market. */
export function applyBuy(market: Market, outcome: Outcome, shares: number): Market {
  return {
    ...market,
    qYes: outcome === 'YES' ? market.qYes + shares : market.qYes,
    qNo: outcome === 'NO' ? market.qNo + shares : market.qNo,
    volumeUsd: market.volumeUsd + buyCost(market, outcome, shares),
  }
}

export function applySell(market: Market, outcome: Outcome, shares: number): Market {
  return {
    ...market,
    qYes: outcome === 'YES' ? Math.max(0, market.qYes - shares) : market.qYes,
    qNo: outcome === 'NO' ? Math.max(0, market.qNo - shares) : market.qNo,
    volumeUsd: market.volumeUsd + sellProceeds(market, outcome, shares),
  }
}

/**
 * Settlement rule, shared by the app and the verifier:
 * - mcap market: YES wins the moment live market cap >= target; NO wins if
 *   the 24h deadline passes without reaching it.
 * - migrate market: YES wins when the pair's DEX becomes PumpSwap/Raydium
 *   (i.e. the token graduated from the pump.fun bonding curve); NO wins if
 *   the deadline passes still on pumpfun.
 */
export function settleMarket(
  market: Market,
  live: { marketCapUsd: number; dexId: string } | null,
  now: number,
): { outcome: Outcome; reason: string } | null {
  if (market.resolved) return null
  if (market.kind === 'mcap') {
    if (live && live.marketCapUsd >= market.targetUsd) {
      return { outcome: 'YES', reason: `Market cap hit ${fmtTarget(market.targetUsd)} (${fmtCap(live.marketCapUsd)})` }
    }
    if (now >= market.deadlineAt) {
      return { outcome: 'NO', reason: `24h passed, market cap peaked below ${fmtTarget(market.targetUsd)}` }
    }
    return null
  }
  // migrate
  if (live && live.dexId !== 'pumpfun' && live.dexId !== 'pump') {
    return { outcome: 'YES', reason: `Migrated to ${live.dexId}` }
  }
  if (now >= market.deadlineAt) {
    return { outcome: 'NO', reason: '24h passed without migrating off the bonding curve' }
  }
  return null
}

function fmtTarget(n: number): string {
  return n >= 1000 ? `$${Math.round(n / 1000)}k` : `$${n}`
}
function fmtCap(n: number): string {
  return n >= 1_000_000 ? `$${(n / 1_000_000).toFixed(2)}M` : n >= 1000 ? `$${(n / 1000).toFixed(1)}k` : `$${n.toFixed(0)}`
}
