'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const DEFAULT_DB_PATH = process.env.MARKETARENA_DB || path.join(__dirname, '..', 'data', 'marketarena.sqlite');

function createDatabase(dbPath = DEFAULT_DB_PATH) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      display_name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'student',
      password_hash TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS games (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      join_code TEXT NOT NULL UNIQUE COLLATE NOCASE,
      visibility TEXT NOT NULL DEFAULT 'private',
      creator_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      start_at INTEGER NOT NULL,
      end_at INTEGER NOT NULL,
      starting_cash REAL NOT NULL DEFAULT 100000,
      margin_enabled INTEGER NOT NULL DEFAULT 1,
      margin_mode TEXT NOT NULL DEFAULT 'isolated',
      max_leverage REAL NOT NULL DEFAULT 5,
      maintenance_margin_rate REAL NOT NULL DEFAULT 0.05,
      allow_shorting INTEGER NOT NULL DEFAULT 1,
      allow_limit_orders INTEGER NOT NULL DEFAULT 1,
      fee_bps REAL NOT NULL DEFAULT 5,
      funding_enabled INTEGER NOT NULL DEFAULT 1,
      max_position_pct REAL NOT NULL DEFAULT 50,
      allowed_categories TEXT NOT NULL DEFAULT '["stock","index"]',
      rationale_mode TEXT NOT NULL DEFAULT 'optional',
      portfolio_visibility TEXT NOT NULL DEFAULT 'hidden',
      allow_reset INTEGER NOT NULL DEFAULT 0,
      benchmark_symbol TEXT NOT NULL DEFAULT 'SP500',
      benchmark_start_px REAL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (creator_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS participants (
      id TEXT PRIMARY KEY,
      game_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      team_name TEXT NOT NULL DEFAULT '',
      cash_balance REAL NOT NULL,
      realized_pnl REAL NOT NULL DEFAULT 0,
      total_fees_paid REAL NOT NULL DEFAULT 0,
      total_funding_paid REAL NOT NULL DEFAULT 0,
      trade_count INTEGER NOT NULL DEFAULT 0,
      win_count INTEGER NOT NULL DEFAULT 0,
      loss_count INTEGER NOT NULL DEFAULT 0,
      liquidation_count INTEGER NOT NULL DEFAULT 0,
      peak_equity REAL NOT NULL,
      max_drawdown_pct REAL NOT NULL DEFAULT 0,
      reset_count INTEGER NOT NULL DEFAULT 0,
      joined_at INTEGER NOT NULL,
      UNIQUE(game_id, user_id),
      FOREIGN KEY (game_id) REFERENCES games(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS positions (
      id TEXT PRIMARY KEY,
      participant_id TEXT NOT NULL,
      game_id TEXT NOT NULL,
      symbol_id TEXT NOT NULL,
      ticker TEXT NOT NULL,
      company_name TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'stock',
      side TEXT NOT NULL,
      qty REAL NOT NULL,
      entry_price REAL NOT NULL,
      leverage REAL NOT NULL DEFAULT 1,
      margin_mode TEXT NOT NULL DEFAULT 'isolated',
      allocated_margin REAL NOT NULL,
      stop_loss REAL,
      take_profit REAL,
      accumulated_funding REAL NOT NULL DEFAULT 0,
      rationale TEXT NOT NULL DEFAULT '',
      opened_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      UNIQUE(participant_id, symbol_id),
      FOREIGN KEY (participant_id) REFERENCES participants(id) ON DELETE CASCADE,
      FOREIGN KEY (game_id) REFERENCES games(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      participant_id TEXT NOT NULL,
      game_id TEXT NOT NULL,
      symbol_id TEXT NOT NULL,
      ticker TEXT NOT NULL,
      side TEXT NOT NULL,
      order_type TEXT NOT NULL,
      qty REAL NOT NULL,
      limit_price REAL,
      stop_price REAL,
      leverage REAL NOT NULL DEFAULT 1,
      stop_loss REAL,
      take_profit REAL,
      reduce_only INTEGER NOT NULL DEFAULT 0,
      rationale TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open',
      reject_reason TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (participant_id) REFERENCES participants(id) ON DELETE CASCADE,
      FOREIGN KEY (game_id) REFERENCES games(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS trades (
      id TEXT PRIMARY KEY,
      participant_id TEXT NOT NULL,
      game_id TEXT NOT NULL,
      order_id TEXT,
      symbol_id TEXT NOT NULL,
      ticker TEXT NOT NULL,
      action TEXT NOT NULL,
      side TEXT NOT NULL,
      qty REAL NOT NULL,
      price REAL NOT NULL,
      notional REAL NOT NULL,
      leverage REAL NOT NULL DEFAULT 1,
      fee REAL NOT NULL DEFAULT 0,
      realized_pnl REAL NOT NULL DEFAULT 0,
      rationale TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      FOREIGN KEY (participant_id) REFERENCES participants(id) ON DELETE CASCADE,
      FOREIGN KEY (game_id) REFERENCES games(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS equity_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      participant_id TEXT NOT NULL,
      game_id TEXT NOT NULL,
      equity REAL NOT NULL,
      cash_balance REAL NOT NULL,
      unrealized_pnl REAL NOT NULL DEFAULT 0,
      benchmark_px REAL,
      recorded_at INTEGER NOT NULL,
      FOREIGN KEY (participant_id) REFERENCES participants(id) ON DELETE CASCADE,
      FOREIGN KEY (game_id) REFERENCES games(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS funding_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      participant_id TEXT NOT NULL,
      game_id TEXT NOT NULL,
      position_id TEXT,
      symbol_id TEXT NOT NULL,
      ticker TEXT NOT NULL,
      funding_rate REAL NOT NULL,
      notional REAL NOT NULL,
      payment REAL NOT NULL,
      applied_at INTEGER NOT NULL,
      FOREIGN KEY (participant_id) REFERENCES participants(id) ON DELETE CASCADE,
      FOREIGN KEY (game_id) REFERENCES games(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS server_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
    CREATE INDEX IF NOT EXISTS idx_games_creator ON games(creator_id);
    CREATE INDEX IF NOT EXISTS idx_games_status ON games(status);
    CREATE INDEX IF NOT EXISTS idx_participants_game ON participants(game_id);
    CREATE INDEX IF NOT EXISTS idx_participants_user ON participants(user_id);
    CREATE INDEX IF NOT EXISTS idx_positions_participant ON positions(participant_id);
    CREATE INDEX IF NOT EXISTS idx_positions_game ON positions(game_id);
    CREATE INDEX IF NOT EXISTS idx_orders_game_status ON orders(game_id, status);
    CREATE INDEX IF NOT EXISTS idx_orders_participant_status ON orders(participant_id, status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_trades_participant ON trades(participant_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_trades_game ON trades(game_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_snapshots_participant ON equity_snapshots(participant_id, recorded_at ASC);
    CREATE INDEX IF NOT EXISTS idx_snapshots_game ON equity_snapshots(game_id);
    CREATE INDEX IF NOT EXISTS idx_funding_participant ON funding_logs(participant_id, applied_at DESC);
    CREATE INDEX IF NOT EXISTS idx_funding_game ON funding_logs(game_id);
  `);

  // Safe forward-compatible migrations for existing databases
  for (const ddl of [
    'ALTER TABLE games ADD COLUMN benchmark_end_px REAL;',
    'ALTER TABLE positions ADD COLUMN entry_fee REAL NOT NULL DEFAULT 0;',
  ]) {
    try {
      db.exec(ddl);
    } catch (err) {
      if (!/duplicate column name/i.test(String(err?.message || ''))) throw err;
    }
  }

  return db;
}

const _txDepth = new WeakMap();

function withTransaction(db, fn) {
  const depth = _txDepth.get(db) || 0;
  const spName = `ma_sp_${depth}`;
  if (depth === 0) db.exec('BEGIN IMMEDIATE');
  else db.exec(`SAVEPOINT ${spName}`);
  _txDepth.set(db, depth + 1);
  try {
    const out = fn();
    if (depth === 0) db.exec('COMMIT');
    else db.exec(`RELEASE SAVEPOINT ${spName}`);
    return out;
  } catch (err) {
    try {
      if (depth === 0) db.exec('ROLLBACK');
      else {
        db.exec(`ROLLBACK TO SAVEPOINT ${spName}`);
        db.exec(`RELEASE SAVEPOINT ${spName}`);
      }
    } catch (_) {}
    throw err;
  } finally {
    const next = (_txDepth.get(db) || 1) - 1;
    if (next <= 0) _txDepth.delete(db);
    else _txDepth.set(db, next);
  }
}

module.exports = { createDatabase, withTransaction, DEFAULT_DB_PATH };
