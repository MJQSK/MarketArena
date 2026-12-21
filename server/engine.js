'use strict';

const crypto = require('node:crypto');
const { uid } = require('./auth');
const { withTransaction } = require('./db');

// School & China Compliance: strictly non-crypto asset categories
const VALID_CATEGORIES = ['stock', 'index', 'macro', 'preipo'];

function csvSafeCell(v) {
  let s = v === null || v === undefined ? '' : String(v);
  // Preserve plain signed numbers (-12.50) as numeric in Excel while neutralizing formula injection
  const isPlainNumber = /^-?\d+(\.\d+)?$/.test(s);
  if (!isPlainNumber && (/^[\s]*[=+\-@]/.test(s) || /^[\t\r\n]/.test(s))) {
    s = `'${s}`;
  }
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function generateJoinCode(db, preferred = '') {
  const cleanPref = String(preferred || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 12);
  if (cleanPref.length >= 4) {
    const exists = db.prepare('SELECT id FROM games WHERE join_code = ?').get(cleanPref);
    if (!exists) return cleanPref;
  }
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 20; attempt++) {
    let code = '';
    const bytes = crypto.randomBytes(6);
    for (let i = 0; i < 6; i++) code += alphabet[bytes[i] % alphabet.length];
    const exists = db.prepare('SELECT id FROM games WHERE join_code = ?').get(code);
    if (!exists) return code;
  }
  return uid('G').toUpperCase().slice(0, 8);
}

function formatGame(row, extra = {}) {
  if (!row) return null;
  const now = Date.now();
  let computedStatus = row.status;
  if (computedStatus !== 'paused' && computedStatus !== 'ended') {
    if (now < row.start_at) computedStatus = 'upcoming';
    else if (now >= row.end_at) computedStatus = 'ended';
    else computedStatus = 'active';
  }
  let allowedCategories = ['stock', 'index'];
  try {
    const parsed = JSON.parse(row.allowed_categories);
    if (Array.isArray(parsed) && parsed.length > 0) {
      allowedCategories = parsed.filter((c) => VALID_CATEGORIES.includes(c));
    }
  } catch (_) {}
  if (allowedCategories.length === 0) allowedCategories = ['stock', 'index'];

  return {
    id: row.id,
    name: row.name,
    description: row.description || '',
    joinCode: row.join_code,
    visibility: row.visibility,
    creatorId: row.creator_id,
    status: computedStatus,
    rawStatus: row.status,
    startAt: row.start_at,
    endAt: row.end_at,
    startingCash: row.starting_cash,
    marginEnabled: Boolean(row.margin_enabled),
    marginMode: row.margin_mode,
    maxLeverage: row.margin_enabled ? row.max_leverage : 1,
    maintenanceMarginRate: row.maintenance_margin_rate,
    allowShorting: Boolean(row.allow_shorting),
    allowLimitOrders: Boolean(row.allow_limit_orders),
    feeBps: row.fee_bps,
    fundingEnabled: Boolean(row.funding_enabled),
    maxPositionPct: row.max_position_pct,
    allowedCategories,
    rationaleMode: row.rationale_mode,
    portfolioVisibility: row.portfolio_visibility,
    allowReset: Boolean(row.allow_reset),
    benchmarkSymbol: row.benchmark_symbol || 'SP500',
    benchmarkStartPx: row.benchmark_start_px,
    benchmarkEndPx: row.benchmark_end_px ?? null,
    createdAt: row.created_at,
    ...extra,
  };
}

function getEffectiveMmr(game, leverage) {
  const base = Number(game.maintenanceMarginRate ?? game.maintenance_margin_rate ?? 0.05);
  const L = Math.max(1, Number(leverage) || 1);
  return Math.min(base, 0.5 / L);
}

function computePositionMetrics(pos, markPx, game, crossExtraBuffer = 0, crossAccountRisky = false) {
  const qty = Number(pos.qty);
  const entry = Number(pos.entry_price);
  const margin = Number(pos.allocated_margin);
  const funding = Number(pos.accumulated_funding || 0);
  const lev = Math.max(1, Number(pos.leverage) || 1);
  const px = Number.isFinite(markPx) && markPx > 0 ? markPx : entry;
  const dir = pos.side === 'short' ? -1 : 1;

  const entryNotional = entry * qty;
  const notional = px * qty;
  const unrealizedPnl = (px - entry) * qty * dir;
  const netUnrealizedPnl = unrealizedPnl - funding;
  const positionEquity = margin + netUnrealizedPnl;
  const roePct = margin > 0 ? (netUnrealizedPnl / margin) * 100 : 0;
  const priceChangePct = entry > 0 ? ((px - entry) / entry) * 100 * dir : 0;

  const mmr = getEffectiveMmr(game, lev);
  const maintenanceMargin = entryNotional * mmr;
  let estLiqPrice = null;
  if (lev > 1 || pos.side === 'short' || (pos.margin_mode === 'cross' && crossAccountRisky)) {
    const effectiveBuffer = pos.margin_mode === 'cross' ? margin + crossExtraBuffer : margin;
    if (pos.side === 'long') {
      const liq = entry - (effectiveBuffer - funding - maintenanceMargin) / qty;
      estLiqPrice = liq > 0 ? liq : null; // null if fully collateralized past $0
    } else {
      estLiqPrice = Math.max(0, entry + (effectiveBuffer - funding - maintenanceMargin) / qty);
    }
  }

  return {
    id: pos.id,
    symbolId: pos.symbol_id,
    ticker: pos.ticker,
    companyName: pos.company_name || pos.ticker,
    category: pos.category || 'stock',
    side: pos.side,
    qty,
    entryPrice: entry,
    markPrice: px,
    leverage: lev,
    marginMode: pos.margin_mode,
    allocatedMargin: margin,
    notional,
    entryNotional,
    unrealizedPnl,
    accumulatedFunding: funding,
    netUnrealizedPnl,
    positionEquity,
    roePct,
    priceChangePct,
    maintenanceMargin,
    estLiqPrice,
    stopLoss: pos.stop_loss,
    takeProfit: pos.take_profit,
    rationale: pos.rationale || '',
    openedAt: pos.opened_at,
    updatedAt: pos.updated_at,
  };
}

function computeAccountState(db, gameRow, participantRow, marketRelay, { useLiveMarks = false } = {}) {
  const game = formatGame(gameRow);
  const posRows = db.prepare('SELECT * FROM positions WHERE participant_id = ? ORDER BY opened_at DESC').all(participantRow.id);
  const cashBalance = Number(participantRow.cash_balance);

  // First pass to compute total cross buffer if cross margin mode
  const prelim = posRows.map((p) => {
    const m = marketRelay.getMarket(p.symbol_id) || marketRelay.getMarket(p.ticker);
    const px = m ? m.markPx || m.price : p.entry_price;
    return computePositionMetrics(p, px, game, 0, false);
  });

  const hasRiskyPos =
    prelim.some((p) => p.leverage > 1 || p.side === 'short') ||
    (game.marginMode === 'cross' && cashBalance < 0);

  let positions = prelim;
  if (game.marginMode === 'cross' && posRows.length > 0) {
    const totalOtherPnl = prelim.reduce((s, p) => s + p.positionEquity - p.maintenanceMargin, 0);
    positions = posRows.map((p, idx) => {
      const m = marketRelay.getMarket(p.symbol_id) || marketRelay.getMarket(p.ticker);
      const px = m ? m.markPx || m.price : p.entry_price;
      const otherNetCushion = totalOtherPnl - (prelim[idx].positionEquity - prelim[idx].maintenanceMargin);
      const crossExtraBuffer = cashBalance + otherNetCushion;
      return computePositionMetrics(p, px, game, crossExtraBuffer, hasRiskyPos);
    });
  }

  const marginUsed = positions.reduce((s, p) => s + p.allocatedMargin, 0);
  const totalNotional = positions.reduce((s, p) => s + p.notional, 0);
  // Isolated positions cannot bleed negative equity beyond their allocated margin into free cash
  const totalUnrealizedPnl = positions.reduce(
    (s, p) => s + (p.marginMode === 'isolated' ? Math.max(-p.allocatedMargin, p.netUnrealizedPnl) : p.netUnrealizedPnl),
    0
  );
  const totalMaintenanceMargin = positions.reduce(
    (s, p) => s + (p.leverage > 1 || p.side === 'short' || (game.marginMode === 'cross' && hasRiskyPos) ? p.maintenanceMargin : 0),
    0
  );
  let equity = Math.max(0, cashBalance + marginUsed + totalUnrealizedPnl);
  let displayCashBalance = cashBalance;
  let displayUnrealizedPnl = totalUnrealizedPnl;
  let refNow = Date.now();

  // Freeze final standings & account equity once a competition has ended (unless explicitly capturing end-time live marks)
  if (game.status === 'ended' && !useLiveMarks) {
    const finalSnap = db
      .prepare('SELECT equity, cash_balance, unrealized_pnl, recorded_at FROM equity_snapshots WHERE participant_id = ? ORDER BY recorded_at DESC, id DESC LIMIT 1')
      .get(participantRow.id);
    if (finalSnap) {
      equity = Math.max(0, Number(finalSnap.equity));
      displayCashBalance = Number(finalSnap.cash_balance);
      displayUnrealizedPnl = Number(finalSnap.unrealized_pnl);
      refNow = Number(finalSnap.recorded_at || game.endAt);
    } else {
      refNow = game.endAt;
    }
  }
  const totalReturnDollar = equity - game.startingCash;
  const totalReturnPct = game.startingCash > 0 ? (totalReturnDollar / game.startingCash) * 100 : 0;
  const maxLev = game.marginEnabled ? game.maxLeverage : 1;
  const freeCashForBuy =
    game.marginMode === 'cross'
      ? totalMaintenanceMargin > 0 && equity <= totalMaintenanceMargin
        ? 0
        : Math.min(Math.max(0, displayCashBalance), Math.max(0, equity - marginUsed))
      : Math.max(0, displayCashBalance);
  const buyingPower = freeCashForBuy * maxLev;
  const marginUsagePct =
    marginUsed <= 0 ? 0 : equity > 0 ? Math.min(100, (marginUsed / equity) * 100) : 100;
  const marginHealthPct =
    totalMaintenanceMargin > 0
      ? Math.max(0, Math.min(999, (equity / totalMaintenanceMargin) * 100))
      : 100;
  const effectiveLeverage = equity > 0 ? totalNotional / equity : 0;

  const dayAgo = refNow - 24 * 3600_000;
  const snap24h = db
    .prepare(
      'SELECT equity FROM equity_snapshots WHERE participant_id = ? AND recorded_at <= ? ORDER BY recorded_at DESC, id DESC LIMIT 1'
    )
    .get(participantRow.id, dayAgo);
  const ref24h = snap24h ? snap24h.equity : game.startingCash;
  const change24hDollar = equity - ref24h;
  const change24hPct = ref24h > 0 ? (change24hDollar / ref24h) * 100 : 0;

  let peakEquity = Math.max(Number(participantRow.peak_equity || game.startingCash), equity);
  let maxDrawdownPct = Number(participantRow.max_drawdown_pct || 0);
  if (peakEquity > 0) {
    const dd = ((peakEquity - equity) / peakEquity) * 100;
    if (dd > maxDrawdownPct) maxDrawdownPct = dd;
  }

  return {
    participantId: participantRow.id,
    gameId: game.id,
    userId: participantRow.user_id,
    teamName: participantRow.team_name || '',
    equity,
    startingCash: game.startingCash,
    cashBalance: displayCashBalance,
    marginUsed,
    totalMaintenanceMargin,
    marginHealthPct,
    totalNotional,
    totalUnrealizedPnl: displayUnrealizedPnl,
    realizedPnl: Number(participantRow.realized_pnl || 0),
    totalFeesPaid: Number(participantRow.total_fees_paid || 0),
    totalFundingPaid: Number(participantRow.total_funding_paid || 0),
    buyingPower,
    marginUsagePct,
    effectiveLeverage,
    totalReturnDollar,
    totalReturnPct,
    change24hDollar,
    change24hPct,
    tradeCount: Number(participantRow.trade_count || 0),
    winCount: Number(participantRow.win_count || 0),
    lossCount: Number(participantRow.loss_count || 0),
    liquidationCount: Number(participantRow.liquidation_count || 0),
    peakEquity,
    maxDrawdownPct,
    resetCount: Number(participantRow.reset_count || 0),
    positions,
  };
}

function createGame(db, creatorId, payload, marketRelay) {
  const name = String(payload.name || '').trim().slice(0, 80);
  if (name.length < 3) throw new Error('Game name must be at least 3 characters.');
  const description = String(payload.description || '').trim().slice(0, 400);
  const visibility = payload.visibility === 'public' ? 'public' : 'private';
  const joinCode = generateJoinCode(db, payload.joinCode);

  const now = Date.now();
  const startAt = payload.startAt ? Number(new Date(payload.startAt).getTime()) : now;
  const defaultEnd = startAt + 14 * 24 * 3600_000;
  const endAt = payload.endAt ? Number(new Date(payload.endAt).getTime()) : defaultEnd;
  if (!Number.isFinite(startAt) || !Number.isFinite(endAt) || endAt <= startAt + 60_000) {
    throw new Error('End date/time must be at least 1 minute after the start date/time.');
  }

  const startingCash = Number(payload.startingCash ?? 100000);
  if (!Number.isFinite(startingCash) || startingCash < 1000 || startingCash > 100_000_000) {
    throw new Error('Starting cash must be between $1,000 and $100,000,000.');
  }

  const marginEnabled = payload.marginEnabled !== false;
  const rawMaxLev = Number(payload.maxLeverage ?? (marginEnabled ? 5 : 1));
  const maxLeverage = marginEnabled ? Math.min(20, Math.max(1, rawMaxLev || 2)) : 1;
  const marginMode = marginEnabled && payload.marginMode === 'cross' ? 'cross' : 'isolated';
  const allowShorting = payload.allowShorting !== false;
  const allowLimitOrders = payload.allowLimitOrders !== false;
  const rawFeeBps = Number(payload.feeBps ?? 5);
  const feeBps = Number.isFinite(rawFeeBps) ? Math.min(100, Math.max(0, rawFeeBps)) : 5;
  const fundingEnabled = payload.fundingEnabled !== false;
  const rawMaxPositionPct = Number(payload.maxPositionPct ?? 50);
  const maxPositionPct = Number.isFinite(rawMaxPositionPct) ? Math.min(100, Math.max(10, rawMaxPositionPct)) : 50;
  const rationaleMode = ['off', 'optional', 'required'].includes(payload.rationaleMode) ? payload.rationaleMode : 'optional';
  const portfolioVisibility = payload.portfolioVisibility === 'visible' ? 'visible' : 'hidden';
  const allowReset = Boolean(payload.allowReset);

  let allowedCategories = Array.isArray(payload.allowedCategories)
    ? payload.allowedCategories.filter((c) => VALID_CATEGORIES.includes(c))
    : ['stock', 'index'];
  if (allowedCategories.length === 0) allowedCategories = ['stock'];

  const benchmarkSymbol = 'SP500';
  const benchmarkStartPx = marketRelay ? marketRelay.getBenchmarkPrice(benchmarkSymbol) : null;

  const id = uid('gam');
  return withTransaction(db, () => {
    db.prepare(
      `INSERT INTO games (
        id, name, description, join_code, visibility, creator_id, status,
        start_at, end_at, starting_cash, margin_enabled, margin_mode, max_leverage,
        maintenance_margin_rate, allow_shorting, allow_limit_orders, fee_bps,
        funding_enabled, max_position_pct, allowed_categories, rationale_mode,
        portfolio_visibility, allow_reset, benchmark_symbol, benchmark_start_px, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, 0.05, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id, name, description, joinCode, visibility, creatorId,
      startAt, endAt, startingCash, marginEnabled ? 1 : 0, marginMode, maxLeverage,
      allowShorting ? 1 : 0, allowLimitOrders ? 1 : 0, feeBps,
      fundingEnabled ? 1 : 0, maxPositionPct, JSON.stringify(allowedCategories), rationaleMode,
      portfolioVisibility, allowReset ? 1 : 0, benchmarkSymbol, benchmarkStartPx, now
    );

    if (payload.joinAsPlayer !== false) {
      joinGame(db, creatorId, { gameId: id, teamName: payload.teamName || '' }, marketRelay, { internalCreatorJoin: true });
    }

    return formatGame(db.prepare('SELECT * FROM games WHERE id = ?').get(id));
  });
}

function deleteGame(db, gameId) {
  db.prepare('DELETE FROM games WHERE id = ?').run(gameId);
  return { ok: true };
}

function joinGame(db, userId, { gameId = null, joinCode = null, teamName = '' }, marketRelay, { internalCreatorJoin = false } = {}) {
  const cleanGameId = typeof gameId === 'string' && gameId.trim() ? gameId.trim() : null;
  const cleanCode = typeof joinCode === 'string' ? joinCode.trim().toUpperCase() : '';
  const gameRow = cleanGameId
    ? db.prepare('SELECT * FROM games WHERE id = ?').get(cleanGameId)
    : cleanCode
    ? db.prepare('SELECT * FROM games WHERE join_code = ?').get(cleanCode)
    : null;
  if (!gameRow) throw new Error('Game not found. Check the join code and try again.');

  const game = formatGame(gameRow);
  const existing = db.prepare('SELECT * FROM participants WHERE game_id = ? AND user_id = ?').get(game.id, userId);
  if (existing) {
    return { game, participant: existing, alreadyJoined: true };
  }
  if (game.visibility === 'private' && !internalCreatorJoin) {
    if (!cleanCode || cleanCode !== String(gameRow.join_code || '').toUpperCase()) {
      throw new Error('This is a private competition. Enter the valid join code to join.');
    }
  }
  if (game.status === 'ended') {
    throw new Error('This competition has already ended and is closed to new participants.');
  }

  return withTransaction(db, () => {
    const pid = uid('prt');
    const now = Date.now();
    db.prepare(
      `INSERT INTO participants (
        id, game_id, user_id, team_name, cash_balance, peak_equity, joined_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(pid, game.id, userId, String(teamName || '').trim().slice(0, 40), game.startingCash, game.startingCash, now);

    const benchPx = marketRelay ? marketRelay.getBenchmarkPrice(game.benchmarkSymbol) : null;
    db.prepare(
      `INSERT INTO equity_snapshots (participant_id, game_id, equity, cash_balance, unrealized_pnl, benchmark_px, recorded_at)
       VALUES (?, ?, ?, ?, 0, ?, ?)`
    ).run(pid, game.id, game.startingCash, game.startingCash, benchPx, now);

    return {
      game,
      participant: db.prepare('SELECT * FROM participants WHERE id = ?').get(pid),
      alreadyJoined: false,
    };
  });
}

function recordSnapshot(db, gameRow, participantRow, marketRelay, ts = Date.now(), opts = {}) {
  const state = computeAccountState(db, gameRow, participantRow, marketRelay, opts);
  const benchPx = marketRelay.getBenchmarkPrice(gameRow.benchmark_symbol || 'SP500');
  db.prepare('UPDATE participants SET peak_equity = ?, max_drawdown_pct = ? WHERE id = ?').run(
    state.peakEquity,
    state.maxDrawdownPct,
    participantRow.id
  );
  db.prepare(
    `INSERT INTO equity_snapshots (participant_id, game_id, equity, cash_balance, unrealized_pnl, benchmark_px, recorded_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(participantRow.id, gameRow.id, state.equity, state.cashBalance, state.totalUnrealizedPnl, benchPx, ts);
  return state;
}

function _executeMarketFillInner(db, gameRow, participantRow, market, params, marketRelay) {
  const game = formatGame(gameRow);
  const now = params.now || Date.now();
  const side = params.side === 'short' || params.side === 'sell' ? 'short' : 'long';
  const qty = Number(params.qty);
  if (!Number.isFinite(qty) || qty <= 0) throw new Error('Quantity must be greater than zero.');

  const fillPrice = Number(params.fillPrice ?? market.markPx ?? market.price);
  if (!Number.isFinite(fillPrice) || fillPrice <= 0) throw new Error('Live market price unavailable.');

  const maxAllowedLev = Math.min(game.marginEnabled ? game.maxLeverage : 1, market.maxLeverage || 20);
  const requestedLev = Math.min(maxAllowedLev, Math.max(1, Number(params.leverage) || 1));
  const feeRate = (game.feeBps || 0) / 10_000;
  const rationale = String(params.rationale || '').trim().slice(0, 400);
  const stopLoss = params.stopLoss != null && params.stopLoss !== '' ? Number(params.stopLoss) : null;
  const takeProfit = params.takeProfit != null && params.takeProfit !== '' ? Number(params.takeProfit) : null;
  const reduceOnly = Boolean(params.reduceOnly);

  const existing = db
    .prepare('SELECT * FROM positions WHERE participant_id = ? AND symbol_id = ?')
    .get(participantRow.id, market.id);

  const acctBefore = computeAccountState(db, gameRow, participantRow, marketRelay);
  let cash = Number(participantRow.cash_balance);
  let realizedPnlTotal = Number(participantRow.realized_pnl || 0);
  let feesTotal = Number(participantRow.total_fees_paid || 0);
  let tradeCount = Number(participantRow.trade_count || 0);
  let winCount = Number(participantRow.win_count || 0);
  let lossCount = Number(participantRow.loss_count || 0);

  const tradesCreated = [];

  if (existing && existing.side !== side) {
    let closeQty = Math.min(existing.qty, qty);
    if (existing.qty - closeQty <= 1e-9) closeQty = existing.qty;
    const remainOpenQty = Math.max(0, existing.qty - closeQty);
    const leftoverNewQty = reduceOnly ? 0 : Math.max(0, qty - closeQty);

    const closeRatio = closeQty / existing.qty;
    const releasedMargin = existing.allocated_margin * closeRatio;
    const releasedFunding = (existing.accumulated_funding || 0) * closeRatio;
    const releasedEntryFee = Number(existing.entry_fee || 0) * closeRatio;
    const closeNotional = closeQty * fillPrice;
    const closeFee = closeNotional * feeRate;
    const dir = existing.side === 'short' ? -1 : 1;
    const grossPnl = (fillPrice - existing.entry_price) * closeQty * dir;
    const netPnl = grossPnl - releasedFunding - closeFee;

    if (remainOpenQty <= 1e-9) {
      db.prepare('DELETE FROM positions WHERE id = ?').run(existing.id);
    } else {
      db.prepare(
        'UPDATE positions SET qty = ?, allocated_margin = ?, accumulated_funding = ?, entry_fee = ?, updated_at = ? WHERE id = ?'
      ).run(
        remainOpenQty,
        existing.allocated_margin - releasedMargin,
        (existing.accumulated_funding || 0) - releasedFunding,
        Math.max(0, Number(existing.entry_fee || 0) - releasedEntryFee),
        now,
        existing.id
      );
    }

    // Enforce isolated-margin loss cap; in cross-margin, only forgive deficit when account is completely flat
    const remainingPosCount = db.prepare('SELECT COUNT(*) AS c FROM positions WHERE participant_id = ?').get(participantRow.id).c;
    let cashReturn = releasedMargin + netPnl;
    let effectiveNetPnl = netPnl;
    if (existing.margin_mode === 'isolated') {
      cashReturn = Math.max(0, releasedMargin + netPnl);
      effectiveNetPnl = cashReturn - releasedMargin;
    }
    const prevCash = cash;
    const rawNextCash = prevCash + cashReturn;
    if (existing.margin_mode === 'cross' && remainingPosCount > 0) {
      cash = rawNextCash;
    } else {
      cash = Math.max(0, rawNextCash);
      if (existing.margin_mode !== 'isolated' && rawNextCash < 0) {
        effectiveNetPnl = -prevCash - releasedMargin;
      }
    }

    // Account for opening fee in both realized P/L and win/loss classification so realized_pnl reconciles with equity
    const economicPnl = effectiveNetPnl - releasedEntryFee;
    realizedPnlTotal += economicPnl;
    feesTotal += closeFee;
    tradeCount += 1;
    if (economicPnl > 0.0001) winCount += 1;
    else if (economicPnl < -0.0001) lossCount += 1;

    const trId = uid('trd');
    const actionLabel = params.actionLabel || (remainOpenQty <= 1e-9 ? 'close' : 'reduce');
    db.prepare(
      `INSERT INTO trades (id, participant_id, game_id, order_id, symbol_id, ticker, action, side, qty, price, notional, leverage, fee, realized_pnl, rationale, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      trId, participantRow.id, game.id, params.orderId || null, market.id, market.ticker,
      actionLabel, side, closeQty, fillPrice, closeNotional, existing.leverage, closeFee, economicPnl, rationale, now
    );
    tradesCreated.push({ id: trId, action: actionLabel, qty: closeQty, price: fillPrice, realizedPnl: economicPnl, fee: closeFee });

    db.prepare(
      'UPDATE participants SET cash_balance = ?, realized_pnl = ?, total_fees_paid = ?, trade_count = ?, win_count = ?, loss_count = ? WHERE id = ?'
    ).run(cash, realizedPnlTotal, feesTotal, tradeCount, winCount, lossCount, participantRow.id);

    if (leftoverNewQty > 1e-9) {
      if (side === 'short' && !game.allowShorting) {
        recordSnapshot(db, gameRow, db.prepare('SELECT * FROM participants WHERE id = ?').get(participantRow.id), marketRelay, now);
        return { trades: tradesCreated, note: 'Closed existing long position (short selling disabled in this game).' };
      }
      const updatedPart = db.prepare('SELECT * FROM participants WHERE id = ?').get(participantRow.id);
      const flipRes = _executeMarketFillInner(
        db,
        gameRow,
        updatedPart,
        market,
        { ...params, qty: leftoverNewQty, reduceOnly: false, actionLabel: 'open' },
        marketRelay
      );
      return { trades: [...tradesCreated, ...flipRes.trades] };
    }

    recordSnapshot(db, gameRow, db.prepare('SELECT * FROM participants WHERE id = ?').get(participantRow.id), marketRelay, now);
    return { trades: tradesCreated };
  }

  if (reduceOnly) {
    throw new Error('Reduce-only order requires an existing opposite-side position.');
  }
  if (side === 'short' && !game.allowShorting) {
    throw new Error('Short selling is disabled by the rules of this game.');
  }

  const openNotional = qty * fillPrice;
  const openFee = openNotional * feeRate;
  const requiredMargin = openNotional / requestedLev;

  if (acctBefore.equity <= 0) {
    throw new Error('Account equity is depleted. Close losing positions before opening new trades.');
  }
  if (game.marginMode === 'cross' && acctBefore.totalMaintenanceMargin > 0 && acctBefore.equity <= acctBefore.totalMaintenanceMargin) {
    throw new Error('Account is at or below cross-margin maintenance requirement.');
  }
  const availableCashForOpen =
    game.marginMode === 'cross'
      ? Math.min(Math.max(0, cash), Math.max(0, acctBefore.equity - acctBefore.marginUsed))
      : Math.max(0, cash);

  if (requiredMargin + openFee > availableCashForOpen + 1e-6) {
    throw new Error(
      `Insufficient available cash. Needs $${(requiredMargin + openFee).toFixed(2)} (margin + fee), available $${availableCashForOpen.toFixed(2)}.`
    );
  }

  const resultingMargin = (existing ? existing.allocated_margin : 0) + requiredMargin;
  const maxAllowedMargin = acctBefore.equity * (game.maxPositionPct / 100);
  if (resultingMargin > maxAllowedMargin + 0.01) {
    throw new Error(
      `Position exceeds this game's max single-position limit (${game.maxPositionPct}% of equity = $${maxAllowedMargin.toFixed(2)} max collateral).`
    );
  }

  if (stopLoss !== null) {
    if (!Number.isFinite(stopLoss) || stopLoss <= 0) throw new Error('Invalid Stop-Loss price.');
    if (side === 'long' && stopLoss >= fillPrice) throw new Error('For a Long position, Stop-Loss must be below entry price.');
    if (side === 'short' && stopLoss <= fillPrice) throw new Error('For a Short position, Stop-Loss must be above entry price.');
  }
  if (takeProfit !== null) {
    if (!Number.isFinite(takeProfit) || takeProfit <= 0) throw new Error('Invalid Take-Profit price.');
    if (side === 'long' && takeProfit <= fillPrice) throw new Error('For a Long position, Take-Profit must be above entry price.');
    if (side === 'short' && takeProfit >= fillPrice) throw new Error('For a Short position, Take-Profit must be below entry price.');
  }

  cash = Math.max(0, cash - (requiredMargin + openFee));
  feesTotal += openFee;
  tradeCount += 1;

  if (existing) {
    const newQty = existing.qty + qty;
    const newEntry = (existing.entry_price * existing.qty + fillPrice * qty) / newQty;
    const newMargin = existing.allocated_margin + requiredMargin;
    const rawLev = (newQty * newEntry) / newMargin;
    const newLev = rawLev <= 1 + 1e-6 ? 1 : Math.min(maxAllowedLev, rawLev);
    db.prepare(
      `UPDATE positions
       SET qty = ?, entry_price = ?, leverage = ?, allocated_margin = ?,
           entry_fee = entry_fee + ?,
           stop_loss = COALESCE(?, stop_loss), take_profit = COALESCE(?, take_profit),
           rationale = CASE WHEN ? != '' THEN ? ELSE rationale END,
           updated_at = ?
       WHERE id = ?`
    ).run(newQty, newEntry, newLev, newMargin, openFee, stopLoss, takeProfit, rationale, rationale, now, existing.id);
  } else {
    db.prepare(
      `INSERT INTO positions (
        id, participant_id, game_id, symbol_id, ticker, company_name, category,
        side, qty, entry_price, leverage, margin_mode, allocated_margin,
        stop_loss, take_profit, accumulated_funding, entry_fee, rationale, opened_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`
    ).run(
      uid('pos'), participantRow.id, game.id, market.id, market.ticker, market.companyName || market.ticker,
      market.category || 'stock', side, qty, fillPrice, requestedLev, game.marginMode,
      requiredMargin, stopLoss, takeProfit, openFee, rationale, now, now
    );
  }

  const trId = uid('trd');
  const actionLabel = existing ? 'add' : 'open';
  db.prepare(
    `INSERT INTO trades (id, participant_id, game_id, order_id, symbol_id, ticker, action, side, qty, price, notional, leverage, fee, realized_pnl, rationale, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
  ).run(
    trId, participantRow.id, game.id, params.orderId || null, market.id, market.ticker,
    actionLabel, side, qty, fillPrice, openNotional, requestedLev, openFee, rationale, now
  );
  tradesCreated.push({ id: trId, action: actionLabel, qty, price: fillPrice, realizedPnl: 0, fee: openFee });

  db.prepare('UPDATE participants SET cash_balance = ?, total_fees_paid = ?, trade_count = ? WHERE id = ?').run(
    cash,
    feesTotal,
    tradeCount,
    participantRow.id
  );

  recordSnapshot(db, gameRow, db.prepare('SELECT * FROM participants WHERE id = ?').get(participantRow.id), marketRelay, now);
  return { trades: tradesCreated };
}

function executeMarketFill(db, gameRow, participantRow, market, params, marketRelay) {
  return withTransaction(db, () => {
    const freshPart = db.prepare('SELECT * FROM participants WHERE id = ?').get(participantRow.id);
    if (!freshPart) throw new Error('Participant not found.');
    return _executeMarketFillInner(db, gameRow, freshPart, market, params, marketRelay);
  });
}

function placeOrder(db, userId, gameId, payload, marketRelay) {
  const gameRow = db.prepare('SELECT * FROM games WHERE id = ?').get(gameId);
  if (!gameRow) throw new Error('Game not found.');
  const game = formatGame(gameRow);

  if (game.status === 'upcoming') throw new Error('This competition has not started yet.');
  if (game.status === 'paused') throw new Error('This competition is currently paused by the host.');
  if (game.status === 'ended') throw new Error('This competition has ended. Final rankings are locked.');

  const participantRow = db
    .prepare('SELECT * FROM participants WHERE game_id = ? AND user_id = ?')
    .get(game.id, userId);
  if (!participantRow) throw new Error('Join this game before placing trades.');

  const market = marketRelay.getMarket(payload.symbolId || payload.ticker);
  if (!market) throw new Error('Market symbol not found or not available.');
  if (!game.allowedCategories.includes(market.category)) {
    throw new Error(`Asset category "${market.category}" is not enabled in this game.`);
  }

  const side = payload.side === 'short' || payload.side === 'sell' ? 'short' : 'long';
  const existingPos = db
    .prepare('SELECT * FROM positions WHERE participant_id = ? AND symbol_id = ?')
    .get(participantRow.id, market.id);
  const isOppositePos = Boolean(existingPos && existingPos.side !== side);

  const orderType = ['market', 'limit', 'stop'].includes(payload.orderType) ? payload.orderType : 'market';
  if (orderType !== 'market' && !game.allowLimitOrders) {
    throw new Error('Limit and Stop orders are disabled in this game.');
  }

  const rationale = String(payload.rationale || '').trim().slice(0, 400);
  if (game.rationaleMode === 'required' && !payload.reduceOnly && rationale.length < 5) {
    throw new Error('This game requires a brief trade thesis / rationale (at least 5 characters) before opening a position.');
  }

  const refPrice =
    orderType === 'limit'
      ? Number(payload.limitPrice)
      : orderType === 'stop'
      ? Number(payload.stopPrice)
      : market.markPx || market.price;
  if (!Number.isFinite(refPrice) || refPrice <= 0) {
    throw new Error('Please enter a valid target price.');
  }

  const maxLev = Math.min(game.marginEnabled ? game.maxLeverage : 1, market.maxLeverage || 20);
  const leverage = Math.min(maxLev, Math.max(1, Number(payload.leverage) || 1));

  let qty = Number(payload.qty);
  let derivedFromUsd = false;
  if (!Number.isFinite(qty) || qty <= 0) {
    const notionalUsd = Number(payload.notionalUsd);
    const marginUsd = Number(payload.marginUsd);
    if (Number.isFinite(notionalUsd) && notionalUsd > 0) { qty = notionalUsd / refPrice; derivedFromUsd = true; }
    else if (Number.isFinite(marginUsd) && marginUsd > 0) { qty = (marginUsd * leverage) / refPrice; derivedFromUsd = true; }
  }
  qty = derivedFromUsd ? Math.floor(qty * 1e6) / 1e6 : Number(qty.toFixed(6));
  if (!Number.isFinite(qty) || qty <= 0) {
    throw new Error('Enter a valid order size (shares or USD amount).');
  }

  const reduceOnlyFlag = Boolean(payload.reduceOnly);
  const netNewQty = isOppositePos ? (reduceOnlyFlag ? 0 : Math.max(0, qty - existingPos.qty)) : qty;
  if (netNewQty > 1e-9) {
    if (market.tradable === false) {
      throw new Error(`${market.ticker} has insufficient live liquidity right now for new entries.`);
    }
    if (market.leveragedEtf && !game.marginEnabled) {
      throw new Error(`${market.ticker} is a leveraged ETF and is disabled in Cash Only (1×) competitions.`);
    }
    if (market.inverseEtf && !game.allowShorting) {
      throw new Error(`${market.ticker} is an inverse/short ETF and is disabled when short selling is off.`);
    }
  }

  const stopLoss = payload.stopLoss != null && payload.stopLoss !== '' ? Number(payload.stopLoss) : null;
  const takeProfit = payload.takeProfit != null && payload.takeProfit !== '' ? Number(payload.takeProfit) : null;

  if (orderType === 'market') {
    const fill = executeMarketFill(
      db,
      gameRow,
      participantRow,
      market,
      {
        side,
        qty,
        leverage,
        stopLoss,
        takeProfit,
        reduceOnly: reduceOnlyFlag,
        rationale,
      },
      marketRelay
    );
    return { status: 'filled', ...fill };
  }

  // Pre-validate pending Limit / Stop order (open cap, reduceOnly, flips, SL/TP, and reserved cash/position cap)
  const openOrdersList = db
    .prepare("SELECT * FROM orders WHERE participant_id = ? AND status = 'open'")
    .all(participantRow.id);
  if (openOrdersList.length >= 50) {
    throw new Error('Maximum of 50 open pending orders per competition reached. Cancel an existing order first.');
  }

  if (reduceOnlyFlag && !isOppositePos) {
    throw new Error('Reduce-only order requires an existing opposite-side position.');
  }

  if (netNewQty > 1e-9) {
    if (side === 'short' && !game.allowShorting) {
      throw new Error('Short selling is disabled in this game.');
    }
    if (stopLoss !== null) {
      if (!Number.isFinite(stopLoss) || stopLoss <= 0) throw new Error('Invalid Stop-Loss price.');
      if (side === 'long' && stopLoss >= refPrice) throw new Error('For a Long order, Stop-Loss must be below the target price.');
      if (side === 'short' && stopLoss <= refPrice) throw new Error('For a Short order, Stop-Loss must be above the target price.');
    }
    if (takeProfit !== null) {
      if (!Number.isFinite(takeProfit) || takeProfit <= 0) throw new Error('Invalid Take-Profit price.');
      if (side === 'long' && takeProfit <= refPrice) throw new Error('For a Long order, Take-Profit must be above the target price.');
      if (side === 'short' && takeProfit >= refPrice) throw new Error('For a Short order, Take-Profit must be below the target price.');
    }

    const acct = computeAccountState(db, gameRow, participantRow, marketRelay);
    if (game.marginMode === 'cross' && acct.totalMaintenanceMargin > 0 && acct.equity <= acct.totalMaintenanceMargin) {
      throw new Error('Account is at or below cross-margin maintenance requirement.');
    }
    const feeRate = (game.feeBps || 0) / 10_000;
    let reservedCash = 0;
    let reservedSameSymMargin = 0;
    for (const oo of openOrdersList) {
      if (oo.reduce_only) continue;
      const oPx = Number(oo.limit_price || oo.stop_price || 0);
      const oNotional = Number(oo.qty) * oPx;
      const oMargin = oNotional / Math.max(1, Number(oo.leverage) || 1);
      reservedCash += oMargin + oNotional * feeRate;
      if (oo.symbol_id === market.id && oo.side === side) reservedSameSymMargin += oMargin;
    }

    const estNotional = netNewQty * refPrice;
    const estMargin = estNotional / leverage;
    const estFee = estNotional * feeRate;
    const baseAvail =
      game.marginMode === 'cross'
        ? Math.min(Math.max(0, acct.cashBalance), Math.max(0, acct.equity - acct.marginUsed))
        : Math.max(0, acct.cashBalance);
    const freeCashAfterReserves = Math.max(0, baseAvail - reservedCash);
    if (estMargin + estFee > freeCashAfterReserves + 1e-6) {
      throw new Error(`Insufficient cash after existing open orders. Needs $${(estMargin + estFee).toFixed(2)}, free available $${freeCashAfterReserves.toFixed(2)}.`);
    }
    const maxCol = acct.equity * (game.maxPositionPct / 100);
    const projectedCol = (existingPos && existingPos.side === side ? existingPos.allocated_margin : 0) + reservedSameSymMargin + estMargin;
    if (acct.equity <= 0 || projectedCol > maxCol + 0.01) {
      throw new Error(`Order exceeds this game's max single-position limit (${game.maxPositionPct}% of equity).`);
    }
  }

  const orderId = uid('ord');
  const now = Date.now();
  db.prepare(
    `INSERT INTO orders (
      id, participant_id, game_id, symbol_id, ticker, side, order_type, qty,
      limit_price, stop_price, leverage, stop_loss, take_profit, reduce_only,
      rationale, status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`
  ).run(
    orderId, participantRow.id, game.id, market.id, market.ticker, side, orderType, qty,
    orderType === 'limit' ? refPrice : null,
    orderType === 'stop' ? refPrice : null,
    leverage, stopLoss, takeProfit, reduceOnlyFlag ? 1 : 0, rationale, now, now
  );

  evaluatePendingOrdersAndRisk(db, marketRelay, now, game.id);
  const latestOrder = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  return { status: latestOrder.status, order: latestOrder };
}

function updatePositionRisk(db, userId, gameId, positionId, { stopLoss, takeProfit }, marketRelay) {
  const gameRow = db.prepare('SELECT * FROM games WHERE id = ?').get(gameId);
  if (!gameRow) throw new Error('Game not found.');
  const game = formatGame(gameRow);
  if (game.status !== 'active') throw new Error(`Cannot edit SL/TP while game is ${game.status}.`);

  const participant = db.prepare('SELECT * FROM participants WHERE game_id = ? AND user_id = ?').get(gameId, userId);
  if (!participant) throw new Error('Participant not found.');
  const pos = db.prepare('SELECT * FROM positions WHERE id = ? AND participant_id = ?').get(positionId, participant.id);
  if (!pos) throw new Error('Position not found.');

  const m = marketRelay.getMarket(pos.symbol_id) || marketRelay.getMarket(pos.ticker);
  const px = m ? m.markPx || m.price : pos.entry_price;
  const sl = stopLoss === undefined ? pos.stop_loss : (stopLoss === '' || stopLoss === null ? null : Number(stopLoss));
  const tp = takeProfit === undefined ? pos.take_profit : (takeProfit === '' || takeProfit === null ? null : Number(takeProfit));

  if (sl !== null) {
    if (!Number.isFinite(sl) || sl <= 0) throw new Error('Invalid Stop-Loss price.');
    if (pos.side === 'long' && sl >= px) throw new Error('Stop-Loss for a Long must be below current mark price.');
    if (pos.side === 'short' && sl <= px) throw new Error('Stop-Loss for a Short must be above current mark price.');
  }
  if (tp !== null) {
    if (!Number.isFinite(tp) || tp <= 0) throw new Error('Invalid Take-Profit price.');
    if (pos.side === 'long' && tp <= px) throw new Error('Take-Profit for a Long must be above current mark price.');
    if (pos.side === 'short' && tp >= px) throw new Error('Take-Profit for a Short must be below current mark price.');
  }

  db.prepare('UPDATE positions SET stop_loss = ?, take_profit = ?, updated_at = ? WHERE id = ?').run(sl, tp, Date.now(), pos.id);
  return db.prepare('SELECT * FROM positions WHERE id = ?').get(pos.id);
}

function closePosition(db, userId, gameId, positionId, ratio = 1, marketRelay) {
  const gameRow = db.prepare('SELECT * FROM games WHERE id = ?').get(gameId);
  if (!gameRow) throw new Error('Game not found.');
  const game = formatGame(gameRow);
  if (game.status !== 'active') throw new Error(`Cannot close position while game is ${game.status}.`);

  const participant = db.prepare('SELECT * FROM participants WHERE game_id = ? AND user_id = ?').get(gameId, userId);
  if (!participant) throw new Error('Participant not found.');
  const pos = db.prepare('SELECT * FROM positions WHERE id = ? AND participant_id = ?').get(positionId, participant.id);
  if (!pos) throw new Error('Position not found.');

  const m = marketRelay.getMarket(pos.symbol_id) || marketRelay.getMarket(pos.ticker);
  if (!m) throw new Error('Live price unavailable for this asset.');

  const rawRatio = ratio === undefined || ratio === null ? 1 : Number(ratio);
  if (!Number.isFinite(rawRatio) || rawRatio <= 0) {
    throw new Error('Close ratio must be greater than zero.');
  }
  const frac = Math.min(1, Math.max(0.01, rawRatio));
  const closeQty = frac >= 0.999 ? pos.qty : Number((pos.qty * frac).toFixed(6));
  if (closeQty <= 0) throw new Error('Close quantity is too small.');
  const oppSide = pos.side === 'long' ? 'short' : 'long';

  return executeMarketFill(
    db,
    gameRow,
    participant,
    m,
    { side: oppSide, qty: closeQty, reduceOnly: true, rationale: frac >= 0.999 ? 'Closed position' : `Partial close (${Math.round(frac * 100)}%)` },
    marketRelay
  );
}

function cancelOrder(db, userId, gameId, orderId) {
  const gameRow = db.prepare('SELECT * FROM games WHERE id = ?').get(gameId);
  if (!gameRow) throw new Error('Game not found.');
  const game = formatGame(gameRow);
  if (game.status !== 'active') throw new Error(`Cannot cancel order while game is ${game.status}.`);

  const participant = db.prepare('SELECT * FROM participants WHERE game_id = ? AND user_id = ?').get(gameId, userId);
  if (!participant) throw new Error('Participant not found.');
  const ord = db.prepare('SELECT * FROM orders WHERE id = ? AND participant_id = ?').get(orderId, participant.id);
  if (!ord) throw new Error('Order not found.');
  if (ord.status !== 'open') throw new Error('Order is no longer open.');
  db.prepare("UPDATE orders SET status = 'canceled', updated_at = ? WHERE id = ?").run(Date.now(), orderId);
  return { ok: true };
}

function resetParticipantAccount(db, gameId, participantId, marketRelay) {
  if (typeof participantId !== 'string' || !participantId.trim()) {
    throw new Error('Participant ID is required.');
  }
  const cleanPartId = participantId.trim();
  return withTransaction(db, () => {
    const gameRow = db.prepare('SELECT * FROM games WHERE id = ?').get(gameId);
    if (!gameRow) throw new Error('Game not found.');
    const part = db.prepare('SELECT * FROM participants WHERE id = ? AND game_id = ?').get(cleanPartId, gameId);
    if (!part) throw new Error('Participant not found.');

    const now = Date.now();
    db.prepare('DELETE FROM positions WHERE participant_id = ?').run(cleanPartId);
    db.prepare('DELETE FROM equity_snapshots WHERE participant_id = ?').run(cleanPartId);
    db.prepare('DELETE FROM funding_logs WHERE participant_id = ?').run(cleanPartId);
    db.prepare("UPDATE orders SET status = 'canceled', updated_at = ? WHERE participant_id = ? AND status = 'open'").run(now, cleanPartId);
    db.prepare(
      `UPDATE participants
       SET cash_balance = ?, realized_pnl = 0, total_fees_paid = 0, total_funding_paid = 0,
           trade_count = 0, win_count = 0, loss_count = 0, liquidation_count = 0,
           peak_equity = ?, max_drawdown_pct = 0, reset_count = reset_count + 1
       WHERE id = ?`
    ).run(gameRow.starting_cash, gameRow.starting_cash, cleanPartId);

    const benchPx = marketRelay ? marketRelay.getBenchmarkPrice(gameRow.benchmark_symbol || 'SP500') : null;
    db.prepare(
      `INSERT INTO equity_snapshots (participant_id, game_id, equity, cash_balance, unrealized_pnl, benchmark_px, recorded_at)
       VALUES (?, ?, ?, ?, 0, ?, ?)`
    ).run(cleanPartId, gameId, gameRow.starting_cash, gameRow.starting_cash, benchPx, now);
    return { ok: true };
  });
}

function freezeEndedGame(db, gameRowOrId, marketRelay, now = Date.now()) {
  const gameRow = typeof gameRowOrId === 'string'
    ? db.prepare('SELECT * FROM games WHERE id = ?').get(gameRowOrId)
    : gameRowOrId;
  if (!gameRow) throw new Error('Game not found.');
  if (gameRow.status === 'ended') return formatGame(gameRow);
  return withTransaction(db, () => {
    const freshGame = db.prepare('SELECT * FROM games WHERE id = ?').get(gameRow.id);
    if (!freshGame) throw new Error('Game not found.');
    if (freshGame.status === 'ended') return formatGame(freshGame);
    const benchEndPx = marketRelay ? marketRelay.getBenchmarkPrice(freshGame.benchmark_symbol || 'SP500') : null;
    // Capture final live end-of-game marks even if Date.now() >= end_at
    const allParts = db.prepare('SELECT * FROM participants WHERE game_id = ?').all(freshGame.id);
    for (const p of allParts) {
      recordSnapshot(db, freshGame, p, marketRelay, now, { useLiveMarks: true });
    }
    db.prepare("UPDATE games SET status = 'ended', benchmark_end_px = COALESCE(benchmark_end_px, ?) WHERE id = ?").run(
      benchEndPx,
      freshGame.id
    );
    db.prepare("UPDATE orders SET status = 'expired', updated_at = ? WHERE game_id = ? AND status = 'open'").run(now, freshGame.id);
    return formatGame(db.prepare('SELECT * FROM games WHERE id = ?').get(freshGame.id));
  });
}

function liquidatePosition(db, gameRow, participantRow, pos, fillPrice, marketRelay, now = Date.now()) {
  return withTransaction(db, () => {
    const freshPart = db.prepare('SELECT * FROM participants WHERE id = ?').get(participantRow.id);
    const freshPos = db.prepare('SELECT * FROM positions WHERE id = ?').get(pos.id);
    if (!freshPart || !freshPos) return;

    const dir = freshPos.side === 'short' ? -1 : 1;
    const grossPnl = (fillPrice - freshPos.entry_price) * freshPos.qty * dir;
    const funding = Number(freshPos.accumulated_funding || 0);
    const entryFee = Number(freshPos.entry_fee || 0);
    const netPnl = grossPnl - funding;

    db.prepare('DELETE FROM positions WHERE id = ?').run(freshPos.id);
    const remainingPosCount = db.prepare('SELECT COUNT(*) AS c FROM positions WHERE participant_id = ?').get(freshPart.id).c;

    let cashDelta;
    let recordedPnl;
    if (freshPos.margin_mode === 'isolated') {
      const remainingEquity = Math.max(0, freshPos.allocated_margin + netPnl);
      cashDelta = remainingEquity;
      recordedPnl = remainingEquity - freshPos.allocated_margin;
    } else {
      cashDelta = freshPos.allocated_margin + netPnl;
      recordedPnl = netPnl;
    }

    const prevCash = Number(freshPart.cash_balance);
    const rawNextCash = prevCash + cashDelta;
    let nextCash;
    if (freshPos.margin_mode === 'cross' && remainingPosCount > 0) {
      nextCash = rawNextCash;
    } else {
      nextCash = Math.max(0, rawNextCash);
      if (freshPos.margin_mode !== 'isolated' && rawNextCash < 0) {
        recordedPnl = -prevCash - freshPos.allocated_margin;
      }
    }

    const economicPnl = recordedPnl - entryFee;
    const winDelta = economicPnl > 0.0001 ? 1 : 0;
    const lossDelta = economicPnl <= 0.0001 ? 1 : 0;
    db.prepare(
      `UPDATE participants
       SET cash_balance = ?, realized_pnl = realized_pnl + ?, trade_count = trade_count + 1,
           win_count = win_count + ?, loss_count = loss_count + ?, liquidation_count = liquidation_count + 1
       WHERE id = ?`
    ).run(nextCash, economicPnl, winDelta, lossDelta, freshPart.id);

    db.prepare(
      `INSERT INTO trades (id, participant_id, game_id, order_id, symbol_id, ticker, action, side, qty, price, notional, leverage, fee, realized_pnl, rationale, created_at)
       VALUES (?, ?, ?, NULL, ?, ?, 'liquidation', ?, ?, ?, ?, ?, 0, ?, 'Automatic margin liquidation', ?)`
    ).run(
      uid('trd'), freshPart.id, gameRow.id, freshPos.symbol_id, freshPos.ticker,
      freshPos.side === 'long' ? 'short' : 'long', freshPos.qty, fillPrice, freshPos.qty * fillPrice,
      freshPos.leverage, economicPnl, now
    );

    recordSnapshot(db, gameRow, db.prepare('SELECT * FROM participants WHERE id = ?').get(freshPart.id), marketRelay, now);
  });
}

function evaluatePendingOrdersAndRisk(db, marketRelay, now = Date.now(), onlyGameId = null) {
  const events = [];
  const games = onlyGameId
    ? db.prepare("SELECT * FROM games WHERE status = 'active' AND id = ?").all(onlyGameId)
    : db.prepare("SELECT * FROM games WHERE status = 'active'").all();

  for (const gameRow of games) {
    const game = formatGame(gameRow);
    if (now >= gameRow.end_at) {
      freezeEndedGame(db, gameRow, marketRelay, now);
      events.push({ type: 'game_ended', gameId: gameRow.id });
      continue;
    }
    if (now < gameRow.start_at) continue;

    // 1. Evaluate pending Limit & Stop orders (atomic fill + status transition)
    const openOrders = db
      .prepare("SELECT * FROM orders WHERE game_id = ? AND status = 'open' ORDER BY created_at ASC")
      .all(gameRow.id);

    for (const ord of openOrders) {
      const m = marketRelay.getMarket(ord.symbol_id) || marketRelay.getMarket(ord.ticker);
      if (!m) continue;
      const px = m.markPx || m.price;
      let triggered = false;
      if (ord.order_type === 'limit') {
        if (ord.side === 'long' && px <= ord.limit_price) triggered = true;
        if (ord.side === 'short' && px >= ord.limit_price) triggered = true;
      } else if (ord.order_type === 'stop') {
        if (ord.side === 'long' && px >= ord.stop_price) triggered = true;
        if (ord.side === 'short' && px <= ord.stop_price) triggered = true;
      }
      if (!triggered) continue;

      const part = db.prepare('SELECT * FROM participants WHERE id = ?').get(ord.participant_id);
      if (!part) continue;
      try {
        const filled = withTransaction(db, () => {
          const upd = db.prepare("UPDATE orders SET status = 'filled', updated_at = ? WHERE id = ? AND status = 'open'").run(now, ord.id);
          if (!upd.changes) return false;
          executeMarketFill(
            db,
            gameRow,
            part,
            m,
            {
              orderId: ord.id,
              side: ord.side,
              qty: ord.qty,
              leverage: ord.leverage,
              fillPrice: px,
              stopLoss: ord.stop_loss,
              takeProfit: ord.take_profit,
              reduceOnly: Boolean(ord.reduce_only),
              rationale: ord.rationale,
              now,
            },
            marketRelay
          );
          return true;
        });
        if (filled) {
          events.push({ type: 'order_filled', gameId: gameRow.id, participantId: part.id, orderId: ord.id, ticker: ord.ticker });
        }
      } catch (err) {
        db.prepare("UPDATE orders SET status = 'rejected', reject_reason = ?, updated_at = ? WHERE id = ? AND status = 'open'").run(
          String(err.message || 'Execution rejected').slice(0, 200),
          now,
          ord.id
        );
      }
    }

    // 2a. Evaluate Isolated Margin Liquidations FIRST
    const positionsPre = db.prepare('SELECT * FROM positions WHERE game_id = ?').all(gameRow.id);
    for (const pos of positionsPre) {
      if (pos.margin_mode !== 'isolated' || (pos.leverage <= 1 && pos.side === 'long')) continue;
      const m = marketRelay.getMarket(pos.symbol_id) || marketRelay.getMarket(pos.ticker);
      if (!m) continue;
      const px = m.markPx || m.price;
      const metrics = computePositionMetrics(pos, px, game);
      if (metrics.positionEquity <= metrics.maintenanceMargin) {
        const part = db.prepare('SELECT * FROM participants WHERE id = ?').get(pos.participant_id);
        if (!part) continue;
        liquidatePosition(db, gameRow, part, pos, px, marketRelay, now);
        events.push({ type: 'liquidation', gameId: gameRow.id, participantId: part.id, ticker: pos.ticker, price: px });
      }
    }

    // 2b. Evaluate Cross-Margin Account Liquidations BEFORE Stop-Loss/Take-Profit on price gaps
    if (game.marginMode === 'cross') {
      const parts = db.prepare('SELECT * FROM participants WHERE game_id = ?').all(gameRow.id);
      for (const part of parts) {
        const initState = computeAccountState(db, gameRow, part, marketRelay);
        const maxSteps = Math.max(20, initState.positions.length + 1);
        for (let guard = 0; guard < maxSteps; guard++) {
          const latestPart = db.prepare('SELECT * FROM participants WHERE id = ?').get(part.id);
          const state = computeAccountState(db, gameRow, latestPart, marketRelay);
          const hasRisky = state.positions.some((p) => p.leverage > 1 || p.side === 'short') || state.cashBalance < 0;
          if (state.positions.length === 0 || !hasRisky || state.totalMaintenanceMargin <= 0 || state.equity > state.totalMaintenanceMargin) break;
          const worst = [...state.positions].sort((a, b) => a.netUnrealizedPnl - b.netUnrealizedPnl)[0];
          const rawPos = db.prepare('SELECT * FROM positions WHERE id = ?').get(worst.id);
          if (!rawPos) break;
          liquidatePosition(db, gameRow, latestPart, rawPos, worst.markPrice, marketRelay, now);
          events.push({ type: 'liquidation', gameId: gameRow.id, participantId: part.id, ticker: worst.ticker, price: worst.markPrice });
        }
      }
    }

    // 3. Evaluate Stop-Loss & Take-Profit on surviving positions
    const positions = db.prepare('SELECT * FROM positions WHERE game_id = ?').all(gameRow.id);
    for (const pos of positions) {
      const m = marketRelay.getMarket(pos.symbol_id) || marketRelay.getMarket(pos.ticker);
      if (!m) continue;
      const px = m.markPx || m.price;
      const part = db.prepare('SELECT * FROM participants WHERE id = ?').get(pos.participant_id);
      if (!part) continue;

      const hitSl =
        pos.stop_loss != null &&
        ((pos.side === 'long' && px <= pos.stop_loss) || (pos.side === 'short' && px >= pos.stop_loss));
      if (hitSl) {
        executeMarketFill(
          db,
          gameRow,
          part,
          m,
          {
            side: pos.side === 'long' ? 'short' : 'long',
            qty: pos.qty,
            fillPrice: px,
            reduceOnly: true,
            actionLabel: 'stop_loss',
            rationale: `Stop-Loss triggered at ${px.toFixed(px < 10 ? 4 : 2)}`,
            now,
          },
          marketRelay
        );
        events.push({ type: 'stop_loss', gameId: gameRow.id, participantId: part.id, ticker: pos.ticker, price: px });
        continue;
      }

      const hitTp =
        pos.take_profit != null &&
        ((pos.side === 'long' && px >= pos.take_profit) || (pos.side === 'short' && px <= pos.take_profit));
      if (hitTp) {
        executeMarketFill(
          db,
          gameRow,
          part,
          m,
          {
            side: pos.side === 'long' ? 'short' : 'long',
            qty: pos.qty,
            fillPrice: px,
            reduceOnly: true,
            actionLabel: 'take_profit',
            rationale: `Take-Profit triggered at ${px.toFixed(px < 10 ? 4 : 2)}`,
            now,
          },
          marketRelay
        );
        events.push({ type: 'take_profit', gameId: gameRow.id, participantId: part.id, ticker: pos.ticker, price: px });
      }
    }

    // 4. Persist live peak_equity & max_drawdown_pct high-water marks
    const allParts = db.prepare('SELECT * FROM participants WHERE game_id = ?').all(gameRow.id);
    for (const part of allParts) {
      const st = computeAccountState(db, gameRow, part, marketRelay);
      if (st.peakEquity > Number(part.peak_equity || 0) + 0.01 || st.maxDrawdownPct > Number(part.max_drawdown_pct || 0) + 0.01) {
        db.prepare('UPDATE participants SET peak_equity = ?, max_drawdown_pct = ? WHERE id = ?').run(
          st.peakEquity,
          st.maxDrawdownPct,
          part.id
        );
      }
    }
  }

  return events;
}

function applyHourlyFunding(db, marketRelay, now = Date.now()) {
  return withTransaction(db, () => {
    const games = db.prepare("SELECT * FROM games WHERE status = 'active' AND funding_enabled = 1").all();
    let count = 0;

    for (const gameRow of games) {
      if (now < gameRow.start_at || now >= gameRow.end_at) continue;
      const positions = db.prepare('SELECT * FROM positions WHERE game_id = ?').all(gameRow.id);
      for (const pos of positions) {
        const m = marketRelay.getMarket(pos.symbol_id) || marketRelay.getMarket(pos.ticker);
        if (!m || !m.funding) continue;
        const px = m.markPx || m.price;
        const notional = px * pos.qty;
        const payment = notional * Number(m.funding) * (pos.side === 'long' ? 1 : -1);
        if (Math.abs(payment) < 1e-6) continue;

        db.prepare('UPDATE positions SET accumulated_funding = accumulated_funding + ?, updated_at = ? WHERE id = ?').run(
          payment, now, pos.id
        );
        db.prepare('UPDATE participants SET total_funding_paid = total_funding_paid + ? WHERE id = ?').run(
          payment, pos.participant_id
        );
        db.prepare(
          `INSERT INTO funding_logs (participant_id, game_id, position_id, symbol_id, ticker, funding_rate, notional, payment, applied_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(pos.participant_id, gameRow.id, pos.id, pos.symbol_id, pos.ticker, m.funding, notional, payment, now);
        count++;
      }
    }
    return count;
  });
}

function recordAllSnapshots(db, marketRelay, now = Date.now()) {
  return withTransaction(db, () => {
    const games = db.prepare("SELECT * FROM games WHERE status = 'active'").all();
    let count = 0;
    for (const gameRow of games) {
      if (now < gameRow.start_at || now >= gameRow.end_at) continue;
      const parts = db.prepare('SELECT * FROM participants WHERE game_id = ?').all(gameRow.id);
      for (const part of parts) {
        recordSnapshot(db, gameRow, part, marketRelay, now);
        count++;
      }
    }
    return count;
  });
}

function computeSharpeFromSnapshots(snaps) {
  if (!snaps || snaps.length < 4) return null;
  const spanMs = snaps[snaps.length - 1].recorded_at - snaps[0].recorded_at;
  // Require at least 1 hour of history to prevent micro-interval Sharpe explosions
  if (spanMs < 3600_000) return null;

  // Bucket into hourly bins (or daily bins if span > 10 days)
  const bucketMs = spanMs > 10 * 86_400_000 ? 86_400_000 : 3600_000;
  const buckets = new Map();
  for (const s of snaps) {
    const key = Math.floor(s.recorded_at / bucketMs);
    buckets.set(key, { equity: Number(s.equity), ts: Number(s.recorded_at) });
  }
  const ordered = Array.from(buckets.entries()).sort((a, b) => a[0] - b[0]);
  if (ordered.length < 3) return null;

  const obs = [];
  for (let i = 1; i < ordered.length; i++) {
    const [, prev] = ordered[i - 1];
    const [, cur] = ordered[i];
    const dt = (cur.ts - prev.ts) / bucketMs;
    if (prev.equity <= 0 || dt < 0.1) continue;
    obs.push({ r: (cur.equity - prev.equity) / prev.equity, dt });
  }
  if (obs.length < 2) return null;
  const totalDt = obs.reduce((s, o) => s + o.dt, 0);
  if (totalDt <= 0) return null;
  const mu = obs.reduce((s, o) => s + o.r, 0) / totalDt;
  const variance = obs.reduce((s, o) => s + ((o.r - mu * o.dt) ** 2) / o.dt, 0) / (obs.length - 1);
  const std = Math.sqrt(variance);
  if (std < 1e-8) return null;

  const periodsPerYear = bucketMs === 86_400_000 ? 365 : 365 * 24;
  const sharpe = (mu / std) * Math.sqrt(periodsPerYear);
  return Math.max(-10, Math.min(10, Number(sharpe.toFixed(2))));
}

function getLeaderboard(db, gameId, marketRelay, { sortBy = 'return', viewerId = null } = {}) {
  const gameRow = db.prepare('SELECT * FROM games WHERE id = ?').get(gameId);
  if (!gameRow) throw new Error('Game not found.');
  const game = formatGame(gameRow);
  const isHost = viewerId && viewerId === game.creatorId;

  const rows = db
    .prepare(
      `SELECT p.*, u.username, u.display_name, u.role
       FROM participants p
       JOIN users u ON u.id = p.user_id
       WHERE p.game_id = ?`
    )
    .all(game.id);

  const entries = rows.map((row) => {
    const state = computeAccountState(db, gameRow, row, marketRelay);
    const snaps = db
      .prepare('SELECT equity, recorded_at FROM equity_snapshots WHERE participant_id = ? ORDER BY recorded_at ASC, id ASC')
      .all(row.id);
    const sharpe = computeSharpeFromSnapshots(snaps);
    const closedTrades = state.winCount + state.lossCount;
    const winRatePct = closedTrades > 0 ? (state.winCount / closedTrades) * 100 : null;
    const canSeePositions = isHost || game.portfolioVisibility === 'visible' || viewerId === row.user_id;

    return {
      participantId: row.id,
      userId: row.user_id,
      username: row.username,
      displayName: row.display_name,
      teamName: row.team_name || '',
      equity: state.equity,
      cashBalance: state.cashBalance,
      marginUsed: state.marginUsed,
      effectiveLeverage: state.effectiveLeverage,
      totalReturnDollar: state.totalReturnDollar,
      totalReturnPct: state.totalReturnPct,
      change24hPct: state.change24hPct,
      sharpeRatio: sharpe,
      maxDrawdownPct: state.maxDrawdownPct,
      tradeCount: state.tradeCount,
      winRatePct,
      liquidationCount: state.liquidationCount,
      openPositionsCount: state.positions.length,
      positions: canSeePositions ? state.positions : undefined,
      joinedAt: row.joined_at,
    };
  });

  entries.sort((a, b) => {
    if (sortBy === 'sharpe') return (b.sharpeRatio ?? -999) - (a.sharpeRatio ?? -999);
    if (sortBy === 'drawdown') return a.maxDrawdownPct - b.maxDrawdownPct;
    if (sortBy === 'winrate') return (b.winRatePct ?? -1) - (a.winRatePct ?? -1);
    return b.equity - a.equity;
  });

  return entries.map((e, i) => ({ rank: i + 1, ...e }));
}

function exportGameCsv(db, gameId, marketRelay) {
  const board = getLeaderboard(db, gameId, marketRelay, { sortBy: 'return' });
  const header = [
    'Rank', 'Nickname', 'Username', 'Team', 'Equity (USD)', 'Return (%)', 'Return (USD)',
    'Cash (USD)', 'Margin Used (USD)', 'Sharpe Ratio', 'Max Drawdown (%)', 'Trades',
    'Win Rate (%)', 'Liquidations', 'Open Positions',
  ];
  const lines = [header.join(',')];
  for (const r of board) {
    lines.push(
      [
        r.rank, r.displayName, r.username, r.teamName,
        r.equity.toFixed(2), r.totalReturnPct.toFixed(2), r.totalReturnDollar.toFixed(2),
        r.cashBalance.toFixed(2), r.marginUsed.toFixed(2),
        r.sharpeRatio ?? '', r.maxDrawdownPct.toFixed(2), r.tradeCount,
        r.winRatePct != null ? r.winRatePct.toFixed(1) : '', r.liquidationCount, r.openPositionsCount,
      ].map(csvSafeCell).join(',')
    );
  }
  return '\uFEFF' + lines.join('\n');
}

function exportTradesCsv(db, gameId) {
  const rows = db
    .prepare(
      `SELECT t.*, u.display_name, u.username, p.team_name
       FROM trades t
       JOIN participants p ON p.id = t.participant_id
       JOIN users u ON u.id = p.user_id
       WHERE t.game_id = ?
       ORDER BY t.created_at DESC`
    )
    .all(gameId);

  const header = [
    'Timestamp (ISO)', 'Nickname', 'Username', 'Team', 'Ticker', 'Action', 'Side',
    'Qty', 'Fill Price', 'Notional (USD)', 'Leverage', 'Fee (USD)', 'Realized P/L (USD)', 'Trade Rationale',
  ];
  const lines = [header.join(',')];
  for (const r of rows) {
    lines.push(
      [
        new Date(r.created_at).toISOString(), r.display_name, r.username, r.team_name || '',
        r.ticker, r.action, r.side, r.qty, r.price, r.notional.toFixed(2),
        `${Number(r.leverage).toFixed(1)}x`, r.fee.toFixed(2), r.realized_pnl.toFixed(2), r.rationale || '',
      ].map(csvSafeCell).join(',')
    );
  }
  return '\uFEFF' + lines.join('\n');
}

module.exports = {
  VALID_CATEGORIES,
  csvSafeCell,
  formatGame,
  computePositionMetrics,
  computeAccountState,
  createGame,
  deleteGame,
  joinGame,
  placeOrder,
  updatePositionRisk,
  closePosition,
  cancelOrder,
  resetParticipantAccount,
  freezeEndedGame,
  evaluatePendingOrdersAndRisk,
  applyHourlyFunding,
  recordSnapshot,
  recordAllSnapshots,
  computeSharpeFromSnapshots,
  getLeaderboard,
  exportGameCsv,
  exportTradesCsv,
};
