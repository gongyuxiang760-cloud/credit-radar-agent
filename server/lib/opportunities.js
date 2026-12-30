import { get, run } from '../db.js';
import { addDays, todayISO } from './time.js';

export const STAGES = [
  { key: 'new', label: '待触达', short: '待触达', probability: 0.1, color: '#94A3B8' },
  { key: 'contacted', label: '已触达', short: '已触达', probability: 0.25, color: '#38BDF8' },
  { key: 'qualified', label: '需求确认', short: '需求确认', probability: 0.45, color: '#6366F1' },
  { key: 'proposal', label: '方案沟通', short: '方案沟通', probability: 0.6, color: '#8B5CF6' },
  { key: 'approval', label: '银行审批', short: '银行审批', probability: 0.8, color: '#F59E0B' },
  { key: 'won', label: '续贷/放款', short: '已成交', probability: 1, color: '#10B981' },
  { key: 'lost', label: '已流失', short: '已流失', probability: 0, color: '#EF4444' },
];

export function stageMeta(key) {
  return STAGES.find((s) => s.key === key) || STAGES[0];
}

export function probabilityOf(stage) {
  return stageMeta(stage).probability;
}

export function nextActionFor(daysLeft, { overdue = false, fiveClass = '' } = {}) {
  if (overdue || fiveClass && /逾期|不良|次级|可疑|损失/.test(fiveClass)) {
    return {
      action: '风险处置：核实逾期原因，确认还款来源，制定重组/过桥方案，并升级主管',
      dueInDays: 0,
    };
  }
  if (daysLeft === null || daysLeft === undefined) {
    return { action: '补齐贷款到期日，建立续贷跟进计划', dueInDays: 3 };
  }
  if (daysLeft < 0) {
    return { action: '已过期：立即核实是否已续贷/结清，更新机会状态', dueInDays: 0 };
  }
  if (daysLeft <= 7) {
    return { action: '锁定放款/还款安排：确认银行放款时点，准备过桥或置换方案', dueInDays: 1 };
  }
  if (daysLeft <= 30) {
    return { action: '推动银行预审/审批：确认额度、利率、担保方式与放款条件', dueInDays: 2 };
  }
  if (daysLeft <= 60) {
    return { action: '收集续贷资料：财报、流水、抵押物、征信授权与用途说明', dueInDays: 3 };
  }
  if (daysLeft <= 90) {
    return { action: '预约续贷沟通：确认续贷意愿、资金用途与原行政策', dueInDays: 5 };
  }
  return { action: '建立联系：确认客户融资计划，提前布局续贷或置换', dueInDays: 7 };
}

export function ensureOpportunity({ companyId, loanId, ownerId, teamId, amount, maturityDate, stage = 'new', daysLeft }) {
  const existing = get('SELECT * FROM opportunities WHERE loan_id = ?', loanId);
  if (existing) return existing.id;
  const meta = stageMeta(stage);
  const action = nextActionFor(daysLeft, {});
  const now = new Date().toISOString();
  const r = run(
    `INSERT INTO opportunities
      (company_id, loan_id, owner_id, team_id, stage, amount, probability, expected_close, next_action, next_action_at, status, source, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', 'credit_report', datetime('now','localtime'))`,
    companyId, loanId, ownerId, teamId, stage, amount || 0, meta.probability,
    maturityDate || null, action.action, addDays(todayISO(), action.dueInDays),
  );
  void now;
  return r.lastInsertRowid;
}

export function updateOpportunityStage(opportunityId, stage) {
  const meta = stageMeta(stage);
  const status = stage === 'won' ? 'won' : stage === 'lost' ? 'lost' : 'open';
  run(
    `UPDATE opportunities SET stage = ?, probability = ?, status = ?, updated_at = datetime('now','localtime') WHERE id = ?`,
    stage, meta.probability, status, opportunityId,
  );
}

export function refreshOpportunityAction(opportunityId, daysLeft, loan = {}) {
  const action = nextActionFor(daysLeft, { overdue: loan.status === 'overdue', fiveClass: loan.five_class });
  run(
    `UPDATE opportunities SET next_action = ?, next_action_at = ?, updated_at = datetime('now','localtime') WHERE id = ?`,
    action.action, addDays(todayISO(), action.dueInDays), opportunityId,
  );
}
