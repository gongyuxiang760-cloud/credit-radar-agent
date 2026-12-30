import { all, get, run } from '../db.js';
import { scopeFor, ownerSql } from './scope.js';
import { daysBetween, todayISO, addDays, currentMonth, monthRange, startOfMonth, endOfMonth, monthLabel } from './time.js';
import { formatAmount, formatDateCn } from './format.js';
import { dashboardSummary, funnelReport } from './dashboard.js';
import { STAGES, stageMeta } from './opportunities.js';
import { tierLabel } from './reminders.js';
import { generateScripts, buildScriptContext, templateNextActions, COMPLIANCE } from './scripts.js';
import { llmEnabled, chatText, plainText } from './llm.js';
import { sanitizeBlocks } from './genui.js';

const HELP = [
  '你可以直接这样问我：',
  '· 本月有哪些贷款到期？给我最紧急的 10 家',
  '· 苏州恒锐的征信 extract 出了什么？下一步怎么做？',
  '· 给我一条最紧急的提醒和续贷话术',
  '· 华东一部这个月的机会漏斗怎么样？',
  '· 哪些企业有逾期或关注类风险？',
];

function jsonBlock(type, props) {
  return { type, props };
}

function loanRow(l) {
  return {
    id: l.id,
    report_id: l.report_id,
    company_id: l.company_id,
    company_name: l.company_name,
    lender: l.lender,
    loan_type: l.loan_type,
    amount: l.amount,
    balance: l.balance,
    maturity_date: l.maturity_date,
    days_left: l.days_left ?? (l.maturity_date ? daysBetween(todayISO(), l.maturity_date) : null),
    status: l.status,
    five_class: l.five_class,
    guarantee_type: l.guarantee_type,
    opportunity_id: l.opportunity_id || null,
    stage: l.stage || null,
    stage_label: l.stage ? stageMeta(l.stage).label : null,
    owner_name: l.owner_name || '',
  };
}

function findCompanyInMessage(user, message) {
  const scope = scopeFor(user);
  const own = ownerSql(scope, 'r.owner_id');
  const companies = all(
    `SELECT DISTINCT c.id, c.name FROM companies c JOIN credit_reports r ON r.company_id = c.id WHERE ${own.sql}`,
    ...own.params,
  );
  const hits = companies.filter((c) => c.name && message.includes(c.name));
  if (hits.length) return hits.sort((a, b) => b.name.length - a.name.length)[0];
  const partial = companies.filter((c) => c.name && c.name.length >= 4 && message.includes(c.name.slice(0, 4)));
  return partial.sort((a, b) => b.name.length - a.name.length)[0] || null;
}

function detectMonth(message) {
  const months = monthRange(currentMonth(), 12);
  if (/下个月|下月/.test(message)) return months[1];
  if (/这个月|本月|当月/.test(message)) return months[0];
  const m = message.match(/(\d{1,2})\s*月/);
  if (m) {
    const target = Number(m[1]);
    return months.find((x) => Number(x.slice(5, 7)) === target) || months[0];
  }
  return null;
}

function listScopedLoans(user, { month = null, limit = 20, overdueOnly = false } = {}) {
  const scope = scopeFor(user);
  const own = ownerSql(scope, 'r.owner_id');
  let where = `(${own.sql}) AND l.status <> 'settled'`;
  const params = [...own.params];
  if (month) {
    where += ' AND substr(l.maturity_date,1,7) = ?';
    params.push(month);
  }
  if (overdueOnly) {
    where += ` AND (l.status = 'overdue' OR l.overdue_days > 0 OR l.five_class IN ('关注','次级','可疑','损失'))`;
  }
  params.push(Number(limit));
  return all(
    `SELECT l.*, c.name AS company_name, u.name AS owner_name, o.id AS opportunity_id, o.stage
     FROM loans l JOIN credit_reports r ON r.id = l.report_id
     JOIN companies c ON c.id = l.company_id
     LEFT JOIN users u ON u.id = r.owner_id
     LEFT JOIN opportunities o ON o.loan_id = l.id
     WHERE ${where}
     ORDER BY l.maturity_date ASC LIMIT ?`,
    ...params,
  ).map(loanRow);
}

function maturityData(user, { month = null } = {}) {
  const summary = dashboardSummary(user);
  const highlight = month || currentMonth();
  const rows = listScopedLoans(user, { month, limit: 50 });
  const targetMonths = month ? summary.maturity.filter((m) => m.month === month) : summary.maturity;
  const total = targetMonths.reduce((a, m) => ({ count: a.count + m.count, amount: a.amount + m.amount }), { count: 0, amount: 0 });
  return { months: summary.maturity, highlight, rows, total, monthLabel: monthLabel(highlight) };
}

function maturityBlocks(user, { month = null } = {}) {
  const data = maturityData(user, { month });
  const title = month ? `${monthLabel(month)}到期贷款` : '未来 12 个月到期分布';
  const cols = [
    { key: 'company_name', label: '企业', width: '22%' },
    { key: 'lender', label: '贷款机构', width: '20%' },
    { key: 'amount', label: '授信金额', format: 'amount', align: 'right' },
    { key: 'balance', label: '余额', format: 'amount', align: 'right' },
    { key: 'maturity_date', label: '到期日', format: 'date' },
    { key: 'days_left', label: '剩余', format: 'days' },
    { key: 'five_class', label: '五级分类', format: 'status' },
    { key: 'owner_name', label: '客户经理' },
  ];
  const blocks = [
    jsonBlock('maturity_timeline', { months: data.months, highlight: data.highlight, selected: month, title: '未来 12 个月到期分布' }),
  ];
  if (data.rows.length) {
    blocks.push(jsonBlock('table', {
      title: `${title}（${data.rows.length} 笔，合计 ${formatAmount(data.total.amount)}）`,
      columns: cols,
      rows: data.rows.slice(0, 20),
      actions: [{ label: '查看看板', action: 'open_dashboard' }],
    }));
  } else {
    blocks.push(jsonBlock('callout', { tone: 'info', title: '该月份没有到期贷款', text: '换一个月份，或查看未来 12 个月分布。' }));
  }
  return { text: `${month ? monthLabel(month) : '未来 12 个月'}到期贷款 ${data.total.count} 笔，金额合计 ${formatAmount(data.total.amount)}。`, blocks, data };
}

function reminderItems(user, { limit = 12 } = {}) {
  const scope = scopeFor(user);
  const own = ownerSql(scope, 'rem.owner_id');
  return all(
    `SELECT rem.*, c.name AS company_name, l.lender, l.loan_type, l.amount, l.balance, l.maturity_date,
            l.status AS loan_status, u.name AS owner_name
     FROM reminders rem
     JOIN loans l ON l.id = rem.loan_id
     JOIN companies c ON c.id = rem.company_id
     LEFT JOIN users u ON u.id = rem.owner_id
     WHERE (${own.sql}) AND rem.status IN ('due','pending')
     ORDER BY CASE rem.status WHEN 'due' THEN 0 ELSE 1 END, rem.scheduled_at ASC LIMIT ?`,
    ...own.params, Number(limit),
  ).map((r) => ({
    id: r.id,
    tier: r.tier,
    tier_label: tierLabel(r.tier),
    company_name: r.company_name,
    company_id: r.company_id,
    lender: r.lender,
    loan_type: r.loan_type,
    amount: r.amount,
    balance: r.balance,
    maturity_date: r.maturity_date,
    days_left: daysBetween(todayISO(), r.maturity_date),
    status: r.status,
    loan_status: r.loan_status,
    scheduled_at: r.scheduled_at,
    owner_name: r.owner_name,
    action: (() => { try { return JSON.parse(r.payload_json || '{}').action || ''; } catch { return ''; } })(),
  }));
}

function reminderBlocks(user) {
  const items = reminderItems(user, { limit: 20 });
  if (!items.length) {
    return { text: '当前没有待处理的到期提醒。', blocks: [jsonBlock('callout', { tone: 'success', title: '提醒已清空', text: '未来 90 天内有新到期贷款时，系统会自动生成 T-90/60/30/7 四档提醒。' })] };
  }
  return {
    text: `当前有 ${items.length} 条待处理提醒，其中 ${items.filter((i) => i.status === 'due').length} 条已到触发日。`,
    blocks: [jsonBlock('reminder_list', { items, title: '待处理提醒' })],
  };
}

function funnelBlocks(user) {
  const f = funnelReport(user);
  const open = f.stages.filter((s) => !['won', 'lost'].includes(s.key));
  return {
    text: `当前开放机会 ${f.totals.count} 个，金额 ${formatAmount(f.totals.amount)}；已成交 ${f.totals.won} 个，转化率 ${f.totals.conversion}%。`,
    blocks: [
      jsonBlock('kpi_grid', {
        items: [
          { label: '开放机会', value: `${f.totals.count} 个`, hint: `金额 ${formatAmount(f.totals.amount)}`, tone: 'blue' },
          { label: '加权管道', value: formatAmount(open.reduce((a, s) => a + s.weighted, 0)), hint: '按阶段概率折算', tone: 'teal' },
          { label: '已成交', value: `${f.totals.won} 个`, hint: `转化率 ${f.totals.conversion}%`, tone: 'green' },
          { label: '已流失', value: `${f.totals.lost} 个`, hint: '需复盘流失原因', tone: 'red' },
        ],
      }),
      jsonBlock('funnel', { stages: f.stages, totals: f.totals }),
    ],
    data: f,
  };
}

function riskBlocks(user) {
  const s = dashboardSummary(user);
  if (!s.risk.length) {
    return { text: '当前没有逾期或关注类风险企业。', blocks: [jsonBlock('callout', { tone: 'success', title: '风险池为空', text: '所有在贷企业五级分类正常，未发现逾期。' })] };
  }
  return {
    text: `发现 ${s.risk.length} 家风险企业，逾期余额合计 ${formatAmount(s.risk.reduce((a, r) => a + (r.overdue_balance || 0), 0))}。`,
    blocks: [
      jsonBlock('table', {
        title: '风险预警',
        columns: [
          { key: 'name', label: '企业' },
          { key: 'owner_name', label: '客户经理' },
          { key: 'overdue_days', label: '逾期天数', align: 'right' },
          { key: 'overdue_balance', label: '逾期余额', format: 'amount', align: 'right' },
          { key: 'nearest_maturity', label: '最近到期', format: 'date' },
          { key: 'five_classes', label: '五级分类' },
        ],
        rows: s.risk,
      }),
    ],
  };
}

function companySnapshot(companyId, user) {
  const scope = scopeFor(user);
  const own = ownerSql(scope, 'r.owner_id');
  const company = get('SELECT * FROM companies WHERE id = ?', companyId);
  if (!company) return null;
  const reports = all(
    `SELECT r.* FROM credit_reports r WHERE r.company_id = ? AND ${own.sql} ORDER BY r.id DESC`,
    companyId, ...own.params,
  );
  if (!reports.length) return null;
  const loans = all(
    `SELECT l.*, o.id AS opportunity_id, o.stage, o.next_action, o.next_action_at, u.name AS owner_name
     FROM loans l
     LEFT JOIN opportunities o ON o.loan_id = l.id
     LEFT JOIN credit_reports r ON r.id = l.report_id
     LEFT JOIN users u ON u.id = r.owner_id
     WHERE l.company_id = ? ORDER BY l.maturity_date ASC`,
    companyId,
  ).map(loanRow);
  const opps = all(
    `SELECT o.*, l.lender, l.maturity_date, u.name AS owner_name FROM opportunities o
     LEFT JOIN loans l ON l.id = o.loan_id LEFT JOIN users u ON u.id = o.owner_id
     WHERE o.company_id = ? ORDER BY o.id DESC`,
    companyId,
  );
  const reminders = all(
    `SELECT rem.*, l.lender, l.maturity_date FROM reminders rem JOIN loans l ON l.id = rem.loan_id
     WHERE rem.company_id = ? AND rem.status IN ('due','pending') ORDER BY rem.scheduled_at LIMIT 10`,
    companyId,
  ).map((r) => ({ ...r, tier_label: tierLabel(r.tier), days_left: daysBetween(todayISO(), r.maturity_date) }));
  const active = loans.filter((l) => l.status !== 'settled');
  const nearest = active.filter((l) => l.maturity_date).sort((a, b) => a.maturity_date.localeCompare(b.maturity_date))[0] || null;
  const riskFlags = [];
  if (active.some((l) => l.status === 'overdue')) riskFlags.push('存在逾期');
  if (active.some((l) => /关注|次级|可疑|损失/.test(l.five_class || ''))) riskFlags.push('五级分类关注');
  if (active.some((l) => /信用/.test(l.guarantee_type || ''))) riskFlags.push('信用贷款占比');
  return { company, reports, loans, active, opps, reminders, nearest, riskFlags };
}

function companyBlock(companyId, user) {
  const snap = companySnapshot(companyId, user);
  if (!snap) return null;
  const { company, active, opps, reminders, nearest, riskFlags, reports } = snap;
  const totalAmount = active.reduce((a, l) => a + (l.amount || 0), 0);
  const totalBalance = active.reduce((a, l) => a + (l.balance || 0), 0);
  const reportId = reports[0]?.id;
  const nearestOpp = nearest?.opportunity_id ? opps.find((o) => o.id === nearest.opportunity_id) : null;
  const blocks = [
    jsonBlock('company_card', {
      company: {
        id: company.id, name: company.name, uscc: company.uscc, industry: company.industry,
        region: company.region, legal_rep: company.legal_rep, registered_capital: company.registered_capital,
        risk_flags: riskFlags,
      },
      summary: {
        loan_count: active.length, total_amount: totalAmount, total_balance: totalBalance,
        overdue_count: active.filter((l) => l.status === 'overdue').length,
        nearest_maturity: nearest?.maturity_date || null,
        nearest_days_left: nearest?.maturity_date ? daysBetween(todayISO(), nearest.maturity_date) : null,
      },
      loans: active.slice(0, 6),
      report_id: reportId,
      actions: reportId ? [{ label: '查看征信报告', action: 'view_report', reportId }] : [],
    }),
  ];
  if (reminders.length) blocks.push(jsonBlock('reminder_list', { items: reminders, title: '该企业待处理提醒', compact: true }));
  if (nearestOpp) {
    const ctx = buildScriptContext(nearestOpp.id);
    const steps = templateNextActions(ctx).map((s) => ({ ...s, due_date: addDays(todayISO(), s.due_in_days) }));
    blocks.push(jsonBlock('action_plan', {
      opportunity_id: nearestOpp.id, company_name: company.name, steps,
      next_action: nearestOpp.next_action, next_action_at: nearestOpp.next_action_at,
    }));
  }
  const text = `${company.name}：在贷 ${active.length} 笔，授信 ${formatAmount(totalAmount)}，余额 ${formatAmount(totalBalance)}。${nearest ? `最近到期 ${formatDateCn(nearest.maturity_date)}（剩 ${daysBetween(todayISO(), nearest.maturity_date)} 天）。` : ''}${riskFlags.length ? `风险提示：${riskFlags.join('、')}。` : ''}`;
  return { text, blocks, data: snap };
}

async function scriptBlock(user, companyId = null) {
  let opp;
  if (companyId) {
    opp = get(
      `SELECT o.* FROM opportunities o JOIN credit_reports r ON r.id = (SELECT report_id FROM loans WHERE id = o.loan_id)
       WHERE o.company_id = ? AND o.status = 'open' AND (${ownerSql(scopeFor(user), 'r.owner_id').sql})
       ORDER BY o.next_action_at ASC LIMIT 1`,
      companyId, ...ownerSql(scopeFor(user), 'r.owner_id').params,
    );
  } else {
    const scope = scopeFor(user);
    const own = ownerSql(scope, 'o.owner_id');
    opp = get(
      `SELECT o.* FROM opportunities o LEFT JOIN loans l ON l.id = o.loan_id
       WHERE (${own.sql}) AND o.status = 'open' AND (l.maturity_date IS NULL OR l.maturity_date >= ?)
       ORDER BY l.maturity_date ASC, o.next_action_at ASC LIMIT 1`,
      ...own.params, todayISO(),
    );
  }
  if (!opp) {
    return { text: '当前没有可生成话术的开放机会。先上传一份征信报告，系统会自动建立机会。', blocks: [jsonBlock('callout', { tone: 'info', title: '暂无机会', text: '上传征信报告后，系统会按到期日自动生成机会和提醒。' })] };
  }
  const data = await generateScripts(opp.id);
  const ctx = buildScriptContext(opp.id);
  const steps = (data.next_actions || []).map((s) => ({ ...s, due_date: addDays(todayISO(), s.due_in_days) }));
  const blocks = [
    jsonBlock('script_card', {
      opportunity_id: opp.id, company_name: ctx.company_name, scripts: data.scripts,
      compliance: data.compliance || COMPLIANCE, source: data.source,
    }),
    jsonBlock('action_plan', {
      opportunity_id: opp.id, company_name: ctx.company_name, steps,
      next_action: opp.next_action, next_action_at: opp.next_action_at,
    }),
  ];
  return {
    text: `已为 ${ctx.company_name} 生成 ${data.scripts.length} 条话术（来源：${data.source === 'llm' ? '模型生成' : '模板库'}）。贷款：${ctx.lender} ${ctx.amount_text}，${ctx.maturity_text} 到期，${ctx.days_text}。`,
    blocks,
    data: { opp, scripts: data },
  };
}

function helpResponse() {
  return {
    text: '我是征信续贷助手。可以直接问我到期、提醒、话术、漏斗或风险。',
    blocks: [
      jsonBlock('callout', { tone: 'info', title: '可以这样问', text: HELP.join('\n') }),
      jsonBlock('suggestion_grid', { items: [
        '本月有哪些贷款到期？',
        '给我一条最紧急的提醒和续贷话术',
        '团队这个月的漏斗怎么样？',
        '哪些企业有逾期风险？',
      ] }),
    ],
  };
}

async function freeform(user, message) {
  if (!llmEnabled()) return helpResponse();
  const s = dashboardSummary(user);
  const context = {
    today: s.today,
    kpi: s.kpi,
    maturity_next_6: s.maturity.slice(0, 6),
    due_reminders: s.reminders.slice(0, 5),
    funnel: s.funnel,
    risk: s.risk.slice(0, 5),
  };
  try {
    const out = await chatText({
      system: `你是企业征信续贷助手，服务银行/助贷机构的一线销售与管理者。只依据给定的数据上下文回答，不要编造数字、企业或贷款。如果上下文不足，明确说需要补充什么。回答控制在 180 字以内，先给结论，再给下一步。数据上下文：${JSON.stringify(context)}`,
      user: message,
      temperature: 0.2,
      maxTokens: 500,
    });
    return {
      text: plainText(out.content.trim()),
      blocks: [jsonBlock('callout', { tone: 'info', title: '数据口径', text: `统计范围：${s.scope === 'all' ? '全公司' : s.scope === 'team' ? '我的团队' : '我的客户'}；截至 ${s.today}。` })],
      model: out.model,
    };
  } catch (err) {
    return { ...helpResponse(), text: `模型暂时不可用（${err.message}），先给你常用入口。` };
  }
}

export async function runChat(user, message) {
  const started = Date.now();
  const text = String(message || '').trim();
  let result;
  let intent = 'help';
  try {
    if (!text) result = helpResponse();
    else if (/上传|导入|新增征信/.test(text)) {
      intent = 'upload';
      result = {
        text: '点击下方“上传征信”，支持文字版 PDF、Word 或文本。上传后我会自动抽取贷款、到期日、余额和风险，并生成提醒。',
        blocks: [jsonBlock('upload_prompt', {
          title: '上传企业征信报告',
          hint: 'PDF / DOCX / TXT，最大 20MB；扫描件需先转文字版。',
          action: 'upload_report',
        })],
      };
    } else if (/逾期|风险|关注类|不良/.test(text)) {
      intent = 'risk';
      result = riskBlocks(user);
    } else if (/话术|怎么说|沟通|异议|谈判|开口|联系客户/.test(text)) {
      intent = 'script';
      const c = findCompanyInMessage(user, text);
      result = await scriptBlock(user, c?.id || null);
    } else if (/提醒|跟进|催办|待办/.test(text)) {
      intent = 'reminders';
      result = reminderBlocks(user);
    } else if (/漏斗|机会|转化|管道|业绩|团队/.test(text)) {
      intent = 'funnel';
      result = funnelBlocks(user);
    } else if (/到期|本月|下月|几月|月份|还款日/.test(text)) {
      intent = 'maturity';
      result = maturityBlocks(user, { month: detectMonth(text) });
    } else {
      const c = findCompanyInMessage(user, text);
      if (c) {
        intent = 'company';
        result = companyBlock(c.id, user) || helpResponse();
      } else if (llmEnabled()) {
        intent = 'freeform';
        result = await freeform(user, text);
      } else {
        result = helpResponse();
      }
    }
  } catch (err) {
    console.error('[agent]', err);
    intent = 'error';
    result = {
      text: `处理时出错：${err.message}`,
      blocks: [jsonBlock('callout', { tone: 'danger', title: '出错了', text: '请稍后重试，或把问题换成“本月到期贷款”“待处理提醒”这类明确指令。' })],
    };
  }
  const suggestions = {
    sales: ['本月有哪些贷款到期？', '给我一条最紧急的续贷话术', '我的待处理提醒', '哪些企业有逾期风险？'],
    manager: ['团队这个月的漏斗怎么样？', '本月团队有哪些贷款到期？', '帮我排一下当前客户组合的优先级', '哪些企业有逾期风险？'],
    admin: ['全公司这个月的漏斗怎么样？', '本月有哪些贷款到期？', '全公司待处理提醒', '哪些企业有逾期风险？'],
  }[user.role] || [];
  const duration = Date.now() - started;
  run(
    `INSERT INTO agent_runs (user_id, kind, input, output, trace_json, duration_ms, model)
     VALUES (?, 'chat', ?, ?, ?, ?, ?)`,
    user.id, text, result.text,
    JSON.stringify({ intent, blocks: result.blocks.map((b) => b.type), scope: scopeFor(user).type }),
    duration, result.model || null,
  );
  const safe = sanitizeBlocks(result.blocks);
  return { ...result, blocks: safe.blocks, dropped_blocks: safe.dropped, suggestions, meta: { intent, duration_ms: duration } };
}

export function ingestBlocks(reportId, user) {
  const scope = scopeFor(user);
  const report = get(
    `SELECT r.*, c.name AS company_name, c.uscc, c.industry, c.region
     FROM credit_reports r JOIN companies c ON c.id = r.company_id WHERE r.id = ?`,
    reportId,
  );
  if (!report) return null;
  const loans = all(
    `SELECT l.*, o.id AS opportunity_id, o.stage, o.next_action, o.next_action_at
     FROM loans l LEFT JOIN opportunities o ON o.loan_id = l.id
     WHERE l.report_id = ? ORDER BY l.maturity_date ASC`,
    reportId,
  ).map(loanRow);
  const reminders = all(
    `SELECT rem.*, l.lender, l.maturity_date, l.status AS loan_status, c.name AS company_name FROM reminders rem
     JOIN loans l ON l.id = rem.loan_id JOIN companies c ON c.id = rem.company_id
     WHERE l.report_id = ? AND rem.status IN ('due','pending') ORDER BY rem.scheduled_at`,
    reportId,
  ).map((r) => ({
    id: r.id, tier: r.tier, tier_label: tierLabel(r.tier), company_name: r.company_name,
    lender: r.lender, amount: r.amount, balance: r.balance, maturity_date: r.maturity_date,
    days_left: daysBetween(todayISO(), r.maturity_date), status: r.status, loan_status: r.loan_status,
    scheduled_at: r.scheduled_at,
  }));
  const nearest = loans.filter((l) => l.status !== 'settled' && l.opportunity_id)
    .sort((a, b) => (a.maturity_date || '').localeCompare(b.maturity_date || ''))[0];
  let steps = [];
  if (nearest) {
    const ctx = buildScriptContext(nearest.opportunity_id);
    steps = templateNextActions(ctx).map((s) => ({ ...s, due_date: addDays(todayISO(), s.due_in_days) }));
  }
  const blocks = [
    jsonBlock('credit_extract', {
      report_id: reportId,
      company: {
        id: report.company_id, name: report.company_name, uscc: report.uscc,
        industry: report.industry, region: report.region,
      },
      loans,
      confidence: report.confidence,
      status: report.status,
      extract_mode: report.extract_mode,
      warnings: report.warnings_json ? JSON.parse(report.warnings_json) : [],
      summary: {
        loan_count: loans.length,
        total_amount: loans.reduce((a, l) => a + (l.amount || 0), 0),
        total_balance: loans.reduce((a, l) => a + (l.balance || 0), 0),
        overdue_count: loans.filter((l) => l.status === 'overdue').length,
        nearest_maturity: nearest?.maturity_date || null,
      },
    }),
  ];
  let parsed = null;
  try { parsed = report.parsed_json ? JSON.parse(report.parsed_json) : null; } catch { parsed = null; }
  if (parsed?.ai_insight?.text) {
    blocks.push(jsonBlock('ai_insight', {
      title: 'AI 解读', text: parsed.ai_insight.text, model: parsed.ai_insight.model, source: 'llm',
    }));
  }
  if (reminders.length) blocks.push(jsonBlock('reminder_list', { items: reminders, title: '已自动生成的提醒' }));
  if (nearest) {
    blocks.push(jsonBlock('action_plan', {
      opportunity_id: nearest.opportunity_id, company_name: report.company_name, steps,
      next_action: nearest.next_action, next_action_at: nearest.next_action_at,
    }));
  }
  const warn = report.status === 'needs_review' ? '有字段需要人工复核。' : '字段校验通过。';
  const safe = sanitizeBlocks(blocks);
  return {
    text: `已从《${report.file_name}》提取 ${loans.length} 笔贷款，合计授信 ${formatAmount(loans.reduce((a, l) => a + (l.amount || 0), 0))}。${warn}`,
    blocks: safe.blocks,
    dropped_blocks: safe.dropped,
    suggestions: ['给我这条贷款的续贷话术', '本月有哪些贷款到期？', '查看全部提醒'],
    meta: { intent: 'ingest', reportId },
  };
}
