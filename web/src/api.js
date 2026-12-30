import React from 'react';

export class ApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function api(path, { method = 'GET', body, signal } = {}) {
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'include',
    signal,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { error: text }; }
  if (!res.ok) {
    if (res.status === 401) window.dispatchEvent(new CustomEvent('auth:expired'));
    throw new ApiError(data?.error || `请求失败（${res.status}）`, res.status, data?.code);
  }
  return data;
}

export async function uploadReport(file, ownerId) {
  const fd = new FormData();
  fd.append('file', file);
  if (ownerId) fd.append('ownerId', ownerId);
  const res = await fetch('/api/reports/upload', {
    method: 'POST',
    credentials: 'include',
    body: fd,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { error: text }; }
  if (!res.ok) throw new ApiError(data?.error || `上传失败（${res.status}）`, res.status, data?.code);
  return data;
}

export function navigate(to) {
  if (!to) return;
  const target = to.startsWith('#') ? to : `#${to}`;
  if (window.location.hash === target) window.dispatchEvent(new HashChangeEvent('hashchange'));
  else window.location.hash = target;
}

export function useRoute() {
  const parse = () => {
    const raw = (window.location.hash || '#/chat').replace(/^#\/?/, '');
    const [pathPart, queryPart] = raw.split('?');
    const [path, id] = pathPart.split('/');
    const query = Object.fromEntries(new URLSearchParams(queryPart || ''));
    return { path: path || 'chat', id: id || null, query };
  };
  const [route, setRoute] = React.useState(parse);
  React.useEffect(() => {
    const onChange = () => setRoute(parse());
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}
