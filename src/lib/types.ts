import type { ContentFormat } from './topics';

/** Row returned by RPC get_personalized_deck. */
export interface DeckItem {
  article_id: string;
  url: string;
  title: string;
  lead: string | null;
  publisher: string | null;
  publisher_domain: string | null;
  favicon_url: string | null;
  image_url: string | null;
  published_at: string;
  content_format: ContentFormat | null;
  topic_weights: Record<string, number>;
  score: number;
  slot_kind: 'exploit' | 'explore';
  position: number;
}

export type SwipeAction = 'like' | 'dislike';

export interface SwipePayload {
  article_id: string;
  action: SwipeAction;
  dwell_ms: number;
  opened_full: boolean;
}

/** Row returned by RPC get_saved_articles. */
export interface SavedItem {
  article_id: string;
  url: string;
  title: string;
  lead: string | null;
  publisher: string | null;
  publisher_domain: string | null;
  favicon_url: string | null;
  image_url: string | null;
  published_at: string;
  content_format: ContentFormat | null;
  topic_weights: Record<string, number>;
  saved_at: string;
}

/** What the Read Full sheet and the Saved list need from an article. */
export type ReadableItem = Pick<DeckItem, 'article_id' | 'url' | 'title' | 'lead' | 'publisher' | 'publisher_domain'>;

// ---- Admin dashboard (RPC admin_*) ----
export interface AdminOverview {
  users_total: number; users_new_7d: number; profiles_total: number; onboarded: number;
  active_24h: number; active_7d: number; swipes_total: number; swipes_24h: number; likes_total: number; saves_total: number;
  articles: Record<string, number>; ready_24h: number;
  median_ready_minutes: number | null; newest_article_minutes: number | null;
  by_format: Record<string, number>; by_publisher: Record<string, number>; by_topic: Record<string, number>;
}
export interface AdminDay { day: string; swipes: number; likes: number; dislikes: number; active_users: number; signups: number; saves: number }
export interface AdminUserRow {
  user_id: string; email: string | null; created_at: string; last_swipe_at: string | null;
  swipe_count: number; likes: number; saves: number; onboarded: boolean; top_topics: string[];
}
export interface AdminUserDetail {
  user_id: string; email: string | null; created_at: string; onboarded_at: string | null; swipe_count: number;
  likes: number; dislikes: number; saves: number; last_swipe_at: string | null;
  topic_affinity: Record<string, number>; format_affinity: Record<string, number>; topic_exposure_counts: Record<string, number>;
}
export interface AdminSnapshot {
  swipe_count: number; source: 'onboarding' | 'swipe'; created_at: string;
  topic_affinity: Record<string, number>; format_affinity: Record<string, number>;
}
export interface AdminSwipe { created_at: string; action: SwipeAction; dwell_ms: number; opened_full: boolean; reward: number; title: string; publisher: string | null }
