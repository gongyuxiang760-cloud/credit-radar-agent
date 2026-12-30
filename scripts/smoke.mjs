const BASE = process.env.BASE || 'http://127.0.0.1:8787';
let passed = 0;
let failed = 0;

function ok(name, cond, extra = '') {
  if (cond) { passed += 1; console.log(`PASS  ${name}`); }
  else { failed += 1; console.log(`FAIL  ${name} ${extra}`); }
}

async function login(email, password = 'demo1234') {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const cookie = res.headers.getSetCookie?.()[0] || res.headers.get('set-cookie') || '';
  return { res, cookie: cookie.split(';')[0], body: await res.json() };
}

async function get(path, cookie) {
  const res = await fetch(`${BASE}${path}`, { headers: cookie ? { Cookie: cookie } : {} });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
  return { res, data };
}

const anon = await get('/api/reports');
ok('未登录访问业务接口返回 401', anon.res.status === 401, `status=${anon.res.status}`);

const health = await get('/api/health');
ok('健康检查', health.res.ok && health.data.status === 'ok');

const admin = await login('admin@demo.local');
const manager = await login('manager1@demo.local');
const sales = await login('sales1@demo.local');
ok('三个角色均可登录', admin.res.ok && manager.res.ok && sales.res.ok);

const aReports = await get('/api/reports', admin.cookie);
const mReports = await get('/api/reports', manager.cookie);
const sReports = await get('/api/reports', sales.cookie);
ok('经营者看全公司 5 份报告', aReports.data.items.length === 5, `got=${aReports.data.items.length}`);
ok('主管看团队 3 份报告', mReports.data.items.length === 3, `got=${mReports.data.items.length}`);
ok('销售看本人 2 份报告', sReports.data.items.length === 2, `got=${sReports.data.items.length}`);

const aDash = await get('/api/dashboard', admin.cookie);
const sDash = await get('/api/dashboard', sales.cookie);
ok('看板聚合可用', aDash.data.kpi.companies === 5 && aDash.data.maturity.length === 12);
ok('销售看板范围更小', sDash.data.kpi.companies < aDash.data.kpi.companies, `${sDash.data.kpi.companies} < ${aDash.data.kpi.companies}`);

const reminders = await get('/api/reminders?status=open', manager.cookie);
ok('提醒中心有今日触发', reminders.data.items.some((r) => r.status === 'due'), `count=${reminders.data.items.length}`);
ok('提醒覆盖 T-7/T-30/T-60/T-90', ['T-7', 'T-30', 'T-60', 'T-90'].every((t) => reminders.data.items.some((r) => r.tier === t)));

const chat = await fetch(`${BASE}/api/chat`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Cookie: manager.cookie },
  body: JSON.stringify({ message: '本月有哪些贷款到期？' }),
}).then((r) => r.json());
ok('对话返回 GenUI block', Array.isArray(chat.blocks) && chat.blocks.length >= 2, JSON.stringify(chat.blocks?.map((b) => b.type)));

const detail = await get('/api/reports/1', manager.cookie);
ok('报告详情含 5 笔贷款', detail.data.loans?.length === 5);

const scripts = await fetch(`${BASE}/api/opportunities/1/scripts`, {
  method: 'POST',
  headers: { Cookie: manager.cookie },
}).then((r) => r.json());
ok('话术覆盖 3 场景', new Set(scripts.scripts?.map((s) => s.scene)).size === 3, `count=${scripts.scripts?.length}`);
ok('话术含合规提示', Boolean(scripts.compliance));

const adminStats = await get('/api/admin/stats', admin.cookie);
ok('管理台统计', adminStats.res.ok && adminStats.data.counts.reports >= 5);
const adminAsManager = await get('/api/admin/stats', manager.cookie);
ok('主管访问管理台被拒', adminAsManager.res.status === 403);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
