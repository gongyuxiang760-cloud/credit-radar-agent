import { DatabaseSync } from 'node:sqlite';
import { config } from './config.js';

export const db = new DatabaseSync(config.dbPath);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA busy_timeout = 5000;');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS teams (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  parent_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('sales','manager','admin')),
  team_id INTEGER REFERENCES teams(id),
  title TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS companies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  uscc TEXT,
  industry TEXT,
  region TEXT,
  scale TEXT,
  legal_rep TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_companies_uscc ON companies(uscc) WHERE uscc IS NOT NULL AND uscc <> '';
CREATE INDEX IF NOT EXISTS idx_companies_name ON companies(name);

CREATE TABLE IF NOT EXISTS credit_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  uploaded_by INTEGER REFERENCES users(id),
  owner_id INTEGER REFERENCES users(id),
  team_id INTEGER REFERENCES teams(id),
  file_name TEXT NOT NULL,
  file_path TEXT,
  file_hash TEXT,
  report_date TEXT,
  source TEXT DEFAULT 'upload',
  raw_text_enc TEXT,
  parsed_json TEXT,
  extract_mode TEXT,
  confidence REAL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'parsed' CHECK (status IN ('parsed','needs_review','failed')),
  warnings_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_reports_company ON credit_reports(company_id);
CREATE INDEX IF NOT EXISTS idx_reports_owner ON credit_reports(owner_id);

CREATE TABLE IF NOT EXISTS loans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  report_id INTEGER NOT NULL REFERENCES credit_reports(id) ON DELETE CASCADE,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  lender TEXT,
  loan_type TEXT,
  amount REAL DEFAULT 0,
  balance REAL DEFAULT 0,
  currency TEXT DEFAULT 'CNY',
  start_date TEXT,
  maturity_date TEXT,
  guarantee_type TEXT,
  five_class TEXT,
  rate REAL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','overdue','settled','unknown')),
  overdue_days INTEGER DEFAULT 0,
  confidence REAL DEFAULT 0.9,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_loans_company ON loans(company_id);
CREATE INDEX IF NOT EXISTS idx_loans_maturity ON loans(maturity_date);
CREATE INDEX IF NOT EXISTS idx_loans_status ON loans(status);

CREATE TABLE IF NOT EXISTS opportunities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  loan_id INTEGER REFERENCES loans(id),
  owner_id INTEGER REFERENCES users(id),
  team_id INTEGER REFERENCES teams(id),
  stage TEXT NOT NULL DEFAULT 'new',
  amount REAL DEFAULT 0,
  probability REAL DEFAULT 0.2,
  expected_close TEXT,
  next_action TEXT,
  next_action_at TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','won','lost')),
  source TEXT DEFAULT 'credit_report',
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_opps_company ON opportunities(company_id);
CREATE INDEX IF NOT EXISTS idx_opps_owner ON opportunities(owner_id);
CREATE INDEX IF NOT EXISTS idx_opps_stage ON opportunities(stage);

CREATE TABLE IF NOT EXISTS reminders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  opportunity_id INTEGER REFERENCES opportunities(id) ON DELETE CASCADE,
  loan_id INTEGER NOT NULL REFERENCES loans(id) ON DELETE CASCADE,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  owner_id INTEGER REFERENCES users(id),
  tier TEXT NOT NULL,
  scheduled_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','due','done','cancelled')),
  channel TEXT NOT NULL DEFAULT 'inapp',
  payload_json TEXT,
  sent_at TEXT,
  done_at TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  UNIQUE(loan_id, tier)
);
CREATE INDEX IF NOT EXISTS idx_reminders_status ON reminders(status);
CREATE INDEX IF NOT EXISTS idx_reminders_due ON reminders(scheduled_at);
CREATE INDEX IF NOT EXISTS idx_reminders_owner ON reminders(owner_id);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reminder_id INTEGER REFERENCES reminders(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT,
  read_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  UNIQUE(user_id, reminder_id)
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, read_at);

CREATE TABLE IF NOT EXISTS interactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  opportunity_id INTEGER NOT NULL REFERENCES opportunities(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id),
  type TEXT NOT NULL DEFAULT 'note',
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_interactions_opp ON interactions(opportunity_id);

CREATE TABLE IF NOT EXISTS script_cache (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  opportunity_id INTEGER NOT NULL REFERENCES opportunities(id) ON DELETE CASCADE,
  payload_json TEXT NOT NULL,
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  action TEXT NOT NULL,
  target TEXT,
  detail TEXT,
  ip TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);

CREATE TABLE IF NOT EXISTS agent_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  kind TEXT NOT NULL,
  input TEXT,
  output TEXT,
  trace_json TEXT,
  duration_ms INTEGER,
  model TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS schema_meta (
  key TEXT PRIMARY KEY,
  value TEXT
);
`;

db.exec(SCHEMA);

function ensureColumn(table, column, type) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  }
}
ensureColumn('companies', 'registered_capital', 'TEXT');
ensureColumn('companies', 'founded_date', 'TEXT');
ensureColumn('companies', 'business_status', 'TEXT');
ensureColumn('companies', 'updated_at', 'TEXT');
ensureColumn('loans', 'overdue_amount', 'REAL DEFAULT 0');
ensureColumn('credit_reports', 'report_no', 'TEXT');
ensureColumn('credit_reports', 'pages', 'INTEGER');
ensureColumn('credit_reports', 'llm_model', 'TEXT');
ensureColumn('opportunities', 'last_contact_at', 'TEXT');

const DEFAULTS = {
  weekly_last_month: '0',
  reminder_hour: '8',
  reminder_minute: '30',
  product_name: 'CreditRadar 企业征信续贷机会雷达',
};
const insertSetting = db.prepare('INSERT OR IGNORE INTO settings(key, value) VALUES (?, ?)');
for (const [k, v] of Object.entries(DEFAULTS)) insertSetting.run(k, v);

export function all(sql, ...params) {
  return db.prepare(sql).all(...params);
}
export function get(sql, ...params) {
  return db.prepare(sql).get(...params);
}
export function run(sql, ...params) {
  const r = db.prepare(sql).run(...params);
  return { changes: Number(r.changes || 0), lastInsertRowid: Number(r.lastInsertRowid || 0) };
}
export function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch { /* ignore */ }
    throw err;
  }
}
export function setting(key, fallback = null) {
  const row = get('SELECT value FROM settings WHERE key = ?', key);
  return row ? row.value : fallback;
}
export function setSetting(key, value) {
  run('INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, String(value));
}
export function audit(userId, action, target = '', detail = '', ip = '') {
  try {
    run('INSERT INTO audit_logs(user_id, action, target, detail, ip) VALUES (?, ?, ?, ?, ?)',
      userId, action, target, typeof detail === 'string' ? detail : JSON.stringify(detail), ip);
  } catch (err) {
    console.error('[audit]', err.message);
  }
}
