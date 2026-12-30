import { chromium } from 'playwright-core';

const BASE = 'http://127.0.0.1:8787';
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const errors = [];

async function newPage() {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  return page;
}

async function login(page, name) {
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  await page.getByRole('button', { name: new RegExp(name) }).click();
  await page.waitForTimeout(1200);
}

const page = await newPage();
await page.goto(BASE, { waitUntil: 'networkidle' });
await page.waitForTimeout(700);
await page.screenshot({ path: '/tmp/cr-login.png' });

await login(page, '刘敏');
await page.evaluate(() => { location.hash = '#/dashboard'; });
await page.waitForTimeout(900);
await page.screenshot({ path: '/tmp/cr-dashboard.png' });

await page.evaluate(() => { location.hash = '#/chat'; });
await page.waitForTimeout(500);
await page.locator('textarea').fill('本月有哪些贷款到期？');
await page.locator('textarea').press('Enter');
await page.waitForTimeout(1200);
await page.screenshot({ path: '/tmp/cr-chat.png' });

await page.locator('textarea').fill('给我一条最紧急的续贷话术');
await page.locator('textarea').press('Enter');
await page.waitForTimeout(1200);
await page.screenshot({ path: '/tmp/cr-chat-script.png' });

await page.evaluate(() => { location.hash = '#/reports'; });
await page.waitForTimeout(800);
await page.screenshot({ path: '/tmp/cr-reports.png' });

await page.locator('tr.is-clickable').first().click();
await page.waitForTimeout(900);
await page.screenshot({ path: '/tmp/cr-report-detail.png' });

await page.evaluate(() => { location.hash = '#/reminders'; });
await page.waitForTimeout(800);
await page.screenshot({ path: '/tmp/cr-reminders.png' });

await page.evaluate(() => { location.hash = '#/funnel'; });
await page.waitForTimeout(800);
await page.screenshot({ path: '/tmp/cr-funnel.png' });

await page.evaluate(() => { location.hash = '#/opportunities/1'; });
await page.waitForTimeout(900);
await page.screenshot({ path: '/tmp/cr-opportunity.png' });

await page.getByRole('button', { name: '上传征信' }).first().click();
await page.waitForTimeout(500);
await page.screenshot({ path: '/tmp/cr-upload.png' });
await page.keyboard.press('Escape');

const admin = await newPage();
await login(admin, '周总');
await admin.evaluate(() => { location.hash = '#/admin'; });
await admin.waitForTimeout(900);
await admin.screenshot({ path: '/tmp/cr-admin.png' });

console.log('errors:', errors.length ? errors : 'none');
await browser.close();
