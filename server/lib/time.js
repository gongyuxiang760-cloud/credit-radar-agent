import { config } from '../config.js';

const DATE_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: config.tz, year: 'numeric', month: '2-digit', day: '2-digit',
});
const DT_FMT = new Intl.DateTimeFormat('sv-SE', {
  timeZone: config.tz, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
});

export function todayISO(date = new Date()) {
  return DATE_FMT.format(date);
}

export function nowLocal(date = new Date()) {
  return DT_FMT.format(date).replace('T', ' ');
}

export function normalizeDate(value) {
  if (!value) return null;
  const s = String(value).trim();
  let m = s.match(/(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
  if (m) {
    const [, y, mo, d] = m;
    return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return null;
}

export function addDays(iso, days) {
  if (!iso) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const ts = Date.UTC(y, m - 1, d) + days * 86400000;
  const dt = new Date(ts);
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

export function daysBetween(fromISO, toISO) {
  if (!fromISO || !toISO) return null;
  const [y1, m1, d1] = fromISO.split('-').map(Number);
  const [y2, m2, d2] = toISO.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

export function monthOf(iso) {
  return iso ? iso.slice(0, 7) : null;
}

export function monthLabel(month) {
  if (!month) return '';
  const [y, m] = month.split('-');
  return `${Number(m)}月`;
}

export function monthRange(startMonth, count) {
  const [y, m] = startMonth.split('-').map(Number);
  const out = [];
  for (let i = 0; i < count; i++) {
    const d = new Date(Date.UTC(y, m - 1 + i, 1));
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  return out;
}

export function currentMonth() {
  return todayISO().slice(0, 7);
}

export function startOfMonth(month) {
  return `${month}-01`;
}

export function endOfMonth(month) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m, 0));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

export function formatCnDate(iso) {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-');
  return `${y}年${Number(m)}月${Number(d)}日`;
}

export function daysLeftText(days) {
  if (days === null || days === undefined) return '—';
  if (days < 0) return `已逾期 ${Math.abs(days)} 天`;
  if (days === 0) return '今天到期';
  return `剩 ${days} 天`;
}
