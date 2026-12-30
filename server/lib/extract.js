import { z } from 'zod';
import mammoth from 'mammoth';
import { getDocumentProxy, extractText as extractPdfText } from 'unpdf';
import { config } from '../config.js';
import { llmEnabled, chatJSON } from './llm.js';
import { normalizeDate, todayISO, daysBetween } from './time.js';

const LOAN_STATUSES = new Set(['active', 'overdue', 'settled', 'unknown']);

export function parseMoney(value) {
  if (value === null || value === undefined) return 0;
  if (typeof value === 'number') return Math.round(value);
  const s = String(value).replace(/[,\s，]/g, '');
  let m = s.match(/([\d.]+)\s*亿元/);
  if (m) return Math.round(Number(m[1]) * 1e8);
  m = s.match(/([\d.]+)\s*万元/);
  if (m) return Math.round(Number(m[1]) * 1e4);
  m = s.match(/([\d.]+)\s*万/);
  if (m) return Math.round(Number(m[1]) * 1e4);
  m = s.match(/([\d.]+)\s*元/);
  if (m) return Math.round(Number(m[1]));
  m = s.match(/([\d.]+)/);
  return m ? Math.round(Number(m[1])) : 0;
}

function cleanText(text) {
  return String(text || '')
    .replace(/\r/g, '')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function section(text, startRe, endRe) {
  const start = text.search(startRe);
  if (start < 0) return '';
  const rest = text.slice(start);
  const end = rest.search(endRe);
  return (end < 0 ? rest : rest.slice(0, end)).trim();
}

function oneLineSection(text, startRe, endRe) {
  return section(text, startRe, endRe).replace(/\n+/g, ' ').replace(/\s+/g, ' ').trim();
}

function pick(text, label) {
  // 兼容「标签：值」与「标签 值」两种版式（人行企业征信报告常用后者）
  const re = new RegExp(`${label}\\s*[：:]?\\s*([^\\n]+)`);
  const m = text.match(re);
  return m ? m[1].trim() : null;
}

function pickLegalRep(text) {
  let m = text.match(/法定代表人[^\n]{0,24}?([\u4e00-\u9fa5]{2,4})\s+身份证/);
  if (!m) m = text.match(/法定代表人[\s\S]{0,80}?([\u4e00-\u9fa5]{2,4})\s+身份证/);
  return m ? m[1] : (pick(text, '法定代表人') || '');
}

function cleanField(value) {
  if (!value) return '';
  return String(value)
    .split(/信息来源机构|成立年份|登记证书|登记地址|办公\/经营地址|存续状态|注册资本|类型|职位|名称|信息来源|更新日期/)[0]
    .trim();
}

function pickAddress(text) {
  const m = text.match(/(?:注册地区|注册地址|登记地址)\s*[：:]?\s*([\s\S]{0,120}?)(?=\s*(?:办公\/经营地址|存续状态|信息来源机构|注册资本|成立年份))/);
  if (m) return m[1].replace(/\s+/g, '').trim();
  return cleanField(pick(text, '注册地区') || pick(text, '注册地址') || pick(text, '登记地址'));
}

function deriveStatus(statusText, fiveClass, overdueDays) {
  const s = `${statusText || ''}${fiveClass || ''}`;
  if (overdueDays > 0 || /逾期|不良|次级|可疑|损失/.test(s)) return 'overdue';
  if (/已结清/.test(statusText || '') && !/未结清/.test(statusText || '')) return 'settled';
  if (/未结清|正常|关注/.test(s) || statusText) return 'active';
  return 'unknown';
}

function parseLoanBlock(block, lender, index) {
  const amount = parseMoney(pick(block, '授信金额') || pick(block, '贷款金额') || pick(block, '合同金额'));
  const balance = parseMoney(pick(block, '贷款余额') || pick(block, '余额'));
  const start = normalizeDate(pick(block, '发放日期') || pick(block, '起始日期'));
  const maturity = normalizeDate(pick(block, '到期日期') || pick(block, '到期日'));
  const fiveClass = pick(block, '五级分类') || '';
  const statusText = pick(block, '贷款状态') || '';
  const overdueRaw = pick(block, '逾期天数');
  let overdueDays = overdueRaw ? Number(String(overdueRaw).replace(/[^\d]/g, '')) || 0 : 0;
  const status = deriveStatus(statusText, fiveClass, overdueDays);
  const rateRaw = pick(block, '年利率') || pick(block, '利率');
  const rate = rateRaw ? Number(String(rateRaw).replace(/[^\d.]/g, '')) || null : null;
  return {
    index: index + 1,
    lender: (lender || '').trim(),
    loan_type: pick(block, '业务种类') || pick(block, '贷款类型') || '',
    amount,
    balance: balance || amount,
    start_date: start,
    maturity_date: maturity,
    guarantee_type: pick(block, '担保方式') || '',
    five_class: fiveClass,
    rate,
    status,
    overdue_days: overdueDays,
    note: pick(block, '备注') || '',
  };
}


const PBOC_BUSINESS_RE = /(流动资金贷款|固定资产贷款|项目贷款|并购贷款|银团贷款|贸易融资|银行承兑汇票|信用证|进口押汇|出口押汇|票据贴现|保理|融资租赁|循环透支|透支|垫款|贷款)/;
const PBOC_GUARANTEE_RE = /(信用\/无担保|保证|抵押|质押|组合|信用|其他担保)/;
const PBOC_FIVE_RE = /(正常|关注|次级|可疑|损失|未分类)/;
const PBOC_HEADER_RE = /账户|授信机构|业务种类|开立日期|到期日|币种|借款金额|发放形式|担保方式|余额|五级分类|逾期|最近|日期|编号|形式|特定|历史|信息报告|关闭日期/;

function groupPageRows(items) {
  const sorted = items
    .filter((i) => i && i.str && i.str.trim())
    .sort((a, b) => b.transform[5] - a.transform[5] || a.transform[4] - b.transform[4]);
  const rows = [];
  for (const it of sorted) {
    const y = it.transform[5];
    const x = it.transform[4];
    const s = it.str.trim();
    let row = rows.find((r) => Math.abs(r.y - y) <= 3);
    if (!row) {
      row = { y, cells: [] };
      rows.push(row);
    }
    row.cells.push({ x, s });
  }
  rows.sort((a, b) => b.y - a.y);
  for (const row of rows) {
    row.cells.sort((a, b) => a.x - b.x);
    row.text = row.cells.map((c) => c.s).join(' ');
  }
  return rows;
}

function cleanLender(value) {
  return String(value || '').replace(/[^\u4e00-\u9fa5]/g, '').trim();
}

function isPbocGuaranteeRow(row) {
  if (!row || !PBOC_GUARANTEE_RE.test(row.text) || !PBOC_FIVE_RE.test(row.text)) return false;
  if (/担保方式|余额|五级分类|账户|授信机构|见附件|信息报告日期/.test(row.text)) return false;
  return /[\d.]+/.test(row.text);
}

/**
 * 人行企业征信报告（自主查询版）表格抽取。
 * PDF 表格在文字层会被打散成多行，这里按 PDF 坐标重组成行，再按
 * 「业务种类 + 两个日期 + 人民币元 + 金额」定位贷款主行，向下找
 * 「担保方式 + 余额 + 五级分类」行；支持跨页。
 */
export function parsePbocLoans(pageRows = []) {
  const out = [];
  for (let p = 0; p < pageRows.length; p++) {
    const rows = pageRows[p] || [];
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const dates = row.text.match(/\d{4}-\d{2}-\d{2}/g) || [];
      if (dates.length < 2) continue;
      const business = row.text.match(PBOC_BUSINESS_RE);
      if (!business) continue;
      const mi = row.text.indexOf(business[0]);
      const money = row.text.slice(mi).match(/人民币元\s*([\d.]+)\s*([^\s]*)/);
      if (!money) continue;
      const amount = Math.round(Number(money[1]) * 1e4);
      const form = money[2] || '';

      let guaranteeRow = null;
      for (let j = i + 1; j < rows.length; j++) {
        const dy = row.y - rows[j].y;
        if (dy > 45) break;
        if (dy < 1) continue;
        if (isPbocGuaranteeRow(rows[j])) { guaranteeRow = rows[j]; break; }
      }
      // 跨页：主行在页底，担保行在下一页顶部
      if (!guaranteeRow && row.y < 130 && p + 1 < pageRows.length) {
        const nextRows = pageRows[p + 1] || [];
        for (let j = 0; j < Math.min(12, nextRows.length); j++) {
          if (nextRows[j].y < 700) break;
          if (isPbocGuaranteeRow(nextRows[j])) { guaranteeRow = nextRows[j]; break; }
        }
      }
      if (!guaranteeRow) continue;

      const guarantee = (guaranteeRow.text.match(PBOC_GUARANTEE_RE) || [])[1] || '';
      const after = guaranteeRow.text.slice(guaranteeRow.text.indexOf(guarantee) + guarantee.length);
      const nums = (after.match(/[\d.]+/g) || []).map(Number);
      const balance = Math.round((nums[0] || 0) * 1e4);
      const five = (after.match(PBOC_FIVE_RE) || [])[1] || '';
      const tail = after.slice(after.indexOf(five) + five.length);
      const overdueMatch = tail.match(/([\d.]+)\s+([\d.]+)\s+(\d+)\s+(\d{4}-\d{2}-\d{2})/);
      const overdueAmount = overdueMatch ? Math.round(Number(overdueMatch[2]) * 1e4) : 0;
      const overdueMonths = overdueMatch ? Number(overdueMatch[3]) : 0;
      const overdueDays = overdueMonths * 30;
      const status = (overdueAmount > 0 || overdueDays > 0 || /逾期|次级|可疑|损失/.test(five)) ? 'overdue' : 'active';

      const parts = [];
      const left = cleanLender(row.text.slice(0, mi));
      if (left) parts.push({ y: row.y, s: left });
      for (const other of rows) {
        if (other === row) continue;
        if (Math.abs(other.y - row.y) > 20) continue;
        if (!/[\u4e00-\u9fa5]/.test(other.text)) continue;
        if (PBOC_HEADER_RE.test(other.text)) continue;
        if (/见附件|信息报告日期|还款|附件/.test(other.text)) continue;
        const t = cleanLender(other.text);
        if (t) parts.push({ y: other.y, s: t });
      }
      parts.sort((a, b) => b.y - a.y);
      const lender = parts.map((x) => x.s).join('');

      out.push({
        index: out.length + 1,
        lender,
        loan_type: business[1],
        amount,
        balance,
        start_date: dates[0],
        maturity_date: dates[1],
        guarantee_type: guarantee,
        five_class: five,
        rate: null,
        status,
        overdue_days: overdueDays,
        overdue_amount: overdueAmount,
        confidence: 0.97,
        note: form,
      });
    }
  }
  const seen = new Set();
  return out.filter((l) => {
    const key = `${l.lender}|${l.start_date}|${l.maturity_date}|${l.amount}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function parseRules(textInput, { reportDate = null, pageRows = null } = {}) {
  const text = cleanText(textInput);
  const warnings = [];
  const company = {
    name: pick(text, '企业名称') || pick(text, '客户名称') || '',
    uscc: (pick(text, '统一社会信用代码') || pick(text, '统一社会信用代码/组织机构代码') || '').replace(/\s/g, ''),
    industry: cleanField(pick(text, '所属行业') || pick(text, '行业')),
    region: pickAddress(text),
    registered_capital: cleanField(pick(text, '注册资本折人民币合计') || pick(text, '注册资本')),
    founded_date: normalizeDate(pick(text, '成立日期')),
    legal_rep: pickLegalRep(text),
    business_status: cleanField(pick(text, '经营状态') || pick(text, '存续状态')),
  };
  if (!company.uscc) {
    const m = text.match(/\b([0-9A-HJ-NPQRTUWXY]{18})\b/);
    if (m) company.uscc = m[1];
  }

  const isPboc = /信贷记录明细/.test(text) && /未结清信贷/.test(text);
  let loans = [];
  if (isPboc && Array.isArray(pageRows) && pageRows.length) {
    loans = parsePbocLoans(pageRows);
  }
  if (!loans.length) {
    const loanSection = section(text, /（一）\s*未结清贷款|一\)\s*未结清贷款|未结清贷款/, /（二）\s*已结清贷款|二\)\s*已结清贷款|三、\s*担保信息|担保信息/)
      || text;
    const blockRe = /(?:^|\n)\s*(\d{1,2})[.、]\s*贷款机构\s*[：:]\s*([^\n]+)([\s\S]*?)(?=(?:\n\s*\d{1,2}[.、]\s*贷款机构\s*[：:])|(?:\n\s*合计\s*[：:])|$)/g;
    let m;
    while ((m = blockRe.exec(loanSection)) !== null) {
      loans.push(parseLoanBlock(m[3], m[2], loans.length));
    }
  }
  if (loans.length === 0) warnings.push('未识别到未结清贷款明细');

  // 人行版式：未结清账户数校验
  if (isPboc) {
    const pbocSum = text.match(/未结清信贷及授信信息概要[\s\S]{0,2500}?合计\s*(\d+)\s*([\d.]+)/);
    if (pbocSum && Number(pbocSum[1]) !== loans.length) {
      warnings.push(`未结清账户数校验不一致：报告写 ${pbocSum[1]} 笔，抽取 ${loans.length} 笔`);
    }
  }

  // 合计校验
  const sum = text.match(/未结清贷款\s*(\d+)\s*笔[，,]\s*授信总额\s*([\d.]+)\s*万元[，,]\s*贷款余额\s*([\d.]+)\s*万元/);
  if (sum) {
    const count = Number(sum[1]);
    const total = Math.round(Number(sum[2]) * 1e4);
    const balance = Math.round(Number(sum[3]) * 1e4);
    const gotTotal = loans.reduce((a, l) => a + l.amount, 0);
    const gotBalance = loans.reduce((a, l) => a + l.balance, 0);
    if (count !== loans.length) warnings.push(`合计笔数校验不一致：报告写 ${count} 笔，抽取 ${loans.length} 笔`);
    if (total > 0 && Math.abs(gotTotal - total) > Math.max(10000, total * 0.02)) {
      warnings.push(`授信总额校验不一致：报告写 ${(total / 1e4).toFixed(2)} 万元，抽取 ${(gotTotal / 1e4).toFixed(2)} 万元`);
    }
    if (balance > 0 && Math.abs(gotBalance - balance) > Math.max(10000, balance * 0.02)) {
      warnings.push(`贷款余额校验不一致：报告写 ${(balance / 1e4).toFixed(2)} 万元，抽取 ${(gotBalance / 1e4).toFixed(2)} 万元`);
    }
  }

  const guarantee = isPboc ? '' : oneLineSection(text, /三、\s*担保信息|担保信息/, /四、\s*逾期|逾期及不良信息/);
  let overdue = isPboc ? '' : oneLineSection(text, /四、\s*逾期及不良信息|逾期及不良信息/, /五、\s*查询记录|查询记录/);
  const queries = isPboc ? '' : oneLineSection(text, /五、\s*查询记录|查询记录/, /六、\s*风险提示|风险提示/);
  const risk = isPboc ? '' : oneLineSection(text, /六、\s*风险提示|风险提示/, /说明[：:]|本报告为/);
  if (isPboc) {
    const od = loans.filter((l) => l.status === 'overdue');
    if (od.length) overdue = `存在 ${od.length} 笔逾期贷款，逾期本金合计 ${(od.reduce((a, l) => a + (l.overdue_amount || 0), 0) / 1e4).toFixed(2)} 万元。`;
  }

  const ovMatch = overdue.match(/逾期本金\s*([\d.]+)\s*万元/);
  const ovDays = overdue.match(/逾期天数\s*(\d+)\s*天/);
  if (ovMatch || ovDays) {
    const overdueAmount = ovMatch ? Math.round(Number(ovMatch[1]) * 1e4) : 0;
    const overdueDays = ovDays ? Number(ovDays[1]) : 0;
    const target = loans.find((l) => l.status === 'overdue');
    if (target && !target.overdue_days) target.overdue_days = overdueDays;
    if (target && !target.overdue_amount) target.overdue_amount = overdueAmount;
  }

  if (!company.name) warnings.push('未识别到企业名称');
  loans.forEach((l, i) => {
    if (!l.maturity_date) warnings.push(`第 ${i + 1} 笔贷款缺少到期日`);
    if (!l.amount) warnings.push(`第 ${i + 1} 笔贷款缺少授信金额`);
  });

  const data = {
    company,
    loans,
    guarantee: guarantee || '',
    overdue: overdue || '',
    queries: queries || '',
    risk: risk || '',
    report_date: reportDate || normalizeDate(pick(text, '查询日期')) || normalizeDate(pick(text, '报告日期')) || normalizeDate(pick(text, '报告时间')) || todayISO(),
  };
  return { data, warnings };
}

function calcRiskFlags(data) {
  const flags = [];
  if (data.loans.some((l) => l.status === 'overdue' || l.overdue_days > 0)) flags.push('overdue');
  if (data.loans.some((l) => /关注|次级|可疑|损失/.test(l.five_class || ''))) flags.push('five_class_watch');
  if (/保证|连带/.test(data.guarantee || '') || data.loans.some((l) => /保证|抵押|质押|连带/.test(l.guarantee_type || ''))) flags.push('guarantee_exposure');
  const q = (data.queries || '').match(/机构查询\s*(\d+)\s*次/);
  if (q && Number(q[1]) >= 6) flags.push('frequent_queries');
  const total = data.loans.reduce((a, l) => a + l.amount, 0);
  const credit = data.loans.filter((l) => /信用/.test(l.guarantee_type || '')).reduce((a, l) => a + l.amount, 0);
  if (total > 0 && credit / total > 0.5) flags.push('credit_loan_heavy');
  const balance = data.loans.reduce((a, l) => a + l.balance, 0);
  if (total > 0 && balance / total > 0.9) flags.push('high_utilization');
  return flags;
}

export function finalizeExtraction(data, { extraWarnings = [], mode = 'rules', trace = null } = {}) {
  const warnings = [...extraWarnings];
  const loans = (data.loans || []).filter((l) => l && (l.lender || l.amount || l.maturity_date));
  const company = data.company || {};
  const fieldConfidence = {};
  let companyScore = 0;
  if (company.name) { companyScore += 0.55; fieldConfidence['company.name'] = 0.99; }
  if (company.uscc && company.uscc.length === 18) { companyScore += 0.2; fieldConfidence['company.uscc'] = 0.98; }
  if (company.industry) { companyScore += 0.1; fieldConfidence['company.industry'] = 0.9; }
  if (company.region) { companyScore += 0.1; fieldConfidence['company.region'] = 0.9; }
  if (company.legal_rep) { companyScore += 0.05; fieldConfidence['company.legal_rep'] = 0.9; }
  if (!company.name) warnings.push('未识别到企业名称');

  const loanScores = loans.map((l, i) => {
    let s = 0;
    if (l.lender) s += 0.2;
    if (l.amount > 0) { s += 0.25; fieldConfidence[`loans[${i}].amount`] = 0.97; }
    if (l.maturity_date) { s += 0.25; fieldConfidence[`loans[${i}].maturity_date`] = 0.97; }
    if (l.balance > 0) s += 0.1;
    if (l.start_date) s += 0.1;
    if (l.status && l.status !== 'unknown') s += 0.1;
    fieldConfidence[`loans[${i}].lender`] = l.lender ? 0.95 : 0.2;
    fieldConfidence[`loans[${i}].confidence`] = Math.round(s * 100) / 100;
    return s;
  });
  const avgLoan = loanScores.length ? loanScores.reduce((a, b) => a + b, 0) / loanScores.length : 0;
  if (!loans.length) warnings.push('未识别到未结清贷款');
  let confidence = Math.round((companyScore * 0.35 + avgLoan * 0.65) * 100) / 100;
  if (!company.name || !loans.length) confidence = Math.min(confidence, 0.4);

  const critical = !company.name || !loans.length
    || loans.some((l) => !l.maturity_date || !l.amount)
    || warnings.some((w) => w.includes('校验不一致'));
  const riskFlags = calcRiskFlags({ ...data, loans });
  const totalAmount = loans.reduce((a, l) => a + (l.amount || 0), 0);
  const totalBalance = loans.reduce((a, l) => a + (l.balance || 0), 0);
  const maturityDates = loans.map((l) => l.maturity_date).filter(Boolean).sort();
  const nearest = maturityDates[0] || null;

  return {
    data: {
      ...data,
      company,
      loans,
      risk_flags: riskFlags,
      summary: {
        loan_count: loans.length,
        total_amount: totalAmount,
        total_balance: totalBalance,
        nearest_maturity: nearest,
        overdue_count: loans.filter((l) => l.status === 'overdue').length,
      },
    },
    confidence,
    fieldConfidence,
    warnings: [...new Set(warnings)],
    status: critical ? 'needs_review' : 'parsed',
    mode,
    trace,
  };
}

const LLMCompanySchema = z.object({
  name: z.string().optional().default(''),
  uscc: z.string().optional().default(''),
  industry: z.string().optional().default(''),
  region: z.string().optional().default(''),
  registered_capital: z.string().optional().default(''),
  founded_date: z.string().optional().nullable(),
  legal_rep: z.string().optional().default(''),
  business_status: z.string().optional().default(''),
}).passthrough();

const LLMLoanSchema = z.object({
  lender: z.string().optional().default(''),
  loan_type: z.string().optional().default(''),
  amount_yuan: z.coerce.number().optional().default(0),
  balance_yuan: z.coerce.number().optional().default(0),
  start_date: z.string().optional().nullable(),
  maturity_date: z.string().optional().nullable(),
  guarantee_type: z.string().optional().default(''),
  five_class: z.string().optional().default(''),
  rate_percent: z.coerce.number().optional().nullable(),
  status: z.string().optional().default(''),
  overdue_days: z.coerce.number().optional().default(0),
}).passthrough();

const LLMSchema = z.object({
  company: LLMCompanySchema.optional().default({}),
  loans: z.array(LLMLoanSchema).optional().default([]),
  guarantee: z.string().optional().default(''),
  overdue: z.string().optional().default(''),
  queries: z.string().optional().default(''),
  risk: z.string().optional().default(''),
  warnings: z.array(z.string()).optional().default([]),
}).passthrough();

function normalizeLLMLoan(l, index) {
  const five = l.five_class || '';
  const overdueDays = Number(l.overdue_days) || 0;
  const status = deriveStatus(l.status, five, overdueDays);
  return {
    index: index + 1,
    lender: String(l.lender || '').trim(),
    loan_type: l.loan_type || '',
    amount: Math.round(Number(l.amount_yuan) || 0),
    balance: Math.round(Number(l.balance_yuan) || 0),
    start_date: normalizeDate(l.start_date),
    maturity_date: normalizeDate(l.maturity_date),
    guarantee_type: l.guarantee_type || '',
    five_class: five,
    rate: l.rate_percent === null || l.rate_percent === undefined ? null : Number(l.rate_percent),
    status,
    overdue_days: overdueDays,
    note: '',
  };
}

function mergeLLM(rulesData, llmData) {
  const merged = {
    ...rulesData,
    company: { ...rulesData.company },
    loans: rulesData.loans.map((l) => ({ ...l })),
  };
  const lc = llmData.company || {};
  for (const key of ['name', 'uscc', 'industry', 'region', 'registered_capital', 'legal_rep', 'business_status']) {
    if (!merged.company[key] && lc[key]) merged.company[key] = String(lc[key]).trim();
  }
  if (!merged.company.founded_date && lc.founded_date) merged.company.founded_date = normalizeDate(lc.founded_date);

  const llmLoans = (llmData.loans || []).map(normalizeLLMLoan).filter((l) => l.lender || l.amount || l.maturity_date);
  const llmUsable = llmLoans.length > 0 && llmLoans.every((l) => l.lender && l.maturity_date && l.amount > 0);
  if (llmUsable) {
    if (llmLoans.length === merged.loans.length) {
      // 按贷款机构配对，LLM 语义字段优先，规则字段补齐
      merged.loans = merged.loans.map((rl, i) => {
        const match = llmLoans.find((ll) => ll.lender && rl.lender && (ll.lender.includes(rl.lender) || rl.lender.includes(ll.lender))) || llmLoans[i];
        if (!match) return rl;
        return {
          ...rl,
          ...match,
          amount: match.amount || rl.amount,
          balance: match.balance || rl.balance,
          start_date: rl.start_date || match.start_date,
          maturity_date: rl.maturity_date || match.maturity_date,
          status: match.status !== 'unknown' ? match.status : rl.status,
        };
      });
    } else if (llmLoans.length > merged.loans.length) {
      // 模型找到更多贷款时才整体替换；模型漏笔时保留规则结果
      merged.loans = llmLoans;
    }
  }
  for (const key of ['guarantee', 'overdue', 'queries', 'risk']) {
    if (llmData[key] && String(llmData[key]).trim().length > 2) merged[key] = String(llmData[key]).trim();
  }
  return merged;
}

async function parseWithLLM(text, rules) {
  const schemaHint = `{
  "company": {"name":"", "uscc":"", "industry":"", "region":"", "registered_capital":"", "founded_date":"YYYY-MM-DD", "legal_rep":"", "business_status":""},
  "loans": [{"lender":"", "loan_type":"", "amount_yuan":0, "balance_yuan":0, "start_date":"YYYY-MM-DD", "maturity_date":"YYYY-MM-DD", "guarantee_type":"", "five_class":"", "rate_percent":0, "status":"active|overdue|settled", "overdue_days":0}],
  "guarantee": "", "overdue": "", "queries": "", "risk": "", "warnings": []
}`;
  const system = `你是企业征信报告结构化抽取器。只输出一个 JSON 对象，不要输出解释、Markdown 或代码块。
要求：
1. 金额统一换算为人民币元（500万元 = 5000000）。
2. 日期统一为 YYYY-MM-DD，无法确定填 null。
3. 只抽取报告里真实存在的信息，不要编造、不要补全。
4. 未结清、逾期、已结清要区分；逾期贷款 status 填 overdue，并填写 overdue_days。
5. 贷款到期日是本次抽取最关键的字段，必须逐笔核对。
JSON 结构：${schemaHint}`;
  const user = `请抽取以下企业征信报告。\n\n【报告原文】\n${text.slice(0, 28000)}\n\n【规则初抽（仅供参考，可能不完整）】\n${JSON.stringify(rules.data).slice(0, 6000)}`;
  const out = await chatJSON({ system, user, temperature: 0, maxTokens: 4000 });
  const parsed = LLMSchema.parse(out.json);
  return { data: parsed, usage: out.usage, model: out.model, raw: out.raw };
}

export async function parseCreditText(textInput, { useLLM = true, pageRows = null } = {}) {
  const text = cleanText(textInput);
  if (text.length < 20) {
    throw Object.assign(new Error('未从文件中检测到有效文字。若为扫描件，请先转成文字版 PDF 或手动录入。'), { code: 'EMPTY_TEXT' });
  }
  const rules = parseRules(text, { pageRows });
  let data = rules.data;
  let warnings = [...rules.warnings];
  let mode = 'rules';
  const isPboc = /信贷记录明细/.test(text) && /未结清信贷/.test(text);
  let trace = { ruleLoanCount: data.loans.length, llm: null, pboc: isPboc };
  let model = null;

  if (useLLM && llmEnabled() && config.llm.allowRaw && !(isPboc && data.loans.length > 0)) {
    try {
      const llm = await parseWithLLM(text, rules);
      data = mergeLLM(data, llm.data);
      warnings = warnings.concat(llm.data.warnings || []);
      mode = 'llm+rules';
      model = llm.model;
      trace.llm = { model: llm.model, usage: llm.usage, raw: llm.raw?.slice(0, 4000) };
    } catch (err) {
      warnings.push(`模型抽取失败，已回退规则抽取：${err.message}`);
      trace.llm = { error: err.message, code: err.code || 'LLM_ERROR' };
    }
  } else if (useLLM && llmEnabled() && !config.llm.allowRaw) {
    trace.llm = { disabled: 'LLM_ALLOW_RAW=0' };
  }
  // 规则没找到、但模型补到了贷款时，去掉“未识别到贷款”的过时提示
  if (data.loans.length > 0) {
    warnings = warnings.filter((w) => !/未识别到未结清贷款/.test(w));
  }
  const finalized = finalizeExtraction(data, { extraWarnings: warnings, mode, trace: { ...trace, model } });
  finalized.trace.textLength = text.length;
  return finalized;
}

export async function extractTextFromFile(buffer, filename) {
  const lower = String(filename || '').toLowerCase();
  if (lower.endsWith('.pdf')) {
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    const { text } = await extractPdfText(pdf, { mergePages: true });
    let pageRows = [];
    try {
      for (let p = 1; p <= pdf.numPages; p++) {
        const page = await pdf.getPage(p);
        const content = await page.getTextContent();
        pageRows.push(groupPageRows(content.items));
      }
    } catch (err) {
      console.warn('[extract] PDF 坐标行重建失败，回退纯文本:', err.message);
      pageRows = [];
    }
    return { text: text || '', kind: 'pdf', pages: pdf.numPages || null, pageRows };
  }
  if (lower.endsWith('.docx')) {
    const out = await mammoth.extractRawText({ buffer });
    return { text: out.value || '', kind: 'docx' };
  }
  if (lower.endsWith('.txt') || lower.endsWith('.md') || lower.endsWith('.csv')) {
    return { text: buffer.toString('utf8'), kind: 'text' };
  }
  if (/\.(png|jpe?g|webp|bmp|tiff?)$/.test(lower)) {
    throw Object.assign(new Error('图片/扫描件需要 OCR。当前版本请上传文字版 PDF、Word 或文本文件。'), { code: 'OCR_REQUIRED' });
  }
  throw Object.assign(new Error(`暂不支持的文件类型：${filename}`), { code: 'UNSUPPORTED_FILE' });
}

export async function extractFromBuffer(buffer, filename, { useLLM = true } = {}) {
  const { text, kind, pages, pageRows } = await extractTextFromFile(buffer, filename);
  const parsed = await parseCreditText(text, { useLLM, pageRows });
  return { ...parsed, rawText: text, fileKind: kind, pages, pageRows };
}
