import { all, get, run, setting } from '../db.js';
import { addDays, daysBetween, todayISO, formatCnDate } from './time.js';
import { formatAmount } from './format.js';
import { nextActionFor, updateOpportunityStage } from './opportunities.js';

export const TIERS = [
  { key: 'T-90', days: 90, label: '到期前 90 天' },
  { key: 'T-60', days: 60, label: '到期前 60 天' },
  { key: 'T-30', days: 30, label: '到期前 30 天' },
  { key: 'T-7', days: 7, label: '到期前 7 天' },
];

const WEEKLY_TIERS = [
  { key: 'T-23', days: 23, label: '到期前 23 天（周提醒）' },
  { key: 'T-16', days: 16, label: '到期前 16 天（周提醒）' },
  { key: 'T-9', days: 9, label: '到期前 9 天（周提醒）' },
  { key: 'T-2', days: 2, label: '到期前 2 天（周提醒）' },
];

export function tierLabel(tier) {
  const allTiers = [...TIERS, ...WEEKLY_TIERS, { key: 'OVERDUE', label: '已逾期' }, { key: 'MATURED', label: '已到期' }];
  return allTiers.find((t) => t.key === tier)?.label || tier;
}

export function activeTiers() {
  const weekly = setting('weekly_last_month', '0') === '1';
  return weekly ? [...TIERS, ...WEEKLY_TIERS] : [...TIERS];
}

function payloadFor(loan, company, tier, daysLeft, action) {
  return {
    tier,
    tier_label: tier === 'OVERDUE' ? '已逾期' : tierLabel(tier),
    company: company?.name || '',
    company_id: company?.id || null,
    lender: loan.lender || '',
    loan_type: loan.loan_type || '',
    amount: loan.amount || 0,
    balance: loan.balance || 0,
    maturity_date: loan.maturity_date,
    days_left: daysLeft,
    action: action?.action || '',
    amount_text: formatAmount(loan.amount || 0),
    maturity_text: formatCnDate(loan.maturity_date),
  };
}

export function materializeRemindersForLoan(loanId) {
  const loan = get('SELECT * FROM loans WHERE id = ?', loanId);
  if (!loan) return 0;
  const company = get('SELECT * FROM companies WHERE id = ?', loan.company_id);
  const opp = get('SELECT * FROM opportunities WHERE loan_id = ?', loanId);
  const today = todayISO();
  if (loan.status === 'settled' || (opp && opp.status !== 'open')) {
    run(`UPDATE reminders SET status = 'cancelled' WHERE loan_id = ? AND status IN ('pending','due')`, loanId);
    return 0;
  }
  let created = 0;

  if (loan.status === 'overdue' || (loan.maturity_date && loan.maturity_date < today)) {
    const daysLeft = loan.maturity_date ? daysBetween(today, loan.maturity_date) : null;
    const isOverdue = loan.status === 'overdue';
    const tier = isOverdue ? 'OVERDUE' : 'MATURED';
    const action = nextActionFor(daysLeft, { overdue: isOverdue, fiveClass: loan.five_class });
    const payload = payloadFor(loan, company, tier, daysLeft, action);
    const r = run(
      `INSERT OR IGNORE INTO reminders (opportunity_id, loan_id, company_id, owner_id, tier, scheduled_at, status, payload_json)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`,
      opp?.id || null, loan.id, loan.company_id, opp?.owner_id || null, tier, today, JSON.stringify(payload),
    );
    if (r.changes) created++;
  }

  if (!loan.maturity_date) return created;
  const daysLeft = daysBetween(today, loan.maturity_date);
  if (daysLeft < 0) return created;
  for (const tier of activeTiers()) {
    const scheduled = addDays(loan.maturity_date, -tier.days);
    if (scheduled < today) continue;
    const action = nextActionFor(daysLeft, { overdue: loan.status === 'overdue', fiveClass: loan.five_class });
    const payload = payloadFor(loan, company, tier.key, daysLeft, action);
    const r = run(
      `INSERT OR IGNORE INTO reminders (opportunity_id, loan_id, company_id, owner_id, tier, scheduled_at, status, payload_json)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`,
      opp?.id || null, loan.id, loan.company_id, opp?.owner_id || null, tier.key, scheduled, JSON.stringify(payload),
    );
    if (r.changes) created++;
  }

  // 补触发：系统在某个档位之后才接入时，把最近一个已错过的档位立即生成，避免“静默漏提醒”
  const missed = activeTiers()
    .map((t) => ({ ...t, scheduled: addDays(loan.maturity_date, -t.days) }))
    .filter((t) => t.scheduled < today && daysLeft >= 0)
    .sort((a, b) => b.scheduled.localeCompare(a.scheduled))[0];
  if (missed) {
    const existing = get('SELECT id FROM reminders WHERE loan_id = ? AND tier = ?', loan.id, missed.key);
    if (!existing) {
      const action = nextActionFor(daysLeft, { overdue: loan.status === 'overdue', fiveClass: loan.five_class });
      const payload = payloadFor(loan, company, missed.key, daysLeft, action);
      const r = run(
        `INSERT OR IGNORE INTO reminders (opportunity_id, loan_id, company_id, owner_id, tier, scheduled_at, status, payload_json)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`,
        opp?.id || null, loan.id, loan.company_id, opp?.owner_id || null, missed.key, today, JSON.stringify(payload),
      );
      if (r.changes) created++;
    }
  }
  return created;
}

export function materializeAllReminders() {
  const loans = all(`SELECT id FROM loans WHERE status IN ('active','overdue') AND maturity_date IS NOT NULL`);
  let count = 0;
  for (const l of loans) count += materializeRemindersForLoan(l.id);
  return count;
}

export function markDueReminders() {
  const today = todayISO();
  const due = all(
    `SELECT r.*, c.name AS company_name, l.lender, l.amount, l.balance, l.maturity_date, l.loan_type
     FROM reminders r
     JOIN loans l ON l.id = r.loan_id
     JOIN companies c ON c.id = r.company_id
     WHERE r.status = 'pending' AND r.scheduled_at <= ?`,
    today,
  );
  let notified = 0;
  for (const r of due) {
    run(`UPDATE reminders SET status = 'due', sent_at = datetime('now','localtime') WHERE id = ?`, r.id);
    const owner = r.owner_id;
    if (!owner) continue;
    const days = daysBetween(today, r.maturity_date);
    const title = r.tier === 'OVERDUE'
      ? `【逾期】${r.company_name} ${r.lender} ${formatAmount(r.balance)} 已逾期`
      : r.tier === 'MATURED'
        ? `【已到期】${r.company_name} · ${r.lender} ${formatAmount(r.amount)} 需确认续贷/结清`
        : `【${r.tier}】${r.company_name} · ${r.lender} ${formatAmount(r.amount)} ${days >= 0 ? `${days} 天后到期` : '已到期'}`;
    let actionText = '';
    try { actionText = r.payload_json ? JSON.parse(r.payload_json).action || '' : ''; } catch { actionText = ''; }
    const body = `到期日 ${formatCnDate(r.maturity_date)}。建议动作：${actionText}`;
    const ins = run(
      `INSERT OR IGNORE INTO notifications (user_id, reminder_id, title, body) VALUES (?, ?, ?, ?)`,
      owner, r.id, title, body,
    );
    if (ins.changes) notified++;
  }
  return { due: due.length, notified };
}

export function doneReminder(reminderId, userId, note = '') {
  const r = get('SELECT * FROM reminders WHERE id = ?', reminderId);
  if (!r) return null;
  run(`UPDATE reminders SET status = 'done', done_at = datetime('now','localtime') WHERE id = ?`, reminderId);
  if (r.opportunity_id) {
    run(
      `INSERT INTO interactions (opportunity_id, user_id, type, note) VALUES (?, ?, 'reminder_done', ?)`,
      r.opportunity_id, userId, note || `完成提醒：${tierLabel(r.tier)}`,
    );
    run(
      `UPDATE opportunities SET last_contact_at = datetime('now','localtime'), updated_at = datetime('now','localtime') WHERE id = ?`,
      r.opportunity_id,
    );
    const opp = get('SELECT * FROM opportunities WHERE id = ?', r.opportunity_id);
    if (opp && opp.stage === 'new') updateOpportunityStage(opp.id, 'contacted');
  }
  return get('SELECT * FROM reminders WHERE id = ?', reminderId);
}

export function snoozeReminder(reminderId, days = 3) {
  const r = get('SELECT * FROM reminders WHERE id = ?', reminderId);
  if (!r) return null;
  const next = addDays(todayISO(), days);
  run(`UPDATE reminders SET status = 'pending', scheduled_at = ? WHERE id = ?`, next, reminderId);
  run(`DELETE FROM notifications WHERE reminder_id = ?`, reminderId);
  return get('SELECT * FROM reminders WHERE id = ?', reminderId);
}
