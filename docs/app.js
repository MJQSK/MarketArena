/* MarketArena v2.0 | Application Controller
   7 Stages: Trade Terminal (15 Indicators, 17 Drawing Tools, Multi-Asset Compare, Depth Heatbar Book, Order Ticket),
   2x2 Multi-Chart Grid, Live Stock Insights, Portfolio Dashboard (Hover Curve, Donut, P/L Bars),
   5-Calculator Trading Tools, Competitive Leaderboard & Podium, and Host Console */
(function (global) {
  const api = new global.MarketArenaApi();
  const COMPARE_PALETTE = ['#38bdf8', '#f472b6', '#fbbf24', '#a78bfa', '#fb923c', '#22d3ee', '#e879f9', '#4ade80', '#f87171'];

  const RANGE_TO_INTERVAL = {
    '1D': { interval: '5m', bars: 288 },
    '5D': { interval: '15m', bars: 320 },
    '1M': { interval: '1h', bars: 320 },
    '3M': { interval: '4h', bars: 300 },
    '6M': { interval: '1d', bars: 180 },
    '1Y': { interval: '1d', bars: 365 },
    'ALL': { interval: '1w', bars: 240 },
  };

  function safeJsonParse(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed !== null && typeof parsed === 'object' ? parsed : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function playAlertSound() {
    try {
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(1320, ctx.currentTime + 0.12);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.26);
      setTimeout(() => ctx.close?.().catch?.(() => {}), 350);
    } catch (_) {}
  }

  const state = {
    user: null,
    mode: 'detecting',
    marketMode: 'demo',
    streamConnected: true,
    games: [],
    activeGameId: localStorage.getItem('ma_active_game') || '',
    portfolio: null,
    leaderboardData: null,
    leaderboardSort: 'return',
    hostData: null,
    markets: [],
    marketsById: new Map(),
    watchlist: new Set(
      Array.isArray(safeJsonParse('ma_watchlist_v2', null))
        ? safeJsonParse('ma_watchlist_v2', ['xyz:NVDA', 'xyz:AAPL', 'xyz:BABA', 'xyz:SP500'])
        : ['xyz:NVDA', 'xyz:AAPL', 'xyz:BABA', 'xyz:SP500']
    ),
    alerts: safeJsonParse('ma_alerts_v2', {}),
    drawingsBySymbol: safeJsonParse('ma_drawings_v1', {}),
    selectedSymbolId: localStorage.getItem('ma_selected_sym') || 'xyz:NVDA',
    selectedCandles: [],
    selectedCandlesSymbolId: '',
    tradeSide: 'long',
    orderType: 'market',
    tradeInterval: '15m',
    tradeRange: '1D',
    tradeChartType: 'candles',
    indicators: { volume: true, ema20: true },
    compareIds: [],
    showBook: false,
    sidebarCat: 'all',
    sidebarSort: 'volume',
    activeTab: 'trade',
    pfPerfMode: 'pct',
    chart: null,
    gridSymbols: ['xyz:NVDA', 'xyz:BABA', 'xyz:SP500', 'xyz:GOLD'],
    gridCharts: [],
    selectedGridIdx: 0,
    toolsPanel: null,
    colorRegion: localStorage.getItem('ma_color_region') || 'us',
  };

  const $ = (id) => document.getElementById(id);

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }
  function fmtMoney(n, showSign = false) {
    if (n === null || n === undefined || !Number.isFinite(Number(n))) return '--';
    const v = Number(n);
    const sign = v < 0 ? '-' : showSign && v > 0 ? '+' : '';
    return `${sign}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  function fmtPx(n, ticker = '') {
    if (n === null || n === undefined || !Number.isFinite(Number(n))) return '--';
    const v = Number(n);
    if (global.HS?.formatAssetValue) return global.HS.formatAssetValue(v, ticker);
    const abs = Math.abs(v);
    if (abs >= 10) return `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    if (abs >= 1) return `$${v.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 })}`;
    return `$${v.toLocaleString('en-US', { minimumFractionDigits: 4, maximumFractionDigits: 5 })}`;
  }
  function fmtInputPx(n) {
    const v = Number(n);
    if (!Number.isFinite(v) || v <= 0) return '';
    return v.toFixed(v < 10 ? 4 : 2);
  }
  function copyText(text, successMsg) {
    if (!navigator.clipboard?.writeText) {
      showToast(`Copy manually: ${text}`);
      return;
    }
    navigator.clipboard
      .writeText(text)
      .then(() => showToast(successMsg))
      .catch(() => showToast(`Copy manually: ${text}`, true));
  }
  function fmtPct(n, showSign = true) {
    if (n === null || n === undefined || !Number.isFinite(Number(n))) return '--';
    const v = Number(n);
    return `${showSign && v > 0 ? '+' : ''}${v.toFixed(2)}%`;
  }
  function fmtCompactUsd(n) {
    const v = Number(n || 0);
    if (v >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
    if (v >= 1e6) return `$${(v / 1e6).toFixed(1)}M`;
    if (v >= 1e3) return `$${(v / 1e3).toFixed(0)}K`;
    return `$${v.toFixed(0)}`;
  }
  function fmtTime(ts) {
    if (!ts) return '--';
    return new Date(ts).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  function fmtCountdown(endAt) {
    const diff = endAt - Date.now();
    if (diff <= 0) return 'Ended';
    const d = Math.floor(diff / 86_400_000);
    const h = Math.floor((diff % 86_400_000) / 3_600_000);
    const m = Math.floor((diff % 3_600_000) / 60_000);
    return d > 0 ? `${d}d ${h}h left` : `${h}h ${m}m left`;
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
    state.chart?.resize();
    state.gridCharts.forEach((c) => c?.resize());
    if (state.portfolio && state.activeTab === 'portfolio') renderPortfolio();
  }

  function getActiveGame() {
    return state.games.find((g) => g.id === state.activeGameId) || state.games[0] || null;
  }
  function getSelectedMarket() {
    return state.marketsById.get(state.selectedSymbolId) || state.markets[0] || null;
  }
  function closeAllPopovers() {
    ['indicatorsPopover', 'drawingToolsPopover', 'comparePopover', 'alertPopover'].forEach((id) => $(id)?.classList.add('hidden'));
  }
  function openModal(id) { $(id)?.classList.remove('hidden'); }
  function closeModal(id) { $(id)?.classList.add('hidden'); }

  function setActiveTab(tab) {
    state.activeTab = tab;
    closeAllPopovers();
    $('mainSidebar')?.classList.remove('mobile-open');
    document.querySelectorAll('#mainNav .seg-btn').forEach((b) => {
      const active = b.dataset.tab === tab;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    document.querySelectorAll('#mobileNav .mob-nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    document.querySelectorAll('.stage').forEach((s) => s.classList.toggle('hidden', s.id !== `stage-${tab}`));

    if (tab === 'trade') {
      ensureMainChart();
      setTimeout(() => state.chart?.resize(), 30);
      loadSelectedCandles();
      if (state.showBook) loadOrderBook();
      updateTicketPreview();
    } else if (tab === 'grid') {
      initMultiGrid();
    } else if (tab === 'insights') {
      if (state.selectedCandlesSymbolId !== state.selectedSymbolId) {
        loadSelectedCandles(true).then(() => {
          if (state.activeTab === 'insights') renderInsightsView();
        });
      }
      renderInsightsView();
    } else if (tab === 'portfolio') {
      if (state.portfolio) {
        requestAnimationFrame(() => drawEquityCurve(state.portfolio.snapshots, state.portfolio.game.startingCash, state.portfolio.account.equity));
      }
      refreshPortfolio();
    } else if (tab === 'tools') {
      state.toolsPanel?.syncFromContext(true);
      state.toolsPanel?.recalculate();
    } else if (tab === 'games') {
      refreshLeaderboard();
    } else if (tab === 'host') {
      refreshHostConsole();
    }
  }

  function updateAuthButton() {
    const btn = $('btnAuthAction');
    if (state.user) {
      btn.textContent = `${state.user.displayName}`;
      btn.className = 'btn btn-ghost btn-sm';
      $('btnLogout').classList.toggle('hidden', api.mode === 'sandbox');
    } else {
      btn.textContent = 'Sign In';
      btn.className = 'btn btn-accent btn-sm';
      $('btnLogout').classList.add('hidden');
    }
  }

  function updateFeedBadge() {
    const pill = $('feedPill');
    const txt = $('feedPillText');
    if (api.mode === 'server' && !state.streamConnected) {
      pill.classList.add('demo');
      txt.textContent = 'Reconnecting…';
    } else if (state.marketMode === 'live') {
      pill.classList.remove('demo');
      txt.textContent = api.mode === 'sandbox' ? 'LIVE 24/7 · Sandbox' : 'LIVE 24/7';
      $('chartSourceBadge').textContent = '24/7 Live Educational Market Feed';
    } else {
      pill.classList.add('demo');
      txt.textContent = '24/7 Sim Feed';
      $('chartSourceBadge').textContent = '24/7 Classroom Simulated Market Feed';
    }
    $('sandboxBanner').classList.toggle('hidden', api.mode !== 'sandbox');
    $('settingsModeReadout').textContent =
      api.mode === 'server'
        ? `Connected to Classroom Server (${api.baseUrl || window.location.origin})`
        : 'Static GitHub Pages Sandbox Mode (Local Browser)';
  }

  function updateHostNavVisibility() {
    const g = getActiveGame();
    const isHost = Boolean(g && g.isHost);
    $('navHostTab')?.classList.toggle('hidden', !isHost);
    $('mobHostBtn')?.classList.toggle('hidden', !isHost);
    $('mobileNav')?.classList.toggle('has-host', isHost);
    if (state.activeTab === 'host' && !isHost) {
      setActiveTab('trade');
    }
  }

  function clearPrivateViews() {
    if ($('podiumGrid')) $('podiumGrid').innerHTML = '';
    if ($('leaderboardTableBody')) {
      $('leaderboardTableBody').innerHTML = state.user
        ? ''
        : '<tr><td colspan="8" class="empty-cell">Sign in with a classroom nickname to view live competition standings.</td></tr>';
    }
    if ($('gameRulesGrid')) $('gameRulesGrid').innerHTML = '';
    if ($('hostKpiStrip')) $('hostKpiStrip').innerHTML = '';
    if ($('hostRosterBody')) $('hostRosterBody').innerHTML = '';
    if ($('hostTradesBody')) $('hostTradesBody').innerHTML = '';
  }

  async function switchActiveGame(gameId, { refreshData = true } = {}) {
    state.activeGameId = gameId || '';
    if (state.activeGameId) localStorage.setItem('ma_active_game', state.activeGameId);
    else localStorage.removeItem('ma_active_game');
    state.portfolio = null;
    state.leaderboardData = null;
    state.hostData = null;
    _lastPosSig = '';
    _lastOpenOrdersSig = '';
    _lastTradesSig = '';
    clearPrivateViews();
    renderGameSelector();
    renderGamesList();
    updateHostNavVisibility();
    renderTradeAssetHeader();
    renderTickerPositionStrip();
    updateTicketRulesAndMax();
    updateTicketPreview();
    renderSidebarMarkets();
    if (state.activeTab === 'insights') {
      renderInsightsView();
    }
    if (refreshData && state.user) {
      await Promise.all([refreshPortfolio(), refreshLeaderboard()]);
      const g = getActiveGame();
      if (state.activeTab === 'host' && g?.isHost) refreshHostConsole();
    } else {
      updateTitlebarBanner();
    }
    if (state.activeTab === 'tools') {
      state.toolsPanel?.syncFromContext(true);
      state.toolsPanel?.recalculate();
    }
  }

  function updateTitlebarBanner() {
    const acct = state.portfolio?.account;
    if (!acct) {
      $('tbEquity').textContent = '--';
      $('tbReturn').textContent = '--';
      $('tbBuyingPower').textContent = '--';
      $('tbRank').textContent = '#--';
      $('titlebarPortfolioBanner').title = 'Open Portfolio Dashboard (⌘4)';
      return;
    }
    $('tbEquity').textContent = fmtMoney(acct.equity);
    const retEl = $('tbReturn');
    retEl.textContent = fmtPct(acct.totalReturnPct);
    retEl.className = `pb-pnl ${acct.totalReturnPct >= 0 ? 'pos-val' : 'neg-val'}`;
    $('titlebarPortfolioBanner').title = `Open Portfolio Dashboard (⌘4) · Return: ${fmtPct(acct.totalReturnPct)} (${fmtMoney(acct.totalReturnDollar, true)})`;
    $('tbBuyingPower').textContent = fmtCompactUsd(acct.buyingPower);
    const myLb = state.leaderboardData?.leaderboard?.find((r) => r.userId === state.user?.id);
    $('tbRank').textContent = myLb ? `#${myLb.rank}/${state.leaderboardData.leaderboard.length}` : '#--';
  }

  // ==================== SIDEBAR WATCHLIST & 24/7 EXPLORER ====================
  let _lastSidebarStructKey = '';
  function renderSidebarMarkets(flashMap = null) {
    const searchEl = $('sidebarSearch');
    const q = (searchEl?.value || '').trim().toLowerCase();
    $('btnClearSearch')?.classList.toggle('hidden', !(searchEl?.value));
    const cat = state.sidebarCat;
    const sort = state.sidebarSort;
    const game = getActiveGame();
    const allowedSet = game ? new Set(game.allowedCategories) : null;
    const heldMap = new Map((state.portfolio?.account?.positions || []).map((p) => [p.symbolId, p]));

    let list = state.markets.filter((m) => {
      if (cat === 'watchlist' && !state.watchlist.has(m.id)) return false;
      else if (cat === 'asia' && m.region !== 'asia') return false;
      else if (!['all', 'watchlist', 'asia'].includes(cat) && m.category !== cat) return false;
      if (q && !m.ticker.toLowerCase().includes(q) && !(m.companyName || '').toLowerCase().includes(q)) return false;
      return true;
    });

    list = [...list].sort((a, b) => {
      if (sort === 'change') return Math.abs(b.change24hPct) - Math.abs(a.change24hPct);
      if (sort === 'price') return b.price - a.price;
      if (sort === 'name') return a.ticker.localeCompare(b.ticker);
      return b.dayNtlVlm - a.dayNtlVlm;
    });

    $('sidebarCountMeta').textContent = `${list.length} assets`;
    const listEl = $('sidebarMarketList');
    const structKey = `${state.selectedSymbolId}|${list
      .map((m) => {
        const disabled = allowedSet && !allowedSet.has(m.category) ? 1 : 0;
        const starred = state.watchlist.has(m.id) ? 1 : 0;
        const pos = heldMap.get(m.id);
        return `${m.id}:${disabled}:${starred}:${pos ? `${pos.side}${Number(pos.leverage).toFixed(0)}` : ''}`;
      })
      .join(',')}`;

    if (structKey === _lastSidebarStructKey && listEl.children.length === list.length) {
      const toFlash = [];
      for (let i = 0; i < list.length; i++) {
        const m = list[i];
        const rowEl = listEl.children[i];
        if (!rowEl) continue;
        const pxEl = rowEl.querySelector('.mkt-px');
        const chgEl = rowEl.querySelector('.mkt-chg');
        const cls = m.change24hPct >= 0 ? 'pos-val' : 'neg-val';
        if (pxEl) pxEl.textContent = fmtPx(m.price, m.ticker);
        if (chgEl) {
          chgEl.textContent = fmtPct(m.change24hPct);
          chgEl.className = `mkt-chg ${cls}`;
        }
        const flashDir = flashMap?.get(m.id);
        if (flashDir) {
          rowEl.classList.remove('flash-up', 'flash-down');
          toFlash.push([rowEl, flashDir === 'up' ? 'flash-up' : 'flash-down']);
        }
      }
      if (toFlash.length > 0) {
        requestAnimationFrame(() => {
          for (const [el, cls] of toFlash) el.classList.add(cls);
        });
      }
      return;
    }

    _lastSidebarStructKey = structKey;
    listEl.innerHTML = list
      .map((m) => {
        const disabled = allowedSet && !allowedSet.has(m.category);
        const cls = m.change24hPct >= 0 ? 'pos-val' : 'neg-val';
        const starred = state.watchlist.has(m.id);
        const pos = heldMap.get(m.id);
        const flashDir = flashMap?.get(m.id);
        const flashCls = flashDir === 'up' ? 'flash-up' : flashDir === 'down' ? 'flash-down' : '';
        return `
          <div class="mkt-row ${m.id === state.selectedSymbolId ? 'active' : ''} ${disabled ? 'disabled' : ''} ${flashCls}" data-select-sym="${esc(m.id)}">
            <div class="mkt-left">
              <button class="star-mini ${starred ? 'starred' : ''}" data-star-sym="${esc(m.id)}" title="Watchlist">${starred ? '★' : '☆'}</button>
              <div class="mkt-info">
                <div class="mkt-ticker-line">
                  <span class="mkt-ticker">${esc(m.ticker)}</span>
                  ${pos ? `<span class="pos-pill-mini ${pos.side}">${pos.side === 'long' ? 'L' : 'S'} ${Number(pos.leverage).toFixed(0)}×</span>` : ''}
                  ${m.region === 'asia' ? '<span class="region-dot">APAC</span>' : ''}
                </div>
                <span class="mkt-name">${esc(m.companyName)}</span>
              </div>
            </div>
            <div class="mkt-right">
              <div class="mkt-px">${fmtPx(m.price, m.ticker)}</div>
              <div class="mkt-chg ${cls}">${fmtPct(m.change24hPct)}</div>
            </div>
          </div>`;
      })
      .join('');
  }

  function setOrderType(otype, syncTriggerPrice = true) {
    state.orderType = otype;
    $('orderTypeGroup')?.querySelectorAll('.seg3-btn').forEach((x) => x.classList.toggle('active', x.dataset.otype === otype));
    const showTrig = otype !== 'market';
    $('triggerPriceField')?.classList.toggle('hidden', !showTrig);
    if ($('triggerPriceLabel')) {
      $('triggerPriceLabel').textContent = otype === 'limit' ? 'Limit Price' : 'Stop Trigger Price';
    }
    if (!showTrig) {
      if ($('inputTriggerPrice')) $('inputTriggerPrice').value = '';
    } else if (syncTriggerPrice && getSelectedMarket()) {
      $('inputTriggerPrice').value = fmtInputPx(getSelectedMarket().price);
    }
    updateTicketPreview();
  }

  async function selectSymbol(symId) {
    if (!state.marketsById.has(symId)) return;
    if (state.activeTab === 'grid') {
      state.gridSymbols[state.selectedGridIdx] = symId;
      loadGridPane(state.selectedGridIdx);
      return;
    }
    const changed = state.selectedSymbolId !== symId;
    state.selectedSymbolId = symId;
    localStorage.setItem('ma_selected_sym', symId);
    if (changed) {
      state.selectedCandles = [];
      state.selectedCandlesSymbolId = '';
      const nextM = getSelectedMarket();
      if ($('inputSL')) $('inputSL').value = '';
      if ($('inputTP')) $('inputTP').value = '';
      if ($('inputTriggerPrice')) {
        $('inputTriggerPrice').value = state.orderType !== 'market' && nextM ? fmtInputPx(nextM.price) : '';
      }
      if (state.compareIds.includes(symId)) {
        state.compareIds = state.compareIds.filter((id) => id !== symId);
        if (state.compareIds.length === 0) refreshCompareSeries();
      }
      if (state.chart) {
        const savedDrawings = Array.isArray(state.drawingsBySymbol[symId]) ? state.drawingsBySymbol[symId] : [];
        state.chart.setDrawings?.(savedDrawings);
        updateDrawCountBadge(savedDrawings.length);
      }
    }
    renderSidebarMarkets();
    renderTradeAssetHeader();
    renderTickerPositionStrip();
    updateTicketRulesAndMax();
    updateTicketPreview();
    renderAlertsBadge();
    $('mainSidebar')?.classList.remove('mobile-open');

    if (state.activeTab === 'trade') {
      await loadSelectedCandles();
      if (state.showBook) loadOrderBook();
    } else if (state.activeTab === 'insights') {
      await loadSelectedCandles(true);
      renderInsightsView();
    } else if (state.activeTab === 'tools') {
      state.toolsPanel?.syncFromContext(true);
      state.toolsPanel?.recalculate();
    }
  }

  // ==================== MAIN PRO CHART + INDICATORS + DRAWINGS + COMPARE ====================
  function updateDrawCountBadge(count) {
    const badge = $('drawCountBadge');
    if (badge) {
      badge.textContent = String(count);
      badge.classList.toggle('hidden', count === 0);
    }
  }

  function ensureMainChart() {
    if (state.chart || !global.HS?.InteractiveFinancialChart) return;
    state.chart = new global.HS.InteractiveFinancialChart($('tradeChartHost'), {
      compact: false,
      onHover: (info) => {
        if (!info || !info.candle) return;
        const c = info.candle;
        const tk = getSelectedMarket()?.ticker || '';
        const chg = c.o > 0 ? ((c.c - c.o) / c.o) * 100 : 0;
        $('tradeOhlcHud').innerHTML = `O <strong>${fmtPx(c.o, tk)}</strong>  H <strong>${fmtPx(c.h, tk)}</strong>  L <strong>${fmtPx(c.l, tk)}</strong>  C <strong>${fmtPx(c.c, tk)}</strong>  <span class="${chg >= 0 ? 'pos-val' : 'neg-val'}">(${fmtPct(chg)})</span>`;
      },
      onAutoScaleChange: (isAuto) => $('btnAutoScale')?.classList.toggle('active', isAuto),
      onToolChange: (tool) => {
        document.querySelectorAll('#drawingRail .draw-btn[data-tool], #drawingToolsPopover .draw-menu-item[data-tool]').forEach((b) => {
          b.classList.toggle('active', b.dataset.tool === tool);
        });
      },
      onDrawingsChange: (list) => {
        const arr = Array.isArray(list) ? list : [];
        updateDrawCountBadge(arr.length);
        if (state.selectedSymbolId) {
          if (arr.length > 0) state.drawingsBySymbol[state.selectedSymbolId] = arr;
          else delete state.drawingsBySymbol[state.selectedSymbolId];
          try {
            localStorage.setItem('ma_drawings_v1', JSON.stringify(state.drawingsBySymbol));
          } catch (_) {}
        }
      },
      onSelectionChange: (drawing) => {
        $('drawingStyleBar')?.classList.toggle('hidden', !drawing);
      },
    });
    state.chart.setIndicators(state.indicators);
    const initDrawings = Array.isArray(state.drawingsBySymbol[state.selectedSymbolId])
      ? state.drawingsBySymbol[state.selectedSymbolId]
      : [];
    if (initDrawings.length > 0) {
      state.chart.setDrawings?.(initDrawings);
      updateDrawCountBadge(initDrawings.length);
    }
  }

  let _candleReqSeq = 0;
  async function loadSelectedCandles(silent = false) {
    const m = getSelectedMarket();
    if (!m) return;
    if (!silent) ensureMainChart();
    const seq = ++_candleReqSeq;
    const bars = RANGE_TO_INTERVAL[state.tradeRange]?.bars || 240;
    try {
      const res = await api.getCandles(m.id, state.tradeInterval, bars);
      if (seq !== _candleReqSeq) return;
      state.selectedCandles = res.candles || [];
      state.selectedCandlesSymbolId = m.id;
      if (state.chart) {
        state.chart.setIntervalName(state.tradeInterval);
        state.chart.setChartType(state.tradeChartType);
        state.chart.setBaseLabel(m.ticker);
        state.chart.setCandles(state.selectedCandles, { resetView: true });
        syncChartLines();
        if (state.selectedCandles.length > 0 && state.compareIds.length > 0) refreshCompareSeries();
      }
    } catch (_) {}
  }

  function syncChartLines() {
    if (!state.chart) return;
    const m = getSelectedMarket();
    if (!m) return;
    const lines = [];
    const pos = state.portfolio?.account?.positions?.find((p) => p.symbolId === m.id || p.ticker === m.ticker);
    if (pos) {
      lines.push({ price: pos.entryPrice, label: `ENTRY ${pos.side.toUpperCase()}`, color: '#38bdf8' });
      if (pos.estLiqPrice) lines.push({ price: pos.estLiqPrice, label: 'EST. LIQ', color: '#fbbf24' });
      if (pos.stopLoss) lines.push({ price: pos.stopLoss, label: 'STOP LOSS', color: '#ff4d6d' });
      if (pos.takeProfit) lines.push({ price: pos.takeProfit, label: 'TAKE PROFIT', color: '#00d395' });
    }
    const symAlerts = state.alerts[m.id] || [];
    for (const a of symAlerts) {
      lines.push({ price: a.price, label: `ALERT ${a.dir === 'above' ? '▲' : '▼'}`, color: '#a78bfa' });
    }
    state.chart.setAlerts?.(lines);
  }

  function syncIndicatorUi() {
    const activeCount = Object.values(state.indicators).filter(Boolean).length;
    $('indCountBadge').textContent = String(activeCount);
    document.querySelectorAll('#indicatorQuickBar [data-ind]').forEach((b) => b.classList.toggle('active', Boolean(state.indicators[b.dataset.ind])));
    document.querySelectorAll('#indicatorsPopover input[data-ind]').forEach((cb) => { cb.checked = Boolean(state.indicators[cb.dataset.ind]); });
    state.chart?.setIndicators({ ...state.indicators });
  }

  let _cmpReqSeq = 0;
  async function refreshCompareSeries() {
    if (!state.chart) return;
    const badge = $('compareCountBadge');
    const bar = $('compareLegendBar');
    badge.textContent = String(state.compareIds.length);
    badge.classList.toggle('hidden', state.compareIds.length === 0);
    $('compareLimitHint').textContent = `${1 + state.compareIds.length} / 10 assets`;

    if (state.compareIds.length === 0) {
      _cmpReqSeq++;
      state.chart.setCompareSeries?.([]);
      bar.classList.add('hidden');
      renderComparePopover();
      return;
    }

    const seq = ++_cmpReqSeq;
    renderComparePopover();
    const bars = RANGE_TO_INTERVAL[state.tradeRange]?.bars || 240;
    const results = await Promise.all(
      state.compareIds.map(async (id, i) => {
        const m = state.marketsById.get(id);
        if (!m) return null;
        try {
          const res = await api.getCandles(m.id, state.tradeInterval, bars);
          if (res.candles?.length) {
            return {
              id: m.id,
              ticker: m.ticker,
              label: m.ticker,
              color: COMPARE_PALETTE[i % COMPARE_PALETTE.length],
              candles: res.candles,
            };
          }
        } catch (_) {}
        return null;
      })
    );
    if (seq !== _cmpReqSeq) return;
    const seriesList = results.filter(Boolean);
    state.chart.setCompareSeries?.(seriesList);
    bar.innerHTML = seriesList
      .map((s) => `<span class="cmp-chip" style="border-color:${s.color};color:${s.color}">${esc(s.ticker)} <button data-rm-cmp="${esc(s.id)}">×</button></span>`)
      .join('');
    bar.classList.toggle('hidden', seriesList.length === 0);
    renderComparePopover();
  }

  function renderComparePopover() {
    const q = ($('compareSearchInput')?.value || '').trim().toLowerCase();
    $('compareActiveChips').innerHTML = state.compareIds
      .map((id, i) => {
        const m = state.marketsById.get(id);
        return m ? `<span class="cmp-chip" style="border-color:${COMPARE_PALETTE[i % COMPARE_PALETTE.length]};color:${COMPARE_PALETTE[i % COMPARE_PALETTE.length]}">${esc(m.ticker)} <button data-rm-cmp="${esc(id)}">×</button></span>` : '';
      })
      .join('');
    const candidates = state.markets
      .filter((m) => m.id !== state.selectedSymbolId && !state.compareIds.includes(m.id))
      .filter((m) => !q || m.ticker.toLowerCase().includes(q) || m.companyName.toLowerCase().includes(q))
      .slice(0, 14);
    $('compareResultsList').innerHTML = candidates
      .map((m) => `<div class="cmp-res-row" data-add-cmp="${esc(m.id)}"><span><strong>${esc(m.ticker)}</strong> <span class="muted-xs">${esc(m.companyName)}</span></span><span class="${m.change24hPct >= 0 ? 'pos-val' : 'neg-val'}">${fmtPct(m.change24hPct)}</span></div>`)
      .join('');
  }

  // ==================== VISUAL ORDER BOOK (DEPTH HEATBARS) ====================
  async function loadOrderBook() {
    if (!state.showBook) return;
    const m = getSelectedMarket();
    if (!m) return;
    try {
      const book = await api.getOrderBook(m.id);
      const asks = (book.asks || []).slice(0, 8).reverse();
      const bids = (book.bids || []).slice(0, 8);
      const maxSz = Math.max(1, ...asks.map((x) => x.sz), ...bids.map((x) => x.sz));
      $('bookAsks').innerHTML = asks
        .map((a) => `<div class="book-row ask"><div class="book-bar" style="width:${Math.min(100, (a.sz / maxSz) * 100)}%"></div><span class="neg-val">${fmtPx(a.px, m.ticker)}</span><span class="muted-xs">${Number(a.sz).toFixed(2)}</span></div>`)
        .join('');
      $('bookBids').innerHTML = bids
        .map((b) => `<div class="book-row bid"><div class="book-bar" style="width:${Math.min(100, (b.sz / maxSz) * 100)}%"></div><span class="pos-val">${fmtPx(b.px, m.ticker)}</span><span class="muted-xs">${Number(b.sz).toFixed(2)}</span></div>`)
        .join('');
      $('bookMidPrice').textContent = fmtPx(m.price, m.ticker);
      if (asks.length && bids.length) {
        const sp = Math.max(0, asks[asks.length - 1].px - bids[0].px);
        const bps = bids[0].px > 0 ? (sp / bids[0].px) * 10000 : 0;
        $('bookSpread').textContent = `${bps.toFixed(1)} bps`;
      }
    } catch (_) {}
  }

  // ==================== 2x2 MULTI-CHART GRID ====================
  function initMultiGrid() {
    const grid = $('multiGrid');
    if (state.gridCharts.length === 4) {
      state.gridCharts.forEach((c, idx) => {
        c?.resize();
        loadGridPane(idx);
      });
      return;
    }
    state.gridCharts.forEach((c) => c?.destroy?.());
    grid.innerHTML = '';
    state.gridCharts = [];
    for (let i = 0; i < 4; i++) {
      // Ensure valid symbol from current markets
      if (!state.marketsById.has(state.gridSymbols[i]) && state.markets[i]) {
        state.gridSymbols[i] = state.markets[i].id;
      }
      const pane = document.createElement('div');
      pane.className = `grid-pane ${i === state.selectedGridIdx ? 'selected' : ''}`;
      pane.innerHTML = `
        <div class="grid-pane-head">
          <strong id="gpTitle-${i}">--</strong>
          <div style="display:flex;gap:8px;align-items:center;">
            <span id="gpPrice-${i}" class="num">--</span>
            <button class="btn btn-xs btn-ghost" data-expand-pane="${i}" title="Open in Full Trade Terminal">⤢ Trade</button>
          </div>
        </div>
        <div class="grid-pane-chart" id="gpHost-${i}"></div>`;
      pane.addEventListener('mousedown', () => {
        state.selectedGridIdx = i;
        grid.querySelectorAll('.grid-pane').forEach((p, idx) => p.classList.toggle('selected', idx === i));
      });
      grid.appendChild(pane);
      const chart = new global.HS.InteractiveFinancialChart(pane.querySelector(`#gpHost-${i}`), { compact: true });
      chart.setIndicators({ volume: true, ema20: true });
      state.gridCharts.push(chart);
      loadGridPane(i);
    }
  }

  async function loadGridPane(idx) {
    const symId = state.gridSymbols[idx];
    const m = state.marketsById.get(symId) || state.markets[idx];
    if (!m || !state.gridCharts[idx]) return;
    const titleEl = $(`gpTitle-${idx}`);
    const pxEl = $(`gpPrice-${idx}`);
    if (titleEl) titleEl.textContent = `${m.ticker} · ${m.companyName}`;
    if (pxEl) {
      pxEl.innerHTML = `${fmtPx(m.price, m.ticker)} <span class="${m.change24hPct >= 0 ? 'pos-val' : 'neg-val'}">${fmtPct(m.change24hPct)}</span>`;
    }
    try {
      const res = await api.getCandles(m.id, '15m');
      if (res.candles?.length) {
        state.gridCharts[idx].setIntervalName('15m');
        state.gridCharts[idx].setBaseLabel(m.ticker);
        state.gridCharts[idx].setCandles(res.candles, { resetView: true });
      }
    } catch (_) {}
  }

  // ==================== INSIGHTS STAGE ====================
  function renderInsightsView() {
    const m = getSelectedMarket();
    if (!m) return;
    global.MAInsightsPanel?.renderInsightsStage(m, state.selectedCandles, getActiveGame());
  }

  // ==================== TRADE HEADER + TICKET ====================
  function renderTradeAssetHeader() {
    const m = getSelectedMarket();
    if (!m) return;
    const game = getActiveGame();
    $('trTicker').textContent = m.ticker;
    $('trCompany').textContent = `${m.companyName} · ${m.feedLabel || '24/7 Equity Feed'}`;
    $('trCategoryBadge').textContent = m.category.toUpperCase();
    const starred = state.watchlist.has(m.id);
    $('btnStarActive').textContent = starred ? '★' : '☆';
    $('btnStarActive').classList.toggle('starred', starred);

    $('trPrice').textContent = fmtPx(m.price, m.ticker);
    const chgEl = $('trChange');
    const chgDec = m.price < 10 ? 4 : 2;
    chgEl.textContent = `${m.change24h >= 0 ? '+' : ''}${m.change24h.toFixed(chgDec)} (${fmtPct(m.change24hPct)})`;
    chgEl.className = `big-change ${m.change24hPct >= 0 ? 'pos-val' : 'neg-val'}`;
    $('trOracle').textContent = fmtPx(m.oraclePx || m.price, m.ticker);
    $('trMark').textContent = fmtPx(m.markPx || m.price, m.ticker);
    $('trVol').textContent = fmtCompactUsd(m.dayNtlVlm);
    $('trOI').textContent = fmtCompactUsd(m.openInterestUsd || m.dayNtlVlm * 0.3);
    const fundPct = (Number(m.funding || 0) * 100).toFixed(4);
    $('trFunding').textContent = `${Number(m.funding || 0) >= 0 ? '+' : ''}${fundPct}%`;
    const maxLev = game ? Math.min(game.maxLeverage, m.maxLeverage || 20) : m.maxLeverage || 5;
    $('trMaxLev').textContent = `${maxLev}×`;
  }

  function renderTickerPositionStrip() {
    const strip = $('tickerPosStrip');
    const m = getSelectedMarket();
    const pos = state.portfolio?.account?.positions?.find((p) => m && (p.symbolId === m.id || p.ticker === m.ticker));
    if (!pos) {
      strip.classList.add('hidden');
      syncChartLines();
      return;
    }
    const cls = pos.netUnrealizedPnl >= 0 ? 'pos-val' : 'neg-val';
    strip.innerHTML = `
      <div>
        <span class="badge badge-${pos.side}">${pos.side.toUpperCase()} ${Number(pos.leverage).toFixed(1)}×</span>
        <strong>${Number(pos.qty).toFixed(pos.qty < 1 ? 4 : 2)} ${esc(pos.ticker)}</strong>
        <span class="muted-xs">Entry ${fmtPx(pos.entryPrice, pos.ticker)} · Liq ${pos.estLiqPrice ? fmtPx(pos.estLiqPrice, pos.ticker) : '--'}</span>
      </div>
      <div class="${cls}"><strong>${fmtMoney(pos.netUnrealizedPnl, true)} (${fmtPct(pos.roePct)})</strong></div>
      <div class="row-actions">
        <button class="btn btn-xs btn-ghost" data-edit-risk="${esc(pos.id)}">SL/TP</button>
        <button class="btn btn-xs btn-ghost" data-close-pos="${esc(pos.id)}" data-ratio="0.5">50%</button>
        <button class="btn btn-xs btn-danger" data-close-pos="${esc(pos.id)}" data-ratio="1">Close</button>
      </div>`;
    strip.classList.remove('hidden');
    syncChartLines();
  }

  function updateTicketRulesAndMax() {
    const game = getActiveGame();
    const m = getSelectedMarket();
    const warn = $('ticketRuleWarning');
    const submitBtn = $('btnSubmitOrder');
    warn.classList.add('hidden');
    if (!game) {
      warn.textContent = 'Join or create a game under Leaderboard to place simulated trades.';
      warn.classList.remove('hidden');
      if (submitBtn) submitBtn.disabled = true;
      return;
    }
    $('ticketMarginMode').textContent = game.marginEnabled ? `${game.marginMode.toUpperCase()} · MAX ${game.maxLeverage}×` : 'CASH ONLY (1×)';
    const shortBtn = $('btnSideShort');
    shortBtn.disabled = !game.allowShorting;
    if (!game.allowShorting && state.tradeSide === 'short') {
      state.tradeSide = 'long';
      $('btnSideLong').classList.add('active');
      shortBtn.classList.remove('active');
    }
    $('orderTypeGroup').querySelectorAll('.seg3-btn').forEach((b) => {
      if (b.dataset.otype !== 'market') b.disabled = !game.allowLimitOrders;
    });
    if (!game.allowLimitOrders && state.orderType !== 'market') {
      setOrderType('market', false);
    }
    const maxLev = Math.min(game.marginEnabled ? game.maxLeverage : 1, m?.maxLeverage || 20);
    const levInput = $('inputLeverage');
    levInput.max = String(maxLev);
    if (Number(levInput.value) > maxLev) levInput.value = String(maxLev);
    $('leverageField').classList.toggle('hidden', maxLev <= 1);
    $('levTicks').innerHTML = `<span>1×</span><span>${((1 + maxLev) / 2).toFixed(1)}×</span><span>${maxLev}×</span>`;

    $('rationaleField').classList.toggle('hidden', game.rationaleMode === 'off');
    $('rationaleLabel').innerHTML =
      game.rationaleMode === 'required'
        ? 'Trade Thesis / Rationale <span class="warn-text">(required)</span>'
        : 'Trade Thesis / Rationale <span class="muted-xs">(optional)</span>';

    let blocked = false;
    if (m && !game.allowedCategories.includes(m.category)) {
      warn.textContent = `${m.ticker} (${m.category}) is not enabled in "${game.name}".`;
      warn.classList.remove('hidden');
      blocked = true;
    } else if (game.status !== 'active') {
      warn.textContent = `This competition is ${game.status.toUpperCase()}. Trading is locked.`;
      warn.classList.remove('hidden');
      blocked = true;
    }
    if (submitBtn && !_submittingOrder) submitBtn.disabled = blocked;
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
    const capLev = Math.min(game?.marginEnabled ? game.maxLeverage : 1, m.maxLeverage || 20);
    const lev = Math.min(capLev, Math.max(1, Number($('inputLeverage').value) || 1));
    const levEl = $('levReadout');
    levEl.textContent = `${lev.toFixed(1)}×`;
    levEl.className = lev >= 8 ? 'neg-val' : lev >= 4 ? 'warn-text' : 'accent-text';

    const unit = $('sizeUnitSelect').value;
    const rawAmt = Math.max(0, Number($('inputOrderSize').value) || 0);
    let notional = 0, marginReq = 0, qty = 0;
    if (unit === 'margin') { marginReq = rawAmt; notional = rawAmt * lev; qty = px > 0 ? notional / px : 0; }
    else if (unit === 'notional') { notional = rawAmt; marginReq = rawAmt / lev; qty = px > 0 ? notional / px : 0; }
    else { qty = rawAmt; notional = rawAmt * px; marginReq = notional / lev; }

    const feeBps = game ? game.feeBps : 5;
    const fee = notional * (feeBps / 10_000);
    const mmr = Math.min(0.05, 0.5 / lev);
    let liqPx = null;
    if ((lev > 1 || state.tradeSide === 'short') && qty > 0) {
      const maint = notional * mmr;
      liqPx = state.tradeSide === 'long' ? Math.max(0, px - (marginReq - maint) / qty) : Math.max(0, px + (marginReq - maint) / qty);
    }

    // Visual Margin Usage Meter
    const eq = acct ? acct.equity : (game?.startingCash || 100000);
    const usedAfter = (acct ? acct.marginUsed : 0) + marginReq;
    const usagePct = eq > 0 ? Math.min(100, (usedAfter / eq) * 100) : 0;
    $('marginMeterPct').textContent = `${usagePct.toFixed(0)}% of equity`;
    const fill = $('marginMeterFill');
    fill.style.width = `${usagePct}%`;
    fill.className = `margin-meter-fill ${usagePct >= 80 ? 'danger' : usagePct >= 50 ? 'warn' : ''}`;

    $('pvPrice').textContent = fmtPx(px, m.ticker);
    $('pvNotional').textContent = `${fmtMoney(notional)} (${qty.toFixed(qty < 1 ? 4 : 2)} sh)`;
    $('pvMargin').textContent = fmtMoney(marginReq);
    $('pvFee').textContent = `${fmtMoney(fee)} (${(feeBps / 100).toFixed(2)}%)`;
    $('pvLiq').textContent = liqPx ? fmtPx(liqPx, m.ticker) : 'No Liq (1× Long)';
    $('pvCash').textContent = acct ? fmtMoney(acct.cashBalance) : '--';

    const btn = $('btnSubmitOrder');
    btn.className = `btn btn-block ${state.tradeSide === 'long' ? 'btn-long' : 'btn-short'}`;
    if (!_submittingOrder) {
      btn.textContent = `${state.tradeSide === 'long' ? 'Buy / Long' : 'Sell / Short'} ${m.ticker} (${state.orderType.toUpperCase()})`;
    }
  }

  let _submittingOrder = false;
  async function submitOrder() {
    if (_submittingOrder) return;
    const game = getActiveGame();
    const m = getSelectedMarket();
    const fb = $('ticketFeedback');
    fb.textContent = '';
    if (!state.user) return openModal('modalAuth');
    if (!game || !game.isJoined) {
      fb.innerHTML = '<span class="neg-val">Join a game under Leaderboard first.</span>';
      return;
    }
    if (!m) return;
    const unit = $('sizeUnitSelect').value;
    const rawAmt = Number($('inputOrderSize').value);
    const capLev = Math.min(game.marginEnabled ? game.maxLeverage : 1, m.maxLeverage || 20);
    const lev = Math.min(capLev, Math.max(1, Number($('inputLeverage').value) || 1));
    const payload = {
      symbolId: m.id, ticker: m.ticker, side: state.tradeSide, orderType: state.orderType,
      leverage: lev, stopLoss: $('inputSL').value || null, takeProfit: $('inputTP').value || null,
      rationale: $('inputRationale').value || '',
    };
    if (unit === 'margin') payload.marginUsd = rawAmt;
    else if (unit === 'notional') payload.notionalUsd = rawAmt;
    else payload.qty = rawAmt;
    if (state.orderType === 'limit') payload.limitPrice = Number($('inputTriggerPrice').value);
    if (state.orderType === 'stop') payload.stopPrice = Number($('inputTriggerPrice').value);

    const btn = $('btnSubmitOrder');
    _submittingOrder = true;
    btn.disabled = true;
    btn.textContent = 'Placing Order…';
    try {
      const res = await api.placeOrder(game.id, payload);
      $('inputRationale').value = '';
      $('inputSL').value = '';
      $('inputTP').value = '';
      showToast(res.status === 'filled' ? `Filled ${state.tradeSide.toUpperCase()} ${m.ticker}` : `${state.orderType.toUpperCase()} order placed on ${m.ticker}`);
      await refreshPortfolio();
      refreshLeaderboard();
    } catch (err) {
      fb.innerHTML = `<span class="neg-val">${esc(err.message)}</span>`;
      showToast(err.message, true);
    } finally {
      _submittingOrder = false;
      updateTicketRulesAndMax();
      updateTicketPreview();
    }
  }

  // ==================== PORTFOLIO DASHBOARD (DONUT + P/L BARS + HOVER CURVE) ====================
  let _portfolioReqSeq = 0;
  let _lastPosSig = '';
  let _lastOpenOrdersSig = '';
  let _lastTradesSig = '';

  async function refreshPortfolio() {
    const game = getActiveGame();
    if (!game || !state.user || !game.isJoined) {
      _portfolioReqSeq++;
      state.portfolio = null;
      _lastPosSig = '';
      _lastOpenOrdersSig = '';
      _lastTradesSig = '';
      const heroTitle = $('portfolioNoGameTitle');
      const heroDesc = $('portfolioNoGameDesc');
      if (heroTitle && heroDesc) {
        if (!state.user) {
          heroTitle.textContent = 'Sign In to Track Your Portfolio';
          heroDesc.textContent = 'Sign in with a classroom nickname to join a competition and track live P/L, equity curves, and rankings.';
        } else if (game && !game.isJoined) {
          heroTitle.textContent = `Join "${game.name}"`;
          heroDesc.textContent = 'You are viewing this competition as a spectator or host-only advisor. Join it under Games & Leaderboard to open a simulated portfolio.';
        } else {
          heroTitle.textContent = 'Welcome to MarketArena';
          heroDesc.textContent = 'Join an Investment Club competition or create your own 24/7 paper-trading challenge with custom cash, margin, and rules.';
        }
      }
      $('portfolioNoGame').classList.remove('hidden');
      $('portfolioContent').classList.add('hidden');
      renderTickerPositionStrip();
      renderSidebarMarkets();
      updateTitlebarBanner();
      updateTicketRulesAndMax();
      updateTicketPreview();
      return;
    }
    const seq = ++_portfolioReqSeq;
    try {
      const pf = await api.getPortfolio(game.id);
      if (seq !== _portfolioReqSeq) return;
      state.portfolio = pf;
      $('portfolioNoGame').classList.add('hidden');
      $('portfolioContent').classList.remove('hidden');
      renderPortfolio();
      renderTickerPositionStrip();
      renderSidebarMarkets();
      updateTitlebarBanner();
      updateTicketRulesAndMax();
      updateTicketPreview();
    } catch (_) {
      if (seq !== _portfolioReqSeq) return;
      if (!state.portfolio) {
        $('portfolioNoGame').classList.remove('hidden');
        $('portfolioContent').classList.add('hidden');
      }
    }
  }

  function renderPortfolio() {
    const pf = state.portfolio;
    if (!pf) return;
    const { game, account, openOrders, trades, snapshots } = pf;

    $('pfGameTitle').textContent = game.name;
    const sb = $('pfGameStatusBadge');
    sb.textContent = game.status.toUpperCase();
    sb.className = `badge badge-${game.status === 'active' ? 'active' : game.status === 'paused' ? 'paused' : 'ended'}`;
    const cb = $('pfJoinCodeBadge');
    cb.textContent = `JOIN CODE: ${game.joinCode}`;
    cb.onclick = () => copyText(game.joinCode, `Copied join code: ${game.joinCode}`);

    $('pfGameRuleStrip').textContent = [
      `Start: ${fmtMoney(game.startingCash)}`,
      game.marginEnabled ? `Up to ${game.maxLeverage}× (${game.marginMode})` : '1× Cash Only',
      game.allowShorting ? 'Shorting ON' : 'Long Only',
      `Max Pos: ${game.maxPositionPct}%`,
      `Fee: ${(game.feeBps / 100).toFixed(2)}%`,
      game.fundingEnabled ? '1h Funding ON' : 'Funding OFF',
      `Ends: ${fmtTime(game.endAt)}`,
    ].join('  ·  ');
    $('btnResetMyAccount').classList.toggle('hidden', !game.allowReset);

    $('kpiEquity').textContent = fmtMoney(account.equity);
    $('kpiEquitySub').textContent = `Start: ${fmtMoney(account.startingCash)}`;
    const retEl = $('kpiReturnPct');
    retEl.textContent = fmtPct(account.totalReturnPct);
    retEl.className = `kpi-val ${account.totalReturnPct >= 0 ? 'pos-val' : 'neg-val'}`;
    $('kpiReturnDollar').textContent = fmtMoney(account.totalReturnDollar, true);
    $('kpiCash').textContent = fmtMoney(account.cashBalance);
    $('kpiMarginUsed').textContent = `Margin: ${fmtMoney(account.marginUsed)} (${account.marginUsagePct.toFixed(0)}%)`;
    $('kpiBuyingPower').textContent = fmtMoney(account.buyingPower);
    $('kpiMaxLevSub').textContent = `Eff. Lev: ${account.effectiveLeverage.toFixed(2)}× / Max ${game.maxLeverage}×`;
    const unEl = $('kpiUnrealized');
    unEl.textContent = fmtMoney(account.totalUnrealizedPnl, true);
    unEl.className = `kpi-val ${account.totalUnrealizedPnl >= 0 ? 'pos-val' : 'neg-val'}`;
    $('kpiRealized').textContent = `Realized: ${fmtMoney(account.realizedPnl, true)}`;
    const myLb = state.leaderboardData?.leaderboard?.find((r) => r.userId === state.user?.id);
    $('kpiRank').textContent = myLb ? `#${myLb.rank} / ${state.leaderboardData.leaderboard.length}` : '#--';
    $('kpiStatsSub').textContent = `${account.tradeCount} trades · Max DD ${account.maxDrawdownPct.toFixed(1)}%`;

    // Open Positions Table (patch in-place when structure unchanged so action buttons stay stable)
    $('posCountChip').textContent = account.positions.length;
    const posBody = $('positionsTableBody');
    const posSig = account.positions
      .map((p) => `${p.id}:${p.side}:${Number(p.qty).toFixed(4)}:${Number(p.leverage).toFixed(1)}:${p.stopLoss ?? ''}:${p.takeProfit ?? ''}`)
      .join('|');
    if (posSig === _lastPosSig && posBody.children.length === Math.max(1, account.positions.length) && account.positions.length > 0) {
      account.positions.forEach((p, idx) => {
        const tr = posBody.children[idx];
        if (!tr) return;
        const cls = p.netUnrealizedPnl >= 0 ? 'pos-val' : 'neg-val';
        const markCell = tr.querySelector('[data-pos-mark]');
        const pnlCell = tr.querySelector('[data-pos-pnl]');
        const liqCell = tr.querySelector('[data-pos-liq]');
        if (markCell) markCell.textContent = fmtPx(p.markPrice, p.ticker);
        if (pnlCell) {
          pnlCell.className = `num ${cls}`;
          pnlCell.innerHTML = `<strong>${fmtMoney(p.netUnrealizedPnl, true)}</strong><div class="muted-xs ${cls}">${fmtPct(p.roePct)}</div>`;
        }
        if (liqCell) liqCell.textContent = p.estLiqPrice ? fmtPx(p.estLiqPrice, p.ticker) : '--';
      });
    } else {
      _lastPosSig = posSig;
      posBody.innerHTML =
        account.positions.length === 0
          ? '<tr><td colspan="10" class="empty-cell">No open positions yet. Switch to <strong>Trade</strong> to open a 24/7 simulated position.</td></tr>'
          : account.positions
              .map((p) => {
                const cls = p.netUnrealizedPnl >= 0 ? 'pos-val' : 'neg-val';
                return `
                  <tr>
                    <td><strong style="cursor:pointer;color:var(--accent)" data-jump-sym="${esc(p.symbolId)}">${esc(p.ticker)}</strong><div class="muted-xs">${esc(p.companyName)}</div></td>
                    <td><span class="badge badge-${p.side}">${p.side.toUpperCase()}</span> <span class="muted-xs">${Number(p.leverage).toFixed(1)}×</span></td>
                    <td class="num">${Number(p.qty).toFixed(p.qty < 1 ? 4 : 2)}</td>
                    <td class="num">${fmtPx(p.entryPrice, p.ticker)}</td>
                    <td class="num" data-pos-mark>${fmtPx(p.markPrice, p.ticker)}</td>
                    <td class="num">${fmtMoney(p.allocatedMargin)}</td>
                    <td class="num ${cls}" data-pos-pnl><strong>${fmtMoney(p.netUnrealizedPnl, true)}</strong><div class="muted-xs ${cls}">${fmtPct(p.roePct)}</div></td>
                    <td class="num warn-text" data-pos-liq>${p.estLiqPrice ? fmtPx(p.estLiqPrice, p.ticker) : '--'}</td>
                    <td class="num muted-xs">${p.stopLoss ? fmtPx(p.stopLoss, p.ticker) : '--'} / ${p.takeProfit ? fmtPx(p.takeProfit, p.ticker) : '--'}</td>
                    <td class="right"><div class="row-actions">
                      <button class="btn btn-xs btn-ghost" data-edit-risk="${esc(p.id)}">SL/TP</button>
                      <button class="btn btn-xs btn-ghost" data-close-pos="${esc(p.id)}" data-ratio="0.5">50%</button>
                      <button class="btn btn-xs btn-danger" data-close-pos="${esc(p.id)}" data-ratio="1">Close</button>
                    </div></td>
                  </tr>`;
              })
              .join('');
    }

    // Open Orders (only rebuild when pending orders actually change so Cancel clicks never detach)
    $('openOrdersChip').textContent = openOrders.length;
    const ordersSig = openOrders.map((o) => `${o.id}:${o.status}:${o.limit_price}:${o.stop_price}:${o.qty}`).join('|');
    if (ordersSig !== _lastOpenOrdersSig || $('openOrdersTableBody').children.length === 0) {
      _lastOpenOrdersSig = ordersSig;
      $('openOrdersTableBody').innerHTML =
        openOrders.length === 0
          ? '<tr><td colspan="5" class="empty-cell">No pending limit/stop orders.</td></tr>'
          : openOrders
              .map((o) => `<tr><td><strong>${esc(o.ticker)}</strong></td><td><span class="badge badge-${o.side}">${esc(o.order_type)} ${esc(o.side)}</span></td><td class="num">${fmtPx(o.limit_price || o.stop_price, o.ticker)}</td><td class="num">${Number(o.qty).toFixed(o.qty < 1 ? 4 : 2)} · ${Number(o.leverage).toFixed(1)}×</td><td class="right"><button class="btn btn-xs btn-danger" data-cancel-order="${esc(o.id)}">Cancel</button></td></tr>`)
              .join('');
    }

    // Trade Journal (only rebuild when trade IDs change)
    const tradesSig = trades.slice(0, 40).map((t) => t.id).join('|');
    if (tradesSig !== _lastTradesSig || $('tradesTableBody').children.length === 0) {
      _lastTradesSig = tradesSig;
      $('tradesTableBody').innerHTML =
        trades.length === 0
          ? '<tr><td colspan="6" class="empty-cell">No trades yet.</td></tr>'
          : trades
              .slice(0, 40)
              .map((t) => {
                const cls = t.realized_pnl > 0 ? 'pos-val' : t.realized_pnl < 0 ? 'neg-val' : '';
                return `<tr><td class="muted-xs">${fmtTime(t.created_at)}</td><td><strong>${esc(t.ticker)}</strong></td><td><span class="badge badge-${t.side === 'long' ? 'long' : 'short'}">${esc(t.action)}</span></td><td class="num">${fmtPx(t.price, t.ticker)}</td><td class="num ${cls}">${t.realized_pnl ? fmtMoney(t.realized_pnl, true) : '--'}</td><td class="rationale-cell">${esc(t.rationale || '--')}</td></tr>`;
              })
              .join('');
    }

    drawEquityCurve(snapshots, game.startingCash, account.equity);
    drawAllocationDonut(account);
    renderPnlBars(account.positions);
  }

  function drawAllocationDonut(account) {
    const canvas = $('pfDonutCanvas');
    const legend = $('pfDonutLegend');
    if (!canvas || !legend) return;
    const slices = [];
    const palette = ['#50e3c2', '#38bdf8', '#a78bfa', '#fbbf24', '#f472b6', '#fb923c'];
    const total = Math.max(1, account.cashBalance + account.marginUsed);
    if (account.cashBalance > 0) slices.push({ label: 'Free Cash', val: account.cashBalance, color: '#334155' });
    account.positions.forEach((p, i) => {
      slices.push({ label: `${p.ticker} (${p.side === 'long' ? 'L' : 'S'})`, val: Math.max(0, p.allocatedMargin), color: palette[i % palette.length] });
    });

    const dpr = window.devicePixelRatio || 1;
    canvas.width = 122 * dpr; canvas.height = 122 * dpr;
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, 122, 122);
    let ang = -Math.PI / 2;
    for (const s of slices) {
      const sweep = (s.val / total) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(61, 61, 52, ang, ang + sweep);
      ctx.arc(61, 61, 33, ang + sweep, ang, true);
      ctx.closePath();
      ctx.fillStyle = s.color;
      ctx.fill();
      ang += sweep;
    }
    ctx.fillStyle = '#eef2f7';
    ctx.font = '700 12px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${account.positions.length} pos`, 61, 65);

    const legItems = slices.length > 5
      ? [
          ...slices.slice(0, 4),
          {
            label: `+${slices.length - 4} more`,
            val: slices.slice(4).reduce((acc, s) => acc + s.val, 0),
            color: '#64748b',
          },
        ]
      : slices;
    legend.innerHTML = legItems
      .map((s) => `<div class="donut-leg-row"><span style="display:flex;align-items:center;gap:6px;"><span class="donut-dot" style="background:${s.color}"></span>${esc(s.label)}</span><strong class="num">${((s.val / total) * 100).toFixed(0)}%</strong></div>`)
      .join('');
  }

  function renderPnlBars(positions) {
    const el = $('pfPnlBars');
    if (!el) return;
    if (!positions || positions.length === 0) {
      el.innerHTML = '<div class="muted-xs">Open a position to track live P/L bars.</div>';
      return;
    }
    const sorted = [...positions].sort((a, b) => Math.abs(b.netUnrealizedPnl) - Math.abs(a.netUnrealizedPnl));
    const maxAbs = Math.max(1, ...sorted.map((p) => Math.abs(p.netUnrealizedPnl)));
    const rows = sorted
      .slice(0, 5)
      .map((p) => {
        const up = p.netUnrealizedPnl >= 0;
        const pctW = Math.min(100, (Math.abs(p.netUnrealizedPnl) / maxAbs) * 100);
        return `
          <div class="pnl-bar-row">
            <span class="pnl-bar-sym">${esc(p.ticker)}</span>
            <div class="pnl-bar-track"><div class="pnl-bar-fill" style="width:${pctW}%;background:${up ? 'var(--bull)' : 'var(--bear)'}"></div></div>
            <span class="pnl-bar-val ${up ? 'pos-val' : 'neg-val'}">${fmtMoney(p.netUnrealizedPnl, true)}</span>
          </div>`;
      })
      .join('');
    const extra = sorted.length > 5 ? `<div class="muted-xs" style="margin-top:4px;">+${sorted.length - 5} more positions in table below</div>` : '';
    el.innerHTML = rows + extra;
  }

  const _eqCurveState = { snapshots: [], startCash: 100000, currentEquity: 100000, padL: 64, pw: 200, ptsLen: 2, bound: false, rafId: 0 };
  function drawEquityCurve(snapshots, startCash, currentEquity, hoverIdx = -1) {
    const canvas = $('equityCurveCanvas');
    if (!canvas) return;
    const rect = canvas.parentElement.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(260, Math.round(rect.width));
    const h = Math.max(190, Math.round(rect.height));
    const tw = Math.round(w * dpr);
    const th = Math.round(h * dpr);
    if (canvas.width !== tw || canvas.height !== th) {
      canvas.width = tw;
      canvas.height = th;
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const pts = (snapshots || []).map((s) => ({
      t: s.recorded_at,
      usd: Number(s.equity),
      pct: startCash > 0 ? ((Number(s.equity) - startCash) / startCash) * 100 : 0,
    }));
    if (pts.length === 0) pts.push({ t: Date.now() - 60_000, usd: startCash, pct: 0 });
    pts.push({ t: Date.now(), usd: currentEquity, pct: startCash > 0 ? ((currentEquity - startCash) / startCash) * 100 : 0 });

    const isPct = state.pfPerfMode === 'pct';
    const vals = pts.map((p) => (isPct ? p.pct : p.usd)).concat([isPct ? 0 : startCash]);
    let minV = Math.min(...vals), maxV = Math.max(...vals);
    const padSpan = isPct ? 0.5 : startCash * 0.01;
    if (maxV - minV < padSpan) { minV -= padSpan; maxV += padSpan; }

    const pad = { l: 64, r: 14, t: 14, b: 22 };
    const pw = w - pad.l - pad.r, ph = h - pad.t - pad.b;
    const xOf = (i) => pad.l + (i / Math.max(1, pts.length - 1)) * pw;
    const yOf = (v) => pad.t + ph - ((v - minV) / (maxV - minV)) * ph;

    ctx.strokeStyle = 'rgba(148,163,184,0.12)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 3; i++) {
      const y = pad.t + (ph / 3) * i;
      ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke();
      const v = maxV - ((maxV - minV) / 3) * i;
      ctx.fillStyle = '#64748b';
      ctx.font = '10px ui-monospace, monospace';
      ctx.textAlign = 'right';
      const yLabel = isPct
        ? `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`
        : (maxV - minV) < 5000
          ? `$${Math.round(v).toLocaleString('en-US')}`
          : fmtCompactUsd(v);
      ctx.fillText(yLabel, pad.l - 7, y + 3);
    }

    const baseY = yOf(isPct ? 0 : startCash);
    ctx.save(); ctx.setLineDash([4, 4]); ctx.strokeStyle = 'rgba(148,163,184,0.4)';
    ctx.beginPath(); ctx.moveTo(pad.l, baseY); ctx.lineTo(w - pad.r, baseY); ctx.stroke(); ctx.restore();

    const isUp = currentEquity >= startCash;
    const bodyStyle = getComputedStyle(document.body);
    const lineColor = bodyStyle.getPropertyValue(isUp ? '--bull' : '--bear').trim() || '#00d395';
    const fillRgb = bodyStyle.getPropertyValue(isUp ? '--bull-rgb' : '--bear-rgb').trim() || (isUp ? '0, 211, 149' : '255, 77, 109');
    ctx.beginPath();
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(xOf(i), yOf(isPct ? p.pct : p.usd)) : ctx.lineTo(xOf(i), yOf(isPct ? p.pct : p.usd))));
    ctx.lineTo(xOf(pts.length - 1), pad.t + ph); ctx.lineTo(xOf(0), pad.t + ph); ctx.closePath();
    const g = ctx.createLinearGradient(0, pad.t, 0, pad.t + ph);
    g.addColorStop(0, `rgba(${fillRgb}, 0.22)`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fill();

    ctx.beginPath();
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(xOf(i), yOf(isPct ? p.pct : p.usd)) : ctx.lineTo(xOf(i), yOf(isPct ? p.pct : p.usd))));
    ctx.strokeStyle = lineColor; ctx.lineWidth = 2.2; ctx.stroke();

    if (hoverIdx >= 0 && hoverIdx < pts.length) {
      const hp = pts[hoverIdx];
      const hx = xOf(hoverIdx), hy = yOf(isPct ? hp.pct : hp.usd);
      ctx.strokeStyle = 'rgba(80,227,194,0.45)';
      ctx.beginPath(); ctx.moveTo(hx, pad.t); ctx.lineTo(hx, pad.t + ph); ctx.stroke();
      ctx.fillStyle = '#50e3c2';
      ctx.beginPath(); ctx.arc(hx, hy, 4, 0, Math.PI * 2); ctx.fill();
      $('perfHoverHud').textContent = `${fmtTime(hp.t)} · Equity ${fmtMoney(hp.usd)} (${fmtPct(hp.pct)})`;
    }

    _eqCurveState.snapshots = snapshots;
    _eqCurveState.startCash = startCash;
    _eqCurveState.currentEquity = currentEquity;
    _eqCurveState.padL = pad.l;
    _eqCurveState.pw = pw;
    _eqCurveState.ptsLen = pts.length;

    if (!_eqCurveState.bound) {
      _eqCurveState.bound = true;
      canvas.addEventListener('mousemove', (ev) => {
        const clientX = ev.clientX;
        if (_eqCurveState.rafId) return;
        _eqCurveState.rafId = requestAnimationFrame(() => {
          _eqCurveState.rafId = 0;
          const r = canvas.getBoundingClientRect();
          const frac = Math.max(0, Math.min(1, (clientX - r.left - _eqCurveState.padL) / Math.max(1, _eqCurveState.pw)));
          const idx = Math.round(frac * (_eqCurveState.ptsLen - 1));
          drawEquityCurve(_eqCurveState.snapshots, _eqCurveState.startCash, _eqCurveState.currentEquity, idx);
        });
      });
      canvas.addEventListener('mouseleave', () => {
        if (_eqCurveState.rafId) {
          cancelAnimationFrame(_eqCurveState.rafId);
          _eqCurveState.rafId = 0;
        }
        $('perfHoverHud').textContent = 'Hover chart to inspect equity history · Benchmark: S&P 500';
        drawEquityCurve(_eqCurveState.snapshots, _eqCurveState.startCash, _eqCurveState.currentEquity, -1);
      });
    }
  }

  // ==================== GAMES, PODIUM & LEADERBOARD ====================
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
    updateHostNavVisibility();
  }

  function updateGameCountdownPill() {
    const pill = $('gameCountdownPill');
    const cur = getActiveGame();
    if (!cur) {
      pill.classList.add('hidden');
      return;
    }
    pill.textContent = cur.status === 'active' ? fmtCountdown(cur.endAt) : cur.status.toUpperCase();
    pill.classList.remove('hidden');
  }

  function renderGameSelector() {
    const sel = $('activeGameSelect');
    const pill = $('gameCountdownPill');
    if (state.games.length === 0) {
      sel.innerHTML = '<option value="">No Games</option>';
      pill.classList.add('hidden');
      return;
    }
    sel.innerHTML = state.games
      .map((g) => `<option value="${esc(g.id)}" ${g.id === state.activeGameId ? 'selected' : ''}>${esc(g.name)} (${esc(g.joinCode)})</option>`)
      .join('');
    updateGameCountdownPill();
  }

  function renderGamesList() {
    const wrap = $('gamesListWrap');
    if (state.games.length === 0) {
      wrap.innerHTML = '<div class="muted-xs" style="padding:10px;">No competitions yet. Click <strong>+ Create New Game</strong>.</div>';
      return;
    }
    wrap.innerHTML = state.games
      .map(
        (g) => `
        <div class="game-item ${g.id === state.activeGameId ? 'active' : ''}" data-pick-game="${esc(g.id)}">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:3px;">
            <strong>${esc(g.name)}</strong>
            <span class="badge badge-${g.status === 'active' ? 'active' : g.status === 'paused' ? 'paused' : 'ended'}">${esc(g.status)}</span>
          </div>
          <div class="muted-xs">${esc(g.description || '24/7 educational paper trading')}</div>
          <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:5px;font-size:11px;color:var(--text-sec);">
            <span>Code: <strong class="accent-text">${esc(g.joinCode)}</strong></span>
            <span>${fmtMoney(g.startingCash)}</span>
            <span>${g.marginEnabled ? `${g.maxLeverage}× ${g.marginMode}` : '1× Cash'}</span>
            <span>${g.participantCount || 0} players</span>
          </div>
          ${!g.isJoined ? `<div style="margin-top:7px;"><button class="btn btn-xs btn-accent" data-quick-join="${esc(g.joinCode)}">Join Competition</button></div>` : ''}
        </div>`
      )
      .join('');
  }

  let _lbReqSeq = 0;
  async function refreshLeaderboard() {
    const game = getActiveGame();
    if (!state.user) {
      clearPrivateViews();
      return;
    }
    if (!game) return;
    const seq = ++_lbReqSeq;
    try {
      const data = await api.getLeaderboard(game.id, state.leaderboardSort);
      if (seq !== _lbReqSeq) return;
      state.leaderboardData = data;
      renderLeaderboard();
      updateTitlebarBanner();
      if (state.portfolio && state.activeTab === 'portfolio') renderPortfolio();
    } catch (_) {}
  }

  function renderLeaderboard() {
    const data = state.leaderboardData;
    if (!data) return;
    const { game, benchmark, leaderboard } = data;
    $('lbGameName').textContent = `${game.name}: Standings`;
    $('lbBenchLine').textContent = `${benchmark?.returnPct != null ? `S&P 500 since start: ${fmtPct(benchmark.returnPct)} · ` : ''}${leaderboard.length} competitors`;

    // Top-3 Podium Cards
    const medals = ['🥇 1st Place', '🥈 2nd Place', '🥉 3rd Place'];
    $('podiumGrid').innerHTML = leaderboard
      .slice(0, 3)
      .map((r, i) => `
        <div class="podium-card rank-${i + 1}">
          <span class="muted-xs" style="font-weight:700;">${medals[i]}</span>
          <strong style="font-size:15px;">${esc(r.displayName)}</strong>
          <span class="muted-xs">${esc(r.teamName || '@' + r.username)}</span>
          <div style="display:flex;justify-content:space-between;align-items:baseline;margin-top:4px;font-family:var(--font-mono);">
            <strong>${fmtMoney(r.equity)}</strong>
            <strong class="${r.totalReturnPct >= 0 ? 'pos-val' : 'neg-val'}">${fmtPct(r.totalReturnPct)}</strong>
          </div>
        </div>`)
      .join('');

    $('leaderboardTableBody').innerHTML =
      leaderboard.length === 0
        ? `<tr><td colspan="8" class="empty-cell">Share join code <strong>${esc(game.joinCode)}</strong> to invite students.</td></tr>`
        : leaderboard
            .map((r) => {
              const isMe = state.user && r.userId === state.user.id;
              const cls = r.totalReturnPct >= 0 ? 'pos-val' : 'neg-val';
              return `
                <tr class="${isMe ? 'is-me' : ''}">
                  <td><strong>#${r.rank}</strong></td>
                  <td><strong>${esc(r.displayName)}</strong>${isMe ? ' <span class="badge">YOU</span>' : ''}<div class="muted-xs">${esc(r.teamName || '@' + r.username)}</div></td>
                  <td class="num"><strong>${fmtMoney(r.equity)}</strong></td>
                  <td class="num ${cls}"><strong>${fmtPct(r.totalReturnPct)}</strong><div class="muted-xs ${cls}">${fmtMoney(r.totalReturnDollar, true)}</div></td>
                  <td class="num" title="${r.sharpeRatio == null ? 'Requires ≥ 1h history' : 'Annualized Sharpe'}">${r.sharpeRatio != null ? r.sharpeRatio.toFixed(2) : '--'}</td>
                  <td class="num muted-xs">${r.maxDrawdownPct.toFixed(1)}%</td>
                  <td class="num">${r.winRatePct != null ? r.winRatePct.toFixed(0) + '%' : '--'}</td>
                  <td class="num">${r.tradeCount}</td>
                </tr>`;
            })
            .join('');

    $('gameRulesGrid').innerHTML = [
      ['Starting Cash', fmtMoney(game.startingCash)],
      ['Max Leverage', game.marginEnabled ? `${game.maxLeverage}× (${game.marginMode})` : '1× Cash Only'],
      ['Short Selling', game.allowShorting ? 'Allowed' : 'Disabled'],
      ['Limit / Stop', game.allowLimitOrders ? 'Allowed (24/7)' : 'Market Only'],
      ['Max Single Pos', `${game.maxPositionPct}% Equity`],
      ['Fee', `${(game.feeBps / 100).toFixed(2)}%`],
      ['1h Funding', game.fundingEnabled ? 'Live Rate' : 'Off'],
      ['Trade Rationale', game.rationaleMode.toUpperCase()],
      ['Allowed Assets', game.allowedCategories.join(', ').toUpperCase()],
      ['Start Time', fmtTime(game.startAt)],
      ['End Time', fmtTime(game.endAt)],
      ['Join Code', game.joinCode],
    ]
      .map(([k, v]) => `<div class="rule-box"><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`)
      .join('');
  }

  // ==================== HOST CONSOLE ====================
  let _hostReqSeq = 0;
  async function refreshHostConsole() {
    const game = getActiveGame();
    if (!game || !game.isHost) return;
    const seq = ++_hostReqSeq;
    try {
      const data = await api.getHostOverview(game.id);
      if (seq !== _hostReqSeq) return;
      state.hostData = data;
      renderHostConsole();
    } catch (err) {
      if (seq === _hostReqSeq) showToast(err.message, true);
    }
  }

  function renderHostConsole() {
    const d = state.hostData;
    if (!d) return;
    const { game, leaderboard, recentTrades } = d;
    $('hostGameTitle').textContent = `Host Console · ${game.name}`;
    $('hostJoinCodeHint').textContent = `JOIN CODE: ${game.joinCode}`;
    $('hostJoinCodeHint').onclick = () => copyText(game.joinCode, `Copied join code: ${game.joinCode}`);
    $('btnHostPause').classList.toggle('hidden', game.status !== 'active');
    $('btnHostResume').classList.toggle('hidden', game.status !== 'paused');
    $('btnHostEnd').disabled = game.status === 'ended';

    const avgRet = leaderboard.length ? leaderboard.reduce((s, r) => s + r.totalReturnPct, 0) / leaderboard.length : 0;
    const totalLiqs = leaderboard.reduce((s, r) => s + (r.liquidationCount || 0), 0);
    const totalTrades = leaderboard.reduce((s, r) => s + (r.tradeCount || 0), 0);
    $('hostKpiStrip').innerHTML = [
      ['COMPETITORS', String(leaderboard.length), `Status: ${game.status.toUpperCase()}`],
      ['CLASS AVG RETURN', fmtPct(avgRet), `Start: ${fmtMoney(game.startingCash)}`],
      ['TOTAL TRADES', String(totalTrades), `${recentTrades.length} recent logs`],
      ['LIQUIDATIONS', String(totalLiqs), totalLiqs > 0 ? 'Review risk sizing' : 'Healthy class risk'],
    ]
      .map(([l, v, s]) => `<div class="kpi-card"><span class="kpi-label">${esc(l)}</span><strong class="kpi-val">${esc(v)}</strong><span class="kpi-sub">${esc(s)}</span></div>`)
      .join('');

    $('hostRosterBody').innerHTML =
      leaderboard.length === 0
        ? '<tr><td colspan="10" class="empty-cell">No students enrolled yet.</td></tr>'
        : leaderboard
            .map((r) => {
              const canReset = Boolean(r.participantId);
              const resetCell = canReset
                ? `<button class="btn btn-xs btn-danger" data-host-reset="${esc(r.participantId)}">Reset</button>`
                : '<span class="muted-xs">Sample</span>';
              return `<tr><td>#${r.rank}</td><td><strong>${esc(r.displayName)}</strong> <span class="muted-xs">@${esc(r.username)}</span></td><td>${esc(r.teamName || '--')}</td><td class="num">${fmtMoney(r.equity)}</td><td class="num ${r.totalReturnPct >= 0 ? 'pos-val' : 'neg-val'}">${fmtPct(r.totalReturnPct)}</td><td class="num">${Number(r.effectiveLeverage || 0).toFixed(2)}×</td><td class="num">${r.openPositionsCount}</td><td class="num ${r.liquidationCount > 0 ? 'warn-text' : ''}">${r.liquidationCount}</td><td class="num">${r.tradeCount}</td><td class="right">${resetCell}</td></tr>`;
            })
            .join('');

    $('hostTradesBody').innerHTML =
      recentTrades.length === 0
        ? '<tr><td colspan="7" class="empty-cell">No student trades recorded yet.</td></tr>'
        : recentTrades
            .map((t) => `<tr><td class="muted-xs">${fmtTime(t.created_at)}</td><td><strong>${esc(t.display_name || 'Trader')}</strong></td><td><strong>${esc(t.ticker)}</strong></td><td><span class="badge badge-${t.side === 'long' ? 'long' : 'short'}">${esc(t.action)} ${esc(t.side)}</span></td><td class="num">${fmtMoney(t.notional)} · ${Number(t.leverage).toFixed(1)}×</td><td class="num ${t.realized_pnl > 0 ? 'pos-val' : t.realized_pnl < 0 ? 'neg-val' : ''}">${t.realized_pnl ? fmtMoney(t.realized_pnl, true) : '--'}</td><td class="rationale-cell">${esc(t.rationale || '--')}</td></tr>`)
            .join('');
  }

  // ==================== PRICE ALERTS ====================
  function renderAlertsBadge() {
    const m = getSelectedMarket();
    const list = m ? state.alerts[m.id] || [] : [];
    const badge = $('alertCountBadge');
    badge.textContent = String(list.length);
    badge.classList.toggle('hidden', list.length === 0);
    $('alertPopTicker').textContent = m ? m.ticker : '--';
    $('alertList').innerHTML =
      list.length === 0
        ? 'No alerts set for this asset.'
        : list
            .map((a, i) => `<div style="display:flex;justify-content:space-between;align-items:center;padding:3px 0;"><span>${a.dir === 'above' ? '▲ Above' : '▼ Below'} <strong>${fmtPx(a.price, m?.ticker)}</strong></span><button class="btn btn-xs btn-danger" data-del-alert="${i}">×</button></div>`)
            .join('');
  }

  function checkTriggeredAlerts(prices) {
    let changed = false;
    for (const [id, px] of Object.entries(prices || {})) {
      const arr = state.alerts[id];
      if (!arr || !arr.length) continue;
      const m = state.marketsById.get(id);
      for (let i = arr.length - 1; i >= 0; i--) {
        const a = arr[i];
        if ((a.dir === 'above' && px >= a.price) || (a.dir === 'below' && px <= a.price)) {
          showToast(`Alert: ${m?.ticker || id} crossed ${a.dir} ${fmtPx(a.price, m?.ticker)} (now ${fmtPx(px, m?.ticker)})`);
          playAlertSound();
          arr.splice(i, 1);
          changed = true;
        }
      }
    }
    if (changed) {
      localStorage.setItem('ma_alerts_v2', JSON.stringify(state.alerts));
      renderAlertsBadge();
      syncChartLines();
    }
  }

  // ==================== CREATE GAME WIZARD ====================
  function openCreateGameWizard() {
    if (!state.user) return openModal('modalAuth');
    const pad2 = (n) => String(n).padStart(2, '0');
    const toLocal = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
    const now = new Date();
    $('cgStartAt').value = toLocal(now);
    $('cgEndAt').value = toLocal(new Date(now.getTime() + 14 * 24 * 3600_000));
    $('cgError').textContent = '';
    openModal('modalCreateGame');
  }

  // ==================== EVENT BINDING ====================
  function bindEvents() {
    // Stage Navigation
    $('mainNav').addEventListener('click', (e) => { const b = e.target.closest('.seg-btn'); if (b) setActiveTab(b.dataset.tab); });
    $('mobileNav').addEventListener('click', (e) => { const b = e.target.closest('.mob-nav-btn'); if (b) setActiveTab(b.dataset.tab); });
    $('brandHome').addEventListener('click', () => setActiveTab('trade'));
    $('titlebarPortfolioBanner').addEventListener('click', () => setActiveTab('portfolio'));
    $('btnQuickInsights').addEventListener('click', () => setActiveTab('insights'));
    $('btnQuickTools').addEventListener('click', () => setActiveTab('tools'));
    $('btnInsTradeNow').addEventListener('click', () => setActiveTab('trade'));
    $('btnInsCompare').addEventListener('click', () => { setActiveTab('trade'); $('comparePopover').classList.remove('hidden'); renderComparePopover(); });
    $('btnGoTrade').addEventListener('click', () => setActiveTab('trade'));
    $('btnGoLeaderboard').addEventListener('click', () => setActiveTab('games'));
    $('btnHeroJoin').addEventListener('click', () => setActiveTab('games'));
    $('btnHeroCreate').addEventListener('click', openCreateGameWizard);
    $('btnOpenCreateGame').addEventListener('click', openCreateGameWizard);
    $('btnBannerCreateGame').addEventListener('click', openCreateGameWizard);
    $('btnMobileMarkets').addEventListener('click', () => $('mainSidebar').classList.toggle('mobile-open'));
    $('btnCloseMobileMarkets')?.addEventListener('click', () => $('mainSidebar').classList.remove('mobile-open'));

    // Sidebar Search, Tabs, Sort & Clicks
    const syncSearchClear = () => {
      $('btnClearSearch').classList.toggle('hidden', !$('sidebarSearch').value);
      renderSidebarMarkets();
    };
    $('sidebarSearch').addEventListener('input', syncSearchClear);
    $('sidebarSearch').addEventListener('change', syncSearchClear);
    $('sidebarSearch').addEventListener('keyup', () => $('btnClearSearch').classList.toggle('hidden', !$('sidebarSearch').value));
    $('btnClearSearch').addEventListener('click', () => { $('sidebarSearch').value = ''; $('btnClearSearch').classList.add('hidden'); renderSidebarMarkets(); });
    $('sidebarCatTabs').addEventListener('click', (e) => {
      const b = e.target.closest('.stab-btn');
      if (!b) return;
      state.sidebarCat = b.dataset.cat;
      $('sidebarCatTabs').querySelectorAll('.stab-btn').forEach((x) => x.classList.toggle('active', x === b));
      renderSidebarMarkets();
    });
    $('sidebarSortSelect').addEventListener('change', (e) => { state.sidebarSort = e.target.value; renderSidebarMarkets(); });
    $('sidebarMarketList').addEventListener('click', (e) => {
      const star = e.target.closest('[data-star-sym]');
      if (star) {
        e.stopPropagation();
        const id = star.dataset.starSym;
        if (state.watchlist.has(id)) state.watchlist.delete(id); else state.watchlist.add(id);
        localStorage.setItem('ma_watchlist_v2', JSON.stringify(Array.from(state.watchlist)));
        renderSidebarMarkets();
        renderTradeAssetHeader();
        return;
      }
      const row = e.target.closest('[data-select-sym]');
      if (row) selectSymbol(row.dataset.selectSym);
    });
    $('btnStarActive').addEventListener('click', () => {
      const m = getSelectedMarket();
      if (!m) return;
      if (state.watchlist.has(m.id)) state.watchlist.delete(m.id); else state.watchlist.add(m.id);
      localStorage.setItem('ma_watchlist_v2', JSON.stringify(Array.from(state.watchlist)));
      renderSidebarMarkets();
      renderTradeAssetHeader();
    });

    // Game switcher & Color Region
    $('activeGameSelect').addEventListener('change', (e) => {
      switchActiveGame(e.target.value);
    });
    $('btnColorToggle').addEventListener('click', () => {
      state.colorRegion = state.colorRegion === 'us' ? 'asia' : 'us';
      localStorage.setItem('ma_color_region', state.colorRegion);
      applyColorRegion();
    });

    // Chart Toolbar, Popovers, Drawing Rail, Style Bar, Compare, Range Bar, Book
    $('tradeTfButtons').addEventListener('click', (e) => {
      const b = e.target.closest('.tf-btn');
      if (!b) return;
      state.tradeInterval = b.dataset.tf;
      $('tradeTfButtons').querySelectorAll('.tf-btn').forEach((x) => x.classList.toggle('active', x === b));
      loadSelectedCandles();
    });
    $('tradeChartTypeButtons').addEventListener('click', (e) => {
      const b = e.target.closest('.pill-btn');
      if (!b) return;
      state.tradeChartType = b.dataset.ctype;
      $('tradeChartTypeButtons').querySelectorAll('.pill-btn').forEach((x) => x.classList.toggle('active', x === b));
      state.chart?.setChartType(state.tradeChartType);
    });
    $('rangeButtons').addEventListener('click', (e) => {
      const b = e.target.closest('.range-btn');
      if (!b) return;
      state.tradeRange = b.dataset.range;
      $('rangeButtons').querySelectorAll('.range-btn').forEach((x) => x.classList.toggle('active', x === b));
      const cfg = RANGE_TO_INTERVAL[state.tradeRange];
      if (cfg) {
        state.tradeInterval = cfg.interval;
        $('tradeTfButtons').querySelectorAll('.tf-btn').forEach((x) => x.classList.toggle('active', x.dataset.tf === cfg.interval));
        loadSelectedCandles();
      }
    });

    $('btnIndicatorsMenu').addEventListener('click', () => {
      const open = $('indicatorsPopover').classList.contains('hidden');
      closeAllPopovers();
      if (open) $('indicatorsPopover').classList.remove('hidden');
    });
    $('btnDrawMenu').addEventListener('click', () => {
      const open = $('drawingToolsPopover').classList.contains('hidden');
      closeAllPopovers();
      if (open) $('drawingToolsPopover').classList.remove('hidden');
    });
    $('btnCompareMenu').addEventListener('click', () => {
      const open = $('comparePopover').classList.contains('hidden');
      closeAllPopovers();
      if (open) { $('comparePopover').classList.remove('hidden'); renderComparePopover(); }
    });
    $('btnAlertToggle').addEventListener('click', () => {
      const open = $('alertPopover').classList.contains('hidden');
      closeAllPopovers();
      if (open) { renderAlertsBadge(); $('alertPopover').classList.remove('hidden'); }
    });
    document.querySelectorAll('[data-close-pop]').forEach((b) => b.addEventListener('click', () => $(b.dataset.closePop).classList.add('hidden')));

    $('indicatorQuickBar').addEventListener('click', (e) => {
      const b = e.target.closest('[data-ind]');
      if (!b) return;
      state.indicators[b.dataset.ind] = !state.indicators[b.dataset.ind];
      syncIndicatorUi();
    });
    $('indicatorsPopover').addEventListener('change', (e) => {
      const cb = e.target.closest('input[data-ind]');
      if (!cb) return;
      state.indicators[cb.dataset.ind] = cb.checked;
      syncIndicatorUi();
    });

    // Drawing tools & style bar
    $('drawingRail').addEventListener('click', (e) => {
      const b = e.target.closest('.draw-btn');
      if (!b) return;
      if (b.dataset.tool) state.chart?.setActiveTool?.(b.dataset.tool);
      else if (b.id === 'btnMagnetSnap') { const on = b.classList.toggle('active'); state.chart?.setMagnetMode?.(on); $('chkMagnetSnap').checked = on; }
      else if (b.id === 'btnUndoDraw') state.chart?.undoDrawing?.();
      else if (b.id === 'btnClearDraw') state.chart?.clearDrawings?.();
    });
    $('drawingToolsPopover').addEventListener('click', (e) => {
      const item = e.target.closest('[data-tool]');
      if (item) {
        state.chart?.setActiveTool?.(item.dataset.tool);
        $('drawingToolsPopover').classList.add('hidden');
        return;
      }
      if (e.target.closest('#btnPopUndoDraw')) {
        state.chart?.undoDrawing?.();
        return;
      }
      if (e.target.closest('#btnPopClearDraw')) {
        state.chart?.clearDrawings?.();
        $('drawingToolsPopover').classList.add('hidden');
      }
    });
    $('chkStayDraw').addEventListener('change', (e) => state.chart?.setStayInDrawingMode?.(e.target.checked));
    $('chkMagnetSnap').addEventListener('change', (e) => { state.chart?.setMagnetMode?.(e.target.checked); $('btnMagnetSnap').classList.toggle('active', e.target.checked); });
    $('chkLockAllDraw').addEventListener('change', (e) => state.chart?.setDrawingsLocked?.(e.target.checked));
    $('chkShowDraw').addEventListener('change', (e) => state.chart?.setDrawingsVisible?.(e.target.checked));

    $('drawingStyleBar').addEventListener('click', (e) => {
      const sw = e.target.closest('[data-color]');
      if (sw) return state.chart?.updateSelectedDrawing?.({ color: sw.dataset.color });
      const w = e.target.closest('[data-width]');
      if (w) return state.chart?.updateSelectedDrawing?.({ lineWidth: Number(w.dataset.width) });
      const st = e.target.closest('[data-style]');
      if (st) return state.chart?.updateSelectedDrawing?.({ lineStyle: st.dataset.style });
      if (e.target.id === 'btnDsbDuplicate') state.chart?.duplicateSelectedDrawing?.();
      if (e.target.id === 'btnDsbDelete') state.chart?.deleteSelectedDrawing?.();
    });

    // Compare popover
    $('compareSearchInput').addEventListener('input', renderComparePopover);
    $('btnClearCompares').addEventListener('click', () => { state.compareIds = []; refreshCompareSeries(); });
    $('comparePopover').addEventListener('click', (e) => {
      const add = e.target.closest('[data-add-cmp]');
      if (add && state.compareIds.length < 9 && !state.compareIds.includes(add.dataset.addCmp)) {
        state.compareIds.push(add.dataset.addCmp);
        refreshCompareSeries();
      }
      const rm = e.target.closest('[data-rm-cmp]');
      if (rm) { state.compareIds = state.compareIds.filter((x) => x !== rm.dataset.rmCmp); refreshCompareSeries(); }
    });
    $('compareLegendBar').addEventListener('click', (e) => {
      const rm = e.target.closest('[data-rm-cmp]');
      if (rm) { state.compareIds = state.compareIds.filter((x) => x !== rm.dataset.rmCmp); refreshCompareSeries(); }
    });

    // Alerts form
    $('alertForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const m = getSelectedMarket();
      const px = Number($('alertPriceInput').value);
      if (!m || !Number.isFinite(px) || px <= 0) return;
      state.alerts[m.id] = state.alerts[m.id] || [];
      state.alerts[m.id].push({ dir: $('alertDirection').value, price: px });
      localStorage.setItem('ma_alerts_v2', JSON.stringify(state.alerts));
      $('alertPriceInput').value = '';
      renderAlertsBadge(); syncChartLines();
      showToast(`Alert set on ${m.ticker} at ${fmtPx(px, m.ticker)}`);
    });
    $('alertList').addEventListener('click', (e) => {
      const del = e.target.closest('[data-del-alert]');
      const m = getSelectedMarket();
      if (!del || !m || !state.alerts[m.id]) return;
      state.alerts[m.id].splice(Number(del.dataset.delAlert), 1);
      localStorage.setItem('ma_alerts_v2', JSON.stringify(state.alerts));
      renderAlertsBadge(); syncChartLines();
    });

    // Log / Auto / Reset / Book
    $('btnLogScale').addEventListener('click', () => { const on = $('btnLogScale').classList.toggle('active'); state.chart?.setLogScale?.(on); });
    $('btnAutoScale').addEventListener('click', () => state.chart?.enableAutoScale?.());
    $('btnResetView').addEventListener('click', () => state.chart?.resetView?.());
    $('btnToggleBook').addEventListener('click', () => {
      state.showBook = !state.showBook;
      $('btnToggleBook').classList.toggle('active', state.showBook);
      $('bookPanel').classList.toggle('hidden', !state.showBook);
      setTimeout(() => state.chart?.resize(), 30);
      if (state.showBook) loadOrderBook();
    });

    // Order Ticket Controls
    $('btnSideLong').addEventListener('click', () => { state.tradeSide = 'long'; $('btnSideLong').classList.add('active'); $('btnSideShort').classList.remove('active'); updateTicketPreview(); });
    $('btnSideShort').addEventListener('click', () => { state.tradeSide = 'short'; $('btnSideShort').classList.add('active'); $('btnSideLong').classList.remove('active'); updateTicketPreview(); });
    $('orderTypeGroup').addEventListener('click', (e) => {
      const b = e.target.closest('.seg3-btn');
      if (!b || b.disabled) return;
      setOrderType(b.dataset.otype, true);
    });
    ['inputOrderSize', 'sizeUnitSelect', 'inputLeverage', 'inputTriggerPrice'].forEach((id) => $(id).addEventListener('input', updateTicketPreview));
    document.querySelectorAll('.pct-btn[data-pct]').forEach((b) =>
      b.addEventListener('click', () => {
        const acct = state.portfolio?.account, game = getActiveGame(), m = getSelectedMarket();
        if (!acct || !game || !m) return;
        const capLev = Math.min(game.marginEnabled ? game.maxLeverage : 1, m.maxLeverage || 20);
        const lev = Math.min(capLev, Math.max(1, Number($('inputLeverage').value) || 1));
        const feeRate = (game.feeBps || 0) / 10_000;
        const refPx =
          state.orderType !== 'market' && Number($('inputTriggerPrice').value) > 0
            ? Number($('inputTriggerPrice').value)
            : m.markPx || m.price;
        if (!Number.isFinite(refPx) || refPx <= 0) return;
        const maxByCash = Math.max(0, acct.cashBalance / (1 + lev * feeRate));
        const existingPos = acct.positions?.find((p) => (p.symbolId === m.id || p.ticker === m.ticker) && p.side === state.tradeSide);
        const usedOnSameSide = existingPos ? Number(existingPos.allocatedMargin || 0) : 0;
        const maxByCap = Math.max(0, acct.equity * (game.maxPositionPct / 100) - usedOnSameSide);
        const maxCol = Math.max(0, Math.min(maxByCash, maxByCap) * 0.999);
        const targetCol = Math.max(0, maxCol * (b.dataset.pct === 'max' ? 1 : Number(b.dataset.pct) / 100));
        const unit = $('sizeUnitSelect').value;
        $('inputOrderSize').value =
          unit === 'margin'
            ? (Math.floor(targetCol * 100) / 100).toFixed(2)
            : unit === 'notional'
              ? (Math.floor(targetCol * lev * 100) / 100).toFixed(2)
              : (Math.floor(((targetCol * lev) / refPx) * 10000) / 10000).toFixed(4);
        updateTicketPreview();
      })
    );
    $('btnSubmitOrder').addEventListener('click', submitOrder);

    // Portfolio Performance Mode toggle
    $('pfPerfMode').addEventListener('click', (e) => {
      const b = e.target.closest('.seg-btn');
      if (!b) return;
      state.pfPerfMode = b.dataset.pfmode;
      $('pfPerfMode').querySelectorAll('.seg-btn').forEach((x) => x.classList.toggle('active', x === b));
      if (state.portfolio) drawEquityCurve(state.portfolio.snapshots, state.portfolio.game.startingCash, state.portfolio.account.equity);
    });

    // Modals, Legal, Auth, Settings, Create Game, Join, Host Controls
    const openSettingsModal = () => {
      $('settingsServerUrl').value = api.baseUrl;
      openModal('modalSettings');
    };
    document.querySelectorAll('[data-close]').forEach((b) =>
      b.addEventListener('click', () => {
        if (b.dataset.close === 'modalLegal' && !localStorage.getItem('ma_legal_ack_v1')) return;
        closeModal(b.dataset.close);
      })
    );
    document.querySelectorAll('.modal-backdrop').forEach((bd) => {
      bd.addEventListener('click', (e) => {
        if (e.target !== bd) return;
        if (bd.id === 'modalLegal' && !localStorage.getItem('ma_legal_ack_v1')) return;
        closeModal(bd.id);
      });
    });
    const syncLegalCloseBtn = () => {
      $('btnCloseLegal')?.classList.toggle('hidden', !localStorage.getItem('ma_legal_ack_v1'));
    };
    syncLegalCloseBtn();
    $('btnLegal').addEventListener('click', () => { syncLegalCloseBtn(); openModal('modalLegal'); });
    $('btnAcceptLegal').addEventListener('click', () => { localStorage.setItem('ma_legal_ack_v1', '1'); syncLegalCloseBtn(); closeModal('modalLegal'); });
    $('btnAuthAction').addEventListener('click', () => (state.user ? openSettingsModal() : openModal('modalAuth')));
    $('btnSettings').addEventListener('click', openSettingsModal);
    $('brandHome').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setActiveTab('trade'); } });
    window.addEventListener('resize', () => {
      if (state.portfolio && state.activeTab === 'portfolio') {
        drawEquityCurve(state.portfolio.snapshots, state.portfolio.game.startingCash, state.portfolio.account.equity);
      }
    });
    $('btnSaveSettings').addEventListener('click', () => {
      try {
        api.setServerUrl($('settingsServerUrl').value);
        location.reload();
      } catch (err) {
        showToast(err.message, true);
      }
    });
    const clearAuthForms = () => {
      ['loginUsername', 'loginPassword', 'regDisplayName', 'regUsername', 'regPassword'].forEach((id) => {
        if ($(id)) $(id).value = '';
      });
      if ($('loginError')) $('loginError').textContent = '';
      if ($('regError')) $('regError').textContent = '';
    };
    $('btnLogout').addEventListener('click', async () => {
      await api.logout();
      state.user = null;
      state.portfolio = null;
      state.leaderboardData = null;
      state.hostData = null;
      _lastPosSig = '';
      _lastOpenOrdersSig = '';
      _lastTradesSig = '';
      clearPrivateViews();
      clearAuthForms();
      closeModal('modalSettings');
      updateAuthButton();
      await loadGames();
      refreshPortfolio();
      showToast('Signed out.');
    });
    $('btnDeleteAccount').addEventListener('click', async () => {
      if (!confirm('Permanently delete your account and all simulated trading data?')) return;
      try {
        await api.deleteMyAccount();
        showToast('Account and data deleted.');
        setTimeout(() => location.reload(), 500);
      } catch (err) {
        showToast(err.message, true);
      }
    });
    $('btnResetMyAccount').addEventListener('click', async () => {
      const g = getActiveGame();
      if (!g || !confirm(`Reset your portfolio in "${g.name}" back to ${fmtMoney(g.startingCash)}?`)) return;
      try {
        await api.resetMyAccount(g.id);
        showToast('Portfolio reset.');
        await refreshPortfolio();
        refreshLeaderboard();
      } catch (err) {
        showToast(err.message, true);
      }
    });

    $('authTabLogin').addEventListener('click', () => { $('authTabLogin').classList.add('active'); $('authTabRegister').classList.remove('active'); $('loginForm').classList.remove('hidden'); $('registerForm').classList.add('hidden'); });
    $('authTabRegister').addEventListener('click', () => { $('authTabRegister').classList.add('active'); $('authTabLogin').classList.remove('active'); $('registerForm').classList.remove('hidden'); $('loginForm').classList.add('hidden'); });

    $('loginForm').addEventListener('submit', async (e) => {
      e.preventDefault(); $('loginError').textContent = '';
      try {
        const res = await api.login({ username: $('loginUsername').value, password: $('loginPassword').value });
        state.user = res.user; clearAuthForms(); closeModal('modalAuth'); updateAuthButton();
        showToast(`Signed in as ${state.user.displayName.replace(/\.+$/, '')}.`);
        await loadGames(); await refreshPortfolio(); await refreshLeaderboard();
      } catch (err) { $('loginError').textContent = err.message; }
    });
    $('registerForm').addEventListener('submit', async (e) => {
      e.preventDefault(); $('regError').textContent = '';
      try {
        const res = await api.register({ displayName: $('regDisplayName').value, username: $('regUsername').value, password: $('regPassword').value, role: $('regRole').value });
        state.user = res.user; clearAuthForms(); closeModal('modalAuth'); updateAuthButton();
        showToast(`Account created for ${state.user.displayName.replace(/\.+$/, '')}.`);
        await loadGames(); await refreshPortfolio();
      } catch (err) { $('regError').textContent = err.message; }
    });

    document.querySelectorAll('.preset-chip[data-cash]').forEach((b) => b.addEventListener('click', () => { $('cgCash').value = b.dataset.cash; }));
    $('createGameForm').addEventListener('submit', async (e) => {
      e.preventDefault(); $('cgError').textContent = '';
      const cats = Array.from(document.querySelectorAll('.cg-cat:checked')).map((c) => c.value);
      if (!cats.length) { $('cgError').textContent = 'Select at least one asset category.'; return; }
      const startMs = new Date($('cgStartAt').value).getTime();
      const endMs = new Date($('cgEndAt').value).getTime();
      if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs + 60_000) {
        $('cgError').textContent = 'End date/time must be at least 1 minute after the start date/time.';
        return;
      }
      const maxLev = Number($('cgMaxLev').value);
      try {
        const res = await api.createGame({
          name: $('cgName').value, joinCode: $('cgJoinCode').value, description: $('cgDesc').value,
          startAt: $('cgStartAt').value, endAt: $('cgEndAt').value, visibility: $('cgVisibility').value,
          startingCash: Number($('cgCash').value), marginEnabled: maxLev > 1, maxLeverage: maxLev,
          marginMode: $('cgMarginMode').value, maxPositionPct: Number($('cgMaxPosPct').value),
          feeBps: Number($('cgFeeBps').value), rationaleMode: $('cgRationale').value,
          allowShorting: $('cgShorting').checked, allowLimitOrders: $('cgLimits').checked,
          fundingEnabled: $('cgFunding').checked, portfolioVisibility: $('cgShowHoldings').checked ? 'visible' : 'hidden',
          allowReset: $('cgAllowReset').checked, joinAsPlayer: $('cgJoinAsPlayer').checked, allowedCategories: cats,
        });
        closeModal('modalCreateGame');
        showToast(`Competition created. Join code: ${res.game.joinCode}`);
        await loadGames();
        await switchActiveGame(res.game.id);
        setActiveTab(res.game.isJoined === false ? 'host' : 'trade');
      } catch (err) { $('cgError').textContent = err.message; }
    });

    $('quickJoinForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!state.user) return openModal('modalAuth');
      try {
        const res = await api.joinGame({ joinCode: $('inputJoinCode').value, teamName: $('inputJoinTeam').value });
        $('inputJoinCode').value = '';
        showToast(`Joined "${res.game.name}".`);
        await loadGames();
        await switchActiveGame(res.game.id);
        setActiveTab('trade');
      } catch (err) { showToast(err.message, true); }
    });

    $('lbSortPills').addEventListener('click', (e) => {
      const b = e.target.closest('.seg-btn');
      if (!b) return;
      state.leaderboardSort = b.dataset.sort;
      $('lbSortPills').querySelectorAll('.seg-btn').forEach((x) => x.classList.toggle('active', x === b));
      refreshLeaderboard();
    });

    $('btnHostPause').addEventListener('click', async () => {
      const g = getActiveGame();
      if (!g) return;
      try { await api.setHostGameStatus(g.id, 'paused'); showToast('Competition paused.'); await loadGames(); refreshHostConsole(); }
      catch (err) { showToast(err.message, true); }
    });
    $('btnHostResume').addEventListener('click', async () => {
      const g = getActiveGame();
      if (!g) return;
      try { await api.setHostGameStatus(g.id, 'active'); showToast('Competition resumed.'); await loadGames(); refreshHostConsole(); }
      catch (err) { showToast(err.message, true); }
    });
    $('btnHostEnd').addEventListener('click', async () => {
      const g = getActiveGame();
      if (!g || !confirm('End this competition and lock final rankings?')) return;
      try { await api.setHostGameStatus(g.id, 'ended'); showToast('Competition ended.'); await loadGames(); refreshHostConsole(); }
      catch (err) { showToast(err.message, true); }
    });
    $('btnExportStandings').addEventListener('click', async () => {
      const g = getActiveGame();
      if (!g) return;
      try { await api.downloadCsv(g.id, g.joinCode, 'standings'); showToast('Standings CSV downloaded.'); } catch (e) { showToast(e.message, true); }
    });
    $('btnExportTrades').addEventListener('click', async () => {
      const g = getActiveGame();
      if (!g) return;
      try { await api.downloadCsv(g.id, g.joinCode, 'trades'); showToast('Trades CSV downloaded.'); } catch (e) { showToast(e.message, true); }
    });
    $('btnHostDelete').addEventListener('click', async () => {
      const g = getActiveGame();
      if (!g || !confirm(`Permanently delete "${g.name}" and purge all participant data?`)) return;
      try {
        await api.deleteGame(g.id);
        showToast('Competition purged.');
        await loadGames();
        await switchActiveGame(state.activeGameId);
        setActiveTab('games');
      } catch (err) {
        showToast(err.message, true);
      }
    });

    $('riskEditForm').addEventListener('submit', async (e) => {
      e.preventDefault(); $('riskEditError').textContent = '';
      const g = getActiveGame();
      if (!g) return;
      try {
        await api.updatePositionRisk(g.id, $('riskPosId').value, { stopLoss: $('riskSlInput').value, takeProfit: $('riskTpInput').value });
        closeModal('modalRiskEdit'); showToast('SL/TP updated.'); refreshPortfolio();
      } catch (err) { $('riskEditError').textContent = err.message; }
    });

    // Global delegated clicks + outside-click dismissal for popovers & mobile sidebar
    document.body.addEventListener('click', async (e) => {
      const inPopover = e.target.closest('.popover-panel, #btnIndicatorsMenu, #btnDrawMenu, #btnCompareMenu, #btnAlertToggle, #btnInsCompare');
      if (!inPopover) closeAllPopovers();
      const sb = $('mainSidebar');
      if (sb?.classList.contains('mobile-open') && !e.target.closest('#mainSidebar, #btnMobileMarkets')) {
        sb.classList.remove('mobile-open');
      }

      const exp = e.target.closest('[data-expand-pane]');
      if (exp) {
        const symId = state.gridSymbols[Number(exp.dataset.expandPane)];
        setActiveTab('trade');
        if (symId) selectSymbol(symId);
        return;
      }
      const jump = e.target.closest('[data-jump-sym]');
      if (jump) { setActiveTab('trade'); selectSymbol(jump.dataset.jumpSym); return; }

      const closeBtn = e.target.closest('[data-close-pos]');
      if (closeBtn && !closeBtn.disabled) {
        const g = getActiveGame();
        if (!g) return;
        closeBtn.disabled = true;
        try { await api.closePosition(g.id, closeBtn.dataset.closePos, Number(closeBtn.dataset.ratio || 1)); showToast('Position updated.'); await refreshPortfolio(); refreshLeaderboard(); }
        catch (err) { showToast(err.message, true); }
        finally { closeBtn.disabled = false; }
        return;
      }
      const editRisk = e.target.closest('[data-edit-risk]');
      if (editRisk) {
        const pos = state.portfolio?.account?.positions?.find((p) => p.id === editRisk.dataset.editRisk);
        if (!pos) return;
        $('riskPosId').value = pos.id;
        $('riskModalTitle').textContent = `SL / TP · ${pos.ticker} (${pos.side.toUpperCase()})`;
        $('riskPosInfo').textContent = `Entry ${fmtPx(pos.entryPrice, pos.ticker)} · Mark ${fmtPx(pos.markPrice, pos.ticker)} · Liq ${pos.estLiqPrice ? fmtPx(pos.estLiqPrice, pos.ticker) : '--'}`;
        $('riskSlInput').value = pos.stopLoss ?? ''; $('riskTpInput').value = pos.takeProfit ?? ''; $('riskEditError').textContent = '';
        openModal('modalRiskEdit');
        return;
      }
      const cancelBtn = e.target.closest('[data-cancel-order]');
      if (cancelBtn && !cancelBtn.disabled) {
        const g = getActiveGame();
        if (!g) return;
        cancelBtn.disabled = true;
        try { await api.cancelOrder(g.id, cancelBtn.dataset.cancelOrder); showToast('Order canceled.'); refreshPortfolio(); }
        catch (err) { showToast(err.message, true); }
        finally { cancelBtn.disabled = false; }
        return;
      }
      const qJoin = e.target.closest('[data-quick-join]');
      if (qJoin) {
        e.stopPropagation();
        if (!state.user) return openModal('modalAuth');
        try {
          const res = await api.joinGame({ joinCode: qJoin.dataset.quickJoin });
          showToast(`Joined "${res.game.name}".`);
          await loadGames();
          await switchActiveGame(res.game.id);
        } catch (err) { showToast(err.message, true); }
        return;
      }
      const pick = e.target.closest('[data-pick-game]');
      if (pick) {
        await switchActiveGame(pick.dataset.pickGame);
        return;
      }
      const hostReset = e.target.closest('[data-host-reset]');
      if (hostReset && confirm('Reset this student account back to starting cash?')) {
        const g = getActiveGame();
        if (!g) return;
        try {
          await api.hostResetParticipant(g.id, hostReset.dataset.hostReset);
          showToast('Student account reset.');
          refreshHostConsole();
        } catch (err) {
          showToast(err.message, true);
        }
      }
    });

    // Keyboard Shortcuts
    document.addEventListener('keydown', (e) => {
      const inInput = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); $('sidebarSearch').focus(); $('sidebarSearch').select(); return; }
      if ((e.metaKey || e.ctrlKey) && e.key === '1') { e.preventDefault(); setActiveTab('trade'); return; }
      if ((e.metaKey || e.ctrlKey) && e.key === '2') { e.preventDefault(); setActiveTab('grid'); return; }
      if ((e.metaKey || e.ctrlKey) && e.key === '3') { e.preventDefault(); setActiveTab('insights'); return; }
      if ((e.metaKey || e.ctrlKey) && e.key === '4') { e.preventDefault(); setActiveTab('portfolio'); return; }
      if ((e.metaKey || e.ctrlKey) && e.key === '5') { e.preventDefault(); setActiveTab('tools'); return; }
      if ((e.metaKey || e.ctrlKey) && e.key === '6') { e.preventDefault(); setActiveTab('games'); return; }
      if ((e.metaKey || e.ctrlKey) && e.key === '0') { e.preventDefault(); state.chart?.resetView?.(); return; }
      if (e.key === 'Escape') {
        const openModals = Array.from(document.querySelectorAll('.modal-backdrop:not(.hidden)'));
        if (openModals.length > 0) {
          for (const bd of openModals) {
            if (bd.id === 'modalLegal' && !localStorage.getItem('ma_legal_ack_v1')) continue;
            closeModal(bd.id);
          }
          return;
        }
        closeAllPopovers();
        state.chart?.setActiveTool?.('cursor');
        return;
      }
      if (inInput || state.activeTab !== 'trade' || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('.modal-backdrop:not(.hidden)')) return;
      const keyMap = { t: 'trendline', r: 'ray', e: 'extline', h: 'hline', j: 'hray', v: 'vline', p: 'pchannel', c: 'channel', b: 'rect', o: 'ellipse', a: 'arrow', d: 'brush', n: 'note', g: 'pricelabel', f: 'fib', m: 'measure', l: 'position' };
      const k = e.key.toLowerCase();
      if (keyMap[k]) state.chart?.setActiveTool?.(keyMap[k]);
      if (k === 'z') state.chart?.undoDrawing?.();
    });
  }

  // ==================== REAL-TIME LIVE UPDATES ====================
  function applyIncomingTicks(prices) {
    if (!prices) return;
    const flashMap = new Map();
    let selectedUpdated = false;
    for (const [id, px] of Object.entries(prices)) {
      const m = state.marketsById.get(id);
      if (!m) continue;
      if (px > m.price) flashMap.set(id, 'up');
      else if (px < m.price) flashMap.set(id, 'down');
      m.price = px;
      m.markPx = px;
      m.change24h = px - m.prevDayPx;
      m.change24hPct = m.prevDayPx > 0 ? (m.change24h / m.prevDayPx) * 100 : 0;
      if (id === state.selectedSymbolId) selectedUpdated = true;
      state.chart?.upsertCompareTick?.(id, px);
      if (state.activeTab === 'grid') {
        state.gridSymbols.forEach((gs, idx) => {
          if (gs === id && state.gridCharts[idx]) {
            state.gridCharts[idx].applyLiveTickPrice?.(px);
            const pxEl = $(`gpPrice-${idx}`);
            if (pxEl) pxEl.innerHTML = `${fmtPx(px, m.ticker)} <span class="${m.change24hPct >= 0 ? 'pos-val' : 'neg-val'}">${fmtPct(m.change24hPct)}</span>`;
          }
        });
      }
    }
    checkTriggeredAlerts(prices);
    renderSidebarMarkets(flashMap);
    if (selectedUpdated) {
      const m = getSelectedMarket();
      if (m) {
        renderTradeAssetHeader();
        if (state.selectedCandlesSymbolId === m.id) {
          state.chart?.applyLiveTickPrice?.(m.price);
        }
        updateTicketPreview();
        if (state.activeTab === 'insights') {
          if (global.MAInsightsPanel?.updateInsightsLivePriceOnly) {
            global.MAInsightsPanel.updateInsightsLivePriceOnly(m);
          } else {
            renderInsightsView();
          }
        }
      }
    }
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
    renderSidebarMarkets();
    renderTradeAssetHeader();
    renderAlertsBadge();
    updateTicketPreview();
  }

  async function init() {
    applyColorRegion();
    bindEvents();

    api.onUnauthorized = () => {
      if (!state.user) return;
      state.user = null;
      state.portfolio = null;
      state.leaderboardData = null;
      state.hostData = null;
      clearPrivateViews();
      updateAuthButton();
      updateHostNavVisibility();
      refreshPortfolio();
      api.connectStream();
      showToast('Your session expired. Please sign in again.', true);
      openModal('modalAuth');
    };

    const det = await api.detectMode();
    state.mode = det.mode;

    const isLocalHost = ['localhost', '127.0.0.1'].includes(global.location?.hostname || '');
    if (det.health?.demoMode === true && isLocalHost) {
      const demoBox = $('demoCredsBox');
      if (demoBox) {
        demoBox.classList.remove('hidden');
        const devPasses = { teacher: 'arena2026', alex_chen: 'demo1234' };
        demoBox.querySelectorAll('[data-demo-user]').forEach((b) => {
          b.addEventListener('click', () => {
            const u = b.dataset.demoUser;
            $('loginUsername').value = u;
            $('loginPassword').value = devPasses[u] || '';
            $('loginForm').requestSubmit();
          });
        });
      }
    }

    const [me] = await Promise.all([api.getMe(), loadMarkets(), loadGames()]);
    state.user = me.user || null;
    updateAuthButton();
    updateTicketRulesAndMax();

    // Initialize 5-Calculator Suite with 1-click "Send to Order Ticket"
    state.toolsPanel = new global.MAToolsPanel({
      getMarket: (sym) => state.markets.find((m) => m.ticker === sym || m.id === sym),
      getSelectedMarket,
      getAccount: () => state.portfolio?.account,
      getGame: getActiveGame,
      onSendToTicket: ({ side, qty, leverage, stopLoss, takeProfit }) => {
        const game = getActiveGame();
        const m = getSelectedMarket();
        const maxLev = Math.min(game?.marginEnabled ? game.maxLeverage : 1, m?.maxLeverage || 20);
        const shortBlocked = side === 'short' && game && !game.allowShorting;
        const targetSide = shortBlocked ? 'long' : side === 'short' ? 'short' : 'long';
        state.tradeSide = targetSide;
        $('btnSideLong').classList.toggle('active', state.tradeSide === 'long');
        $('btnSideShort').classList.toggle('active', state.tradeSide === 'short');
        setOrderType('market', false);
        $('sizeUnitSelect').value = 'qty';
        $('inputOrderSize').value = String(qty);
        $('inputLeverage').value = String(Math.min(maxLev, Math.max(1, leverage || 1)));
        $('inputSL').value = !shortBlocked && stopLoss ? String(stopLoss) : '';
        $('inputTP').value = !shortBlocked && takeProfit ? String(takeProfit) : '';
        setActiveTab('trade');
        updateTicketPreview();
        if (shortBlocked) {
          showToast('Short selling is disabled in this competition. Switched to Long and cleared SL/TP.', true);
        } else {
          showToast('Loaded size and risk targets into order ticket.');
        }
      },
    });
    state.toolsPanel.init();

    ensureMainChart();
    await Promise.all([
      loadSelectedCandles(),
      state.user ? refreshPortfolio() : Promise.resolve(),
      state.user ? refreshLeaderboard() : Promise.resolve(),
    ]);

    if (!localStorage.getItem('ma_legal_ack_v1')) {
      openModal('modalLegal');
    } else if (!state.user && api.mode === 'server') {
      openModal('modalAuth');
    }

    api.connectStream({
      onStatus: (st) => {
        const prev = state.streamConnected;
        state.streamConnected = Boolean(st?.connected);
        updateFeedBadge();
        if (!prev && state.streamConnected) {
          loadMarkets();
          if (state.user) refreshPortfolio();
        }
      },
      onMarket: (ev) => {
        if (ev.type === 'ticks') applyIncomingTicks(ev.prices);
        else if (ev.type === 'refresh') loadMarkets();
      },
      onTrade: () => {
        if (state.activeTab === 'games') refreshLeaderboard();
        if (state.activeTab === 'host') refreshHostConsole();
      },
      onFunding: () => {
        if (state.user) refreshPortfolio();
      },
      onEngine: (ev) => {
        const events = ev.events || [];
        const myPid = state.portfolio?.account?.participantId;
        const affectsMe = myPid && events.some((x) => x.participantId === myPid);
        const affectsGame = state.activeGameId && events.some((x) => x.gameId === state.activeGameId);
        if (affectsMe) {
          refreshPortfolio();
          const myLiq = events.find((x) => x.type === 'liquidation' && x.participantId === myPid);
          if (myLiq) showToast(`Liquidation executed on ${myLiq.ticker}`, true);
        }
        if (affectsGame) {
          refreshLeaderboard();
          if (state.activeTab === 'host') refreshHostConsole();
        }
      },
    });

    setInterval(() => {
      if (document.hidden || !state.user) return;
      if (state.activeTab === 'portfolio' || state.activeTab === 'trade') refreshPortfolio();
      if (state.activeTab === 'games') refreshLeaderboard();
      if (state.activeTab === 'host') refreshHostConsole();
      if (state.activeTab === 'trade' && state.showBook) loadOrderBook();
      updateGameCountdownPill();
    }, 10000);
  }

  init();
})(window);
