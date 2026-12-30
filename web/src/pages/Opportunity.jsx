import React, { useEffect, useState } from 'react';
import { api, navigate } from '../api.js';
import { Card, Button, Badge, Icon, Spinner, Empty } from '../components/ui.jsx';
import { ScriptCard } from '../components/GenUI.jsx';
import { cx, fmtAmount, fmtDate, fmtDate as fmtD, daysText, daysTone, stageTone, tierTone, tierLabel } from '../format.js';

const STAGES = [
  ['new', '待触达'], ['contacted', '已触达'], ['qualified', '需求确认'],
  ['proposal', '方案沟通'], ['approval', '银行审批'], ['won', '续贷/放款'], ['lost', '已流失'],
];

export default function Opportunity({ id, user, toast }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [noteType, setNoteType] = useState('电话');
  const [scripts, setScripts] = useState(null);

  const load = () => {
    setLoading(true);
    api(`/opportunities/${id}`).then((d) => {
      setData(d);
      setScripts(d.scripts);
    }).catch((e) => toast?.(e.message, 'danger')).finally(() => setLoading(false));
  };
  useEffect(load, [id]);

  const setStage = async (stage) => {
    try {
      await api(`/opportunities/${id}`, { method: 'PATCH', body: { stage } });
      toast?.('阶段已更新', 'success');
      load();
    } catch (e) { toast?.(e.message, 'danger'); }
  };

  const generate = async () => {
    setBusy(true);
    try {
      const res = await api(`/opportunities/${id}/scripts`, { method: 'POST' });
      setScripts(res);
      toast?.('话术已生成', 'success');
    } catch (e) { toast?.(e.message, 'danger'); } finally { setBusy(false); }
  };

  const addNote = async () => {
    if (!note.trim()) return;
    setBusy(true);
    try {
      const res = await api(`/opportunities/${id}/interactions`, { method: 'POST', body: { type: noteType, note } });
      setNote('');
      setData((d) => ({ ...d, interactions: res.interactions }));
      toast?.('跟进已记录', 'success');
    } catch (e) { toast?.(e.message, 'danger'); } finally { setBusy(false); }
  };

  if (loading) return <Spinner label="加载机会详情…" />;
  if (!data) return <Empty icon="alert" title="机会不存在" />;
  const { opportunity: o, context: c, interactions, reminders } = data;

  return (
    <div className="page opportunity-page">
      <div className="detail-top">
        <button className="back-btn" onClick={() => navigate('#/funnel')}><Icon name="arrow" size={16} className="flip" />返回漏斗</button>
        <Button size="sm" variant="ghost" icon="refresh" onClick={load}>刷新</Button>
      </div>

      <Card className="opp-hero">
        <div className="opp-hero-main">
          <div className="company-avatar lg">{(c.company_name || '?').slice(0, 2)}</div>
          <div>
            <div className="detail-title-row">
              <h2>{c.company_name}</h2>
              <Badge tone={stageTone(o.stage)}>{c.stage_label}</Badge>
              {o.loan_status === 'overdue' && <Badge tone="danger">贷款逾期</Badge>}
            </div>
            <p>{c.industry} · {c.region} · {c.lender} · {c.amount_text} · {c.maturity_text} 到期</p>
            <p className="muted">负责人 {c.owner_name || '—'} · 最近跟进 {c.last_interaction}</p>
          </div>
        </div>
        <div className="opp-hero-stats">
          <div><span>机会金额</span><strong>{fmtAmount(o.amount)}</strong></div>
          <div><span>剩余</span><strong className={cx('tone-text', daysTone(c.days_left))}>{c.days_text}</strong></div>
          <div><span>阶段概率</span><strong>{Math.round((o.probability || 0) * 100)}%</strong></div>
          <div><span>预计完成</span><strong>{fmtDate(o.expected_close)}</strong></div>
        </div>
      </Card>

      <Card className="stage-bar">
        {STAGES.map(([key, label]) => (
          <button key={key} className={cx('stage-pill', o.stage === key && 'is-on')} onClick={() => setStage(key)}>{label}</button>
        ))}
      </Card>

      <div className="opp-layout">
        <div className="opp-main-col">
          <Card>
            <div className="card-head"><div><h3>下一步动作</h3><p>系统按剩余天数与风险生成，可人工调整</p></div></div>
            <div className="next-action big">
              <Icon name="target" size={18} />
              <div><strong>{o.next_action || '—'}</strong><p>{o.next_action_at ? `建议在 ${fmtDate(o.next_action_at)} 前完成` : '尚未设置截止时间'}</p></div>
            </div>
          </Card>

          <Card>
            <div className="card-head">
              <div><h3>沟通话术</h3><p>{scripts ? `${scripts.scripts?.length || 0} 条 · ${scripts.source === 'llm' ? '模型生成' : '模板库'}` : '尚未生成'}</p></div>
              <Button size="sm" icon="spark" loading={busy} onClick={generate}>{scripts ? '重新生成' : '生成话术'}</Button>
            </div>
            {scripts ? (
              <ScriptCard block={{ type: 'script_card', props: {
                scripts: scripts.scripts, compliance: scripts.compliance, source: scripts.source,
                opportunity_id: o.id, company_name: c.company_name,
              } }} embedded onAction={(type, payload) => {
                if (type === 'toast') toast?.(payload.message, payload.tone);
              }} />
            ) : <Empty icon="spark" title="还没有话术" text="点击“生成话术”，会结合贷款金额、到期日和阶段生成电话/微信/当面版本。" />}
          </Card>

          <Card>
            <div className="card-head"><div><h3>跟进记录</h3><p>{interactions.length} 条</p></div></div>
            <div className="note-form">
              <select value={noteType} onChange={(e) => setNoteType(e.target.value)}>
                {['电话', '微信', '当面', '邮件', '备注'].map((t) => <option key={t}>{t}</option>)}
              </select>
              <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="记录客户原话、银行反馈、下一步时间…" />
              <Button size="sm" loading={busy} onClick={addNote}>记录</Button>
            </div>
            <div className="timeline">
              {interactions.length === 0 && <Empty title="暂无跟进" text="第一次触达后记录在这里" />}
              {interactions.map((i) => (
                <div key={i.id} className="timeline-row">
                  <span className="timeline-dot" />
                  <div className="timeline-body">
                    <strong>{i.type} <em>{i.user_name || '—'}</em></strong>
                    <p>{i.note}</p>
                  </div>
                  <span className="timeline-time">{fmtD(i.created_at)}</span>
                </div>
              ))}
            </div>
          </Card>
        </div>

        <div className="opp-side-col">
          <Card>
            <div className="card-head"><div><h3>贷款事实</h3><p>来自征信抽取</p></div></div>
            <dl className="fact-list">
              <div><dt>贷款机构</dt><dd>{c.lender || '—'}</dd></div>
              <div><dt>业务种类</dt><dd>{c.loan_type || '—'}</dd></div>
              <div><dt>授信金额</dt><dd>{c.amount_text}</dd></div>
              <div><dt>贷款余额</dt><dd>{c.balance_text}</dd></div>
              <div><dt>到期日</dt><dd>{c.maturity_text}</dd></div>
              <div><dt>担保方式</dt><dd>{c.guarantee_type || '—'}</dd></div>
              <div><dt>五级分类</dt><dd>{c.five_class || '—'}</dd></div>
              <div><dt>风险提示</dt><dd>{c.risk_text}</dd></div>
            </dl>
          </Card>
          <Card>
            <div className="card-head"><div><h3>提醒</h3><p>{reminders.length} 条</p></div></div>
            <div className="mini-reminders">
              {reminders.map((r) => (
                <div key={r.id} className="mini-reminder">
                  <Badge tone={tierTone(r.tier)}>{r.tier_label || tierLabel(r.tier)}</Badge>
                  <span>{fmtDate(r.scheduled_at)}</span>
                  <em className={cx('tone-text', daysTone(r.days_left))}>{daysText(r.days_left, r.loan_status)}</em>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
