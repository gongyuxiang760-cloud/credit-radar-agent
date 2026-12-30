import express from 'express';
import fs from 'node:fs';
import bcrypt from 'bcryptjs';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import { config, publicConfig } from '../config.js';
import { all, get, run, setting, setSetting, audit } from '../db.js';
import { login, logout, requireAuth, requireRole, cookieOptions, publicUser } from '../lib/auth.js';
import { ingestReport, listReports, getReportDetail, readReportFile, updateLoan } from '../lib/reports.js';
import { dashboardSummary, funnelReport, listNotifications } from '../lib/dashboard.js';
import { runChat, ingestBlocks } from '../lib/agent.js';
import { materializeRemindersForLoan, materializeAllReminders, markDueReminders, doneReminder, snoozeReminder, tierLabel } from '../lib/reminders.js';
import { STAGES, stageMeta, updateOpportunityStage, ensureOpportunity, refreshOpportunityAction, probabilityOf } from '../lib/opportunities.js';
import { generateScripts, buildScriptContext } from '../lib/scripts.js';
import { scopeFor, ownerSql, scopeLabel } from '../lib/scope.js';
import { daysBetween, todayISO, normalizeDate, addDays, nowLocal } from '../lib/time.js';
import { testConnection, llmEnabled } from '../lib/llm.js';

export const router = express.Router();

const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function fixFileName(name) {
  try {
    const decoded = Buffer.from(String(name), 'latin1').toString('utf8');
    if (!decoded.includes('\uFFFD') && /[\u4e00-\u9fa5]/.test(decoded) && !/[\u4e00-\u9fa5]/.test(name)) return decoded;
  } catch { /* ignore */ }
  return name;
}

const DEMO_ACCOUNTS = [
  { email: 'admin@demo.local', name: '周总', role: 'admin', title: '总经理', team: '销售中心' },
  { email: 'manager1@demo.local', name: '刘敏', role: 'manager', title: '华东一部主管', team: '华东一部' },
  { email: 'manager2@demo.local', name: '赵强', role: 'manager', title: '华东二部主管', team: '华东二部' },
  { email: 'sales1@demo.local', name: '张伟', role: 'sales', title: '客户经理', team: '华东一部' },
  { email: 'sales2@demo.local', name: '王磊', role: 'sales', title: '客户经理', team: '华东一部' },
  { email: 'sales3@demo.local', name: '李娜', role: 'sales', title: '客户经理', team: '华东二部' },
  { email: 'sales4@demo.local', name: '陈静', role: 'sales', title: '客户经理', team: '华东二部' },
];

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: '登录尝试过于频繁，请稍后再试' },
});

router.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    time: new Date().toISOString(),
    version: '1.0.0',
    llm: llmEnabled() ? 'configured' : 'fallback',
  });
});

router.get('/meta', (req, res) => {
  res.json({
    today: todayISO(),
    stages: STAGES,
    tiers: ['T-90', 'T-60', 'T-30', 'T-7', 'OVERDUE', 'MATURED'].map((t) => ({ key: t, label: tierLabel(t) })),
    config: publicConfig(),
    accessCodeRequired: Boolean(config.accessCode),
    publicDemo: config.publicDemo,
    scope: req.user ? { type: scopeFor(req.user).type, label: scopeLabel(scopeFor(req.user)) } : null,
  });
});

router.get('/auth/demo', (_req, res) => {
  res.json({
    accounts: config.showDemoAccounts ? DEMO_ACCOUNTS : [],
    password: 'demo1234',
    showDemoAccounts: config.showDemoAccounts,
    accessCodeRequired: Boolean(config.accessCode),
    publicDemo: config.publicDemo,
  });
});

router.post('/auth/login', loginLimiter, asyncHandler(async (req, res) => {
  const { email, password, accessCode } = req.body || {};
  if (config.accessCode && String(accessCode || '') !== config.accessCode) {
    return res.status(403).json({ error: '访问码不正确' });
  }
  if (config.publicDemo && String(email || '').trim().toLowerCase() !== config.publicDemoAccount) {
    return res.status(403).json({ error: '演示环境仅开放体验账号' });
  }
  const result = await login(email, password, req.ip);
  if (result.error) return res.status(401).json({ error: result.error });
  res.cookie(config.cookieName, result.token, cookieOptions(req));
  audit(result.user.id, 'auth.login', result.user.email, '', req.ip);
  res.json({ user: result.user });
}));

router.post('/auth/logout', (req, res) => {
  logout(req.sessionToken);
  res.clearCookie(config.cookieName, { path: '/' });
  res.json({ ok: true });
});

router.post('/auth/password', requireAuth, asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!newPassword || String(newPassword).length < 8) return res.status(400).json({ error: '新密码至少 8 位' });
  const user = get('SELECT * FROM users WHERE id = ?', req.user.id);
  const ok = await bcrypt.compare(String(currentPassword || ''), user.password_hash);
  if (!ok) return res.status(400).json({ error: '当前密码不正确' });
  run('UPDATE users SET password_hash = ? WHERE id = ?', bcrypt.hashSync(String(newPassword), 10), user.id);
  audit(req.user.id, 'auth.password', `user:${user.id}`, '', req.ip);
  res.json({ ok: true });
}));

router.get('/auth/me', (req, res) => {
  if (!req.user) return res.status(401).json({ error: '未登录' });
  res.json({ user: publicUser(req.user), scope: { type: scopeFor(req.user).type, label: scopeLabel(scopeFor(req.user)) } });
});

router.get('/team/users', requireAuth, (req, res) => {
  const scope = scopeFor(req.user);
  if (scope.type === 'all') {
    return res.json({ items: all(`SELECT u.id, u.name, u.role, u.title, t.name AS team_name FROM users u LEFT JOIN teams t ON t.id = u.team_id WHERE u.active = 1 ORDER BY u.team_id, u.id`) });
  }
  const placeholders = scope.userIds.map(() => '?').join(',') || 'NULL';
  return res.json({ items: all(
    `SELECT u.id, u.name, u.role, u.title, t.name AS team_name FROM users u LEFT JOIN teams t ON t.id = u.team_id
     WHERE u.active = 1 AND u.id IN (${placeholders}) ORDER BY u.id`, ...scope.userIds,
  ) });
});

router.get('/dashboard', requireAuth, (req, res) => {
  const teamId = req.query.teamId ? Number(req.query.teamId) : null;
  if (teamId) {
    const scope = scopeFor(req.user);
    if (scope.type !== 'all' && !scope.teamIds.includes(teamId)) return res.status(403).json({ error: '无权查看该团队' });
  }
  res.json(dashboardSummary(req.user, { teamId }));
});

router.get('/funnel', requireAuth, (req, res) => {
  const teamId = req.query.teamId ? Number(req.query.teamId) : null;
  if (teamId) {
    const scope = scopeFor(req.user);
    if (scope.type !== 'all' && !scope.teamIds.includes(teamId)) return res.status(403).json({ error: '无权查看该团队' });
  }
  res.json(funnelReport(req.user, { teamId }));
});

// ---------- 征信报告 ----------
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.uploadLimitBytes },
  fileFilter: (_req, file, cb) => {
    if (/\.(pdf|docx|txt|md|csv)$/i.test(file.originalname)) return cb(null, true);
    cb(Object.assign(new Error('仅支持 PDF / DOCX / TXT / CSV'), { code: 'UNSUPPORTED_FILE' }));
  },
});

router.get('/reports', requireAuth, (req, res) => {
  res.json({ items: listReports(req.user, {
    q: req.query.q || '', month: req.query.month || '', risk: req.query.risk || '',
    ownerId: req.query.ownerId || '', limit: req.query.limit || 200,
  }) });
});

router.post('/reports/upload', requireAuth, upload.single('file'), asyncHandler(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: '请选择要上传的征信文件' });
  const scope = scopeFor(req.user);
  let ownerId = req.body.ownerId ? Number(req.body.ownerId) : req.user.id;
  if (req.user.role === 'sales') ownerId = req.user.id;
  if (req.user.role === 'manager' && !scope.userIds.includes(ownerId)) {
    return res.status(403).json({ error: '只能指派给本团队成员' });
  }
  const owner = get('SELECT * FROM users WHERE id = ? AND active = 1', ownerId);
  if (!owner) return res.status(400).json({ error: '归属人不存在' });
  const result = await ingestReport({
    buffer: req.file.buffer,
    fileName: fixFileName(req.file.originalname),
    userId: req.user.id,
    ownerId,
    teamId: owner.team_id,
    source: 'upload',
  });
  const blocks = ingestBlocks(result.reportId, req.user);
  res.json({
    ok: true,
    reportId: result.reportId,
    companyId: result.companyId,
    extracted: {
      confidence: result.extracted.confidence,
      status: result.extracted.status,
      mode: result.extracted.mode,
      warnings: result.extracted.warnings,
      loanCount: result.extracted.data.loans.length,
    },
    message: blocks,
  });
}));

router.get('/reports/:id', requireAuth, (req, res) => {
  const detail = getReportDetail(Number(req.params.id), req.user, {
    includeRaw: req.query.raw === '1', ip: req.ip,
  });
  if (!detail) return res.status(404).json({ error: '报告不存在' });
  if (detail.forbidden) return res.status(403).json({ error: '无权查看该报告' });
  res.json(detail);
});

router.get('/reports/:id/file', requireAuth, (req, res) => {
  const file = readReportFile(Number(req.params.id), req.user, req.ip);
  if (!file) return res.status(404).json({ error: '文件不存在' });
  if (file.forbidden) return res.status(403).json({ error: '无权下载该报告' });
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}`);
  res.send(file.buffer);
});

router.post('/reports/:id/loans', requireAuth, (req, res) => {
  const detail = getReportDetail(Number(req.params.id), req.user, { includeRaw: false });
  if (!detail) return res.status(404).json({ error: '报告不存在' });
  if (detail.forbidden) return res.status(403).json({ error: '无权操作该报告' });
  const b = req.body || {};
  const lender = String(b.lender || '').trim();
  const maturity = normalizeDate(b.maturity_date);
  if (!lender || !maturity) return res.status(400).json({ error: '贷款机构与到期日必填' });
  const amount = Number(b.amount || 0);
  const balance = Number(b.balance || 0);
  const status = ['active', 'overdue', 'settled', 'unknown'].includes(b.status) ? b.status : 'active';
  const inserted = run(
    `INSERT INTO loans (report_id, company_id, lender, loan_type, amount, balance, start_date, maturity_date,
      guarantee_type, five_class, rate, status, overdue_days, overdue_amount, confidence, note)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0.9, 'manual')`,
    detail.report.id, detail.company.id, lender, b.loan_type || '', amount, balance || amount,
    normalizeDate(b.start_date), maturity, b.guarantee_type || '', b.five_class || '',
    b.rate === '' || b.rate === null || b.rate === undefined ? null : Number(b.rate),
    status, Number(b.overdue_days || 0), Number(b.overdue_amount || 0),
  );
  const loanId = inserted.lastInsertRowid;
  if (status === 'active' || status === 'overdue') {
    const daysLeft = daysBetween(todayISO(), maturity);
    const oppId = ensureOpportunity({
      companyId: detail.company.id, loanId, ownerId: detail.report.owner_id,
      teamId: detail.report.team_id, amount, maturityDate: maturity, daysLeft,
    });
    refreshOpportunityAction(oppId, daysLeft, get('SELECT * FROM loans WHERE id = ?', loanId));
    materializeRemindersForLoan(loanId);
    markDueReminders();
  }
  audit(req.user.id, 'loan.create', `report:${detail.report.id}`, JSON.stringify({ lender, maturity, amount }), req.ip);
  res.json({ ok: true, loan: get('SELECT * FROM loans WHERE id = ?', loanId) });
});

router.patch('/reports/:reportId/loans/:loanId', requireAuth, (req, res) => {
  const result = updateLoan(Number(req.params.loanId), req.body || {}, req.user, req.ip);
  if (!result) return res.status(404).json({ error: '贷款不存在' });
  if (result.forbidden) return res.status(403).json({ error: '无权修改该贷款' });
  res.json({ ok: true, loan: result });
});

router.post('/reports/:id/reminders', requireAuth, (req, res) => {
  const detail = getReportDetail(Number(req.params.id), req.user, { includeRaw: false });
  if (!detail) return res.status(404).json({ error: '报告不存在' });
  if (detail.forbidden) return res.status(403).json({ error: '无权操作' });
  let created = 0;
  for (const l of detail.loans) created += materializeRemindersForLoan(l.id);
  markDueReminders();
  res.json({ ok: true, created });
});

// ---------- 机会 ----------
router.get('/opportunities', requireAuth, (req, res) => {
  const scope = scopeFor(req.user);
  const own = ownerSql(scope, 'o.owner_id');
  const params = [...own.params];
  let where = `(${own.sql})`;
  if (req.query.stage) { where += ' AND o.stage = ?'; params.push(req.query.stage); }
  if (req.query.ownerId) { where += ' AND o.owner_id = ?'; params.push(Number(req.query.ownerId)); }
  if (req.query.teamId) { where += ' AND o.team_id = ?'; params.push(Number(req.query.teamId)); }
  if (req.query.q) { where += ' AND c.name LIKE ?'; params.push(`%${req.query.q}%`); }
  const rows = all(
    `SELECT o.*, c.name AS company_name, c.industry, l.lender, l.loan_type, l.balance, l.maturity_date,
            l.five_class, l.status AS loan_status, u.name AS owner_name, t.name AS team_name,
            (SELECT COUNT(*) FROM reminders rem WHERE rem.opportunity_id = o.id AND rem.status IN ('due','pending')) AS reminder_count
     FROM opportunities o JOIN companies c ON c.id = o.company_id
     LEFT JOIN loans l ON l.id = o.loan_id
     LEFT JOIN users u ON u.id = o.owner_id LEFT JOIN teams t ON t.id = o.team_id
     WHERE ${where}
     ORDER BY CASE o.stage WHEN 'approval' THEN 0 WHEN 'proposal' THEN 1 WHEN 'qualified' THEN 2 WHEN 'contacted' THEN 3 ELSE 4 END,
              l.maturity_date ASC`,
    ...params,
  );
  res.json({ items: rows.map((o) => ({
    ...o, stage_label: stageMeta(o.stage).label,
    days_left: o.maturity_date ? daysBetween(todayISO(), o.maturity_date) : null,
  })) });
});

router.get('/opportunities/:id', requireAuth, (req, res) => {
  const scope = scopeFor(req.user);
  const opp = get('SELECT * FROM opportunities WHERE id = ?', Number(req.params.id));
  if (!opp) return res.status(404).json({ error: '机会不存在' });
  if (scope.type !== 'all' && !scope.userIds.includes(opp.owner_id)) return res.status(403).json({ error: '无权查看该机会' });
  const ctx = buildScriptContext(opp.id);
  const cached = get(`SELECT payload_json FROM script_cache WHERE opportunity_id = ? ORDER BY id DESC LIMIT 1`, opp.id);
  const interactions = all(
    `SELECT i.*, u.name AS user_name FROM interactions i LEFT JOIN users u ON u.id = i.user_id
     WHERE i.opportunity_id = ? ORDER BY i.id DESC`,
    opp.id,
  );
  const reminders = all(
    `SELECT rem.*, l.maturity_date, l.status AS loan_status FROM reminders rem LEFT JOIN loans l ON l.id = rem.loan_id
     WHERE rem.opportunity_id = ? ORDER BY rem.scheduled_at`,
    opp.id,
  ).map((r) => ({ ...r, tier_label: tierLabel(r.tier), days_left: r.maturity_date ? daysBetween(todayISO(), r.maturity_date) : null }));
  res.json({
    opportunity: { ...opp, stage_label: stageMeta(opp.stage).label },
    context: ctx,
    scripts: cached ? JSON.parse(cached.payload_json) : null,
    interactions,
    reminders,
  });
});

router.patch('/opportunities/:id', requireAuth, (req, res) => {
  const opp = get('SELECT * FROM opportunities WHERE id = ?', Number(req.params.id));
  if (!opp) return res.status(404).json({ error: '机会不存在' });
  const scope = scopeFor(req.user);
  if (scope.type !== 'all' && !scope.userIds.includes(opp.owner_id)) return res.status(403).json({ error: '无权修改该机会' });
  const b = req.body || {};
  if (b.stage && !STAGES.some((s) => s.key === b.stage)) return res.status(400).json({ error: '阶段不合法' });
  if (b.stage) {
    updateOpportunityStage(opp.id, b.stage);
  }
  const sets = [];
  const params = [];
  for (const key of ['next_action', 'next_action_at', 'amount', 'probability', 'expected_close']) {
    if (b[key] === undefined) continue;
    sets.push(`${key} = ?`);
    params.push(key === 'next_action_at' || key === 'expected_close' ? normalizeDate(b[key]) : b[key]);
  }
  if (sets.length) {
    run(`UPDATE opportunities SET ${sets.join(', ')}, updated_at = datetime('now','localtime') WHERE id = ?`, ...params, opp.id);
  }
  audit(req.user.id, 'opportunity.update', `opportunity:${opp.id}`, JSON.stringify(b), req.ip);
  res.json({ ok: true, opportunity: get('SELECT * FROM opportunities WHERE id = ?', opp.id) });
});

router.post('/opportunities/:id/scripts', requireAuth, asyncHandler(async (req, res) => {
  const opp = get('SELECT * FROM opportunities WHERE id = ?', Number(req.params.id));
  if (!opp) return res.status(404).json({ error: '机会不存在' });
  const scope = scopeFor(req.user);
  if (scope.type !== 'all' && !scope.userIds.includes(opp.owner_id)) return res.status(403).json({ error: '无权操作' });
  const data = await generateScripts(opp.id, { force: req.query.force === '1' });
  audit(req.user.id, 'opportunity.scripts', `opportunity:${opp.id}`, data.source, req.ip);
  res.json(data);
}));

router.post('/opportunities/:id/interactions', requireAuth, (req, res) => {
  const opp = get('SELECT * FROM opportunities WHERE id = ?', Number(req.params.id));
  if (!opp) return res.status(404).json({ error: '机会不存在' });
  const scope = scopeFor(req.user);
  if (scope.type !== 'all' && !scope.userIds.includes(opp.owner_id)) return res.status(403).json({ error: '无权操作' });
  const { type = 'note', note = '' } = req.body || {};
  if (!note.trim()) return res.status(400).json({ error: '跟进内容不能为空' });
  run(`INSERT INTO interactions (opportunity_id, user_id, type, note) VALUES (?, ?, ?, ?)`, opp.id, req.user.id, type, note.trim());
  run(`UPDATE opportunities SET last_contact_at = datetime('now','localtime'), updated_at = datetime('now','localtime') WHERE id = ?`, opp.id);
  if (opp.stage === 'new') updateOpportunityStage(opp.id, 'contacted');
  audit(req.user.id, 'opportunity.interaction', `opportunity:${opp.id}`, type, req.ip);
  res.json({ ok: true, interactions: all(`SELECT i.*, u.name AS user_name FROM interactions i LEFT JOIN users u ON u.id = i.user_id WHERE i.opportunity_id = ? ORDER BY i.id DESC`, opp.id) });
});

// ---------- 提醒 ----------
router.get('/reminders', requireAuth, (req, res) => {
  const scope = scopeFor(req.user);
  const own = ownerSql(scope, 'rem.owner_id');
  const params = [...own.params];
  let where = `(${own.sql})`;
  const status = req.query.status || 'open';
  if (status === 'open') where += ` AND rem.status IN ('due','pending')`;
  else if (status !== 'all') { where += ' AND rem.status = ?'; params.push(status); }
  if (req.query.tier) { where += ' AND rem.tier = ?'; params.push(req.query.tier); }
  if (req.query.ownerId) { where += ' AND rem.owner_id = ?'; params.push(Number(req.query.ownerId)); }
  const rows = all(
    `SELECT rem.*, c.name AS company_name, c.industry, l.lender, l.loan_type, l.amount, l.balance,
            l.maturity_date, l.status AS loan_status, u.name AS owner_name, o.stage
     FROM reminders rem
     JOIN loans l ON l.id = rem.loan_id
     JOIN companies c ON c.id = rem.company_id
     LEFT JOIN users u ON u.id = rem.owner_id
     LEFT JOIN opportunities o ON o.id = rem.opportunity_id
     WHERE ${where}
     ORDER BY CASE rem.status WHEN 'due' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END,
              rem.scheduled_at ASC, l.maturity_date ASC`,
    ...params,
  );
  res.json({ items: rows.map((r) => ({
    ...r,
    tier_label: tierLabel(r.tier),
    days_left: daysBetween(todayISO(), r.maturity_date),
    payload: r.payload_json ? JSON.parse(r.payload_json) : null,
    stage_label: r.stage ? stageMeta(r.stage).label : null,
  })), counts: {
    due: all(`SELECT COUNT(*) c FROM reminders rem WHERE (${own.sql}) AND rem.status = 'due'`, ...own.params)[0].c,
    pending: all(`SELECT COUNT(*) c FROM reminders rem WHERE (${own.sql}) AND rem.status = 'pending'`, ...own.params)[0].c,
  } });
});

router.post('/reminders/:id/done', requireAuth, (req, res) => {
  const rem = get('SELECT * FROM reminders WHERE id = ?', Number(req.params.id));
  if (!rem) return res.status(404).json({ error: '提醒不存在' });
  const scope = scopeFor(req.user);
  if (scope.type !== 'all' && !scope.userIds.includes(rem.owner_id)) return res.status(403).json({ error: '无权操作' });
  const updated = doneReminder(rem.id, req.user.id, req.body?.note || '');
  audit(req.user.id, 'reminder.done', `reminder:${rem.id}`, req.body?.note || '', req.ip);
  res.json({ ok: true, reminder: updated });
});

router.post('/reminders/:id/snooze', requireAuth, (req, res) => {
  const rem = get('SELECT * FROM reminders WHERE id = ?', Number(req.params.id));
  if (!rem) return res.status(404).json({ error: '提醒不存在' });
  const scope = scopeFor(req.user);
  if (scope.type !== 'all' && !scope.userIds.includes(rem.owner_id)) return res.status(403).json({ error: '无权操作' });
  const days = Math.max(1, Math.min(30, Number(req.body?.days || 3)));
  res.json({ ok: true, reminder: snoozeReminder(rem.id, days) });
});

router.post('/reminders/:id/cancel', requireAuth, (req, res) => {
  const rem = get('SELECT * FROM reminders WHERE id = ?', Number(req.params.id));
  if (!rem) return res.status(404).json({ error: '提醒不存在' });
  const scope = scopeFor(req.user);
  if (scope.type !== 'all' && !scope.userIds.includes(rem.owner_id)) return res.status(403).json({ error: '无权操作' });
  run(`UPDATE reminders SET status = 'cancelled', last_error = ? WHERE id = ?`, req.body?.reason || 'manual', rem.id);
  audit(req.user.id, 'reminder.cancel', `reminder:${rem.id}`, req.body?.reason || '', req.ip);
  res.json({ ok: true });
});

// ---------- 通知 / 聊天 ----------
router.get('/notifications', requireAuth, (req, res) => {
  res.json(listNotifications(req.user, { unreadOnly: req.query.unread === '1' }));
});

router.post('/notifications/read-all', requireAuth, (req, res) => {
  run(`UPDATE notifications SET read_at = datetime('now','localtime') WHERE user_id = ? AND read_at IS NULL`, req.user.id);
  res.json({ ok: true });
});

router.post('/notifications/:id/read', requireAuth, (req, res) => {
  run(`UPDATE notifications SET read_at = datetime('now','localtime') WHERE id = ? AND user_id = ?`, Number(req.params.id), req.user.id);
  res.json({ ok: true });
});

router.post('/chat', requireAuth, asyncHandler(async (req, res) => {
  const result = await runChat(req.user, req.body?.message || '');
  res.json(result);
}));

// ---------- 管理 ----------
router.get('/admin/users', requireRole('admin'), (_req, res) => {
  const rows = all(
    `SELECT u.id, u.name, u.email, u.role, u.title, u.active, u.team_id, t.name AS team_name,
            (SELECT COUNT(*) FROM credit_reports r WHERE r.owner_id = u.id) AS report_count,
            (SELECT COUNT(*) FROM opportunities o WHERE o.owner_id = u.id AND o.status = 'open') AS open_count
     FROM users u LEFT JOIN teams t ON t.id = u.team_id ORDER BY u.role, u.team_id, u.id`,
  );
  res.json({ items: rows });
});

router.get('/admin/teams', requireRole('admin'), (_req, res) => {
  res.json({ items: all('SELECT * FROM teams ORDER BY id') });
});

router.get('/admin/audit', requireRole('admin'), (req, res) => {
  const limit = Math.min(200, Number(req.query.limit || 100));
  res.json({ items: all(
    `SELECT a.*, u.name AS user_name FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.id DESC LIMIT ?`, limit,
  ) });
});

router.get('/admin/stats', requireRole('admin'), (_req, res) => {
  const dbSize = (() => {
    try {
      return fs.statSync(config.dbPath).size;
    } catch { return 0; }
  })();
  res.json({
    counts: {
      users: get('SELECT COUNT(*) c FROM users')?.c || 0,
      companies: get('SELECT COUNT(*) c FROM companies')?.c || 0,
      reports: get('SELECT COUNT(*) c FROM credit_reports')?.c || 0,
      loans: get('SELECT COUNT(*) c FROM loans')?.c || 0,
      opportunities: get('SELECT COUNT(*) c FROM opportunities')?.c || 0,
      reminders: get('SELECT COUNT(*) c FROM reminders')?.c || 0,
      notifications: get('SELECT COUNT(*) c FROM notifications')?.c || 0,
    },
    dbSize,
    uptimeSec: Math.round(process.uptime()),
    memory: process.memoryUsage().rss,
    llm: { enabled: llmEnabled(), ...publicConfig().llm },
    lastReminderRun: setting('last_reminder_run', ''),
    scheduler: '每 10 分钟检查一次（08:30 后首次触发）',
    version: '1.0.0',
  });
});

router.get('/admin/settings', requireRole('admin'), (_req, res) => {
  res.json({
    weekly_last_month: setting('weekly_last_month', '0') === '1',
    reminder_hour: Number(setting('reminder_hour', '8')),
    reminder_minute: Number(setting('reminder_minute', '30')),
    last_reminder_run: setting('last_reminder_run', ''),
    demo_mode: setting('demo_mode', '1') === '1',
  });
});

router.patch('/admin/settings', requireRole('admin'), (req, res) => {
  const b = req.body || {};
  if (b.weekly_last_month !== undefined) setSetting('weekly_last_month', b.weekly_last_month ? '1' : '0');
  if (b.reminder_hour !== undefined) setSetting('reminder_hour', Math.max(0, Math.min(23, Number(b.reminder_hour))));
  if (b.reminder_minute !== undefined) setSetting('reminder_minute', Math.max(0, Math.min(59, Number(b.reminder_minute))));
  audit(req.user.id, 'admin.settings', 'settings', JSON.stringify(b), req.ip);
  res.json({ ok: true });
});

router.post('/admin/run-reminders', requireRole('admin'), (req, res) => {
  const created = materializeAllReminders();
  const result = markDueReminders();
  setSetting('last_reminder_run', nowLocal());
  audit(req.user.id, 'admin.run_reminders', 'reminders', JSON.stringify({ created, ...result }), req.ip);
  res.json({ ok: true, created, ...result });
});

router.post('/admin/users/:id/password', requireRole('admin'), (req, res) => {
  const target = get('SELECT * FROM users WHERE id = ?', Number(req.params.id));
  if (!target) return res.status(404).json({ error: '用户不存在' });
  const { newPassword } = req.body || {};
  if (!newPassword || String(newPassword).length < 8) return res.status(400).json({ error: '新密码至少 8 位' });
  run('UPDATE users SET password_hash = ? WHERE id = ?', bcrypt.hashSync(String(newPassword), 10), target.id);
  audit(req.user.id, 'admin.user_password', `user:${target.id}`, target.email, req.ip);
  res.json({ ok: true });
});

router.post('/admin/model-test', requireRole('admin'), asyncHandler(async (_req, res) => {
  if (!llmEnabled()) return res.status(400).json({ error: '未配置 LLM_API_KEY' });
  try {
    const result = await testConnection();
    res.json(result);
  } catch (err) {
    res.status(502).json({ error: err.message, code: err.code || 'LLM_ERROR' });
  }
}));

export default router;
