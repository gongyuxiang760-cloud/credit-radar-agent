export function cx(...parts) {
  return parts.filter(Boolean).join(' ');
}

export function fmtAmount(n) {
  const num = Number(n || 0);
  if (!num) return '0';
  if (num >= 1e8) return `${(num / 1e8).toFixed(num % 1e8 === 0 ? 0 : 2)}亿`;
  if (num >= 1e4) return `${(num / 1e4).toFixed(num % 1e4 === 0 ? 0 : 1)}万`;
  return `${Math.round(num)}`;
}

export function fmtMoney(n) {
  const num = Number(n || 0);
  if (!num) return '0 元';
  if (num >= 1e8) return `${(num / 1e8).toFixed(2)} 亿元`;
  if (num >= 1e4) return `${(num / 1e4).toFixed(num % 1e4 === 0 ? 0 : 1)} 万元`;
  return `${Math.round(num)} 元`;
}

export function fmtNumber(n) {
  return new Intl.NumberFormat('zh-CN').format(Number(n || 0));
}

export function fmtDate(iso, { short = false, cn = false } = {}) {
  if (!iso) return '—';
  const s = String(iso).slice(0, 10);
  const [y, m, d] = s.split('-');
  if (!d) return iso;
  if (cn) return `${y}年${Number(m)}月${Number(d)}日`;
  if (short) return `${Number(m)}/${Number(d)}`;
  return `${y}-${m}-${d}`;
}

export function fmtDateTime(iso) {
  if (!iso) return '—';
  return String(iso).replace('T', ' ').slice(0, 16);
}

export function daysText(days, status = '') {
  if (days === null || days === undefined) return '—';
  if (days < 0) return `${status === 'overdue' ? '逾期' : '已到期'} ${Math.abs(days)} 天`;
  if (days === 0) return '今天到期';
  return `剩 ${days} 天`;
}

export function daysTone(days) {
  if (days === null || days === undefined) return 'muted';
  if (days < 0) return 'danger';
  if (days <= 7) return 'danger';
  if (days <= 30) return 'warn';
  if (days <= 90) return 'info';
  return 'muted';
}

export function tierTone(tier) {
  if (!tier) return 'muted';
  if (tier === 'OVERDUE') return 'danger';
  if (tier === 'MATURED') return 'warn';
  if (tier === 'T-7' || tier === 'T-2') return 'danger';
  if (tier === 'T-30' || tier === 'T-9') return 'warn';
  if (tier === 'T-60' || tier === 'T-16') return 'info';
  return 'muted';
}

export function stageTone(stage) {
  return {
    new: 'muted', contacted: 'info', qualified: 'violet', proposal: 'violet',
    approval: 'warn', won: 'success', lost: 'danger',
  }[stage] || 'muted';
}

export function fmtPercent(n) {
  return `${Math.round(Number(n || 0) * 100)}%`;
}

export function initials(name) {
  if (!name) return '?';
  return String(name).slice(-2);
}

export function monthLabel(month) {
  if (!month) return '';
  return `${Number(month.slice(5, 7))}月`;
}

export function riskText(loan) {
  if (!loan) return '';
  if (loan.status === 'overdue') return '逾期';
  if (/关注|次级|可疑|损失/.test(loan.five_class || '')) return loan.five_class;
  return '';
}

export function tierLabel(tier) {
  return {
    'T-90': '到期前 90 天', 'T-60': '到期前 60 天', 'T-30': '到期前 30 天', 'T-7': '到期前 7 天',
    'T-23': '到期前 23 天', 'T-16': '到期前 16 天', 'T-9': '到期前 9 天', 'T-2': '到期前 2 天',
    OVERDUE: '已逾期', MATURED: '已到期',
  }[tier] || tier || '';
}
