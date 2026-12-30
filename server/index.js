import cron from 'node-cron';
import { createApp } from './app.js';
import { config } from './config.js';
import { setting, setSetting } from './db.js';
import { materializeAllReminders, markDueReminders } from './lib/reminders.js';
import { nowLocal } from './lib/time.js';
import { get } from './db.js';
import { seed } from './seed.js';

// 首次启动自动灌入演示数据；生产环境可设 AUTO_SEED=0
if ((get('SELECT COUNT(*) AS c FROM users')?.c || 0) === 0 && process.env.AUTO_SEED !== '0') {
  console.log('[CreditRadar] 空库启动，正在导入演示数据…');
  try {
    await seed({ force: false });
  } catch (err) {
    console.error('[CreditRadar] 自动导入失败，服务仍将启动。可手动执行 npm run seed。', err);
  }
}

const app = createApp();
const server = app.listen(config.port, config.host, () => {
  console.log(`[CreditRadar] http://${config.host}:${config.port}  (env=${config.env}, tz=${config.tz})`);
  console.log(`[CreditRadar] LLM ${config.llm.enabled ? `enabled: ${config.llm.model}` : 'disabled (规则+模板模式)'}`);
});

function runReminderJob(reason = 'manual') {
  try {
    const created = materializeAllReminders();
    const result = markDueReminders();
    const stamp = nowLocal();
    setSetting('last_reminder_run', nowLocal());
    setSetting('last_reminder_run_date', stamp.slice(0, 10));
    console.log(`[reminders] ${reason} at ${stamp} created=${created} due=${result.due} notified=${result.notified}`);
    return { created, ...result };
  } catch (err) {
    console.error('[reminders] failed', err);
    return null;
  }
}

// 启动后先补一次，保证离线期间到期的提醒不会丢
setTimeout(() => runReminderJob('startup'), 1200);

// 每 10 分钟检查一次；到达管理员设置的提醒时刻后，每天只跑一次
cron.schedule('*/10 * * * *', () => {
  const now = nowLocal();
  const hhmm = now.slice(11, 16);
  const hour = String(Number(setting('reminder_hour', '8'))).padStart(2, '0');
  const minute = String(Number(setting('reminder_minute', '30'))).padStart(2, '0');
  const target = `${hour}:${minute}`;
  const today = now.slice(0, 10);
  if (hhmm >= target && setting('last_reminder_run_date', '') !== today) {
    runReminderJob('scheduled');
  }
}, { timezone: config.tz });

function shutdown(signal) {
  console.log(`[CreditRadar] ${signal} received, shutting down...`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000);
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

export { app, server, runReminderJob };
