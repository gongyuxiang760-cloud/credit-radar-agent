import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config.js';
import { all, get, run, tx, audit } from '../db.js';
import { extractFromBuffer } from './extract.js';
import { encryptText, encryptBuffer, decryptText, decryptBuffer, sha256 } from './crypto.js';
import { daysBetween, todayISO, normalizeDate } from './time.js';
import { ensureOpportunity, refreshOpportunityAction, stageMeta } from './opportunities.js';
import { materializeRemindersForLoan, markDueReminders, tierLabel } from './reminders.js';
import { generateInsight } from './insight.js';
import { scopeFor, ownerSql } from './scope.js';

function upsertCompany(data) {
  const c = data.company || {};
  let company = c.uscc ? get('SELECT * FROM companies WHERE uscc = ?', c.uscc) : null;
  if (!company && c.name) company = get('SELECT * FROM companies WHERE name = ?', c.name);
  if (company) {
    run(
      `UPDATE companies SET name = COALESCE(NULLIF(?, ''), name), uscc = COALESCE(NULLIF(?, ''), uscc),
        industry = COALESCE(NULLIF(?, ''), industry), region = COALESCE(NULLIF(?, ''), region),
        registered_capital = COALESCE(NULLIF(?, ''), registered_capital),
        founded_date = COALESCE(?, founded_date), legal_rep = COALESCE(NULLIF(?, ''), legal_rep),
        business_status = COALESCE(NULLIF(?, ''), business_status), updated_at = datetime('now','localtime')
       WHERE id = ?`,
      c.name || '', c.uscc || '', c.industry || '', c.region || '', c.registered_capital || '',
      c.founded_date || null, c.legal_rep || '', c.business_status || '', company.id,
    );
    return company.id;
  }
  const r = run(
    `INSERT INTO companies (name, uscc, industry, region, registered_capital, founded_date, legal_rep, business_status, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now','localtime'))`,
    c.name || '未命名企业', c.uscc || null, c.industry || null, c.region || null,
    c.registered_capital || null, c.founded_date || null, c.legal_rep || null, c.business_status || null,
  );
  return r.lastInsertRowid;
}

function findExistingLoan(companyId, loan) {
  if (!loan.maturity_date || !loan.amount) return null;
  return get(
    `SELECT * FROM loans WHERE company_id = ? AND lender = ? AND maturity_date = ? AND ABS(amount - ?) < 100
     ORDER BY id DESC LIMIT 1`,
    companyId, loan.lender || '', loan.maturity_date, loan.amount,
  );
}

export async function ingestReport({ buffer, fileName, userId, ownerId, teamId, source = 'upload', useLLM = true }) {
  const extracted = await extractFromBuffer(buffer, fileName, { useLLM });
  let aiInsight = null;
  if (useLLM) {
    try {
      aiInsight = await generateInsight(extracted.data);
    } catch (err) {
      console.warn('[insight] AI 解读失败，不影响上传:', err.message);
    }
  }
  const hash = sha256(buffer);
  const ext = path.extname(fileName).toLowerCase();
  const storedName = `${crypto.randomUUID()}${ext}.enc`;
  const storedPath = path.join(config.uploadDir, storedName);
  fs.writeFileSync(storedPath, encryptBuffer(buffer));

  const owner = ownerId || userId;
  const ownerRow = get('SELECT * FROM users WHERE id = ?', owner);
  const resolvedTeam = teamId || ownerRow?.team_id || null;
  const reportNoMatch = extracted.rawText.match(/报告编号\s*[：:]\s*([A-Za-z0-9-]+)/) || extracted.rawText.match(/NO\.\s*([A-Za-z0-9]+)/);

  let reportId;
  const result = tx(() => {
    const companyId = upsertCompany(extracted.data);
    const fullParsed = {
      data: extracted.data,
      confidence: extracted.confidence,
      fieldConfidence: extracted.fieldConfidence,
      warnings: extracted.warnings,
      status: extracted.status,
      mode: extracted.mode,
      trace: extracted.trace,
      ai_insight: aiInsight,
    };
    const rep = run(
      `INSERT INTO credit_reports
        (company_id, uploaded_by, owner_id, team_id, file_name, file_path, file_hash, report_date, source,
         raw_text_enc, parsed_json, extract_mode, confidence, status, warnings_json, report_no, pages, llm_model)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      companyId, userId, owner, resolvedTeam, fileName, storedName, hash,
      extracted.data.report_date || todayISO(), source,
      encryptText(extracted.rawText), JSON.stringify(fullParsed), extracted.mode,
      extracted.confidence, extracted.status, JSON.stringify(extracted.warnings),
      reportNoMatch ? reportNoMatch[1] : null, extracted.pages || null,
      extracted.trace?.llm?.model || null,
    );
    reportId = rep.lastInsertRowid;

    const insertedLoans = [];
    for (const loan of extracted.data.loans) {
      const existing = findExistingLoan(companyId, loan);
      let loanId;
      if (existing) {
        run(
          `UPDATE loans SET report_id = ?, balance = ?, status = ?, five_class = ?, overdue_days = ?,
             overdue_amount = ?, guarantee_type = ?, rate = ?, note = ?, confidence = ? WHERE id = ?`,
          reportId, loan.balance || existing.balance, loan.status, loan.five_class || existing.five_class,
          loan.overdue_days || 0, loan.overdue_amount || 0, loan.guarantee_type || existing.guarantee_type,
          loan.rate ?? existing.rate, loan.note || existing.note, 0.95, existing.id,
        );
        loanId = existing.id;
      } else {
        const lr = run(
          `INSERT INTO loans
            (report_id, company_id, lender, loan_type, amount, balance, start_date, maturity_date,
             guarantee_type, five_class, rate, status, overdue_days, overdue_amount, confidence, note)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          reportId, companyId, loan.lender || '', loan.loan_type || '', loan.amount || 0, loan.balance || 0,
          loan.start_date || null, loan.maturity_date || null, loan.guarantee_type || '',
          loan.five_class || '', loan.rate ?? null, loan.status || 'unknown',
          loan.overdue_days || 0, loan.overdue_amount || 0, loan.confidence || 0.9, loan.note || '',
        );
        loanId = lr.lastInsertRowid;
      }
      insertedLoans.push(loanId);
      if (loan.status === 'active' || loan.status === 'overdue') {
        const daysLeft = loan.maturity_date ? daysBetween(todayISO(), loan.maturity_date) : null;
        const oppId = ensureOpportunity({
          companyId, loanId, ownerId: owner, teamId: resolvedTeam,
          amount: loan.amount || 0, maturityDate: loan.maturity_date, daysLeft,
        });
        refreshOpportunityAction(oppId, daysLeft, loan);
        materializeRemindersForLoan(loanId);
      }
    }
    return { companyId, loanIds: insertedLoans };
  });

  markDueReminders();
  audit(userId, 'report.ingest', `report:${reportId}`,
    JSON.stringify({ fileName, loans: extracted.data.loans.length, mode: extracted.mode, confidence: extracted.confidence }));

  return { reportId, companyId: result.companyId, extracted, duplicateHash: Boolean(get('SELECT id FROM credit_reports WHERE file_hash = ? AND id <> ?', hash, reportId)) };
}

export function listReports(user, { q = '', month = '', risk = '', ownerId = '', limit = 200 } = {}) {
  const scope = scopeFor(user);
  const own = ownerSql(scope, 'r.owner_id');
  const params = [...own.params];
  let where = `(${own.sql})`;
  if (q) {
    where += ' AND (c.name LIKE ? OR c.uscc LIKE ?)';
    params.push(`%${q}%`, `%${q}%`);
  }
  if (month) {
    where += ` AND EXISTS (SELECT 1 FROM loans ml WHERE ml.report_id = r.id AND substr(ml.maturity_date,1,7) = ?)`;
    params.push(month);
  }
  if (risk === '1') {
    where += ` AND EXISTS (SELECT 1 FROM loans ml WHERE ml.report_id = r.id AND (ml.status = 'overdue' OR ml.five_class IN ('关注','次级','可疑','损失')))`;
  }
  if (ownerId) {
    where += ' AND r.owner_id = ?';
    params.push(Number(ownerId));
  }
  const rows = all(
    `SELECT r.id, r.file_name, r.report_date, r.status, r.confidence, r.extract_mode, r.created_at,
            c.id AS company_id, c.name AS company_name, c.uscc, c.industry, c.region,
            u.name AS owner_name, t.name AS team_name,
            (SELECT COUNT(*) FROM loans l WHERE l.report_id = r.id) AS loan_count,
            (SELECT COALESCE(SUM(l.amount),0) FROM loans l WHERE l.report_id = r.id) AS total_amount,
            (SELECT COALESCE(SUM(l.balance),0) FROM loans l WHERE l.report_id = r.id) AS total_balance,
            (SELECT MIN(l.maturity_date) FROM loans l WHERE l.report_id = r.id AND l.status <> 'settled') AS nearest_maturity,
            (SELECT COUNT(*) FROM loans l WHERE l.report_id = r.id AND l.status = 'overdue') AS overdue_count,
            (SELECT COUNT(*) FROM loans l WHERE l.report_id = r.id AND l.five_class IN ('关注','次级','可疑','损失')) AS watch_count
     FROM credit_reports r
     JOIN companies c ON c.id = r.company_id
     LEFT JOIN users u ON u.id = r.owner_id
     LEFT JOIN teams t ON t.id = r.team_id
     WHERE ${where}
     ORDER BY CASE WHEN r.status = 'needs_review' THEN 0 ELSE 1 END, r.created_at DESC
     LIMIT ?`,
    ...params, Number(limit),
  );
  const today = todayISO();
  return rows.map((r) => ({
    ...r,
    nearest_days_left: r.nearest_maturity ? daysBetween(today, r.nearest_maturity) : null,
  }));
}

export function getReportDetail(reportId, user, { includeRaw = false, ip = '' } = {}) {
  const scope = scopeFor(user);
  const report = get(
    `SELECT r.*, c.name AS company_name, c.uscc, c.industry, c.region, c.registered_capital,
            c.founded_date, c.legal_rep, c.business_status, u.name AS owner_name, t.name AS team_name
     FROM credit_reports r JOIN companies c ON c.id = r.company_id
     LEFT JOIN users u ON u.id = r.owner_id LEFT JOIN teams t ON t.id = r.team_id
     WHERE r.id = ?`,
    reportId,
  );
  if (!report) return null;
  if (scope.type !== 'all' && !scope.userIds.includes(report.owner_id)) return { forbidden: true };
  const loans = all(
    `SELECT l.*, o.id AS opportunity_id, o.stage AS opportunity_stage, o.next_action, o.next_action_at
     FROM loans l LEFT JOIN opportunities o ON o.loan_id = l.id
     WHERE l.report_id = ? ORDER BY l.maturity_date ASC`,
    reportId,
  ).map((l) => ({ ...l, days_left: l.maturity_date ? daysBetween(todayISO(), l.maturity_date) : null }));
  const opportunities = all(
    `SELECT o.*, u.name AS owner_name FROM opportunities o LEFT JOIN users u ON u.id = o.owner_id
     WHERE o.company_id = ? ORDER BY o.id DESC`,
    report.company_id,
  ).map((o) => ({ ...o, stage_label: stageMeta(o.stage).label }));
  const reminders = all(
    `SELECT rem.*, l.lender, l.loan_type, l.amount, l.balance, l.maturity_date, c.name AS company_name
     FROM reminders rem JOIN loans l ON l.id = rem.loan_id JOIN companies c ON c.id = rem.company_id
     WHERE l.report_id = ? ORDER BY rem.scheduled_at`,
    reportId,
  ).map((r) => ({ ...r, days_left: r.maturity_date ? daysBetween(todayISO(), r.maturity_date) : null, tier_label: tierLabel(r.tier) }));
  const interactions = all(
    `SELECT i.*, u.name AS user_name FROM interactions i LEFT JOIN users u ON u.id = i.user_id
     WHERE i.opportunity_id IN (SELECT id FROM opportunities WHERE company_id = ?)
     ORDER BY i.id DESC LIMIT 20`,
    report.company_id,
  );
  const parsed = report.parsed_json ? JSON.parse(report.parsed_json) : null;
  let rawText = null;
  if (includeRaw) {
    rawText = decryptText(report.raw_text_enc);
    audit(user.id, 'report.view_raw', `report:${reportId}`, report.file_name, ip);
  }
  const { raw_text_enc, parsed_json, ...rest } = report;
  void raw_text_enc; void parsed_json;
  return {
    report: rest,
    company: {
      id: report.company_id, name: report.company_name, uscc: report.uscc, industry: report.industry,
      region: report.region, registered_capital: report.registered_capital, founded_date: report.founded_date,
      legal_rep: report.legal_rep, business_status: report.business_status,
    },
    loans,
    opportunities,
    reminders,
    interactions,
    parsed,
    rawText,
    warnings: report.warnings_json ? JSON.parse(report.warnings_json) : [],
  };
}

export function readReportFile(reportId, user, ip = '') {
  const scope = scopeFor(user);
  const report = get('SELECT * FROM credit_reports WHERE id = ?', reportId);
  if (!report) return null;
  if (scope.type !== 'all' && !scope.userIds.includes(report.owner_id)) return { forbidden: true };
  if (!report.file_path) return null;
  const full = path.join(config.uploadDir, report.file_path);
  if (!fs.existsSync(full)) return null;
  audit(user.id, 'report.download', `report:${reportId}`, report.file_name, ip);
  return { fileName: report.file_name, buffer: decryptBuffer(fs.readFileSync(full)) };
}

const EDITABLE_LOAN_FIELDS = ['lender', 'loan_type', 'amount', 'balance', 'start_date', 'maturity_date',
  'guarantee_type', 'five_class', 'rate', 'status', 'overdue_days'];

export function updateLoan(loanId, patch, user, ip = '') {
  const loan = get('SELECT l.*, r.owner_id FROM loans l JOIN credit_reports r ON r.id = l.report_id WHERE l.id = ?', loanId);
  if (!loan) return null;
  const scope = scopeFor(user);
  if (scope.type !== 'all' && !scope.userIds.includes(loan.owner_id)) return { forbidden: true };
  const sets = [];
  const params = [];
  for (const key of EDITABLE_LOAN_FIELDS) {
    if (patch[key] === undefined) continue;
    let value = patch[key];
    if (key === 'maturity_date' || key === 'start_date') value = normalizeDate(value);
    if (key === 'amount' || key === 'balance' || key === 'rate' || key === 'overdue_days') value = value === '' || value === null ? null : Number(value);
    sets.push(`${key} = ?`);
    params.push(value);
  }
  if (!sets.length) return { unchanged: true };
  run(`UPDATE loans SET ${sets.join(', ')} WHERE id = ?`, ...params, loanId);
  const updated = get('SELECT * FROM loans WHERE id = ?', loanId);
  if (updated.maturity_date) {
    run(`UPDATE reminders SET status = 'cancelled' WHERE loan_id = ? AND status IN ('pending','due')`, loanId);
    if (updated.status !== 'settled') materializeRemindersForLoan(loanId);
  }
  const opp = get('SELECT * FROM opportunities WHERE loan_id = ?', loanId);
  if (opp) {
    run(`UPDATE opportunities SET amount = ?, expected_close = ?, probability = ?, updated_at = datetime('now','localtime') WHERE id = ?`,
      updated.amount || 0, updated.maturity_date || null,
      stageMeta(opp.stage).probability, opp.id);
    const days = updated.maturity_date ? daysBetween(todayISO(), updated.maturity_date) : null;
    refreshOpportunityAction(opp.id, days, updated);
  }
  markDueReminders();
  audit(user.id, 'loan.update', `loan:${loanId}`, JSON.stringify(patch), ip);
  return updated;
}
