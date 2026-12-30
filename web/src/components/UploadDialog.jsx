import React, { useEffect, useRef, useState } from 'react';
import { api, uploadReport } from '../api.js';
import { Modal, Button, Icon, Badge, Spinner } from './ui.jsx';
import { cx, fmtAmount } from '../format.js';

export default function UploadDialog({ open, onClose, onDone, user }) {
  const [file, setFile] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [owners, setOwners] = useState([]);
  const [ownerId, setOwnerId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const inputRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    setError(''); setResult(null); setFile(null); setBusy(false);
    api('/team/users').then((d) => {
      setOwners(d.items || []);
      setOwnerId(String(user.id));
    }).catch(() => setOwners([{ id: user.id, name: user.name }]));
  }, [open, user.id]);

  const pick = (f) => {
    if (!f) return;
    if (!/\.(pdf|docx|txt|md|csv)$/i.test(f.name)) {
      setError('仅支持 PDF / DOCX / TXT / CSV');
      return;
    }
    if (f.size > 20 * 1024 * 1024) {
      setError('文件超过 20MB 限制');
      return;
    }
    setError('');
    setFile(f);
  };

  const submit = async () => {
    if (!file) return setError('请先选择征信文件');
    setBusy(true); setError('');
    try {
      const data = await uploadReport(file, ownerId || undefined);
      setResult(data);
    } catch (err) {
      setError(err.message || '上传失败');
    } finally {
      setBusy(false);
    }
  };

  const close = () => {
    if (busy) return;
    onClose?.();
  };

  return (
    <Modal open={open} onClose={close} title={result ? '解析完成' : '上传企业征信报告'} width={640}>
      {!result ? (
        <div className="upload-dialog">
          <div
            className={cx('dropzone', dragging && 'is-drag', file && 'has-file')}
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => { e.preventDefault(); setDragging(false); pick(e.dataTransfer.files?.[0]); }}
            onClick={() => inputRef.current?.click()}
          >
            <input ref={inputRef} type="file" hidden accept=".pdf,.docx,.txt,.md,.csv"
              onChange={(e) => pick(e.target.files?.[0])} />
            {file ? (
              <>
                <div className="dropzone-icon"><Icon name="doc" size={26} /></div>
                <strong>{file.name}</strong>
                <span>{(file.size / 1024).toFixed(0)} KB · 点击重新选择</span>
              </>
            ) : (
              <>
                <div className="dropzone-icon"><Icon name="upload" size={26} /></div>
                <strong>拖拽征信文件到这里，或点击选择</strong>
                <span>文字版 PDF / DOCX / TXT，最大 20MB</span>
              </>
            )}
          </div>
          <div className="upload-note">
            <Icon name="alert" size={14} />
            扫描件需要 OCR；人行标准版式由规则抽取，不需要模型。未知版式抽取失败可在报告详情「手动补录」。上传即代表已取得企业征信查询授权。
          </div>
          {user.role !== 'sales' && (
            <label className="field">
              <span>归属客户经理</span>
              <select value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
                {owners.map((o) => <option key={o.id} value={o.id}>{o.name}（{o.team_name || '—'}）</option>)}
              </select>
            </label>
          )}
          {error && <div className="form-error"><Icon name="alert" size={14} />{error}</div>}
          <div className="modal-actions">
            <Button variant="ghost" onClick={close}>取消</Button>
            <Button icon="upload" loading={busy} onClick={submit}>{busy ? '解析中…' : '上传并解析'}</Button>
          </div>
          {busy && (
            <div className="upload-progress">
              <Spinner label="正在抽取企业信息、贷款与到期日…" />
              <p>规则解析会先完成；若配置了模型，会再做一次语义校验。</p>
            </div>
          )}
        </div>
      ) : (
        <div className="upload-result">
          <div className="result-hero">
            <div className="result-icon"><Icon name="check" size={24} /></div>
            <div>
              <h3>{result.message?.blocks?.[0]?.props?.company?.name || '解析完成'}</h3>
              <p>已导入 {result.extracted?.loanCount || 0} 笔贷款，抽取置信度 {Math.round((result.extracted?.confidence || 0) * 100)}%</p>
            </div>
          </div>
          <div className="result-grid">
            <div><span>抽取方式</span><strong>{result.extracted?.mode === 'llm+rules' ? '模型 + 规则' : '规则'}</strong></div>
            <div><span>校验状态</span><strong>{result.extracted?.status === 'parsed' ? '通过' : '需人工复核'}</strong></div>
            <div><span>贷款笔数</span><strong>{result.extracted?.loanCount || 0}</strong></div>
            <div><span>提醒</span><strong>已按 T-90/60/30/7 生成</strong></div>
          </div>
          {result.extracted?.warnings?.length > 0 && (
            <div className="extract-warnings">
              <strong><Icon name="alert" size={14} /> 需要复核</strong>
              <ul>{result.extracted.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
            </div>
          )}
          <div className="modal-actions">
            <Button variant="ghost" onClick={() => { setResult(null); setFile(null); }}>继续上传</Button>
            <Button icon="arrow" onClick={() => onDone?.(result)}>查看报告与提醒</Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
