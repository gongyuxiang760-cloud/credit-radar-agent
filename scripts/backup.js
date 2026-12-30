import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { config } from '../server/config.js';
import { db } from '../server/db.js';

fs.mkdirSync(config.backupDir, { recursive: true });
const stampParts = new Intl.DateTimeFormat('sv-SE', { timeZone: config.tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(new Date());
const stamp = stampParts.replace(/\D/g, '').slice(0, 14);
const dbFile = path.join(config.backupDir, `creditradar-${stamp}.db`);
const uploadsFile = path.join(config.backupDir, `uploads-${stamp}.tgz`);

const escaped = dbFile.replace(/'/g, "''");
db.exec(`VACUUM INTO '${escaped}'`);

const uploadDir = path.join(config.dataDir, 'uploads');
if (fs.existsSync(uploadDir)) {
  execFileSync('tar', ['-czf', uploadsFile, '-C', config.dataDir, 'uploads']);
} else {
  fs.writeFileSync(uploadsFile, '');
}

// 只保留最近 14 天
const cutoff = Date.now() - 14 * 86400000;
for (const f of fs.readdirSync(config.backupDir)) {
  const full = path.join(config.backupDir, f);
  try {
    if (fs.statSync(full).mtimeMs < cutoff) fs.unlinkSync(full);
  } catch { /* ignore */ }
}

console.log(JSON.stringify({
  ok: true,
  db: dbFile,
  uploads: uploadsFile,
  dbBytes: fs.statSync(dbFile).size,
}, null, 2));
