import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Modal, Button, Icon } from './ui.jsx';

export default function ChangePasswordModal({ open, onClose, toast }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) { setCurrentPassword(''); setNewPassword(''); setConfirm(''); setError(''); }
  }, [open]);

  const submit = async () => {
    if (newPassword.length < 8) return setError('新密码至少 8 位');
    if (newPassword !== confirm) return setError('两次输入的新密码不一致');
    setBusy(true); setError('');
    try {
      await api('/auth/password', { method: 'POST', body: { currentPassword, newPassword } });
      toast?.('密码已更新', 'success');
      onClose?.();
    } catch (e) {
      setError(e.message || '修改失败');
    } finally { setBusy(false); }
  };

  return (
    <Modal open={open} onClose={onClose} title="修改密码" width={440}
      footer={<><Button variant="ghost" onClick={onClose}>取消</Button><Button loading={busy} onClick={submit}>保存</Button></>}>
      <div className="password-form">
        <label className="field"><span>当前密码</span><input type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} autoComplete="current-password" /></label>
        <label className="field"><span>新密码（至少 8 位）</span><input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} autoComplete="new-password" /></label>
        <label className="field"><span>确认新密码</span><input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" /></label>
        {error && <div className="form-error"><Icon name="alert" size={14} />{error}</div>}
      </div>
    </Modal>
  );
}
