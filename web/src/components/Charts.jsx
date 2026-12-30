import React from 'react';
import { fmtAmount, fmtNumber, monthLabel, cx } from '../format.js';

export function MaturityChart({ months = [], metric = 'amount', highlight = null, onSelect = null, compact = false }) {
  const values = months.map((m) => Number(metric === 'count' ? m.count : m.amount) || 0);
  const max = Math.max(1, ...values);
  return (
    <div className={cx('maturity-chart', compact && 'is-compact')}>
      <div className="maturity-bars">
        {months.map((m, i) => {
          const value = values[i];
          const h = Math.max(value > 0 ? 6 : 2, Math.round((value / max) * 100));
          const isHot = highlight === m.month;
          return (
            <button
              type="button"
              key={m.month}
              className={cx('maturity-col', isHot && 'is-active', value === 0 && 'is-zero')}
              onClick={() => onSelect?.(m.month)}
              title={`${m.month}：${m.count} 笔 / ${fmtAmount(m.amount)}`}
            >
              <span className="maturity-value">{value ? (metric === 'count' ? fmtNumber(value) : fmtAmount(value)) : ''}</span>
              <span className="maturity-bar-wrap">
                <span className="maturity-bar" style={{ height: `${h}%` }} />
              </span>
              <span className="maturity-label">{monthLabel(m.month)}</span>
              <span className="maturity-sub">{m.count || 0} 笔</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function FunnelBars({ stages = [], onStage = null, showWeighted = true }) {
  const max = Math.max(1, ...stages.map((s) => Number(s.amount) || 0));
  return (
    <div className="funnel-bars">
      {stages.map((s, i) => {
        const pct = Math.round(((Number(s.amount) || 0) / max) * 100);
        return (
          <button type="button" key={s.key} className="funnel-row" onClick={() => onStage?.(s.key)}>
            <span className="funnel-stage">
              <i className="stage-dot" style={{ background: s.color }} />
              {s.label}
              {i < stages.length - 1 && <span className="funnel-arrow">→</span>}
            </span>
            <span className="funnel-track">
              <span className="funnel-fill" style={{ width: `${Math.max(pct, s.count ? 4 : 0)}%`, background: s.color }} />
            </span>
            <span className="funnel-nums">
              <strong>{s.count}</strong>
              <em>{fmtAmount(s.amount)}</em>
              {showWeighted && <small>加权 {fmtAmount(s.weighted)}</small>}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function MiniStatBars({ items = [] }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <div className="mini-stat-bars">
      {items.map((i) => (
        <div key={i.label} className="mini-stat-row">
          <span>{i.label}</span>
          <span className="mini-track"><span style={{ width: `${Math.round((i.value / max) * 100)}%`, background: i.color }} /></span>
          <strong>{fmtNumber(i.value)}</strong>
        </div>
      ))}
    </div>
  );
}
