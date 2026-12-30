import React, { useEffect, useRef, useState } from 'react';
import { api, navigate, uploadReport } from '../api.js';
import { Icon, Button, Badge, Spinner } from '../components/ui.jsx';
import { BlockRenderer } from '../components/GenUI.jsx';
import { cx, fmtAmount, fmtDate } from '../format.js';

const QUICK = [
  '本月有哪些贷款到期？',
  '给我一条最紧急的续贷话术',
  '我的待处理提醒',
  '哪些企业有逾期风险？',
];

function Welcome({ user, onQuick, onUpload }) {
  return (
    <div className="chat-welcome">
      <div className="welcome-mark"><Icon name="spark" size={26} /></div>
      <h2>你好，{user.name}</h2>
      <p>我可以把征信报告拆成贷款、到期日和风险，再按 90 / 60 / 30 / 7 天提醒你跟进。也可以直接问团队漏斗、逾期风险，或让我写一段续贷话术。</p>
      <div className="welcome-cards">
        <button onClick={onUpload}><span><Icon name="upload" /></span><strong>上传征信</strong><em>PDF / Word / 文本</em></button>
        <button onClick={() => onQuick('本月有哪些贷款到期？')}><span><Icon name="clock" /></span><strong>查到期</strong><em>按月份看到期企业</em></button>
        <button onClick={() => onQuick('给我一条最紧急的续贷话术')}><span><Icon name="spark" /></span><strong>写话术</strong><em>电话 / 微信 / 当面</em></button>
        <button onClick={() => onQuick(user.role === 'sales' ? '我的待处理提醒' : '团队这个月的漏斗怎么样？')}><span><Icon name="funnel" /></span><strong>{user.role === 'sales' ? '看待办' : '看漏斗'}</strong><em>{user.role === 'sales' ? '四档提醒与动作' : '团队机会与转化'}</em></button>
      </div>
      <div className="welcome-prompts">
        {QUICK.map((q) => <button key={q} onClick={() => onQuick(q)}>{q}<Icon name="arrow" size={13} /></button>)}
      </div>
    </div>
  );
}

export default function Chat({ user, toast, onUpload }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const scrollRef = useRef(null);
  const inputRef = useRef(null);
  const fileRef = useRef(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, busy, uploading]);

  const push = (m) => setMessages((prev) => [...prev, { id: Math.random().toString(36).slice(2), ...m }]);

  const send = async (text = input) => {
    const message = String(text || '').trim();
    if (!message || busy) return;
    setInput('');
    push({ role: 'user', text: message });
    setBusy(true);
    try {
      const data = await api('/chat', { method: 'POST', body: { message } });
      push({ role: 'assistant', text: data.text, blocks: data.blocks, suggestions: data.suggestions, meta: data.meta });
    } catch (err) {
      push({ role: 'assistant', text: `请求失败：${err.message}`, blocks: [{ type: 'callout', props: { tone: 'danger', title: '连接失败', text: '请检查服务是否在线，或稍后重试。' } }] });
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  };

  const handleUpload = async (file) => {
    if (!file) return;
    setUploading(true);
    push({ role: 'user', text: `上传征信：${file.name}` });
    try {
      const result = await uploadReport(file);
      const m = result.message;
      push({ role: 'assistant', text: m.text, blocks: m.blocks, suggestions: m.suggestions });
      toast?.('征信已解析并生成提醒', 'success');
    } catch (err) {
      push({
        role: 'assistant', text: `上传失败：${err.message}`,
        blocks: [{ type: 'callout', props: { tone: 'danger', title: '上传失败', text: err.message } }],
      });
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const runScript = async (opportunityId) => {
    setBusy(true);
    try {
      const [scripts, detail] = await Promise.all([
        api(`/opportunities/${opportunityId}/scripts`, { method: 'POST' }),
        api(`/opportunities/${opportunityId}`).catch(() => null),
      ]);
      const companyName = detail?.context?.company_name;
      push({
        role: 'assistant',
        text: `已为 ${companyName || '该客户'} 生成 ${scripts.scripts.length} 条话术，覆盖续贷确认、置换方案与异议处理。`,
        blocks: [
          { type: 'script_card', props: { ...scripts, opportunity_id: opportunityId, company_name: companyName } },
          {
            type: 'action_plan',
            props: {
              opportunity_id: opportunityId, company_name: companyName,
              steps: (scripts.next_actions || []).map((s) => ({ ...s, due_in_days: s.due_in_days })),
            },
          },
        ],
      });
    } catch (err) {
      toast?.(`话术生成失败：${err.message}`, 'danger');
    } finally {
      setBusy(false);
    }
  };

  const onAction = async (type, payload = {}) => {
    switch (type) {
      case 'view_report': navigate(`#/reports/${payload.reportId}`); break;
      case 'open_dashboard': navigate('#/dashboard'); break;
      case 'open_funnel': navigate('#/funnel'); break;
      case 'open_reminders': navigate('#/reminders'); break;
      case 'open_opportunity': navigate(`#/opportunities/${payload.id}`); break;
      case 'upload_report': fileRef.current?.click(); break;
      case 'send_message': send(payload.message); break;
      case 'generate_script': await runScript(payload.opportunityId); break;
      case 'filter_month': send(`${payload.month} 有哪些贷款到期？`); break;
      case 'reminder_done': {
        try {
          await api(`/reminders/${payload.id}/done`, { method: 'POST', body: {} });
          toast?.('已标记完成，并写入跟进记录', 'success');
          push({ role: 'assistant', text: '已标记完成，跟进记录已写入机会时间线。', blocks: [] });
        } catch (e) { toast?.(e.message, 'danger'); }
        break;
      }
      case 'reminder_snooze': {
        try {
          await api(`/reminders/${payload.id}/snooze`, { method: 'POST', body: { days: payload.days || 3 } });
          toast?.(`已顺延 ${payload.days || 3} 天`, 'success');
        } catch (e) { toast?.(e.message, 'danger'); }
        break;
      }
      case 'toast': toast?.(payload.message, payload.tone); break;
      default: break;
    }
  };

  const empty = messages.length === 0;

  return (
    <div className="chat-page">
      <div className="chat-scroll" ref={scrollRef}>
        <div className="chat-inner">
          {empty ? <Welcome user={user} onQuick={send} onUpload={() => fileRef.current?.click()} /> : null}
          {messages.map((m) => (
            <div key={m.id} className={cx('message', `message-${m.role}`)}>
              {m.role === 'assistant' ? (
                <>
                  <div className="msg-avatar"><Icon name="spark" size={16} /></div>
                  <div className="msg-content">
                    <div className="msg-meta"><strong>征信助手</strong><span>CreditRadar</span></div>
                    {m.text && <div className="msg-text">{m.text}</div>}
                    {m.blocks?.map((b, i) => <BlockRenderer key={i} block={b} onAction={onAction} />)}
                    {m.suggestions?.length > 0 && (
                      <div className="msg-suggestions">
                        {m.suggestions.map((s) => <button key={s} onClick={() => send(s)}>{s}</button>)}
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <div className="user-bubble">{m.text}</div>
              )}
            </div>
          ))}
          {(busy || uploading) && (
            <div className="message message-assistant">
              <div className="msg-avatar"><Icon name="spark" size={16} /></div>
              <div className="msg-content">
                <div className="msg-meta"><strong>征信助手</strong><span>正在处理</span></div>
                <div className="typing"><span /><span /><span /></div>
                {uploading && <p className="typing-note">正在解析文件、抽取贷款与到期日…</p>}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="composer-wrap">
        <div className="composer">
          <button className="composer-icon" title="上传征信" onClick={() => fileRef.current?.click()}><Icon name="upload" size={19} /></button>
          <textarea
            ref={inputRef}
            rows={1}
            value={input}
            placeholder="问到期、提醒、话术…（Enter 发送）"
            onChange={(e) => {
              setInput(e.target.value);
              e.target.style.height = 'auto';
              e.target.style.height = `${Math.min(160, e.target.scrollHeight)}px`;
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
            }}
          />
          <button className="send-btn" onClick={() => send()} disabled={busy || !input.trim()} title="发送">
            <Icon name="arrow" size={18} />
          </button>
        </div>
        <div className="composer-foot">
          <span>结果由规则抽取 + 可选模型生成，请核对关键金额与到期日；对外发送前请人工确认。</span>
          {messages.length > 0 && <button className="link-btn" onClick={() => setMessages([])}>清空对话</button>}
        </div>
      </div>
      <input ref={fileRef} type="file" hidden accept=".pdf,.docx,.txt,.md,.csv"
        onChange={(e) => handleUpload(e.target.files?.[0])} />
    </div>
  );
}
