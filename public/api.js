/* MarketArena Unified API Client (Live Node Backend + Lazy GitHub Pages Sandbox Fallback) */
(function (global) {
  const TOKEN_KEY = 'marketarena_token_v1';
  const SERVER_URL_KEY = 'marketarena_server_url_v1';

  function loadScriptOnce(src) {
    return new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[src="${src}"]`);
      if (existing) return resolve();
      const s = document.createElement('script');
      s.src = src;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error(`Failed to load ${src}`));
      document.head.appendChild(s);
    });
  }

  class ArenaApi {
    constructor() {
      this.mode = 'detecting';
      this.health = null;
      this.sandbox = null;
      this.token = localStorage.getItem(TOKEN_KEY) || '';
      this.baseUrl = (localStorage.getItem(SERVER_URL_KEY) || global.MA_CONFIG?.API_BASE || '').replace(/\/+$/, '');
      this.sse = null;
      this._sseHandlers = null;
      this._sseReconnectTimer = null;
      this._sseSeq = 0;
      this.onUnauthorized = null;
    }

    setToken(tok) {
      this.token = tok || '';
      if (this.token) localStorage.setItem(TOKEN_KEY, this.token);
      else localStorage.removeItem(TOKEN_KEY);
    }

    setServerUrl(url) {
      const clean = String(url || '').trim().replace(/\/+$/, '');
      if (clean && !/^https:\/\//i.test(clean) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(clean)) {
        throw new Error('Server URL must use https:// (or http://localhost for local testing).');
      }
      if (clean !== this.baseUrl) {
        // Never carry a session token from one server to another
        this.setToken('');
      }
      if (clean) localStorage.setItem(SERVER_URL_KEY, clean);
      else localStorage.removeItem(SERVER_URL_KEY);
      this.baseUrl = clean;
    }

    async _ensureSandbox() {
      if (this.sandbox) return this.sandbox;
      if (!global.MASandboxEngine) {
        await loadScriptOnce('sandboxEngine.js');
      }
      this.sandbox = new global.MASandboxEngine();
      return this.sandbox;
    }

    async detectMode() {
      const healthUrl = `${this.baseUrl}/api/health`;
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 3500);
        const resp = await fetch(healthUrl, { signal: ctrl.signal });
        clearTimeout(t);
        if (resp.ok) {
          const data = await resp.json();
          if (data && data.app === 'MarketArena') {
            this.mode = 'server';
            this.health = data;
            return { mode: 'server', health: data };
          }
        }
      } catch (_) {}
      this.mode = 'sandbox';
      const sb = await this._ensureSandbox();
      await sb.refreshLiveMarkets();
      this.health = { marketMode: sb.mode, demoMode: true };
      return { mode: 'sandbox', health: this.health };
    }

    async _req(method, path, body = null) {
      const headers = { 'Content-Type': 'application/json' };
      if (this.token) headers.Authorization = `Bearer ${this.token}`;
      const resp = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers,
        body: body !== null ? JSON.stringify(body) : undefined,
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.status === 401 && this.token && !path.startsWith('/api/auth/')) {
        this.setToken('');
        try { this.onUnauthorized?.(); } catch (_) {}
      }
      if (!resp.ok) throw new Error(data.error || `HTTP ${resp.status}`);
      return data;
    }

    async connectStream(handlers) {
      this._sseHandlers = handlers || this._sseHandlers || {};
      if (this.mode === 'sandbox') {
        if (this.sandbox) this.sandbox.onTickCb = (ev) => this._sseHandlers.onMarket?.(ev);
        return;
      }
      const seq = ++this._sseSeq;
      if (this._sseReconnectTimer) {
        clearTimeout(this._sseReconnectTimer);
        this._sseReconnectTimer = null;
      }
      if (this.sse) {
        try { this.sse.close(); } catch (_) {}
        this.sse = null;
      }
      let streamUrl = `${this.baseUrl}/api/stream`;
      if (this.token) {
        try {
          const tRes = await this._req('POST', '/api/stream-ticket');
          if (seq !== this._sseSeq) return;
          if (tRes && tRes.ticket) streamUrl += `?ticket=${encodeURIComponent(tRes.ticket)}`;
        } catch (_) {
          if (seq !== this._sseSeq) return;
        }
      }
      if (seq !== this._sseSeq) return;
      const es = new EventSource(streamUrl);
      this.sse = es;
      let hadOpen = false;
      es.onopen = () => {
        if (this.sse !== es) return;
        const reconnected = hadOpen;
        hadOpen = true;
        this._sseHandlers.onStatus?.({ connected: true, reconnected });
      };
      es.onerror = () => {
        if (this.sse !== es) return;
        this._sseHandlers.onStatus?.({ connected: false });
        // Always close & mint a fresh ticket on drop so single-use SSE tickets never silently de-auth
        try { es.close(); } catch (_) {}
        this.sse = null;
        if (!this._sseReconnectTimer) {
          this._sseReconnectTimer = setTimeout(() => {
            this._sseReconnectTimer = null;
            this.connectStream();
          }, 4000);
        }
      };
      es.addEventListener('market', (e) => {
        try { this._sseHandlers.onMarket?.(JSON.parse(e.data)); } catch (_) {}
      });
      es.addEventListener('trade', (e) => {
        try { this._sseHandlers.onTrade?.(JSON.parse(e.data)); } catch (_) {}
      });
      es.addEventListener('engine', (e) => {
        try { this._sseHandlers.onEngine?.(JSON.parse(e.data)); } catch (_) {}
      });
      es.addEventListener('funding', (e) => {
        try { this._sseHandlers.onFunding?.(JSON.parse(e.data)); } catch (_) {}
      });
    }

    async getMe() {
      if (this.mode === 'sandbox') return { user: this.sandbox.state.user };
      if (!this.token) return { user: null };
      try { return await this._req('GET', '/api/auth/me'); }
      catch (_) { this.setToken(''); return { user: null }; }
    }

    async register(payload) {
      const res = await this._req('POST', '/api/auth/register', payload);
      this.setToken(res.token);
      this.connectStream();
      return res;
    }

    async login(payload) {
      const res = await this._req('POST', '/api/auth/login', payload);
      this.setToken(res.token);
      this.connectStream();
      return res;
    }

    async logout() {
      if (this.mode === 'server' && this.token) {
        try { await this._req('POST', '/api/auth/logout'); } catch (_) {}
      }
      this.setToken('');
      if (this.mode === 'server') this.connectStream();
    }

    async deleteMyAccount() {
      if (this.mode === 'sandbox') {
        try {
          for (const k of Object.keys(localStorage)) {
            if (k === 'marketarena_sandbox_v2' || k.startsWith('ma_')) localStorage.removeItem(k);
          }
        } catch (_) {
          localStorage.removeItem('marketarena_sandbox_v2');
        }
        return { ok: true };
      }
      const res = await this._req('DELETE', '/api/auth/me');
      this.setToken('');
      return res;
    }

    async getMarkets(categories = null) {
      if (this.mode === 'sandbox') {
        return { mode: this.sandbox.mode, markets: this.sandbox.listMarkets(categories) };
      }
      const q = categories && categories.length ? `?categories=${encodeURIComponent(categories.join(','))}` : '';
      return this._req('GET', `/api/markets${q}`);
    }

    async getCandles(symbol, interval = '15m', bars = 240) {
      if (this.mode === 'sandbox') {
        return { symbol, interval, candles: this.sandbox.getSyntheticCandles(symbol, interval, bars) };
      }
      return this._req(
        'GET',
        `/api/candles?symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(interval)}&bars=${encodeURIComponent(bars)}`
      );
    }

    async getOrderBook(symbol) {
      if (this.mode === 'sandbox') return this.sandbox.getSyntheticOrderBook(symbol);
      return this._req('GET', `/api/orderbook?symbol=${encodeURIComponent(symbol)}`);
    }

    async listGames() {
      if (this.mode === 'sandbox') return { games: this.sandbox.state.games };
      return this._req('GET', '/api/games');
    }

    async createGame(payload) {
      if (this.mode === 'sandbox') return this.sandbox.createGame(payload);
      return this._req('POST', '/api/games', payload);
    }

    async deleteGame(gameId) {
      if (this.mode === 'sandbox') return this.sandbox.deleteGame(gameId);
      return this._req('DELETE', `/api/games/${encodeURIComponent(gameId)}/host`);
    }

    async joinGame(payload) {
      if (this.mode === 'sandbox') {
        const cleanCode = String(payload?.joinCode || '').trim().toUpperCase();
        const found = payload?.gameId
          ? this.sandbox.state.games.find((g) => g.id === payload.gameId)
          : this.sandbox.state.games.find((g) => String(g.joinCode || '').toUpperCase() === cleanCode);
        if (!found) {
          throw new Error('Competition code not found in local Sandbox. Connect a classroom server in Settings to join a live class game.');
        }
        return { game: found };
      }
      return this._req('POST', '/api/games/join', payload);
    }

    async getPortfolio(gameId) {
      if (this.mode === 'sandbox') return this.sandbox.getPortfolio(gameId);
      return this._req('GET', `/api/games/${encodeURIComponent(gameId)}/portfolio`);
    }

    async placeOrder(gameId, payload) {
      if (this.mode === 'sandbox') return this.sandbox.placeOrder(gameId, payload);
      return this._req('POST', `/api/games/${encodeURIComponent(gameId)}/orders`, payload);
    }

    async cancelOrder(gameId, orderId) {
      if (this.mode === 'sandbox') return this.sandbox.cancelOrder(gameId, orderId);
      return this._req('DELETE', `/api/games/${encodeURIComponent(gameId)}/orders/${encodeURIComponent(orderId)}`);
    }

    async closePosition(gameId, posId, ratio = 1) {
      if (this.mode === 'sandbox') return this.sandbox.closePosition(gameId, posId, ratio);
      return this._req('POST', `/api/games/${encodeURIComponent(gameId)}/positions/${encodeURIComponent(posId)}/close`, { ratio });
    }

    async updatePositionRisk(gameId, posId, payload) {
      if (this.mode === 'sandbox') return this.sandbox.updatePositionRisk(gameId, posId, payload);
      return this._req('PATCH', `/api/games/${encodeURIComponent(gameId)}/positions/${encodeURIComponent(posId)}/risk`, payload);
    }

    async resetMyAccount(gameId) {
      if (this.mode === 'sandbox') return this.sandbox.resetAccount(gameId);
      return this._req('POST', `/api/games/${encodeURIComponent(gameId)}/reset`);
    }

    async getLeaderboard(gameId, sort = 'return') {
      if (this.mode === 'sandbox') return this.sandbox.getLeaderboard(gameId, sort);
      return this._req('GET', `/api/games/${encodeURIComponent(gameId)}/leaderboard?sort=${encodeURIComponent(sort)}`);
    }

    async getHostOverview(gameId) {
      if (this.mode === 'sandbox') {
        const lb = this.sandbox.getLeaderboard(gameId);
        return { game: lb.game, leaderboard: lb.leaderboard, recentTrades: this.sandbox.state.accounts[gameId]?.trades || [] };
      }
      return this._req('GET', `/api/games/${encodeURIComponent(gameId)}/host/overview`);
    }

    async setHostGameStatus(gameId, status) {
      if (this.mode === 'sandbox') return this.sandbox.setGameStatus(gameId, status);
      return this._req('PATCH', `/api/games/${encodeURIComponent(gameId)}/host/status`, { status });
    }

    async hostResetParticipant(gameId, participantId) {
      if (this.mode === 'sandbox') {
        if (participantId && participantId !== 'prt_sandbox') {
          throw new Error('Sample practice opponents cannot be reset individually.');
        }
        return this.sandbox.resetAccount(gameId);
      }
      return this._req('POST', `/api/games/${encodeURIComponent(gameId)}/host/reset-participant`, { participantId });
    }

    async downloadCsv(gameId, joinCode, kind = 'standings') {
      let csvText = '';
      if (this.mode === 'sandbox') {
        csvText = this.sandbox.buildCsv(gameId, kind);
      } else {
        const path = kind === 'trades' ? 'host/trades.csv' : 'host/export.csv';
        const resp = await fetch(`${this.baseUrl}/api/games/${encodeURIComponent(gameId)}/${path}`, {
          headers: this.token ? { Authorization: `Bearer ${this.token}` } : {},
        });
        if (resp.status === 401 && this.token) {
          this.setToken('');
          try { this.onUnauthorized?.(); } catch (_) {}
        }
        if (!resp.ok) {
          let errMsg = `CSV export failed (HTTP ${resp.status}).`;
          try {
            const j = await resp.json();
            if (j?.error) errMsg = j.error;
          } catch (_) {}
          throw new Error(errMsg);
        }
        csvText = await resp.text();
      }
      const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `marketarena-${joinCode || 'game'}-${kind}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }

  global.MarketArenaApi = ArenaApi;
})(window);
