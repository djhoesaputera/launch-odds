# LaunchOdds — Prediction Markets for Solana Launches

**Solana Foundation "Perps and Prediction Markets" hackathon, 1–8 Dec 2026.**
Main track, $50,000 prize pool. Built entirely during the hackathon window (2 Dec 2026).

> Traders already watch fresh pump.fun launches and bet on whether a coin migrates,
> 2x's, or hits a market-cap target in 24 hours — but today that bet only exists as
> buying the coin itself. **LaunchOdds turns it into YES/NO markets.**

## What it is

A web app that tracks newly launched Solana tokens and auto-creates two prediction
markets per launch:

- **"Will $TOKEN reach $100k market cap within 24h of launch?"**
- **"Will $TOKEN migrate to PumpSwap within 24h of launch?"**

Prices come from a transparent **LMSR** (Logarithmic Market Scoring Rule, b=100):
`price(YES) = e^(qY/b) / (e^(qY/b) + e^(qN/b))`. A winning share pays **$1**.
Markets resolve automatically from live data — market cap crossing the target, or
the pair's DEX changing off pump.fun — with every resolution written to a public
resolution log with its reason.

**Paper trading only.** You start with $10,000 virtual USDC. Wallet connect is
identity only (paste a Solana address or use a demo identity). No transaction is
ever created or signed and no real funds move.

## Why people would use it

- **The bet already exists, the market doesn't.** Launch watchers already have an
  opinion ("this one migrates", "this one dies at $40k"). LaunchOdds lets them
  express it without buying a token they don't want to hold.
- **Fast markets for a fast chain.** A 24-hour market only makes sense where
  launches happen in seconds and prices move in minutes — that is Solana.
- **No market-maker needed.** Markets write themselves the moment a token is
  detected, and the LMSR always quotes a price.
- **Verifiable settlement.** Resolution reads the same public market-cap /
  migration data anyone can check on DexScreener.

## What to build — how this maps to the hackathon

From the official page (hackathons.solana.com/hackathons/perps-and-prediction-markets):
- Wedge: **Prediction markets** — new market designs, AMMs and market makers,
  resolution and oracles, tools for creating markets.
- Judging question: *"could this be a real product that people will actually use?"*
  — real user and problem, working end-to-end demo, a reason it belongs on Solana,
  quality of execution.
- Submissions close **Tue 8 Dec 2026, 4:00pm ET** (9 Dec 04:00 WITA); judging
  through 15 Dec. One submission per team; at least one link (GitHub / live demo /
  video). Sponsor bounty (PREDICT pm-AMM, $1,000 investment, traction-weighted)
  deliberately **skipped**: it needs real on-chain traction, which this
  paper-trading build does not claim.

## Run it

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # tsc + vite production build -> dist/
npm run verify   # 23 logic checks (LMSR + settlement + feed), no browser needed
```

The app also runs from the static `dist/` output on any static host — no backend,
no secrets, no paid APIs. Live data comes from DexScreener's public API
(`api.dexscreener.com`, no key); if it is unreachable the app falls back to a
clearly-labelled **demo feed** of 8 seeded launches so the demo never breaks.

## Demo walkthrough (verified 2 Dec 2026)

1. Open the app — the feed loads live Solana launches from DexScreener
   (verified: 15 Solana profiles returned; e.g. a real token on PumpSwap at
   $79,603 mcap). If offline, the DEMO FEED badge shows instead.
2. Each launch card shows live market cap, a progress bar to $100k, the 24h
   countdown, and YES/NO prices.
3. Connect a wallet (or "Use demo identity") — identity only, nothing is signed.
4. Buy $100 of YES on a $100k-mcap market: the LMSR quotes ~150 shares, the
   price ticks up, balance drops by the exact cost, and the position appears in
   Portfolio with live PnL.
5. Sell anytime before resolution, or hold: when live market cap crosses $100k
   the market resolves YES and each share pays $1 (verified end-to-end in
   `scripts/e2e.ts`: $100 buy → $149.76 payout when the token moons).
6. Leaderboard ranks your paper PnL against seeded demo traders.

Verified: `npm run verify` — **23/23 checks pass** (LMSR invariants, settlement
rules, feed, market creation). `npm run build` — clean. Production build served
locally on port 8931 — index and JS bundle both HTTP 200. Live DexScreener pair
lookup verified from this machine.

## What was built during the hackathon

Everything in this repo: the React + TypeScript app, the LMSR engine
(`src/lib/amm.ts`), the DexScreener live feed with demo fallback
(`src/lib/feed.ts`), paper-trading portfolio + settlement (`src/lib/store.ts`,
`src/App.tsx`), and the verification scripts (`scripts/verify.ts`,
`scripts/e2e.ts`). No pre-existing project was extended.

## Known limits (honest)

- **Paper trading only.** A real-money version needs a Solana program (escrow +
  on-chain LMSR) and an oracle for market cap / migration — the AMM math here is
  already the same math that program would run.
- Live feed depends on DexScreener's public API rate limits; heavy traffic
  would need a keyed plan or Helius (free Developer plan is offered to
  hackathon participants).
- Migration detection keys off the pair's `dexId`; a token that migrates to a
  DEX DexScreener reports differently could resolve late.
- No real wallet adapter yet (identity-only connect) — deliberate, to keep the
  demo free of any real transaction.
