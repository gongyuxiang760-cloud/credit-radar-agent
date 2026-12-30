import React, { useMemo, useState } from 'react';
import { Icon, Badge, Button } from './ui.jsx';
import { MaturityChart, FunnelBars } from './Charts.jsx';
import {
  cx, fmtAmount, fmtDate, fmtNumber, daysText, daysTone, tierTone, stageTone,
} from '../format.js';

function cellValue(row, col) {
  const v = row?.[col.key];
  if (col.format === 'amount') return fmtAmount(v);
  if (col.format === 'date') return fmtDate(v);
  if (col.format === 'datetime') return fmtDate(v, { cn: true });
  if (col.format === 'days') {
    return <Badge tone={daysTone(v)}>{daysText(v, row.status)}</Badge>;
  }
  if (col.format === 'status') {
    if (!v || v === '正常') return <span className="muted">正常</span>;
    return <Badge tone={/逾期|不良|损失/.test(v) ? 'danger' : 'warn'}>{v}</Badge>;
  }
  if (col.format === 'stage') return <Badge tone={stageTone(v)}>{row.stage_label || v || '—'}</Badge>;
  if (col.format === 'tier') return <Badge tone={tierTone(v)}>{row.tier_label || v}</Badge>;
  return v ?? '—';
}

export function TableBlock({ block, onAction }) {
  const { title, columns = [], rows = [], actions = [], empty = '暂无数据' } = block.props || {};
  return (
    <div className="block table-block">
      {title && <div className="block-title"><h4>{title}</h4>{actions.map((a) => (
        <Button key={a.label} size="sm" variant="ghost" onClick={() => onAction?.(a.action, a)}>{a.label}</Button>
      ))}</div>}
      {rows.length === 0 ? <div className="block-empty">{empty}</div> : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>{columns.map((c) => <th key={c.key} style={{ textAlign: c.align || 'left', width: c.width }}>{c.label}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={row.id || `${i}-${row.company_name || ''}`} className={row.opportunity_id ? 'is-clickable' : ''}
                  onClick={() => row.opportunity_id && onAction?.('open_opportunity', { id: row.opportunity_id })}>
                  {columns.map((c) => <td key={c.key} style={{ textAlign: c.align || 'left' }}>{cellValue(row, c)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function KpiGrid({ block }) {
  const items = block.props?.items || [];
  return (
    <div className="block">
      <div className="kpi-grid">
        {items.map((it) => (
          <div key={it.label} className={cx('kpi-card', `tone-${it.tone || 'blue'}`)}>
            <span className="kpi-label">{it.label}</span>
            <strong className="kpi-value">{it.value}</strong>
            {it.hint && <span className="kpi-hint">{it.hint}</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

function MaturityBlock({ block, onAction }) {
  const { months = [], highlight, selected, title } = block.props || {};
  const [metric, setMetric] = useState('amount');
  const focus = selected ? months.find((m) => m.month === selected) : null;
  const total = focus
    ? { count: focus.count, amount: focus.amount }
    : months.reduce((a, m) => ({ count: a.count + m.count, amount: a.amount + m.amount }), { count: 0, amount: 0 });
  return (
    <div className="block">
      <div className="block-title">
        <h4>{title || '未来 12 个月到期分布'}</h4>
        <div className="segmented">
          <button className={metric === 'amount' ? 'is-on' : ''} onClick={() => setMetric('amount')}>按金额</button>
          <button className={metric === 'count' ? 'is-on' : ''} onClick={() => setMetric('count')}>按笔数</button>
        </div>
      </div>
      <div className="chart-summary">
        <span>{focus ? `${selected} 合计` : '未来 12 个月合计'} <strong>{total.count}</strong> 笔</span>
        <span>金额 <strong>{fmtAmount(total.amount)}</strong></span>
        {highlight && <span className="muted">高亮：{highlight}</span>}
      </div>
      <MaturityChart months={months} metric={metric} highlight={highlight} onSelect={(m) => onAction?.('filter_month', { month: m })} />
      <div className="chart-legend"><span><i className="dot dot-teal" />到期金额/笔数</span><span className="muted">点击月份可查看到期明细</span></div>
    </div>
  );
}

export function ReminderList({ block, onAction }) {
  const { items = [], title = '待处理提醒', compact = false } = block.props || {};
  return (
    <div className="block">
      {title && <div className="block-title"><h4>{title}</h4><span className="muted">{items.length} 条</span></div>}
      <div className={cx('reminder-list', compact && 'is-compact')}>
        {items.map((r) => (
          <div key={r.id} className={cx('reminder-card', r.status === 'due' && 'is-due')}>
            <div className="reminder-head">
              <Badge tone={tierTone(r.tier)}>{r.tier_label || r.tier}</Badge>
              {r.status === 'due' ? <Badge tone="warn" dot>已触发</Badge> : <Badge tone="muted">待触发</Badge>}
              <span className="reminder-date">{fmtDate(r.maturity_date)} 到期</span>
            </div>
            <div className="reminder-main">
              <div>
                <strong>{r.company_name}</strong>
                <span className="muted">{r.lender} · {r.loan_type || '贷款'} · {fmtAmount(r.amount)}</span>
              </div>
              <Badge tone={daysTone(r.days_left)}>{daysText(r.days_left, r.loan_status)}</Badge>
            </div>
            {r.action && <p className="reminder-action"><Icon name="target" size={14} />{r.action}</p>}
            <div className="reminder-actions">
              {r.opportunity_id && <Button size="sm" variant="soft" icon="spark" onClick={() => onAction?.('generate_script', { opportunityId: r.opportunity_id })}>生成话术</Button>}
              <Button size="sm" variant="ghost" icon="check" onClick={() => onAction?.('reminder_done', { id: r.id })}>完成</Button>
              <Button size="sm" variant="ghost" icon="clock" onClick={() => onAction?.('reminder_snooze', { id: r.id, days: 3 })}>3 天后</Button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function FunnelBlock({ block, onAction }) {
  const { stages = [], totals = {} } = block.props || {};
  return (
    <div className="block">
      <div className="block-title"><h4>机会漏斗</h4><Button size="sm" variant="ghost" onClick={() => onAction?.('open_funnel')}>查看看板 <Icon name="arrow" size={14} /></Button></div>
      <div className="funnel-totals">
        <span><em>{totals.count || 0}</em> 个机会</span>
        <span><em>{fmtAmount(totals.amount || 0)}</em> 管道金额</span>
        <span><em>{totals.conversion || 0}%</em> 转化率</span>
      </div>
      <FunnelBars stages={stages} onStage={() => onAction?.('open_funnel')} />
    </div>
  );
}

function CompanyCard({ block, onAction }) {
  const { company = {}, summary = {}, loans = [], report_id, actions = [] } = block.props || {};
  return (
    <div className="block company-card">
      <div className="company-head">
        <div className="company-avatar">{(company.name || '?').slice(0, 2)}</div>
        <div className="company-title">
          <h3>{company.name}</h3>
          <p>{company.industry || '—'} · {company.region || '—'} {company.legal_rep ? `· 法人 ${company.legal_rep}` : ''}</p>
        </div>
        <div className="company-flags">
          {company.risk_flags?.map((f) => <Badge key={f} tone="danger">{f}</Badge>)}
          <Badge tone={summary.overdue_count ? 'danger' : 'success'}>{summary.overdue_count ? `${summary.overdue_count} 笔逾期` : '无逾期'}</Badge>
        </div>
      </div>
      <div className="company-stats">
        <div><span>在贷笔数</span><strong>{summary.loan_count || 0}</strong></div>
        <div><span>授信总额</span><strong>{fmtAmount(summary.total_amount)}</strong></div>
        <div><span>贷款余额</span><strong>{fmtAmount(summary.total_balance)}</strong></div>
        <div><span>最近到期</span><strong>{summary.nearest_maturity ? fmtDate(summary.nearest_maturity) : '—'}</strong><em>{daysText(summary.nearest_days_left)}</em></div>
      </div>
      <div className="table-wrap">
        <table className="data-table compact">
          <thead><tr><th>贷款机构</th><th>类型</th><th style={{ textAlign: 'right' }}>金额</th><th style={{ textAlign: 'right' }}>余额</th><th>到期日</th><th>剩余</th><th>阶段</th></tr></thead>
          <tbody>
            {loans.map((l) => (
              <tr key={l.id}>
                <td>{l.lender}</td>
                <td className="muted">{l.loan_type}</td>
                <td style={{ textAlign: 'right' }}>{fmtAmount(l.amount)}</td>
                <td style={{ textAlign: 'right' }}>{fmtAmount(l.balance)}</td>
                <td>{fmtDate(l.maturity_date)}</td>
                <td><Badge tone={daysTone(l.days_left)}>{daysText(l.days_left, l.status)}</Badge></td>
                <td>{l.stage ? <Badge tone={stageTone(l.stage)}>{l.stage_label}</Badge> : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="block-actions">
        {actions.map((a) => (
          <Button key={a.label} size="sm" variant="soft" onClick={() => onAction?.(a.action, a)}>{a.label}</Button>
        ))}
        {report_id && <Button size="sm" variant="ghost" icon="doc" onClick={() => onAction?.('view_report', { reportId: report_id })}>查看报告</Button>}
      </div>
    </div>
  );
}

function ActionPlan({ block, onAction }) {
  const { opportunity_id, company_name, steps = [], next_action, next_action_at } = block.props || {};
  return (
    <div className="block action-plan">
      <div className="block-title"><h4>下一步动作</h4>{company_name && <span className="muted">{company_name}</span>}</div>
      {next_action && (
        <div className="next-action">
          <Icon name="target" size={16} />
          <div><strong>当前建议</strong><p>{next_action}</p></div>
          {next_action_at && <Badge tone="info">{fmtDate(next_action_at)} 前</Badge>}
        </div>
      )}
      <ol className="plan-steps">
        {steps.map((s, i) => (
          <li key={`${s.title}-${i}`}>
            <span className="plan-index">{i + 1}</span>
            <div className="plan-body">
              <strong>{s.title}</strong>
              <p>{s.detail}</p>
            </div>
            <span className="plan-due">{s.due_date ? fmtDate(s.due_date, { short: true }) : s.due_in_days != null ? `${s.due_in_days} 天内` : ''}</span>
          </li>
        ))}
      </ol>
      {opportunity_id && (
        <div className="block-actions">
          <Button size="sm" icon="spark" onClick={() => onAction?.('generate_script', { opportunityId: opportunity_id })}>生成沟通话术</Button>
          <Button size="sm" variant="ghost" icon="arrow" onClick={() => onAction?.('open_opportunity', { id: opportunity_id })}>打开机会</Button>
        </div>
      )}
    </div>
  );
}

export function ScriptCard({ block, onAction, embedded = false }) {
  const { scripts = [], company_name, compliance, source, opportunity_id } = block.props || {};
  const scenes = useMemo(() => {
    const seen = new Map();
    scripts.forEach((s) => { if (!seen.has(s.scene)) seen.set(s.scene, s.scene_label || s.scene); });
    return [...seen.entries()];
  }, [scripts]);
  const [scene, setScene] = useState(scenes[0]?.[0] || 'renewal');
  const filtered = scripts.filter((s) => s.scene === scene);
  const channels = [...new Set(filtered.map((s) => s.channel))];
  const [channel, setChannel] = useState(channels[0] || '电话');
  const active = filtered.find((s) => s.channel === channel) || filtered[0];
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (!active) return;
    try {
      await navigator.clipboard.writeText(`${active.title}\n\n${active.body}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
      onAction?.('toast', { message: '话术已复制', tone: 'success' });
    } catch {
      onAction?.('toast', { message: '复制失败，请手动选择文本', tone: 'danger' });
    }
  };
  if (!active) return null;
  return (
    <div className={cx('block script-card', embedded && 'is-embedded')}>
      <div className="block-title">
        <h4>沟通话术 {company_name ? `· ${company_name}` : ''}</h4>
        <Badge tone={source === 'llm' ? 'violet' : 'muted'}>{source === 'llm' ? '模型生成' : '模板库'}</Badge>
      </div>
      <div className="script-tabs">
        {scenes.map(([key, label]) => (
          <button key={key} className={cx('script-tab', scene === key && 'is-on')} onClick={() => {
            setScene(key);
            const first = scripts.find((s) => s.scene === key);
            if (first) setChannel(first.channel);
          }}>{label}</button>
        ))}
      </div>
      <div className="script-channels">
        {channels.map((c) => (
          <button key={c} className={cx('channel-chip', channel === c && 'is-on')} onClick={() => setChannel(c)}>
            <Icon name={c === '电话' ? 'phone' : c === '微信' ? 'chat' : 'user'} size={13} />{c}
          </button>
        ))}
      </div>
      <div className="script-body">
        <h5>{active.title}</h5>
        <p>{active.body}</p>
        {active.tips?.length > 0 && (
          <ul className="script-tips">{active.tips.map((t, i) => <li key={i}>{t}</li>)}</ul>
        )}
      </div>
      <div className="block-actions">
        <Button size="sm" icon={copied ? 'check' : 'copy'} onClick={copy}>{copied ? '已复制' : '复制话术'}</Button>
        {opportunity_id && <Button size="sm" variant="ghost" icon="arrow" onClick={() => onAction?.('open_opportunity', { id: opportunity_id })}>记录跟进</Button>}
      </div>
      {compliance && <p className="compliance">{compliance}</p>}
    </div>
  );
}

function AiInsight({ block }) {
  const { title = 'AI 解读', text, model, source } = block.props || {};
  return (
    <div className="block ai-insight">
      <div className="ai-insight-icon"><Icon name="spark" size={18} /></div>
      <div className="ai-insight-body">
        <div className="ai-insight-head">
          <strong>{title}</strong>
          <Badge tone={source === 'llm' ? 'violet' : 'muted'}>{source === 'llm' ? '模型生成' : '规则生成'}</Badge>
          {model && <span className="muted">{model}</span>}
        </div>
        <p>{text}</p>
      </div>
    </div>
  );
}

function Callout({ block }) {
  const { tone = 'info', title, text } = block.props || {};
  return (
    <div className={cx('block callout', `callout-${tone}`)}>
      <div className="callout-icon"><Icon name={tone === 'danger' ? 'alert' : tone === 'success' ? 'check' : 'spark'} size={18} /></div>
      <div><strong>{title}</strong><p>{text}</p></div>
    </div>
  );
}

function SuggestionGrid({ block, onAction }) {
  const items = block.props?.items || [];
  return (
    <div className="block suggestion-grid">
      {items.map((s) => (
        <button key={s} onClick={() => onAction?.('send_message', { message: s })}>
          <Icon name="spark" size={14} />{s}
        </button>
      ))}
    </div>
  );
}

function UploadPrompt({ block, onAction }) {
  const { title, hint } = block.props || {};
  return (
    <div className="block upload-prompt">
      <div className="upload-icon"><Icon name="upload" size={24} /></div>
      <div><strong>{title || '上传企业征信报告'}</strong><p>{hint || '支持 PDF / DOCX / TXT'}</p></div>
      <Button size="sm" onClick={() => onAction?.('upload_report')}>选择文件</Button>
    </div>
  );
}

function CreditExtract({ block, onAction }) {
  const { company = {}, loans = [], confidence, status, extract_mode, warnings = [], summary = {}, report_id } = block.props || {};
  const pct = Math.round((confidence || 0) * 100);
  return (
    <div className="block credit-extract">
      <div className="extract-head">
        <div>
          <div className="extract-kicker">征信解析结果</div>
          <h3>{company.name || '未识别企业'}</h3>
          <p>{company.industry || '—'} · {company.region || '—'} {company.uscc ? `· ${company.uscc}` : ''}</p>
        </div>
        <div className="extract-score">
          <div className={cx('confidence-ring', pct >= 90 ? 'is-good' : pct >= 70 ? 'is-mid' : 'is-low')} style={{ '--pct': `${pct}%` }}>
            <span>{pct}</span><small>置信度</small>
          </div>
          <Badge tone={status === 'parsed' ? 'success' : 'warn'}>{status === 'parsed' ? '校验通过' : '需人工复核'}</Badge>
          <span className="muted">抽取方式：{extract_mode === 'llm+rules' ? '模型 + 规则' : '规则'}</span>
        </div>
      </div>
      <div className="company-stats">
        <div><span>贷款笔数</span><strong>{summary.loan_count || loans.length}</strong></div>
        <div><span>授信总额</span><strong>{fmtAmount(summary.total_amount)}</strong></div>
        <div><span>贷款余额</span><strong>{fmtAmount(summary.total_balance)}</strong></div>
        <div><span>最近到期</span><strong>{summary.nearest_maturity ? fmtDate(summary.nearest_maturity) : '—'}</strong></div>
      </div>
      <div className="table-wrap">
        <table className="data-table compact">
          <thead><tr><th>贷款机构</th><th>类型</th><th style={{ textAlign: 'right' }}>金额</th><th style={{ textAlign: 'right' }}>余额</th><th>发放日</th><th>到期日</th><th>状态</th></tr></thead>
          <tbody>
            {loans.map((l) => (
              <tr key={l.id}>
                <td>{l.lender}</td>
                <td className="muted">{l.loan_type}</td>
                <td style={{ textAlign: 'right' }}>{fmtAmount(l.amount)}</td>
                <td style={{ textAlign: 'right' }}>{fmtAmount(l.balance)}</td>
                <td>{fmtDate(l.start_date)}</td>
                <td><strong>{fmtDate(l.maturity_date)}</strong></td>
                <td>{l.status === 'overdue' ? <Badge tone="danger">逾期</Badge> : l.status === 'settled' ? <Badge tone="muted">已结清</Badge> : <Badge tone="success">正常</Badge>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {warnings.length > 0 && (
        <div className="extract-warnings">
          <strong><Icon name="alert" size={14} /> 需要复核</strong>
          <ul>{warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
        </div>
      )}
      <div className="block-actions">
        {report_id && <Button size="sm" icon="doc" onClick={() => onAction?.('view_report', { reportId: report_id })}>查看报告与修正</Button>}
      </div>
    </div>
  );
}

export function BlockRenderer({ block, onAction }) {
  if (!block) return null;
  switch (block.type) {
    case 'kpi_grid': return <KpiGrid block={block} />;
    case 'maturity_timeline': return <MaturityBlock block={block} onAction={onAction} />;
    case 'table': return <TableBlock block={block} onAction={onAction} />;
    case 'reminder_list': return <ReminderList block={block} onAction={onAction} />;
    case 'funnel': return <FunnelBlock block={block} onAction={onAction} />;
    case 'company_card': return <CompanyCard block={block} onAction={onAction} />;
    case 'action_plan': return <ActionPlan block={block} onAction={onAction} />;
    case 'script_card': return <ScriptCard block={block} onAction={onAction} />;
    case 'ai_insight': return <AiInsight block={block} />;
    case 'callout': return <Callout block={block} />;
    case 'suggestion_grid': return <SuggestionGrid block={block} onAction={onAction} />;
    case 'upload_prompt': return <UploadPrompt block={block} onAction={onAction} />;
    case 'credit_extract': return <CreditExtract block={block} onAction={onAction} />;
    default:
      return <div className="block unknown-block"><pre>{JSON.stringify(block, null, 2)}</pre></div>;
  }
}
