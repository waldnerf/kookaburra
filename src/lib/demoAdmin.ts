import { TOPIC_KEYS } from './topics';
import type { AdminDay, AdminOverview, AdminSnapshot, AdminSwipe, AdminUserDetail, AdminUserRow } from './types';

// Dev/QA fixtures for the admin dashboard (NEXT_PUBLIC_DEMO_MODE=1). Not shipped behaviour.
const DAY = 86_400_000;
const rnd = (seed: number) => { let s = seed; return () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296); };
const iso = (msAgo: number) => new Date(Date.now() - msAgo).toISOString();

export const DEMO_OVERVIEW: AdminOverview = {
  users_total: 27, users_new_7d: 9, profiles_total: 27, onboarded: 23, active_24h: 11, active_7d: 19,
  swipes_total: 2140, swipes_24h: 311, likes_total: 905, saves_total: 148,
  articles: { ready: 128, failed: 3, pending_scoring: 0 }, ready_24h: 41, median_ready_minutes: 12.4, newest_article_minutes: 7,
  by_format: { breaking_news: 62, deep_analysis: 29, paper: 23, opinion: 14 },
  by_publisher: { TechCrunch: 15, 'Hugging Face Daily Papers': 15, 'Ars Technica': 14, Anthropic: 14, 'Import AI': 14, OpenAI: 12, 'Hacker News': 11, 'Google DeepMind': 10, Wired: 9, 'The Verge': 9, 'MIT Technology Review': 5 },
  by_topic: { ai_governance_safety: 59, agentic_workflows: 49, foundation_models: 48, chips_compute_infra: 33, ai_regulation_policy: 35, cybersecurity_ai: 32, scientific_ai: 28, ai_coding_devex: 25, open_source_ecosystem: 22, enterprise_ai_roi: 21, inference_systems: 12, ai_funding_ma: 12, robotics_embodied_ai: 12, multimodal_media_gen: 9, rag_knowledge_graphs: 3 },
};

export const DEMO_DAYS: AdminDay[] = (() => {
  const r = rnd(7);
  return Array.from({ length: 14 }, (_, i) => {
    const swipes = Math.round(60 + i * 14 + r() * 70), likes = Math.round(swipes * (0.38 + r() * 0.1));
    return { day: new Date(Date.now() - (13 - i) * DAY).toISOString().slice(0, 10), swipes, likes, dislikes: swipes - likes,
      active_users: Math.round(3 + i * 0.6 + r() * 3), signups: Math.round(r() * 4), saves: Math.round(swipes * 0.07 + r() * 4) };
  });
})();

const EMAILS = ['ada@lovelace.dev', 'grace@navy.mil', 'linus@kernel.org', 'margaret@apollo.nasa', 'alan@bletchley.uk', 'katherine@langley.nasa'];
export const DEMO_USERS: AdminUserRow[] = EMAILS.map((email, i) => ({
  user_id: `00000000-0000-4000-9000-${String(i + 1).padStart(12, '0')}`, email, created_at: iso((20 - i * 3) * DAY),
  last_swipe_at: i === 5 ? null : iso((i * 5 + 1) * 3_600_000), swipe_count: [212, 148, 97, 64, 31, 0][i], likes: [91, 60, 44, 27, 12, 0][i],
  saves: [14, 9, 6, 3, 1, 0][i], onboarded: i !== 5 || false,
  top_topics: [['agentic_workflows', 'foundation_models', 'ai_coding_devex'], ['chips_compute_infra', 'ai_regulation_policy'], ['open_source_ecosystem', 'inference_systems', 'ai_coding_devex'],
    ['scientific_ai', 'robotics_embodied_ai'], ['cybersecurity_ai'], []][i],
}));

const clip = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

/** Replays the production EMA (0.12 * r * a_k) over a synthetic taste to give the evolution chart real-looking data. */
export function demoHistory(n = 140): AdminSnapshot[] {
  const r = rnd(42);
  const likes = new Set(['agentic_workflows', 'foundation_models', 'ai_coding_devex']);
  const dislikes = new Set(['ai_funding_ma', 'multimodal_media_gen']);
  const seed = new Set(['agentic_workflows', 'chips_compute_infra', 'scientific_ai']);
  let aff: Record<string, number> = Object.fromEntries([...seed].map((k) => [k, 0.5]));
  const out: AdminSnapshot[] = [{ swipe_count: 0, source: 'onboarding', created_at: iso(n * 3_000_000), topic_affinity: { ...aff }, format_affinity: { breaking_news: 1.0, paper: 1.15 } }];
  for (let i = 1; i <= n; i++) {
    const main = TOPIC_KEYS[Math.floor(r() * TOPIC_KEYS.length)];
    const w: Record<string, number> = { [main]: 0.6 + r() * 0.4 };
    const second = TOPIC_KEYS[Math.floor(r() * TOPIC_KEYS.length)];
    if (second !== main) w[second] = 0.3 + r() * 0.3;
    const pLike = Object.keys(w).some((k) => likes.has(k)) ? 0.85 : Object.keys(w).some((k) => dislikes.has(k)) ? 0.08 : 0.35;
    const rew = r() < pLike ? 1.0 : -0.75;
    aff = { ...aff };
    for (const [k, a] of Object.entries(w)) aff[k] = Math.round(clip((aff[k] ?? 0) + 0.12 * rew * a, -1, 1) * 1e6) / 1e6;
    out.push({ swipe_count: i, source: 'swipe', created_at: iso((n - i) * 3_000_000), topic_affinity: { ...aff }, format_affinity: { breaking_news: clip(1 + i * 0.002, 0.6, 1.4), paper: 1.15 } });
  }
  return out;
}

export function demoDetail(id: string): AdminUserDetail {
  const u = DEMO_USERS.find((x) => x.user_id === id) ?? DEMO_USERS[0];
  const h = demoHistory();
  const last = h[h.length - 1];
  return { user_id: u.user_id, email: u.email, created_at: u.created_at, onboarded_at: u.created_at, swipe_count: h.length - 1, likes: u.likes,
    dislikes: Math.max(0, h.length - 1 - u.likes), saves: u.saves, last_swipe_at: u.last_swipe_at, topic_affinity: last.topic_affinity,
    format_affinity: last.format_affinity, topic_exposure_counts: {} };
}

export const DEMO_SWIPES: AdminSwipe[] = [
  { created_at: iso(3_600_000), action: 'like', dwell_ms: 14200, opened_full: true, reward: 1.4, title: 'Speculative decoding with learned draft heads cuts serving latency 2.4x', publisher: 'arXiv cs.LG' },
  { created_at: iso(3_660_000), action: 'dislike', dwell_ms: 900, opened_full: false, reward: -0.75, title: 'Humanoid startup raises $120M Series B at a $1.1B valuation', publisher: 'TechCrunch' },
  { created_at: iso(3_900_000), action: 'like', dwell_ms: 4100, opened_full: false, reward: 1.0, title: 'Why agent evals need a control plane, not another benchmark', publisher: 'Simon Willison' },
  { created_at: iso(4_200_000), action: 'dislike', dwell_ms: 5200, opened_full: false, reward: -0.45, title: 'EU publishes code of practice for general-purpose AI model providers', publisher: 'Ars Technica' },
];
