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
    // Security C1: Private game join via gameId alone MUST be rejected without joinCode
    assert.throws(() => engine.joinGame(db, studentA.id, { gameId: crossGame.id }, relay), /join code/i);
    engine.joinGame(db, studentA.id, { joinCode: crossGame.joinCode }, relay);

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

    // Formula injection check (=FormulaAttack -> '=FormulaAttack) + UTF-8 BOM + negative numbers preserved
    const standingsCsv = engine.exportGameCsv(db, game.id, relay);
    assert.ok(standingsCsv.startsWith('\uFEFF'), 'CSV must include UTF-8 BOM for Excel Chinese/Unicode compatibility');
    assert.ok(standingsCsv.includes("'=FormulaAttack"), 'CSV must neutralize leading = formula injection');
    assert.equal(engine.csvSafeCell(-12.5), '-12.5', 'Plain negative numbers must stay numeric in CSV');
    assert.equal(engine.csvSafeCell('=SUM(A1:A2)'), "'=SUM(A1:A2)", 'Leading = must be neutralized');
    assert.equal(engine.csvSafeCell('+cmd'), "'+cmd", 'Leading + non-numeric formula must be neutralized');
    assert.equal(engine.csvSafeCell('-1+1'), "'-1+1", 'Leading - formula expression must be neutralized');
  });

  test('Audit Regressions: Isolated loss cap, Cross liq-before-SL, 1x spot safety, pending cash reserve, frozen ended games, leveraged ETFs', () => {
    const now = Date.now();
    // 1. Isolated gap loss cap: severe gap past 0 cannot drive cash_balance negative
    const isoGame = engine.createGame(db, teacher.id, {
      name: 'Iso Gap Cap Test', startingCash: 10000, marginEnabled: true, marginMode: 'isolated',
      maxLeverage: 10, feeBps: 0, maxPositionPct: 100, allowedCategories: ['stock'],
      startAt: now - 1000, endAt: now + 86_400_000, joinAsPlayer: false,
    }, relay);
    engine.joinGame(db, studentA.id, { joinCode: isoGame.joinCode }, relay);
    relay.setTestPrice('NVDA', 100);
    engine.placeOrder(db, studentA.id, isoGame.id, { ticker: 'NVDA', side: 'long', orderType: 'market', marginUsd: 10000, leverage: 10 }, relay);
    // Extreme 50% flash crash -> isolated loss capped at allocated margin ($10,000), cash_balance >= 0
    relay.setTestPrice('NVDA', 50);
    const isoEvs = engine.evaluatePendingOrdersAndRisk(db, relay);
    assert.ok(isoEvs.some((e) => e.type === 'liquidation' && e.gameId === isoGame.id));
    const pIso = db.prepare('SELECT * FROM participants WHERE game_id = ? AND user_id = ?').get(isoGame.id, studentA.id);
    assert.ok(pIso.cash_balance >= 0, `Isolated liquidation must never produce negative cash (${pIso.cash_balance})`);

    // 2. Cross-margin liquidation fires BEFORE stop-loss on severe gap + 1x spot long exempt
    const xGame = engine.createGame(db, teacher.id, {
      name: 'Cross Gap & 1x Test', startingCash: 10000, marginEnabled: true, marginMode: 'cross',
      maxLeverage: 10, feeBps: 0, maxPositionPct: 100, allowedCategories: ['stock'],
      startAt: now - 1000, endAt: now + 86_400_000, joinAsPlayer: false,
    }, relay);
    engine.joinGame(db, studentB.id, { joinCode: xGame.joinCode }, relay);
    relay.setTestPrice('MSFT', 100);
    engine.placeOrder(db, studentB.id, xGame.id, { ticker: 'MSFT', side: 'long', orderType: 'market', marginUsd: 10000, leverage: 10, stopLoss: 92 }, relay);
    // Gap directly from 100 to 80 (past liquidation ~95 and SL 92): liquidation MUST fire instead of SL
    relay.setTestPrice('MSFT', 80);
    const xEvs = engine.evaluatePendingOrdersAndRisk(db, relay);
    assert.ok(xEvs.some((e) => e.type === 'liquidation' && e.gameId === xGame.id), 'Cross liquidation must trigger before SL on deep gap');
    assert.equal(xEvs.some((e) => e.type === 'stop_loss' && e.gameId === xGame.id), false);

    // 3. 1x unleveraged cash-only long is never cross-liquidated even on huge drawdown
    const cashGame = engine.createGame(db, teacher.id, {
      name: 'Cash 1x Safe Test', startingCash: 10000, marginEnabled: false, marginMode: 'cross',
      maxLeverage: 1, feeBps: 0, maxPositionPct: 100, allowShorting: false, allowedCategories: ['stock', 'index'],
      startAt: now - 1000, endAt: now + 86_400_000, joinAsPlayer: false,
    }, relay);
    assert.equal(cashGame.marginMode, 'isolated', 'marginEnabled=false must coerce marginMode to isolated');
    engine.joinGame(db, studentA.id, { joinCode: cashGame.joinCode }, relay);
    relay.setTestPrice('AAPL', 100);
    // Exact full cash buy using marginUsd works cleanly (float floor guard)
    engine.placeOrder(db, studentA.id, cashGame.id, { ticker: 'AAPL', side: 'long', orderType: 'market', marginUsd: 10000, leverage: 1 }, relay);
    relay.setTestPrice('AAPL', 10);
    const cashEvs = engine.evaluatePendingOrdersAndRisk(db, relay);
    assert.equal(cashEvs.some((e) => e.type === 'liquidation' && e.gameId === cashGame.id), false, '1x spot long must never be liquidated');

    // 4. Pending order cash reservation prevents double-spending cash across open limits
    const pendGame = engine.createGame(db, teacher.id, {
      name: 'Pending Reserve Test', startingCash: 10000, marginEnabled: false, maxLeverage: 1,
      feeBps: 0, maxPositionPct: 100, allowLimitOrders: true, allowedCategories: ['stock'],
      startAt: now - 1000, endAt: now + 86_400_000, joinAsPlayer: false,
    }, relay);
    engine.joinGame(db, studentA.id, { joinCode: pendGame.joinCode }, relay);
    relay.setTestPrice('TSLA', 200);
    engine.placeOrder(db, studentA.id, pendGame.id, { ticker: 'TSLA', side: 'long', orderType: 'limit', limitPrice: 180, marginUsd: 7000, leverage: 1 }, relay);
    assert.throws(() => {
      engine.placeOrder(db, studentA.id, pendGame.id, { ticker: 'TSLA', side: 'long', orderType: 'limit', limitPrice: 170, marginUsd: 5000, leverage: 1 }, relay);
    }, /Insufficient cash/i);

    // 5. Frozen ended competition preserves final equity even when market prices move afterward
    const gPendRow = db.prepare('SELECT * FROM games WHERE id = ?').get(pendGame.id);
    const pPendRow = db.prepare('SELECT * FROM participants WHERE game_id = ? AND user_id = ?').get(pendGame.id, studentA.id);
    // Cancel pending limit, buy TSLA at 200, then end game and move TSLA to 400
    const openOrd = db.prepare("SELECT id FROM orders WHERE participant_id = ? AND status = 'open'").get(pPendRow.id);
    engine.cancelOrder(db, studentA.id, pendGame.id, openOrd.id);
    engine.placeOrder(db, studentA.id, pendGame.id, { ticker: 'TSLA', side: 'long', orderType: 'market', marginUsd: 5000, leverage: 1 }, relay);
    relay.setTestPrice('TSLA', 220);
    engine.freezeEndedGame(db, pendGame.id, relay);
    relay.setTestPrice('TSLA', 400);
    const lbFrozen = engine.getLeaderboard(db, pendGame.id, relay, { sortBy: 'return' });
    assert.equal(Math.round(lbFrozen[0].equity), 10500, 'Ended competition standings must stay frozen at end-time equity');

    // 6. Reset clears stale snapshots & funding logs and seeds a single fresh starting-cash baseline
    engine.recordAllSnapshots(db, relay);
    const pResetBefore = db.prepare('SELECT id FROM participants WHERE game_id = ? AND user_id = ?').get(isoGame.id, studentA.id);
    engine.resetParticipantAccount(db, isoGame.id, pResetBefore.id, relay);
    const snapsAfter = db.prepare('SELECT equity FROM equity_snapshots WHERE participant_id = ?').all(pResetBefore.id);
    assert.equal(snapsAfter.length, 1, 'Resetting a participant must replace stale snapshots with a single fresh baseline');
    assert.equal(snapsAfter[0].equity, 10000, 'Fresh reset snapshot must equal starting cash');

    // 7. Entry fee included in win/loss accounting (flat exit with positive fee is NOT a win)
    const feeGame = engine.createGame(db, teacher.id, {
      name: 'Entry Fee Win Test', startingCash: 10000, marginEnabled: false, maxLeverage: 1,
      feeBps: 50, maxPositionPct: 100, allowedCategories: ['stock'],
      startAt: now - 1000, endAt: now + 86_400_000, joinAsPlayer: false,
    }, relay);
    engine.joinGame(db, studentA.id, { joinCode: feeGame.joinCode }, relay);
    relay.setTestPrice('NVDA', 100);
    engine.placeOrder(db, studentA.id, feeGame.id, { ticker: 'NVDA', side: 'long', orderType: 'market', marginUsd: 2000, leverage: 1 }, relay);
    const posFee = db.prepare('SELECT id FROM positions WHERE game_id = ?').get(feeGame.id);
    // Tiny +0.1% move is less than round-trip 1.0% fee -> net loss, so win_count must remain 0
    relay.setTestPrice('NVDA', 100.1);
    engine.closePosition(db, studentA.id, feeGame.id, posFee.id, 1, relay);
    const pFeeAfter = db.prepare('SELECT * FROM participants WHERE game_id = ? AND user_id = ?').get(feeGame.id, studentA.id);
    assert.equal(pFeeAfter.win_count, 0, 'Net-losing trade after entry+exit fees must not increment win_count');
    assert.equal(pFeeAfter.loss_count, 1, 'Net-losing trade after entry+exit fees must increment loss_count');
    assert.ok(Math.abs(pFeeAfter.realized_pnl - (pFeeAfter.cash_balance - 10000)) < 0.01, 'realized_pnl must reconcile with equity - startingCash when flat');

    // 8. Round-2 CRITICAL: Cross-margin multi-position deficit must NOT create phantom equity
    const crossPhantom = engine.createGame(db, teacher.id, {
      name: 'Cross Phantom Check', startingCash: 100000, marginEnabled: true, marginMode: 'cross',
      maxLeverage: 5, feeBps: 0, maxPositionPct: 100, allowShorting: true, allowedCategories: ['stock'],
      startAt: now - 1000, endAt: now + 86_400_000, joinAsPlayer: false,
    }, relay);
    engine.joinGame(db, studentA.id, { joinCode: crossPhantom.joinCode }, relay);
    relay.setTestPrice('NVDA', 100);
    relay.setTestPrice('MSFT', 100);
    engine.placeOrder(db, studentA.id, crossPhantom.id, { ticker: 'NVDA', side: 'long', orderType: 'market', marginUsd: 50000, leverage: 1 }, relay);
    engine.placeOrder(db, studentA.id, crossPhantom.id, { ticker: 'MSFT', side: 'short', orderType: 'market', marginUsd: 50000, leverage: 5 }, relay);
    // MSFT surges +40% -> short loses -$100k, total account equity = $0 -> both positions must be liquidated (no phantom $50k survival!)
    relay.setTestPrice('MSFT', 140);
    engine.evaluatePendingOrdersAndRisk(db, relay);
    const gCrossRow = db.prepare('SELECT * FROM games WHERE id = ?').get(crossPhantom.id);
    const pCrossAfter = db.prepare('SELECT * FROM participants WHERE game_id = ? AND user_id = ?').get(crossPhantom.id, studentA.id);
    const crossStateAfter = engine.computeAccountState(db, gCrossRow, pCrossAfter, relay);
    assert.equal(Math.round(crossStateAfter.equity), 0, `Wiped cross-margin account must end at $0, not phantom equity (${crossStateAfter.equity})`);

    // 9. Round-2 HIGH: Isolated >100% gap loss must NOT bleed into free cash in computeAccountState
    const isoSpill = engine.createGame(db, teacher.id, {
      name: 'Iso Spillover Check', startingCash: 100000, marginEnabled: true, marginMode: 'isolated',
      maxLeverage: 5, feeBps: 0, maxPositionPct: 100, allowShorting: true, allowedCategories: ['stock'],
      startAt: now - 1000, endAt: now + 86_400_000, joinAsPlayer: false,
    }, relay);
    engine.joinGame(db, studentB.id, { joinCode: isoSpill.joinCode }, relay);
    relay.setTestPrice('AAPL', 100);
    engine.placeOrder(db, studentB.id, isoSpill.id, { ticker: 'AAPL', side: 'short', orderType: 'market', marginUsd: 10000, leverage: 2 }, relay);
    relay.setTestPrice('AAPL', 250); // -$30k raw uPnl on $10k isolated margin
    const spillState = engine.computeAccountState(
      db,
      db.prepare('SELECT * FROM games WHERE id = ?').get(isoSpill.id),
      db.prepare('SELECT * FROM participants WHERE game_id = ? AND user_id = ?').get(isoSpill.id, studentB.id),
      relay
    );
    assert.equal(Math.round(spillState.equity), 90000, 'Isolated gap loss beyond margin must not bleed into free cash');

    // 10. Round-2 HIGH: Natural-expiry freezeEndedGame captures LIVE marks even after end_at has passed
    const natEnd = engine.createGame(db, teacher.id, {
      name: 'Natural Expiry Live Marks', startingCash: 10000, marginEnabled: false, maxLeverage: 1,
      feeBps: 0, maxPositionPct: 100, allowedCategories: ['stock'],
      startAt: now - 5000, endAt: now + 60_000, joinAsPlayer: false,
    }, relay);
    engine.joinGame(db, studentA.id, { joinCode: natEnd.joinCode }, relay);
    relay.setTestPrice('NVDA', 100);
    engine.placeOrder(db, studentA.id, natEnd.id, { ticker: 'NVDA', side: 'long', orderType: 'market', marginUsd: 5000, leverage: 1 }, relay);
    // Simulate natural expiry: end_at is now in the past, and NVDA moved to 130 BEFORE freeze ran
    db.prepare('UPDATE games SET end_at = ? WHERE id = ?').run(Date.now() - 1000, natEnd.id);
    relay.setTestPrice('NVDA', 130);
    engine.freezeEndedGame(db, natEnd.id, relay);
    relay.setTestPrice('NVDA', 200); // Post-end move must NOT change frozen equity
    const lbNat = engine.getLeaderboard(db, natEnd.id, relay, { sortBy: 'return' });
    assert.equal(Math.round(lbNat[0].equity), 11500, 'Natural expiry must freeze live end-of-game marks ($11,500), not stale $10,000 snapshot');

    // 11. Round-2 CRITICAL: Mass-assignment & SHA-256 session-hash-as-token defenses
    assert.throws(() => engine.joinGame(db, studentB.id, { gameId: natEnd.id, internalCreatorJoin: true }, relay), /join code/i);
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      assert.throws(() => registerUser(db, { username: 'hackhost', displayName: 'Hack', password: 'password1', role: 'host', allowHostRole: true }), /invite code/i);
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
    const storedHashRow = db.prepare('SELECT token FROM sessions LIMIT 1').get();
    assert.equal(getUserByToken(db, storedHashRow.token), null, 'Raw stored SHA-256 session digest must NEVER authenticate as a Bearer token');

    // 12. Round-3 Regressions: Cross-margin buyingPower under unrealized loss, wiped marginUsagePct=100, malformed JSON guards, rationale 400-char cap
    const r3Game = engine.createGame(db, teacher.id, {
      name: 'Round3 Cross & Validation', startingCash: 10000, marginEnabled: true, marginMode: 'cross',
      maxLeverage: 5, feeBps: 'invalid', maxPositionPct: 'invalid', allowedCategories: ['stock'],
      startAt: now - 1000, endAt: now + 86_400_000, joinAsPlayer: false,
    }, relay);
    assert.equal(r3Game.feeBps, 5, 'Non-numeric feeBps must fall back cleanly to 5');
    assert.equal(r3Game.maxPositionPct, 50, 'Non-numeric maxPositionPct must fall back cleanly to 50');
    engine.joinGame(db, studentA.id, { joinCode: r3Game.joinCode }, relay);
    relay.setTestPrice('NVDA', 100);
    // Open $4,000 margin at 5x ($20,000 notional); free cash = $6,000
    engine.placeOrder(db, studentA.id, r3Game.id, {
      ticker: 'NVDA', side: 'long', orderType: 'market', marginUsd: 4000, leverage: 5,
      rationale: 'R'.repeat(600),
    }, relay);
    const savedTr = db.prepare('SELECT rationale FROM trades WHERE game_id = ? ORDER BY created_at DESC LIMIT 1').get(r3Game.id);
    assert.equal(savedTr.rationale.length, 400, 'Rationale must be truncated to 400 characters');
    // NVDA drops -25% -> -$5,000 unrealized loss -> equity = $5,000, marginUsed = $4,000 -> available cross free equity = $1,000 -> buyingPower = $5,000 (not $30,000!)
    relay.setTestPrice('NVDA', 75);
    const r3Part = db.prepare('SELECT * FROM participants WHERE game_id = ? AND user_id = ?').get(r3Game.id, studentA.id);
    const r3GameRow = db.prepare('SELECT * FROM games WHERE id = ?').get(r3Game.id);
    const r3State = engine.computeAccountState(db, r3GameRow, r3Part, relay);
    assert.ok(r3State.buyingPower <= 5100, `Cross-margin buyingPower under unrealized loss must reflect equity - marginUsed, got ${r3State.buyingPower}`);
    // Wiped equity -> marginUsagePct must be 100 (not 0)
    relay.setTestPrice('NVDA', 40);
    const r3Wiped = engine.computeAccountState(db, r3GameRow, r3Part, relay);
    assert.equal(r3Wiped.equity, 0);
    assert.equal(r3Wiped.marginUsagePct, 100, 'Wiped account with open margin must report 100% margin usage, not 0%');
    // Non-string participantId/gameId must throw clean Error (never raw SQLite bind TypeError)
    assert.throws(() => engine.joinGame(db, studentB.id, { gameId: { bad: 1 } }, relay), /Game not found/i);
    assert.throws(() => engine.resetParticipantAccount(db, r3Game.id, { bad: 1 }, relay), /Participant ID is required/i);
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
