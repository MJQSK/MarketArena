'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { URL } = require('node:url');

const { createDatabase } = require('./db');
const {
  registerUser,
  loginUser,
  getUserByToken,
  deleteSession,
  cleanupExpiredSessions,
  deleteUserAccount,
} = require('./auth');
const { MarketRelay } = require('./marketRelay');
const engine = require('./engine');

const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');
const MAX_SSE_TOTAL = 500;
const MAX_SSE_PER_IP = Math.max(10, Number(process.env.MARKETARENA_MAX_SSE_PER_IP || 80));

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

const CSP_HEADER = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self' https:",
  "font-src 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
].join('; ');

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': CSP_HEADER,
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function resolveCorsOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return null;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) return origin;
  if (origin === 'https://mjqsk.github.io') return origin;
  const host = req.headers.host;
  if (host && (origin === `https://${host}` || origin === `http://${host}`)) return origin;
  const arenaDomain = (process.env.ARENA_DOMAIN || '').trim().toLowerCase();
  if (arenaDomain && origin.toLowerCase() === `https://${arenaDomain}`) return origin;
  const extra = String(process.env.MARKETARENA_ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (extra.includes(origin)) return origin;
  return null;
}

function corsHeadersFor(req) {
  const allowed = resolveCorsOrigin(req);
  if (!allowed) return {};
  return {
    'Access-Control-Allow-Origin': allowed,
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  };
}

function seedInitialDataIfEmpty(db, marketRelay, { seedDemoStudents = true } = {}) {
  const userCount = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
  if (userCount > 0) {
    if (process.env.MARKETARENA_HOST_PASSWORD && process.env.MARKETARENA_SYNC_HOST_PASSWORD === 'true') {
      const syncPw = String(process.env.MARKETARENA_HOST_PASSWORD);
      if (syncPw.length < 8 || syncPw.length > 128) {
        throw new Error('MARKETARENA_HOST_PASSWORD must be 8-128 characters when MARKETARENA_SYNC_HOST_PASSWORD=true.');
      }
      const { hashPassword } = require('./auth');
      const teacher = db.prepare("SELECT id FROM users WHERE username = 'teacher'").get();
      if (teacher) {
        db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
          hashPassword(syncPw),
          teacher.id
        );
        db.prepare('DELETE FROM sessions WHERE user_id = ?').run(teacher.id);
        console.log('MarketArena: synchronized teacher host password from MARKETARENA_HOST_PASSWORD.');
      }
    }
    return;
  }

  const isProd = process.env.NODE_ENV === 'production';
  const hostPassword = process.env.MARKETARENA_HOST_PASSWORD || (isProd ? '' : 'arena2026');
  if (isProd && (hostPassword.length < 8 || hostPassword.length > 128)) {
    throw new Error('MARKETARENA_HOST_PASSWORD (8-128 characters) is required in production.');
  }

  const host = registerUser(
    db,
    {
      username: 'teacher',
      displayName: 'Club Advisor',
      role: 'host',
      password: hostPassword,
    },
    { allowHostRole: true }
  ).user;

  if (!seedDemoStudents) return;

  const s1 = registerUser(db, { username: 'alex_chen', displayName: 'Alex C.', role: 'student', password: 'demo1234' }).user;
  const s2 = registerUser(db, { username: 'maya_lin', displayName: 'Maya L.', role: 'student', password: 'demo1234' }).user;
  const s3 = registerUser(db, { username: 'leo_wong', displayName: 'Leo W.', role: 'student', password: 'demo1234' }).user;

  const now = Date.now();
  const game = engine.createGame(
    db,
    host.id,
    {
      name: 'Investment Club 24/7 Equity Challenge',
      description: 'Educational paper trading competition with virtual funds only. Trade 24/7 global & Asian equities, indices, and commodities.',
      joinCode: 'ARENA1',
      visibility: 'public',
      startAt: now - 3600_000,
      endAt: now + 30 * 24 * 3600_000,
      startingCash: 100000,
      marginEnabled: true,
      marginMode: 'isolated',
      maxLeverage: 5,
      allowShorting: true,
      allowLimitOrders: true,
      feeBps: 5,
      fundingEnabled: true,
      maxPositionPct: 50,
      allowedCategories: ['stock', 'index', 'macro'],
      rationaleMode: 'optional',
      portfolioVisibility: 'hidden',
      allowReset: false,
      joinAsPlayer: false,
    },
    marketRelay
  );

  engine.joinGame(db, s1.id, { gameId: game.id, teamName: 'Alpha Desk' }, marketRelay);
  engine.joinGame(db, s2.id, { gameId: game.id, teamName: 'Pacific Value' }, marketRelay);
  engine.joinGame(db, s3.id, { gameId: game.id, teamName: 'Macro Pulse' }, marketRelay);

  try {
    engine.placeOrder(db, s1.id, game.id, {
      ticker: 'NVDA', side: 'long', orderType: 'market', marginUsd: 18000, leverage: 3,
      rationale: 'AI datacenter revenue growth and margin expansion thesis',
    }, marketRelay);
    engine.placeOrder(db, s2.id, game.id, {
      ticker: 'BABA', side: 'long', orderType: 'market', marginUsd: 15000, leverage: 2,
      rationale: 'Cloud & AI re-rating on attractive valuation multiple',
    }, marketRelay);
    engine.placeOrder(db, s3.id, game.id, {
      ticker: 'SP500', side: 'long', orderType: 'market', marginUsd: 20000, leverage: 2,
      rationale: 'Broad index core position with moderate 2x margin',
    }, marketRelay);
  } catch (_) {}
}

function readJsonBody(req, maxBytes = 256_000) {
  return new Promise((resolve, reject) => {
    let total = 0;
    let settled = false;
    const chunks = [];
    const done = (fn, val) => {
      if (settled) return;
      settled = true;
      fn(val);
    };
    req.on('data', (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        req.pause();
        return done(reject, new HttpError(413, 'Request payload too large.'));
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      if (chunks.length === 0) return done(resolve, {});
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return done(reject, new HttpError(400, 'Request body must be a JSON object.'));
        }
        return done(resolve, parsed);
      } catch (_) {
        return done(reject, new HttpError(400, 'Invalid JSON body.'));
      }
    });
    req.on('error', (err) => done(reject, err));
    req.on('close', () => {
      if (!req.complete) done(reject, new HttpError(400, 'Request aborted.'));
    });
  });
}

function sendJson(req, res, status, data) {
  if (res.headersSent) return;
  const body = JSON.stringify(data);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    ...corsHeadersFor(req),
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function sendCsv(req, res, filename, csv) {
  if (res.headersSent) return;
  const safeName = String(filename || 'export.csv').replace(/[^A-Za-z0-9._-]/g, '_');
  res.writeHead(200, {
    ...SECURITY_HEADERS,
    ...corsHeadersFor(req),
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${safeName}"`,
    'Cache-Control': 'no-store',
  });
  res.end(csv);
}

function extractToken(req) {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) return authHeader.slice(7).trim();
  return null;
}

function extractClientIp(req) {
  const remote = String(req.socket?.remoteAddress || 'local');
  const isLocalProxy = /^(::1|(::ffff:)?(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.))/.test(remote);
  if (isLocalProxy && req.headers['x-forwarded-for']) {
    const parts = String(req.headers['x-forwarded-for']).split(',').map((s) => s.trim()).filter(Boolean);
    if (parts.length > 0) return parts[parts.length - 1];
  }
  return remote;
}

function createRateLimiter(limit = 40, windowMs = 15 * 60_000, maxKeys = 10_000) {
  const hits = new Map();
  let lastPrune = Date.now();
  return (key) => {
    const now = Date.now();
    if (now - lastPrune > 60_000 || hits.size > maxKeys) {
      for (const [k, rec] of hits.entries()) {
        if (now > rec.resetAt) hits.delete(k);
      }
      while (hits.size >= maxKeys) {
        const oldest = hits.keys().next().value;
        hits.delete(oldest);
      }
      lastPrune = now;
    }
    const rec = hits.get(key);
    if (!rec || now > rec.resetAt) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return true;
    }
    rec.count++;
    return rec.count <= limit;
  };
}

function createAppServer(options = {}) {
  const db = options.db || createDatabase(options.dbPath);
  const marketRelay = options.marketRelay || new MarketRelay({ enableNetwork: options.enableNetwork !== false });
  const isProd = process.env.NODE_ENV === 'production';
  const seedDemoStudents =
    options.seedDemo !== undefined
      ? Boolean(options.seedDemo)
      : !isProd || process.env.MARKETARENA_SEED_DEMO === 'true';

  const checkAuthRate = createRateLimiter(60, 15 * 60_000);
  const checkJoinRate = createRateLimiter(30, 15 * 60_000);
  const checkGameCreateRate = createRateLimiter(15, 60 * 60_000);
  const checkOrderRate = createRateLimiter(120, 60_000);
  const checkFeedRate = createRateLimiter(240, 60_000);
  const checkTicketRate = createRateLimiter(60, 60_000);

  // Short-lived single-use SSE tickets (avoids placing 30-day session tokens in URLs)
  const streamTickets = new Map(); // ticket -> { userId, expiresAt }
  const sseClients = new Set(); // { res, ip, userId, cleanup }
  const sseCountByIp = new Map();

  function issueStreamTicket(userId) {
    const now = Date.now();
    if (streamTickets.size > 500) {
      for (const [k, v] of streamTickets.entries()) {
        if (v.expiresAt <= now) streamTickets.delete(k);
      }
      while (streamTickets.size >= 2000) {
        const oldest = streamTickets.keys().next().value;
        streamTickets.delete(oldest);
      }
    }
    const ticket = crypto.randomBytes(18).toString('base64url');
    streamTickets.set(ticket, { userId, expiresAt: now + 30_000 });
    return ticket;
  }

  function disconnectUserSse(userId) {
    if (!userId) return;
    for (const c of Array.from(sseClients)) {
      if (c.userId === userId) c.cleanup();
    }
  }

  function consumeStreamTicket(ticket) {
    if (!ticket) return null;
    const rec = streamTickets.get(ticket);
    if (!rec) return null;
    streamTickets.delete(ticket);
    return rec.expiresAt > Date.now() ? rec.userId : null;
  }

  function userCanSeeGame(userId, gameId) {
    if (!userId || !gameId) return false;
    const g = db.prepare('SELECT creator_id FROM games WHERE id = ?').get(gameId);
    if (!g) return false;
    if (g.creator_id === userId) return true;
    return Boolean(db.prepare('SELECT 1 FROM participants WHERE game_id = ? AND user_id = ?').get(gameId, userId));
  }

  function sanitizeEngineEventsForUser(userId, events) {
    const gameCache = new Map();
    const partCache = new Map();
    const out = [];
    for (const ev of events) {
      if (!ev || !ev.gameId) continue;
      let g = gameCache.get(ev.gameId);
      if (g === undefined) {
        g = db.prepare('SELECT creator_id, portfolio_visibility FROM games WHERE id = ?').get(ev.gameId) || null;
        gameCache.set(ev.gameId, g);
      }
      if (!g) continue;
      let myPartId = partCache.get(ev.gameId);
      if (myPartId === undefined) {
        const p = db.prepare('SELECT id FROM participants WHERE game_id = ? AND user_id = ?').get(ev.gameId, userId);
        myPartId = p ? p.id : null;
        partCache.set(ev.gameId, myPartId);
      }
      const isHost = g.creator_id === userId;
      if (!isHost && !myPartId) continue;
      const canSeeDetails = isHost || g.portfolio_visibility === 'visible' || (ev.participantId && ev.participantId === myPartId);
      if (canSeeDetails) {
        out.push(ev);
      } else {
        out.push({ type: 'game_update', gameId: ev.gameId });
      }
    }
    return out;
  }

  function broadcastSse(eventName, payload, { gameId = null, events = null } = {}) {
    for (const client of sseClients) {
      try {
        if (client.res.writableLength > 65_536) {
          client.cleanup();
          continue;
        }
        if (eventName === 'market') {
          client.res.write(`event: market\ndata: ${JSON.stringify(payload)}\n\n`);
          continue;
        }
        if (!client.userId) continue;
        if (gameId) {
          if (!userCanSeeGame(client.userId, gameId)) continue;
          client.res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
          continue;
        }
        if (Array.isArray(events)) {
          const scoped = sanitizeEngineEventsForUser(client.userId, events);
          if (scoped.length === 0) continue;
          client.res.write(`event: ${eventName}\ndata: ${JSON.stringify({ events: scoped, ts: payload.ts })}\n\n`);
          continue;
        }
        client.res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
      } catch (_) {
        client.cleanup();
      }
    }
  }

  marketRelay.onTick((ev) => broadcastSse('market', ev));

  const riskTimer = setInterval(() => {
    try {
      const events = engine.evaluatePendingOrdersAndRisk(db, marketRelay);
      if (events.length > 0) broadcastSse('engine', { ts: Date.now() }, { events });
    } catch (err) {
      console.error('[riskTimer]', err);
    }
  }, 2000);
  if (riskTimer.unref) riskTimer.unref();

  const snapTimer = setInterval(() => {
    try {
      engine.recordAllSnapshots(db, marketRelay);
    } catch (err) {
      console.error('[snapTimer]', err);
    }
  }, 5 * 60_000);
  if (snapTimer.unref) snapTimer.unref();

  function getLastFundingHour() {
    const row = db.prepare("SELECT value FROM server_meta WHERE key = 'last_funding_hour'").get();
    if (row && Number.isFinite(Number(row.value))) return Number(row.value);
    const cur = Math.floor(Date.now() / 3600_000);
    db.prepare("INSERT OR REPLACE INTO server_meta (key, value) VALUES ('last_funding_hour', ?)").run(String(cur));
    return cur;
  }

  let lastFundingHour = getLastFundingHour();
  const fundingTimer = setInterval(() => {
    const curHour = Math.floor(Date.now() / 3600_000);
    if (curHour > lastFundingHour) {
      try {
        const applied = engine.applyHourlyFunding(db, marketRelay);
        lastFundingHour = curHour;
        db.prepare("INSERT OR REPLACE INTO server_meta (key, value) VALUES ('last_funding_hour', ?)").run(String(curHour));
        if (applied > 0) broadcastSse('funding', { applied, ts: Date.now() });
      } catch (err) {
        console.error('[fundingTimer]', err);
      }
    }
    try {
      cleanupExpiredSessions(db);
    } catch (err) {
      console.error('[sessionCleanup]', err);
    }
  }, 60_000);
  if (fundingTimer.unref) fundingTimer.unref();

  const server = http.createServer(async (req, res) => {
    try {
      let urlObj;
      try {
        urlObj = new URL(req.url || '/', 'http://localhost');
      } catch (_) {
        return sendJson(req, res, 400, { error: 'Malformed request URL.' });
      }
      const pathname = urlObj.pathname;
      const clientIp = extractClientIp(req);

      if (req.method === 'OPTIONS') {
        res.writeHead(204, { ...SECURITY_HEADERS, ...corsHeadersFor(req) });
        res.end();
        return;
      }

      if (req.method === 'GET' && pathname === '/api/stream') {
        const ipCount = sseCountByIp.get(clientIp) || 0;
        if (sseClients.size >= MAX_SSE_TOTAL || ipCount >= MAX_SSE_PER_IP) {
          return sendJson(req, res, 429, { error: 'Too many active live streams.' });
        }
        const hasTicketParam = urlObj.searchParams.has('ticket');
        const ticket = urlObj.searchParams.get('ticket');
        const sseUserId = hasTicketParam ? consumeStreamTicket(ticket) : null;
        if (hasTicketParam && !sseUserId) {
          return sendJson(req, res, 401, { error: 'Stream ticket expired or invalid.' });
        }
        if (typeof res.setTimeout === 'function') res.setTimeout(0);
        res.writeHead(200, {
          ...SECURITY_HEADERS,
          ...corsHeadersFor(req),
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
        });
        res.write(`event: hello\ndata: ${JSON.stringify({ mode: marketRelay.mode, authed: Boolean(sseUserId), ts: Date.now() })}\n\n`);

        let cleaned = false;
        const keepAlive = setInterval(() => {
          try { res.write(': ping\n\n'); } catch (_) { cleanup(); }
        }, 20_000);
        if (keepAlive.unref) keepAlive.unref();

        const client = { res, ip: clientIp, userId: sseUserId, cleanup };
        function cleanup() {
          if (cleaned) return;
          cleaned = true;
          clearInterval(keepAlive);
          sseClients.delete(client);
          const cur = (sseCountByIp.get(clientIp) || 1) - 1;
          if (cur <= 0) sseCountByIp.delete(clientIp);
          else sseCountByIp.set(clientIp, cur);
          try { if (!res.destroyed) res.end(); } catch (_) {}
        }

        sseClients.add(client);
        sseCountByIp.set(clientIp, ipCount + 1);
        req.on('close', cleanup);
        res.on('close', cleanup);
        res.on('error', cleanup);
        return;
      }

      if (pathname.startsWith('/api/')) {
        try {
          const token = extractToken(req);
          const currentUser = getUserByToken(db, token);

          if (req.method === 'GET' && pathname === '/api/health') {
            return sendJson(req, res, 200, {
              ok: true,
              app: 'MarketArena',
              complianceMode: 'school_no_crypto',
              demoMode: seedDemoStudents,
              marketMode: marketRelay.mode,
              wsConnected: marketRelay.wsConnected,
              feedStale: marketRelay.isFeedStale(),
              marketCount: marketRelay.primaryByTicker.size,
              ts: Date.now(),
            });
          }

          if (req.method === 'POST' && (pathname === '/api/auth/register' || pathname === '/api/auth/login')) {
            if (!checkAuthRate(clientIp)) {
              return sendJson(req, res, 429, { error: 'Too many authentication attempts. Please wait a few minutes.' });
            }
            const body = await readJsonBody(req);
            if (pathname === '/api/auth/register') {
              return sendJson(
                req,
                res,
                201,
                registerUser(db, {
                  username: body.username,
                  displayName: body.displayName,
                  password: body.password,
                  role: body.role,
                  hostInviteCode: body.hostInviteCode,
                })
              );
            }
            return sendJson(req, res, 200, loginUser(db, { username: body.username, password: body.password }));
          }

          if (req.method === 'POST' && pathname === '/api/auth/logout') {
            deleteSession(db, token);
            if (currentUser) disconnectUserSse(currentUser.id);
            return sendJson(req, res, 200, { ok: true });
          }

          if (req.method === 'GET' && pathname === '/api/auth/me') {
            if (!currentUser) return sendJson(req, res, 401, { error: 'Not signed in.' });
            return sendJson(req, res, 200, { user: currentUser });
          }

          if (req.method === 'DELETE' && pathname === '/api/auth/me') {
            if (!currentUser) return sendJson(req, res, 401, { error: 'Not signed in.' });
            deleteUserAccount(db, currentUser.id);
            disconnectUserSse(currentUser.id);
            return sendJson(req, res, 200, { ok: true });
          }

          if (req.method === 'POST' && pathname === '/api/stream-ticket') {
            if (!currentUser) return sendJson(req, res, 401, { error: 'Not signed in.' });
            if (!checkTicketRate(`${clientIp}:${currentUser.id}`)) {
              return sendJson(req, res, 429, { error: 'Too many stream reconnect requests.' });
            }
            return sendJson(req, res, 200, { ticket: issueStreamTicket(currentUser.id) });
          }

          if (req.method === 'GET' && pathname === '/api/markets') {
            const catsParam = urlObj.searchParams.get('categories');
            const categories = catsParam ? catsParam.split(',').filter(Boolean) : null;
            return sendJson(req, res, 200, {
              mode: marketRelay.mode,
              wsConnected: marketRelay.wsConnected,
              feedStale: marketRelay.isFeedStale(),
              lastUpdated: marketRelay.lastUpdated,
              markets: marketRelay.listMarkets({ primaryOnly: true, categories }),
            });
          }

          if (req.method === 'GET' && pathname === '/api/candles') {
            if (!checkFeedRate(clientIp)) {
              return sendJson(req, res, 429, { error: 'Too many chart data requests. Slow down slightly.' });
            }
            const symbol = urlObj.searchParams.get('symbol') || 'NVDA';
            const interval = urlObj.searchParams.get('interval') || '15m';
            const bars = Number(urlObj.searchParams.get('bars') || 240);
            const candles = await marketRelay.getCandles(symbol, interval, bars);
            if (!candles) return sendJson(req, res, 404, { error: 'Symbol not available in MarketArena allowlist.' });
            return sendJson(req, res, 200, { symbol, interval, candles });
          }

          if (req.method === 'GET' && pathname === '/api/orderbook') {
            if (!checkFeedRate(clientIp)) {
              return sendJson(req, res, 429, { error: 'Too many order book requests.' });
            }
            const symbol = urlObj.searchParams.get('symbol') || 'NVDA';
            const book = await marketRelay.getOrderBook(symbol);
            if (!book) return sendJson(req, res, 404, { error: 'Symbol not available in MarketArena allowlist.' });
            return sendJson(req, res, 200, book);
          }

          if (req.method === 'GET' && pathname === '/api/games') {
            const allGames = db
              .prepare(
                `SELECT g.*, u.display_name AS host_name, COUNT(p.id) AS participant_count
                 FROM games g
                 JOIN users u ON u.id = g.creator_id
                 LEFT JOIN participants p ON p.game_id = g.id
                 GROUP BY g.id
                 ORDER BY g.created_at DESC`
              )
              .all();
            const myJoinedIds = new Set();
            if (currentUser) {
              const pRows = db.prepare('SELECT game_id FROM participants WHERE user_id = ?').all(currentUser.id);
              for (const p of pRows) myJoinedIds.add(p.game_id);
            }
            const games = allGames
              .filter((g) => g.visibility === 'public' || (currentUser && (g.creator_id === currentUser.id || myJoinedIds.has(g.id))))
              .map((g) =>
                engine.formatGame(g, {
                  hostName: g.host_name,
                  participantCount: Number(g.participant_count || 0),
                  isJoined: myJoinedIds.has(g.id),
                  isHost: Boolean(currentUser && g.creator_id === currentUser.id),
                })
              );
            return sendJson(req, res, 200, { games });
          }

          if (!currentUser) {
            return sendJson(req, res, 401, { error: 'Please sign in to continue.' });
          }

          if (req.method === 'POST' && pathname === '/api/games') {
            if (!checkGameCreateRate(currentUser.id)) {
              return sendJson(req, res, 429, { error: 'Game creation rate limit reached. Try again later.' });
            }
            const body = await readJsonBody(req);
            if (body.visibility === 'public' && currentUser.role !== 'host') {
              return sendJson(req, res, 403, { error: 'Only Teacher / Host accounts can launch public competitions. Students can create private games.' });
            }
            const ownedCount = db.prepare('SELECT COUNT(*) AS c FROM games WHERE creator_id = ?').get(currentUser.id).c;
            const maxOwned = currentUser.role === 'host' ? 50 : 5;
            if (ownedCount >= maxOwned) {
              return sendJson(req, res, 400, { error: `Maximum of ${maxOwned} competitions per account reached.` });
            }
            const game = engine.createGame(db, currentUser.id, body, marketRelay);
            return sendJson(req, res, 201, { game });
          }

          if (req.method === 'POST' && pathname === '/api/games/join') {
            if (!checkJoinRate(`${clientIp}:${currentUser.id}`)) {
              return sendJson(req, res, 429, { error: 'Too many join attempts. Please wait a few minutes.' });
            }
            const body = await readJsonBody(req);
            const result = engine.joinGame(
              db,
              currentUser.id,
              { gameId: body.gameId, joinCode: body.joinCode, teamName: body.teamName },
              marketRelay
            );
            return sendJson(req, res, 200, result);
          }

          const gameMatch = pathname.match(/^\/api\/games\/([^/]+)(?:\/(.*))?$/);
          if (gameMatch) {
            const gameId = decodeURIComponent(gameMatch[1]);
            const sub = gameMatch[2] || '';
            const gameRow = db.prepare('SELECT g.*, u.display_name AS host_name FROM games g JOIN users u ON u.id = g.creator_id WHERE g.id = ?').get(gameId);
            if (!gameRow) return sendJson(req, res, 404, { error: 'Game not found.' });
            const isHost = gameRow.creator_id === currentUser.id;
            const myPart = db.prepare('SELECT * FROM participants WHERE game_id = ? AND user_id = ?').get(gameId, currentUser.id);

            if (gameRow.visibility === 'private' && !isHost && !myPart) {
              return sendJson(req, res, 403, { error: 'This is a private competition. Join with the class join code first.' });
            }

            if (req.method === 'GET' && sub === '') {
              const count = db.prepare('SELECT COUNT(*) AS c FROM participants WHERE game_id = ?').get(gameId).c;
              return sendJson(req, res, 200, {
                game: engine.formatGame(gameRow, { hostName: gameRow.host_name, participantCount: count, isJoined: Boolean(myPart), isHost }),
              });
            }

            if (req.method === 'GET' && sub === 'portfolio') {
              if (!myPart) return sendJson(req, res, 404, { error: 'You have not joined this game yet.' });
              const account = engine.computeAccountState(db, gameRow, myPart, marketRelay);
              const openOrders = db
                .prepare("SELECT * FROM orders WHERE participant_id = ? AND status = 'open' ORDER BY created_at DESC")
                .all(myPart.id);
              const trades = db
                .prepare('SELECT * FROM trades WHERE participant_id = ? ORDER BY created_at DESC LIMIT 120')
                .all(myPart.id);
              const allSnapshots = db
                .prepare('SELECT equity, cash_balance, unrealized_pnl, benchmark_px, recorded_at FROM equity_snapshots WHERE participant_id = ? ORDER BY recorded_at ASC, id ASC')
                .all(myPart.id);
              let snapshots = allSnapshots;
              if (allSnapshots.length > 600) {
                const sampled = [];
                const stride = (allSnapshots.length - 1) / 599;
                for (let i = 0; i < 600; i++) {
                  sampled.push(allSnapshots[Math.min(allSnapshots.length - 1, Math.round(i * stride))]);
                }
                snapshots = sampled;
              }
              const fundingLogs = db
                .prepare('SELECT * FROM funding_logs WHERE participant_id = ? ORDER BY applied_at DESC LIMIT 40')
                .all(myPart.id);
              return sendJson(req, res, 200, {
                game: engine.formatGame(gameRow, { hostName: gameRow.host_name, isJoined: true, isHost }),
                account,
                openOrders,
                trades,
                snapshots,
                fundingLogs,
              });
            }

            if (req.method === 'POST' && sub === 'orders') {
              if (!checkOrderRate(currentUser.id)) {
                return sendJson(req, res, 429, { error: 'Order rate limit reached. Please wait a few seconds.' });
              }
              const body = await readJsonBody(req);
              const result = engine.placeOrder(db, currentUser.id, gameId, body, marketRelay);
              broadcastSse('trade', { gameId, ts: Date.now() }, { gameId });
              return sendJson(req, res, 201, result);
            }

            const cancelMatch = sub.match(/^orders\/([^/]+)$/);
            if (req.method === 'DELETE' && cancelMatch) {
              return sendJson(req, res, 200, engine.cancelOrder(db, currentUser.id, gameId, decodeURIComponent(cancelMatch[1])));
            }

            const closePosMatch = sub.match(/^positions\/([^/]+)\/close$/);
            if (req.method === 'POST' && closePosMatch) {
              if (!checkOrderRate(currentUser.id)) {
                return sendJson(req, res, 429, { error: 'Order rate limit reached. Please wait a few seconds.' });
              }
              const body = await readJsonBody(req);
              const result = engine.closePosition(db, currentUser.id, gameId, decodeURIComponent(closePosMatch[1]), body.ratio ?? 1, marketRelay);
              broadcastSse('trade', { gameId, ts: Date.now() }, { gameId });
              return sendJson(req, res, 200, result);
            }

            const riskPosMatch = sub.match(/^positions\/([^/]+)\/risk$/);
            if (req.method === 'PATCH' && riskPosMatch) {
              const body = await readJsonBody(req);
              const pos = engine.updatePositionRisk(db, currentUser.id, gameId, decodeURIComponent(riskPosMatch[1]), body, marketRelay);
              return sendJson(req, res, 200, { position: pos });
            }

            if (req.method === 'POST' && sub === 'reset') {
              if (!myPart) return sendJson(req, res, 404, { error: 'Not a participant.' });
              const formatted = engine.formatGame(gameRow);
              if (!isHost && formatted.status !== 'active') {
                return sendJson(req, res, 403, { error: `Cannot reset account while competition is ${formatted.status}.` });
              }
              if (!gameRow.allow_reset && !isHost) {
                return sendJson(req, res, 403, { error: 'Account resets are disabled in this game.' });
              }
              return sendJson(req, res, 200, engine.resetParticipantAccount(db, gameId, myPart.id, marketRelay));
            }

            if (req.method === 'GET' && sub === 'leaderboard') {
              const sortBy = urlObj.searchParams.get('sort') || 'return';
              const formatted = engine.formatGame(gameRow, { hostName: gameRow.host_name, isJoined: Boolean(myPart), isHost });
              const leaderboard = engine.getLeaderboard(db, gameId, marketRelay, { sortBy, viewerId: currentUser.id });
              const benchNow =
                formatted.status === 'ended' && formatted.benchmarkEndPx
                  ? formatted.benchmarkEndPx
                  : marketRelay.getBenchmarkPrice(gameRow.benchmark_symbol || 'SP500');
              const benchReturnPct =
                gameRow.benchmark_start_px && benchNow
                  ? ((benchNow - gameRow.benchmark_start_px) / gameRow.benchmark_start_px) * 100
                  : null;
              return sendJson(req, res, 200, {
                game: formatted,
                benchmark: { symbol: gameRow.benchmark_symbol || 'SP500', startPx: gameRow.benchmark_start_px, currentPx: benchNow, returnPct: benchReturnPct },
                leaderboard,
              });
            }

            if (sub.startsWith('host')) {
              if (!isHost) return sendJson(req, res, 403, { error: 'Only the game host can access this endpoint.' });

              if (req.method === 'DELETE' && sub === 'host') {
                engine.deleteGame(db, gameId);
                return sendJson(req, res, 200, { ok: true });
              }

              if (req.method === 'GET' && sub === 'host/overview') {
                const leaderboard = engine.getLeaderboard(db, gameId, marketRelay, { sortBy: 'return', viewerId: currentUser.id });
                const recentTrades = db
                  .prepare(
                    `SELECT t.*, u.display_name, u.username, p.team_name
                     FROM trades t
                     JOIN participants p ON p.id = t.participant_id
                     JOIN users u ON u.id = p.user_id
                     WHERE t.game_id = ?
                     ORDER BY t.created_at DESC
                     LIMIT 100`
                  )
                  .all(gameId);
                return sendJson(req, res, 200, {
                  game: engine.formatGame(gameRow, { hostName: gameRow.host_name, isJoined: Boolean(myPart), isHost: true }),
                  leaderboard,
                  recentTrades,
                });
              }

              if (req.method === 'PATCH' && sub === 'host/status') {
                const body = await readJsonBody(req);
                if (!['active', 'paused', 'ended'].includes(body.status)) {
                  return sendJson(req, res, 400, { error: 'Status must be active, paused, or ended.' });
                }
                let updatedGame;
                if (body.status === 'ended') {
                  updatedGame = engine.freezeEndedGame(db, gameRow, marketRelay);
                } else {
                  if (Date.now() >= Number(gameRow.end_at)) {
                    return sendJson(req, res, 400, { error: 'Cannot reopen a competition whose scheduled end time has already passed.' });
                  }
                  db.prepare('UPDATE games SET status = ?, benchmark_end_px = NULL WHERE id = ?').run(body.status, gameId);
                  updatedGame = engine.formatGame(db.prepare('SELECT * FROM games WHERE id = ?').get(gameId));
                }
                return sendJson(req, res, 200, { game: updatedGame });
              }

              if (req.method === 'POST' && sub === 'host/reset-participant') {
                const body = await readJsonBody(req);
                if (typeof body.participantId !== 'string' || !body.participantId.trim()) {
                  return sendJson(req, res, 400, { error: 'participantId is required.' });
                }
                engine.resetParticipantAccount(db, gameId, body.participantId.trim(), marketRelay);
                return sendJson(req, res, 200, { ok: true });
              }

              if (req.method === 'GET' && sub === 'host/export.csv') {
                const csv = engine.exportGameCsv(db, gameId, marketRelay);
                return sendCsv(req, res, `marketarena-${gameRow.join_code}-standings.csv`, csv);
              }

              if (req.method === 'GET' && sub === 'host/trades.csv') {
                const csv = engine.exportTradesCsv(db, gameId);
                return sendCsv(req, res, `marketarena-${gameRow.join_code}-trades.csv`, csv);
              }
            }
          }

          return sendJson(req, res, 404, { error: 'API endpoint not found.' });
        } catch (err) {
          const isInternalErr =
            !(err instanceof HttpError) &&
            (err instanceof TypeError ||
              err instanceof RangeError ||
              err instanceof ReferenceError ||
              /^ERR_SQLITE/i.test(String(err?.code || '')) ||
              /SQLITE_/i.test(String(err?.message || '')));
          const status = err instanceof HttpError ? err.status : isInternalErr ? 500 : 400;
          if (status >= 500) console.error('[API 500]', err);
          return sendJson(req, res, status, { error: status >= 500 ? 'Internal server error.' : (err.message || 'Request failed.') });
        }
      }

      // Static frontend serving (GET / HEAD only, strict path containment, ETag revalidation)
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { ...SECURITY_HEADERS, Allow: 'GET, HEAD' });
        res.end('Method Not Allowed');
        return;
      }

      const reqPath = pathname === '/' ? '/index.html' : pathname;
      let decodedPath;
      try { decodedPath = decodeURIComponent(reqPath); } catch (_) {
        res.writeHead(400, SECURITY_HEADERS);
        res.end('Bad Request');
        return;
      }
      const normalized = path.posix.normalize(decodedPath).replace(/^(\.\.(\/|\\|$))+/, '');
      let fullPath = path.resolve(PUBLIC_DIR, '.' + (normalized.startsWith('/') ? normalized : '/' + normalized));
      if (fullPath !== PUBLIC_DIR && !fullPath.startsWith(PUBLIC_DIR + path.sep)) {
        res.writeHead(403, SECURITY_HEADERS);
        res.end('Forbidden');
        return;
      }

      let stat = null;
      try {
        stat = fs.statSync(fullPath);
        if (stat.isDirectory()) {
          fullPath = path.join(PUBLIC_DIR, 'index.html');
          stat = fs.statSync(fullPath);
        }
        const real = fs.realpathSync(fullPath);
        if (real !== PUBLIC_DIR && !real.startsWith(PUBLIC_DIR + path.sep)) {
          res.writeHead(403, SECURITY_HEADERS);
          res.end('Forbidden');
          return;
        }
      } catch (_) {
        fullPath = path.join(PUBLIC_DIR, 'index.html');
        stat = fs.statSync(fullPath);
      }

      const etag = `W/"${stat.size}-${Math.floor(stat.mtimeMs)}"`;
      if (req.headers['if-none-match'] === etag) {
        res.writeHead(304, { ...SECURITY_HEADERS, ETag: etag, 'Cache-Control': 'no-cache' });
        res.end();
        return;
      }

      const ext = path.extname(fullPath).toLowerCase();
      res.writeHead(200, {
        ...SECURITY_HEADERS,
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
        ETag: etag,
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      const stream = fs.createReadStream(fullPath);
      stream.on('error', () => {
        if (!res.headersSent) {
          res.writeHead(500, SECURITY_HEADERS);
          res.end('File read error');
        } else {
          res.destroy();
        }
      });
      stream.pipe(res);
    } catch (err) {
      console.error('[HTTP handler]', err);
      if (!res.headersSent) {
        res.writeHead(500, { ...SECURITY_HEADERS, ...corsHeadersFor(req), 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'Internal server error.' }));
      } else {
        res.destroy();
      }
    }
  });

  // Explicit timeouts against Slowloris & reverse-proxy keepalive mismatches
  server.headersTimeout = 15_000;
  server.requestTimeout = 30_000;
  server.keepAliveTimeout = 65_000;

  let drainDone = false;
  function beginDrain() {
    if (drainDone) return;
    drainDone = true;
    clearInterval(riskTimer);
    clearInterval(snapTimer);
    clearInterval(fundingTimer);
    for (const c of Array.from(sseClients)) c.cleanup();
    marketRelay.stop();
    if (typeof server.closeIdleConnections === 'function') server.closeIdleConnections();
  }

  let shutdownDone = false;
  function shutdown() {
    beginDrain();
    if (shutdownDone) return;
    shutdownDone = true;
    try {
      db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      db.close();
    } catch (_) {}
  }

  server.on('close', shutdown);

  async function init() {
    await marketRelay.start();
    seedInitialDataIfEmpty(db, marketRelay, { seedDemoStudents });
  }

  return { server, db, marketRelay, init, beginDrain, shutdown };
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3470);
  const host = process.env.HOST || '0.0.0.0';
  const app = createAppServer();
  const handleSignal = (sig) => {
    console.log(`MarketArena received ${sig}, shutting down cleanly...`);
    const forceTimer = setTimeout(() => {
      app.shutdown();
      process.exit(1);
    }, 8000);
    if (forceTimer.unref) forceTimer.unref();
    // Drain SSE/timers immediately so in-flight HTTP requests finish cleanly before DB closes
    app.beginDrain();
    app.server.close(() => {
      app.shutdown();
      process.exit(0);
    });
  };
  process.on('SIGTERM', () => handleSignal('SIGTERM'));
  process.on('SIGINT', () => handleSignal('SIGINT'));

  app.init()
    .then(() => {
      app.server.listen(port, host, () => {
        console.log(`MarketArena running at http://localhost:${port} (feed: ${app.marketRelay.mode}, ${app.marketRelay.primaryByTicker.size} vetted non-crypto symbols)`);
      });
    })
    .catch((err) => {
      console.error('MarketArena startup failed:', err);
      process.exit(1);
    });
}

module.exports = { createAppServer };
