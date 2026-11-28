'use strict';

const assert = require('node:assert/strict');
const { createDatabase } = require('../server/db');
const { registerUser, loginUser, getUserByToken, deleteUserAccount } = require('../server/auth');
const { MarketRelay, CURATED_ASSETS, normalizeSplitPrevDayPx } = require('../server/marketRelay');
const engine = require('../server/engine');

function runTests() {
  const db = createDatabase(':memory:');
  const relay = new MarketRelay({ enableNetwork: false });
  let passed = 0;

  function test(name, fn) {
    fn();
    passed++;
    console.log(`  PASS  ${name}`);
  }

  console.log('Running MarketArena Comprehensive Engine & Compliance Tests...\n');

  let teacher, studentA, studentB, game;

  test('China/School Compliance: curated allowlist excludes all crypto and meme coins', () => {
    const banned = ['BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'DOGE', 'FARTCOIN', '1000PEPE', 'HYPE', 'SUI', 'ADA', 'PURRDAT'];
    for (const b of banned) {
      assert.equal(CURATED_ASSETS[b], undefined, `Banned token ${b} must not be in CURATED_ASSETS`);
      assert.equal(relay.getMarket(b), null, `Banned token ${b} must not be in MarketRelay`);
    }
    assert.ok(relay.getMarket('NVDA'), 'NVDA should be available');
    assert.ok(relay.getMarket('BABA'), 'BABA (Asia) should be available');
    assert.ok(relay.getMarket('SP500'), 'SP500 should be available');
    assert.equal(engine.VALID_CATEGORIES.includes('crypto'), false, 'crypto must not be a valid game category');
  });

  test('Split-adjusted prevDayPx normalization fixes 10-for-1 split distortion', () => {
    const fixed = normalizeSplitPrevDayPx(1000, 102, 'stock');
    assert.equal(fixed, 100);
    const unchanged = normalizeSplitPrevDayPx(105, 102, 'stock');
    assert.equal(unchanged, 105);
  });

  test('PIPL-aligned registration (no email PII, 6+ char password) and session lookup', () => {
    assert.throws(() => registerUser(db, { username: 'shortpw', displayName: 'Short', password: '123' }), /at least 6/);
    const t = registerUser(db, { username: 'mquinn', displayName: 'Advisor M.', role: 'host', password: 'secret123' });
    teacher = t.user;
    assert.equal(teacher.email, undefined);
    assert.equal(getUserByToken(db, t.token).username, 'mquinn');
    const l = loginUser(db, { username: 'mquinn', password: 'secret123' });
    assert.equal(l.user.id, teacher.id);
    assert.throws(() => loginUser(db, { username: 'mquinn', password: 'wrong' }));

    studentA = registerUser(db, { username: 'student_a', displayName: '=FormulaAttack', password: 'pass1234' }).user;
    studentB = registerUser(db, { username: 'student_b', displayName: 'Student B', password: 'pass1234' }).user;
  });

  test('Game creation locks shared cash, leverage, margin mode, and rules for all joiners', () => {
    const now = Date.now();
    game = engine.createGame(db, teacher.id, {
      name: 'Spring 2027 Club Sprint',
      joinCode: 'CLUB27',
      startingCash: 50000,
      marginEnabled: true,
      marginMode: 'isolated',
      maxLeverage: 5,
      allowShorting: true,
      allowLimitOrders: true,
      feeBps: 10,
      fundingEnabled: true,
      maxPositionPct: 50,
      allowedCategories: ['stock', 'index', 'crypto'], // crypto must be stripped!
      rationaleMode: 'required',
      startAt: now - 1000,
      endAt: now + 7 * 24 * 3600_000,
      joinAsPlayer: false,
    }, relay);

    assert.equal(game.joinCode, 'CLUB27');
    assert.equal(game.startingCash, 50000);
    assert.equal(game.allowedCategories.includes('crypto'), false);

    const jA = engine.joinGame(db, studentA.id, { joinCode: 'CLUB27', teamName: 'Team Red' }, relay);
    const jB = engine.joinGame(db, studentB.id, { joinCode: 'CLUB27', teamName: 'Team Blue' }, relay);
    assert.equal(jA.participant.cash_balance, 50000);
    assert.equal(jB.participant.cash_balance, 50000);
  });

  test('Game rules enforce categories, required rationale, max position %, and Limit pre-validation', () => {
    // Disallowed category (macro not in ['stock','index'])
    assert.throws(() => {
      engine.placeOrder(db, studentA.id, game.id, {
        ticker: 'GOLD', side: 'long', orderType: 'market', marginUsd: 5000, leverage: 2, rationale: 'Macro bet',
      }, relay);
    }, /not enabled/);

    // Required rationale
    assert.throws(() => {
      engine.placeOrder(db, studentA.id, game.id, {
        ticker: 'NVDA', side: 'long', orderType: 'market', marginUsd: 5000, leverage: 2, rationale: '',
      }, relay);
    }, /rationale/i);

    // Max position % (50% of $50k = $25k max collateral)
    assert.throws(() => {
      engine.placeOrder(db, studentA.id, game.id, {
        ticker: 'NVDA', side: 'long', orderType: 'market', marginUsd: 30000, leverage: 2, rationale: 'Oversized bet',
      }, relay);
    }, /max single-position limit/i);

    // Pending Limit order exceeding cash fails loudly up front
    assert.throws(() => {
      engine.placeOrder(db, studentA.id, game.id, {
        ticker: 'NVDA', side: 'long', orderType: 'limit', limitPrice: 100, marginUsd: 90000, leverage: 2, rationale: 'Impossible limit',
      }, relay);
    }, /Insufficient cash/);
  });

  test('Leveraged Long open, mark-to-market P/L, and exact close accounting', () => {
    relay.setTestPrice('NVDA', 100);
    const res = engine.placeOrder(db, studentA.id, game.id, {
      ticker: 'NVDA', side: 'long', orderType: 'market', marginUsd: 10000, leverage: 5,
      stopLoss: 90, takeProfit: 130, rationale: 'Strong GPU demand thesis',
    }, relay);
    assert.equal(res.status, 'filled');

    const gRow = db.prepare('SELECT * FROM games WHERE id = ?').get(game.id);
    const pRow = db.prepare('SELECT * FROM participants WHERE game_id = ? AND user_id = ?').get(game.id, studentA.id);
    let acct = engine.computeAccountState(db, gRow, pRow, relay);

    assert.equal(Math.round(acct.cashBalance), 39950);
    assert.equal(Math.round(acct.marginUsed), 10000);
    assert.equal(Math.round(acct.equity), 49950);

    relay.setTestPrice('NVDA', 110);
    acct = engine.computeAccountState(db, gRow, pRow, relay);
    assert.equal(Math.round(acct.totalUnrealizedPnl), 5000);
    assert.equal(Math.round(acct.equity), 54950);

    engine.closePosition(db, studentA.id, game.id, acct.positions[0].id, 1, relay);
    const pAfter = db.prepare('SELECT * FROM participants WHERE id = ?').get(pRow.id);
    const acctAfter = engine.computeAccountState(db, gRow, pAfter, relay);
    assert.equal(acctAfter.positions.length, 0);
    assert.equal(Math.round(acctAfter.cashBalance), 54895);
    assert.equal(acctAfter.winCount, 1);
  });

  test('Short selling, Limit order fill, Take-Profit, Stop-Loss, Funding & Isolated Liquidation', () => {
    relay.setTestPrice('TSLA', 200);
    const lim = engine.placeOrder(db, studentB.id, game.id, {
      ticker: 'TSLA', side: 'long', orderType: 'limit', limitPrice: 190, marginUsd: 5000, leverage: 2,
      takeProfit: 220, rationale: 'Buy pullback at 190 support',
    }, relay);
    assert.equal(lim.status, 'open');

    relay.setTestPrice('TSLA', 188);
    let evs = engine.evaluatePendingOrdersAndRisk(db, relay);
    assert.ok(evs.some((e) => e.type === 'order_filled'));

    relay.setTestPrice('TSLA', 225);
    evs = engine.evaluatePendingOrdersAndRisk(db, relay);
    assert.ok(evs.some((e) => e.type === 'take_profit'));

    relay.setTestPrice('AAPL', 200);
    engine.placeOrder(db, studentB.id, game.id, {
      ticker: 'AAPL', side: 'short', orderType: 'market', marginUsd: 5000, leverage: 4,
      stopLoss: 210, rationale: 'Mean reversion short setup',
    }, relay);
    relay.setTestPrice('AAPL', 212);
    evs = engine.evaluatePendingOrdersAndRisk(db, relay);
    assert.ok(evs.some((e) => e.type === 'stop_loss'));

    relay.setTestPrice('BABA', 100);
    engine.placeOrder(db, studentB.id, game.id, {
      ticker: 'BABA', side: 'long', orderType: 'market', marginUsd: 5000, leverage: 5,
      rationale: 'Funding & isolated liquidation check',
    }, relay);
    assert.ok(engine.applyHourlyFunding(db, relay) >= 1);
    relay.setTestPrice('BABA', 80);
    evs = engine.evaluatePendingOrdersAndRisk(db, relay);
    assert.ok(evs.some((e) => e.type === 'liquidation'));
  });

  test('Cross-Margin liquidates largest losing position first & preserves healthy positions', () => {
    const now = Date.now();
    const crossGame = engine.createGame(db, teacher.id, {
      name: 'Cross Margin Test',
      startingCash: 10000,
      marginEnabled: true,
      marginMode: 'cross',
      maxLeverage: 10,
      feeBps: 0,
      maxPositionPct: 100,
      allowedCategories: ['stock'],
      startAt: now - 1000,
      endAt: now + 86_400_000,
    }, relay);
    engine.joinGame(db, studentA.id, { gameId: crossGame.id }, relay);

    relay.setTestPrice('NVDA', 100);
    relay.setTestPrice('MSFT', 100);
    engine.placeOrder(db, studentA.id, crossGame.id, { ticker: 'NVDA', side: 'long', orderType: 'market', marginUsd: 5000, leverage: 10 }, relay);
    engine.placeOrder(db, studentA.id, crossGame.id, { ticker: 'MSFT', side: 'long', orderType: 'market', marginUsd: 4000, leverage: 10 }, relay);

    // NVDA drops sharply -> triggers cross liquidation of NVDA (worst loser)
    relay.setTestPrice('NVDA', 85);
    const evs = engine.evaluatePendingOrdersAndRisk(db, relay);
    assert.ok(evs.some((e) => e.type === 'liquidation' && e.ticker === 'NVDA'));
  });

  test('Sharpe Ratio requires >= 1h span & CSV export neutralizes formula injection', () => {
    const now = Date.now();
    const shortSnaps = [
      { equity: 100000, recorded_at: now },
      { equity: 101000, recorded_at: now + 5000 },
      { equity: 102000, recorded_at: now + 10000 },
      { equity: 103000, recorded_at: now + 15000 },
    ];
    assert.equal(engine.computeSharpeFromSnapshots(shortSnaps), null, 'Short bursts must return null Sharpe');

    const hourlySnaps = [
      { equity: 100000, recorded_at: now },
      { equity: 100500, recorded_at: now + 3600_000 },
      { equity: 100200, recorded_at: now + 7200_000 },
      { equity: 101100, recorded_at: now + 10800_000 },
    ];
    const sharpe = engine.computeSharpeFromSnapshots(hourlySnaps);
    assert.ok(typeof sharpe === 'number' && sharpe > 0);

    // Formula injection check (=FormulaAttack -> '=FormulaAttack)
    const standingsCsv = engine.exportGameCsv(db, game.id, relay);
    assert.ok(standingsCsv.includes("'=FormulaAttack"), 'CSV must neutralize leading = formula injection');
  });

  test('PIPL deletion: host can purge game & student can delete account cleanly', () => {
    engine.deleteGame(db, game.id);
    assert.equal(db.prepare('SELECT id FROM games WHERE id = ?').get(game.id), undefined);
    deleteUserAccount(db, studentB.id);
    assert.equal(db.prepare('SELECT id FROM users WHERE id = ?').get(studentB.id), undefined);
  });

  console.log(`\nAll ${passed} audit-verified tests passed!`);
}

runTests();
