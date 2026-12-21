'use strict';

const assert = require('node:assert/strict');
const { createAppServer } = require('../server/index');

async function run() {
  const app = createAppServer({ dbPath: ':memory:', enableNetwork: true });
  await app.init();
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const port = app.server.address().port;
  const base = `http://127.0.0.1:${port}`;

  const req = async (method, urlPath, body, token) => {
    const resp = await fetch(base + urlPath, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await resp.text();
    let data;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: resp.status, ok: resp.ok, data, headers: resp.headers };
  };

  try {
    const health = await req('GET', '/api/health');
    assert.equal(health.ok, true);
    assert.equal(health.data.complianceMode, 'school_no_crypto');
    assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(health.headers.get('content-security-policy'), 'CSP header must be present');
    assert.ok(health.headers.get('permissions-policy'), 'Permissions-Policy header must be present');
    console.log(`  PASS  Health & Security Headers (mode=${health.data.marketMode}, curatedSymbols=${health.data.marketCount})`);

    // Security C2: Malformed Host header must not crash server
    const weirdHostResp = await fetch(base + '/api/health', { headers: { Host: 'bad:host:name:99999' } });
    assert.equal(weirdHostResp.status, 200, 'Malformed Host header must not crash server');

    // Security H2: Banned crypto symbols rejected on /api/candles and /api/orderbook
    const btcCandles = await req('GET', '/api/candles?symbol=BTC&interval=15m');
    assert.equal(btcCandles.status, 404, 'Unvetted crypto symbol BTC must return 404 on /api/candles');
    const btcBook = await req('GET', '/api/orderbook?symbol=BTC');
    assert.equal(btcBook.status, 404, 'Unvetted crypto symbol BTC must return 404 on /api/orderbook');
    console.log('  PASS  Security hardening (malformed Host resilience + 404 on unvetted crypto candles/book)');

    const mkts = await req('GET', '/api/markets');
    assert.ok(mkts.data.markets.length >= 20);
    // Verify ZERO crypto or meme coins in live feed
    const bad = mkts.data.markets.filter((m) => ['crypto'].includes(m.category) || ['BTC', 'ETH', 'SOL', 'DOGE', 'FARTCOIN', '1000PEPE'].includes(m.ticker));
    assert.equal(bad.length, 0, `Found banned tickers in live feed: ${bad.map((x) => x.ticker).join(',')}`);
    // Verify ZERO extreme split anomalies
    const splitAnom = mkts.data.markets.filter((m) => Math.abs(m.change24hPct) > 40);
    assert.equal(splitAnom.length, 0, `Split anomaly detected: ${splitAnom.map((x) => x.ticker + ':' + x.change24hPct).join(',')}`);
    console.log(`  PASS  Live Curated Non-Crypto Feed (${mkts.data.markets.length} vetted symbols, 0 banned, 0 split anomalies)`);

    const candles = await req('GET', '/api/candles?symbol=NVDA&interval=15m');
    assert.ok(Array.isArray(candles.data.candles) && candles.data.candles.length >= 20);
    const book = await req('GET', '/api/orderbook?symbol=NVDA');
    assert.ok(Array.isArray(book.data.bids) && book.data.bids.length > 0);
    console.log(`  PASS  Candles (${candles.data.candles.length} bars) & Order Book (${book.data.bids.length} levels)`);

    // Check private game isolation
    const login = await req('POST', '/api/auth/login', { username: 'teacher', password: 'arena2026' });
    assert.equal(login.ok, true);

    // Security M2: ?token= query-string auth must NOT be accepted; stream-ticket must work
    const qsAuth = await req('GET', `/api/auth/me?token=${encodeURIComponent(login.data.token)}`);
    assert.equal(qsAuth.status, 401, 'Query-string ?token= auth must be rejected with 401');
    const ticketRes = await req('POST', '/api/stream-ticket', {}, login.data.token);
    assert.equal(ticketRes.ok, true);
    assert.ok(typeof ticketRes.data.ticket === 'string' && ticketRes.data.ticket.length >= 20, 'Stream ticket must be issued');
    // Round-2 HIGH: Invalid/expired ?ticket= on /api/stream MUST return 401 (never silent 200 anon downgrade)
    const badStream = await req('GET', '/api/stream?ticket=expired_invalid_ticket');
    assert.equal(badStream.status, 401, 'Invalid or expired SSE ?ticket= must return 401');
    console.log('  PASS  Query-string token rejection & SSE ticket 401 guard');
    const privGame = await req('POST', '/api/games', {
      name: 'Private Class Cup',
      visibility: 'private',
      startingCash: 25000,
      maxLeverage: 3,
      marginEnabled: true,
      joinCode: 'PRIV27',
      allowedCategories: ['stock', 'index'],
    }, login.data.token);
    assert.equal(privGame.ok, true);

    const outsider = await req('POST', '/api/auth/register', {
      username: 'outsider_1', displayName: 'Outsider', password: 'password1',
    });
    const blocked = await req('GET', `/api/games/${privGame.data.game.id}/leaderboard`, null, outsider.data.token);
    assert.equal(blocked.status, 403, 'Non-member must not read private game leaderboard');
    // Round-2 CRITICAL: Mass-assignment internalCreatorJoin in /api/games/join MUST be rejected
    const privBypass = await req('POST', '/api/games/join', { gameId: privGame.data.game.id, internalCreatorJoin: true }, outsider.data.token);
    assert.equal(privBypass.ok, false, 'internalCreatorJoin mass-assignment must not bypass private join code');
    console.log('  PASS  Private game access control (403 for non-members + mass-assignment defense)');

    // Join & trade & verify CSV + Host delete + PIPL account delete
    await req('POST', '/api/games/join', { joinCode: 'PRIV27', teamName: 'Alpha' }, outsider.data.token);
    const ord = await req('POST', `/api/games/${privGame.data.game.id}/orders`, {
      ticker: 'NVDA', side: 'long', orderType: 'market', marginUsd: 5000, leverage: 3,
      rationale: 'Live E2E thesis',
    }, outsider.data.token);
    assert.equal(ord.ok, true);

    const csv = await req('GET', `/api/games/${privGame.data.game.id}/host/export.csv`, null, login.data.token);
    assert.ok(String(csv.data).includes('Outsider'));

    // Round-3: Host cannot reopen an expired game, and malformed participantId returns clean 400 (no SQLite error leak)
    const badReset = await req('POST', `/api/games/${privGame.data.game.id}/host/reset-participant`, { participantId: { bad: true } }, login.data.token);
    assert.equal(badReset.status, 400);
    assert.ok(!/SQLITE|TypeError/i.test(String(badReset.data?.error || '')), 'Malformed participantId must not leak SQLite/TypeError');
    const endedEarly = await req('PATCH', `/api/games/${privGame.data.game.id}/host/status`, { status: 'ended' }, login.data.token);
    assert.equal(endedEarly.ok, true);
    const resumed = await req('PATCH', `/api/games/${privGame.data.game.id}/host/status`, { status: 'active' }, login.data.token);
    assert.equal(resumed.ok, true);
    assert.equal(resumed.data.game.benchmarkEndPx, null, 'Resuming an early-ended game must clear stale benchmarkEndPx');
    app.db.prepare('UPDATE games SET end_at = ? WHERE id = ?').run(Date.now() - 10_000, privGame.data.game.id);
    const reopenExpired = await req('PATCH', `/api/games/${privGame.data.game.id}/host/status`, { status: 'active' }, login.data.token);
    assert.equal(reopenExpired.status, 400, 'Reopening a game whose scheduled end_at has passed must be rejected with 400');

    const delGame = await req('DELETE', `/api/games/${privGame.data.game.id}/host`, null, login.data.token);
    assert.equal(delGame.ok, true);
    const delUser = await req('DELETE', '/api/auth/me', null, outsider.data.token);
    assert.equal(delUser.ok, true);

    const terms = await req('GET', '/terms.html');
    const priv = await req('GET', '/privacy.html');
    assert.ok(String(terms.data).includes('中文合规与教学声明'));
    assert.ok(String(priv.data).includes('中文隐私与未成年人数据保护声明'));
    console.log('  PASS  End-to-end trade, CSV export, Host purge, PIPL account delete & bilingual legal pages');
  } finally {
    app.server.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
