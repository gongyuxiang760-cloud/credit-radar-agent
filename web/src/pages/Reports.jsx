import React, { useEffect, useMemo, useState } from 'react';
import { api, navigate, useRoute } from '../api.js';
import { Card, Button, Badge, Icon, Spinner, Empty } from '../components/ui.jsx';
import { cx, fmtAmount, fmtDate, daysText, daysTone, fmtPercent } from '../format.js';

function nextMonths(n = 12) {
  const out = [];
  const now = new Date();
  for (let i = 0; i < n; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
    out.push({ value: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, label: `${d.getFullYear()}年${d.getMonth() + 1}月` });
  }
  return out;
}

export default function Reports({ user, toast, onUpload }) {
  const route = useRoute();
  const [q, setQ] = useState(route.query.q || '');
  const [month, setMonth] = useState(route.query.month || '');
  const [risk, setRisk] = useState(false);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const months = useMemo(() => nextMonths(12), []);

  useEffect(() => {
    setQ(route.query.q || '');
    setMonth(route.query.month || '');
  }, [route.query.q, route.query.month]);

  useEffect(() => {
    const t = setTimeout(() => {
      setLoading(true); setError('');
      const params = new URLSearchParams();
      if (q) params.set('q', q);
      if (month) params.set('month', month);
      if (risk) params.set('risk', '1');
      api(`/reports?${params}`).then((d) => setItems(d.items || []))
        .catch((e) => setError(e.message)).finally(() => setLoading(false));
    }, 220);
    return () => clearTimeout(t);
  }, [q, month, risk]);

  const totals = items.reduce((a, r) => ({
    loans: a.loans + (r.loan_count || 0),
    amount: a.amount + (r.total_amount || 0),
    balance: a.balance + (r.total_balance || 0),
    overdue: a.overdue + (r.overdue_count || 0),
  }), { loans: 0, amount: 0, balance: 0, overdue: 0 });

  return (
    <div className="page reports-page">
      <div className="page-head">
        <div>
          <h2>征信库</h2>
          <p>已解析 {items.length} 份报告 · {totals.loans} 笔贷款 · 余额 {fmtAmount(totals.balance)}</p>
        </div>
        <div className="page-actions">
          <Button icon="upload" onClick={onUpload}>上传征信</Button>
        </div>
      </div>

      <Card className="filter-bar">
        <div className="search-input">
          <Icon name="search" size={16} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜索企业名称或统一社会信用代码…" />
          {q && <button className="search-clear" onClick={() => setQ('')}><Icon name="close" size={13} /></button>}
        </div>
        <select className="select-sm" value={month} onChange={(e) => setMonth(e.target.value)}>
          <option value="">全部到期月份</option>
          {months.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
        </select>
        <label className={cx('check-chip', risk && 'is-on')}>
          <input type="checkbox" checked={risk} onChange={(e) => setRisk(e.target.checked)} />
          <Icon name="alert" size={13} />只看风险
        </label>
        {(q || month || risk) && <button className="link-btn" onClick={() => { setQ(''); setMonth(''); setRisk(false); }}>清除筛选</button>}
      </Card>

      {loading ? <Spinner label="加载征信列表…" /> : error ? <Empty icon="alert" title="加载失败" text={error} /> : items.length === 0 ? (
        <Empty icon="reports" title="没有匹配的征信报告" text="换个筛选条件，或上传一份新的企业征信。" action={<Button icon="upload" onClick={onUpload}>上传征信</Button>} />
      ) : (
        <Card className="table-card">
          <div className="table-wrap">
            <table className="data-table reports-table">
              <thead>
                <tr>
                  <th>企业</th><th>行业 / 地区</th><th style={{ textAlign: 'right' }}>贷款</th>
                  <th style={{ textAlign: 'right' }}>授信</th><th style={{ textAlign: 'right' }}>余额</th>
                  <th>最近到期</th><th>风险</th><th>归属</th><th>解析</th><th />
                </tr>
              </thead>
              <tbody>
                {items.map((r) => (
                  <tr key={r.id} className="is-clickable" onClick={() => navigate(`#/reports/${r.id}`)}>
                    <td>
                      <div className="company-cell">
                        <span className="company-mini">{(r.company_name || '?').slice(0, 2)}</span>
                        <div><strong>{r.company_name}</strong><em>{r.uscc || '—'}</em></div>
                      </div>
                    </td>
                    <td><div className="cell-stack"><span>{r.industry || '—'}</span><em>{r.region || '—'}</em></div></td>
                    <td style={{ textAlign: 'right' }}>{r.loan_count}</td>
                    <td style={{ textAlign: 'right' }}>{fmtAmount(r.total_amount)}</td>
                    <td style={{ textAlign: 'right' }}>{fmtAmount(r.total_balance)}</td>
                    <td>
                      <div className="cell-stack">
                        <span>{fmtDate(r.nearest_maturity)}</span>
                        <Badge tone={daysTone(r.nearest_days_left)}>{daysText(r.nearest_days_left, r.overdue_count ? 'overdue' : '')}</Badge>
                      </div>
                    </td>
                    <td>
                      {r.overdue_count > 0 ? <Badge tone="danger">逾期 {r.overdue_count}</Badge>
                        : r.watch_count > 0 ? <Badge tone="warn">关注 {r.watch_count}</Badge>
                          : <Badge tone="success">正常</Badge>}
                    </td>
                    <td>{r.owner_name || '—'}</td>
                    <td>
                      <div className="cell-stack">
                        <Badge tone={r.status === 'parsed' ? 'success' : 'warn'}>{r.status === 'parsed' ? '已校验' : '待复核'}</Badge>
                        <em>{fmtPercent(r.confidence)}</em>
                      </div>
                    </td>
                    <td><Icon name="chevron" size={15} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
