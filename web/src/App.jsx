import React, { useEffect, useState } from 'react';
import { api } from './api.js';
import { Icon, Spinner } from './components/ui.jsx';
import Login from './pages/Login.jsx';
import Shell from './components/Shell.jsx';

function Splash() {
  return (
    <div className="splash">
      <div className="splash-mark"><Icon name="chart" size={26} /></div>
      <strong>CreditRadar</strong>
      <span>正在加载工作台…</span>
      <div className="splash-bar"><i /></div>
    </div>
  );
}

export default function App() {
  const [user, setUser] = useState(null);
  const [meta, setMeta] = useState(null);
  const [loading, setLoading] = useState(true);

  const boot = async () => {
    try {
      const me = await api('/auth/me');
      setUser(me.user);
      api('/meta').then(setMeta).catch(() => {});
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    boot();
    const onExpired = () => setUser(null);
    window.addEventListener('auth:expired', onExpired);
    return () => window.removeEventListener('auth:expired', onExpired);
  }, []);

  const login = async (u) => {
    setUser(u);
    api('/meta').then(setMeta).catch(() => {});
  };

  const logout = async () => {
    try { await api('/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
    setUser(null);
    window.location.hash = '#/chat';
  };

  if (loading) return <Splash />;
  if (!user) return <Login onLogin={login} />;
  return <Shell user={user} meta={meta} onLogout={logout} />;
}
