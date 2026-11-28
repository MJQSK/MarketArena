'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { URL } = require('node:url');

const { createDatabase } = require('./db');
const { registerUser, loginUser, getUserByToken, deleteSession, deleteUserAccount } = require('./auth');
const { MarketRelay } = require('./marketRelay');
const engine = require('./engine');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');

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

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
};

function seedInitialDataIfEmpty(db, marketRelay) {
  const userCount = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
  if (userCount > 0) return;

  const host = registerUser(db, {
    username: 'teacher',
    displayName: 'Club Advisor',
    role: 'host',
    password: process.env.MARKETARENA_HOST_PASSWORD || 'arena2026',
  }).user;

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
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Request payload too large.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (_) {
        reject(new Error('Invalid JSON body.'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function sendCsv(res, filename, csv) {
  res.writeHead(200, {
    ...SECURITY_HEADERS,
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${filename}"`,
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'no-store',
  });
  res.end(csv);
}

function extractToken(req, urlObj) {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) return authHeader.slice(7).trim();
  const qToken = urlObj.searchParams.get('token');
  return qToken ? qToken.trim() : null;
}

function createRateLimiter(limit = 40, windowMs = 15 * 60_000) {
  const hits = new Map();
  return (ip) => {
    const now = Date.now();
    const rec = hits.get(ip);
    if (!rec || now > rec.resetAt) {
      hits.set(ip, { count: 1, resetAt: now + windowMs });
      return true;
    }
    rec.count++;
    return rec.count <= limit;
  };
}

function createAppServer(options = {}) {
  const db = options.db || createDatabase(options.dbPath);
  const marketRelay = options.marketRelay || new MarketRelay({ enableNetwork: options.enableNetwork !== false });
  const shouldSeed = options.seedDemo !== false;
  const checkAuthRate = createRateLimiter(60, 15 * 60_000);
  const sseClients = new Set();

  function broadcastSse(eventName, payload) {
    const line = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const res of sseClients) {
      try { res.write(line); } catch (_) { sseClients.delete(res); }
    }
  }

  marketRelay.onTick((ev) => broadcastSse('market', ev));

  const riskTimer = setInterval(() => {
    try {
      const events = engine.evaluatePendingOrdersAndRisk(db, marketRelay);
      if (events.length > 0) broadcastSse('engine', { events, ts: Date.now() });
    } catch (_) {}
  }, 2000);
  if (riskTimer.unref) riskTimer.unref();

  const snapTimer = setInterval(() => {
    try { engine.recordAllSnapshots(db, marketRelay); } catch (_) {}
  }, 5 * 60_000);
  if (snapTimer.unref) snapTimer.unref();

  let lastFundingHour = Math.floor(Date.now() / 3600_000);
  const fundingTimer = setInterval(() => {
    const curHour = Math.floor(Date.now() / 3600_000);
    if (curHour > lastFundingHour) {
      lastFundingHour = curHour;
      try {
        const applied = engine.applyHourlyFunding(db, marketRelay);
        if (applied > 0) broadcastSse('funding', { applied, ts: Date.now() });
      } catch (_) {}
    }
  }, 60_000);
  if (fundingTimer.unref) fundingTimer.unref();

  const server = http.createServer(async (req, res) => {
    const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = urlObj.pathname;

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
      });
      res.end();
      return;
    }

    if (req.method === 'GET' && pathname === '/api/stream') {
      res.writeHead(200, {
        ...SECURITY_HEADERS,
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'Access-Control-Allow-Origin': '*',
      });
      res.write(`event: hello\ndata: ${JSON.stringify({ mode: marketRelay.mode, ts: Date.now() })}\n\n`);
      sseClients.add(res);
      const keepAlive = setInterval(() => {
        try { res.write(': ping\n\n'); } catch (_) {}
      }, 20_000);
      req.on('close', () => {
        clearInterval(keepAlive);
        sseClients.delete(res);
      });
      return;
    }

    if (pathname.startsWith('/api/')) {
      try {
        const token = extractToken(req, urlObj);
        const currentUser = getUserByToken(db, token);
        const clientIp = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'local').split(',')[0].trim();

        if (req.method === 'GET' && pathname === '/api/health') {
          return sendJson(res, 200, {
            ok: true,
            app: 'MarketArena',
            complianceMode: 'school_no_crypto',
            marketMode: marketRelay.mode,
            wsConnected: marketRelay.wsConnected,
            marketCount: marketRelay.primaryByTicker.size,
            ts: Date.now(),
          });
        }

        if (req.method === 'POST' && (pathname === '/api/auth/register' || pathname === '/api/auth/login')) {
          if (!checkAuthRate(clientIp)) {
            return sendJson(res, 429, { error: 'Too many authentication attempts. Please wait a few minutes.' });
          }
          const body = await readJsonBody(req);
          if (pathname === '/api/auth/register') {
            return sendJson(res, 201, registerUser(db, body));
          }
          return sendJson(res, 200, loginUser(db, body));
        }

        if (req.method === 'POST' && pathname === '/api/auth/logout') {
          deleteSession(db, token);
          return sendJson(res, 200, { ok: true });
        }

        if (req.method === 'GET' && pathname === '/api/auth/me') {
          if (!currentUser) return sendJson(res, 401, { error: 'Not signed in.' });
          return sendJson(res, 200, { user: currentUser });
        }

        if (req.method === 'DELETE' && pathname === '/api/auth/me') {
          if (!currentUser) return sendJson(res, 401, { error: 'Not signed in.' });
          deleteUserAccount(db, currentUser.id);
          return sendJson(res, 200, { ok: true });
        }

        if (req.method === 'GET' && pathname === '/api/markets') {
          const catsParam = urlObj.searchParams.get('categories');
          const categories = catsParam ? catsParam.split(',').filter(Boolean) : null;
          return sendJson(res, 200, {
            mode: marketRelay.mode,
            wsConnected: marketRelay.wsConnected,
            lastUpdated: marketRelay.lastUpdated,
            markets: marketRelay.listMarkets({ primaryOnly: true, categories }),
          });
        }

        if (req.method === 'GET' && pathname === '/api/candles') {
          const symbol = urlObj.searchParams.get('symbol') || 'NVDA';
          const interval = urlObj.searchParams.get('interval') || '15m';
          const bars = Number(urlObj.searchParams.get('bars') || 240);
          const candles = await marketRelay.getCandles(symbol, interval, bars);
          return sendJson(res, 200, { symbol, interval, candles });
        }

        if (req.method === 'GET' && pathname === '/api/orderbook') {
          const symbol = urlObj.searchParams.get('symbol') || 'NVDA';
          const book = await marketRelay.getOrderBook(symbol);
          return sendJson(res, 200, book);
        }

        if (req.method === 'GET' && pathname === '/api/games') {
          const allGames = db.prepare('SELECT g.*, u.display_name AS host_name FROM games g JOIN users u ON u.id = g.creator_id ORDER BY g.created_at DESC').all();
          const myJoinedIds = new Set();
          if (currentUser) {
            const pRows = db.prepare('SELECT game_id FROM participants WHERE user_id = ?').all(currentUser.id);
            for (const p of pRows) myJoinedIds.add(p.game_id);
          }
          const games = allGames
            .filter((g) => g.visibility === 'public' || (currentUser && (g.creator_id === currentUser.id || myJoinedIds.has(g.id))))
            .map((g) => {
              const count = db.prepare('SELECT COUNT(*) AS c FROM participants WHERE game_id = ?').get(g.id).c;
              return engine.formatGame(g, {
                hostName: g.host_name,
                participantCount: count,
                isJoined: myJoinedIds.has(g.id),
                isHost: Boolean(currentUser && g.creator_id === currentUser.id),
              });
            });
          return sendJson(res, 200, { games });
        }

        if (!currentUser) {
          return sendJson(res, 401, { error: 'Please sign in to continue.' });
        }

        if (req.method === 'POST' && pathname === '/api/games') {
          const body = await readJsonBody(req);
          const game = engine.createGame(db, currentUser.id, body, marketRelay);
          return sendJson(res, 201, { game });
        }

        if (req.method === 'POST' && pathname === '/api/games/join') {
          const body = await readJsonBody(req);
          const result = engine.joinGame(db, currentUser.id, body, marketRelay);
          return sendJson(res, 200, result);
        }

        const gameMatch = pathname.match(/^\/api\/games\/([^/]+)(?:\/(.*))?$/);
        if (gameMatch) {
          const gameId = decodeURIComponent(gameMatch[1]);
          const sub = gameMatch[2] || '';
          const gameRow = db.prepare('SELECT g.*, u.display_name AS host_name FROM games g JOIN users u ON u.id = g.creator_id WHERE g.id = ?').get(gameId);
          if (!gameRow) return sendJson(res, 404, { error: 'Game not found.' });
          const isHost = gameRow.creator_id === currentUser.id;
          const myPart = db.prepare('SELECT * FROM participants WHERE game_id = ? AND user_id = ?').get(gameId, currentUser.id);

          // Enforce privacy on private games
          if (gameRow.visibility === 'private' && !isHost && !myPart) {
            return sendJson(res, 403, { error: 'This is a private competition. Join with the class join code first.' });
          }

          if (req.method === 'GET' && sub === '') {
            const count = db.prepare('SELECT COUNT(*) AS c FROM participants WHERE game_id = ?').get(gameId).c;
            return sendJson(res, 200, {
              game: engine.formatGame(gameRow, { hostName: gameRow.host_name, participantCount: count, isJoined: Boolean(myPart), isHost }),
            });
          }

          if (req.method === 'GET' && sub === 'portfolio') {
            if (!myPart) return sendJson(res, 404, { error: 'You have not joined this game yet.' });
            const account = engine.computeAccountState(db, gameRow, myPart, marketRelay);
            const openOrders = db
              .prepare("SELECT * FROM orders WHERE participant_id = ? AND status = 'open' ORDER BY created_at DESC")
              .all(myPart.id);
            const trades = db
              .prepare('SELECT * FROM trades WHERE participant_id = ? ORDER BY created_at DESC LIMIT 120')
              .all(myPart.id);
            const snapshots = db
              .prepare('SELECT equity, cash_balance, unrealized_pnl, benchmark_px, recorded_at FROM equity_snapshots WHERE participant_id = ? ORDER BY recorded_at ASC')
              .all(myPart.id);
            const fundingLogs = db
              .prepare('SELECT * FROM funding_logs WHERE participant_id = ? ORDER BY applied_at DESC LIMIT 40')
              .all(myPart.id);
            return sendJson(res, 200, {
              game: engine.formatGame(gameRow, { hostName: gameRow.host_name, isJoined: true, isHost }),
              account,
              openOrders,
              trades,
              snapshots,
              fundingLogs,
            });
          }

          if (req.method === 'POST' && sub === 'orders') {
            const body = await readJsonBody(req);
            const result = engine.placeOrder(db, currentUser.id, gameId, body, marketRelay);
            broadcastSse('trade', { gameId, ts: Date.now() });
            return sendJson(res, 201, result);
          }

          const cancelMatch = sub.match(/^orders\/([^/]+)$/);
          if (req.method === 'DELETE' && cancelMatch) {
            return sendJson(res, 200, engine.cancelOrder(db, currentUser.id, gameId, decodeURIComponent(cancelMatch[1])));
          }

          const closePosMatch = sub.match(/^positions\/([^/]+)\/close$/);
          if (req.method === 'POST' && closePosMatch) {
            const body = await readJsonBody(req);
            const result = engine.closePosition(db, currentUser.id, gameId, decodeURIComponent(closePosMatch[1]), body.ratio ?? 1, marketRelay);
            broadcastSse('trade', { gameId, ts: Date.now() });
            return sendJson(res, 200, result);
          }

          const riskPosMatch = sub.match(/^positions\/([^/]+)\/risk$/);
          if (req.method === 'PATCH' && riskPosMatch) {
            const body = await readJsonBody(req);
            const pos = engine.updatePositionRisk(db, currentUser.id, gameId, decodeURIComponent(riskPosMatch[1]), body, marketRelay);
            return sendJson(res, 200, { position: pos });
          }

          if (req.method === 'POST' && sub === 'reset') {
            if (!myPart) return sendJson(res, 404, { error: 'Not a participant.' });
            if (!gameRow.allow_reset && !isHost) {
              return sendJson(res, 403, { error: 'Account resets are disabled in this game.' });
            }
            return sendJson(res, 200, engine.resetParticipantAccount(db, gameId, myPart.id, marketRelay));
          }

          if (req.method === 'GET' && sub === 'leaderboard') {
            const sortBy = urlObj.searchParams.get('sort') || 'return';
            const leaderboard = engine.getLeaderboard(db, gameId, marketRelay, { sortBy, viewerId: currentUser.id });
            const benchNow = marketRelay.getBenchmarkPrice(gameRow.benchmark_symbol || 'SP500');
            const benchReturnPct =
              gameRow.benchmark_start_px && benchNow
                ? ((benchNow - gameRow.benchmark_start_px) / gameRow.benchmark_start_px) * 100
                : null;
            return sendJson(res, 200, {
              game: engine.formatGame(gameRow, { hostName: gameRow.host_name, isJoined: Boolean(myPart), isHost }),
              benchmark: { symbol: gameRow.benchmark_symbol || 'SP500', startPx: gameRow.benchmark_start_px, currentPx: benchNow, returnPct: benchReturnPct },
              leaderboard,
            });
          }

          if (sub.startsWith('host')) {
            if (!isHost) return sendJson(res, 403, { error: 'Only the game host can access this endpoint.' });

            if (req.method === 'DELETE' && sub === 'host') {
              engine.deleteGame(db, gameId);
              return sendJson(res, 200, { ok: true });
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
              return sendJson(res, 200, {
                game: engine.formatGame(gameRow, { hostName: gameRow.host_name, isJoined: Boolean(myPart), isHost: true }),
                leaderboard,
                recentTrades,
              });
            }

            if (req.method === 'PATCH' && sub === 'host/status') {
              const body = await readJsonBody(req);
              if (!['active', 'paused', 'ended'].includes(body.status)) {
                return sendJson(res, 400, { error: 'Status must be active, paused, or ended.' });
              }
              db.prepare('UPDATE games SET status = ? WHERE id = ?').run(body.status, gameId);
              if (body.status === 'ended') {
                db.prepare("UPDATE orders SET status = 'expired', updated_at = ? WHERE game_id = ? AND status = 'open'").run(Date.now(), gameId);
              }
              return sendJson(res, 200, { game: engine.formatGame(db.prepare('SELECT * FROM games WHERE id = ?').get(gameId)) });
            }

            if (req.method === 'POST' && sub === 'host/reset-participant') {
              const body = await readJsonBody(req);
              engine.resetParticipantAccount(db, gameId, body.participantId, marketRelay);
              return sendJson(res, 200, { ok: true });
            }

            if (req.method === 'GET' && sub === 'host/export.csv') {
              const csv = engine.exportGameCsv(db, gameId, marketRelay);
              return sendCsv(res, `marketarena-${gameRow.join_code}-standings.csv`, csv);
            }

            if (req.method === 'GET' && sub === 'host/trades.csv') {
              const csv = engine.exportTradesCsv(db, gameId);
              return sendCsv(res, `marketarena-${gameRow.join_code}-trades.csv`, csv);
            }
          }
        }

        return sendJson(res, 404, { error: 'API endpoint not found.' });
      } catch (err) {
        return sendJson(res, 400, { error: err.message || 'Request failed.' });
      }
    }

    // Static frontend serving
    let reqPath = pathname === '/' ? '/index.html' : pathname;
    const safePath = path.normalize(reqPath).replace(/^(\.\.[/\\])+/, '');
    let fullPath = path.join(PUBLIC_DIR, safePath);
    if (!fullPath.startsWith(PUBLIC_DIR)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    if (!fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
      fullPath = path.join(PUBLIC_DIR, 'index.html');
    }
    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, {
      ...SECURITY_HEADERS,
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300',
    });
    fs.createReadStream(fullPath).pipe(res);
  });

  server.on('close', () => {
    clearInterval(riskTimer);
    clearInterval(snapTimer);
    clearInterval(fundingTimer);
    marketRelay.stop();
  });

  async function init() {
    await marketRelay.start();
    if (shouldSeed) {
      seedInitialDataIfEmpty(db, marketRelay);
    }
  }

  return { server, db, marketRelay, init };
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3470);
  const host = process.env.HOST || '0.0.0.0';
  const app = createAppServer();
  app.init().then(() => {
    app.server.listen(port, host, () => {
      console.log(`MarketArena running at http://localhost:${port} (feed: ${app.marketRelay.mode}, ${app.marketRelay.primaryByTicker.size} vetted non-crypto symbols)`);
    });
  });
}

module.exports = { createAppServer };
