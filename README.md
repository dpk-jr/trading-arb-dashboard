# Trading Arb Dashboard

Multi-venue trading positions, PnL analytics, and cross-venue arbitrage monitor adapted from [Assetora](https://github.com/kargulstudio/assetora).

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

- **Real-time Portfolio Overview**: Total Equity, Net PnL (uPnL + rPnL), Active Exposure (Long/Short notional), and Top Arbitrage Spread with per-venue health & latency badges.
- **Dynamic PnL & Equity Curve**: Interactive SVG chart supporting `Cumulative PnL`, `Equity Curve`, and `Daily PnL` across `24H`, `7D`, `30D`, and `90D` with period comparison toggle and hover/touch/keyboard crosshair.
- **Multi-Tab Desk Monitor**:
  - **Open Positions**: Side, size, notional, entry vs. mark price, liquidation price, margin mode, and unrealized PnL.
  - **Arbitrage Scanner**: Cross-venue mark price spread (bps / %), funding rate spread APR, estimated net edge, and actionable signals.
  - **Trade History**: Recent fills across all venues with maker/taker role and realized PnL.
  - **Wallets & Margin**: Account-level equity, available collateral, and margin utilization.
- **Bilingual & Dual Theme**: Instant **English / Bahasa Indonesia** (`EN` / `ID`) toggle and **Light / Dark Mode** using custom teal & mint palette (`#021513`, `#07433F`, `#086057`, `#0C8076`, `#C6FFFC`).
- **CSV Export & Shortcuts**: Export active tab rows to CSV, search with `/`, toggle sidebar with `⌘B`.

## Run Locally

```bash
pnpm install
pnpm dev
```

## Deploy to Vercel

1. Push this repository to GitHub.
2. Import the repository in [Vercel](https://vercel.com/new).
3. Framework preset **Next.js** and package manager **pnpm** are auto-detected — no extra environment variables required.
