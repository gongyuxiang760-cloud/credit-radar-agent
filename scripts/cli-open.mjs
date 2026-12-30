#!/usr/bin/env node
/**
 * 用命令行打开网页并自动登录。
 * 默认打开 Chrome 窗口并保持；HEADLESS=1 KEEP_OPEN=0 可用于自测。
 */
import { chromium } from 'playwright-core';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:8787';
const EMAIL = process.env.EMAIL || 'manager1@demo.local';
const PASSWORD = process.env.PASSWORD || 'demo1234';
const ACCESS_CODE = process.env.ACCESS_CODE || '';
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const HEADLESS = process.env.HEADLESS === '1';
const KEEP_OPEN = process.env.KEEP_OPEN !== '0' && !HEADLESS;

const browser = await chromium.launch({ headless: HEADLESS, executablePath: CHROME });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 920 } });
const page = await ctx.newPage();

await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 30000 });
await page.waitForTimeout(1200);
const inputs = page.locator('input');
await inputs.nth(0).fill(EMAIL);
await inputs.nth(1).fill(PASSWORD);
if (ACCESS_CODE) await inputs.nth(2).fill(ACCESS_CODE);
await page.getByRole('button', { name: '进入工作台' }).click();
await page.waitForTimeout(2500);
await page.evaluate(() => { location.hash = '#/dashboard'; });
await page.waitForTimeout(1200);

const title = await page.title();
const url = page.url();
console.log(`已登录：${EMAIL}`);
console.log(`页面：${title}`);
console.log(`地址：${url}`);
if (HEADLESS) await page.screenshot({ path: '/tmp/creditradar-cli-open.png' });
if (!KEEP_OPEN) {
  await browser.close();
} else {
  console.log('浏览器已打开；关闭窗口或按 Ctrl+C 结束。');
  process.on('SIGINT', async () => { await browser.close(); process.exit(0); });
  await new Promise(() => {});
}
