import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { config } from './config.js';
import { db, get, run, tx, setSetting } from './db.js';
import { ingestReport } from './lib/reports.js';
import { updateOpportunityStage } from './lib/opportunities.js';
import { materializeAllReminders, markDueReminders } from './lib/reminders.js';
import { addDays, todayISO, nowLocal } from './lib/time.js';

const USERS = [
  { name: '周总', email: 'admin@demo.local', role: 'admin', title: '总经理', team: '销售中心' },
  { name: '刘敏', email: 'manager1@demo.local', role: 'manager', title: '华东一部主管', team: '华东一部' },
  { name: '赵强', email: 'manager2@demo.local', role: 'manager', title: '华东二部主管', team: '华东二部' },
  { name: '张伟', email: 'sales1@demo.local', role: 'sales', title: '客户经理', team: '华东一部' },
  { name: '王磊', email: 'sales2@demo.local', role: 'sales', title: '客户经理', team: '华东一部' },
  { name: '李娜', email: 'sales3@demo.local', role: 'sales', title: '客户经理', team: '华东二部' },
  { name: '陈静', email: 'sales4@demo.local', role: 'sales', title: '客户经理', team: '华东二部' },
];

const REPORTS = [
  { file: '苏州恒锐精密制造有限公司-企业信用报告.pdf', owner: 'sales1@demo.local' },
  { file: '杭州云栖数字科技有限公司-企业信用报告.pdf', owner: 'sales3@demo.local' },
  { file: '宁波甬盛国际贸易有限公司-企业信用报告.pdf', owner: 'sales2@demo.local' },
  { file: '合肥徽能新能源科技有限公司-企业信用报告.pdf', owner: 'sales4@demo.local' },
  { file: '上海麦禾餐饮管理有限公司-企业信用报告.pdf', owner: 'sales1@demo.local' },
];

const STAGE_PLAN = [
  { company: '苏州恒锐精密制造有限公司', lender: '中国工商银行昆山分行', stage: 'qualified', nextAction: '预约续贷沟通：确认续贷意愿、资金用途与原行政策', dueIn: 2 },
  { company: '苏州恒锐精密制造有限公司', lender: '中国建设银行昆山分行', stage: 'contacted', nextAction: '微信首触后电话确认续贷安排', dueIn: 2 },
  { company: '苏州恒锐精密制造有限公司', lender: '宁波银行苏州分行', stage: 'new', nextAction: '建立联系：确认客户融资计划，提前布局续贷或置换', dueIn: 7 },
  { company: '苏州恒锐精密制造有限公司', lender: '江苏银行昆山支行', stage: 'new', nextAction: '建立联系：确认客户融资计划，提前布局续贷或置换', dueIn: 7 },
  { company: '苏州恒锐精密制造有限公司', lender: '中国农业银行昆山分行', stage: 'new', nextAction: '建立联系：确认客户融资计划，提前布局续贷或置换', dueIn: 7 },
  { company: '杭州云栖数字科技有限公司', lender: '杭州银行科技支行', stage: 'proposal', nextAction: '提交置换对比表，确认担保方式与放款时点', dueIn: 3 },
  { company: '杭州云栖数字科技有限公司', lender: '招商银行杭州分行', stage: 'contacted', nextAction: '确认续贷意愿与今年研发投入计划', dueIn: 5 },
  { company: '宁波甬盛国际贸易有限公司', lender: '中国银行宁波分行', stage: 'approval', nextAction: '跟进银行审批进度，确认放款时点与仓单质押条件', dueIn: 1 },
  { company: '宁波甬盛国际贸易有限公司', lender: '宁波银行北仑支行', stage: 'qualified', nextAction: '确认出口订单回款与商票融资额度', dueIn: 4 },
  { company: '宁波甬盛国际贸易有限公司', lender: '中国民生银行宁波分行', stage: 'proposal', nextAction: '风险处置：核实逾期原因，制定还款/重组方案', dueIn: 0 },
  { company: '合肥徽能新能源科技有限公司', lender: '徽商银行合肥分行', stage: 'contacted', nextAction: '确认项目建设进度与补贴回款时间', dueIn: 5 },
  { company: '合肥徽能新能源科技有限公司', lender: '国家开发银行安徽省分行', stage: 'lost', nextAction: '已流失：客户选择原行继续合作，季度回访', dueIn: 30 },
  { company: '上海麦禾餐饮管理有限公司', lender: '上海银行浦东分行', stage: 'won', nextAction: '已续贷：确认放款到账，安排贷后回访', dueIn: 14 },
  { company: '上海麦禾餐饮管理有限公司', lender: '上海农商银行', stage: 'contacted', nextAction: '确认信用贷续贷意愿与用途说明', dueIn: 4 },
];

const INTERACTIONS = [
  { company: '苏州恒锐精密制造有限公司', lender: '中国工商银行昆山分行', type: '电话', note: '已联系周总，原行续贷已启动，额度可能从500万降到450万；客户希望对比一家备选银行。', daysAgo: 6 },
  { company: '苏州恒锐精密制造有限公司', lender: '中国工商银行昆山分行', type: '微信', note: '已发送续贷材料清单，客户确认周五前提供财报与流水。', daysAgo: 2 },
  { company: '苏州恒锐精密制造有限公司', lender: '中国建设银行昆山分行', type: '微信', note: '首次触达，客户表示月底再谈，先加了财务微信。', daysAgo: 3 },
  { company: '苏州恒锐精密制造有限公司', lender: '宁波银行苏州分行', type: '备注', note: '系统自动创建机会，待首次触达。', daysAgo: 1 },
  { company: '杭州云栖数字科技有限公司', lender: '杭州银行科技支行', type: '当面', note: '面访林总，科技贷300万6月到期，原行可续但要求追加实控人担保；客户在比较两家城商行。', daysAgo: 5 },
  { company: '杭州云栖数字科技有限公司', lender: '杭州银行科技支行', type: '电话', note: '已发对比表，客户关注放款速度和是否影响后续融资。', daysAgo: 1 },
  { company: '杭州云栖数字科技有限公司', lender: '招商银行杭州分行', type: '微信', note: '客户回复今年研发投入加大，希望保留授信弹性。', daysAgo: 4 },
  { company: '宁波甬盛国际贸易有限公司', lender: '中国银行宁波分行', type: '电话', note: '进口押汇800万12月15日到期，已提交续作材料，银行在走审批。', daysAgo: 7 },
  { company: '宁波甬盛国际贸易有限公司', lender: '中国银行宁波分行', type: '当面', note: '与财务总监核对仓单与回款，预计12月10日前批复。', daysAgo: 3 },
  { company: '宁波甬盛国际贸易有限公司', lender: '中国民生银行宁波分行', type: '电话', note: '逾期23天，客户解释为下游回款延迟；已要求提供回款计划与应收账款明细。', daysAgo: 2 },
  { company: '宁波甬盛国际贸易有限公司', lender: '中国民生银行宁波分行', type: '备注', note: '风险升级：需主管复核是否上报，准备重组/过桥方案。', daysAgo: 1 },
  { company: '合肥徽能新能源科技有限公司', lender: '徽商银行合肥分行', type: '电话', note: '项目贷正常，客户关注补贴回款节奏；约定下月现场看项目。', daysAgo: 8 },
  { company: '上海麦禾餐饮管理有限公司', lender: '上海银行浦东分行', type: '当面', note: '小微经营贷150万，五级分类关注；银行要求补充门店流水与抵押物评估。', daysAgo: 4 },
  { company: '上海麦禾餐饮管理有限公司', lender: '上海银行浦东分行', type: '微信', note: '已收齐3家门店流水，评估报告预计本周出。', daysAgo: 1 },
];

function reset() {
  for (const table of ['notifications', 'reminders', 'interactions', 'script_cache', 'opportunities', 'loans',
    'credit_reports', 'companies', 'sessions', 'audit_logs', 'agent_runs', 'users', 'teams']) {
    db.exec(`DELETE FROM ${table}`);
  }
  for (const table of ['users', 'teams', 'companies', 'credit_reports', 'loans', 'opportunities', 'reminders', 'interactions', 'notifications', 'audit_logs', 'agent_runs', 'script_cache']) {
    try { db.exec(`DELETE FROM sqlite_sequence WHERE name = '${table}'`); } catch { /* ignore */ }
  }
}

function findOpportunity(company, lender) {
  return get(
    `SELECT o.* FROM opportunities o
     JOIN companies c ON c.id = o.company_id
     JOIN loans l ON l.id = o.loan_id
     WHERE c.name = ? AND l.lender = ? ORDER BY o.id DESC LIMIT 1`,
    company, lender,
  );
}

function addInteraction(oppId, userId, type, note, daysAgo) {
  run(
    `INSERT INTO interactions (opportunity_id, user_id, type, note, created_at)
     VALUES (?, ?, ?, ?, datetime('now','localtime', ?))`,
    oppId, userId, type, note, `-${daysAgo} days`,
  );
}

export async function seed({ force = false } = {}) {
  const existing = get('SELECT COUNT(*) AS c FROM users')?.c || 0;
  if (existing > 0 && !force) {
    console.log('[seed] 已有数据，跳过（使用 npm run seed 强制重建）');
    return { skipped: true };
  }
  reset();
  const teamIds = {};
  tx(() => {
    const root = run(`INSERT INTO teams (name) VALUES ('销售中心')`).lastInsertRowid;
    teamIds['销售中心'] = root;
    for (const name of ['华东一部', '华东二部', '华南一部']) {
      teamIds[name] = run(`INSERT INTO teams (name, parent_id) VALUES (?, ?)`, name, root).lastInsertRowid;
    }
  });
  const passwordHash = bcrypt.hashSync('demo1234', 10);
  const userIds = {};
  for (const u of USERS) {
    userIds[u.email] = run(
      `INSERT INTO users (name, email, password_hash, role, team_id, title)
       VALUES (?, ?, ?, ?, ?, ?)`,
      u.name, u.email, passwordHash, u.role, teamIds[u.team], u.title,
    ).lastInsertRowid;
  }

  const sampleDir = path.join(config.root, 'samples', 'pdf');
  for (const item of REPORTS) {
    const full = path.join(sampleDir, item.file);
    if (!fs.existsSync(full)) {
      console.warn('[seed] 缺少样例文件', full);
      continue;
    }
    const ownerId = userIds[item.owner];
    const owner = get('SELECT * FROM users WHERE id = ?', ownerId);
    const result = await ingestReport({
      buffer: fs.readFileSync(full),
      fileName: item.file,
      userId: userIds['admin@demo.local'],
      ownerId,
      teamId: owner.team_id,
      source: 'seed',
      useLLM: false,
    });
    console.log(`[seed] 导入 ${item.file} → report#${result.reportId}, loans=${result.extracted.data.loans.length}, status=${result.extracted.status}`);
  }

  for (const plan of STAGE_PLAN) {
    const opp = findOpportunity(plan.company, plan.lender);
    if (!opp) continue;
    updateOpportunityStage(opp.id, plan.stage);
    run(
      `UPDATE opportunities SET next_action = ?, next_action_at = ?, updated_at = datetime('now','localtime') WHERE id = ?`,
      plan.nextAction, addDays(todayISO(), plan.dueIn), opp.id,
    );
  }
  for (const it of INTERACTIONS) {
    const opp = findOpportunity(it.company, it.lender);
    if (!opp) continue;
    addInteraction(opp.id, userIds['sales1@demo.local'], it.type, it.note, it.daysAgo);
    run(`UPDATE opportunities SET last_contact_at = datetime('now','localtime', ?) WHERE id = ?`, `-${it.daysAgo} days`, opp.id);
  }

  setSetting('weekly_last_month', '0');
  setSetting('reminder_hour', '8');
  setSetting('reminder_minute', '30');
  materializeAllReminders();
  const due = markDueReminders();
  setSetting('last_reminder_run', nowLocal());
  setSetting('last_reminder_run_date', todayISO());
  setSetting('demo_mode', '1');

  const stats = {
    teams: get('SELECT COUNT(*) c FROM teams').c,
    users: get('SELECT COUNT(*) c FROM users').c,
    companies: get('SELECT COUNT(*) c FROM companies').c,
    reports: get('SELECT COUNT(*) c FROM credit_reports').c,
    loans: get('SELECT COUNT(*) c FROM loans').c,
    opportunities: get('SELECT COUNT(*) c FROM opportunities').c,
    reminders: get('SELECT COUNT(*) c FROM reminders').c,
    due: get("SELECT COUNT(*) c FROM reminders WHERE status = 'due'").c,
  };
  console.log('[seed] 完成', stats);
  return stats;
}

const isMain = process.argv[1] && process.argv[1].endsWith('seed.js');
if (isMain) {
  seed({ force: process.argv.includes('--force') })
    .then(() => process.exit(0))
    .catch((err) => { console.error(err); process.exit(1); });
}
