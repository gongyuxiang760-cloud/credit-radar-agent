import React, { useEffect, useMemo, useState } from 'react';
import { api, navigate } from '../api.js';
import { Card, Button, Badge, Icon, Spinner, Empty } from '../components/ui.jsx';
import { FunnelBars } from '../components/Charts.jsx';
import { cx, fmtAmount, fmtDate, daysText, daysTone, stageTone, fmtPercent } from '../format.js';

export default function Funnel({ user }) {
  const [data, setData] = useState(null);
  const [teams, setTeams] = useState([]);
  const [teamId, setTeamId] = useState('');
  const [stage, setStage] = useState('');
  const [opps, setOpps] = useState([]);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (user.role === 'admin') api('/admin/teams').then((d) => setTeams(d.items || [])).catch(() => {});
  }, [user.role]);

  useEffect(() => {
    setLoading(true);
    const q = teamId ? `?teamId=${teamId}` : '';
    Promise.all([
      api(`/funnel${q}`),
      api(`/opportunities${q}${q ? '&' : '?'}${stage ? `stage=${stage}` : ''}`).catch(() => ({ items: [] })),
    ]).then(([f, o]) => { setData(f); setOpps((o.items || []).filter((x) => (stage ? x.stage === stage : x.status === 'open'))); })
      .catch(() => {}).finally(() => setLoading(false));
  }, [teamId, stage, reload]);

  const totals = data?.totals || {};
  const open = useMemo(() => (data?.stages || []).filter((s) => !['won', 'lost'].includes(s.key)), [data]);
  const maxAmount = Math.max(1, ...open.map((s) => s.amount));
  if (loading && !data) return <Spinner label="加载机会漏斗…" />;

  return (
    <div className="page funnel-page">
      <div className="page-head">
        <div><h2>机会漏斗</h2><p>{data?.scope === 'all' ? '全公司' : `${user.team_name} · 团队`} · 共 {totals.count || 0} 个开放机会</p></div>
        <div className="page-actions">
          {user.role === 'admin' && (
            <select className="select-sm" value={teamId} onChange={(e) => setTeamId(e.target.value)}>
              <option value="">全公司</option>
              {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          )}
          <Button variant="ghost" size="sm" icon="refresh" onClick={() => setReload((v) => v + 1)}>刷新</Button>
        </div>
      </div>

      <div className="kpi-grid four">
        <div className="kpi-card tone-blue"><span className="kpi-label">开放机会</span><strong className="kpi-value">{totals.count || 0}</strong><span className="kpi-hint">不含已成交/流失</span></div>
        <div className="kpi-card tone-teal"><span className="kpi-label">管道金额</span><strong className="kpi-value">{fmtAmount(totals.amount || 0)}</strong><span className="kpi-hint">按授信金额</span></div>
        <div className="kpi-card tone-violet"><span className="kpi-label">加权管道</span><strong className="kpi-value">{fmtAmount(open.reduce((a, s) => a + s.weighted, 0))}</strong><span className="kpi-hint">按阶段概率折算</span></div>
        <div className="kpi-card tone-green"><span className="kpi-label">转化率</span><strong className="kpi-value">{totals.conversion || 0}<small>%</small></strong><span className="kpi-hint">已成交 {totals.won || 0} · 流失 {totals.lost || 0}</span></div>
      </div>

      <div className="funnel-layout">
        <Card className="funnel-visual">
          <div className="card-head"><div><h3>阶段漏斗</h3><p>点击阶段查看机会明细</p></div></div>
          <div className="stage-stack">
            {data?.stages.map((s, i) => {
              const width = s.count ? Math.max(8, Math.round((s.amount / maxAmount) * 100)) : 0;
              return (
                <button key={s.key} className={cx('stage-block', stage === s.key && 'is-on')} onClick={() => setStage(stage === s.key ? '' : s.key)}>
                  <span className="stage-block-label"><i style={{ background: s.color }} />{s.label}<em>{s.count} 个</em></span>
                  <span className="stage-block-track">
                    <span className="stage-block-fill" style={{ width: `${width}%`, background: s.color }} />
                    <strong>{fmtAmount(s.amount)}</strong>
                  </span>
                  <span className="stage-block-side">
                    <em>加权 {fmtAmount(s.weighted)}</em>
                    <small>停留 {s.avg_days || 0} 天</small>
                  </span>
                </button>
              );
            })}
          </div>
        </Card>

        <Card className="owner-board">
          <div className="card-head"><div><h3>客户经理排行</h3><p>按加权管道排序</p></div></div>
          {!data?.owners?.length ? <Empty title="暂无数据" /> : (
            <div className="owner-list">
              {data.owners.map((o, i) => (
                <div key={o.id} className="owner-row">
                  <span className={cx('rank', i < 3 && `rank-${i + 1}`)}>{i + 1}</span>
                  <span className="owner-name"><strong>{o.name}</strong><em>{o.team_name}</em></span>
                  <span className="owner-nums"><strong>{fmtAmount(o.amount)}</strong><em>加权 {fmtAmount(o.weighted)}</em></span>
                  <Badge tone="success">成交 {o.won}</Badge>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Card>
        <div className="card-head">
          <div><h3>{stage ? `${data?.stages.find((s) => s.key === stage)?.label} · 机会明细` : '全部开放机会'}</h3><p>{opps.length} 个</p></div>
          {stage && <button className="link-btn" onClick={() => setStage('')}>清除阶段筛选</button>}
        </div>
        {opps.length === 0 ? <Empty title="暂无机会" text="上传征信后自动生成" /> : (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>企业</th><th>贷款</th><th style={{ textAlign: 'right' }}>金额</th><th>到期</th><th>阶段</th><th>负责人</th><th>下一步</th><th /></tr></thead>
              <tbody>
                {opps.map((o) => (
                  <tr key={o.id} className="is-clickable" onClick={() => navigate(`#/opportunities/${o.id}`)}>
                    <td><strong>{o.company_name}</strong><div className="muted">{o.industry}</div></td>
                    <td className="muted">{o.lender}</td>
                    <td style={{ textAlign: 'right' }}>{fmtAmount(o.amount)}</td>
                    <td><div className="cell-stack"><span>{fmtDate(o.maturity_date)}</span><Badge tone={daysTone(o.days_left)}>{daysText(o.days_left, o.loan_status)}</Badge></div></td>
                    <td><Badge tone={stageTone(o.stage)}>{o.stage_label}</Badge></td>
                    <td>{o.owner_name}</td>
                    <td className="ellipsis">{o.next_action || '—'}</td>
                    <td><Icon name="chevron" size={14} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
