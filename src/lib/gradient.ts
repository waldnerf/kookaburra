import { TOPIC_KEYS, isTopicKey } from './topics';

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** Deterministic CSS gradient from the article's top topic + id. Same input => same output. */
export function topicGradient(weights: Record<string, number> | null | undefined, articleId: string): string {
  const top = Object.entries(weights ?? {}).filter(([k]) => isTopicKey(k)).sort((a, b) => b[1] - a[1])[0]?.[0];
  const idx = top ? TOPIC_KEYS.indexOf(top as (typeof TOPIC_KEYS)[number]) : hash(articleId) % TOPIC_KEYS.length;
  const hue = Math.round((idx * 360) / TOPIC_KEYS.length + 8);
  const h = hash(articleId);
  const angle = 120 + (h % 90);
  const hue2 = (hue + 28 + (h % 24)) % 360;
  return `linear-gradient(${angle}deg, hsl(${hue} 62% 34%) 0%, hsl(${hue2} 58% 16%) 100%)`;
}
