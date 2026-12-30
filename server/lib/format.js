export function formatAmount(n) {
  const num = Number(n || 0);
  if (!num) return '0';
  if (num >= 1e8) return `${(num / 1e8).toFixed(num % 1e8 === 0 ? 0 : 2)}亿`;
  if (num >= 1e4) return `${(num / 1e4).toFixed(num % 1e4 === 0 ? 0 : 1)}万`;
  return `${Math.round(num)}`;
}

export function formatAmountFull(n) {
  return `${formatAmount(n)}元`;
}

export function formatDateCn(iso) {
  if (!iso) return '—';
  const [y, m, d] = String(iso).split('-');
  if (!d) return iso;
  return `${y}年${Number(m)}月${Number(d)}日`;
}

export function maskUscc(uscc) {
  if (!uscc || uscc.length < 8) return uscc || '—';
  return `${uscc.slice(0, 4)}**********${uscc.slice(-4)}`;
}
