'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ReadSheet } from '@/components/swipe/ReadSheet';
import { ShareButton } from '@/components/swipe/ShareButton';
import { useSession } from '@/hooks/useSession';
import { DEMO_DECK } from '@/lib/demo';
import { excerpt, relativeAge } from '@/lib/format';
import { DEMO_MODE, getSupabase } from '@/lib/supabase/client';
import { FORMAT_LABELS } from '@/lib/topics';
import type { SavedItem } from '@/lib/types';

const DEMO_SAVED: SavedItem[] = DEMO_DECK.slice(0, 3).map((d, i) => ({ ...d, saved_at: new Date(Date.now() - i * 3_600_000).toISOString() }));

export default function Saved() {
  const session = useSession();
  const router = useRouter();
  const [items, setItems] = useState<SavedItem[] | null>(null);
  const [open, setOpen] = useState<SavedItem | null>(null);

  useEffect(() => { if (session === null && !DEMO_MODE) router.replace('/login'); }, [session, router]);

  useEffect(() => {
    if (DEMO_MODE) { setItems(DEMO_SAVED); return; }
    if (!session || typeof session !== 'object') return;
    let alive = true;
    getSupabase().rpc('get_saved_articles', { p_limit: 100 }).then(({ data, error }) => {
      if (alive) setItems(error ? [] : ((data ?? []) as SavedItem[]));
    });
    return () => { alive = false; };
  }, [session]);

  const remove = useCallback(async (id: string) => {
    const prev = items;
    setItems((cur) => (cur ?? []).filter((x) => x.article_id !== id));
    setOpen((o) => (o?.article_id === id ? null : o));
    if (DEMO_MODE) return;
    const { error } = await getSupabase().rpc('unsave_article', { p_article_id: id });
    if (error) setItems(prev);
  }, [items]);

  return (
    <main className="mx-auto min-h-[100dvh] max-w-[480px] px-5 pb-10" data-testid="saved">
      <header className="flex items-center justify-between pt-3">
        <Link href="/" data-testid="saved-back" className="flex min-h-tap items-center font-sans text-[11px] font-bold uppercase tracking-[0.16em] text-paper-dim">← Deck</Link>
        <img src="/brand/kookaburra-mark.png" alt="" width={20} height={28} className="h-7 w-auto" />
      </header>
      <h1 className="mt-2 font-display text-4xl font-bold italic tracking-tight text-paper">Saved<span className="text-signal">.</span></h1>
      <p className="mt-1 font-sans text-sm text-paper-dim">Stories you kept for later{items ? ` · ${items.length}` : ''}.</p>

      {items === null && <p className="mt-10 font-display text-2xl italic text-paper-dim">Loading…</p>}
      {items && items.length === 0 && (
        <div className="mt-16 text-center" data-testid="saved-empty">
          <p className="font-display text-3xl font-semibold italic leading-tight text-paper">Nothing saved yet.</p>
          <p className="mt-3 font-sans text-sm text-paper-dim">Tap the bookmark on any card to keep it here.</p>
        </div>
      )}
      <ul className="mt-6 divide-y divide-paper/15 border-y border-paper/15">
        {(items ?? []).map((it) => (
          <li key={it.article_id} data-testid="saved-item" className="py-4">
            <p className="flex items-center gap-2 font-sans text-[11px] font-bold uppercase tracking-[0.12em] text-paper-dim">
              <span className="text-paper">{it.publisher ?? it.publisher_domain}</span>
              <span>{relativeAge(it.published_at)}</span>
              {it.content_format && <span className="border border-signal/70 px-1.5 py-[2px] text-signal">{FORMAT_LABELS[it.content_format]}</span>}
            </p>
            <button type="button" onClick={() => setOpen(it)} className="mt-1 block w-full text-left">
              <span className="block font-display text-[22px] font-bold leading-[1.1] text-paper">{it.title}</span>
              <span className="mt-1 line-clamp-2 block font-sans text-[14px] leading-snug text-paper-dim">{excerpt(it.lead, 160)}</span>
            </button>
            <div className="mt-2 flex items-center gap-5">
              <button type="button" onClick={() => setOpen(it)} className="min-h-tap font-sans text-[12px] font-bold uppercase tracking-[0.14em] text-paper">Read ↗</button>
              <ShareButton title={it.title} url={it.url} label="Share" testId="saved-share" className="!text-[12px] text-paper" />
              <button type="button" data-testid="saved-remove" onClick={() => void remove(it.article_id)} className="min-h-tap font-sans text-[12px] font-bold uppercase tracking-[0.14em] text-paper-dim">Remove</button>
            </div>
          </li>
        ))}
      </ul>
      {open && <ReadSheet item={open} open onClose={() => setOpen(null)} saved onToggleSave={() => void remove(open.article_id)} />}
    </main>
  );
}
