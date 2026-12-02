import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { applyBuy, applySell, buyCost, maxAffordableShares, priceOf, priceYes, sellProceeds, settleMarket } from './lib/amm.ts'
import { loadFeed, type FeedResult } from './lib/feed.ts'
import { DEMO_TRADERS, clearIdentity, loadIdentity, loadPortfolio, loadSavedMarkets, marketsForLaunch, resetPortfolio, saveIdentity, saveMarkets, savePortfolio, type Identity } from './lib/store.ts'
import { fmtPct, fmtUsd, timeLeft, type Launch, type Market, type Outcome, type Portfolio } from './lib/types.ts'

type Tab = 'markets' | 'portfolio' | 'leaderboard' | 'how'

export default function App() {
  const [feed, setFeed] = useState<FeedResult | null>(null)
  const [markets, setMarkets] = useState<Market[]>([])
  const [portfolio, setPortfolio] = useState<Portfolio>(() => loadPortfolio())
  const [identity, setIdentity] = useState<Identity | null>(() => loadIdentity())
  const [tab, setTab] = useState<Tab>('markets')
  const [showWallet, setShowWallet] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const launchesRef = useRef<Map<string, Launch>>(new Map())

  const refresh = useCallback(async () => {
    const now = Date.now()
    const f = await loadFeed(now)
    setFeed(f)
    for (const l of f.launches) launchesRef.current.set(l.mint, l)
    const saved = loadSavedMarkets()
    const all = f.launches.flatMap((l) => marketsForLaunch(l, saved))
    // keep markets for launches that dropped out of the live feed (still tradeable until deadline)
    const seen = new Set(all.map((m) => m.id))
    for (const m of Object.values(saved)) {
      if (!seen.has(m.id) && !m.resolved) all.push(m)
    }
    setMarkets(all)
    saveMarkets(all)
  }, [])

  // Settle open markets against live launch data on every refresh.
  useEffect(() => {
    if (markets.length === 0) return
    const now = Date.now()
    let changed = false
    const next = markets.map((m) => {
      if (m.resolved) return m
      const live = launchesRef.current.get(m.mint)
      const res = settleMarket(m, live ? { marketCapUsd: live.marketCapUsd, dexId: live.dexId } : null, now)
      if (!res) return m
      changed = true
      return { ...m, resolved: true, outcome: res.outcome, resolutionReason: res.reason, resolvedAt: now }
    })
    if (!changed) return
    setMarkets(next)
    saveMarkets(next)
    setPortfolio((prev) => {
      const p: Portfolio = { ...prev, positions: [...prev.positions], settled: [...prev.settled] }
      for (const m of next) {
        if (!m.resolved || !m.outcome) continue
        if (prev.settled.some((s) => s.marketId === m.id)) continue
        const held = p.positions.filter((pos) => pos.marketId === m.id)
        let payout = 0
        for (const pos of held) {
          if (pos.outcome === m.outcome) payout += pos.shares * 1
        }
        if (held.length > 0) {
          p.positions = p.positions.filter((pos) => pos.marketId !== m.id)
          p.balanceUsd += payout
          p.settled.push({ marketId: m.id, question: m.question, outcome: m.outcome, payoutUsd: payout, at: now })
        }
      }
      savePortfolio(p)
      return p
    })
  }, [markets])

  useEffect(() => {
    refresh()
    const t = setInterval(refresh, 30_000)
    return () => clearInterval(t)
  }, [refresh])

  const openMarkets = markets.filter((m) => !m.resolved)
  const totalVolume = markets.reduce((s, m) => s + m.volumeUsd, 0)
  const myPositions = portfolio.positions
  const myPnl =
    portfolio.balanceUsd - 10_000 +
    myPositions.reduce((s, pos) => {
      const m = markets.find((x) => x.id === pos.marketId)
      return s + (m ? sellProceeds(m, pos.outcome, pos.shares) - pos.costUsd : 0)
    }, 0)

  function buy(market: Market, outcome: Outcome, amountUsd: number) {
    if (!identity) {
      setShowWallet(true)
      return
    }
    if (amountUsd <= 0 || amountUsd > portfolio.balanceUsd) {
      setError('Amount must be between $0.01 and your balance.')
      return
    }
    const shares = maxAffordableShares(market, outcome, amountUsd)
    if (shares <= 0) {
      setError('Amount too small to buy even 0.01 shares at this price.')
      return
    }
    const cost = buyCost(market, outcome, shares)
    const updated = applyBuy(market, outcome, shares)
    const nextMarkets = markets.map((m) => (m.id === market.id ? updated : m))
    setMarkets(nextMarkets)
    saveMarkets(nextMarkets)
    const p: Portfolio = { ...portfolio, balanceUsd: portfolio.balanceUsd - cost, positions: [...portfolio.positions], trades: [...portfolio.trades] }
    const existing = p.positions.find((x) => x.marketId === market.id && x.outcome === outcome)
    if (existing) {
      existing.shares += shares
      existing.costUsd += cost
    } else {
      p.positions.push({ marketId: market.id, outcome, shares, costUsd: cost })
    }
    p.trades.unshift({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      at: Date.now(),
      marketId: market.id,
      question: market.question,
      outcome,
      shares,
      pricePerShare: cost / shares,
      totalUsd: cost,
      side: 'BUY',
    })
    setPortfolio(p)
    savePortfolio(p)
    setError(null)
  }

  function sellAll(pos: { marketId: string; outcome: Outcome; shares: number; costUsd: number }) {
    const market = markets.find((m) => m.id === pos.marketId)
    if (!market || market.resolved) return
    const proceeds = sellProceeds(market, pos.outcome, pos.shares)
    const updated = applySell(market, pos.outcome, pos.shares)
    const nextMarkets = markets.map((m) => (m.id === market.id ? updated : m))
    setMarkets(nextMarkets)
    saveMarkets(nextMarkets)
    const p: Portfolio = {
      ...portfolio,
      balanceUsd: portfolio.balanceUsd + proceeds,
      positions: portfolio.positions.filter((x) => x !== pos),
      trades: [
        { id: `${Date.now()}-sell`, at: Date.now(), marketId: market.id, question: market.question, outcome: pos.outcome, shares: pos.shares, pricePerShare: proceeds / pos.shares, totalUsd: proceeds, side: 'SELL' },
        ...portfolio.trades,
      ],
    }
    setPortfolio(p)
    savePortfolio(p)
  }

  const leaderboard = useMemo(() => {
    const rows = DEMO_TRADERS.map((t) => ({ name: t.name, pnlUsd: t.pnlUsd, volumeUsd: t.volumeUsd, winRate: t.wins / t.trades, you: false }))
    rows.push({ name: identity ? `${identity.label} (you)` : 'You — connect wallet to appear', pnlUsd: myPnl, volumeUsd: portfolio.trades.reduce((s, t) => s + t.totalUsd, 0), winRate: 0, you: true })
    return rows.sort((a, b) => b.pnlUsd - a.pnlUsd)
  }, [identity, myPnl, portfolio.trades])

  return (
    <div className="app">
      <header>
        <div className="logo">
          Launch<span>Odds</span>
        </div>
        <div className="tagline">Prediction markets for new Solana launches — bet YES/NO on the next 100x or the next rug.</div>
        {feed && <span className={`badge ${feed.mode}`}>{feed.mode === 'live' ? '● LIVE FEED' : '○ DEMO FEED'}</span>}
        <button className={`wallet-btn ${identity ? 'connected' : ''}`} onClick={() => (identity ? (clearIdentity(), setIdentity(null)) : setShowWallet(true))}>
          {identity ? `${identity.address.slice(0, 4)}…${identity.address.slice(-4)} · ${fmtUsd(portfolio.balanceUsd)}` : 'Connect wallet'}
        </button>
      </header>

      <div className="stats">
        <div className="stat">
          <div className="v">{openMarkets.length}</div>
          <div className="k">open markets</div>
        </div>
        <div className="stat">
          <div className="v">{fmtUsd(totalVolume)}</div>
          <div className="k">paper volume (24h)</div>
        </div>
        <div className="stat">
          <div className="v">{feed?.launches.length ?? 0}</div>
          <div className="k">launches tracked</div>
        </div>
        <div className="stat">
          <div className="v" style={{ color: myPnl >= 0 ? 'var(--green)' : 'var(--red)' }}>
            {myPnl >= 0 ? '+' : ''}
            {fmtUsd(myPnl)}
          </div>
          <div className="k">your paper PnL</div>
        </div>
      </div>

      <div className="notice">
        <b>Paper trading only.</b> You start with $10,000 virtual USDC. No real money, no real transactions — wallet connect is identity only. Markets resolve automatically from live market-cap
        and migration data. Winning shares pay $1 each.
      </div>

      <div className="tabs">
        {(['markets', 'portfolio', 'leaderboard', 'how'] as Tab[]).map((t) => (
          <button key={t} className={`tab ${tab === t ? 'active' : ''}`} onClick={() => setTab(t)}>
            {t === 'markets' ? 'Markets' : t === 'portfolio' ? `Portfolio (${myPositions.length})` : t === 'leaderboard' ? 'Leaderboard' : 'How it works'}
          </button>
        ))}
        <button className="tab" onClick={refresh}>
          ↻ Refresh feed
        </button>
      </div>

      {error && (
        <div className="notice" style={{ borderColor: 'var(--red)' }}>
          {error}
        </div>
      )}

      {tab === 'markets' && (
        <>
          <h2>Fresh launches — auto-markets</h2>
          {markets.length === 0 && <p className="muted">Loading launches…</p>}
          <div className="grid">
            {markets.map((m) => (
              <MarketCard key={m.id} market={m} launch={launchesRef.current.get(m.mint)} onBuy={buy} connected={!!identity} />
            ))}
          </div>
          <h2>Resolution log</h2>
          {markets.filter((m) => m.resolved).length === 0 && <p className="muted">No markets resolved yet. Markets resolve when the target is hit or the 24h deadline passes.</p>}
          {markets
            .filter((m) => m.resolved)
            .map((m) => (
              <div key={m.id} className="pos-row">
                <span>
                  {m.question} — <b>{m.outcome}</b> · {m.resolutionReason}
                </span>
              </div>
            ))}
        </>
      )}

      {tab === 'portfolio' && (
        <>
          <h2>Your portfolio</h2>
          <div className="stats">
            <div className="stat">
              <div className="v">{fmtUsd(portfolio.balanceUsd)}</div>
              <div className="k">paper USDC balance</div>
            </div>
            <div className="stat">
              <div className="v" style={{ color: myPnl >= 0 ? 'var(--green)' : 'var(--red)' }}>
                {myPnl >= 0 ? '+' : ''}
                {fmtUsd(myPnl)}
              </div>
              <div className="k">total paper PnL</div>
            </div>
          </div>
          <button
            className="btn ghost"
            onClick={() => {
              const p = resetPortfolio()
              setPortfolio(p)
            }}
          >
            Reset paper portfolio ($10,000)
          </button>
          <h2>Open positions</h2>
          {myPositions.length === 0 && <p className="muted">No open positions yet. Buy YES or NO on any market above.</p>}
          {myPositions.map((pos) => {
            const m = markets.find((x) => x.id === pos.marketId)
            if (!m) return null
            const value = m.resolved ? 0 : sellProceeds(m, pos.outcome, pos.shares)
            const pnl = value - pos.costUsd
            return (
              <div key={`${pos.marketId}-${pos.outcome}`} className="pos-row">
                <span>
                  <b>{pos.outcome}</b> {pos.shares.toFixed(2)} shares · {m.question}
                  <br />
                  <span className="small">
                    cost {fmtUsd(pos.costUsd)} · now {fmtUsd(value)} ·{' '}
                    <span className={pnl >= 0 ? 'positive' : 'negative'}>
                      {pnl >= 0 ? '+' : ''}
                      {fmtUsd(pnl)}
                    </span>
                  </span>
                </span>
                <button className="btn ghost" disabled={m.resolved} onClick={() => sellAll(pos)}>
                  Sell
                </button>
              </div>
            )
          })}
          <h2>Settled payouts</h2>
          {portfolio.settled.length === 0 && <p className="muted">Nothing settled yet.</p>}
          {portfolio.settled.map((s) => (
            <div key={s.marketId} className="pos-row">
              <span>
                {s.question} — <b>{s.outcome}</b>
              </span>
              <b className={s.payoutUsd > 0 ? 'positive' : ''}>{fmtUsd(s.payoutUsd)}</b>
            </div>
          ))}
          <h2>Trade history</h2>
          {portfolio.trades.length === 0 && <p className="muted">No trades yet.</p>}
          {portfolio.trades.slice(0, 30).map((t) => (
            <div key={t.id} className="trade-row">
              <span>
                {t.side} {t.shares.toFixed(2)} {t.outcome} @ {fmtUsd(t.pricePerShare)} — {t.question}
              </span>
              <span>{fmtUsd(t.totalUsd)}</span>
            </div>
          ))}
        </>
      )}

      {tab === 'leaderboard' && (
        <>
          <h2>Top paper traders (24h)</h2>
          <p className="muted">Demo traders are seeded for the hackathon demo; your row updates live as you trade.</p>
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Trader</th>
                <th>PnL</th>
                <th>Volume</th>
              </tr>
            </thead>
            <tbody>
              {leaderboard.map((r, i) => (
                <tr key={r.name} style={r.you ? { background: 'var(--panel2)' } : undefined}>
                  <td>{i + 1}</td>
                  <td>{r.name}</td>
                  <td className={r.pnlUsd >= 0 ? 'positive' : 'negative'}>
                    {r.pnlUsd >= 0 ? '+' : ''}
                    {fmtUsd(r.pnlUsd)}
                  </td>
                  <td>{fmtUsd(r.volumeUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {tab === 'how' && (
        <>
          <h2>How LaunchOdds works</h2>
          <div className="notice">
            <b>1. Watch launches.</b> We track newly launched Solana tokens from DexScreener (live) — name, mint, price and market cap, refreshed every 30 seconds.
            When the public API is unreachable the app falls back to a clearly-labelled demo feed so the demo never breaks.
          </div>
          <div className="notice">
            <b>2. Markets write themselves.</b> Every launch automatically gets two YES/NO markets: “reach $100k market cap within 24h?” and “migrate to PumpSwap within 24h?”
            No one has to create or seed them by hand.
          </div>
          <div className="notice">
            <b>3. Prices come from an LMSR.</b> A Logarithmic Market Scoring Rule prices every share: price(YES) = e^(qY/b) / (e^(qY/b) + e^(qN/b)), b = 100. Buying moves the
            price, exactly like a real AMM. A winning share pays $1 at resolution — so a YES price of $0.62 means the market thinks there is a 62% chance.
          </div>
          <div className="notice">
            <b>4. Settlement is automatic and verifiable.</b> A market-cap market resolves YES the moment live market cap crosses the target, NO if the 24h deadline passes
            below it. A migration market resolves YES when the pair’s DEX stops being pump.fun. Every resolution is written to the resolution log with its reason.
          </div>
          <div className="notice">
            <b>Why Solana?</b> Launches happen in seconds, prices move in minutes, and a 24-hour market needs settlement data that is public and checkable on-chain.
            Solana’s launch velocity is the product — the same market on a slow chain would have nothing to bet on.
          </div>
          <div className="notice">
            <b>What this is not.</b> Paper trading only. No real funds move, wallet connect is identity only, and no transaction is ever signed. A real-money version would
            need a Solana program (escrow + LMSR on-chain) and an oracle for market-cap/migration — the AMM math here is already the same math that program would run.
          </div>
        </>
      )}

      {showWallet && (
        <WalletModal
          onClose={() => setShowWallet(false)}
          onConnect={(id) => {
            saveIdentity(id)
            setIdentity(id)
            setShowWallet(false)
          }}
        />
      )}
    </div>
  )
}

function MarketCard({ market, launch, onBuy, connected }: { market: Market; launch: Launch | undefined; onBuy: (m: Market, o: Outcome, usd: number) => void; connected: boolean }) {
  const [outcome, setOutcome] = useState<Outcome>('YES')
  const [amount, setAmount] = useState('10')
  const yes = priceYes(market)
  const now = Date.now()
  const progress = launch ? Math.min(1, launch.marketCapUsd / 100_000) : 0
  const amountNum = Number(amount) || 0
  const estShares = amountNum > 0 && !market.resolved ? maxAffordableShares(market, outcome, amountNum) : 0

  return (
    <div className={`card ${market.resolved ? 'resolved' : ''}`}>
      <div className="token-row">
        <div className="avatar">{market.symbol.slice(0, 2).toUpperCase()}</div>
        <div>
          <b>${market.symbol}</b> <span className="muted">· {market.tokenName}</span>
          <br />
          <span className="small">
            launched {launch ? new Date(launch.launchedAt).toLocaleTimeString() : '—'} · mcap {launch ? fmtUsd(launch.marketCapUsd) : '—'} · {launch?.dexId ?? '—'}
          </span>
        </div>
      </div>
      <h3>{market.question}</h3>
      <div className="small">
        {market.resolved ? (
          <>
            Resolved <b>{market.outcome}</b> — {market.resolutionReason}
          </>
        ) : (
          <>ends in {timeLeft(market.deadlineAt - now)} · volume {fmtUsd(market.volumeUsd)}</>
        )}
      </div>
      {market.kind === 'mcap' && (
        <div className="progress">
          <div style={{ width: `${Math.round(progress * 100)}%` }} />
        </div>
      )}
      <div className="prices">
        <div className="price yes">
          <div className="p">{fmtPct(yes)}</div>
          <div className="small">YES · {fmtUsd(priceOf(market, 'YES'))}</div>
        </div>
        <div className="price no">
          <div className="p">{fmtPct(1 - yes)}</div>
          <div className="small">NO · {fmtUsd(priceOf(market, 'NO'))}</div>
        </div>
      </div>
      {!market.resolved && (
        <>
          <div className="outcome-toggle">
            <button className={outcome === 'YES' ? 'sel-yes' : ''} onClick={() => setOutcome('YES')}>
              Buy YES
            </button>
            <button className={outcome === 'NO' ? 'sel-no' : ''} onClick={() => setOutcome('NO')}>
              Buy NO
            </button>
          </div>
          <div className="trade">
            <input type="number" min="0" step="1" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Amount (paper USDC)" aria-label="Amount in paper USDC" />
            <button className={`btn ${outcome === 'YES' ? 'yes' : 'no'}`} onClick={() => onBuy(market, outcome, amountNum)}>
              {connected ? 'Buy' : 'Connect to buy'}
            </button>
          </div>
          <div className="small" style={{ marginTop: 6 }}>
            ≈ {estShares.toFixed(2)} shares @ {fmtUsd(priceOf(market, outcome))} each · max win {fmtUsd(estShares)}
          </div>
        </>
      )}
    </div>
  )
}

function WalletModal({ onClose, onConnect }: { onClose: () => void; onConnect: (id: Identity) => void }) {
  const [addr, setAddr] = useState('')
  const [err, setErr] = useState('')
  const base58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3 style={{ marginTop: 0 }}>Connect wallet — identity only</h3>
        <p className="muted">
          LaunchOdds is paper trading. Connecting only identifies you on the leaderboard. No transaction is ever created or signed, and no real funds move.
        </p>
        <input value={addr} onChange={(e) => setAddr(e.target.value.trim())} placeholder="Paste your Solana address (e.g. Phantom / Solflare)" aria-label="Solana address" />
        {err && <div className="small" style={{ color: 'var(--red)' }}>{err}</div>}
        <div className="row">
          <button
            className="btn yes"
            style={{ flex: 1 }}
            onClick={() => {
              if (!base58.test(addr)) {
                setErr('That does not look like a Solana address (32–44 base58 characters).')
                return
              }
              onConnect({ address: addr, label: 'wallet' })
            }}
          >
            Connect
          </button>
          <button
            className="btn ghost"
            style={{ flex: 1 }}
            onClick={() => {
              const demo = `Demo${Math.random().toString(36).slice(2, 8)}${'x'.repeat(28)}`.slice(0, 44)
              onConnect({ address: demo, label: 'demo' })
            }}
          >
            Use demo identity
          </button>
        </div>
        <div className="row">
          <button className="btn ghost" style={{ flex: 1 }} onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  )
}
