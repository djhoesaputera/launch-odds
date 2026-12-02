/**
 * End-to-end paper-trade simulation using the same code the UI runs.
 * 1. Create markets from a real demo launch.
 * 2. Buy $100 of YES on the $100k-mcap market; check balance, price move.
 * 3. Simulate the token's market cap crossing $100k; check settlement pays $1/share.
 * 4. Buy NO on a second market, let its deadline pass below target; check it pays $0.
 */
import { applyBuy, buyCost, maxAffordableShares, priceYes, settleMarket } from '../src/lib/amm.ts'
import { demoLaunches } from '../src/lib/feed.ts'
import { marketsForLaunch } from '../src/lib/store.ts'

declare const process: { exit(code: number): never }
let failures = 0
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  ok  ${name}`)
  else {
    failures++
    console.log(` FAIL  ${name} ${detail}`)
  }
}

const now = Date.now()
const launches = demoLaunches(now)
const launch = launches.find((l) => l.marketCapUsd < 100_000) ?? launches[0]
const markets = marketsForLaunch(launch, {})
const mcap = markets.find((m) => m.kind === 'mcap')!
const mig = markets.find((m) => m.kind === 'migrate')!

let balance = 10_000
console.log(`Launch: $${launch.symbol} mcap $${launch.marketCapUsd}, dex ${launch.dexId}`)
console.log(`Market: ${mcap.question}`)
console.log(`  YES price before: ${(priceYes(mcap) * 100).toFixed(1)}%`)

const shares = maxAffordableShares(mcap, 'YES', 100)
const cost = buyCost(mcap, 'YES', shares)
balance -= cost
const afterBuy = applyBuy(mcap, 'YES', shares)
console.log(`  Bought ${shares.toFixed(2)} YES for $${cost.toFixed(2)}; balance $${balance.toFixed(2)}`)
check('buy cost within $100 budget', cost <= 100 && cost > 90, `cost=${cost}`)
check('balance decreased by the cost', Math.abs(balance - (10_000 - cost)) < 1e-9)
check('YES price rose after the buy', priceYes(afterBuy) > priceYes(mcap))

// Token moons: mcap crosses $100k -> market settles YES, each share pays $1.
const res = settleMarket(afterBuy, { marketCapUsd: 150_000, dexId: 'pumpfun' }, now)
check('mcap crossing $100k settles YES', res?.outcome === 'YES', res?.reason ?? '')
const payout = res?.outcome === 'YES' ? shares * 1 : 0
balance += payout
console.log(`  Settlement: ${res?.reason}; payout $${payout.toFixed(2)}; final balance $${balance.toFixed(2)}`)
check('winning payout beats the buy cost', payout > cost, `payout=${payout} cost=${cost}`)

// Losing leg: buy NO on the migrate market, deadline passes, still on pumpfun.
const noShares = maxAffordableShares(mig, 'NO', 50)
const noCost = buyCost(mig, 'NO', noShares)
balance -= noCost
const res2 = settleMarket(mig, { marketCapUsd: 40_000, dexId: 'pumpfun' }, launch.launchedAt + 25 * 3_600_000)
check('no migration by deadline settles NO', res2?.outcome === 'NO', res2?.reason ?? '')
const payout2 = res2?.outcome === 'NO' ? noShares * 1 : 0
balance += payout2
console.log(`  NO leg: bought ${noShares.toFixed(2)} NO for $${noCost.toFixed(2)}, payout $${payout2.toFixed(2)}`)
check('NO position also wins when the market resolves NO', payout2 > noCost)

console.log(failures === 0 ? '\nE2E TRADE LOOP PASSED' : `\n${failures} E2E CHECK(S) FAILED`)
process.exit(failures === 0 ? 0 : 1)
