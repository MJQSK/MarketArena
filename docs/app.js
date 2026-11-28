/* MarketArena Frontend Application Controller */
(function (global) {
  const api = new global.MarketArenaApi();

  const state = {
    user: null,
    mode: 'detecting',
    marketMode: 'demo',
    games: [],
    activeGameId: localStorage.getItem('ma_active_game') || '',
    portfolio: null,
    leaderboardData: null,
    leaderboardSort: 'return',
    hostData: null,
    markets: [],
    marketsById: new Map(),
    selectedSymbolId: 'xyz:NVDA',
    tradeSide: 'long',
    orderType: 'market',
    tradeInterval: '15m',
    tradeChartType: 'candles',
    tradeCatFilter: 'all',
    showDepth: false,
    activeTab: 'portfolio',
    chart: null,
    colorRegion: localStorage.getItem('ma_color_region') || 'us',
  };

  const $ = (id) => document.getElementById(id);

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  function fmtMoney(n, showSign = false) {
    if (n === null || n === undefined || !Number.isFinite(Number(n))) return '—';
    const v = Number(n);
    const sign = v < 0 ? '-' : showSign && v > 0 ? '+' : '';
    return `${sign}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  function fmtPx(n) {
    if (n === null || n === undefined || !Number.isFinite(Number(n))) return '—';
    const v = Number(n);
    const abs = Math.abs(v);
    if (abs >= 10) return `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    if (abs >= 1) return `$${v.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 })}`;
    return `$${v.toLocaleString('en-US', { minimumFractionDigits: 4, maximumFractionDigits: 5 })}`;
  }

  function fmtPct(n, showSign = true) {
    if (n === null || n === undefined || !Number.isFinite(Number(n))) return '—';
    const v = Number(n);
    const sign = showSign && v > 0 ? '+' : '';
    return `${sign}${v.toFixed(2)}%`;
  }

  function fmtCompactUsd(n) {
    const v = Number(n || 0);
    if (v >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
    if (v >= 1e6) return `$${(v / 1e6).toFixed(1)}M`;
    if (v >= 1e3) return `$${(v / 1e3).toFixed(0)}K`;
    return `$${v.toFixed(0)}`;
  }

  function fmtTime(ts) {
    if (!ts) return '—';
    return new Date(ts).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  function fmtCountdown(endAt) {
    const diff = endAt - Date.now();
    if (diff <= 0) return 'Ended';
    const d = Math.floor(diff / 86_400_000);
    const h = Math.floor((diff % 86_400_000) / 3_600_000);
    const m = Math.floor((diff % 3_600_000) / 60_000);
    if (d > 0) return `${d}d ${h}h left`;
    return `${h}h ${m}m left`;
  }

  let toastTimer = null;
  function showToast(msg, isError = false) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.toggle('error', Boolean(isError));
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 3600);
  }

  function applyColorRegion() {
    document.body.classList.toggle('color-asia', state.colorRegion === 'asia');
    $('colorModeLabel').textContent = state.colorRegion === 'asia' ? 'ASIA' : 'US';
    if (state.chart) state.chart.resize();
  }

  function getActiveGame() {
    return state.games.find((g) => g.id === state.activeGameId) || state.games[0] || null;
  }

  function getSelectedMarket() {
    return state.marketsById.get(state.selectedSymbolId) || state.markets[0] || null;
  }

  function setActiveTab(tab) {
    state.activeTab = tab;
    document.querySelectorAll('.nav-tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${tab}`));
    if (tab === 'trade') {
      ensureTradeChart();
      setTimeout(() => state.chart?.resize(), 30);
      loadSelectedCandles();
      updateTicketPreview();
    } else if (tab === 'portfolio') {
      refreshPortfolio();
    } else if (tab === 'games') {
      refreshLeaderboard();
    } else if (tab === 'host') {
      refreshHostConsole();
    }
  }

  function openModal(id) { $(id).classList.remove('hidden'); }
  function closeModal(id) { $(id).classList.add('hidden'); }

  function updateAuthButton() {
    const btn = $('btnAuthAction');
    const logoutBtn = $('btnLogout');
    if (state.user) {
      btn.textContent = `${state.user.displayName}${state.user.role === 'host' ? ' · Host' : ''}`;
      btn.className = 'btn btn-ghost btn-sm';
      logoutBtn.classList.toggle('hidden', api.mode === 'sandbox');
    } else {
      btn.textContent = 'Sign In';
      btn.className = 'btn btn-primary btn-sm';
      logoutBtn.classList.add('hidden');
    }
  }

  function updateFeedBadge() {
    const pill = $('feedPill');
    const txt = $('feedPillText');
    if (state.marketMode === 'live') {
      pill.classList.remove('demo');
      txt.textContent = api.mode === 'sandbox' ? 'LIVE 24/7 · Sandbox' : 'LIVE 24/7 · Market Feed';
    } else {
      pill.classList.add('demo');
      txt.textContent = '24/7 Classroom Sim Feed';
    }
    $('sandboxBanner').classList.toggle('hidden', api.mode !== 'sandbox');
    $('settingsModeReadout').textContent =
      api.mode === 'server'
        ? `Connected to Multiplayer Server (${api.baseUrl || window.location.origin})`
        : 'Static GitHub Pages Sandbox Mode (Local Browser)';
  }

  async function loadMarkets() {
    const res = await api.getMarkets();
    state.marketMode = res.mode || 'demo';
    state.markets = res.markets || [];
    state.marketsById = new Map(state.markets.map((m) => [m.id, m]));
    if (!state.marketsById.has(state.selectedSymbolId) && state.markets.length > 0) {
      const nvda = state.markets.find((m) => m.ticker === 'NVDA') || state.markets[0];
      state.selectedSymbolId = nvda.id;
    }
    updateFeedBadge();
    renderTradeMarketList();
    renderMarketsTable();
    renderTradeAssetHeader();
    updateTicketPreview();
  }

  async function loadGames() {
    const res = await api.listGames();
    state.games = res.games || [];
    if (state.games.length > 0) {
      if (!state.games.some((g) => g.id === state.activeGameId)) {
        const joined = state.games.find((g) => g.isJoined) || state.games[0];
        state.activeGameId = joined.id;
      }
      localStorage.setItem('ma_active_game', state.activeGameId);
    } else {
      state.activeGameId = '';
    }
    renderGameSelector();
    renderGamesList();
    const g = getActiveGame();
    $('navHostTab').classList.toggle('hidden', !g || !g.isHost);
  }

  function renderGameSelector() {
    const sel = $('activeGameSelect');
    const pill = $('gameCountdownPill');
    if (state.games.length === 0) {
      sel.innerHTML = '<option value="">No Games Yet</option>';
      pill.classList.add('hidden');
      return;
    }
    sel.innerHTML = state.games
      .map((g) => `<option value="${esc(g.id)}" ${g.id === state.activeGameId ? 'selected' : ''}>${esc(g.name)} (${esc(g.joinCode)})</option>`)
      .join('');
    const cur = getActiveGame();
    if (cur) {
      pill.textContent = cur.status === 'active' ? fmtCountdown(cur.endAt) : cur.status.toUpperCase();
      pill.classList.remove('hidden');
    }
  }

  async function refreshPortfolio() {
    const game = getActiveGame();
    if (!game || !state.user || !game.isJoined) {
      $('portfolioNoGame').classList.remove('hidden');
      $('portfolioContent').classList.add('hidden');
      return;
    }
    try {
      const data = await api.getPortfolio(game.id);
      state.portfolio = data;
      $('portfolioNoGame').classList.add('hidden');
      $('portfolioContent').classList.remove('hidden');
      renderPortfolio();
      renderTickerPositionStrip();
      updateTicketRulesAndMax();
      updateTicketPreview();
    } catch (err) {
      $('portfolioNoGame').classList.remove('hidden');
      $('portfolioContent').classList.add('hidden');
    }
  }

  function renderPortfolio() {
    const pf = state.portfolio;
    if (!pf) return;
    const { game, account, openOrders, trades, snapshots } = pf;

    $('pfGameTitle').textContent = game.name;
    const statusBadge = $('pfGameStatusBadge');
    statusBadge.textContent = game.status.toUpperCase();
    statusBadge.className = `badge badge-${game.status === 'active' ? 'active' : game.status === 'paused' ? 'paused' : 'ended'}`;

    const codeBadge = $('pfJoinCodeBadge');
    codeBadge.textContent = `JOIN CODE: ${game.joinCode}`;
    codeBadge.onclick = () => {
      navigator.clipboard?.writeText(game.joinCode);
      showToast(`Copied join code: ${game.joinCode}`);
    };

    const ruleBits = [
      `Start: ${fmtMoney(game.startingCash)}`,
      game.marginEnabled ? `Up to ${game.maxLeverage}× (${game.marginMode})` : '1× Cash Only',
      game.allowShorting ? 'Shorting ON' : 'Long Only',
      `Max Pos: ${game.maxPositionPct}%`,
      `Fee: ${(game.feeBps / 100).toFixed(2)}%`,
      game.fundingEnabled ? '1h Funding ON' : 'Funding OFF',
      `Ends: ${fmtTime(game.endAt)}`,
    ];
    $('pfGameRuleStrip').textContent = ruleBits.join('  ·  ');
    $('btnResetMyAccount').classList.toggle('hidden', !game.allowReset);

    // KPIs
    $('kpiEquity').textContent = fmtMoney(account.equity);
    $('kpiEquitySub').textContent = `Start: ${fmtMoney(account.startingCash)}`;

    const retEl = $('kpiReturnPct');
    retEl.textContent = fmtPct(account.totalReturnPct);
    retEl.className = `kpi-val ${account.totalReturnPct >= 0 ? 'pos-val' : 'neg-val'}`;
    $('kpiReturnDollar').textContent = fmtMoney(account.totalReturnDollar, true);

    $('kpiCash').textContent = fmtMoney(account.cashBalance);
    $('kpiMarginUsed').textContent = `Margin used: ${fmtMoney(account.marginUsed)} (${account.marginUsagePct.toFixed(0)}%)`;

    $('kpiBuyingPower').textContent = fmtMoney(account.buyingPower);
    $('kpiMaxLevSub').textContent = `Eff. Lev: ${account.effectiveLeverage.toFixed(2)}× / Max ${game.maxLeverage}×`;

    const unEl = $('kpiUnrealized');
    unEl.textContent = fmtMoney(account.totalUnrealizedPnl, true);
    unEl.className = `kpi-val ${account.totalUnrealizedPnl >= 0 ? 'pos-val' : 'neg-val'}`;
    $('kpiRealized').textContent = `Realized: ${fmtMoney(account.realizedPnl, true)}`;

    // Rank from leaderboard cache if available
    const myLb = state.leaderboardData?.leaderboard?.find((r) => r.userId === state.user?.id);
    $('kpiRank').textContent = myLb ? `#${myLb.rank} / ${state.leaderboardData.leaderboard.length}` : '#—';
    $('kpiStatsSub').textContent = `${account.tradeCount} trades · Max DD ${account.maxDrawdownPct.toFixed(1)}%`;

    // Open Positions
    $('posCountChip').textContent = account.positions.length;
    const posBody = $('positionsTableBody');
    if (account.positions.length === 0) {
      posBody.innerHTML = '<tr><td colspan="10" class="empty-cell">No open positions yet. Click <strong>Place a Trade →</strong> to open your first 24/7 paper perpetual!</td></tr>';
    } else {
      posBody.innerHTML = account.positions
        .map((p) => {
          const pnlCls = p.netUnrealizedPnl >= 0 ? 'pos-val' : 'neg-val';
          const sltp = `${p.stopLoss ? fmtPx(p.stopLoss) : '—'} / ${p.takeProfit ? fmtPx(p.takeProfit) : '—'}`;
          return `
            <tr>
              <td><strong style="cursor:pointer;color:var(--accent)" data-jump-sym="${esc(p.symbolId)}">${esc(p.ticker)}</strong><div class="muted-xs">${esc(p.companyName)}</div></td>
              <td><span class="badge badge-${p.side}">${p.side.toUpperCase()}</span> <span class="muted-xs">${Number(p.leverage).toFixed(1)}×</span></td>
              <td class="num">${Number(p.qty).toFixed(p.qty < 1 ? 4 : 2)}</td>
              <td class="num">${fmtPx(p.entryPrice)}</td>
              <td class="num">${fmtPx(p.markPrice)}</td>
              <td class="num">${fmtMoney(p.allocatedMargin)}</td>
              <td class="num ${pnlCls}"><strong>${fmtMoney(p.netUnrealizedPnl, true)}</strong><div class="muted-xs ${pnlCls}">${fmtPct(p.roePct)}</div></td>
              <td class="num warn-text">${p.estLiqPrice ? fmtPx(p.estLiqPrice) : '—'}</td>
              <td class="num muted-xs">${sltp}</td>
              <td class="right">
                <div class="row-actions">
                  <button class="btn btn-xs btn-ghost" data-edit-risk="${esc(p.id)}">SL/TP</button>
                  <button class="btn btn-xs btn-ghost" data-close-pos="${esc(p.id)}" data-ratio="0.5">50%</button>
                  <button class="btn btn-xs btn-danger" data-close-pos="${esc(p.id)}" data-ratio="1">Close</button>
                </div>
              </td>
            </tr>`;
        })
        .join('');
    }

    // Open Orders
    $('openOrdersChip').textContent = openOrders.length;
    const ordBody = $('openOrdersTableBody');
    if (openOrders.length === 0) {
      ordBody.innerHTML = '<tr><td colspan="5" class="empty-cell">No pending limit or stop orders.</td></tr>';
    } else {
      ordBody.innerHTML = openOrders
        .map(
          (o) => `
          <tr>
            <td><strong>${esc(o.ticker)}</strong></td>
            <td><span class="badge badge-${o.side}">${esc(o.order_type)} ${esc(o.side)}</span></td>
            <td class="num">${fmtPx(o.limit_price || o.stop_price)}</td>
            <td class="num">${Number(o.qty).toFixed(2)} · ${Number(o.leverage).toFixed(1)}×</td>
            <td class="right"><button class="btn btn-xs btn-danger" data-cancel-order="${esc(o.id)}">Cancel</button></td>
          </tr>`
        )
        .join('');
    }

    // Trade History
    const trBody = $('tradesTableBody');
    if (trades.length === 0) {
      trBody.innerHTML = '<tr><td colspan="9" class="empty-cell">No completed trades yet.</td></tr>';
    } else {
      trBody.innerHTML = trades
        .map((t) => {
          const pnlCls = t.realized_pnl > 0 ? 'pos-val' : t.realized_pnl < 0 ? 'neg-val' : '';
          return `
            <tr>
              <td class="muted-xs">${fmtTime(t.created_at)}</td>
              <td><strong>${esc(t.ticker)}</strong></td>
              <td><span class="badge badge-${t.side === 'long' ? 'long' : 'short'}">${esc(t.action)} ${esc(t.side)}</span> <span class="muted-xs">${Number(t.leverage).toFixed(1)}×</span></td>
              <td class="num">${Number(t.qty).toFixed(t.qty < 1 ? 4 : 2)}</td>
              <td class="num">${fmtPx(t.price)}</td>
              <td class="num">${fmtMoney(t.notional)}</td>
              <td class="num muted-xs">${fmtMoney(t.fee)}</td>
              <td class="num ${pnlCls}">${t.realized_pnl ? fmtMoney(t.realized_pnl, true) : '—'}</td>
              <td class="rationale-cell">${esc(t.rationale || '—')}</td>
            </tr>`;
        })
        .join('');
    }

    drawEquityCurve(snapshots, game.startingCash, account.equity);
  }

  function drawEquityCurve(snapshots, startCash, currentEquity) {
    const canvas = $('equityCurveCanvas');
    if (!canvas) return;
    const rect = canvas.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(260, rect.width);
    const h = Math.max(180, rect.height);
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    const pts = (snapshots || []).map((s) => ({ t: s.recorded_at, v: Number(s.equity) }));
    if (pts.length === 0) pts.push({ t: Date.now() - 60_000, v: startCash });
    pts.push({ t: Date.now(), v: currentEquity });

    const vals = pts.map((p) => p.v).concat([startCash]);
    let minV = Math.min(...vals);
    let maxV = Math.max(...vals);
    if (maxV - minV < startCash * 0.01) {
      minV -= startCash * 0.01;
      maxV += startCash * 0.01;
    }

    const pad = { l: 64, r: 14, t: 14, b: 24 };
    const pw = w - pad.l - pad.r;
    const ph = h - pad.t - pad.b;
    const xOf = (i) => pad.l + (i / Math.max(1, pts.length - 1)) * pw;
    const yOf = (v) => pad.t + ph - ((v - minV) / (maxV - minV)) * ph;

    // Grid & Baseline
    ctx.strokeStyle = 'rgba(148,163,184,0.12)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 3; i++) {
      const y = pad.t + (ph / 3) * i;
      ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke();
      const val = maxV - ((maxV - minV) / 3) * i;
      ctx.fillStyle = '#64748b';
      ctx.font = '10.5px ui-monospace, monospace';
      ctx.textAlign = 'right';
      ctx.fillText(fmtCompactUsd(val), pad.l - 8, y + 3);
    }

    // Starting cash dashed line
    const yStart = yOf(startCash);
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = 'rgba(148,163,184,0.4)';
    ctx.beginPath(); ctx.moveTo(pad.l, yStart); ctx.lineTo(w - pad.r, yStart); ctx.stroke();
    ctx.restore();

    const isUp = currentEquity >= startCash;
    const lineColor = getComputedStyle(document.body).getPropertyValue(isUp ? '--bull' : '--bear').trim() || '#00d395';

    // Area fill
    ctx.beginPath();
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(xOf(i), yOf(p.v)) : ctx.lineTo(xOf(i), yOf(p.v))));
    ctx.lineTo(xOf(pts.length - 1), pad.t + ph);
    ctx.lineTo(xOf(0), pad.t + ph);
    ctx.closePath();
    const grad = ctx.createLinearGradient(0, pad.t, 0, pad.t + ph);
    grad.addColorStop(0, isUp ? 'rgba(0,211,149,0.22)' : 'rgba(255,77,109,0.22)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fill();

    // Line
    ctx.beginPath();
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(xOf(i), yOf(p.v)) : ctx.lineTo(xOf(i), yOf(p.v))));
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }

  // ==================== TRADE TERMINAL ====================
  function ensureTradeChart() {
    if (state.chart || !global.HS?.InteractiveFinancialChart) return;
    state.chart = new global.HS.InteractiveFinancialChart($('tradeChartHost'), {
      compact: false,
      onHover: (info) => {
        if (!info || !info.candle) return;
        const c = info.candle;
        $('tradeOhlcHud').textContent = `O ${fmtPx(c.o)}  H ${fmtPx(c.h)}  L ${fmtPx(c.l)}  C ${fmtPx(c.c)}`;
      },
    });
    state.chart.setIndicators({ volume: true, ema20: true });
  }

  async function loadSelectedCandles() {
    const m = getSelectedMarket();
    if (!m) return;
    ensureTradeChart();
    if (!state.chart) return;
    state.chart.setIntervalName(state.tradeInterval);
    state.chart.setChartType(state.tradeChartType);
    state.chart.setBaseLabel(m.ticker);
    try {
      const res = await api.getCandles(m.id, state.tradeInterval);
      if (res.candles && res.candles.length > 0) {
        state.chart.setCandles(res.candles, { resetView: true });
        syncChartPositionLines();
      }
    } catch (_) {}
  }

  function syncChartPositionLines() {
    if (!state.chart || !state.portfolio) return;
    const m = getSelectedMarket();
    if (!m) return;
    const pos = state.portfolio.account.positions.find((p) => p.symbolId === m.id || p.ticker === m.ticker);
    const lines = [];
    if (pos) {
      lines.push({ price: pos.entryPrice, label: `ENTRY ${pos.side.toUpperCase()}`, color: '#38bdf8' });
      if (pos.estLiqPrice) lines.push({ price: pos.estLiqPrice, label: 'EST. LIQ', color: '#fbbf24' });
      if (pos.stopLoss) lines.push({ price: pos.stopLoss, label: 'STOP LOSS', color: '#ff4d6d' });
      if (pos.takeProfit) lines.push({ price: pos.takeProfit, label: 'TAKE PROFIT', color: '#00d395' });
    }
    state.chart.setAlerts?.(lines);
  }

  function renderTradeMarketList() {
    const q = ($('tradeSearchInput')?.value || '').trim().toLowerCase();
    const cat = state.tradeCatFilter;
    const game = getActiveGame();
    const allowedSet = game ? new Set(game.allowedCategories) : null;

    const list = state.markets.filter((m) => {
      if (cat === 'asia' && m.region !== 'asia') return false;
      else if (cat !== 'all' && cat !== 'asia' && m.category !== cat) return false;
      if (q && !m.ticker.toLowerCase().includes(q) && !(m.companyName || '').toLowerCase().includes(q)) return false;
      return true;
    });

    $('tradeMarketList').innerHTML = list
      .map((m) => {
        const disabled = allowedSet && !allowedSet.has(m.category);
        const cls = m.change24hPct >= 0 ? 'pos-val' : 'neg-val';
        return `
          <div class="mkt-row ${m.id === state.selectedSymbolId ? 'active' : ''} ${disabled ? 'disabled' : ''}" data-select-sym="${esc(m.id)}">
            <div class="mkt-row-left">
              <span class="mkt-ticker">${esc(m.ticker)} ${m.region === 'asia' ? '<span class="muted-xs">ASIA</span>' : ''}</span>
              <span class="mkt-name">${esc(m.companyName)}</span>
            </div>
            <div class="mkt-row-right">
              <div class="mkt-px">${fmtPx(m.price)}</div>
              <div class="mkt-chg ${cls}">${fmtPct(m.change24hPct)}</div>
            </div>
          </div>`;
      })
      .join('');
  }

  function renderTradeAssetHeader() {
    const m = getSelectedMarket();
    if (!m) return;
    const game = getActiveGame();
    $('trTicker').textContent = m.ticker;
    $('trCompany').textContent = `${m.companyName} · ${m.feedLabel || '24/7 Equity Feed'}`;
    $('trCategoryBadge').textContent = m.category.toUpperCase();
    $('trPrice').textContent = fmtPx(m.price);
    const chgEl = $('trChange');
    chgEl.textContent = `${m.change24h >= 0 ? '+' : ''}${m.change24h.toFixed(2)} (${fmtPct(m.change24hPct)}) 24h`;
    chgEl.className = `tr-big-change ${m.change24hPct >= 0 ? 'pos-val' : 'neg-val'}`;
    $('trOracle').textContent = fmtPx(m.oraclePx || m.price);
    $('trVol').textContent = fmtCompactUsd(m.dayNtlVlm);
    const fundPct = (Number(m.funding || 0) * 100).toFixed(4);
    $('trFunding').textContent = `${Number(m.funding || 0) >= 0 ? '+' : ''}${fundPct}%`;
    const maxLev = game ? Math.min(game.maxLeverage, m.maxLeverage || 20) : m.maxLeverage || 5;
    $('trMaxLev').textContent = `${maxLev}×`;
  }

  async function loadOrderBook() {
    if (!state.showDepth) return;
    const m = getSelectedMarket();
    if (!m) return;
    try {
      const book = await api.getOrderBook(m.id);
      const asks = (book.asks || []).slice(0, 7).reverse();
      const bids = (book.bids || []).slice(0, 7);
      $('depthAsks').innerHTML = asks.map((a) => `<div class="depth-row"><span class="neg-val">${fmtPx(a.px)}</span><span class="muted-xs">${Number(a.sz).toFixed(2)}</span></div>`).join('');
      $('depthBids').innerHTML = bids.map((b) => `<div class="depth-row"><span class="pos-val">${fmtPx(b.px)}</span><span class="muted-xs">${Number(b.sz).toFixed(2)}</span></div>`).join('');
      if (asks.length && bids.length) {
        const bestAsk = asks[asks.length - 1].px;
        const bestBid = bids[0].px;
        const sp = Math.max(0, bestAsk - bestBid);
        const bps = bestBid > 0 ? (sp / bestBid) * 10000 : 0;
        $('depthSpread').textContent = `Spread: ${fmtPx(sp)} (${bps.toFixed(1)} bps)`;
      }
    } catch (_) {}
  }

  function renderTickerPositionStrip() {
    const strip = $('tickerPosStrip');
    const m = getSelectedMarket();
    const pos = state.portfolio?.account?.positions?.find((p) => m && (p.symbolId === m.id || p.ticker === m.ticker));
    if (!pos) {
      strip.classList.add('hidden');
      return;
    }
    const cls = pos.netUnrealizedPnl >= 0 ? 'pos-val' : 'neg-val';
    strip.innerHTML = `
      <div>
        <span class="badge badge-${pos.side}">${pos.side.toUpperCase()} ${Number(pos.leverage).toFixed(1)}×</span>
        <strong>${Number(pos.qty).toFixed(pos.qty < 1 ? 4 : 2)} ${esc(pos.ticker)}</strong>
        <span class="muted-xs">Entry ${fmtPx(pos.entryPrice)} · Liq ${pos.estLiqPrice ? fmtPx(pos.estLiqPrice) : '—'}</span>
      </div>
      <div class="${cls}"><strong>${fmtMoney(pos.netUnrealizedPnl, true)} (${fmtPct(pos.roePct)})</strong></div>
      <div class="row-actions">
        <button class="btn btn-xs btn-ghost" data-edit-risk="${esc(pos.id)}">SL/TP</button>
        <button class="btn btn-xs btn-danger" data-close-pos="${esc(pos.id)}" data-ratio="1">Close 100%</button>
      </div>`;
    strip.classList.remove('hidden');
    syncChartPositionLines();
  }

  function updateTicketRulesAndMax() {
    const game = getActiveGame();
    const m = getSelectedMarket();
    const warn = $('ticketRuleWarning');
    warn.classList.add('hidden');

    if (!game) {
      warn.textContent = 'Join or create a game to place simulated trades.';
      warn.classList.remove('hidden');
      return;
    }
    $('ticketMarginMode').textContent = game.marginEnabled ? `${game.marginMode.toUpperCase()} · MAX ${game.maxLeverage}×` : 'CASH ONLY (1×)';

    // Short selling toggle
    const shortBtn = $('btnSideShort');
    shortBtn.disabled = !game.allowShorting;
    if (!game.allowShorting && state.tradeSide === 'short') {
      state.tradeSide = 'long';
      $('btnSideLong').classList.add('active');
      shortBtn.classList.remove('active');
    }

    // Order types
    $('orderTypeGroup').querySelectorAll('.seg3-btn').forEach((b) => {
      if (b.dataset.otype !== 'market') b.disabled = !game.allowLimitOrders;
    });
    if (!game.allowLimitOrders && state.orderType !== 'market') {
      state.orderType = 'market';
      $('orderTypeGroup').querySelectorAll('.seg3-btn').forEach((b) => b.classList.toggle('active', b.dataset.otype === 'market'));
      $('triggerPriceField').classList.add('hidden');
    }

    // Leverage slider
    const maxLev = Math.min(game.marginEnabled ? game.maxLeverage : 1, m?.maxLeverage || 20);
    const levInput = $('inputLeverage');
    levInput.max = String(maxLev);
    if (Number(levInput.value) > maxLev) levInput.value = String(maxLev);
    $('leverageField').classList.toggle('hidden', maxLev <= 1);
    $('levReadout').textContent = `${Number(levInput.value).toFixed(1)}×`;
    $('levTicks').innerHTML = `<span>1×</span><span>${(maxLev / 2).toFixed(1)}×</span><span>${maxLev}×</span>`;

    // Rationale rule
    $('rationaleField').classList.toggle('hidden', game.rationaleMode === 'off');
    $('rationaleLabel').innerHTML =
      game.rationaleMode === 'required'
        ? 'Trade Thesis / Rationale <span class="warn-text">(required by game rules)</span>'
        : 'Trade Thesis / Rationale <span class="muted-xs">(optional)</span>';

    if (m && !game.allowedCategories.includes(m.category)) {
      warn.textContent = `${m.ticker} (${m.category}) is not enabled in "${game.name}". Switch to an allowed asset.`;
      warn.classList.remove('hidden');
    } else if (game.status !== 'active') {
      warn.textContent = `This game is currently ${game.status.toUpperCase()}. Trading is locked.`;
      warn.classList.remove('hidden');
    }
  }

  function updateTicketPreview() {
    const m = getSelectedMarket();
    const game = getActiveGame();
    const acct = state.portfolio?.account;
    if (!m) return;

    const px =
      state.orderType !== 'market' && Number($('inputTriggerPrice').value) > 0
        ? Number($('inputTriggerPrice').value)
        : m.markPx || m.price;
    const lev = game?.marginEnabled ? Math.min(game.maxLeverage, Math.max(1, Number($('inputLeverage').value) || 1)) : 1;
    $('levReadout').textContent = `${lev.toFixed(1)}×`;

    const unit = $('sizeUnitSelect').value;
    const rawAmt = Math.max(0, Number($('inputOrderSize').value) || 0);
    let notional = 0;
    let marginReq = 0;
    let qty = 0;
    if (unit === 'margin') {
      marginReq = rawAmt;
      notional = rawAmt * lev;
      qty = px > 0 ? notional / px : 0;
    } else if (unit === 'notional') {
      notional = rawAmt;
      marginReq = rawAmt / lev;
      qty = px > 0 ? notional / px : 0;
    } else {
      qty = rawAmt;
      notional = rawAmt * px;
      marginReq = notional / lev;
    }

    const feeBps = game ? game.feeBps : 5;
    const fee = notional * (feeBps / 10_000);
    const mmr = Math.min(0.05, 0.5 / lev);
    let liqPx = null;
    if ((lev > 1 || state.tradeSide === 'short') && qty > 0) {
      const maint = notional * mmr;
      liqPx =
        state.tradeSide === 'long'
          ? Math.max(0, px - (marginReq - maint) / qty)
          : Math.max(0, px + (marginReq - maint) / qty);
    }

    $('pvPrice').textContent = fmtPx(px);
    $('pvNotional').textContent = `${fmtMoney(notional)} (${qty.toFixed(qty < 1 ? 4 : 2)} sh)`;
    $('pvMargin').textContent = fmtMoney(marginReq);
    $('pvFee').textContent = `${fmtMoney(fee)} (${(feeBps / 100).toFixed(2)}%)`;
    $('pvLiq').textContent = liqPx ? fmtPx(liqPx) : 'No Liq (1× Long)';
    $('pvCash').textContent = acct ? fmtMoney(acct.cashBalance) : '—';

    const btn = $('btnSubmitOrder');
    btn.className = `btn btn-block ${state.tradeSide === 'long' ? 'btn-long' : 'btn-short'}`;
    btn.textContent = `${state.tradeSide === 'long' ? 'Buy / Long' : 'Sell / Short'} ${m.ticker} (${state.orderType.toUpperCase()})`;
  }

  async function submitOrder() {
    const game = getActiveGame();
    const m = getSelectedMarket();
    const fb = $('ticketFeedback');
    fb.textContent = '';
    if (!state.user) return openModal('modalAuth');
    if (!game || !game.isJoined) {
      fb.innerHTML = '<span class="neg-val">Join a game first under Games &amp; Leaderboard.</span>';
      return;
    }
    if (!m) return;

    const unit = $('sizeUnitSelect').value;
    const rawAmt = Number($('inputOrderSize').value);
    const lev = game.marginEnabled ? Number($('inputLeverage').value) || 1 : 1;
    const payload = {
      symbolId: m.id,
      ticker: m.ticker,
      side: state.tradeSide,
      orderType: state.orderType,
      leverage: lev,
      stopLoss: $('inputSL').value || null,
      takeProfit: $('inputTP').value || null,
      rationale: $('inputRationale').value || '',
    };
    if (unit === 'margin') payload.marginUsd = rawAmt;
    else if (unit === 'notional') payload.notionalUsd = rawAmt;
    else payload.qty = rawAmt;
    if (state.orderType === 'limit') payload.limitPrice = Number($('inputTriggerPrice').value);
    if (state.orderType === 'stop') payload.stopPrice = Number($('inputTriggerPrice').value);

    try {
      const res = await api.placeOrder(game.id, payload);
      $('inputRationale').value = '';
      $('inputSL').value = '';
      $('inputTP').value = '';
      showToast(res.status === 'filled' ? `Filled ${state.tradeSide.toUpperCase()} ${m.ticker}!` : `${state.orderType.toUpperCase()} order placed on ${m.ticker}`);
      await refreshPortfolio();
      refreshLeaderboard();
    } catch (err) {
      fb.innerHTML = `<span class="neg-val">${esc(err.message)}</span>`;
      showToast(err.message, true);
    }
  }

  // ==================== MARKETS TABLE ====================
  function renderMarketsTable() {
    const q = ($('marketsSearchInput')?.value || '').trim().toLowerCase();
    const cat = $('marketsCatSelect')?.value || 'all';
    const game = getActiveGame();
    const allowedSet = game ? new Set(game.allowedCategories) : null;

    const list = state.markets.filter((m) => {
      if (cat === 'asia' && m.region !== 'asia') return false;
      else if (cat !== 'all' && cat !== 'asia' && m.category !== cat) return false;
      if (q && !m.ticker.toLowerCase().includes(q) && !(m.companyName || '').toLowerCase().includes(q)) return false;
      return true;
    });

    $('marketsTableBody').innerHTML = list
      .map((m) => {
        const cls = m.change24hPct >= 0 ? 'pos-val' : 'neg-val';
        const annFund = (Number(m.funding || 0) * 24 * 365 * 100).toFixed(1);
        const allowed = !allowedSet || allowedSet.has(m.category);
        return `
          <tr class="${allowed ? '' : 'disabled'}">
            <td><strong>${esc(m.ticker)}</strong> ${m.region === 'asia' ? '<span class="badge badge-code">ASIA</span>' : ''}</td>
            <td>${esc(m.companyName)}</td>
            <td><span class="badge badge-muted">${esc(m.category)}</span></td>
            <td class="num"><strong>${fmtPx(m.price)}</strong></td>
            <td class="num ${cls}">${fmtPct(m.change24hPct)}</td>
            <td class="num">${fmtCompactUsd(m.dayNtlVlm)}</td>
            <td class="num muted-xs">${(Number(m.funding || 0) * 100).toFixed(4)}% (${annFund}%)</td>
            <td class="num">${m.maxLeverage}×</td>
            <td class="right"><button class="btn btn-xs btn-primary" data-trade-sym="${esc(m.id)}">Trade →</button></td>
          </tr>`;
      })
      .join('');
  }

  // ==================== GAMES & LEADERBOARD ====================
  function renderGamesList() {
    const wrap = $('gamesListWrap');
    if (state.games.length === 0) {
      wrap.innerHTML = '<div class="muted-xs" style="padding:12px;">No competitions yet. Click <strong>+ Create New Game</strong> to start one!</div>';
      return;
    }
    wrap.innerHTML = state.games
      .map(
        (g) => `
        <div class="game-item ${g.id === state.activeGameId ? 'active' : ''}" data-pick-game="${esc(g.id)}">
          <div class="game-item-top">
            <span class="game-item-name">${esc(g.name)}</span>
            <span class="badge badge-${g.status === 'active' ? 'active' : g.status === 'paused' ? 'paused' : 'ended'}">${g.status}</span>
          </div>
          <div class="muted-xs">${esc(g.description || '24/7 perpetual trading simulation')}</div>
          <div class="game-item-meta">
            <span>Code: <strong>${esc(g.joinCode)}</strong></span>
            <span>${fmtMoney(g.startingCash)}</span>
            <span>${g.marginEnabled ? `${g.maxLeverage}× ${g.marginMode}` : '1× Cash'}</span>
            <span>${g.participantCount || 0} players</span>
          </div>
          ${!g.isJoined ? `<div style="margin-top:8px;"><button class="btn btn-xs btn-primary" data-quick-join="${esc(g.joinCode)}">Join Competition</button></div>` : ''}
        </div>`
      )
      .join('');
  }

  async function refreshLeaderboard() {
    const game = getActiveGame();
    if (!game || !state.user) return;
    try {
      const data = await api.getLeaderboard(game.id, state.leaderboardSort);
      state.leaderboardData = data;
      renderLeaderboard();
      if (state.portfolio) renderPortfolio();
    } catch (_) {}
  }

  function renderLeaderboard() {
    const data = state.leaderboardData;
    if (!data) return;
    const { game, benchmark, leaderboard } = data;
    $('lbGameName').textContent = `${game.name} — Standings`;
    const benchTxt =
      benchmark && benchmark.returnPct != null
        ? `S&P 500 Benchmark since start: ${fmtPct(benchmark.returnPct)}`
        : 'Benchmark: S&P 500';
    $('lbBenchLine').textContent = `${benchTxt} · ${leaderboard.length} competitors`;

    const body = $('leaderboardTableBody');
    if (leaderboard.length === 0) {
      body.innerHTML = '<tr><td colspan="8" class="empty-cell">No competitors have joined yet. Share join code <strong>' + esc(game.joinCode) + '</strong>!</td></tr>';
    } else {
      body.innerHTML = leaderboard
        .map((r) => {
          const isMe = state.user && r.userId === state.user.id;
          const cls = r.totalReturnPct >= 0 ? 'pos-val' : 'neg-val';
          const medal = r.rank === 1 ? '🥇 ' : r.rank === 2 ? '🥈 ' : r.rank === 3 ? '🥉 ' : '';
          return `
            <tr class="${isMe ? 'is-me' : ''}">
              <td><strong>${medal}#${r.rank}</strong></td>
              <td><strong>${esc(r.displayName)}</strong>${isMe ? ' <span class="badge">YOU</span>' : ''}<div class="muted-xs">${esc(r.teamName || '@' + r.username)}</div></td>
              <td class="num"><strong>${fmtMoney(r.equity)}</strong></td>
              <td class="num ${cls}"><strong>${fmtPct(r.totalReturnPct)}</strong><div class="muted-xs ${cls}">${fmtMoney(r.totalReturnDollar, true)}</div></td>
              <td class="num" title="${r.sharpeRatio == null ? 'Requires at least 1 hour of portfolio history' : 'Annualized Sharpe Ratio'}">${r.sharpeRatio != null ? r.sharpeRatio.toFixed(2) : '—'}</td>
              <td class="num muted-xs">${r.maxDrawdownPct.toFixed(1)}%</td>
              <td class="num">${r.winRatePct != null ? r.winRatePct.toFixed(0) + '%' : '—'}</td>
              <td class="num">${r.tradeCount}</td>
            </tr>`;
        })
        .join('');
    }

    // Locked Game Rules Grid
    $('gameRulesGrid').innerHTML = [
      ['Starting Cash', fmtMoney(game.startingCash)],
      ['Max Leverage', game.marginEnabled ? `${game.maxLeverage}× (${game.marginMode})` : '1× Cash Only'],
      ['Short Selling', game.allowShorting ? 'Allowed' : 'Disabled'],
      ['Limit / Stop Orders', game.allowLimitOrders ? 'Allowed (24/7)' : 'Market Only'],
      ['Max Single Position', `${game.maxPositionPct}% of Equity`],
      ['Trading Fee', `${(game.feeBps / 100).toFixed(2)}%`],
      ['Hourly Funding', game.fundingEnabled ? 'Live HL Rate' : 'Off'],
      ['Trade Rationale', game.rationaleMode.toUpperCase()],
      ['Assets Allowed', game.allowedCategories.join(', ').toUpperCase()],
      ['Start Time', fmtTime(game.startAt)],
      ['End Time', fmtTime(game.endAt)],
      ['Join Code', game.joinCode],
    ]
      .map(([k, v]) => `<div class="rule-box"><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`)
      .join('');
  }

  // ==================== HOST CONSOLE ====================
  async function refreshHostConsole() {
    const game = getActiveGame();
    if (!game || !game.isHost) return;
    try {
      const data = await api.getHostOverview(game.id);
      state.hostData = data;
      renderHostConsole();
    } catch (err) {
      showToast(err.message, true);
    }
  }

  function renderHostConsole() {
    const d = state.hostData;
    if (!d) return;
    const { game, leaderboard, recentTrades } = d;
    $('hostGameTitle').textContent = `Host Console · ${game.name}`;
    $('hostJoinCodeHint').textContent = `Join Code: ${game.joinCode}`;
    $('btnHostPause').classList.toggle('hidden', game.status !== 'active');
    $('btnHostResume').classList.toggle('hidden', game.status !== 'paused');
    $('btnHostEnd').disabled = game.status === 'ended';

    $('hostRosterBody').innerHTML =
      leaderboard.length === 0
        ? '<tr><td colspan="10" class="empty-cell">No students enrolled yet.</td></tr>'
        : leaderboard
            .map(
              (r) => `
              <tr>
                <td>#${r.rank}</td>
                <td><strong>${esc(r.displayName)}</strong> <span class="muted-xs">@${esc(r.username)}</span></td>
                <td>${esc(r.teamName || '—')}</td>
                <td class="num">${fmtMoney(r.equity)}</td>
                <td class="num ${r.totalReturnPct >= 0 ? 'pos-val' : 'neg-val'}">${fmtPct(r.totalReturnPct)}</td>
                <td class="num">${Number(r.effectiveLeverage || 0).toFixed(2)}×</td>
                <td class="num">${r.openPositionsCount}</td>
                <td class="num ${r.liquidationCount > 0 ? 'warn-text' : ''}">${r.liquidationCount}</td>
                <td class="num">${r.tradeCount}</td>
                <td class="right"><button class="btn btn-xs btn-danger" data-host-reset="${esc(r.participantId)}">Reset</button></td>
              </tr>`
            )
            .join('');

    $('hostTradesBody').innerHTML =
      recentTrades.length === 0
        ? '<tr><td colspan="7" class="empty-cell">No student trades recorded yet.</td></tr>'
        : recentTrades
            .map(
              (t) => `
              <tr>
                <td class="muted-xs">${fmtTime(t.created_at)}</td>
                <td><strong>${esc(t.display_name || 'Trader')}</strong></td>
                <td><strong>${esc(t.ticker)}</strong></td>
                <td><span class="badge badge-${t.side === 'long' ? 'long' : 'short'}">${esc(t.action)} ${esc(t.side)}</span></td>
                <td class="num">${fmtMoney(t.notional)} · ${Number(t.leverage).toFixed(1)}×</td>
                <td class="num ${t.realized_pnl > 0 ? 'pos-val' : t.realized_pnl < 0 ? 'neg-val' : ''}">${t.realized_pnl ? fmtMoney(t.realized_pnl, true) : '—'}</td>
                <td class="rationale-cell">${esc(t.rationale || '—')}</td>
              </tr>`
            )
            .join('');
  }

  // ==================== CREATE GAME WIZARD DEFAULTS ====================
  function openCreateGameWizard() {
    if (!state.user) return openModal('modalAuth');
    const pad2 = (n) => String(n).padStart(2, '0');
    const toLocalInput = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
    const now = new Date();
    const end = new Date(now.getTime() + 14 * 24 * 3600_000);
    $('cgStartAt').value = toLocalInput(now);
    $('cgEndAt').value = toLocalInput(end);
    $('cgError').textContent = '';
    openModal('modalCreateGame');
  }

  // ==================== EVENT WIRING ====================
  function bindEvents() {
    // Tabs
    $('mainNav').addEventListener('click', (e) => {
      const btn = e.target.closest('.nav-tab');
      if (btn) setActiveTab(btn.dataset.tab);
    });
    $('brandHome').addEventListener('click', () => setActiveTab('portfolio'));
    $('btnGoTrade').addEventListener('click', () => setActiveTab('trade'));
    $('btnGoLeaderboard').addEventListener('click', () => setActiveTab('games'));
    $('btnHeroJoin').addEventListener('click', () => setActiveTab('games'));
    $('btnHeroCreate').addEventListener('click', openCreateGameWizard);
    $('btnOpenCreateGame').addEventListener('click', openCreateGameWizard);
    $('btnBannerCreateGame').addEventListener('click', openCreateGameWizard);

    // Game switcher
    $('activeGameSelect').addEventListener('change', async (e) => {
      state.activeGameId = e.target.value;
      localStorage.setItem('ma_active_game', state.activeGameId);
      renderGameSelector();
      renderGamesList();
      const g = getActiveGame();
      $('navHostTab').classList.toggle('hidden', !g || !g.isHost);
      updateTicketRulesAndMax();
      renderTradeMarketList();
      renderMarketsTable();
      await refreshPortfolio();
      await refreshLeaderboard();
      if (state.activeTab === 'host' && g?.isHost) refreshHostConsole();
    });

    // Color toggle
    $('btnColorToggle').addEventListener('click', () => {
      state.colorRegion = state.colorRegion === 'us' ? 'asia' : 'us';
      localStorage.setItem('ma_color_region', state.colorRegion);
      applyColorRegion();
    });

    // Modals close
    document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => closeModal(b.dataset.close)));
    $('btnLegal').addEventListener('click', () => openModal('modalLegal'));
    $('btnAcceptLegal').addEventListener('click', () => {
      localStorage.setItem('ma_legal_ack_v1', '1');
      closeModal('modalLegal');
    });
    $('btnAuthAction').addEventListener('click', () => (state.user ? openModal('modalSettings') : openModal('modalAuth')));
    $('btnSettings').addEventListener('click', () => {
      $('settingsServerUrl').value = api.baseUrl;
      openModal('modalSettings');
    });
    $('btnDeleteAccount').addEventListener('click', async () => {
      if (!confirm('Permanently delete your account and all simulated trading data? This cannot be undone.')) return;
      try {
        await api.deleteMyAccount();
        showToast('Your account and data have been permanently deleted.');
        setTimeout(() => location.reload(), 600);
      } catch (err) {
        showToast(err.message, true);
      }
    });
    $('btnResetMyAccount').addEventListener('click', async () => {
      const game = getActiveGame();
      if (!game) return;
      if (!confirm(`Reset your simulated portfolio in "${game.name}" back to ${fmtMoney(game.startingCash)}?`)) return;
      try {
        await api.resetMyAccount(game.id);
        showToast('Portfolio reset to starting cash.');
        await refreshPortfolio();
        refreshLeaderboard();
      } catch (err) {
        showToast(err.message, true);
      }
    });

    // Auth modal tabs & demo buttons
    $('authTabLogin').addEventListener('click', () => {
      $('authTabLogin').classList.add('active'); $('authTabRegister').classList.remove('active');
      $('loginForm').classList.remove('hidden'); $('registerForm').classList.add('hidden');
    });
    $('authTabRegister').addEventListener('click', () => {
      $('authTabRegister').classList.add('active'); $('authTabLogin').classList.remove('active');
      $('registerForm').classList.remove('hidden'); $('loginForm').classList.add('hidden');
    });
    document.querySelectorAll('[data-demo-user]').forEach((b) =>
      b.addEventListener('click', () => {
        $('loginUsername').value = b.dataset.demoUser;
        $('loginPassword').value = b.dataset.demoPass;
        $('loginForm').requestSubmit();
      })
    );

    $('loginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      $('loginError').textContent = '';
      try {
        const res = await api.login({ username: $('loginUsername').value, password: $('loginPassword').value });
        state.user = res.user;
        closeModal('modalAuth');
        updateAuthButton();
        showToast(`Welcome back, ${state.user.displayName}!`);
        await loadGames();
        await refreshPortfolio();
        await refreshLeaderboard();
      } catch (err) {
        $('loginError').textContent = err.message;
      }
    });

    $('registerForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      $('regError').textContent = '';
      try {
        const res = await api.register({
          displayName: $('regDisplayName').value,
          username: $('regUsername').value,
          password: $('regPassword').value,
          role: $('regRole').value,
        });
        state.user = res.user;
        closeModal('modalAuth');
        updateAuthButton();
        showToast(`Account created! Welcome, ${state.user.displayName}.`);
        await loadGames();
        await refreshPortfolio();
      } catch (err) {
        $('regError').textContent = err.message;
      }
    });

    $('btnLogout').addEventListener('click', async () => {
      await api.logout();
      state.user = null;
      state.portfolio = null;
      closeModal('modalSettings');
      updateAuthButton();
      await loadGames();
      refreshPortfolio();
      showToast('Signed out.');
    });

    $('btnSaveSettings').addEventListener('click', () => {
      api.setServerUrl($('settingsServerUrl').value);
      location.reload();
    });

    // Cash presets in Create Game Wizard
    document.querySelectorAll('.preset-chip[data-cash]').forEach((b) =>
      b.addEventListener('click', () => { $('cgCash').value = b.dataset.cash; })
    );

    $('createGameForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      $('cgError').textContent = '';
      const cats = Array.from(document.querySelectorAll('.cg-cat:checked')).map((c) => c.value);
      if (cats.length === 0) {
        $('cgError').textContent = 'Select at least one asset category.';
        return;
      }
      const maxLev = Number($('cgMaxLev').value);
      try {
        const res = await api.createGame({
          name: $('cgName').value,
          joinCode: $('cgJoinCode').value,
          description: $('cgDesc').value,
          startAt: $('cgStartAt').value,
          endAt: $('cgEndAt').value,
          visibility: $('cgVisibility').value,
          startingCash: Number($('cgCash').value),
          marginEnabled: maxLev > 1,
          maxLeverage: maxLev,
          marginMode: $('cgMarginMode').value,
          maxPositionPct: Number($('cgMaxPosPct').value),
          feeBps: Number($('cgFeeBps').value),
          rationaleMode: $('cgRationale').value,
          allowShorting: $('cgShorting').checked,
          allowLimitOrders: $('cgLimits').checked,
          fundingEnabled: $('cgFunding').checked,
          portfolioVisibility: $('cgShowHoldings').checked ? 'visible' : 'hidden',
          allowReset: $('cgAllowReset').checked,
          joinAsPlayer: $('cgJoinAsPlayer').checked,
          allowedCategories: cats,
        });
        closeModal('modalCreateGame');
        state.activeGameId = res.game.id;
        localStorage.setItem('ma_active_game', state.activeGameId);
        showToast(`Competition launched! Join Code: ${res.game.joinCode}`);
        await loadGames();
        await refreshPortfolio();
        await refreshLeaderboard();
        setActiveTab(res.game.isJoined === false ? 'host' : 'portfolio');
      } catch (err) {
        $('cgError').textContent = err.message;
      }
    });

    // Quick Join Game
    $('quickJoinForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!state.user) return openModal('modalAuth');
      try {
        const res = await api.joinGame({ joinCode: $('inputJoinCode').value, teamName: $('inputJoinTeam').value });
        $('inputJoinCode').value = '';
        state.activeGameId = res.game.id;
        localStorage.setItem('ma_active_game', state.activeGameId);
        showToast(`Joined "${res.game.name}" with ${fmtMoney(res.game.startingCash)}!`);
        await loadGames();
        await refreshPortfolio();
        await refreshLeaderboard();
        setActiveTab('portfolio');
      } catch (err) {
        showToast(err.message, true);
      }
    });

    // Trade terminal controls
    $('tradeSearchInput').addEventListener('input', renderTradeMarketList);
    $('tradeCatPills').addEventListener('click', (e) => {
      const b = e.target.closest('.cat-pill');
      if (!b) return;
      state.tradeCatFilter = b.dataset.cat;
      $('tradeCatPills').querySelectorAll('.cat-pill').forEach((x) => x.classList.toggle('active', x === b));
      renderTradeMarketList();
    });
    $('tradeMarketList').addEventListener('click', (e) => {
      const row = e.target.closest('[data-select-sym]');
      if (!row) return;
      state.selectedSymbolId = row.dataset.selectSym;
      renderTradeMarketList();
      renderTradeAssetHeader();
      renderTickerPositionStrip();
      updateTicketRulesAndMax();
      updateTicketPreview();
      loadSelectedCandles();
      loadOrderBook();
    });

    $('tradeTfButtons').addEventListener('click', (e) => {
      const b = e.target.closest('.tf-btn');
      if (!b) return;
      state.tradeInterval = b.dataset.tf;
      $('tradeTfButtons').querySelectorAll('.tf-btn').forEach((x) => x.classList.toggle('active', x === b));
      loadSelectedCandles();
    });
    $('tradeChartTypeButtons').addEventListener('click', (e) => {
      const b = e.target.closest('.tf-btn');
      if (!b) return;
      if (b.id === 'btnToggleDepth') {
        state.showDepth = !state.showDepth;
        b.classList.toggle('active', state.showDepth);
        $('depthPanel').classList.toggle('hidden', !state.showDepth);
        setTimeout(() => state.chart?.resize(), 30);
        if (state.showDepth) loadOrderBook();
        return;
      }
      state.tradeChartType = b.dataset.ctype;
      $('tradeChartTypeButtons').querySelectorAll('.tf-btn[data-ctype]').forEach((x) => x.classList.toggle('active', x === b));
      state.chart?.setChartType(state.tradeChartType);
    });

    $('btnSideLong').addEventListener('click', () => {
      state.tradeSide = 'long';
      $('btnSideLong').classList.add('active');
      $('btnSideShort').classList.remove('active');
      updateTicketPreview();
    });
    $('btnSideShort').addEventListener('click', () => {
      state.tradeSide = 'short';
      $('btnSideShort').classList.add('active');
      $('btnSideLong').classList.remove('active');
      updateTicketPreview();
    });
    $('orderTypeGroup').addEventListener('click', (e) => {
      const b = e.target.closest('.seg3-btn');
      if (!b || b.disabled) return;
      state.orderType = b.dataset.otype;
      $('orderTypeGroup').querySelectorAll('.seg3-btn').forEach((x) => x.classList.toggle('active', x === b));
      const showTrig = state.orderType !== 'market';
      $('triggerPriceField').classList.toggle('hidden', !showTrig);
      $('triggerPriceLabel').textContent = state.orderType === 'limit' ? 'Limit Price (USD)' : 'Stop Trigger Price (USD)';
      if (showTrig && !$('inputTriggerPrice').value) {
        const m = getSelectedMarket();
        if (m) $('inputTriggerPrice').value = m.price.toFixed(2);
      }
      updateTicketPreview();
    });

    ['inputOrderSize', 'sizeUnitSelect', 'inputLeverage', 'inputTriggerPrice'].forEach((id) =>
      $(id).addEventListener('input', updateTicketPreview)
    );
    document.querySelectorAll('.pct-btn[data-pct]').forEach((b) =>
      b.addEventListener('click', () => {
        const acct = state.portfolio?.account;
        const game = getActiveGame();
        const m = getSelectedMarket();
        if (!acct || !game || !m) return;
        const maxCol = Math.min(acct.cashBalance * 0.995, acct.equity * (game.maxPositionPct / 100));
        const pct = b.dataset.pct === 'max' ? 1 : Number(b.dataset.pct) / 100;
        const targetCol = Math.max(0, maxCol * pct);
        const lev = game.marginEnabled ? Number($('inputLeverage').value) || 1 : 1;
        const unit = $('sizeUnitSelect').value;
        if (unit === 'margin') $('inputOrderSize').value = targetCol.toFixed(2);
        else if (unit === 'notional') $('inputOrderSize').value = (targetCol * lev).toFixed(2);
        else $('inputOrderSize').value = ((targetCol * lev) / m.price).toFixed(4);
        updateTicketPreview();
      })
    );
    $('btnSubmitOrder').addEventListener('click', submitOrder);

    // Markets explorer filters & Trade button
    $('marketsSearchInput').addEventListener('input', renderMarketsTable);
    $('marketsCatSelect').addEventListener('change', renderMarketsTable);
    $('marketsTableBody').addEventListener('click', (e) => {
      const b = e.target.closest('[data-trade-sym]');
      if (!b) return;
      state.selectedSymbolId = b.dataset.tradeSym;
      setActiveTab('trade');
      renderTradeMarketList();
      renderTradeAssetHeader();
      renderTickerPositionStrip();
      updateTicketRulesAndMax();
      updateTicketPreview();
      loadSelectedCandles();
      loadOrderBook();
    });

    // Portfolio & Ticker Strip delegated actions (Close, SL/TP, Cancel Order, Jump Symbol)
    document.body.addEventListener('click', async (e) => {
      const jump = e.target.closest('[data-jump-sym]');
      if (jump) {
        state.selectedSymbolId = jump.dataset.jumpSym;
        setActiveTab('trade');
        return;
      }

      const closeBtn = e.target.closest('[data-close-pos]');
      if (closeBtn) {
        const game = getActiveGame();
        if (!game) return;
        try {
          await api.closePosition(game.id, closeBtn.dataset.closePos, Number(closeBtn.dataset.ratio || 1));
          showToast('Position updated.');
          await refreshPortfolio();
          refreshLeaderboard();
        } catch (err) {
          showToast(err.message, true);
        }
        return;
      }

      const editRisk = e.target.closest('[data-edit-risk]');
      if (editRisk) {
        const pos = state.portfolio?.account?.positions?.find((p) => p.id === editRisk.dataset.editRisk);
        if (!pos) return;
        $('riskPosId').value = pos.id;
        $('riskModalTitle').textContent = `SL / TP · ${pos.ticker} (${pos.side.toUpperCase()})`;
        $('riskPosInfo').textContent = `Entry ${fmtPx(pos.entryPrice)} · Mark ${fmtPx(pos.markPrice)} · Est. Liq ${pos.estLiqPrice ? fmtPx(pos.estLiqPrice) : '—'}`;
        $('riskSlInput').value = pos.stopLoss ?? '';
        $('riskTpInput').value = pos.takeProfit ?? '';
        $('riskEditError').textContent = '';
        openModal('modalRiskEdit');
        return;
      }

      const cancelBtn = e.target.closest('[data-cancel-order]');
      if (cancelBtn) {
        const game = getActiveGame();
        try {
          await api.cancelOrder(game.id, cancelBtn.dataset.cancelOrder);
          showToast('Order canceled.');
          refreshPortfolio();
        } catch (err) {
          showToast(err.message, true);
        }
        return;
      }

      const qJoin = e.target.closest('[data-quick-join]');
      if (qJoin) {
        e.stopPropagation();
        if (!state.user) return openModal('modalAuth');
        try {
          const res = await api.joinGame({ joinCode: qJoin.dataset.quickJoin });
          state.activeGameId = res.game.id;
          showToast(`Joined "${res.game.name}"!`);
          await loadGames();
          await refreshPortfolio();
          await refreshLeaderboard();
        } catch (err) {
          showToast(err.message, true);
        }
        return;
      }

      const pickGame = e.target.closest('[data-pick-game]');
      if (pickGame) {
        state.activeGameId = pickGame.dataset.pickGame;
        localStorage.setItem('ma_active_game', state.activeGameId);
        renderGameSelector();
        renderGamesList();
        const g = getActiveGame();
        $('navHostTab').classList.toggle('hidden', !g || !g.isHost);
        await refreshLeaderboard();
        await refreshPortfolio();
        return;
      }

      const hostReset = e.target.closest('[data-host-reset]');
      if (hostReset) {
        const game = getActiveGame();
        if (!confirm('Reset this student account back to starting cash and clear open positions?')) return;
        try {
          await api.hostResetParticipant(game.id, hostReset.dataset.hostReset);
          showToast('Student account reset.');
          refreshHostConsole();
        } catch (err) {
          showToast(err.message, true);
        }
      }
    });

    $('riskEditForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const game = getActiveGame();
      $('riskEditError').textContent = '';
      try {
        await api.updatePositionRisk(game.id, $('riskPosId').value, {
          stopLoss: $('riskSlInput').value,
          takeProfit: $('riskTpInput').value,
        });
        closeModal('modalRiskEdit');
        showToast('Stop-Loss / Take-Profit updated.');
        refreshPortfolio();
      } catch (err) {
        $('riskEditError').textContent = err.message;
      }
    });

    // Leaderboard sort
    $('lbSortPills').addEventListener('click', (e) => {
      const b = e.target.closest('.cat-pill');
      if (!b) return;
      state.leaderboardSort = b.dataset.sort;
      $('lbSortPills').querySelectorAll('.cat-pill').forEach((x) => x.classList.toggle('active', x === b));
      refreshLeaderboard();
    });

    // Host controls
    $('btnHostPause').addEventListener('click', async () => {
      await api.setHostGameStatus(getActiveGame().id, 'paused');
      showToast('Competition paused.');
      await loadGames();
      refreshHostConsole();
    });
    $('btnHostResume').addEventListener('click', async () => {
      await api.setHostGameStatus(getActiveGame().id, 'active');
      showToast('Competition resumed.');
      await loadGames();
      refreshHostConsole();
    });
    $('btnHostEnd').addEventListener('click', async () => {
      if (!confirm('End this competition now and freeze final rankings?')) return;
      await api.setHostGameStatus(getActiveGame().id, 'ended');
      showToast('Competition ended. Final standings locked.');
      await loadGames();
      refreshHostConsole();
    });
    $('btnExportStandings').addEventListener('click', async () => {
      const g = getActiveGame();
      if (!g) return;
      try {
        await api.downloadCsv(g.id, g.joinCode, 'standings');
        showToast('Standings CSV downloaded.');
      } catch (err) {
        showToast(err.message, true);
      }
    });
    $('btnExportTrades').addEventListener('click', async () => {
      const g = getActiveGame();
      if (!g) return;
      try {
        await api.downloadCsv(g.id, g.joinCode, 'trades');
        showToast('Trades & Rationales CSV downloaded.');
      } catch (err) {
        showToast(err.message, true);
      }
    });
    $('btnHostDelete').addEventListener('click', async () => {
      const g = getActiveGame();
      if (!g) return;
      if (!confirm(`Permanently delete "${g.name}" and purge ALL participant portfolios, trades, and rationales? This cannot be undone.`)) return;
      try {
        await api.deleteGame(g.id);
        showToast('Competition and all participant data permanently deleted.');
        await loadGames();
        setActiveTab('games');
        refreshPortfolio();
      } catch (err) {
        showToast(err.message, true);
      }
    });
  }

  // ==================== REAL-TIME LIVE UPDATES ====================
  function applyIncomingTicks(prices) {
    if (!prices) return;
    let selectedUpdated = false;
    for (const [id, px] of Object.entries(prices)) {
      const m = state.marketsById.get(id);
      if (!m) continue;
      m.price = px;
      m.markPx = px;
      m.change24h = px - m.prevDayPx;
      m.change24hPct = m.prevDayPx > 0 ? (m.change24h / m.prevDayPx) * 100 : 0;
      if (id === state.selectedSymbolId) selectedUpdated = true;
    }
    if (selectedUpdated) {
      const m = getSelectedMarket();
      if (m) {
        renderTradeAssetHeader();
        state.chart?.applyLiveTickPrice?.(m.price);
        updateTicketPreview();
      }
    }
    if (state.activeTab === 'trade') renderTradeMarketList();
    if (state.activeTab === 'markets') renderMarketsTable();
  }

  async function init() {
    applyColorRegion();
    bindEvents();

    const det = await api.detectMode();
    state.mode = det.mode;

    const me = await api.getMe();
    state.user = me.user || null;
    updateAuthButton();

    await loadMarkets();
    await loadGames();
    updateTicketRulesAndMax();

    if (!localStorage.getItem('ma_legal_ack_v1')) {
      openModal('modalLegal');
    } else if (state.user) {
      await refreshPortfolio();
      await refreshLeaderboard();
    } else if (api.mode === 'server') {
      openModal('modalAuth');
    }
    if (state.user) {
      await refreshPortfolio();
      await refreshLeaderboard();
    }

    // Live SSE stream in server mode
    api.connectStream({
      onMarket: (ev) => {
        if (ev.type === 'ticks') applyIncomingTicks(ev.prices);
        else if (ev.type === 'refresh') loadMarkets();
      },
      onTrade: () => {
        if (state.activeTab === 'games') refreshLeaderboard();
        if (state.activeTab === 'host') refreshHostConsole();
      },
      onEngine: (ev) => {
        refreshPortfolio();
        refreshLeaderboard();
        const liq = (ev.events || []).find((x) => x.type === 'liquidation');
        if (liq) showToast(`Liquidation executed on ${liq.ticker}`, true);
      },
    });

    // Periodic refresh for live portfolio P/L & leaderboard
    setInterval(() => {
      if (!state.user) return;
      if (state.activeTab === 'portfolio' || state.activeTab === 'trade') refreshPortfolio();
      if (state.activeTab === 'games') refreshLeaderboard();
      if (state.activeTab === 'host') refreshHostConsole();
      renderGameSelector();
    }, 6000);
  }

  init();
})(window);
