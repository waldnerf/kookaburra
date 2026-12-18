import { topChips } from '@/lib/format';

export function TopicChips({ weights }: { weights: Record<string, number> }) {
  const chips = topChips(weights);
  if (!chips.length) return null;
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Topics">
      {chips.map((c) => (
        <li key={c.key} data-topic={c.key}
            className="flex items-center gap-1.5 border border-paper/25 px-2 py-1 font-sans text-[11px] font-semibold uppercase tracking-wide text-paper">
          {c.label}<span className="text-signal tabular-nums">{c.pct}%</span>
        </li>
      ))}
    </ul>
  );
}
