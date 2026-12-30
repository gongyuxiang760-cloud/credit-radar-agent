import React, { useEffect, useMemo, useState } from 'react';
import { api, navigate, useRoute } from '../api.js';
import { Card, Button, Badge, Icon, Spinner, Empty } from '../components/ui.jsx';
import { MaturityChart, FunnelBars } from '../components/Charts.jsx';
import { cx, fmtAmount, fmtDate, daysText, daysTone, tierTone, stageTone } from '../format.js';

export default function Dashboard({ user, toast }) {
  const route = useRoute();
  const [data, setData] = useState(null);
  const [opps, setOpps] = useState([]);
  const [teams, setTeams] = useState([]);
  const [teamId, setTeamId] = useState('');
  const [metric, setMetric] = useState('amount');
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (user.role === 'admin') api('/admin/teams').then((d) => setTeams(d.items || [])).catch(() => {});
  }, [user.role]);

  useEffect(() => {
    setLoading(true); setError('');
    Promise.all([
      api(`/dashboard${teamId ? `?teamId=${teamId}` : ''}`),
      api(`/opportunities${teamId ? `?teamId=${teamId}` : ''}`).catch(() => ({ items: [] })),
    ]).then(([d, o]) => {
      setData(d);
      setOpps((o.items || []).filter((x) => x.status === 'open').slice(0, 8));
    }).catch((e) => setError(e.message)).finally(() => setLoading(false));
  }, [teamId, route.path, reload]);

  const kpi = data?.kpi;
  const openStages = useMemo(() => (data?.funnel || []).filter((s) => !['won', 'lost'].includes(s.key)), [data]);
  if (loading) return <Spinner label="正在加载机会看板…" />;
  if (error) return <Empty icon="alert" title="看板加载失败" text={error} action={<Button onClick={() => setTeamId(teamId)}>重试</Button>} />;

  return (
    <div className="page dashboard-page">
      <div className="page-head">
        <div>
          <h2>机会看板</h2>
          <p>{data.scope === 'all' ? '全公司' : data.scope === 'team' ? `${user.team_name} · 团队` : '我的客户'} · 截至 {data.today}</p>
        </div>
        <div className="page-actions">
          {user.role === 'admin' && (
            <select className="select-sm" value={teamId} onChange={(e) => setTeamId(e.target.value)}>
              <option value="">全公司</option>
              {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          )}
          <Button variant="ghost" icon="refresh" size="sm" onClick={() => setReload((v) => v + 1)}>刷新</Button>
        </div>
      </div>

      <div className="kpi-grid four">
        <div className="kpi-card tone-blue">
          <span className="kpi-label">在贷企业</span>
          <strong className="kpi-value">{kpi.companies}</strong>
          <span className="kpi-hint">{kpi.active_loans} 笔在贷 · 余额 {fmtAmount(kpi.active_balance)}</span>
        </div>
        <div className="kpi-card tone-teal">
          <span className="kpi-label">90 天内到期</span>
          <strong className="kpi-value">{kpi.due90_count}<small> 笔</small></strong>
          <span className="kpi-hint">授信 {fmtAmount(kpi.due90_amount)} · 余额 {fmtAmount(kpi.due90_balance)}</span>
        </div>
        <div className="kpi-card tone-amber">
          <span className="kpi-label">待跟进提醒</span>
          <strong className="kpi-value">{kpi.pending_reminders}<small> 条</small></strong>
          <span className="kpi-hint">T-90 / 60 / 30 / 7 四档</span>
        </div>
        <div className="kpi-card tone-red">
          <span className="kpi-label">风险企业</span>
          <strong className="kpi-value">{data.risk.length}<small> 家</small></strong>
          <span className="kpi-hint">逾期 {kpi.overdue_count} 笔 · 余额 {fmtAmount(kpi.overdue_balance)}</span>
        </div>
      </div>

      <div className="dash-grid">
        <Card className="span-2 chart-card">
          <div className="card-head">
            <div><h3>到期分布</h3><p>未来 12 个月，按贷款到期日聚合</p></div>
            <div className="segmented">
              <button className={metric === 'amount' ? 'is-on' : ''} onClick={() => setMetric('amount')}>按金额</button>
              <button className={metric === 'count' ? 'is-on' : ''} onClick={() => setMetric('count')}>按笔数</button>
            </div>
          </div>
          <MaturityChart months={data.maturity} metric={metric} onSelect={(m) => navigate(`#/reports?month=${m}`)} />
          <div className="chart-foot">
            <span><i className="dot dot-teal" /> 到期金额 / 笔数</span>
            <span className="muted">点击月份下钻到企业清单</span>
          </div>
        </Card>

        <Card className="funnel-card">
          <div className="card-head">
            <div><h3>机会漏斗</h3><p>{kpi.pipeline_count} 个开放机会 · {fmtAmount(kpi.pipeline_amount)}</p></div>
            <button className="link-btn" onClick={() => navigate('#/funnel')}>详情 <Icon name="arrow" size={13} /></button>
          </div>
          <div className="funnel-totals">
            <span><em>{fmtAmount(kpi.pipeline_weighted)}</em> 加权管道</span>
            <span><em>{data.funnel.find((s) => s.key === 'won')?.count || 0}</em> 已成交</span>
          </div>
          <FunnelBars stages={data.funnel} showWeighted={false} />
        </Card>

        <Card className="span-2">
          <div className="card-head">
            <div><h3>本月重点机会</h3><p>按到期日排序，优先处理 7 天内到期</p></div>
            <button className="link-btn" onClick={() => navigate('#/funnel')}>全部机会 <Icon name="arrow" size={13} /></button>
          </div>
          {opps.length === 0 ? <Empty title="暂无开放机会" text="上传征信后会自动生成机会" /> : (
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>企业</th><th>贷款</th><th style={{ textAlign: 'right' }}>金额</th><th>到期</th><th>阶段</th><th>负责人</th><th>下一步</th></tr></thead>
                <tbody>
                  {opps.map((o) => (
                    <tr key={o.id} className="is-clickable" onClick={() => navigate(`#/opportunities/${o.id}`)}>
                      <td><strong>{o.company_name}</strong></td>
                      <td className="muted">{o.lender}</td>
                      <td style={{ textAlign: 'right' }}>{fmtAmount(o.amount)}</td>
                      <td><div className="cell-stack"><span>{fmtDate(o.maturity_date)}</span><Badge tone={daysTone(o.days_left)}>{daysText(o.days_left, o.loan_status)}</Badge></div></td>
                      <td><Badge tone={stageTone(o.stage)}>{o.stage_label}</Badge></td>
                      <td>{o.owner_name}</td>
                      <td className="ellipsis" title={o.next_action}>{o.next_action || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card className="risk-card">
          <div className="card-head">
            <div><h3>风险预警</h3><p>逾期与五级分类关注</p></div>
            <Badge tone="danger">{data.risk.length}</Badge>
          </div>
          {data.risk.length === 0 ? <Empty icon="check" title="暂无风险" text="所有在贷企业分类正常" /> : (
            <div className="risk-list">
              {data.risk.map((r) => (
                <button key={r.id} className="risk-row" onClick={() => navigate(`#/reports?q=${encodeURIComponent(r.name)}`)}>
                  <span className={cx('risk-mark', r.overdue_days > 0 && 'is-overdue')}><Icon name="alert" size={14} /></span>
                  <span className="risk-main"><strong>{r.name}</strong><em>{r.owner_name || '—'} · {r.five_classes || '关注'}</em></span>
                  <span className="risk-num">{r.overdue_days > 0 ? `逾期 ${r.overdue_days} 天` : fmtDate(r.nearest_maturity)}</span>
                </button>
              ))}
            </div>
          )}
        </Card>

        <Card className="span-3">
          <div className="card-head">
            <div><h3>待办提醒</h3><p>已到触发日或即将触发</p></div>
            <button className="link-btn" onClick={() => navigate('#/reminders')}>提醒中心 <Icon name="arrow" size={13} /></button>
          </div>
          {data.reminders.length === 0 ? <Empty icon="check" title="暂无待办" text="到期提醒会自动出现在这里" /> : (
            <div className="reminder-strip">
              {data.reminders.map((r) => (
                <button key={r.id} className="reminder-mini" onClick={() => navigate('#/reminders')}>
                  <Badge tone={tierTone(r.tier)}>{r.tier_label}</Badge>
                  <strong>{r.company_name}</strong>
                  <span>{r.lender} · {fmtAmount(r.amount)}</span>
                  <em>{fmtDate(r.maturity_date)} · {daysText(r.days_left, r.loan_status)}</em>
                </button>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
