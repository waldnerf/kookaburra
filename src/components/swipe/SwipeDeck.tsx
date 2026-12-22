'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { useDeck } from '@/hooks/useDeck';
import { useDwell } from '@/hooks/useDwell';
import { useSaved } from '@/hooks/useSaved';
import { recordSwipe } from '@/lib/swipeQueue';
import type { SwipeAction } from '@/lib/types';
import { ReadSheet } from './ReadSheet';
import { SwipeCard } from './SwipeCard';

export function SwipeDeck() {
  const deck = useDeck(true);
  const { current, status } = deck;
  const [sheet, setSheet] = useState(false);
  const [dir, setDir] = useState(1);
  const opened = useRef(new Set<string>());
  const saved = useSaved(true);
  const { dwellRef } = useDwell(!!current, current?.article_id ?? '');
  const busy = useRef(false);

  const decide = useCallback((action: SwipeAction) => {
    if (!current || busy.current) return;
    busy.current = true;
    recordSwipe({ article_id: current.article_id, action, dwell_ms: dwellRef.current, opened_full: opened.current.has(current.article_id) });
    setDir(action === 'like' ? 1 : -1);
    setSheet(false);
    deck.advance();
    window.setTimeout(() => { busy.current = false; }, 60);
  }, [current, deck, dwellRef]);

  const openSheet = useCallback(() => {
    if (!current) return;
    opened.current.add(current.article_id); // opened_full = true for this article's swipe
    setSheet(true);
  }, [current]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (sheet || e.target instanceof HTMLInputElement) return;
      if (e.key === 'ArrowRight') decide('like'); else if (e.key === 'ArrowLeft') decide('dislike');
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [decide, sheet]);

  return (
    <div className="relative mx-auto h-full w-full max-w-[480px]" data-testid="deck">
      {(status === 'idle' || status === 'loading') && <Status text="Setting today’s front page…" />}
      {status === 'error' && (
        <Status text="Couldn’t load your deck.">
          <button type="button" onClick={deck.retry} className="mt-4 min-h-tap border-2 border-signal px-5 font-sans text-sm font-bold uppercase tracking-[0.14em] text-paper">Retry</button>
        </Status>
      )}
      {status === 'empty' && <Status text="You’re caught up." sub="New stories land every few minutes. Check back soon." testId="empty" />}
      <AnimatePresence custom={dir}>
        {status === 'ready' && current && (
          <SwipeCard key={current.article_id} item={current} saved={saved.isSaved(current.article_id)} onToggleSave={() => void saved.toggle(current.article_id)} locked={sheet} exitDir={dir}
                     onDecide={(a) => decide(a)} onRead={openSheet} />
        )}
      </AnimatePresence>
      {current && <ReadSheet item={current} open={sheet} onClose={() => setSheet(false)} saved={saved.isSaved(current.article_id)} onToggleSave={() => void saved.toggle(current.article_id)} />}
    </div>
  );
}

function Status({ text, sub, children, testId }: { text: string; sub?: string; children?: React.ReactNode; testId?: string }) {
  return (
    <div className="absolute inset-0 grid place-items-center px-8 text-center" data-testid={testId ?? 'status'}>
      <div>
        <p className="font-display text-3xl font-semibold italic leading-tight text-paper">{text}</p>
        {sub && <p className="mt-3 font-sans text-sm text-paper-dim">{sub}</p>}
        {children}
      </div>
    </div>
  );
}
