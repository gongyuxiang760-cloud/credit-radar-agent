import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Icon, Button, Badge } from '../components/ui.jsx';
import { cx } from '../format.js';

const ROLE_LABEL = { admin: '经营者', manager: '主管', sales: '销售' };

export default function Login({ onLogin }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [demo, setDemo] = useState(null);

  useEffect(() => {
    api('/auth/demo').then((d) => {
      setDemo(d);
      if (!d.publicDemo) { setEmail('manager1@demo.local'); setPassword('demo1234'); }
    }).catch(() => {});
  }, []);

  const submit = async (e) => {
    e?.preventDefault();
    setBusy(true); setError('');
    try {
      const res = await api('/auth/login', { method: 'POST', body: { email, password, accessCode } });
      onLogin(res.user);
    } catch (err) {
      setError(err.message || '登录失败');
    } finally {
      setBusy(false);
    }
  };

  const quick = async (account) => {
    if (demo?.accessCodeRequired && !accessCode) { setError('请先填写访问码'); return; }
    setEmail(account.email);
    setPassword('demo1234');
    setBusy(true); setError('');
    try {
      const res = await api('/auth/login', { method: 'POST', body: { email: account.email, password: 'demo1234', accessCode } });
      onLogin(res.user);
    } catch (err) {
      setError(err.message || '登录失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-page">
      <section className="login-hero">
        <div className="login-brand">
          <div className="brand-mark"><Icon name="chart" size={22} /></div>
          <div><strong>CreditRadar</strong><span>企业征信续贷机会雷达</span></div>
        </div>
        <div className="hero-copy">
          <Badge tone="teal">企业征信 · 续贷机会 · GenUI</Badge>
          <h1>把一份征信报告<br />变成一串<span>可执行</span>的续贷动作</h1>
          <p>上传企业征信，自动抽取贷款与到期日；按 90 / 60 / 30 / 7 天提醒销售；用真实贷款事实生成话术与下一步动作；管理者看到团队与全公司的机会漏斗。</p>
          <div className="hero-points">
            <div><Icon name="doc" size={18} /><span><strong>结构化提取</strong><em>贷款、余额、到期日、担保、逾期</em></span></div>
            <div><Icon name="bell" size={18} /><span><strong>四档提醒</strong><em>T-90 / T-60 / T-30 / T-7，站内必达</em></span></div>
            <div><Icon name="funnel" size={18} /><span><strong>机会漏斗</strong><em>销售看自己，主管看团队，经营者看全公司</em></span></div>
          </div>
        </div>
        <div className="hero-foot">
          <span>规则抽取 + 可选大模型校验</span>
          <span>征信文件加密存储 · 访问审计</span>
        </div>
      </section>

      <section className="login-panel">
        <div className="login-card">
          <div className="login-card-head">
            <h2>登录工作台</h2>
            <p>演示环境已内置 5 家企业、14 笔贷款与 45 条提醒</p>
          </div>
          <form onSubmit={submit} className="login-form">
            <label className="field"><span>账号</span>
              <input value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" placeholder="name@company.com" />
            </label>
            <label className="field"><span>密码</span>
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" placeholder="••••••••" />
            </label>
            <label className="field"><span>访问码（公网演示必填）</span>
              <input value={accessCode} onChange={(e) => setAccessCode(e.target.value)} placeholder="内部使用可留空；公网演示请输入访问码" autoComplete="off" />
            </label>
            {error && <div className="form-error"><Icon name="alert" size={14} />{error}</div>}
            <Button type="submit" size="lg" loading={busy} className="login-submit">进入工作台</Button>
          </form>

          {demo?.publicDemo && (
            <div className="demo-public-note">
              <Icon name="alert" size={14} />
              这是客户体验环境：请使用收到的体验账号、密码与访问码；演示账号列表已隐藏。
            </div>
          )}

          {demo && demo.accounts.length > 0 && (
            <div className="demo-accounts">
              <div className="demo-head"><span>演示账号</span><em>密码均为 demo1234</em></div>
              <div className="demo-grid">
                {demo.accounts.map((a) => (
                  <button key={a.email} className={cx('demo-account', `role-${a.role}`)} onClick={() => quick(a)} disabled={busy}>
                    <span className="demo-avatar">{a.name.slice(-2)}</span>
                    <span className="demo-info"><strong>{a.name}</strong><em>{a.title} · {a.team}</em></span>
                    <Badge tone={a.role === 'admin' ? 'danger' : a.role === 'manager' ? 'violet' : 'info'}>{ROLE_LABEL[a.role]}</Badge>
                  </button>
                ))}
              </div>
            </div>
          )}
          <p className="login-note">
            <Icon name="alert" size={13} /> 演示数据为合成数据，不构成真实征信结论。生产部署请更换初始密码并配置 HTTPS。
          </p>
        </div>
      </section>
    </div>
  );
}
