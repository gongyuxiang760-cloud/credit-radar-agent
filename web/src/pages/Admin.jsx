import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Card, Button, Badge, Icon, Spinner, Empty } from '../components/ui.jsx';
import { cx, fmtNumber, fmtDateTime } from '../format.js';

export default function Admin({ toast }) {
  const [stats, setStats] = useState(null);
  const [users, setUsers] = useState([]);
  const [audit, setAudit] = useState([]);
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [modelTest, setModelTest] = useState(null);
  const [tab, setTab] = useState('users');

  const load = () => {
    setLoading(true);
    Promise.all([
      api('/admin/stats'), api('/admin/users'), api('/admin/audit?limit=60'), api('/admin/settings'),
    ]).then(([s, u, a, cfg]) => {
      setStats(s); setUsers(u.items || []); setAudit(a.items || []); setSettings(cfg);
    }).catch((e) => toast?.(e.message, 'danger')).finally(() => setLoading(false));
  };
  useEffect(load, []);

  const runReminders = async () => {
    setBusy(true);
    try {
      const r = await api('/admin/run-reminders', { method: 'POST' });
      toast?.(`已扫描：新建 ${r.created} 条，触发 ${r.due} 条`, 'success');
      load();
    } catch (e) { toast?.(e.message, 'danger'); } finally { setBusy(false); }
  };

  const testModel = async () => {
    setBusy(true); setModelTest(null);
    try {
      const r = await api('/admin/model-test', { method: 'POST' });
      setModelTest(r);
      toast?.('模型连接正常', 'success');
    } catch (e) { setModelTest({ error: e.message }); toast?.(e.message, 'danger'); } finally { setBusy(false); }
  };

  const saveSettings = async () => {
    setBusy(true);
    try {
      await api('/admin/settings', { method: 'PATCH', body: settings });
      toast?.('设置已保存', 'success');
      load();
    } catch (e) { toast?.(e.message, 'danger'); } finally { setBusy(false); }
  };

  if (loading) return <Spinner label="加载管理台…" />;
  if (!stats) return <Empty icon="alert" title="管理台不可用" />;

  return (
    <div className="page admin-page">
      <div className="page-head">
        <div><h2>管理台</h2><p>系统健康、模型、调度与审计 · v{stats.version}</p></div>
        <div className="page-actions">
          <Button variant="ghost" size="sm" icon="refresh" onClick={load}>刷新</Button>
          <Button size="sm" icon="clock" loading={busy} onClick={runReminders}>立即运行提醒扫描</Button>
        </div>
      </div>

      <div className="kpi-grid four">
        <div className="kpi-card tone-blue"><span className="kpi-label">企业 / 报告</span><strong className="kpi-value">{stats.counts.companies}<small> / {stats.counts.reports}</small></strong><span className="kpi-hint">贷款 {stats.counts.loans} 笔</span></div>
        <div className="kpi-card tone-teal"><span className="kpi-label">机会 / 提醒</span><strong className="kpi-value">{stats.counts.opportunities}<small> / {stats.counts.reminders}</small></strong><span className="kpi-hint">通知 {stats.counts.notifications} 条</span></div>
        <div className="kpi-card tone-violet"><span className="kpi-label">数据库</span><strong className="kpi-value">{(stats.dbSize / 1024 / 1024).toFixed(1)}<small> MB</small></strong><span className="kpi-hint">用户 {stats.counts.users} 个</span></div>
        <div className="kpi-card tone-green"><span className="kpi-label">运行时长</span><strong className="kpi-value">{Math.floor(stats.uptimeSec / 3600)}<small> 小时</small></strong><span className="kpi-hint">内存 {(stats.memory / 1024 / 1024).toFixed(0)} MB</span></div>
      </div>

      <div className="admin-grid">
        <Card>
          <div className="card-head">
            <div><h3>抽取与模型</h3><p>规则抽取是主链路；模型是可选增强</p></div>
            <div className="model-badges">
              <Badge tone="success">规则抽取 · 已启用</Badge>
              <Badge tone={stats.llm.enabled ? 'success' : 'warn'}>{stats.llm.enabled ? '模型 · 已配置' : '模型 · 未配置（可选）'}</Badge>
            </div>
          </div>
          <div className={cx('model-explain', !stats.llm.enabled && 'is-warn')}>
            <Icon name={stats.llm.enabled ? 'spark' : 'check'} size={18} />
            <div>
              <strong>{stats.llm.enabled ? '模型已接入，规则优先、模型补语义' : '不配模型也能上传真实 PDF'}</strong>
              <p>{stats.llm.enabled
                ? '标准人行版式仍由规则抽取；模型用于非标准版式语义补全与话术润色，失败自动回退。'
                : '人行自主查询版走「PDF 坐标重建 + 规则抽取 + 合计校验」，不依赖模型；非标准版式抽取失败时，可在报告详情「手动补录」继续走完闭环。模型只影响非标准版式与话术个性化。'}</p>
            </div>
          </div>
          <dl className="fact-list">
            <div><dt>规则抽取</dt><dd>已启用（无需模型）</dd></div>
            <div><dt>提供方</dt><dd>{stats.llm.provider}</dd></div>
            <div><dt>模型</dt><dd>{stats.llm.model}</dd></div>
            <div><dt>Base URL</dt><dd className="mono">{stats.llm.baseUrl}</dd></div>
            <div><dt>降级策略</dt><dd>模型不可用时回退规则抽取 + 模板话术</dd></div>
          </dl>
          <div className="block-actions">
            <Button size="sm" icon="spark" loading={busy} disabled={!stats.llm.enabled} onClick={testModel}>测试连接</Button>
            <span className="muted">配置方式：.env 的 LLM_API_KEY，重启生效；密钥不落库</span>
          </div>
          {modelTest && <div className={cx('model-test', modelTest.error ? 'is-error' : 'is-ok')}>
            {modelTest.error ? <><Icon name="alert" size={14} />{modelTest.error}</> : <><Icon name="check" size={14} />连接正常 · {modelTest.latencyMs}ms · {modelTest.model}</>}
          </div>}
        </Card>

        <Card>
          <div className="card-head"><div><h3>提醒调度</h3><p>每日扫描 + 幂等 outbox</p></div><Badge tone="success">运行中</Badge></div>
          <dl className="fact-list">
            <div><dt>调度方式</dt><dd>{stats.scheduler}</dd></div>
            <div><dt>上次运行</dt><dd>{stats.lastReminderRun ? fmtDateTime(stats.lastReminderRun) : '—'}</dd></div>
            <div><dt>提醒档位</dt><dd>T-90 / T-60 / T-30 / T-7（可选最后一个月周提醒）</dd></div>
            <div><dt>幂等键</dt><dd className="mono">loan_id + tier</dd></div>
          </dl>
          {settings && (
            <div className="settings-form">
              <label><span>每日提醒时刻</span>
                <div className="time-inputs">
                  <input type="number" min="0" max="23" value={settings.reminder_hour} onChange={(e) => setSettings({ ...settings, reminder_hour: Number(e.target.value) })} />
                  <em>:</em>
                  <input type="number" min="0" max="59" value={settings.reminder_minute} onChange={(e) => setSettings({ ...settings, reminder_minute: Number(e.target.value) })} />
                </div>
              </label>
              <label className="switch-row"><span>最后一个月每周提醒</span>
                <input type="checkbox" checked={!!settings.weekly_last_month} onChange={(e) => setSettings({ ...settings, weekly_last_month: e.target.checked })} />
              </label>
              <Button size="sm" variant="soft" loading={busy} onClick={saveSettings}>保存设置</Button>
            </div>
          )}
        </Card>
      </div>

      <Card>
        <div className="detail-tabs">
          {[['users', '用户与团队'], ['audit', '审计日志'], ['data', '数据口径']].map(([k, l]) => (
            <button key={k} className={cx('detail-tab', tab === k && 'is-on')} onClick={() => setTab(k)}>{l}</button>
          ))}
        </div>
        {tab === 'users' && (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>姓名</th><th>角色</th><th>团队</th><th>邮箱</th><th style={{ textAlign: 'right' }}>报告</th><th style={{ textAlign: 'right' }}>开放机会</th><th>状态</th></tr></thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td><strong>{u.name}</strong><div className="muted">{u.title}</div></td>
                    <td><Badge tone={u.role === 'admin' ? 'danger' : u.role === 'manager' ? 'violet' : 'info'}>{{ admin: '经营者', manager: '主管', sales: '销售' }[u.role]}</Badge></td>
                    <td>{u.team_name || '—'}</td>
                    <td className="muted">{u.email}</td>
                    <td style={{ textAlign: 'right' }}>{u.report_count}</td>
                    <td style={{ textAlign: 'right' }}>{u.open_count}</td>
                    <td>{u.active ? <Badge tone="success">启用</Badge> : <Badge tone="muted">停用</Badge>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {tab === 'audit' && (
          <div className="audit-list">
            {audit.map((a) => (
              <div key={a.id} className="audit-row">
                <span className="audit-time">{a.created_at}</span>
                <Badge tone="muted">{a.action}</Badge>
                <span className="audit-user">{a.user_name || 'system'}</span>
                <span className="audit-target">{a.target || '—'}</span>
                <span className="audit-detail" title={a.detail}>{a.detail || ''}</span>
              </div>
            ))}
          </div>
        )}
        {tab === 'data' && (
          <div className="data-notes">
            <div><strong>统计范围</strong><p>销售仅本人客户；主管看本团队；经营者看全公司。所有列表与看板共用同一权限过滤。</p></div>
            <div><strong>到期口径</strong><p>以贷款到期日为准；已结清贷款不计入到期看板与提醒。逾期贷款单独生成 OVERDUE 提醒。</p></div>
            <div><strong>提醒幂等</strong><p>唯一键 loan_id + tier；重复扫描不会重复生成。通知按 user_id + reminder_id 去重。</p></div>
            <div><strong>数据保留</strong><p>征信原文加密存储；查看/下载/修改均写审计日志。生产环境请设置 ENCRYPTION_KEY 与备份策略。</p></div>
          </div>
        )}
      </Card>
    </div>
  );
}
