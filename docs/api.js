/* MarketArena Unified API Client (Live Node Backend + Automatic GitHub Pages Sandbox Fallback) */
(function (global) {
  const TOKEN_KEY = 'marketarena_token_v1';
  const SERVER_URL_KEY = 'marketarena_server_url_v1';

  class ArenaApi {
    constructor() {
      this.mode = 'detecting';
      this.sandbox = new global.MASandboxEngine();
      this.token = localStorage.getItem(TOKEN_KEY) || '';
      this.baseUrl = (localStorage.getItem(SERVER_URL_KEY) || global.MA_CONFIG?.API_BASE || '').replace(/\/+$/, '');
      this.sse = null;
    }

    setToken(tok) {
      this.token = tok || '';
      if (this.token) localStorage.setItem(TOKEN_KEY, this.token);
      else localStorage.removeItem(TOKEN_KEY);
    }

    setServerUrl(url) {
      const clean = String(url || '').trim().replace(/\/+$/, '');
      if (clean) localStorage.setItem(SERVER_URL_KEY, clean);
      else localStorage.removeItem(SERVER_URL_KEY);
      this.baseUrl = clean;
    }

    async detectMode() {
      const healthUrl = `${this.baseUrl}/api/health`;
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 2500);
        const resp = await fetch(healthUrl, { signal: ctrl.signal });
        clearTimeout(t);
        if (resp.ok) {
          const data = await resp.json();
          if (data && data.app === 'MarketArena') {
            this.mode = 'server';
            return { mode: 'server', health: data };
          }
        }
      } catch (_) {}
      this.mode = 'sandbox';
      await this.sandbox.refreshLiveMarkets();
      return { mode: 'sandbox', health: { marketMode: this.sandbox.mode } };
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
      if (!resp.ok) throw new Error(data.error || `HTTP ${resp.status}`);
      return data;
    }

    connectStream(handlers) {
      if (this.mode === 'sandbox') {
        this.sandbox.onTickCb = (ev) => handlers.onMarket?.(ev);
        return;
      }
      if (this.sse) {
        try { this.sse.close(); } catch (_) {}
      }
      const es = new EventSource(`${this.baseUrl}/api/stream`);
      this.sse = es;
      es.addEventListener('market', (e) => {
        try { handlers.onMarket?.(JSON.parse(e.data)); } catch (_) {}
      });
      es.addEventListener('trade', (e) => {
        try { handlers.onTrade?.(JSON.parse(e.data)); } catch (_) {}
      });
      es.addEventListener('engine', (e) => {
        try { handlers.onEngine?.(JSON.parse(e.data)); } catch (_) {}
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
      return res;
    }

    async login(payload) {
      const res = await this._req('POST', '/api/auth/login', payload);
      this.setToken(res.token);
      return res;
    }

    async logout() {
      if (this.mode === 'server' && this.token) {
        try { await this._req('POST', '/api/auth/logout'); } catch (_) {}
      }
      this.setToken('');
    }

    async deleteMyAccount() {
      if (this.mode === 'sandbox') {
        localStorage.removeItem('marketarena_sandbox_v2');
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

    async getCandles(symbol, interval = '15m') {
      if (this.mode === 'sandbox') {
        if (this.sandbox.mode === 'live' && global.HS?.fetchCandles) {
          try {
            const candles = await Promise.race([
              global.HS.fetchCandles(symbol, interval, Date.now(), 200, true),
              new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 3500)),
            ]);
            if (candles && candles.length > 0) return { symbol, interval, candles };
          } catch (_) {}
        }
        return { symbol, interval, candles: this.sandbox.getSyntheticCandles(symbol, interval) };
      }
      return this._req('GET', `/api/candles?symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(interval)}`);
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
      if (this.mode === 'sandbox') return { game: this.sandbox.state.games[0] };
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
      if (this.mode === 'sandbox') return this.sandbox.getLeaderboard(gameId);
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
      if (this.mode === 'sandbox') return this.sandbox.resetAccount(gameId);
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
        if (!resp.ok) throw new Error('CSV export failed.');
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
