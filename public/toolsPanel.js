/* MarketArena v2.0 | Live-Priced Trading Calculator Suite */
(function (global) {
  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }
  function fmtMoney(v, sign = false) {
    if (!Number.isFinite(v)) return '--';
    const s = v < 0 ? '-' : sign && v > 0 ? '+' : '';
    return `${s}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  function fmtPx(v, ticker = '') {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return '--';
    if (global.HS?.formatAssetValue) return global.HS.formatAssetValue(n, ticker);
    return `$${n.toLocaleString('en-US', { minimumFractionDigits: n >= 10 ? 2 : 3, maximumFractionDigits: n >= 10 ? 2 : 4 })}`;
  }
  function fmtInputPx(v) {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return '';
    return n.toFixed(n < 10 ? 4 : 2);
  }
  function fmtSh(v) {
    if (!Number.isFinite(v)) return '--';
    return v.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: v >= 100 ? 2 : 4 });
  }
  function fmtPct(v, sign = true) {
    if (!Number.isFinite(v)) return '--';
    return `${sign && v > 0 ? '+' : ''}${v.toFixed(2)}%`;
  }

  class ToolsPanelController {
    constructor(opts) {
      this.getMarket = opts.getMarket;
      this.getSelectedMarket = opts.getSelectedMarket;
      this.getAccount = opts.getAccount;
      this.getGame = opts.getGame;
      this.onSendToTicket = opts.onSendToTicket;
      this.activeTool = 'risk';
      this.bound = false;
    }

    init() {
      if (this.bound) return;
      this.bound = true;
      const tabs = document.getElementById('calcModeTabs');
      if (!tabs) return;
      tabs.addEventListener('click', (e) => {
        const b = e.target.closest('.calc-tab-btn');
        if (!b) return;
        this.activeTool = b.dataset.calctab;
        tabs.querySelectorAll('.calc-tab-btn').forEach((x) => x.classList.toggle('active', x === b));
        document.querySelectorAll('.calc-panel').forEach((p) => p.classList.toggle('hidden', p.id !== `calcPanel-${this.activeTool}`));
        this.syncFromContext();
        this.recalculate();
      });

      document.querySelectorAll('#stage-tools input, #stage-tools select').forEach((el) => {
        el.addEventListener('input', () => this.recalculate());
        el.addEventListener('change', () => {
          if (el.id === 'cRiskSide') this._flipRiskTargetsForSide(el.value);
          if (el.id === 'cTgtSide') this._flipTargetExitForSide(el.value);
          this.recalculate();
        });
      });

      document.getElementById('btnCalcRiskSend')?.addEventListener('click', () => {
        const res = this._computeRisk();
        if (!res.valid) return;
        this.onSendToTicket?.({
          side: res.side,
          qty: Math.floor(res.optShares * 1e4) / 1e4,
          leverage: res.leverage,
          stopLoss: res.stopPrice,
          takeProfit: res.targetPrice || null,
        });
      });

      document.getElementById('btnCalcCashSend')?.addEventListener('click', () => {
        const res = this._computeCash();
        if (!res.valid) return;
        this.onSendToTicket?.({
          side: 'long',
          qty: Math.floor(res.exactShares * 1e4) / 1e4,
          leverage: res.leverage,
        });
      });

      this.syncFromContext();
      this.recalculate();
    }

    _maxAllowedLev() {
      const m = this.getSelectedMarket?.();
      const game = this.getGame?.();
      const gMax = game ? (game.marginEnabled ? game.maxLeverage : 1) : 5;
      const mMax = m?.maxLeverage || 20;
      return Math.max(1, Math.min(gMax, mMax));
    }

    _flipRiskTargetsForSide(side) {
      const eEl = document.getElementById('cRiskEntry');
      const sEl = document.getElementById('cRiskStop');
      const tEl = document.getElementById('cRiskTarget');
      const E = Number(eEl?.value);
      if (!Number.isFinite(E) || E <= 0) return;
      const S = Number(sEl?.value);
      const T = Number(tEl?.value);
      const isShort = side === 'short';
      if (sEl && (!Number.isFinite(S) || (isShort ? S <= E : S >= E))) {
        sEl.value = fmtInputPx(isShort ? E * 1.05 : E * 0.95);
      }
      if (tEl && Number.isFinite(T) && T > 0 && (isShort ? T >= E : T <= E)) {
        tEl.value = fmtInputPx(isShort ? E * 0.88 : E * 1.12);
      }
    }

    _flipTargetExitForSide(side) {
      const eEl = document.getElementById('cTgtEntry');
      const tEl = document.getElementById('cTgtTarget');
      const E = Number(eEl?.value);
      if (!Number.isFinite(E) || E <= 0 || !tEl) return;
      const T = Number(tEl.value);
      const isShort = side === 'short';
      if (!Number.isFinite(T) || (isShort ? T >= E : T <= E)) {
        tEl.value = fmtInputPx(isShort ? E * 0.85 : E * 1.15);
      }
    }

    syncFromContext(forcePrice = false) {
      const m = this.getSelectedMarket?.();
      const acct = this.getAccount?.();
      const game = this.getGame?.();
      const px = m ? m.price : 150;
      const tk = m?.ticker || '';
      const eq = acct ? acct.equity : (game ? game.startingCash : 100000);
      const feeBps = game ? game.feeBps : 5;
      const maxLev = this._maxAllowedLev();
      const riskSide = document.getElementById('cRiskSide')?.value || 'long';
      const tgtSide = document.getElementById('cTgtSide')?.value || 'long';

      const setIfEmpty = (id, val) => {
        const el = document.getElementById(id);
        if (el && (forcePrice || !el.value)) el.value = val;
      };
      const label = document.getElementById('toolsActiveSymbol');
      if (label && m) label.textContent = `${m.ticker} · ${fmtPx(m.price, tk)} · Max Game Lev ${maxLev}×`;

      ['cRiskLev', 'cCashLev', 'cTgtLev'].forEach((id) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.max = String(maxLev);
        if (Number(el.value) > maxLev) el.value = String(maxLev);
      });

      setIfEmpty('cCashPx', fmtInputPx(px));
      setIfEmpty('cCashFee', String(feeBps));
      setIfEmpty('cRiskAcct', Math.round(eq));
      setIfEmpty('cRiskEntry', fmtInputPx(px));
      setIfEmpty('cRiskStop', fmtInputPx(riskSide === 'short' ? px * 1.05 : px * 0.95));
      setIfEmpty('cRiskTarget', fmtInputPx(riskSide === 'short' ? px * 0.88 : px * 1.12));
      setIfEmpty('cDcaBuyPx', fmtInputPx(px));
      setIfEmpty('cDcaCurAvg', fmtInputPx(px * 1.08));
      setIfEmpty('cTgtEntry', fmtInputPx(px));
      setIfEmpty('cTgtTarget', fmtInputPx(tgtSide === 'short' ? px * 0.85 : px * 1.15));
      setIfEmpty('cSwapBuyPx', fmtInputPx(px));
      const altTicker = tk.toUpperCase() === 'AAPL' ? 'MSFT' : 'AAPL';
      const sp = this.getMarket?.(altTicker) || this.getMarket?.('BABA');
      setIfEmpty('cSwapSellPx', sp ? fmtInputPx(sp.price) : fmtInputPx(px * 1.2));
    }

    _computeCash() {
      const mode = document.getElementById('cCashMode')?.value || 'cash_to_shares';
      const P = Number(document.getElementById('cCashPx')?.value);
      const amt = Number(document.getElementById('cCashAmt')?.value);
      const L = Math.min(this._maxAllowedLev(), Math.max(1, Number(document.getElementById('cCashLev')?.value) || 1));
      const f = Math.max(0, Number(document.getElementById('cCashFee')?.value) || 0) / 10000;
      if (!Number.isFinite(P) || P <= 0 || !Number.isFinite(amt) || amt <= 0) return { valid: false };
      if (mode === 'cash_to_shares') {
        const exactShares = amt / (P * (1 / L + f));
        const notional = exactShares * P;
        return { valid: true, exactShares, wholeShares: Math.floor(exactShares), notional, marginReq: notional / L, fee: notional * f, totalCash: amt, leverage: L };
      }
      const notional = amt * P;
      const marginReq = notional / L;
      const fee = notional * f;
      return { valid: true, exactShares: amt, wholeShares: Math.floor(amt), notional, marginReq, fee, totalCash: marginReq + fee, leverage: L };
    }

    _computeRisk() {
      const side = document.getElementById('cRiskSide')?.value || 'long';
      const acct = Number(document.getElementById('cRiskAcct')?.value);
      const riskPct = Number(document.getElementById('cRiskPct')?.value);
      const E = Number(document.getElementById('cRiskEntry')?.value);
      const S = Number(document.getElementById('cRiskStop')?.value);
      const T = Number(document.getElementById('cRiskTarget')?.value);
      const L = Math.min(this._maxAllowedLev(), Math.max(1, Number(document.getElementById('cRiskLev')?.value) || 1));
      const isShort = side === 'short';
      const rps = isShort ? S - E : E - S;
      if (!Number.isFinite(E) || E <= 0 || !Number.isFinite(S) || S <= 0 || rps <= 0 || !Number.isFinite(acct) || acct <= 0 || !Number.isFinite(riskPct) || riskPct <= 0) {
        return { valid: false, error: isShort ? 'For Short, Stop-Loss must be positive and ABOVE entry.' : 'For Long, Stop-Loss must be positive and BELOW entry.' };
      }
      const riskDollars = acct * (riskPct / 100);
      const optShares = riskDollars / rps;
      const notional = optShares * E;
      const marginNeeded = notional / L;
      const baseMmr = Number(this.getGame?.()?.maintenanceMarginRate ?? 0.05);
      const mmr = Math.min(baseMmr, 0.5 / L);
      const estLiq = L > 1 || isShort ? (isShort ? E * (1 + (1 / L - mmr)) : Math.max(0, E * (1 - (1 / L - mmr)))) : null;
      const rew = Number.isFinite(T) && T > 0 ? (isShort ? E - T : T - E) : 0;
      const rr = rew > 0 ? rew / rps : null;
      const estProfit = rew > 0 ? optShares * rew : null;
      return { valid: true, side, entryPrice: E, stopPrice: S, targetPrice: rew > 0 ? T : null, leverage: L, riskDollars, optShares, notional, marginNeeded, estLiq, rr, estProfit, exceeds: marginNeeded > acct };
    }

    recalculate() {
      const tk = this.getSelectedMarket?.()?.ticker || '';
      // 1. Risk & Position Sizer
      const rOut = document.getElementById('cRiskOut');
      if (rOut) {
        const r = this._computeRisk();
        if (!r.valid) {
          rOut.innerHTML = `<div class="inline-alert">${esc(r.error || 'Enter valid entry, stop-loss, and account size.')}</div>`;
        } else {
          rOut.innerHTML = `
            ${r.exceeds ? `<div class="inline-alert">Required collateral (${fmtMoney(r.marginNeeded)}) exceeds account equity. Reduce risk % or widen stop.</div>` : ''}
            <div class="calc-out-grid">
              <div class="calc-stat"><span>Optimal Position Size</span><strong class="accent-text">${fmtSh(r.optShares)} shares</strong></div>
              <div class="calc-stat"><span>Max Loss at Stop</span><strong class="neg-val">${fmtMoney(-r.riskDollars, true)}</strong></div>
              <div class="calc-stat"><span>Position Notional</span><strong>${fmtMoney(r.notional)}</strong></div>
              <div class="calc-stat"><span>Margin Needed (${r.leverage}×)</span><strong class="cyan-text">${fmtMoney(r.marginNeeded)}</strong></div>
              <div class="calc-stat"><span>Reward : Risk Ratio</span><strong class="pos-val">${r.rr ? `1 : ${r.rr.toFixed(2)}` : '--'}</strong></div>
              <div class="calc-stat"><span>Est. Profit at Target</span><strong class="pos-val">${r.estProfit ? fmtMoney(r.estProfit, true) : '--'}</strong></div>
              <div class="calc-stat"><span>Est. Isolated Liquidation</span><strong class="warn-text">${r.estLiq ? fmtPx(r.estLiq, tk) : 'No Liq (1× Long)'}</strong></div>
              <div class="calc-stat"><span>Breakeven Win Rate</span><strong>${r.rr ? `${((1 / (1 + r.rr)) * 100).toFixed(1)}%` : '--'}</strong></div>
            </div>`;
        }
      }

      // 2. Cash & Shares
      const cOut = document.getElementById('cCashOut');
      if (cOut) {
        const c = this._computeCash();
        cOut.innerHTML = !c.valid
          ? '<div class="muted-xs">Enter valid price and amount.</div>'
          : `<div class="calc-out-grid">
              <div class="calc-stat"><span>Exact Shares</span><strong class="accent-text">${fmtSh(c.exactShares)}</strong></div>
              <div class="calc-stat"><span>Whole Shares</span><strong>${c.wholeShares.toLocaleString()}</strong></div>
              <div class="calc-stat"><span>Position Notional</span><strong>${fmtMoney(c.notional)}</strong></div>
              <div class="calc-stat"><span>Margin Required (${c.leverage}×)</span><strong class="cyan-text">${fmtMoney(c.marginReq)}</strong></div>
              <div class="calc-stat"><span>Est. Fee</span><strong>${fmtMoney(c.fee)}</strong></div>
              <div class="calc-stat"><span>Total Cash Outlay</span><strong>${fmtMoney(c.totalCash)}</strong></div>
            </div>`;
      }

      // 3. Stock Swap
      const sOut = document.getElementById('cSwapOut');
      if (sOut) {
        const buyPx = Number(document.getElementById('cSwapBuyPx')?.value);
        const sellPx = Number(document.getElementById('cSwapSellPx')?.value);
        const buyQty = Number(document.getElementById('cSwapQty')?.value);
        if (buyPx > 0 && sellPx > 0 && buyQty > 0) {
          const val = buyQty * buyPx;
          const sellSh = val / sellPx;
          sOut.innerHTML = `<div class="calc-out-grid">
            <div class="calc-stat"><span>Target Buy Value</span><strong class="accent-text">${fmtMoney(val)}</strong></div>
            <div class="calc-stat"><span>Shares to Sell</span><strong class="neg-val">${fmtSh(sellSh)} sh</strong></div>
            <div class="calc-stat"><span>Whole Shares to Sell</span><strong>${Math.ceil(sellSh).toLocaleString()} sh</strong></div>
            <div class="calc-stat"><span>Exchange Ratio</span><strong>1 : ${(buyPx / sellPx).toFixed(4)}</strong></div>
          </div>`;
        } else {
          sOut.innerHTML = '<div class="muted-xs">Enter valid positive prices and target shares.</div>';
        }
      }

      // 4. Average Down / DCA
      const dOut = document.getElementById('cDcaOut');
      if (dOut) {
        const cq = Number(document.getElementById('cDcaCurQty')?.value) || 0;
        const ca = Number(document.getElementById('cDcaCurAvg')?.value) || 0;
        const aq = Number(document.getElementById('cDcaAddQty')?.value) || 0;
        const ap = Number(document.getElementById('cDcaBuyPx')?.value) || 0;
        if (cq >= 0 && ca >= 0 && (cq === 0 || ca > 0) && aq > 0 && ap > 0 && (cq + aq) > 0) {
          const totalCost = cq * ca + aq * ap;
          const newAvg = totalCost / (cq + aq);
          const diffPct = ca > 0 ? ((newAvg - ca) / ca) * 100 : 0;
          const breakevenPct = ((newAvg - ap) / ap) * 100;
          dOut.innerHTML = `<div class="calc-out-grid">
            <div class="calc-stat"><span>New Blended Avg Cost</span><strong class="accent-text">${fmtPx(newAvg, tk)}</strong></div>
            <div class="calc-stat"><span>Avg Cost Reduction</span><strong class="${diffPct <= 0 ? 'pos-val' : 'neg-val'}">${fmtPct(diffPct)}</strong></div>
            <div class="calc-stat"><span>Total Shares Held</span><strong>${fmtSh(cq + aq)}</strong></div>
            <div class="calc-stat"><span>Move Needed to Breakeven</span><strong>${fmtPct(breakevenPct)}</strong></div>
          </div>`;
        } else {
          dOut.innerHTML = '<div class="muted-xs">Enter non-negative current holdings and positive new shares & price.</div>';
        }
      }

      // 5. Profit & Target Scenarios
      const tOut = document.getElementById('cTgtOut');
      if (tOut) {
        const side = document.getElementById('cTgtSide')?.value || 'long';
        const E = Number(document.getElementById('cTgtEntry')?.value);
        const T = Number(document.getElementById('cTgtTarget')?.value);
        const col = Number(document.getElementById('cTgtCol')?.value);
        const L = Math.min(this._maxAllowedLev(), Math.max(1, Number(document.getElementById('cTgtLev')?.value) || 1));
        if (E > 0 && T > 0 && col > 0) {
          const dir = side === 'short' ? -1 : 1;
          const notional = col * L;
          const sh = notional / E;
          const baseMmr = Number(this.getGame?.()?.maintenanceMarginRate ?? 0.05);
          const mmr = Math.min(baseMmr, 0.5 / L);
          const rawPnl = (T - E) * sh * dir;
          const targetLiq = (L > 1 || side === 'short') && (col + rawPnl <= notional * mmr);
          const pnl = targetLiq ? Math.max(-col, rawPnl) : rawPnl;
          const roe = (pnl / col) * 100;
          const scenarios = [-10, -5, -2, 2, 5, 10, 20].map((pct) => {
            const p = E * (1 + pct / 100);
            const sp = (p - E) * sh * dir;
            const liq = (L > 1 || side === 'short') && (col + sp <= notional * mmr);
            const effPnl = liq ? Math.max(-col, sp) : sp;
            const sr = Math.max(-100, (effPnl / col) * 100);
            return `<tr><td class="num">${fmtPct(pct)}</td><td class="num">${fmtPx(p, tk)}</td><td class="num ${effPnl >= 0 ? 'pos-val' : 'neg-val'}">${liq ? `${fmtMoney(effPnl, true)} (LIQ)` : fmtMoney(effPnl, true)}</td><td class="num ${effPnl >= 0 ? 'pos-val' : 'neg-val'}">${fmtPct(sr)}</td></tr>`;
          }).join('');
          tOut.innerHTML = `
            <div class="calc-out-grid" style="margin-bottom:10px;">
              <div class="calc-stat"><span>Projected Net P/L${targetLiq ? ' (LIQ)' : ''}</span><strong class="${pnl >= 0 ? 'pos-val' : 'neg-val'}">${fmtMoney(pnl, true)}</strong></div>
              <div class="calc-stat"><span>Return on Margin (ROE)</span><strong class="${roe >= 0 ? 'pos-val' : 'neg-val'}">${fmtPct(roe)}</strong></div>
              <div class="calc-stat"><span>Ending Margin Equity</span><strong>${fmtMoney(Math.max(0, col + pnl))}</strong></div>
              <div class="calc-stat"><span>Notional Exposure</span><strong>${fmtMoney(notional)}</strong></div>
            </div>
            <table class="data-table"><thead><tr><th class="num">Price Move</th><th class="num">Price</th><th class="num">P/L ($)</th><th class="num">ROE (%)</th></tr></thead><tbody>${scenarios}</tbody></table>`;
        } else {
          tOut.innerHTML = '<div class="muted-xs">Enter valid entry price, target price, and collateral.</div>';
        }
      }
    }
  }

  global.MAToolsPanel = ToolsPanelController;
})(window);
