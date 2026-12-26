'use client';
import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useDragControls } from 'framer-motion';
import { DEMO_BODY } from '@/lib/demo';
import { DEMO_MODE, getSupabase } from '@/lib/supabase/client';
import type { ReadableItem } from '@/lib/types';
import { BookmarkIcon } from './ActionDock';
import { ShareButton } from './ShareButton';

export function ReadSheet({ item, open, onClose, saved, onToggleSave }: {
  item: ReadableItem; open: boolean; onClose: () => void; saved?: boolean; onToggleSave?: () => void;
}) {
  const controls = useDragControls();
  const [body, setBody] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setBody(undefined);
    (async () => {
      if (DEMO_MODE) return alive && setBody(DEMO_BODY);
      const { data } = await getSupabase().from('articles').select('full_body').eq('id', item.article_id).maybeSingle();
      if (alive) setBody((data as { full_body: string | null } | null)?.full_body ?? null);
    })().catch(() => alive && setBody(null));
    return () => { alive = false; };
  }, [open, item.article_id]);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden'; // background scroll lock
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', esc); };
  }, [open, onClose]);

  const text = body ?? item.lead ?? '';
  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center" role="dialog" aria-modal="true" aria-label={item.title} data-testid="read-sheet">
          <motion.div className="absolute inset-0 bg-black/70" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                      onClick={onClose} data-testid="sheet-backdrop" />
          <motion.div className="relative flex max-h-[88dvh] w-full max-w-[480px] flex-col border-t-2 border-signal bg-ink-2 pb-[env(safe-area-inset-bottom)]"
                      initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }} transition={{ type: 'spring', damping: 32, stiffness: 320 }}
                      drag="y" dragListener={false} dragControls={controls} dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0, bottom: 0.6 }}
                      onDragEnd={(_, i) => (i.offset.y > 120 || i.velocity.y > 600) && onClose()}>
            <div className="flex items-center justify-between px-4 pt-2" style={{ touchAction: 'none' }} onPointerDown={(e) => controls.start(e)}>
              <div className="mx-auto h-1.5 w-12 rounded-full bg-paper/30" aria-hidden />
              <button type="button" aria-label="Close" data-testid="sheet-close" onClick={onClose}
                      className="absolute right-1 top-1 grid min-h-tap min-w-tap place-items-center text-xl text-paper" onPointerDown={(e) => e.stopPropagation()}>✕</button>
            </div>
            <div className="overflow-y-auto overscroll-contain px-5 pb-6 pt-3" style={{ touchAction: 'pan-y' }} data-testid="sheet-scroll">
              <p className="font-sans text-[11px] font-bold uppercase tracking-[0.16em] text-signal">{item.publisher ?? item.publisher_domain}</p>
              <h2 className="mt-1 font-display text-2xl font-semibold leading-tight text-paper">{item.title}</h2>
              {body === undefined ? <p className="mt-4 font-sans text-sm text-paper-dim">Loading…</p> : (
                <div className="mt-4 space-y-4 font-sans text-[16px] leading-relaxed text-paper/90" data-testid="sheet-body">
                  {text.split(/\n{2,}/).map((p, i) => <p key={i}>{p}</p>)}
                  {body === null && <p className="text-paper-dim">Full text isn’t available for this story.</p>}
                </div>
              )}
              <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2">
                <a href={item.url} target="_blank" rel="noopener noreferrer"
                   className="inline-flex min-h-tap items-center border-b-2 border-signal font-sans text-sm font-bold uppercase tracking-[0.14em] text-paper">Read at source ↗</a>
                <ShareButton title={item.title} url={item.url} label="Share" testId="sheet-share" />
                {onToggleSave && (
                  <button type="button" data-testid="sheet-save" aria-pressed={!!saved} onClick={onToggleSave}
                          className={`inline-flex min-h-tap items-center gap-2 font-sans text-sm font-bold uppercase tracking-[0.14em] ${saved ? 'text-signal' : 'text-paper'}`}>
                    <BookmarkIcon filled={!!saved} size={18} />{saved ? 'Saved' : 'Save for later'}
                  </button>
                )}
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
