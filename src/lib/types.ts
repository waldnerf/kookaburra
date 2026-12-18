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
