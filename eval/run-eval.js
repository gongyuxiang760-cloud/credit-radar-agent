import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractFromBuffer } from '../server/lib/extract.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const golden = JSON.parse(fs.readFileSync(path.join(ROOT, 'eval/golden.json'), 'utf8'));

let pass = 0;
let total = 0;
const rows = [];

function check(sample, field, got, expected) {
  total += 1;
  const ok = String(got ?? '') === String(expected ?? '');
  if (ok) pass += 1;
  if (!ok) rows.push({ sample, field, got, expected, ok });
  return ok;
}

for (const sample of golden.samples) {
  const full = path.join(ROOT, sample.file);
  const buffer = fs.readFileSync(full);
  const started = Date.now();
  const result = await extractFromBuffer(buffer, path.basename(full), { useLLM: false });
  const got = result.data;
  const before = pass;
  const fieldsBefore = total;

  check(path.basename(full), 'company.name', got.company.name, sample.company.name);
  check(path.basename(full), 'company.uscc', got.company.uscc, sample.company.uscc);
  check(path.basename(full), 'loan.count', got.loans.length, sample.loans.length);
  check(path.basename(full), 'report.status', result.status, 'parsed');

  const loanMap = new Map(got.loans.map((l) => [String(l.lender || '').trim(), l]));
  for (const expected of sample.loans) {
    const loan = loanMap.get(expected.lender);
    const label = `${expected.lender}`;
    if (!loan) {
      total += 4;
      rows.push({ sample: path.basename(full), field: `${label}（缺失）`, got: '—', expected: '存在', ok: false });
      continue;
    }
    check(path.basename(full), `${label}.amount`, loan.amount, expected.amount);
    check(path.basename(full), `${label}.balance`, loan.balance, expected.balance);
    check(path.basename(full), `${label}.maturity_date`, loan.maturity_date, expected.maturity_date);
    check(path.basename(full), `${label}.status`, loan.status, expected.status);
  }

  const sampleTotal = total - fieldsBefore;
  const samplePass = pass - before;
  console.log(`${samplePass === sampleTotal ? 'PASS' : 'FAIL'}  ${path.basename(full)}  ${Date.now() - started}ms  字段 ${samplePass}/${sampleTotal}`);
}

const accuracy = total ? pass / total : 0;
console.log(`\n字段级准确率：${(accuracy * 100).toFixed(2)}%  (${pass}/${total})`);
if (rows.length) {
  console.log('\n未通过字段：');
  for (const r of rows) console.log(`- ${r.sample} :: ${r.field}  got=${r.got}  expected=${r.expected}`);
}
const report = { generatedAt: new Date().toISOString(), accuracy, pass, total, failures: rows };
fs.writeFileSync(path.join(ROOT, 'eval/last-report.json'), JSON.stringify(report, null, 2));
process.exit(accuracy >= 0.95 ? 0 : 1);
