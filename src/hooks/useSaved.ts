'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DEMO_MODE, getSupabase } from '@/lib/supabase/client';

/** Set of saved article ids with optimistic toggle (reverts if the RPC fails). Saving never advances the deck. */
export function useSaved(enabled: boolean) {
  const [ids, setIds] = useState<Set<string>>(new Set());
  const inflight = useRef(new Set<string>());

  useEffect(() => {
    if (DEMO_MODE || !enabled) return;
    let alive = true;
    getSupabase().from('saved_articles').select('article_id').then(({ data }) => {
      if (alive && data) setIds(new Set((data as { article_id: string }[]).map((r) => r.article_id)));
    });
    return () => { alive = false; };
  }, [enabled]);

  const toggle = useCallback(async (articleId: string) => {
    if (inflight.current.has(articleId)) return;
    inflight.current.add(articleId);
    const wasSaved = ids.has(articleId);
    const set = (on: boolean) => setIds((prev) => { const n = new Set(prev); if (on) n.add(articleId); else n.delete(articleId); return n; });
    set(!wasSaved);
    try {
      if (!DEMO_MODE) {
        const { error } = await getSupabase().rpc(wasSaved ? 'unsave_article' : 'save_article', { p_article_id: articleId });
        if (error) throw error;
      }
    } catch { set(wasSaved); } finally { inflight.current.delete(articleId); }
  }, [ids]);

  return { ids, isSaved: (id: string) => ids.has(id), toggle };
}
