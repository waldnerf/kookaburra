import { TOPIC_LABELS, isTopicKey } from './topics';

export function relativeAge(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'now';
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}

/** ~280 chars, cut on a word boundary with an ellipsis. */
export function excerpt(lead: string | null | undefined, max = 280): string {
  const t = (lead ?? '').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const sp = cut.lastIndexOf(' ');
  return (sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s.,;:!-]+$/, '') + '…';
}

/** Top 2-3 topics by weight as {label, pct}; unknown keys ignored. */
export function topChips(weights: Record<string, number> | null | undefined, max = 3) {
  return Object.entries(weights ?? {})
    .filter(([k, w]) => isTopicKey(k) && w > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([k, w]) => ({ key: k, label: TOPIC_LABELS[k as keyof typeof TOPIC_LABELS], pct: Math.round(w * 100) }));
}
