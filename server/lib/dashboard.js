import { all, get } from '../db.js';
import { scopeFor, ownerSql } from './scope.js';
import { daysBetween, todayISO, addDays, currentMonth, monthRange, startOfMonth, endOfMonth } from './time.js';
import { STAGES, stageMeta } from './opportunities.js';
import { tierLabel } from './reminders.js';
import { formatAmount } from './format.js';

function loanScope(scope, teamId) {
  const own = ownerSql(scope, 'r.owner_id');
  let sql = `(${own.sql})`;
  const params = [...own.params];
  if (teamId) { sql += ' AND r.team_id = ?'; params.push(Number(teamId)); }
  return { sql, params };
}

function oppScope(scope, teamId) {
  const own = ownerSql(scope, 'o.owner_id');
  let sql = `(${own.sql})`;
  const params = [...own.params];
  if (teamId) { sql += ' AND o.team_id = ?'; params.push(Number(teamId)); }
  return { sql, params };
}

export function dashboardSummary(user, { teamId = null } = {}) {
  const scope = scopeFor(user);
  const ls = loanScope(scope, teamId);
  const os = oppScope(scope, teamId);
  const today = todayISO();
  const in90 = addDays(today, 90);

  const companies = get(
    `SELECT COUNT(DISTINCT r.company_id) AS c FROM credit_reports r WHERE ${ls.sql}`,
    ...ls.params,
  )?.c || 0;

  const loanAgg = get(
    `SELECT COUNT(*) AS c, COALESCE(SUM(l.balance),0) AS balance, COALESCE(SUM(l.amount),0) AS amount
     FROM loans l JOIN credit_reports r ON r.id = l.report_id
     WHERE ${ls.sql} AND l.status <> 'settled'`,
    ...ls.params,
  ) || { c: 0, balance: 0, amount: 0 };

  const due90 = get(
    `SELECT COUNT(*) AS c, COALESCE(SUM(l.balance),0) AS balance, COALESCE(SUM(l.amount),0) AS amount
     FROM loans l JOIN credit_reports r ON r.id = l.report_id
     WHERE ${ls.sql} AND l.status <> 'settled' AND l.maturity_date >= ? AND l.maturity_date <= ?`,
    ...ls.params, today, in90,
  ) || { c: 0, amount: 0, balance: 0 };

  const overdue = get(
    `SELECT COUNT(*) AS c, COALESCE(SUM(l.balance),0) AS balance
     FROM loans l JOIN credit_reports r ON r.id = l.report_id
     WHERE ${ls.sql} AND (l.status = 'overdue' OR l.overdue_days > 0)`,
    ...ls.params,
  ) || { c: 0, balance: 0 };

  const pendingReminders = get(
    `SELECT COUNT(*) AS c FROM reminders rem JOIN credit_reports r ON r.id = (SELECT report_id FROM loans WHERE id = rem.loan_id)
     WHERE ${ls.sql} AND rem.status IN ('pending','due')`,
    ...ls.params,
  )?.c || 0;

  const pipeline = get(
    `SELECT COUNT(*) AS c, COALESCE(SUM(o.amount),0) AS amount,
            COALESCE(SUM(o.amount * o.probability),0) AS weighted
     FROM opportunities o WHERE ${os.sql} AND o.status = 'open'`,
    ...os.params,
  ) || { c: 0, amount: 0, weighted: 0 };

  const months = monthRange(currentMonth(), 12);
  const start = startOfMonth(months[0]);
  const end = endOfMonth(months[months.length - 1]);
  const byMonth = all(
    `SELECT substr(l.maturity_date,1,7) AS month, COUNT(*) AS count,
            COALESCE(SUM(l.amount),0) AS amount, COALESCE(SUM(l.balance),0) AS balance,
            COUNT(DISTINCT l.company_id) AS companies
     FROM loans l JOIN credit_reports r ON r.id = l.report_id
     WHERE ${ls.sql} AND l.status <> 'settled' AND l.maturity_date BETWEEN ? AND ?
     GROUP BY month ORDER BY month`,
    ...ls.params, start, end,
  );
  const monthMap = new Map(byMonth.map((m) => [m.month, m]));
  const maturity = months.map((m) => {
    const row = monthMap.get(m);
    return {
      month: m,
      count: row?.count || 0,
      amount: row?.amount || 0,
      balance: row?.balance || 0,
      companies: row?.companies || 0,
    };
  });

  const funnelRows = all(
    `SELECT o.stage, COUNT(*) AS count, COALESCE(SUM(o.amount),0) AS amount,
            COALESCE(SUM(o.amount * o.probability),0) AS weighted
     FROM opportunities o WHERE ${os.sql} GROUP BY o.stage`,
    ...os.params,
  );
  const funnelMap = new Map(funnelRows.map((f) => [f.stage, f]));
  const funnel = STAGES.map((s) => ({
    key: s.key,
    label: s.label,
    color: s.color,
    count: funnelMap.get(s.key)?.count || 0,
    amount: funnelMap.get(s.key)?.amount || 0,
    weighted: Math.round(funnelMap.get(s.key)?.weighted || 0),
  }));

  const riskRows = all(
    `SELECT c.id, c.name, c.industry, u.name AS owner_name,
            MAX(l.overdue_days) AS overdue_days,
            SUM(CASE WHEN l.status = 'overdue' THEN l.balance ELSE 0 END) AS overdue_balance,
            MIN(l.maturity_date) AS nearest_maturity,
            GROUP_CONCAT(DISTINCT l.five_class) AS five_classes
     FROM loans l
     JOIN credit_reports r ON r.id = l.report_id
     JOIN companies c ON c.id = l.company_id
     LEFT JOIN users u ON u.id = r.owner_id
     WHERE ${ls.sql} AND (l.status = 'overdue' OR l.five_class IN ('关注','次级','可疑','损失') OR l.overdue_days > 0)
     GROUP BY c.id ORDER BY overdue_days DESC, nearest_maturity ASC LIMIT 8`,
    ...ls.params,
  );

  const dueReminders = all(
    `SELECT rem.id, rem.tier, rem.scheduled_at, rem.status, c.name AS company_name,
            l.lender, l.amount, l.balance, l.maturity_date, u.name AS owner_name
     FROM reminders rem
     JOIN loans l ON l.id = rem.loan_id
     JOIN companies c ON c.id = rem.company_id
     JOIN credit_reports r ON r.id = (SELECT report_id FROM loans WHERE id = rem.loan_id)
     LEFT JOIN users u ON u.id = rem.owner_id
     WHERE ${ls.sql} AND rem.status IN ('due','pending')
     ORDER BY CASE rem.status WHEN 'due' THEN 0 ELSE 1 END, rem.scheduled_at ASC LIMIT 8`,
    ...ls.params,
  ).map((r) => ({ ...r, tier_label: tierLabel(r.tier), days_left: daysBetween(today, r.maturity_date) }));

  return {
    scope: scope.type,
    today,
    kpi: {
      companies,
      active_loans: loanAgg.c || 0,
      active_balance: loanAgg.balance || 0,
      due90_count: due90.c || 0,
      due90_amount: due90.amount || 0,
      due90_balance: due90.balance || 0,
      overdue_count: overdue.c || 0,
      overdue_balance: overdue.balance || 0,
      pending_reminders: pendingReminders,
      pipeline_count: pipeline.c || 0,
      pipeline_amount: pipeline.amount || 0,
      pipeline_weighted: Math.round(pipeline.weighted || 0),
    },
    maturity,
    funnel,
    risk: riskRows.map((r) => ({ ...r, days_left: r.nearest_maturity ? daysBetween(today, r.nearest_maturity) : null })),
    reminders: dueReminders,
  };
}

export function funnelReport(user, { teamId = null } = {}) {
  const scope = scopeFor(user);
  const os = oppScope(scope, teamId);
  const rows = all(
    `SELECT o.stage, COUNT(*) AS count, COALESCE(SUM(o.amount),0) AS amount,
            COALESCE(SUM(o.amount * o.probability),0) AS weighted
     FROM opportunities o WHERE ${os.sql} GROUP BY o.stage`,
    ...os.params,
  );
  const map = new Map(rows.map((r) => [r.stage, r]));
  const stages = STAGES.map((s) => ({
    key: s.key, label: s.label, color: s.color, probability: s.probability,
    count: map.get(s.key)?.count || 0,
    amount: map.get(s.key)?.amount || 0,
    weighted: Math.round(map.get(s.key)?.weighted || 0),
  }));
  const open = stages.filter((s) => !['won', 'lost'].includes(s.key));
  const totalCount = open.reduce((a, s) => a + s.count, 0);
  const totalAmount = open.reduce((a, s) => a + s.amount, 0);
  const won = stages.find((s) => s.key === 'won')?.count || 0;
  const lost = stages.find((s) => s.key === 'lost')?.count || 0;
  const owners = all(
    `SELECT u.id, u.name, t.name AS team_name, COUNT(o.id) AS count,
            COALESCE(SUM(o.amount),0) AS amount, COALESCE(SUM(o.amount * o.probability),0) AS weighted,
            SUM(CASE WHEN o.stage = 'won' THEN 1 ELSE 0 END) AS won
     FROM opportunities o JOIN users u ON u.id = o.owner_id LEFT JOIN teams t ON t.id = u.team_id
     WHERE ${os.sql} GROUP BY u.id ORDER BY weighted DESC LIMIT 12`,
    ...os.params,
  );
  const aging = all(
    `SELECT o.stage, AVG(julianday('now','localtime') - julianday(o.updated_at)) AS avg_days
     FROM opportunities o WHERE ${os.sql} AND o.status = 'open' GROUP BY o.stage`,
    ...os.params,
  );
  const agingMap = new Map(aging.map((a) => [a.stage, a.avg_days]));
  return {
    scope: scope.type,
    stages: stages.map((s) => ({ ...s, avg_days: Math.round(agingMap.get(s.key) || 0) })),
    totals: { count: totalCount, amount: totalAmount, won, lost, conversion: (totalCount + won + lost) ? Math.round((won / (totalCount + won + lost)) * 100) : 0 },
    owners,
  };
}

export function listNotifications(user, { unreadOnly = false } = {}) {
  const rows = all(
    `SELECT n.*, rem.tier, rem.company_id, c.name AS company_name, rem.loan_id,
            l.maturity_date, l.amount, l.lender
     FROM notifications n
     LEFT JOIN reminders rem ON rem.id = n.reminder_id
     LEFT JOIN companies c ON c.id = rem.company_id
     LEFT JOIN loans l ON l.id = rem.loan_id
     WHERE n.user_id = ? ${unreadOnly ? 'AND n.read_at IS NULL' : ''}
     ORDER BY n.id DESC LIMIT 50`,
    user.id,
  );
  return {
    items: rows.map((r) => ({ ...r, tier_label: tierLabel(r.tier), unread: !r.read_at })),
    unread: get('SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND read_at IS NULL', user.id)?.c || 0,
  };
}
