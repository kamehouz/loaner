import { useState } from 'react';
import { MONTHS, money, type YM } from '../lib/format';

// Validated pair (blue for one time money, green for money that keeps coming in), clear for colour blind readers.
export const COLORS = { one: '#2268B8', ongoing: '#12A27C' };

const W = 720, H = 250, PL = 54, PR = 14, PT = 14, PB = 30;

const shortMonth = (ym: YM) => `${MONTHS[ym % 12].slice(0, 3)} ${String(Math.floor(ym / 12)).slice(2)}`;
const longMonth = (ym: YM) => `${MONTHS[ym % 12]} ${Math.floor(ym / 12)}`;

/** $1,200 under 10,000, $12K above, one style per axis. */
function tick(v: number, top: number) {
  if (v === 0) return '$0';
  const sign = v < 0 ? '-' : '';
  const a = Math.abs(v);
  if (top >= 10000) return `${sign}$${Math.round(a / 1000).toLocaleString('en-US')}K`;
  return `${sign}$${Math.round(a).toLocaleString('en-US')}`;
}

/** A clean maximum for the axis (1, 2, 2.5, 5 times a power of ten) and four steps up to it. */
function niceScale(min: number, max: number) {
  const span = Math.max(max - Math.min(min, 0), 1);
  const raw = span / 4;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? 10 * pow;
  const lo = min < 0 ? -Math.ceil(-min / step) * step : 0;
  const hi = Math.max(Math.ceil(max / step) * step, step);
  const ticks: number[] = [];
  for (let v = lo; v <= hi + step / 1000; v += step) ticks.push(v);
  return { lo, hi, ticks };
}

const labelEvery = (n: number) => (n <= 14 ? 1 : n <= 40 ? 3 : 6);

interface Series { key: string; label: string; color: string; values: number[] }

function Legend({ items }: { items: { label: string; color: string; line?: boolean }[] }) {
  return (
    <div className="legend-row">
      {items.map((i) => <span key={i.label}><i style={{ background: i.color, height: i.line ? 3 : 10 }} />{i.label}</span>)}
    </div>
  );
}

/** Monthly columns, one stack per month. Income only, so every value is zero or more. */
export function ColumnChart({ yms, series, title }: { yms: YM[]; series: Series[]; title: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const n = yms.length;
  const totals = yms.map((_, i) => series.reduce((t, s) => t + s.values[i], 0));
  const { hi, ticks } = niceScale(0, Math.max(...totals, 0));
  const pw = W - PL - PR, ph = H - PT - PB;
  const slot = pw / n, bw = Math.min(24, slot * 0.7);
  const y = (v: number) => PT + ph - (v / hi) * ph;
  const every = labelEvery(n);

  return (
    <div className="chart-card card">
      <div className="chart-head"><h3>{title}</h3><Legend items={series.map((s) => ({ label: s.label, color: s.color }))} /></div>
      <div className="chart-wrap" onMouseLeave={() => setHover(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}. The table below has every number.`}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PL} x2={W - PR} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeWidth="1" />
              <text x={PL - 8} y={y(t) + 4} textAnchor="end" className="axis-text">{tick(t, hi)}</text>
            </g>
          ))}
          {yms.map((ym, i) => {
            const cx = PL + slot * i + slot / 2;
            let base = 0;
            // The topmost segment with a value gets the rounded end.
            const topIdx = series.map((s) => s.values[i] > 0).lastIndexOf(true);
            return (
              <g key={ym}>
                {series.map((s, si) => {
                  const v = s.values[i];
                  if (v <= 0) return null;
                  const y1 = y(base + v), y0 = y(base) - (base > 0 ? 2 : 0);
                  base += v;
                  const h = Math.max(y0 - y1, 1);
                  const x = cx - bw / 2, r = si === topIdx ? Math.min(4, h, bw / 2) : 0;
                  const d = r ? `M${x},${y1 + h} V${y1 + r} Q${x},${y1} ${x + r},${y1} H${x + bw - r} Q${x + bw},${y1} ${x + bw},${y1 + r} V${y1 + h} Z` : `M${x},${y1} h${bw} v${h} h${-bw} Z`;
                  return <path key={s.key} d={d} fill={s.color} opacity={hover == null || hover === i ? 1 : 0.55} />;
                })}
                {i % every === 0 && <text x={cx} y={H - 10} textAnchor="middle" className="axis-text">{shortMonth(ym)}</text>}
                <rect x={PL + slot * i} y={PT} width={slot} height={ph} fill="transparent" onMouseEnter={() => setHover(i)} onMouseMove={() => setHover(i)} />
              </g>
            );
          })}
          <line x1={PL} x2={W - PR} y1={y(0)} y2={y(0)} stroke="var(--input-line)" strokeWidth="1" />
        </svg>
        {hover != null && (
          <div className="chart-tip" style={{ left: `${((PL + slot * hover + slot / 2) / W) * 100}%` }}>
            <b>{longMonth(yms[hover])}</b>
            {series.map((s) => <span key={s.key}><i style={{ background: s.color }} />{s.label}<em>{money(s.values[hover])}</em></span>)}
            <span className="tip-total">Total<em>{money(totals[hover])}</em></span>
          </div>
        )}
      </div>
    </div>
  );
}

/** One running-total line. The last point is labelled directly. */
export function LineChart({ yms, values, title, label, color }: { yms: YM[]; values: number[]; title: string; label: string; color: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const n = yms.length;
  const { lo, hi, ticks } = niceScale(Math.min(...values, 0), Math.max(...values, 0));
  const pw = W - PL - PR - 64, ph = H - PT - PB;
  const x = (i: number) => PL + (n === 1 ? pw / 2 : (pw * i) / (n - 1));
  const y = (v: number) => PT + ph - ((v - lo) / (hi - lo || 1)) * ph;
  const pts = values.map((v, i) => `${i ? 'L' : 'M'}${x(i)},${y(v)}`).join('');
  const every = labelEvery(n);
  const last = values.length - 1;

  return (
    <div className="chart-card card">
      <div className="chart-head"><h3>{title}</h3></div>
      <div className="chart-wrap" onMouseLeave={() => setHover(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}. The table below has every number.`}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PL} x2={W - PR} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'var(--input-line)' : 'var(--line)'} strokeWidth="1" />
              <text x={PL - 8} y={y(t) + 4} textAnchor="end" className="axis-text">{tick(t, Math.max(Math.abs(hi), Math.abs(lo)))}</text>
            </g>
          ))}
          {yms.map((ym, i) => i % every === 0 && <text key={ym} x={x(i)} y={H - 10} textAnchor="middle" className="axis-text">{shortMonth(ym)}</text>)}
          <path d={`${pts}L${x(last)},${y(0)}L${x(0)},${y(0)}Z`} fill={color} opacity="0.1" />
          <path d={pts} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
          <circle cx={x(last)} cy={y(values[last])} r="4.5" fill={color} stroke="#fff" strokeWidth="2" />
          <text x={x(last) + 10} y={y(values[last]) + 4} className="end-label">{`${values[last] < 0 ? '-' : ''}$${Math.round(Math.abs(values[last])).toLocaleString('en-US')}`}</text>
          {hover != null && <><line x1={x(hover)} x2={x(hover)} y1={PT} y2={PT + ph} stroke="var(--ink-3)" strokeWidth="1" /><circle cx={x(hover)} cy={y(values[hover])} r="4.5" fill={color} stroke="#fff" strokeWidth="2" /></>}
          {yms.map((ym, i) => <rect key={ym} x={x(i) - pw / Math.max(n - 1, 1) / 2} y={PT} width={pw / Math.max(n - 1, 1)} height={ph} fill="transparent" onMouseEnter={() => setHover(i)} onMouseMove={() => setHover(i)} />)}
        </svg>
        {hover != null && (
          <div className="chart-tip" style={{ left: `${(x(hover) / W) * 100}%` }}>
            <b>{longMonth(yms[hover])}</b>
            <span><i style={{ background: color }} />{label}<em>{money(values[hover])}</em></span>
          </div>
        )}
      </div>
    </div>
  );
}
