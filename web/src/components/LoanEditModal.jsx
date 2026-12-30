import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Modal, Button, Icon } from './ui.jsx';
import { fmtAmount } from '../format.js';

const FIELDS = [
  { key: 'lender', label: '贷款机构' },
  { key: 'loan_type', label: '业务种类' },
  { key: 'amount', label: '授信金额（万元）', type: 'number' },
  { key: 'balance', label: '贷款余额（万元）', type: 'number' },
  { key: 'start_date', label: '发放日期', type: 'date' },
  { key: 'maturity_date', label: '到期日期', type: 'date' },
  { key: 'guarantee_type', label: '担保方式' },
  { key: 'five_class', label: '五级分类' },
  { key: 'rate', label: '年利率（%）', type: 'number' },
  { key: 'status', label: '贷款状态', type: 'select', options: [['active', '正常'], ['overdue', '逾期'], ['settled', '已结清']] },
  { key: 'overdue_days', label: '逾期天数', type: 'number' },
];

export default function LoanEditModal({ open, loan, reportId, onClose, onSaved, toast }) {
  const [form, setForm] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    if (loan) {
      setForm({
        lender: loan.lender || '', loan_type: loan.loan_type || '',
        amount: loan.amount ? loan.amount / 1e4 : '', balance: loan.balance ? loan.balance / 1e4 : '',
        start_date: loan.start_date || '', maturity_date: loan.maturity_date || '',
        guarantee_type: loan.guarantee_type || '', five_class: loan.five_class || '',
        rate: loan.rate ?? '', status: loan.status || 'active', overdue_days: loan.overdue_days || 0,
      });
    } else {
      setForm({
        lender: '', loan_type: '流动资金贷款', amount: '', balance: '',
        start_date: '', maturity_date: '', guarantee_type: '信用/无担保', five_class: '正常',
        rate: '', status: 'active', overdue_days: 0,
      });
    }
    setError('');
  }, [open, loan]);

  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  const save = async () => {
    if (!form.lender) return setError('贷款机构不能为空');
    if (!form.maturity_date) return setError('到期日不能为空，提醒依赖该字段');
    setBusy(true); setError('');
    try {
      const payload = {
        ...form,
        amount: form.amount === '' ? 0 : Math.round(Number(form.amount) * 1e4),
        balance: form.balance === '' ? 0 : Math.round(Number(form.balance) * 1e4),
        rate: form.rate === '' ? null : Number(form.rate),
        overdue_days: Number(form.overdue_days || 0),
      };
      const res = loan
        ? await api(`/reports/${loan.report_id}/loans/${loan.id}`, { method: 'PATCH', body: payload })
        : await api(`/reports/${reportId}/loans`, { method: 'POST', body: payload });
      toast?.(loan ? '贷款信息已更新，提醒已重算' : '贷款已补录，提醒已生成', 'success');
      onSaved?.(res.loan);
      onClose?.();
    } catch (e) {
      setError(e.message || '保存失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={loan ? '修正贷款信息' : '手动补录贷款'} width={640}
      footer={<><Button variant="ghost" onClick={onClose}>取消</Button><Button loading={busy} onClick={save}>{loan ? '保存并重算提醒' : '补录并生成提醒'}</Button></>}>
      <div className="loan-form">
          {loan && (
            <div className="loan-form-head">
              <Icon name="doc" size={16} />
              <span>原值：{fmtAmount(loan.amount)} / 余额 {fmtAmount(loan.balance)} / {loan.maturity_date} 到期</span>
            </div>
          )}
          <div className="form-grid">
            {FIELDS.map((f) => (
              <label key={f.key} className={f.key === 'lender' ? 'span-2' : ''}>
                <span>{f.label}</span>
                {f.type === 'select' ? (
                  <select value={form[f.key] ?? ''} onChange={(e) => set(f.key, e.target.value)}>
                    {f.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                ) : (
                  <input type={f.type || 'text'} value={form[f.key] ?? ''} onChange={(e) => set(f.key, e.target.value)} />
                )}
              </label>
            ))}
          </div>
          {error && <div className="form-error"><Icon name="alert" size={14} />{error}</div>}
          <p className="form-hint">修改到期日会取消原提醒并按 T-90/60/30/7 重新生成；标记已结清会停止全部提醒。</p>
      </div>
    </Modal>
  );
}
