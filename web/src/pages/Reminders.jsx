import React, { useEffect, useState } from 'react';
import { api, navigate } from '../api.js';
import { Card, Button, Badge, Icon, Spinner, Empty } from '../components/ui.jsx';
import ScriptModal from '../components/ScriptModal.jsx';
import { cx, fmtAmount, fmtDate, daysText, daysTone, tierTone, tierLabel } from '../format.js';

const STATUS_TABS = [
  ['open', '待处理'],
  ['done', '已完成'],
  ['all', '全部'],
];
const TIERS = [['', '全部档位'], ['T-90', 'T-90'], ['T-60', 'T-60'], ['T-30', 'T-30'], ['T-7', 'T-7'], ['OVERDUE', '逾期'], ['MATURED', '已到期']];

export default function Reminders({ user, toast }) {
  const [status, setStatus] = useState('open');
  const [tier, setTier] = useState('');
  const [ownerId, setOwnerId] = useState('');
  const [ownerList, setOwnerList] = useState([]);
  const [items, setItems] = useState([]);
  const [counts, setCounts] = useState({ due: 0, pending: 0 });
  const [loading, setLoading] = useState(true);
  const [scriptFor, setScriptFor] = useState(null);

  useEffect(() => {
    if (user.role !== 'sales') api('/team/users').then((d) => setOwnerList(d.items || [])).catch(() => {});
  }, [user.role]);

  const load = () => {
    setLoading(true);
    const params = new URLSearchParams({ status });
    if (tier) params.set('tier', tier);
    if (ownerId) params.set('ownerId', ownerId);
    api(`/reminders?${params}`).then((d) => { setItems(d.items || []); setCounts(d.counts || {}); })
      .catch((e) => toast?.(e.message, 'danger')).finally(() => setLoading(false));
  };
  useEffect(load, [status, tier, ownerId]);

  const done = async (id) => {
    try {
      await api(`/reminders/${id}/done`, { method: 'POST', body: {} });
      toast?.('已完成，跟进记录已写入机会', 'success');
      load();
    } catch (e) { toast?.(e.message, 'danger'); }
  };
  const snooze = async (id) => {
    try {
      await api(`/reminders/${id}/snooze`, { method: 'POST', body: { days: 3 } });
      toast?.('已顺延 3 天', 'success');
      load();
    } catch (e) { toast?.(e.message, 'danger'); }
  };

  const due = counts.due || 0;
  const pending = counts.pending || 0;

  return (
    <div className="page reminders-page">
      <div className="page-head">
        <div><h2>提醒中心</h2><p>按贷款到期日自动生成 T-90 / T-60 / T-30 / T-7，最后一个月可选周提醒</p></div>
        <div className="page-actions">
          {user.role !== 'sales' && (
            <select className="select-sm" value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
              <option value="">全部客户经理</option>
              {ownerList.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          )}
          <Button variant="ghost" icon="refresh" size="sm" onClick={load}>刷新</Button>
        </div>
      </div>

      <div className="kpi-grid three">
        <div className="kpi-card tone-red"><span className="kpi-label">已触发</span><strong className="kpi-value">{due}</strong><span className="kpi-hint">今天及之前到期触发</span></div>
        <div className="kpi-card tone-amber"><span className="kpi-label">待触发</span><strong className="kpi-value">{pending}</strong><span className="kpi-hint">已排程，等待时间点</span></div>
        <div className="kpi-card tone-blue"><span className="kpi-label">当前筛选</span><strong className="kpi-value">{items.length}</strong><span className="kpi-hint">{status === 'open' ? '待处理' : status === 'done' ? '已完成' : '全部'} · {tier ? tierLabel(tier) : '全部档位'}</span></div>
      </div>

      <Card className="filter-bar">
        <div className="segmented">
          {STATUS_TABS.map(([k, l]) => <button key={k} className={status === k ? 'is-on' : ''} onClick={() => setStatus(k)}>{l}</button>)}
        </div>
        <div className="chip-row">
          {TIERS.map(([k, l]) => <button key={k} className={cx('chip', tier === k && 'is-on')} onClick={() => setTier(k)}>{l}</button>)}
        </div>
      </Card>

      {loading ? <Spinner label="加载提醒…" /> : items.length === 0 ? (
        <Empty icon="check" title="没有符合条件的提醒" text="到期提醒会自动生成；可切换档位或查看全部。" />
      ) : (
        <div className="reminder-grid">
          {items.map((r) => (
            <Card key={r.id} className={cx('reminder-tile', r.status === 'due' && 'is-due', r.status === 'done' && 'is-done')}>
              <div className="tile-head">
                <Badge tone={tierTone(r.tier)}>{r.tier_label || tierLabel(r.tier)}</Badge>
                {r.status === 'due' ? <Badge tone="warn" dot>已触发</Badge> : r.status === 'done' ? <Badge tone="success">已完成</Badge> : <Badge tone="muted">待触发</Badge>}
                <span className="tile-date">{r.scheduled_at}</span>
              </div>
              <div className="tile-company">
                <h3>{r.company_name}</h3>
                <span>{r.industry || '—'}</span>
              </div>
              <div className="tile-loan">
                <div><span>贷款</span><strong>{r.lender}</strong></div>
                <div><span>金额</span><strong>{fmtAmount(r.amount)}</strong></div>
                <div><span>余额</span><strong>{fmtAmount(r.balance)}</strong></div>
                <div><span>到期</span><strong>{fmtDate(r.maturity_date)}</strong></div>
              </div>
              <div className="tile-badges">
                <Badge tone={daysTone(r.days_left)}>{daysText(r.days_left, r.loan_status)}</Badge>
                {r.loan_status === 'overdue' && <Badge tone="danger">贷款逾期</Badge>}
                {r.stage && <Badge tone="violet">{r.stage_label || r.stage}</Badge>}
              </div>
              {r.payload?.action && <p className="tile-action"><Icon name="target" size={14} />{r.payload.action}</p>}
              <div className="tile-actions">
                <Button size="sm" icon="spark" onClick={() => setScriptFor(r.opportunity_id)} disabled={!r.opportunity_id}>生成话术</Button>
                {r.status !== 'done' && <Button size="sm" variant="soft" icon="check" onClick={() => done(r.id)}>完成</Button>}
                {r.status !== 'done' && <Button size="sm" variant="ghost" icon="clock" onClick={() => snooze(r.id)}>顺延</Button>}
                {r.opportunity_id && <Button size="sm" variant="ghost" onClick={() => navigate(`#/opportunities/${r.opportunity_id}`)}>机会</Button>}
              </div>
            </Card>
          ))}
        </div>
      )}

      <ScriptModal open={!!scriptFor} opportunityId={scriptFor} onClose={() => setScriptFor(null)} toast={toast} />
    </div>
  );
}
