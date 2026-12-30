import React, { useEffect, useState } from 'react';
import { api, navigate } from '../api.js';
import { Card, Button, Badge, Icon, Spinner, Empty } from '../components/ui.jsx';
import { ReminderList } from '../components/GenUI.jsx';
import LoanEditModal from '../components/LoanEditModal.jsx';
import { cx, fmtAmount, fmtDate, daysText, daysTone, stageTone, fmtPercent, tierLabel } from '../format.js';

const TABS = [
  ['loans', '贷款明细'],
  ['opps', '机会与提醒'],
  ['quality', '解析质量'],
  ['raw', '原始报告'],
];

export default function ReportDetail({ id, user, toast }) {
  const [detail, setDetail] = useState(null);
  const [tab, setTab] = useState('loans');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [rawLoading, setRawLoading] = useState(false);

  const load = () => {
    setLoading(true); setError('');
    api(`/reports/${id}`).then(setDetail).catch((e) => setError(e.message)).finally(() => setLoading(false));
  };
  useEffect(load, [id]);

  const loadRaw = async () => {
    if (detail?.rawText) return;
    setRawLoading(true);
    try {
      const d = await api(`/reports/${id}?raw=1`);
      setDetail((prev) => ({ ...prev, rawText: d.rawText }));
      toast?.('原文已解密查看，操作已写入审计日志', 'info');
    } catch (e) {
      toast?.(e.message, 'danger');
    } finally {
      setRawLoading(false);
    }
  };

  if (loading) return <Spinner label="加载报告详情…" />;
  if (error) return <Empty icon="alert" title="报告加载失败" text={error} action={<Button onClick={load}>重试</Button>} />;
  if (!detail) return <Empty icon="doc" title="报告不存在" />;

  const { company, report, loans, opportunities, reminders, parsed, warnings } = detail;
  const totalAmount = loans.reduce((a, l) => a + (l.amount || 0), 0);
  const totalBalance = loans.reduce((a, l) => a + (l.balance || 0), 0);
  const overdue = loans.filter((l) => l.status === 'overdue');

  return (
    <div className="page report-detail-page">
      <div className="detail-top">
        <button className="back-btn" onClick={() => navigate('#/reports')}><Icon name="arrow" size={16} className="flip" />返回征信库</button>
        <div className="detail-actions">
          <Button size="sm" variant="ghost" icon="download" onClick={() => window.open(`/api/reports/${id}/file`, '_blank')}>下载原文</Button>
          <Button size="sm" variant="ghost" icon="refresh" onClick={load}>刷新</Button>
        </div>
      </div>

      <Card className="detail-head">
        <div className="detail-company">
          <div className="company-avatar lg">{(company.name || '?').slice(0, 2)}</div>
          <div>
            <div className="detail-title-row">
              <h2>{company.name}</h2>
              <Badge tone={report.status === 'parsed' ? 'success' : 'warn'}>{report.status === 'parsed' ? '校验通过' : '需人工复核'}</Badge>
              {overdue.length > 0 && <Badge tone="danger">{overdue.length} 笔逾期</Badge>}
            </div>
            <p>{company.industry || '—'} · {company.region || '—'} · {company.uscc || '—'} · 法人 {company.legal_rep || '—'}</p>
            <p className="muted">报告编号 {report.report_no || '—'} · 查询日期 {fmtDate(report.report_date)} · 归属 {report.owner_name || '—'}（{report.team_name || '—'}）</p>
          </div>
        </div>
        <div className="detail-stats">
          <div><span>贷款笔数</span><strong>{loans.length}</strong></div>
          <div><span>授信总额</span><strong>{fmtAmount(totalAmount)}</strong></div>
          <div><span>贷款余额</span><strong>{fmtAmount(totalBalance)}</strong></div>
          <div><span>解析置信度</span><strong>{fmtPercent(report.confidence)}</strong><em>{report.extract_mode === 'llm+rules' ? '模型 + 规则' : '规则'}</em></div>
        </div>
      </Card>

      {parsed?.ai_insight?.text && (
        <div className="block ai-insight">
          <div className="ai-insight-icon"><Icon name="spark" size={18} /></div>
          <div className="ai-insight-body">
            <div className="ai-insight-head">
              <strong>AI 解读</strong>
              <Badge tone="violet">模型生成</Badge>
              {parsed.ai_insight.model && <span className="muted">{parsed.ai_insight.model}</span>}
            </div>
            <p>{parsed.ai_insight.text}</p>
          </div>
        </div>
      )}

      <div className="detail-tabs">
        {TABS.map(([key, label]) => (
          <button key={key} className={cx('detail-tab', tab === key && 'is-on')} onClick={() => { setTab(key); if (key === 'raw') loadRaw(); }}>
            {label}
            {key === 'quality' && warnings?.length > 0 && <i className="tab-dot" />}
          </button>
        ))}
      </div>

      {tab === 'loans' && (
        <Card className="table-card">
          <div className="card-head">
            <div><h3>贷款明细</h3><p>共 {loans.length} 笔；点击“修正”可更新到期日并重算提醒</p></div>
            <Button size="sm" variant="soft" icon="plus" onClick={() => setCreateOpen(true)}>手动补录</Button>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>贷款机构</th><th>业务种类</th><th style={{ textAlign: 'right' }}>授信</th><th style={{ textAlign: 'right' }}>余额</th><th>发放日</th><th>到期日</th><th>剩余</th><th>担保</th><th>五级</th><th>状态</th><th /></tr></thead>
              <tbody>
                {loans.map((l) => (
                  <tr key={l.id}>
                    <td><strong>{l.lender}</strong></td>
                    <td className="muted">{l.loan_type || '—'}</td>
                    <td style={{ textAlign: 'right' }}>{fmtAmount(l.amount)}</td>
                    <td style={{ textAlign: 'right' }}>{fmtAmount(l.balance)}</td>
                    <td>{fmtDate(l.start_date)}</td>
                    <td><strong>{fmtDate(l.maturity_date)}</strong></td>
                    <td><Badge tone={daysTone(l.days_left)}>{daysText(l.days_left, l.status)}</Badge></td>
                    <td className="muted">{l.guarantee_type || '—'}</td>
                    <td>{l.five_class && l.five_class !== '正常' ? <Badge tone="warn">{l.five_class}</Badge> : <span className="muted">正常</span>}</td>
                    <td>{l.status === 'overdue' ? <Badge tone="danger">逾期</Badge> : l.status === 'settled' ? <Badge tone="muted">已结清</Badge> : <Badge tone="success">正常</Badge>}</td>
                    <td><button className="link-btn" onClick={() => setEditing(l)}>修正</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'opps' && (
        <div className="detail-grid">
          <Card>
            <div className="card-head"><div><h3>机会</h3><p>{opportunities.length} 个关联机会</p></div></div>
            {opportunities.length === 0 ? <Empty title="暂无机会" /> : (
              <div className="opp-list">
                {opportunities.map((o) => (
                  <button key={o.id} className="opp-row" onClick={() => navigate(`#/opportunities/${o.id}`)}>
                    <Badge tone={stageTone(o.stage)}>{o.stage_label}</Badge>
                    <span className="opp-main"><strong>{fmtAmount(o.amount)} · {o.owner_name || '—'}</strong><em>{o.next_action || '—'}</em></span>
                    <span className="opp-due">{o.next_action_at ? fmtDate(o.next_action_at) : ''}</span>
                    <Icon name="chevron" size={14} />
                  </button>
                ))}
              </div>
            )}
          </Card>
          <Card>
            <div className="card-head"><div><h3>提醒</h3><p>{reminders.length} 条</p></div><button className="link-btn" onClick={() => navigate('#/reminders')}>全部 <Icon name="arrow" size={13} /></button></div>
            {reminders.length === 0 ? <Empty title="暂无提醒" /> : (
              <ReminderList block={{ type: 'reminder_list', props: {
                title: '', compact: true,
                items: reminders.map((r) => ({ ...r, company_name: company.name, tier_label: tierLabel(r.tier), days_left: r.days_left })),
              } }} onAction={(type, payload) => {
                if (type === 'generate_script') navigate(`#/opportunities/${payload.opportunityId}`);
                if (type === 'reminder_done') api(`/reminders/${payload.id}/done`, { method: 'POST', body: {} }).then(() => { toast?.('已完成', 'success'); load(); });
                if (type === 'reminder_snooze') api(`/reminders/${payload.id}/snooze`, { method: 'POST', body: { days: 3 } }).then(() => { toast?.('已顺延', 'success'); load(); });
              }} />
            )}
          </Card>
        </div>
      )}

      {tab === 'quality' && (
        <div className="detail-grid">
          <Card>
            <div className="card-head"><div><h3>抽取质量</h3><p>规则与模型的合并结果</p></div><Badge tone={report.status === 'parsed' ? 'success' : 'warn'}>{report.status === 'parsed' ? '通过' : '需复核'}</Badge></div>
            <div className="quality-grid">
              <div><span>整体置信度</span><strong>{fmtPercent(report.confidence)}</strong></div>
              <div><span>抽取方式</span><strong>{parsed?.mode === 'llm+rules' ? '模型 + 规则' : '规则'}</strong></div>
              <div><span>文本长度</span><strong>{parsed?.trace?.textLength || '—'} 字</strong></div>
              <div><span>模型</span><strong>{parsed?.trace?.llm?.model || '未启用'}</strong></div>
            </div>
            {warnings?.length > 0 ? (
              <div className="extract-warnings">
                <strong><Icon name="alert" size={14} /> 需要人工复核</strong>
                <ul>{warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
              </div>
            ) : <div className="quality-ok"><Icon name="check" size={16} />字段校验通过，未发现缺失或合计不一致。</div>}
          </Card>
          <Card>
            <div className="card-head"><div><h3>字段级置信度</h3><p>低于 90% 建议人工确认</p></div></div>
            <div className="field-conf">
              {Object.entries(parsed?.fieldConfidence || {}).map(([k, v]) => (
                <div key={k} className="field-conf-row">
                  <span>{k}</span>
                  <span className="conf-track"><span style={{ width: `${Math.round(v * 100)}%` }} className={v >= 0.9 ? 'good' : v >= 0.7 ? 'mid' : 'low'} /></span>
                  <strong>{Math.round(v * 100)}%</strong>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {tab === 'raw' && (
        <Card>
          <div className="card-head"><div><h3>原始报告文本</h3><p>查看原文会写入审计日志；请勿外传</p></div></div>
          {rawLoading ? <Spinner label="解密原文…" /> : detail.rawText ? <pre className="raw-text">{detail.rawText}</pre> : <Empty icon="doc" title="尚未加载原文" text="点击上方“原始报告”或按钮解密查看" action={<Button onClick={loadRaw}>解密查看</Button>} />}
        </Card>
      )}

      <LoanEditModal open={!!editing} loan={editing} onClose={() => setEditing(null)} onSaved={load} toast={toast} />
      <LoanEditModal open={createOpen} reportId={id} onClose={() => setCreateOpen(false)} onSaved={load} toast={toast} />
    </div>
  );
}
