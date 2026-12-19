/* MarketArena Static GitHub Pages Sandbox Engine (Full Feature Parity + China-Compliant Curated Allowlist)
   - Zero crypto/virtual-currency assets, zero crypto-exchange branding
   - Fast 4-second live-feed detection with seamless 24/7 Classroom Simulated Market fallback for Mainland China networks
   - Full order parity: Market/Limit/Stop, Opposite-Side Reduce/Close/Flip, SL/TP & Liquidation monitoring, Host Controls, Safe CSV Export */
(function (global) {
  const STORAGE_KEY = 'marketarena_sandbox_v2';

  const FEED_LABELS = {
    stock: '24/7 Equity Feed',
    index: '24/7 Index & ETF Feed',
    macro: '24/7 Macro & Commodity Feed',
    preipo: '24/7 Private Valuation Feed',
  };

  // Curated Non-Crypto Allowlist (mirrors server/marketRelay.js)
  const CURATED_ASSETS = {
    NVDA: { name: 'NVIDIA Corp.', cat: 'stock', region: 'global' },
    AAPL: { name: 'Apple Inc.', cat: 'stock', region: 'global' },
    MSFT: { name: 'Microsoft Corp.', cat: 'stock', region: 'global' },
    AMZN: { name: 'Amazon.com, Inc.', cat: 'stock', region: 'global' },
    GOOGL: { name: 'Alphabet Inc.', cat: 'stock', region: 'global' },
    META: { name: 'Meta Platforms, Inc.', cat: 'stock', region: 'global' },
    TSLA: { name: 'Tesla, Inc.', cat: 'stock', region: 'global' },
    AMD: { name: 'Advanced Micro Devices', cat: 'stock', region: 'global' },
    AVGO: { name: 'Broadcom Inc.', cat: 'stock', region: 'global' },
    ARM: { name: 'Arm Holdings plc', cat: 'stock', region: 'global' },
    ASML: { name: 'ASML Holding N.V.', cat: 'stock', region: 'global' },
    INTC: { name: 'Intel Corp.', cat: 'stock', region: 'global' },
    MU: { name: 'Micron Technology, Inc.', cat: 'stock', region: 'global' },
    QCOM: { name: 'Qualcomm Inc.', cat: 'stock', region: 'global' },
    ORCL: { name: 'Oracle Corp.', cat: 'stock', region: 'global' },
    PLTR: { name: 'Palantir Technologies', cat: 'stock', region: 'global' },
    CRWD: { name: 'CrowdStrike Holdings', cat: 'stock', region: 'global' },
    NFLX: { name: 'Netflix, Inc.', cat: 'stock', region: 'global' },
    COST: { name: 'Costco Wholesale Corp.', cat: 'stock', region: 'global' },
    LLY: { name: 'Eli Lilly & Co.', cat: 'stock', region: 'global' },
    CVX: { name: 'Chevron Corp.', cat: 'stock', region: 'global' },
    RKLB: { name: 'Rocket Lab USA, Inc.', cat: 'stock', region: 'global' },
    TSM: { name: 'TSMC (Taiwan Semi)', cat: 'stock', region: 'asia' },
    BABA: { name: 'Alibaba Group', cat: 'stock', region: 'asia' },
    TCNT: { name: 'Tencent Holdings', cat: 'stock', region: 'asia' },
    TENCENT: { name: 'Tencent Holdings', cat: 'stock', region: 'asia' },
    XIAOMI: { name: 'Xiaomi Corp.', cat: 'stock', region: 'asia' },
    CATL: { name: 'CATL (Contemporary Amperex)', cat: 'stock', region: 'asia' },
    SMSN: { name: 'Samsung Electronics', cat: 'stock', region: 'asia' },
    SKHX: { name: 'SK Hynix Inc.', cat: 'stock', region: 'asia' },
    SKHY: { name: 'SK Hynix (ADR)', cat: 'stock', region: 'asia' },
    KIOXIA: { name: 'Kioxia Holdings', cat: 'stock', region: 'asia' },
    SOFTBANK: { name: 'SoftBank Group', cat: 'stock', region: 'asia' },
    HYUNDAI: { name: 'Hyundai Motor Co.', cat: 'stock', region: 'asia' },
    NAVER: { name: 'NAVER Corp.', cat: 'stock', region: 'asia' },
    RELIANCE: { name: 'Reliance Industries', cat: 'stock', region: 'asia' },
    SP500: { name: 'S&P 500 Index', cat: 'index', region: 'global' },
    US500: { name: 'S&P 500 Index', cat: 'index', region: 'global' },
    USA500: { name: 'S&P 500 Index', cat: 'index', region: 'global' },
    USA100: { name: 'Nasdaq 100 Index', cat: 'index', region: 'global' },
    USTECH: { name: 'US Tech 100 Index', cat: 'index', region: 'global' },
    SMALL2000: { name: 'Russell 2000 Index', cat: 'index', region: 'global' },
    MAG7: { name: 'Magnificent 7 Index', cat: 'index', region: 'global' },
    SMH: { name: 'VanEck Semiconductor ETF', cat: 'index', region: 'global' },
    TLT: { name: '20+ Yr US Treasury ETF', cat: 'index', region: 'global' },
    JP225: { name: 'Nikkei 225 Index (Japan)', cat: 'index', region: 'asia' },
    JPN225: { name: 'Nikkei 225 Index (Japan)', cat: 'index', region: 'asia' },
    KR200: { name: 'KOSPI 200 Index (Korea)', cat: 'index', region: 'asia' },
    NIFTY: { name: 'Nifty 50 Index (India)', cat: 'index', region: 'asia' },
    KWEB: { name: 'China Internet ETF', cat: 'index', region: 'asia' },
    EWJ: { name: 'MSCI Japan ETF', cat: 'index', region: 'asia' },
    EWY: { name: 'MSCI South Korea ETF', cat: 'index', region: 'asia' },
    EWT: { name: 'MSCI Taiwan ETF', cat: 'index', region: 'asia' },
    GOLD: { name: 'Gold Spot', cat: 'macro', region: 'global' },
    SILVER: { name: 'Silver Spot', cat: 'macro', region: 'global' },
    CL: { name: 'WTI Crude Oil', cat: 'macro', region: 'global' },
    OIL: { name: 'WTI Crude Oil', cat: 'macro', region: 'global' },
    USOIL: { name: 'WTI Crude Oil', cat: 'macro', region: 'global' },
    COPPER: { name: 'Copper', cat: 'macro', region: 'global' },
    NATGAS: { name: 'Natural Gas', cat: 'macro', region: 'global' },
    EUR: { name: 'EUR / USD', cat: 'macro', region: 'global' },
    GBP: { name: 'GBP / USD', cat: 'macro', region: 'global' },
    JPY: { name: 'USD / JPY', cat: 'macro', region: 'asia' },
    UNITREE: { name: 'Unitree Robotics (688836.SS)', cat: 'stock', region: 'asia' },
    MINIMAX: { name: 'MiniMax Group (00100.HK)', cat: 'stock', region: 'asia' },
    ZHIPU: { name: 'Zhipu AI / Z.AI (2513.HK)', cat: 'stock', region: 'asia' },
    CBRS: { name: 'Cerebras Systems', cat: 'stock', region: 'us' },
    OPENAI: { name: 'OpenAI (Pre-IPO Benchmark)', cat: 'preipo', region: 'global' },
    SPACEX: { name: 'SpaceX (Pre-IPO Benchmark)', cat: 'preipo', region: 'global' },
    ANTHROPIC: { name: 'Anthropic (Pre-IPO Benchmark)', cat: 'preipo', region: 'global' },
  };

  function uid(p) {
    return `${p}_${Math.random().toString(36).slice(2, 10)}`;
  }

  function csvSafe(v) {
    let s = v === null || v === undefined ? '' : String(v);
    const isPlainNumber = /^-?\d+(\.\d+)?$/.test(s);
    if (!isPlainNumber && (/^[\s]*[=+\-@]/.test(s) || /^[\t\r\n]/.test(s))) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  class SandboxEngine {
    constructor() {
      this.marketsById = new Map();
      this.primaryByTicker = new Map();
      this.mode = 'demo';
      this.onTickCb = null;
      this._demoTimer = null;
      this.state = this._loadState();
      this._seedFallbackMarkets();
    }

    _seedFallbackMarkets() {
      const seed = [
        { id: 'xyz:NVDA', ticker: 'NVDA', price: 148.5, prevDayPx: 144.8, dayNtlVlm: 85e6, funding: 0.000012, maxLeverage: 20 },
        { id: 'xyz:AAPL', ticker: 'AAPL', price: 234.2, prevDayPx: 231.9, dayNtlVlm: 42e6, funding: 0.00001, maxLeverage: 20 },
        { id: 'xyz:TSLA', ticker: 'TSLA', price: 342.8, prevDayPx: 335.1, dayNtlVlm: 74e6, funding: 0.000018, maxLeverage: 20 },
        { id: 'xyz:MSFT', ticker: 'MSFT', price: 432.6, prevDayPx: 429.4, dayNtlVlm: 31e6, funding: 0.000009, maxLeverage: 20 },
        { id: 'xyz:AMZN', ticker: 'AMZN', price: 214.15, prevDayPx: 211.0, dayNtlVlm: 28e6, funding: 0.00001, maxLeverage: 20 },
        { id: 'xyz:GOOGL', ticker: 'GOOGL', price: 184.9, prevDayPx: 186.2, dayNtlVlm: 24e6, funding: 0.000008, maxLeverage: 20 },
        { id: 'xyz:META', ticker: 'META', price: 598.4, prevDayPx: 591.2, dayNtlVlm: 26e6, funding: 0.000011, maxLeverage: 20 },
        { id: 'xyz:TSM', ticker: 'TSM', price: 352.0, prevDayPx: 346.5, dayNtlVlm: 18e6, funding: 0.00001, maxLeverage: 15 },
        { id: 'xyz:BABA', ticker: 'BABA', price: 89.9, prevDayPx: 88.2, dayNtlVlm: 16e6, funding: 0.000009, maxLeverage: 10 },
        { id: 'xyz:TCNT', ticker: 'TCNT', price: 54.6, prevDayPx: 53.9, dayNtlVlm: 12e6, funding: 0.000008, maxLeverage: 10 },
        { id: 'xyz:SMSN', ticker: 'SMSN', price: 134.7, prevDayPx: 132.9, dayNtlVlm: 10e6, funding: 0.000005, maxLeverage: 10 },
        { id: 'xyz:SKHX', ticker: 'SKHX', price: 835.6, prevDayPx: 822.4, dayNtlVlm: 9e6, funding: 0.000011, maxLeverage: 10 },
        { id: 'xyz:CATL', ticker: 'CATL', price: 36.4, prevDayPx: 35.8, dayNtlVlm: 7e6, funding: 0.000006, maxLeverage: 10 },
        { id: 'xyz:SP500', ticker: 'SP500', price: 6025, prevDayPx: 5998, dayNtlVlm: 65e6, funding: 0.000008, maxLeverage: 20 },
        { id: 'xyz:USA100', ticker: 'USA100', price: 21140, prevDayPx: 20980, dayNtlVlm: 58e6, funding: 0.00001, maxLeverage: 20 },
        { id: 'xyz:JP225', ticker: 'JP225', price: 58937.5, prevDayPx: 58450, dayNtlVlm: 14e6, funding: 0.000006, maxLeverage: 15 },
        { id: 'xyz:KR200', ticker: 'KR200', price: 764.65, prevDayPx: 758.2, dayNtlVlm: 8e6, funding: 0.000005, maxLeverage: 15 },
        { id: 'xyz:KWEB', ticker: 'KWEB', price: 32.15, prevDayPx: 31.4, dayNtlVlm: 11e6, funding: 0.000007, maxLeverage: 10 },
        { id: 'xyz:GOLD', ticker: 'GOLD', price: 2685.5, prevDayPx: 2668, dayNtlVlm: 48e6, funding: 0.000007, maxLeverage: 20 },
        { id: 'xyz:CL', ticker: 'CL', price: 70.45, prevDayPx: 71.2, dayNtlVlm: 19e6, funding: 0.000004, maxLeverage: 15 },
        { id: 'xyz:JPY', ticker: 'JPY', price: 151.4, prevDayPx: 152.1, dayNtlVlm: 12e6, funding: -0.000005, maxLeverage: 20 },
        { id: 'vntl:OPENAI', ticker: 'OPENAI', price: 305.0, prevDayPx: 298.0, dayNtlVlm: 13e6, funding: 0.000015, maxLeverage: 5 },
        { id: 'vntl:SPACEX', ticker: 'SPACEX', price: 225.0, prevDayPx: 221.5, dayNtlVlm: 11.5e6, funding: 0.000014, maxLeverage: 5 },
      ];
      for (const s of seed) {
        const meta = CURATED_ASSETS[s.ticker];
        if (!meta) continue;
        const m = {
          id: s.id,
          feedLabel: FEED_LABELS[meta.cat],
          ticker: s.ticker,
          companyName: meta.name,
          category: meta.cat,
          region: meta.region,
          price: s.price,
          markPx: s.price,
          oraclePx: s.price,
          prevDayPx: s.prevDayPx,
          change24h: s.price - s.prevDayPx,
          change24hPct: ((s.price - s.prevDayPx) / s.prevDayPx) * 100,
          dayNtlVlm: s.dayNtlVlm,
          funding: s.funding,
          maxLeverage: s.maxLeverage,
          isPrimary: true,
        };
        this.marketsById.set(m.id, m);
        this.primaryByTicker.set(m.ticker, m);
      }
    }

    async refreshLiveMarkets() {
      if (!global.HS || !global.HS.fetchAllHip3Markets) {
        this._startDemoTicks();
        return this.listMarkets();
      }
      try {
        // Fast 4-second timeout so Mainland China networks without external feed access never hang
        const res = await Promise.race([
          global.HS.fetchAllHip3Markets(),
          new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 4000)),
        ]);
        const markets = res?.markets || [];
        if (markets.length > 0) {
          const nextById = new Map();
          const nextPrimary = new Map();
          for (const raw of markets) {
            const ticker = String(raw.ticker || '').toUpperCase();
            const meta = CURATED_ASSETS[ticker];
            if (!meta) continue; // strict non-crypto allowlist
            if ((raw.dayNtlVlm || 0) < 100) continue;
            const m = {
              id: raw.id,
              feedLabel: FEED_LABELS[meta.cat],
              ticker,
              companyName: meta.name,
              category: meta.cat,
              region: meta.region,
              price: raw.price,
              markPx: raw.markPx || raw.price,
              oraclePx: raw.oraclePx || raw.price,
              prevDayPx: raw.prevDayPx || raw.price,
              change24h: raw.change24h || 0,
              change24hPct: raw.change24hPct || 0,
              dayNtlVlm: raw.dayNtlVlm || 0,
              funding: raw.funding || 0,
              maxLeverage: Math.min(20, raw.maxLeverage || 10),
              isPrimary: false,
            };
            nextById.set(m.id, m);
            const prev = nextPrimary.get(ticker);
            if (!prev || m.dayNtlVlm > prev.dayNtlVlm) nextPrimary.set(ticker, m);
          }
          if (nextPrimary.size >= 10) {
            for (const m of nextPrimary.values()) m.isPrimary = true;
            this.marketsById = nextById;
            this.primaryByTicker = nextPrimary;
            this.mode = 'live';
            return this.listMarkets();
          }
        }
      } catch (_) {}
      this.mode = 'demo';
      this._startDemoTicks();
      return this.listMarkets();
    }

    _startDemoTicks() {
      if (this._demoTimer) return;
      this._demoTimer = setInterval(() => {
        if (this.mode === 'live') return;
        const updates = {};
        for (const m of this.marketsById.values()) {
          const vol = m.category === 'index' ? 0.0004 : 0.0008;
          const nextPx = Math.max(0.01, Number((m.price * (1 + (Math.random() - 0.5) * 2 * vol)).toFixed(m.price >= 100 ? 2 : 4)));
          m.price = nextPx;
          m.markPx = nextPx;
          m.oraclePx = nextPx;
          m.change24h = nextPx - m.prevDayPx;
          m.change24hPct = m.prevDayPx > 0 ? (m.change24h / m.prevDayPx) * 100 : 0;
          updates[m.id] = nextPx;
        }
        this._evaluateAllGames();
        this.onTickCb?.({ type: 'ticks', prices: updates, mode: this.mode });
      }, 2800);
    }

    listMarkets(categories = null) {
      let arr = Array.from(this.primaryByTicker.values());
      if (Array.isArray(categories) && categories.length > 0) {
        const set = new Set(categories);
        arr = arr.filter((m) => set.has(m.category));
      }
      return arr.sort((a, b) => b.dayNtlVlm - a.dayNtlVlm);
    }

    getMarket(sym) {
      return this.marketsById.get(sym) || this.primaryByTicker.get(String(sym || '').toUpperCase()) || null;
    }

    getSyntheticCandles(symbolId, interval = '15m', bars = 160) {
      const m = this.getMarket(symbolId);
      const basePx = m ? m.price : 100;
      const stepMap = { '1m': 60_000, '5m': 300_000, '15m': 900_000, '1h': 3_600_000, '4h': 14_400_000, '1d': 86_400_000, '1w': 604_800_000 };
      const step = stepMap[interval] || 900_000;
      const count = Math.min(365, Math.max(60, Number(bars) || 160));
      const end = Date.now();
      const start = end - count * step;
      const out = [];
      let cur = basePx * 0.97;
      const drift = (basePx - cur) / count;
      for (let i = 0; i < count; i++) {
        const open = cur;
        const close = i === count - 1 ? basePx : Math.max(0.01, open + drift + (Math.sin(i * 0.35) * 0.003 + (Math.random() - 0.5) * 0.006) * open);
        out.push({
          t: start + i * step,
          o: Number(open.toFixed(4)),
          h: Number((Math.max(open, close) * 1.002).toFixed(4)),
          l: Number((Math.min(open, close) * 0.998).toFixed(4)),
          c: Number(close.toFixed(4)),
          v: Math.round(1500 + Math.random() * 12000),
        });
        cur = close;
      }
      return out;
    }

    getSyntheticOrderBook(symbolId) {
      const m = this.getMarket(symbolId);
      const px = m ? m.price : 100;
      const spread = px * 0.0004;
      const bids = [];
      const asks = [];
      for (let i = 0; i < 8; i++) {
        bids.push({ px: Number((px - spread * (i + 0.5)).toFixed(px >= 100 ? 2 : 4)), sz: Number((40 + i * 18).toFixed(2)) });
        asks.push({ px: Number((px + spread * (i + 0.5)).toFixed(px >= 100 ? 2 : 4)), sz: Number((38 + i * 17).toFixed(2)) });
      }
      return { bids, asks };
    }

    _loadState() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) return JSON.parse(raw);
      } catch (_) {}
      const now = Date.now();
      const defaultGameId = 'gam_sandbox_default';
      return {
        user: { id: 'usr_sandbox', username: 'sandbox_trader', displayName: 'You (Sandbox)', role: 'host' },
        games: [
          {
            id: defaultGameId,
            name: 'MarketArena 24/7 Practice League',
            description: 'Virtual educational practice mode in your browser. Create custom competitions or connect a hosted classroom server in Settings.',
            joinCode: 'LOCAL1',
            visibility: 'public',
            creatorId: 'usr_sandbox',
            hostName: 'You (Sandbox)',
            status: 'active',
            startAt: now - 3600_000,
            endAt: now + 30 * 24 * 3600_000,
            startingCash: 100000,
            marginEnabled: true,
            marginMode: 'isolated',
            maxLeverage: 5,
            maintenanceMarginRate: 0.05,
            allowShorting: true,
            allowLimitOrders: true,
            feeBps: 5,
            fundingEnabled: true,
            maxPositionPct: 50,
            allowedCategories: ['stock', 'index', 'macro'],
            rationaleMode: 'optional',
            portfolioVisibility: 'visible',
            allowReset: true,
            benchmarkSymbol: 'SP500',
            benchmarkStartPx: 6025,
            isJoined: true,
            isHost: true,
            participantCount: 4,
          },
        ],
        accounts: {
          [defaultGameId]: {
            cashBalance: 100000,
            realizedPnl: 0,
            totalFeesPaid: 0,
            totalFundingPaid: 0,
            tradeCount: 0,
            winCount: 0,
            lossCount: 0,
            liquidationCount: 0,
            peakEquity: 100000,
            maxDrawdownPct: 0,
            positions: [],
            openOrders: [],
            trades: [],
            snapshots: [{ equity: 100000, cash_balance: 100000, unrealized_pnl: 0, benchmark_px: 6025, recorded_at: now }],
          },
        },
      };
    }

    _save() {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state)); } catch (_) {}
    }

    createGame(payload) {
      const now = Date.now();
      const id = uid('gam');
      const startingCash = Math.max(1000, Number(payload.startingCash) || 100000);
      const marginEnabled = payload.marginEnabled !== false;
      const validCats = ['stock', 'index', 'macro', 'preipo'];
      const cats = (Array.isArray(payload.allowedCategories) ? payload.allowedCategories : ['stock', 'index']).filter((c) => validCats.includes(c));
      const g = {
        id,
        name: String(payload.name || 'Custom Arena').trim(),
        description: String(payload.description || '').trim(),
        joinCode: String(payload.joinCode || Math.random().toString(36).slice(2, 8)).toUpperCase(),
        visibility: payload.visibility === 'public' ? 'public' : 'private',
        creatorId: this.state.user.id,
        hostName: this.state.user.displayName,
        status: 'active',
        startAt: payload.startAt ? new Date(payload.startAt).getTime() : now,
        endAt: payload.endAt ? new Date(payload.endAt).getTime() : now + 14 * 24 * 3600_000,
        startingCash,
        marginEnabled,
        marginMode: payload.marginMode === 'cross' ? 'cross' : 'isolated',
        maxLeverage: marginEnabled ? Math.min(20, Math.max(1, Number(payload.maxLeverage) || 5)) : 1,
        maintenanceMarginRate: 0.05,
        allowShorting: payload.allowShorting !== false,
        allowLimitOrders: payload.allowLimitOrders !== false,
        feeBps: Math.max(0, Number(payload.feeBps ?? 5)),
        fundingEnabled: payload.fundingEnabled !== false,
        maxPositionPct: Math.min(100, Math.max(10, Number(payload.maxPositionPct ?? 50))),
        allowedCategories: cats.length ? cats : ['stock', 'index'],
        rationaleMode: payload.rationaleMode || 'optional',
        portfolioVisibility: payload.portfolioVisibility || 'hidden',
        allowReset: Boolean(payload.allowReset),
        benchmarkSymbol: 'SP500',
        benchmarkStartPx: this.getMarket('SP500')?.price || 6025,
        isJoined: true,
        isHost: true,
        participantCount: 4,
      };
      this.state.games.unshift(g);
      this.state.accounts[id] = {
        cashBalance: startingCash,
        realizedPnl: 0,
        totalFeesPaid: 0,
        totalFundingPaid: 0,
        tradeCount: 0,
        winCount: 0,
        lossCount: 0,
        liquidationCount: 0,
        peakEquity: startingCash,
        maxDrawdownPct: 0,
        positions: [],
        openOrders: [],
        trades: [],
        snapshots: [{ equity: startingCash, cash_balance: startingCash, unrealized_pnl: 0, benchmark_px: g.benchmarkStartPx, recorded_at: now }],
      };
      this._save();
      return { game: g };
    }

    deleteGame(gameId) {
      this.state.games = this.state.games.filter((g) => g.id !== gameId);
      delete this.state.accounts[gameId];
      this._save();
      return { ok: true };
    }

    setGameStatus(gameId, status) {
      const g = this.state.games.find((x) => x.id === gameId);
      if (g) {
        if (status === 'ended' && g.status !== 'ended') {
          const pf = this.getPortfolio(gameId, { useLiveMarks: true });
          const a = this.state.accounts[gameId];
          if (a) {
            a.snapshots.push({
              equity: pf.account.equity,
              cash_balance: a.cashBalance,
              unrealized_pnl: pf.account.totalUnrealizedPnl,
              benchmark_px: this.getMarket('SP500')?.price || 6025,
              recorded_at: Date.now(),
            });
            a.openOrders = [];
          }
        }
        g.status = status;
      }
      this._save();
      return { game: g };
    }

    resetAccount(gameId) {
      const g = this.state.games.find((x) => x.id === gameId);
      if (!g) throw new Error('Game not found.');
      const now = Date.now();
      this.state.accounts[g.id] = {
        cashBalance: g.startingCash,
        realizedPnl: 0,
        totalFeesPaid: 0,
        totalFundingPaid: 0,
        tradeCount: 0,
        winCount: 0,
        lossCount: 0,
        liquidationCount: 0,
        peakEquity: g.startingCash,
        maxDrawdownPct: 0,
        positions: [],
        openOrders: [],
        trades: [],
        snapshots: [{ equity: g.startingCash, cash_balance: g.startingCash, unrealized_pnl: 0, benchmark_px: this.getMarket('SP500')?.price || 6025, recorded_at: now }],
      };
      this._save();
      return { ok: true };
    }

    getPortfolio(gameId, { useLiveMarks = false } = {}) {
      const game = this.state.games.find((g) => g.id === gameId) || this.state.games[0];
      const a = this.state.accounts[game.id];
      const prelim = a.positions.map((p) => {
        const m = this.getMarket(p.symbolId) || this.getMarket(p.ticker);
        const px = m ? m.markPx || m.price : p.entryPrice;
        const dir = p.side === 'short' ? -1 : 1;
        const unrealizedPnl = (px - p.entryPrice) * p.qty * dir;
        const mmr = Math.min(0.05, 0.5 / Math.max(1, p.leverage));
        const maintenanceMargin = p.entryPrice * p.qty * mmr;
        const positionEquity = p.allocatedMargin + unrealizedPnl;
        return { ...p, markPrice: px, notional: px * p.qty, unrealizedPnl, netUnrealizedPnl: unrealizedPnl, positionEquity, roePct: p.allocatedMargin > 0 ? (unrealizedPnl / p.allocatedMargin) * 100 : 0, maintenanceMargin };
      });
      const hasRisky = prelim.some((p) => p.leverage > 1 || p.side === 'short') || (game.marginMode === 'cross' && a.cashBalance < 0);
      const totalOtherNet = prelim.reduce((s, p) => s + p.positionEquity - p.maintenanceMargin, 0);
      const positions = prelim.map((p) => {
        let estLiqPrice = null;
        if (p.leverage > 1 || p.side === 'short' || (game.marginMode === 'cross' && hasRisky)) {
          const crossExtra = game.marginMode === 'cross' ? a.cashBalance + (totalOtherNet - (p.positionEquity - p.maintenanceMargin)) : 0;
          const buf = p.allocatedMargin + crossExtra;
          estLiqPrice =
            p.side === 'long'
              ? Math.max(0, p.entryPrice - (buf - p.maintenanceMargin) / p.qty) || null
              : Math.max(0, p.entryPrice + (buf - p.maintenanceMargin) / p.qty);
        }
        return { ...p, estLiqPrice };
      });
      const marginUsed = positions.reduce((s, p) => s + p.allocatedMargin, 0);
      const totalUnrealizedPnl = positions.reduce(
        (s, p) => s + (p.marginMode === 'isolated' ? Math.max(-p.allocatedMargin, p.netUnrealizedPnl) : p.netUnrealizedPnl),
        0
      );
      const totalMaintenanceMargin = positions.reduce(
        (s, p) => s + (p.leverage > 1 || p.side === 'short' || (game.marginMode === 'cross' && hasRisky) ? p.maintenanceMargin : 0),
        0
      );
      let equity = Math.max(0, a.cashBalance + marginUsed + totalUnrealizedPnl);
      let displayCash = a.cashBalance;
      let displayUnrealized = totalUnrealizedPnl;
      if (game.status === 'ended' && !useLiveMarks && a.snapshots.length > 0) {
        const lastSnap = a.snapshots[a.snapshots.length - 1];
        equity = Math.max(0, Number(lastSnap.equity));
        displayCash = Number(lastSnap.cash_balance);
        displayUnrealized = Number(lastSnap.unrealized_pnl);
      }
      if (equity > a.peakEquity) a.peakEquity = equity;
      const dd = a.peakEquity > 0 ? ((a.peakEquity - equity) / a.peakEquity) * 100 : 0;
      if (dd > a.maxDrawdownPct) a.maxDrawdownPct = dd;
      const totalReturnDollar = equity - game.startingCash;
      const totalReturnPct = (totalReturnDollar / game.startingCash) * 100;
      return {
        game,
        account: {
          ...a,
          cashBalance: displayCash,
          equity,
          startingCash: game.startingCash,
          marginUsed,
          totalMaintenanceMargin,
          totalUnrealizedPnl: displayUnrealized,
          buyingPower: Math.max(0, displayCash * (game.marginEnabled ? game.maxLeverage : 1)),
          marginUsagePct: equity > 0 ? Math.min(100, (marginUsed / equity) * 100) : 0,
          effectiveLeverage: equity > 0 ? positions.reduce((s, p) => s + p.notional, 0) / equity : 0,
          totalReturnDollar,
          totalReturnPct,
          change24hDollar: totalReturnDollar,
          change24hPct: totalReturnPct,
          positions,
        },
        openOrders: a.openOrders,
        trades: a.trades,
        snapshots: a.snapshots,
        fundingLogs: [],
      };
    }

    _executeFill(game, a, m, params) {
      const backup = JSON.parse(JSON.stringify(a));
      try {
        return this._executeFillInner(game, a, m, params);
      } catch (err) {
        Object.assign(a, backup);
        throw err;
      }
    }

    _executeFillInner(game, a, m, { side, qty, leverage, fillPrice, stopLoss, takeProfit, reduceOnly = false, rationale, actionLabel }) {
      const px = fillPrice || m.markPx || m.price;
      const feeRate = (game.feeBps || 0) / 10_000;
      const maxLev = Math.min(game.marginEnabled ? game.maxLeverage : 1, m.maxLeverage || 20);
      const existingIdx = a.positions.findIndex((p) => p.symbolId === m.id);
      const existing = existingIdx >= 0 ? a.positions[existingIdx] : null;

      // Opposite side -> close/reduce/flip
      if (existing && existing.side !== side) {
        const closeQty = Math.abs(qty - existing.qty) <= 1e-8 ? existing.qty : Math.min(existing.qty, qty);
        const remainQty = Math.max(0, existing.qty - closeQty);
        const leftover = reduceOnly ? 0 : Math.max(0, qty - closeQty);
        const closeRatio = closeQty / existing.qty;
        const releasedMargin = existing.allocatedMargin * closeRatio;
        const releasedEntryFee = Number(existing.entryFee || 0) * closeRatio;
        const fee = closeQty * px * feeRate;
        const dir = existing.side === 'short' ? -1 : 1;
        const netPnl = (px - existing.entryPrice) * closeQty * dir - fee;

        if (remainQty <= 1e-9) a.positions.splice(existingIdx, 1);
        else {
          existing.qty = remainQty;
          existing.allocatedMargin -= releasedMargin;
          existing.entryFee = Math.max(0, Number(existing.entryFee || 0) - releasedEntryFee);
        }

        let cashReturn = releasedMargin + netPnl;
        let effectivePnl = netPnl;
        if (existing.marginMode === 'isolated') {
          cashReturn = Math.max(0, releasedMargin + netPnl);
          effectivePnl = cashReturn - releasedMargin;
        }
        const prevCash = a.cashBalance;
        const rawNextCash = prevCash + cashReturn;
        if (existing.marginMode === 'cross' && a.positions.length > 0) {
          a.cashBalance = rawNextCash;
        } else {
          a.cashBalance = Math.max(0, rawNextCash);
          if (existing.marginMode !== 'isolated' && rawNextCash < 0) {
            effectivePnl = -prevCash - releasedMargin;
          }
        }
        const economicPnl = effectivePnl - releasedEntryFee;
        a.realizedPnl += economicPnl;
        a.totalFeesPaid += fee;
        a.tradeCount += 1;
        if (economicPnl > 0.0001) a.winCount += 1;
        else if (economicPnl < -0.0001) a.lossCount += 1;

        a.trades.unshift({
          id: uid('trd'), ticker: m.ticker, action: actionLabel || (remainQty <= 1e-9 ? 'close' : 'reduce'),
          side, qty: closeQty, price: px, notional: closeQty * px, leverage: existing.leverage,
          fee, realized_pnl: economicPnl, rationale: rationale || 'Closed position', created_at: Date.now(),
        });
        if (leftover > 1e-9 && (side !== 'short' || game.allowShorting)) {
          this._executeFillInner(game, a, m, { side, qty: leftover, leverage, fillPrice: px, stopLoss, takeProfit, reduceOnly: false, rationale });
        }
        return;
      }

      if (reduceOnly) throw new Error('Reduce-only order requires an existing opposite-side position.');
      if (side === 'short' && !game.allowShorting) throw new Error('Short selling is disabled in this game.');
      const notional = qty * px;
      const marginReq = notional / leverage;
      const fee = notional * feeRate;
      const pf = this.getPortfolio(game.id);
      if (game.marginMode === 'cross' && pf.account.totalMaintenanceMargin > 0 && pf.account.equity <= pf.account.totalMaintenanceMargin) {
        throw new Error('Account is at or below cross-margin maintenance requirement.');
      }
      const availCash =
        game.marginMode === 'cross'
          ? Math.min(Math.max(0, a.cashBalance), Math.max(0, pf.account.equity - pf.account.marginUsed))
          : Math.max(0, a.cashBalance);
      if (marginReq + fee > availCash + 1e-6) throw new Error('Insufficient available cash.');

      const maxCol = pf.account.equity * (game.maxPositionPct / 100);
      if ((existing ? existing.allocatedMargin : 0) + marginReq > maxCol + 0.01) {
        throw new Error(`Exceeds max single-position limit (${game.maxPositionPct}% of equity).`);
      }

      if (stopLoss !== null && stopLoss !== undefined) {
        if (!Number.isFinite(stopLoss) || stopLoss <= 0) throw new Error('Invalid Stop-Loss price.');
        if (side === 'long' && stopLoss >= px) throw new Error('Stop-Loss for a Long must be below entry price.');
        if (side === 'short' && stopLoss <= px) throw new Error('Stop-Loss for a Short must be above entry price.');
      }
      if (takeProfit !== null && takeProfit !== undefined) {
        if (!Number.isFinite(takeProfit) || takeProfit <= 0) throw new Error('Invalid Take-Profit price.');
        if (side === 'long' && takeProfit <= px) throw new Error('Take-Profit for a Long must be above entry price.');
        if (side === 'short' && takeProfit >= px) throw new Error('Take-Profit for a Short must be below entry price.');
      }

      a.cashBalance = Math.max(0, a.cashBalance - (marginReq + fee));
      a.totalFeesPaid += fee;
      a.tradeCount += 1;

      if (existing) {
        const nq = existing.qty + qty;
        existing.entryPrice = (existing.entryPrice * existing.qty + px * qty) / nq;
        existing.qty = nq;
        existing.allocatedMargin += marginReq;
        existing.entryFee = Number(existing.entryFee || 0) + fee;
        const rawLev = (nq * existing.entryPrice) / existing.allocatedMargin;
        existing.leverage = rawLev <= 1 + 1e-6 ? 1 : Math.min(maxLev, rawLev);
        if (stopLoss) existing.stopLoss = stopLoss;
        if (takeProfit) existing.takeProfit = takeProfit;
      } else {
        a.positions.unshift({
          id: uid('pos'), symbolId: m.id, ticker: m.ticker, companyName: m.companyName,
          category: m.category, side, qty, entryPrice: px, leverage, marginMode: game.marginMode,
          allocatedMargin: marginReq, entryFee: fee, stopLoss: stopLoss || null, takeProfit: takeProfit || null,
          rationale: rationale || '', openedAt: Date.now(),
        });
      }

      a.trades.unshift({
        id: uid('trd'), ticker: m.ticker, action: existing ? 'add' : 'open', side, qty, price: px,
        notional, leverage, fee, realized_pnl: 0, rationale: rationale || '', created_at: Date.now(),
      });
    }

    placeOrder(gameId, payload) {
      const game = this.state.games.find((g) => g.id === gameId);
      if (!game) throw new Error('Game not found.');
      if (game.status !== 'active') throw new Error(`Trading is locked while game is ${game.status}.`);
      const a = this.state.accounts[game.id];
      const m = this.getMarket(payload.symbolId || payload.ticker);
      if (!m) throw new Error('Market symbol not found.');
      if (!game.allowedCategories.includes(m.category)) throw new Error(`Category "${m.category}" is disabled in this game.`);

      const side = payload.side === 'short' || payload.side === 'sell' ? 'short' : 'long';
      const orderType = ['market', 'limit', 'stop'].includes(payload.orderType) ? payload.orderType : 'market';
      if (orderType !== 'market' && !game.allowLimitOrders) throw new Error('Limit and Stop orders are disabled in this game.');
      const rationale = String(payload.rationale || '').trim();
      const reduceOnly = Boolean(payload.reduceOnly);
      if (game.rationaleMode === 'required' && !reduceOnly && rationale.length < 5) throw new Error('Trade rationale is required in this game.');

      const lev = Math.min(game.marginEnabled ? game.maxLeverage : 1, m.maxLeverage || 20, Math.max(1, Number(payload.leverage) || 1));
      const refPx = orderType === 'limit' ? Number(payload.limitPrice) : orderType === 'stop' ? Number(payload.stopPrice) : (m.markPx || m.price);
      if (!Number.isFinite(refPx) || refPx <= 0) throw new Error('Enter a valid price.');

      let qty = Number(payload.qty);
      if (!qty && payload.notionalUsd) qty = Number(payload.notionalUsd) / refPx;
      if (!qty && payload.marginUsd) qty = (Number(payload.marginUsd) * lev) / refPx;
      if (!Number.isFinite(qty) || qty <= 0) throw new Error('Enter a valid size.');

      const sl = payload.stopLoss ? Number(payload.stopLoss) : null;
      const tp = payload.takeProfit ? Number(payload.takeProfit) : null;

      if (orderType === 'market') {
        this._executeFill(game, a, m, { side, qty, leverage: lev, fillPrice: refPx, stopLoss: sl, takeProfit: tp, reduceOnly, rationale });
        const updated = this.getPortfolio(gameId);
        a.snapshots.push({ equity: updated.account.equity, cash_balance: a.cashBalance, unrealized_pnl: updated.account.totalUnrealizedPnl, benchmark_px: this.getMarket('SP500')?.price || 6025, recorded_at: Date.now() });
        this._save();
        return { status: 'filled' };
      }

      if (a.openOrders.length >= 50) throw new Error('Maximum of 50 open pending orders reached.');
      const existing = a.positions.find((p) => p.symbolId === m.id);
      const isOpp = Boolean(existing && existing.side !== side);
      if (reduceOnly && !isOpp) throw new Error('Reduce-only order requires an existing opposite-side position.');
      const netNewQty = isOpp ? (reduceOnly ? 0 : Math.max(0, qty - existing.qty)) : qty;
      if (netNewQty > 1e-9) {
        if (side === 'short' && !game.allowShorting) throw new Error('Short selling is disabled in this game.');
        if (sl !== null && ((side === 'long' && sl >= refPx) || (side === 'short' && sl <= refPx) || sl <= 0)) throw new Error('Invalid Stop-Loss relative to order price.');
        if (tp !== null && ((side === 'long' && tp <= refPx) || (side === 'short' && tp >= refPx) || tp <= 0)) throw new Error('Invalid Take-Profit relative to order price.');
        const pf = this.getPortfolio(gameId);
        const feeRate = (game.feeBps || 0) / 10_000;
        const reserved = a.openOrders.reduce((s, oo) => {
          if (oo.reduce_only) return s;
          const oNot = Number(oo.qty) * Number(oo.limit_price || oo.stop_price || 0);
          return s + oNot / Math.max(1, Number(oo.leverage) || 1) + oNot * feeRate;
        }, 0);
        const estNot = netNewQty * refPx;
        const estNeed = estNot / lev + estNot * feeRate;
        const baseAvail = game.marginMode === 'cross' ? Math.min(Math.max(0, a.cashBalance), Math.max(0, pf.account.equity - pf.account.marginUsed)) : Math.max(0, a.cashBalance);
        if (estNeed > Math.max(0, baseAvail - reserved) + 1e-6) throw new Error('Insufficient available cash after open orders.');
        const maxCol = pf.account.equity * (game.maxPositionPct / 100);
        if ((existing && existing.side === side ? existing.allocatedMargin : 0) + estNot / lev > maxCol + 0.01) {
          throw new Error(`Order exceeds max single-position limit (${game.maxPositionPct}% of equity).`);
        }
      }

      a.openOrders.unshift({
        id: uid('ord'), symbol_id: m.id, ticker: m.ticker, side, order_type: orderType, qty,
        limit_price: orderType === 'limit' ? refPx : null,
        stop_price: orderType === 'stop' ? refPx : null,
        leverage: lev, stop_loss: sl, take_profit: tp, reduce_only: reduceOnly, rationale, status: 'open', created_at: Date.now(),
      });
      this._evaluateAllGames();
      this._save();
      return { status: 'open' };
    }

    cancelOrder(gameId, orderId) {
      const g = this.state.games.find((x) => x.id === gameId);
      if (g && g.status !== 'active') throw new Error(`Cannot cancel orders while competition is ${g.status}.`);
      const a = this.state.accounts[gameId];
      if (!a) return { ok: false };
      a.openOrders = a.openOrders.filter((o) => o.id !== orderId);
      this._save();
      return { ok: true };
    }

    updatePositionRisk(gameId, posId, { stopLoss, takeProfit }) {
      const g = this.state.games.find((x) => x.id === gameId);
      if (g && g.status !== 'active') throw new Error(`Cannot edit SL/TP while competition is ${g.status}.`);
      const a = this.state.accounts[gameId];
      const pos = a?.positions?.find((p) => p.id === posId);
      if (!pos) throw new Error('Position not found.');
      const m = this.getMarket(pos.symbolId) || this.getMarket(pos.ticker);
      const px = m ? m.markPx || m.price : pos.entryPrice;
      const sl = stopLoss === '' || stopLoss == null ? null : Number(stopLoss);
      const tp = takeProfit === '' || takeProfit == null ? null : Number(takeProfit);
      if (sl !== null && ((pos.side === 'long' && sl >= px) || (pos.side === 'short' && sl <= px))) {
        throw new Error('Stop-Loss must be on the protective side of the current mark price.');
      }
      if (tp !== null && ((pos.side === 'long' && tp <= px) || (pos.side === 'short' && tp >= px))) {
        throw new Error('Take-Profit must be on the profitable side of the current mark price.');
      }
      pos.stopLoss = sl;
      pos.takeProfit = tp;
      this._save();
      return { position: pos };
    }

    closePosition(gameId, posId, ratio = 1) {
      const game = this.state.games.find((g) => g.id === gameId);
      if (!game) throw new Error('Game not found.');
      if (game.status !== 'active') throw new Error(`Trading is locked while competition is ${game.status}.`);
      const a = this.state.accounts[game.id];
      const pos = a.positions.find((p) => p.id === posId);
      if (!pos) throw new Error('Position not found.');
      const m = this.getMarket(pos.symbolId) || this.getMarket(pos.ticker);
      const frac = Math.min(1, Math.max(0.01, Number(ratio) || 1));
      const opp = pos.side === 'long' ? 'short' : 'long';
      this._executeFill(game, a, m, { side: opp, qty: pos.qty * frac, leverage: pos.leverage, reduceOnly: true, rationale: frac >= 0.999 ? 'Closed position' : `Partial close (${Math.round(frac * 100)}%)` });
      const updated = this.getPortfolio(gameId);
      a.snapshots.push({ equity: updated.account.equity, cash_balance: a.cashBalance, unrealized_pnl: updated.account.totalUnrealizedPnl, benchmark_px: this.getMarket('SP500')?.price || 6025, recorded_at: Date.now() });
      this._save();
      return { ok: true };
    }

    _liquidateSandboxPos(game, a, idx, px) {
      const p = a.positions[idx];
      if (!p) return;
      const dir = p.side === 'short' ? -1 : 1;
      const uPnl = (px - p.entryPrice) * p.qty * dir;
      const entryFee = Number(p.entryFee || 0);
      a.positions.splice(idx, 1);
      let cashDelta;
      let recPnl;
      if (p.marginMode === 'isolated') {
        const rem = Math.max(0, p.allocatedMargin + uPnl);
        cashDelta = rem;
        recPnl = rem - p.allocatedMargin;
      } else {
        cashDelta = p.allocatedMargin + uPnl;
        recPnl = uPnl;
      }
      const prevCash = a.cashBalance;
      const rawNext = prevCash + cashDelta;
      if (p.marginMode === 'cross' && a.positions.length > 0) {
        a.cashBalance = rawNext;
      } else {
        a.cashBalance = Math.max(0, rawNext);
        if (p.marginMode !== 'isolated' && rawNext < 0) recPnl = -prevCash - p.allocatedMargin;
      }
      const econPnl = recPnl - entryFee;
      a.realizedPnl += econPnl;
      a.liquidationCount += 1;
      if (econPnl > 0.0001) a.winCount += 1;
      else a.lossCount += 1;
      a.tradeCount += 1;
      a.trades.unshift({
        id: uid('trd'), ticker: p.ticker, action: 'liquidation', side: p.side === 'long' ? 'short' : 'long',
        qty: p.qty, price: px, notional: p.qty * px, leverage: p.leverage, fee: 0,
        realized_pnl: econPnl, rationale: 'Automatic margin liquidation', created_at: Date.now(),
      });
    }

    _evaluateAllGames() {
      let dirty = false;
      for (const game of this.state.games) {
        if (game.status !== 'active') continue;
        const a = this.state.accounts[game.id];
        if (!a) continue;

        // Pending limit / stop orders
        for (let i = a.openOrders.length - 1; i >= 0; i--) {
          const o = a.openOrders[i];
          const m = this.getMarket(o.symbol_id) || this.getMarket(o.ticker);
          if (!m) continue;
          const px = m.markPx || m.price;
          const trig =
            (o.order_type === 'limit' && ((o.side === 'long' && px <= o.limit_price) || (o.side === 'short' && px >= o.limit_price))) ||
            (o.order_type === 'stop' && ((o.side === 'long' && px >= o.stop_price) || (o.side === 'short' && px <= o.stop_price)));
          if (!trig) continue;
          try {
            this._executeFill(game, a, m, { side: o.side, qty: o.qty, leverage: o.leverage, fillPrice: px, stopLoss: o.stop_loss, takeProfit: o.take_profit, reduceOnly: Boolean(o.reduce_only), rationale: o.rationale });
          } catch (_) {}
          a.openOrders.splice(i, 1);
          dirty = true;
        }

        // 2a. Isolated liquidations FIRST
        for (let i = a.positions.length - 1; i >= 0; i--) {
          const p = a.positions[i];
          if (p.marginMode !== 'isolated' || (p.leverage <= 1 && p.side === 'long')) continue;
          const m = this.getMarket(p.symbolId) || this.getMarket(p.ticker);
          if (!m) continue;
          const px = m.markPx || m.price;
          const dir = p.side === 'short' ? -1 : 1;
          const uPnl = (px - p.entryPrice) * p.qty * dir;
          const mmr = Math.min(0.05, 0.5 / Math.max(1, p.leverage));
          if (p.allocatedMargin + uPnl <= p.entryPrice * p.qty * mmr) {
            this._liquidateSandboxPos(game, a, i, px);
            dirty = true;
          }
        }

        // 2b. Cross-margin liquidations BEFORE SL/TP
        if (game.marginMode === 'cross') {
          for (let guard = 0; guard < 20; guard++) {
            const pf = this.getPortfolio(game.id);
            const hasRisky = pf.account.positions.some((p) => p.leverage > 1 || p.side === 'short') || a.cashBalance < 0;
            if (!pf.account.positions.length || !hasRisky || pf.account.totalMaintenanceMargin <= 0 || pf.account.equity > pf.account.totalMaintenanceMargin) break;
            const worst = [...pf.account.positions].sort((x, y) => x.netUnrealizedPnl - y.netUnrealizedPnl)[0];
            const idx = a.positions.findIndex((p) => p.id === worst.id);
            if (idx < 0) break;
            this._liquidateSandboxPos(game, a, idx, worst.markPrice);
            dirty = true;
          }
        }

        // 3. SL / TP on surviving positions
        for (let i = a.positions.length - 1; i >= 0; i--) {
          const p = a.positions[i];
          const m = this.getMarket(p.symbolId) || this.getMarket(p.ticker);
          if (!m) continue;
          const px = m.markPx || m.price;
          const hitSl = p.stopLoss != null && ((p.side === 'long' && px <= p.stopLoss) || (p.side === 'short' && px >= p.stopLoss));
          const hitTp = p.takeProfit != null && ((p.side === 'long' && px >= p.takeProfit) || (p.side === 'short' && px <= p.takeProfit));
          if (hitSl || hitTp) {
            this._executeFill(game, a, m, { side: p.side === 'long' ? 'short' : 'long', qty: p.qty, leverage: p.leverage, fillPrice: px, reduceOnly: true, actionLabel: hitSl ? 'stop_loss' : 'take_profit', rationale: `${hitSl ? 'Stop-Loss' : 'Take-Profit'} triggered at $${px.toFixed(2)}` });
            dirty = true;
          }
        }
      }
      if (dirty) this._save();
    }

    getLeaderboard(gameId) {
      const pf = this.getPortfolio(gameId);
      const g = pf.game;
      const bots = [
        { displayName: 'Alex C. (Sample)', username: 'alex_c', teamName: 'Alpha Desk', equity: g.startingCash * 1.042, sharpeRatio: 1.85, maxDrawdownPct: 2.1, tradeCount: 7, winRatePct: 71.4, openPositionsCount: 2 },
        { displayName: 'Maya L. (Sample)', username: 'maya_l', teamName: 'Pacific Value', equity: g.startingCash * 1.019, sharpeRatio: 1.32, maxDrawdownPct: 1.4, tradeCount: 4, winRatePct: 75.0, openPositionsCount: 1 },
        { displayName: 'Leo W. (Sample)', username: 'leo_w', teamName: 'Macro Pulse', equity: g.startingCash * 0.986, sharpeRatio: -0.45, maxDrawdownPct: 4.8, tradeCount: 9, winRatePct: 44.4, openPositionsCount: 3 },
      ].map((b) => ({
        ...b,
        totalReturnDollar: b.equity - g.startingCash,
        totalReturnPct: ((b.equity - g.startingCash) / g.startingCash) * 100,
        change24hPct: ((b.equity - g.startingCash) / g.startingCash) * 100,
        liquidationCount: 0,
      }));
      const me = {
        participantId: 'prt_sandbox',
        userId: this.state.user.id,
        displayName: this.state.user.displayName,
        username: this.state.user.username,
        teamName: 'My Desk',
        equity: pf.account.equity,
        effectiveLeverage: pf.account.effectiveLeverage,
        totalReturnDollar: pf.account.totalReturnDollar,
        totalReturnPct: pf.account.totalReturnPct,
        change24hPct: pf.account.change24hPct,
        sharpeRatio: null,
        maxDrawdownPct: pf.account.maxDrawdownPct,
        tradeCount: pf.account.tradeCount,
        winRatePct: pf.account.winCount + pf.account.lossCount > 0 ? (pf.account.winCount / (pf.account.winCount + pf.account.lossCount)) * 100 : null,
        liquidationCount: pf.account.liquidationCount,
        openPositionsCount: pf.account.positions.length,
        positions: pf.account.positions,
      };
      const all = [me, ...bots].sort((x, y) => y.equity - x.equity).map((r, i) => ({ rank: i + 1, ...r }));
      return { game: g, benchmark: { symbol: 'SP500', returnPct: 0.45 }, leaderboard: all };
    }

    buildCsv(gameId, kind = 'standings') {
      if (kind === 'trades') {
        const trades = this.state.accounts[gameId]?.trades || [];
        const lines = ['Timestamp,Nickname,Ticker,Action,Side,Qty,Price,Notional,Leverage,Fee,Realized P/L,Trade Rationale'];
        for (const t of trades) {
          lines.push([new Date(t.created_at).toISOString(), this.state.user.displayName, t.ticker, t.action, t.side, t.qty, t.price, t.notional.toFixed(2), `${Number(t.leverage).toFixed(1)}x`, t.fee.toFixed(2), (t.realized_pnl || 0).toFixed(2), t.rationale || ''].map(csvSafe).join(','));
        }
        return '\uFEFF' + lines.join('\n');
      }
      const lb = this.getLeaderboard(gameId).leaderboard;
      const lines = ['Rank,Nickname,Team,Equity,Return %,Max Drawdown %,Trades,Liquidations'];
      for (const r of lb) {
        lines.push([r.rank, r.displayName, r.teamName, r.equity.toFixed(2), r.totalReturnPct.toFixed(2), r.maxDrawdownPct.toFixed(2), r.tradeCount, r.liquidationCount].map(csvSafe).join(','));
      }
      return '\uFEFF' + lines.join('\n');
    }
  }

  global.MASandboxEngine = SandboxEngine;
})(window);
