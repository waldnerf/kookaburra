'use client';
import { useState } from 'react';
import { FORMAT_LABELS, TOPIC_KEYS, TOPIC_LABELS, type ContentFormat } from '@/lib/topics';
import type { AdminDay, AdminSnapshot } from '@/lib/types';

export const SERIES_COLORS = ['#FF7F3E', '#F2EDE3', '#5FB7A8', '#D9B26F', '#7C9CBF', '#D4768C'];
const AXIS = '#7A766C';
const GRID = 'rgba(242,237,227,0.12)';
const niceMax = (v: number) => { if (v <= 1) return 1; const p = 10 ** Math.floor(Math.log10(v)); const n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; };

export function Kpi({ label, value, sub, testId }: { label: string; value: string | number; sub?: string; testId?: string }) {
  return (
    <div className="border border-paper/15 bg-ink-2 px-4 py-3" data-testid={testId}>
      <p className="font-sans text-[11px] font-bold uppercase tracking-[0.14em] text-paper-dim">{label}</p>
      <p className="mt-1 font-display text-4xl font-bold leading-none tabular-nums text-paper">{value}</p>
      {sub && <p className="mt-1.5 font-sans text-xs text-paper-dim">{sub}</p>}
    </div>
  );
}

export function Panel({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="border border-paper/15 bg-ink-2 p-4">
      <h2 className="font-display text-xl font-semibold italic text-paper">{title}</h2>
      {note && <p className="mt-0.5 font-sans text-xs text-paper-dim">{note}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

/** Horizontal bars for a count map, sorted desc. */
export function HBars({ data, labels, limit = 15 }: { data: Record<string, number>; labels?: (k: string) => string; limit?: number }) {
  const rows = Object.entries(data).sort((a, b) => b[1] - a[1]).slice(0, limit);
  const max = Math.max(1, ...rows.map((r) => r[1]));
  if (!rows.length) return <p className="font-sans text-sm text-paper-dim">No data yet.</p>;
  return (
    <ul className="space-y-1.5">
      {rows.map(([k, v]) => (
        <li key={k} className="grid grid-cols-[minmax(0,9.5rem)_1fr_2.5rem] items-center gap-2 font-sans text-[13px]">
          <span className="truncate text-paper-dim">{labels ? labels(k) : k}</span>
          <span className="h-3 bg-paper/10"><span className="block h-full bg-signal" style={{ width: `${(v / max) * 100}%` }} /></span>
          <span className="text-right tabular-nums text-paper">{v}</span>
        </li>
      ))}
    </ul>
  );
}

/** Swipes per day, likes (accent) stacked on dislikes (neutral). */
export function ActivityBars({ days }: { days: AdminDay[] }) {
  const W = 720, H = 210, L = 38, R = 8, T = 10, B = 26;
  const iw = W - L - R, ih = H - T - B;
  const max = niceMax(Math.max(1, ...days.map((d) => d.swipes)));
  const slot = iw / Math.max(1, days.length), bw = slot * 0.62;
  const y = (v: number) => T + ih - (v / max) * ih;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Swipes per day" data-testid="chart-activity">
      {[0, 0.5, 1].map((f) => (
        <g key={f}><line x1={L} x2={W - R} y1={y(max * f)} y2={y(max * f)} stroke={GRID} /><text x={L - 6} y={y(max * f) + 4} textAnchor="end" fontSize="11" fill={AXIS}>{Math.round(max * f)}</text></g>
      ))}
      {days.map((d, i) => {
        const x = L + i * slot + (slot - bw) / 2;
        return (
          <g key={d.day}>
            <title>{`${d.day}: ${d.likes} likes, ${d.dislikes} dislikes`}</title>
            <rect x={x} y={y(d.dislikes)} width={bw} height={ih - (y(d.dislikes) - T)} fill="#8C877B" />
            <rect x={x} y={y(d.dislikes + d.likes)} width={bw} height={y(d.dislikes) - y(d.dislikes + d.likes)} fill="#FF7F3E" />
            {(i % 2 === 0 || days.length < 9) && <text x={x + bw / 2} y={H - 8} textAnchor="middle" fontSize="11" fill={AXIS}>{d.day.slice(5)}</text>}
          </g>
        );
      })}
    </svg>
  );
}

export interface Series { name: string; color: string; points: { x: number; y: number }[] }

export function LineChart({ series, xDomain, yDomain, yTicks, xFormat = (v) => String(Math.round(v)), height = 230, testId }: {
  series: Series[]; xDomain: [number, number]; yDomain: [number, number]; yTicks: number[]; xFormat?: (v: number) => string; height?: number; testId?: string;
}) {
  const W = 720, L = 40, R = 10, T = 10, B = 26;
  const iw = W - L - R, ih = height - T - B;
  const sx = (v: number) => L + ((v - xDomain[0]) / Math.max(1e-9, xDomain[1] - xDomain[0])) * iw;
  const sy = (v: number) => T + ih - ((v - yDomain[0]) / (yDomain[1] - yDomain[0])) * ih;
  const xt = Array.from({ length: 5 }, (_, i) => xDomain[0] + ((xDomain[1] - xDomain[0]) * i) / 4);
  return (
    <svg viewBox={`0 0 ${W} ${height}`} className="w-full" role="img" aria-label="Line chart" data-testid={testId}>
      {yTicks.map((t) => (
        <g key={t}><line x1={L} x2={W - R} y1={sy(t)} y2={sy(t)} stroke={t === 0 && yDomain[0] < 0 ? 'rgba(242,237,227,0.35)' : GRID} /><text x={L - 6} y={sy(t) + 4} textAnchor="end" fontSize="11" fill={AXIS}>{t}</text></g>
      ))}
      {xt.map((t) => <text key={t} x={sx(t)} y={height - 8} textAnchor="middle" fontSize="11" fill={AXIS}>{xFormat(t)}</text>)}
      {series.map((s) => (
        <polyline key={s.name} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" points={s.points.map((p) => `${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(' ')}>
          <title>{s.name}</title>
        </polyline>
      ))}
    </svg>
  );
}

export function Legend({ items }: { items: { name: string; color: string; on?: boolean; onClick?: () => void }[] }) {
  return (
    <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
      {items.map((it) => (
        <li key={it.name}>
          <button type="button" onClick={it.onClick} disabled={!it.onClick} aria-pressed={it.on ?? true}
                  className={`flex min-h-[28px] items-center gap-1.5 font-sans text-xs ${it.on === false ? 'text-paper-faint line-through' : 'text-paper-dim'}`}>
            <span className="h-2.5 w-2.5" style={{ background: it.color, opacity: it.on === false ? 0.3 : 1 }} />{it.name}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Daily users / signups / saves. */
export function DailyLines({ days }: { days: AdminDay[] }) {
  const series: Series[] = [
    { name: 'Active users', color: SERIES_COLORS[0], points: days.map((d, i) => ({ x: i, y: d.active_users })) },
    { name: 'Signups', color: SERIES_COLORS[2], points: days.map((d, i) => ({ x: i, y: d.signups })) },
    { name: 'Saves', color: SERIES_COLORS[3], points: days.map((d, i) => ({ x: i, y: d.saves })) },
  ];
  const max = niceMax(Math.max(1, ...series.flatMap((s) => s.points.map((p) => p.y))));
  return (
    <>
      <LineChart series={series} xDomain={[0, Math.max(1, days.length - 1)]} yDomain={[0, max]} yTicks={[0, max / 2, max]} height={170}
                 xFormat={(v) => days[Math.round(v)]?.day.slice(5) ?? ''} testId="chart-daily" />
      <Legend items={series.map((s) => ({ name: s.name, color: s.color }))} />
    </>
  );
}

/** Current preference vector, diverging bars −1 … +1. */
export function AffinityBars({ vector }: { vector: Record<string, number> }) {
  return (
    <ul className="space-y-1" data-testid="affinity-bars">
      {[...TOPIC_KEYS].sort((a, b) => (vector[b] ?? 0) - (vector[a] ?? 0)).map((k) => {
        const v = vector[k] ?? 0;
        return (
          <li key={k} className="grid grid-cols-[minmax(0,8.5rem)_1fr_3rem] items-center gap-2 font-sans text-[13px]">
            <span className="truncate text-paper-dim">{TOPIC_LABELS[k]}</span>
            <span className="relative h-3 bg-paper/10">
              <span className="absolute inset-y-0 left-1/2 w-px bg-paper/40" />
              <span className="absolute inset-y-0" style={{ background: v >= 0 ? '#FF7F3E' : '#8C877B', left: v >= 0 ? '50%' : `${50 + v * 50}%`, width: `${Math.abs(v) * 50}%` }} />
            </span>
            <span className="text-right tabular-nums text-paper">{v.toFixed(2)}</span>
          </li>
        );
      })}
    </ul>
  );
}

export function FormatBars({ vector }: { vector: Record<string, number> }) {
  return (
    <ul className="space-y-1">
      {(Object.keys(FORMAT_LABELS) as ContentFormat[]).map((f) => {
        const v = vector[f] ?? 1;
        const pos = ((v - 0.6) / 0.8) * 100;
        return (
          <li key={f} className="grid grid-cols-[minmax(0,6.5rem)_1fr_3rem] items-center gap-2 font-sans text-[13px]">
            <span className="text-paper-dim">{FORMAT_LABELS[f]}</span>
            <span className="relative h-3 bg-paper/10">
              <span className="absolute inset-y-0 left-1/2 w-px bg-paper/40" />
              <span className="absolute inset-y-0" style={{ background: v >= 1 ? '#FF7F3E' : '#8C877B', left: `${Math.min(50, pos)}%`, width: `${Math.abs(pos - 50)}%` }} />
            </span>
            <span className="text-right tabular-nums text-paper">×{v.toFixed(2)}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** Evolution of the topic-affinity vector over the user's swipes. Shows the 6 topics that moved most; legend toggles them. */
export function PreferenceEvolution({ history }: { history: AdminSnapshot[] }) {
  const move = (k: string) => {
    const vs = history.map((h) => h.topic_affinity[k] ?? 0);
    return Math.max(...vs) - Math.min(...vs) + Math.abs(vs[vs.length - 1] ?? 0) * 0.01;
  };
  const top = [...TOPIC_KEYS].sort((a, b) => move(b) - move(a)).filter((k) => move(k) > 0).slice(0, 6);
  const [off, setOff] = useState<Set<string>>(new Set());
  if (history.length < 2) return <p className="font-sans text-sm text-paper-dim" data-testid="evolution-empty">Not enough swipes yet: the chart appears after the first swipe.</p>;
  const maxX = Math.max(1, ...history.map((h) => h.swipe_count));
  const series: Series[] = top.map((k, i) => ({ name: TOPIC_LABELS[k], color: SERIES_COLORS[i % SERIES_COLORS.length], points: history.map((h) => ({ x: h.swipe_count, y: h.topic_affinity[k] ?? 0 })) }));
  return (
    <>
      <LineChart series={series.filter((s) => !off.has(s.name))} xDomain={[0, maxX]} yDomain={[-1, 1]} yTicks={[-1, -0.5, 0, 0.5, 1]} testId="chart-evolution" />
      <p className="mt-1 text-right font-sans text-[11px] text-paper-faint">swipe number →  (0 = onboarding seed)</p>
      <Legend items={series.map((s) => ({ name: s.name, color: s.color, on: !off.has(s.name), onClick: () => setOff((o) => { const n = new Set(o); if (n.has(s.name)) n.delete(s.name); else n.add(s.name); return n; }) }))} />
    </>
  );
}
