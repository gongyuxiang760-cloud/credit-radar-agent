import React, { useEffect, useRef, useState } from 'react';
import { api, navigate, useRoute } from '../api.js';
import { Icon, Badge, Button, Toast, ToastContext } from './ui.jsx';
import { cx, fmtDate } from '../format.js';
import UploadDialog from './UploadDialog.jsx';
import ChangePasswordModal from './ChangePasswordModal.jsx';
import Chat from '../pages/Chat.jsx';
import Dashboard from '../pages/Dashboard.jsx';
import Reports from '../pages/Reports.jsx';
import ReportDetail from '../pages/ReportDetail.jsx';
import Reminders from '../pages/Reminders.jsx';
import Funnel from '../pages/Funnel.jsx';
import Opportunity from '../pages/Opportunity.jsx';
import Admin from '../pages/Admin.jsx';

const NAV = [
  { key: 'chat', label: '对话', icon: 'chat', desc: 'GenUI 助手' },
  { key: 'dashboard', label: '看板', icon: 'dashboard', desc: '到期与风险' },
  { key: 'reports', label: '征信库', icon: 'reports', desc: '全部报告' },
  { key: 'reminders', label: '提醒', icon: 'bell', desc: 'T-90/60/30/7' },
  { key: 'funnel', label: '漏斗', icon: 'funnel', desc: '团队机会' },
  { key: 'admin', label: '管理', icon: 'settings', desc: '系统与审计', adminOnly: true },
];

const TITLES = {
  chat: ['对话', '上传征信、问到期、生成话术'],
  dashboard: ['机会看板', '到期分布、风险预警与管道'],
  reports: ['征信库', '全部企业征信与结构化结果'],
  reminders: ['提醒中心', '按到期档位驱动跟进动作'],
  funnel: ['机会漏斗', '团队与全公司机会视图'],
  opportunities: ['机会详情', '阶段、话术与跟进记录'],
  admin: ['管理台', '用户、模型、调度与审计'],
};

function Notifications({ onNavigate }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState({ items: [], unread: 0 });
  const ref = useRef(null);
  const load = () => api('/notifications').then(setData).catch(() => {});
  useEffect(() => { load(); const t = setInterval(load, 60000); return () => clearInterval(t); }, []);
  useEffect(() => {
    const onDoc = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);
  const unread = data.unread || 0;
  return (
    <div className="notif" ref={ref}>
      <button className={cx('icon-btn', unread > 0 && 'has-dot')} onClick={() => setOpen((v) => !v)} aria-label="通知">
        <Icon name="bell" />
        {unread > 0 && <span className="notif-count">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && (
        <div className="notif-panel">
          <div className="notif-head">
            <strong>通知</strong>
            <button className="link-btn" onClick={async () => { await api('/notifications/read-all', { method: 'POST' }); load(); }}>全部已读</button>
          </div>
          <div className="notif-list">
            {data.items.length === 0 && <div className="notif-empty">暂无通知</div>}
            {data.items.slice(0, 8).map((n) => (
              <button key={n.id} className={cx('notif-item', n.unread && 'is-unread')} onClick={() => {
                setOpen(false);
                api(`/notifications/${n.id}/read`, { method: 'POST' }).then(load).catch(() => {});
                navigate('#/reminders');
                onNavigate?.();
              }}>
                <span className={cx('notif-dot', n.tier && `tier-${n.tier}`)} />
                <span className="notif-body">
                  <strong>{n.title}</strong>
                  <em>{n.body}</em>
                  <small>{fmtDate(n.created_at, { short: true })}</small>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default function Shell({ user, meta, onLogout }) {
  const route = useRoute();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [toasts, setToasts] = useState([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [pwdOpen, setPwdOpen] = useState(false);
  const menuRef = useRef(null);

  const toast = (message, tone = 'info') => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t, { id, message, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3600);
  };

  useEffect(() => {
    const onDoc = (e) => { if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false); };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  const path = route.path === 'opportunities' ? 'funnel' : route.path;
  const title = TITLES[route.path] || TITLES.chat;
  const roleLabel = { admin: '经营者', manager: '主管', sales: '销售' }[user.role] || user.role;

  const page = (() => {
    switch (route.path) {
      case 'dashboard': return <Dashboard user={user} toast={toast} />;
      case 'reports': return route.id ? <ReportDetail id={route.id} user={user} toast={toast} /> : <Reports user={user} toast={toast} onUpload={() => setUploadOpen(true)} />;
      case 'reminders': return <Reminders user={user} toast={toast} />;
      case 'funnel': return <Funnel user={user} />;
      case 'opportunities': return <Opportunity id={route.id} user={user} toast={toast} />;
      case 'admin': return user.role === 'admin' ? <Admin toast={toast} /> : <Chat user={user} toast={toast} onUpload={() => setUploadOpen(true)} />;
      default: return <Chat user={user} toast={toast} onUpload={() => setUploadOpen(true)} />;
    }
  })();

  return (
    <ToastContext.Provider value={toast}>
      <div className="app-shell">
        <aside className={cx('sidebar', mobileOpen && 'is-open')}>
          <div className="brand">
            <div className="brand-mark"><Icon name="chart" size={20} /></div>
            <div><strong>CreditRadar</strong><span>征信续贷机会雷达</span></div>
          </div>
          <nav className="nav">
            {NAV.filter((n) => !n.adminOnly || user.role === 'admin').map((n) => (
              <button key={n.key} className={cx('nav-item', path === n.key && 'is-active')}
                onClick={() => { navigate(`#/${n.key}`); setMobileOpen(false); }}>
                <Icon name={n.icon} size={18} />
                <span><strong>{n.label}</strong><em>{n.desc}</em></span>
                {n.key === 'reminders' && <i className="nav-dot" />}
              </button>
            ))}
          </nav>
          <div className="sidebar-foot">
            <div className="scope-card">
              <Icon name="team" size={16} />
              <div><span>数据范围</span><strong>{user.role === 'admin' ? '全公司' : user.role === 'manager' ? `${user.team_name}（团队）` : '我的客户'}</strong></div>
            </div>
            <button className="sidebar-logout" onClick={onLogout}><Icon name="logout" size={15} />退出登录</button>
          </div>
        </aside>

        {mobileOpen && <div className="sidebar-mask" onClick={() => setMobileOpen(false)} />}

        <div className="main">
          <header className="topbar">
            <div className="topbar-left">
              <button className="icon-btn mobile-only" onClick={() => setMobileOpen(true)}><Icon name="menu" /></button>
              <div>
                <h1>{title[0]}</h1>
                <p>{title[1]}</p>
              </div>
            </div>
            <div className="topbar-right">
              <span className="today-chip"><Icon name="clock" size={14} />{meta?.today || new Date().toISOString().slice(0, 10)}</span>
              <Button size="sm" icon="upload" onClick={() => setUploadOpen(true)}>上传征信</Button>
              <Notifications />
              <div className="user-menu" ref={menuRef}>
                <button className="user-chip" onClick={() => setMenuOpen((v) => !v)}>
                  <span className="avatar">{user.name.slice(-2)}</span>
                  <span className="user-meta"><strong>{user.name}</strong><em>{roleLabel} · {user.team_name}</em></span>
                  <Icon name="chevron" size={14} />
                </button>
                {menuOpen && (
                  <div className="user-dropdown">
                    <div className="user-dropdown-head"><strong>{user.name}</strong><span>{user.email}</span></div>
                    <button onClick={() => { setMenuOpen(false); navigate('#/reminders'); }}><Icon name="bell" size={15} />我的提醒</button>
                    <button onClick={() => { setMenuOpen(false); navigate('#/reports'); }}><Icon name="reports" size={15} />我的征信</button>
                    <button onClick={() => { setMenuOpen(false); setPwdOpen(true); }}><Icon name="settings" size={15} />修改密码</button>
                    <button className="danger" onClick={onLogout}><Icon name="logout" size={15} />退出登录</button>
                  </div>
                )}
              </div>
            </div>
          </header>
          <main className="content">{page}</main>
        </div>
      </div>
      <UploadDialog open={uploadOpen} onClose={() => setUploadOpen(false)} user={user}
        onDone={(result) => {
          setUploadOpen(false);
          toast(`已导入 ${result.extracted?.loanCount ?? 0} 笔贷款`, 'success');
          navigate(`#/reports/${result.reportId}`);
        }} />
      <ChangePasswordModal open={pwdOpen} onClose={() => setPwdOpen(false)} toast={toast} />
      <Toast items={toasts} />
    </ToastContext.Provider>
  );
}
