import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Modal, Spinner, Icon, Badge } from './ui.jsx';
import { ScriptCard } from './GenUI.jsx';
import { fmtDate } from '../format.js';

export default function ScriptModal({ open, opportunityId, onClose, toast }) {
  const [data, setData] = useState(null);
  const [opp, setOpp] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !opportunityId) return;
    setBusy(true); setError(''); setData(null); setOpp(null);
    Promise.all([
      api(`/opportunities/${opportunityId}/scripts`, { method: 'POST' }),
      api(`/opportunities/${opportunityId}`).catch(() => null),
    ]).then(([scripts, detail]) => {
      setData(scripts);
      setOpp(detail);
    }).catch((e) => setError(e.message || '生成失败')).finally(() => setBusy(false));
  }, [open, opportunityId]);

  return (
    <Modal open={open} onClose={onClose} title="沟通话术与下一步动作" width={860}>
      {busy && <Spinner label="正在结合客户征信与阶段生成话术…" />}
      {error && <div className="form-error"><Icon name="alert" size={14} />{error}</div>}
      {data && (
        <div className="script-modal">
          {opp?.context && (
            <div className="script-context">
              <div><span>企业</span><strong>{opp.context.company_name}</strong></div>
              <div><span>贷款</span><strong>{opp.context.lender} · {opp.context.amount_text}</strong></div>
              <div><span>到期</span><strong>{opp.context.maturity_text}</strong><em>{opp.context.days_text}</em></div>
              <div><span>阶段</span><Badge tone="violet">{opp.context.stage_label}</Badge></div>
            </div>
          )}
          <ScriptCard block={{ type: 'script_card', props: {
            scripts: data.scripts, compliance: data.compliance, source: data.source,
            opportunity_id: opportunityId, company_name: opp?.context?.company_name,
          } }} onAction={(type, payload) => {
            if (type === 'toast') toast?.(payload.message, payload.tone);
            if (type === 'open_opportunity') onClose?.();
          }} embedded />
          <div className="next-actions-list">
            <h4><Icon name="target" size={16} /> 下一步动作</h4>
            {data.next_actions?.map((s, i) => (
              <div key={i} className="next-action-row">
                <span>{i + 1}</span>
                <div><strong>{s.title}</strong><p>{s.detail}</p></div>
                <em>{s.due_in_days === 0 ? '今天' : `${s.due_in_days} 天内`}</em>
              </div>
            ))}
          </div>
        </div>
      )}
    </Modal>
  );
}
