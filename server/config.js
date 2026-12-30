import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(ROOT, '.env'), quiet: true });

const dataDir = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');
const uploadDir = path.join(dataDir, 'uploads');
const backupDir = path.join(dataDir, 'backups');
for (const dir of [dataDir, uploadDir, backupDir]) fs.mkdirSync(dir, { recursive: true });

const llmApiKey = process.env.LLM_API_KEY || '';

export const config = {
  root: ROOT,
  env: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 8787),
  host: process.env.HOST || '0.0.0.0',
  dataDir,
  uploadDir,
  backupDir,
  dbPath: process.env.DB_PATH ? path.resolve(process.env.DB_PATH) : path.join(dataDir, 'creditradar.db'),
  sessionSecret: process.env.SESSION_SECRET || 'creditradar-dev-session-secret-change-me',
  encryptionKey: process.env.ENCRYPTION_KEY || '',
  tz: process.env.TZ || 'Asia/Shanghai',
  cookieName: 'cr_session',
  publicDemo: process.env.PUBLIC_DEMO === '1',
  publicDemoAccount: (process.env.PUBLIC_DEMO_ACCOUNT || 'client@demo.local').toLowerCase(),
  accessCode: process.env.DEMO_ACCESS_CODE || '',
  showDemoAccounts: process.env.SHOW_DEMO_ACCOUNTS !== '0',
  sessionDays: 7,
  uploadLimitBytes: Number(process.env.UPLOAD_LIMIT_BYTES || 20 * 1024 * 1024),
  llm: {
    enabled: Boolean(llmApiKey),
    baseUrl: (process.env.LLM_BASE_URL || 'https://api.deepseek.com/v1').replace(/\/+$/, ''),
    apiKey: llmApiKey,
    model: process.env.LLM_MODEL || 'deepseek-chat',
    visionModel: process.env.LLM_VISION_MODEL || '',
    allowRaw: process.env.LLM_ALLOW_RAW !== '0',
    timeoutMs: Number(process.env.LLM_TIMEOUT_MS || 60000),
  },
};

process.env.TZ = config.tz;

export function publicConfig() {
  return {
    env: config.env,
    tz: config.tz,
    llm: {
      enabled: config.llm.enabled,
      provider: config.llm.baseUrl.includes('deepseek') ? 'DeepSeek' : 'OpenAI-compatible',
      model: config.llm.model,
      baseUrl: config.llm.baseUrl,
      allowRaw: config.llm.allowRaw,
    },
  };
}
