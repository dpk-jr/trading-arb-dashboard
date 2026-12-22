# Trading Arb Dashboard

Multi-venue trading positions, PnL analytics, 90-day trade history, and cross-venue arbitrage monitor adapted from [Assetora](https://github.com/kargulstudio/assetora) and refined with [unslop](https://github.com/heydamir/unslop) (CC BY 4.0, @heydamir).

## Live Data Sources

Aggregated server-side via [`/api/dashboard`](app/api/dashboard/route.ts):

- **Lighter Core** (`https://mainnet.zklighter.elliot.ai`)
  - `0x197A283825E5BDE62BF5B5c704958E7dc889942F`
  - `0xD4eE2bb4fa6610d2f9da361B3BB398dfF34D95B4`
- **Lighter RH** (`https://api.rh.lighter.xyz`)
  - `0x8823a8c2291920eae9818cbb9443f29fb74bcde1`
  - `0x2a2814c095e40dfd8e67aaf1694644ec4a4e2872`
- **TxFlow** (`https://rpc.txflow.com/info`)
  - `0x197A283825E5BDE62BF5B5c704958E7dc889942F`
- **Arcus** (`https://api.arcus.xyz/v1`)
  - `0xD4eE2bb4fa6610d2f9da361B3BB398dfF34D95B4`

## Features

- **Minimalist White-First Light Mode & Matte Graphite Dark Mode**: Clean `#FFFFFF` dominant surfaces in Light Mode with quiet neutral hairlines and surgical `#0C8076` teal chart accent.
- **90-Day Paginated Trade History**: Fetches up to 90 days of fills across Lighter Core, Lighter RH, TxFlow, and Arcus with `7D` / `30D` / `90D` window filters, incremental pagination, and full CSV export.
- **Dynamic PnL & Equity Curve**: Interactive SVG chart supporting `Cumulative PnL`, `Equity Curve`, and `Daily PnL` across `24H`, `7D`, `30D`, and `90D`.
- **Cross-Venue Arbitrage Scanner**: Compares live mark prices and funding APR across venues with ticker-collision filtering.
- **Bilingual EN / ID**: Instant English and Bahasa Indonesia toggle.

## Deploy to Vercel

1. Import `dpk-jr/trading-arb-dashboard` in [Vercel](https://vercel.com/new).
2. Add the required Environment Variables in Vercel Project Settings before deploying:
   - `DASHBOARD_PASSWORD_HASH` (salted `scrypt:salt:key` hash; see `.env.example`)
   - `AUTH_SESSION_SECRET` (random >= 32-char secret for HMAC-SHA256 session signing)
3. Framework preset **Next.js** and package manager **pnpm** are auto-detected.
