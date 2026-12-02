/**
 * End-to-end logic verification for LaunchOdds (no browser needed).
 * Run: npm run verify   (node --type-stripping, Node 24)
 * Exits non-zero on any failed assertion.
 */
import { applyBuy, applySell, buyCost, lmsrCost, maxAffordableShares, priceNo, priceYes, sellProceeds, settleMarket } from '../src/lib/amm.ts'
import { demoLaunches } from '../src/lib/feed.ts'
import { marketsForLaunch } from '../src/lib/store.ts'
import type { Market } from '../src/lib/types.ts'

declare const process: { exit(code: number): never }

let failures = 0
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  ok  ${name}`)
  else {
    failures++
    console.log(` FAIL  ${name} ${detail}`)
  }
}
function approx(a: number, b: number, eps = 1e-6) {
  return Math.abs(a - b) < eps
}

function baseMarket(over: Partial<Market> = {}): Market {
  return {
    id: 'test:mcap',
    mint: 'testmint',
    symbol: 'TEST',
    tokenName: 'Test Token',
    kind: 'mcap',
    question: 'Will $TEST reach $100k?',
    targetUsd: 100_000,
    createdAt: 0,
    deadlineAt: 24 * 3_600_000,
    qYes: 50,
    qNo: 50,
    volumeUsd: 0,
    resolved: false,
    outcome: null,
    resolutionReason: null,
    resolvedAt: null,
    ...over,
  }
}

console.log('LMSR pricing')
const m0 = baseMarket()
check('50/50 state prices YES at 0.50', approx(priceYes(m0), 0.5))
check('YES + NO prices sum to 1', approx(priceYes(m0) + priceNo(m0), 1))
check('buying 10 YES costs between $4 and $6', buyCost(m0, 'YES', 10) > 4 && buyCost(m0, 'YES', 10) < 6, `cost=${buyCost(m0, 'YES', 10)}`)
const m1 = applyBuy(m0, 'YES', 10)
check('buying YES raises YES price', priceYes(m1) > 0.5, `p=${priceYes(m1)}`)
check('buying YES raises volume by the cost', approx(m1.volumeUsd, buyCost(m0, 'YES', 10)))
const roundTrip = sellProceeds(m1, 'YES', 10)
check('selling the same 10 YES returns the full cost (path independence)', approx(roundTrip, buyCost(m0, 'YES', 10), 1e-9), `got=${roundTrip}`)
const m2 = applySell(m1, 'YES', 10)
check('buy then sell restores the state', approx(m2.qYes, 50) && approx(m2.qNo, 50))
check('cost grows with size (no free shares)', buyCost(m0, 'YES', 100) > 10 * buyCost(m0, 'YES', 10))
const afford = maxAffordableShares(m0, 'YES', 10)
check('max affordable with $10 buys shares costing <= $10', buyCost(m0, 'YES', afford) <= 10 && buyCost(m0, 'YES', afford + 0.01) > 10, `shares=${afford}`)
check('LMSR cost is symmetric', approx(lmsrCost(60, 40), lmsrCost(40, 60)))

console.log('Settlement')
const now = 100_000
check('mcap crossing target resolves YES', settleMarket(baseMarket(), { marketCapUsd: 120_000, dexId: 'pumpfun' }, now)?.outcome === 'YES')
check('mcap below target before deadline stays open', settleMarket(baseMarket(), { marketCapUsd: 50_000, dexId: 'pumpfun' }, now) === null)
check('mcap below target after deadline resolves NO', settleMarket(baseMarket(), { marketCapUsd: 50_000, dexId: 'pumpfun' }, 25 * 3_600_000)?.outcome === 'NO')
const mig = baseMarket({ id: 'test:mig', kind: 'migrate', question: 'Will $TEST migrate?' })
check('migration to pumpswap resolves YES', settleMarket(mig, { marketCapUsd: 80_000, dexId: 'pumpswap' }, now)?.outcome === 'YES')
check('still on pumpfun before deadline stays open', settleMarket(mig, { marketCapUsd: 80_000, dexId: 'pumpfun' }, now) === null)
check('still on pumpfun after deadline resolves NO', settleMarket(mig, { marketCapUsd: 80_000, dexId: 'pumpfun' }, 25 * 3_600_000)?.outcome === 'NO')
check('resolved market never re-settles', settleMarket(baseMarket({ resolved: true, outcome: 'YES' }), { marketCapUsd: 1, dexId: 'pumpfun' }, now) === null)

console.log('Feed + market creation (demo fallback)')
const launches = demoLaunches(now)
check('demo feed returns 8 launches', launches.length === 8, `got=${launches.length}`)
check('demo launches are sorted newest first', launches.every((l, i) => i === 0 || launches[i - 1].launchedAt >= l.launchedAt))
const markets = launches.flatMap((l) => marketsForLaunch(l, {}))
check('each launch gets exactly 2 markets', markets.length === 16)
check('market deadlines are launchedAt + 24h', markets.every((m) => m.deadlineAt === m.createdAt + 24 * 3_600_000))
check('all markets start unresolved with a price in (0,1)', markets.every((m) => !m.resolved && priceYes(m) > 0 && priceYes(m) < 1))
const again = marketsForLaunch(launches[0], Object.fromEntries(markets.map((m) => [m.id, m])))
check('restoring saved markets preserves LMSR state', again[0].qYes === markets[0].qYes && again[0].qNo === markets[0].qNo)

console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`)
process.exit(failures === 0 ? 0 : 1)
