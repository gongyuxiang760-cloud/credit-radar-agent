import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseMoney, parseRules, finalizeExtraction, parseCreditText } from '../server/lib/extract.js';
import { addDays, daysBetween, normalizeDate, monthRange, currentMonth } from '../server/lib/time.js';
import { templateScripts, templateNextActions } from '../server/lib/scripts.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readSample = (name) => fs.readFileSync(path.join(ROOT, 'samples/txt', name), 'utf8');

test('金额解析：万元、亿元、元、带逗号', () => {
  assert.equal(parseMoney('500万元'), 5000000);
  assert.equal(parseMoney('1.2亿元'), 120000000);
  assert.equal(parseMoney('1,200,000元'), 1200000);
  assert.equal(parseMoney('500万'), 5000000);
  assert.equal(parseMoney('人民币 80 万元'), 800000);
  assert.equal(parseMoney(''), 0);
});

test('日期工具：归一化、加减、月份序列', () => {
  assert.equal(normalizeDate('2026年12月1日'), '2026-12-01');
  assert.equal(normalizeDate('2026/1/3'), '2026-01-03');
  assert.equal(addDays('2026-12-01', -7), '2026-11-24');
  assert.equal(daysBetween('2026-11-24', '2026-12-01'), 7);
  assert.deepEqual(monthRange('2026-11', 3), ['2026-11', '2026-12', '2027-01']);
  assert.match(currentMonth(), /^\d{4}-\d{2}$/);
});

test('规则抽取：苏州恒锐 5 笔贷款，金额、余额、到期日、状态正确', () => {
  const { data, warnings } = parseRules(readSample('苏州恒锐精密制造有限公司-企业信用报告.txt'));
  assert.equal(data.company.name, '苏州恒锐精密制造有限公司');
  assert.equal(data.company.uscc, '91320583MA1XK7Q23R');
  assert.equal(data.loans.length, 5);
  const first = data.loans[0];
  assert.equal(first.lender, '中国工商银行昆山分行');
  assert.equal(first.amount, 5000000);
  assert.equal(first.balance, 4200000);
  assert.equal(first.maturity_date, '2026-12-01');
  assert.equal(first.status, 'active');
  assert.deepEqual(warnings, []);
  const final = finalizeExtraction(data, { extraWarnings: warnings });
  assert.equal(final.status, 'parsed');
  assert.equal(final.confidence, 1);
  assert.equal(final.data.summary.loan_count, 5);
  assert.equal(final.data.summary.total_amount, 15500000);
  assert.equal(final.data.summary.total_balance, 13800000);
});

test('规则抽取：宁波甬盛识别逾期贷款与逾期天数', () => {
  const { data } = parseRules(readSample('宁波甬盛国际贸易有限公司-企业信用报告.txt'));
  assert.equal(data.loans.length, 3);
  const overdue = data.loans.find((l) => l.status === 'overdue');
  assert.ok(overdue);
  assert.equal(overdue.lender, '中国民生银行宁波分行');
  assert.equal(overdue.maturity_date, '2026-11-01');
  assert.equal(overdue.overdue_days, 23);
  const final = finalizeExtraction(data);
  assert.ok(final.data.risk_flags.includes('overdue'));
  assert.ok(final.data.risk_flags.includes('guarantee_exposure'));
});

test('合计校验：篡改金额会触发 needs_review', () => {
  const text = readSample('苏州恒锐精密制造有限公司-企业信用报告.txt').replace('贷款余额1380万元', '贷款余额9999万元');
  const { data, warnings } = parseRules(text);
  const final = finalizeExtraction(data, { extraWarnings: warnings });
  assert.equal(final.status, 'needs_review');
  assert.ok(final.warnings.some((w) => w.includes('校验不一致')));
});

test('空文本：给出明确错误码', async () => {
  await assert.rejects(() => parseCreditText('短'), (err) => err.code === 'EMPTY_TEXT');
});

test('话术模板：覆盖 3 场景，引用真实金额与到期日', () => {
  const ctx = {
    company_name: '苏州恒锐精密制造有限公司', legal_rep: '周建国', owner_name: '张伟',
    lender: '中国工商银行昆山分行', amount_text: '500万', maturity_text: '2026年12月1日',
    days_text: '剩 6 天', loan_status: 'active', five_class: '正常', days_left: 6,
  };
  const scripts = templateScripts(ctx);
  assert.equal(scripts.length, 7);
  assert.deepEqual([...new Set(scripts.map((s) => s.scene))].sort(), ['objection', 'refinance', 'renewal']);
  assert.ok(scripts[0].body.includes('500万'));
  assert.ok(scripts[0].body.includes('2026年12月1日'));
  const actions = templateNextActions(ctx);
  assert.equal(actions.length, 3);
  assert.ok(actions[0].title.includes('锁定'));
});
