# MarketArena — 24/7 School & Club Trading Simulation Platform

**MarketArena** is a standalone, zero-dependency paper-trading simulation platform built for Investment Clubs, Business Management classes, and global student trading competitions.

It combines **Investopedia Stock Simulator's intuitive workflow** with **HyperStocks' 24/7 live Hyperliquid equity-perpetual market feed**, so students in **Asia** (and anywhere in the world) can trade US stocks, Asian equities, global indices, pre-IPO names, and macro **during normal waking hours — even when Wall Street is closed**.

> **Zero real money.** All trades are simulated tracked perpetuals in the app. No wallets, brokerage accounts, or API keys are required.

---

## Key Features

- **Per-Game Custom Rules (Locked for Fair Play):** Whoever starts a game chooses the exact starting cash, leverage/margin cap (`1×` Cash Only up to `20×` Perp), Isolated vs. Cross margin, short selling, limit/stop orders, max single-position %, fees, real hourly Hyperliquid funding rates, allowed asset buckets, trade-thesis requirement, and competition start/end dates. Every student who joins starts with identical conditions.
- **24/7 Global Markets (Strict School-Compliant Allowlist):** US Tech & Mega-Cap stocks (NVDA, AAPL, TSLA, MSFT, etc.), Asian & global stocks (BABA, Tencent, Samsung, SK Hynix, TSMC, CATL), Indices & ETFs (S&P 500, Nasdaq 100, Nikkei 225, KOSPI 200, KWEB), Macro (Gold, Oil, FX), and opt-in Pre-IPO benchmarks — with **US (Green Up)** and **Asia (Red Up)** color modes. **All cryptocurrency and virtual-currency contracts are strictly excluded.**
- **China & Student Privacy Compliance (PIPL-Aligned):**
  - Strictly non-profit educational simulation — **virtual funds only, zero real money, zero crypto, zero brokerage/investment advice**.
  - **Zero PII collected:** classroom nicknames/handles only (no real legal names, student IDs, phone numbers, or emails); zero trackers, zero third-party analytics, zero external CDNs.
  - Built-in bilingual **English / 简体中文** Educational Disclaimer (`public/terms.html`) & Privacy Policy (`public/privacy.html`) plus one-click student account deletion and teacher competition data purge.
  - Fast 4-second live-feed fallback to the built-in 24/7 Classroom Simulated Market Feed if external feeds are unreachable on restricted school Wi-Fi.
- **Server-Side 24/7 Risk Engine:** Limit/Stop order fills, Stop-Loss & Take-Profit execution, hourly funding accrual, automatic margin liquidations, and competition end-time freeze run 24/7 even when students close their laptops.
- **Competitive Multi-Metric Leaderboard:** Rank competitors by **Total Return %**, **Sharpe Ratio**, **Lowest Max Drawdown**, or **Win Rate**, benchmarked against the S&P 500.
- **Host / Teacher Command Center:** Manage join codes, pause/resume/end games, monitor open leverage and liquidations, read every student's pre-trade thesis rationales, and export **Standings CSV** and **Full Trade + Rationale Log CSV**.

---

## Quick Start (Local Mac / Classroom Wi-Fi)

Requires **Node.js 22.5+** (uses Node's built-in `node:sqlite`, `fetch`, and `WebSocket` — no `npm install` required!).

```bash
cd marketarena
npm start
```

Open **http://localhost:3470** in your browser.

On first launch, MarketArena seeds a sample public competition (`ARENA1`) and two demo logins so you can explore immediately:
- **Host account:** `teacher` / `arena2026`
- **Student account:** `alex_chen` / `demo1234`

You can also create your own Host/Student accounts and launch new private games right from the UI.

### Run Automated Tests

```bash
npm test
```

---

## Hosting on GitHub (GitHub Pages + Optional Multiplayer Backend)

### 1. Publish the Frontend Free on GitHub Pages
Push the `marketarena/` folder to a GitHub repository (`main` branch) and set **Settings → Pages → Source: Deploy from a branch → `main` / `/docs`**. Whenever you update `public/`, run `npm run build:pages` to refresh `docs/`.

- Out of the box (with no backend configured), the GitHub Pages site runs in **GitHub Pages Practice Sandbox Mode** — students can practice live 24/7 paper perpetuals and test custom game rules immediately in their browser.

### 2. Connect a Live Multiplayer Backend (for Real Student Competitions)
For shared class leaderboards, tamper-proof balances, and 24/7 server-side SL/TP/liquidation while students are offline, deploy this exact same GitHub repo to an Asia-low-latency host:

- **Fly.io (Singapore `sin` — recommended for Asia/Global):**
  ```bash
  fly launch --copy-config   # uses included fly.toml + Dockerfile
  fly volumes create marketarena_data --region sin --size 1
  fly deploy
  ```
- **Render (Singapore):** Connect your GitHub repo — Render auto-detects `render.yaml` and `Dockerfile`.

Then either share your deployed server URL directly (it serves the full UI + API together!) **or** set `API_BASE` in `public/config.js` (or click **⚙** in the app) to connect your GitHub Pages frontend to your live multiplayer server.
