'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DEMO_DECK } from '@/lib/demo';
import { DEMO_MODE, getSupabase } from '@/lib/supabase/client';
import type { DeckItem } from '@/lib/types';

const PAGE = 20;
const PREFETCH_AT = 5;

export function useDeck(enabled: boolean) {
  const [items, setItems] = useState<DeckItem[]>([]);
  const [index, setIndex] = useState(0);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'empty' | 'error'>('idle');
  const seen = useRef(new Set<string>());
  const loading = useRef(false);

  const fetchPage = useCallback(async (initial: boolean) => {
    if (loading.current) return;
    loading.current = true;
    if (initial) setStatus('loading');
    try {
      let rows: DeckItem[];
      if (DEMO_MODE) rows = DEMO_DECK;
      else {
        // Server order is authoritative (no client re-ranking). Server already excludes recorded swipes.
        const { data, error } = await getSupabase().rpc('get_personalized_deck', { p_limit: PAGE });
        if (error) throw error;
        rows = (data ?? []) as DeckItem[];
      }
      const fresh = rows.filter((r) => !seen.current.has(r.article_id)); // swipes may still be in flight
      fresh.forEach((r) => seen.current.add(r.article_id));
      setItems((prev) => [...prev, ...fresh]);
      setStatus((s) => (initial || s === 'loading' ? (fresh.length ? 'ready' : 'empty') : s));
    } catch {
      if (initial) setStatus('error');
    } finally { loading.current = false; }
  }, []);

  useEffect(() => { if (enabled && status === 'idle') void fetchPage(true); }, [enabled, status, fetchPage]);

  const advance = useCallback(() => setIndex((i) => i + 1), []);

  useEffect(() => {
    if (status === 'ready' && items.length - index <= PREFETCH_AT && !DEMO_MODE) void fetchPage(false);
  }, [index, items.length, status, fetchPage]);

  const exhausted = status === 'ready' && index >= items.length;
  const retry = useCallback(() => { setStatus('idle'); setItems([]); setIndex(0); seen.current.clear(); }, []);

  return { items, index, current: items[index], next: items[index + 1], status: exhausted ? 'empty' as const : status, advance, retry };
}
