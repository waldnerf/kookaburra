import { DWELL_RING_MS } from '@/hooks/useDwell';

/** Ring fills 0 -> 15s, then holds full. */
export function DwellRing({ ms, size = 36 }: { ms: number; size?: number }) {
  const r = (size - 6) / 2;
  const c = 2 * Math.PI * r;
  const p = Math.min(ms / DWELL_RING_MS, 1);
  return (
    <div role="progressbar" aria-label="Reading time" aria-valuemin={0} aria-valuemax={15} aria-valuenow={Math.floor(ms / 1000)}
         data-testid="dwell-ring" data-ms={Math.round(ms)} className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeOpacity={0.18} strokeWidth={3} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={p >= 1 ? '#F2EDE3' : '#FF7F3E'} strokeWidth={3}
                strokeLinecap="butt" strokeDasharray={c} strokeDashoffset={c * (1 - p)} />
      </svg>
      <span className="absolute inset-0 grid place-items-center font-sans text-[10px] font-semibold tabular-nums text-paper-dim">
        {Math.floor(ms / 1000)}
      </span>
    </div>
  );
}
