'use client';
import { useRef, useState } from 'react';
import { motion, useMotionValue, useReducedMotion, useTransform, type PanInfo } from 'framer-motion';
import { excerpt, relativeAge } from '@/lib/format';
import { FORMAT_LABELS } from '@/lib/topics';
import type { DeckItem, SwipeAction } from '@/lib/types';
import { ActionDock } from './ActionDock';
import { CardImage } from './CardImage';
import { HeartBurst } from './HeartBurst';
import { ShareButton } from './ShareButton';
import { TopicChips } from './TopicChips';

const COMMIT_FRACTION = 0.25; // of card width (OQ-9)
const COMMIT_VELOCITY = 500;  // px/s
const DOUBLE_TAP_MS = 300;

export interface SwipeCardProps {
  item: DeckItem;
  saved: boolean;
  onToggleSave: () => void;
  locked: boolean;            // Read Full sheet open: gestures disabled
  exitDir: number;            // -1 | 1 for AnimatePresence custom
  onDecide: (a: SwipeAction, via: 'swipe' | 'tap' | 'button') => void;
  onRead: () => void;
}

export function SwipeCard({ item, saved, onToggleSave, locked, exitDir, onDecide, onRead }: SwipeCardProps) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const x = useMotionValue(0);
  const rotate = useTransform(x, [-200, 0, 200], reduce ? [0, 0, 0] : [-8, 0, 8]);
  const likeOpacity = useTransform(x, [20, 120], [0, 1]);
  const nopeOpacity = useTransform(x, [-120, -20], [1, 0]);
  const [burst, setBurst] = useState<{ x: number; y: number; k: number } | null>(null);
  const decided = useRef(false);
  const likePending = useRef(false); // a double-tap like is animating toward commit
  const down = useRef<{ t: number; x: number; y: number } | null>(null);
  const lastTap = useRef<{ t: number; x: number; y: number } | null>(null);

  const decide = (a: SwipeAction, via: 'swipe' | 'tap' | 'button') => {
    if (decided.current) return; // exactly once per card
    decided.current = true;
    onDecide(a, via);
  };

  const onDragEnd = (_: PointerEvent | MouseEvent | TouchEvent, info: PanInfo) => {
    const w = ref.current?.offsetWidth ?? 360;
    const passed = Math.abs(info.offset.x) > w * COMMIT_FRACTION || Math.abs(info.velocity.x) > COMMIT_VELOCITY;
    if (passed && info.offset.x !== 0) decide(info.offset.x > 0 ? 'like' : 'dislike', 'swipe');
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button,a')) { down.current = null; return; }
    down.current = { t: performance.now(), x: e.clientX, y: e.clientY };
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = down.current; down.current = null;
    if (!d || locked || decided.current || likePending.current) return;
    const now = performance.now();
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 10 || now - d.t > 250) return; // not a tap
    const prev = lastTap.current;
    if (prev && now - prev.t < DOUBLE_TAP_MS && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 40) {
      lastTap.current = null;
      likePending.current = true;
      const r = ref.current!.getBoundingClientRect();
      setBurst({ x: e.clientX - r.left, y: e.clientY - r.top, k: now });
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate(30);
      window.setTimeout(() => decide('like', 'tap'), reduce ? 80 : 420);
    } else lastTap.current = { t: now, x: e.clientX, y: e.clientY };
  };

  const fmt = item.content_format ? FORMAT_LABELS[item.content_format] : null;
  const pub = item.publisher ?? item.publisher_domain ?? 'Source';

  return (
    <motion.div
      ref={ref} data-testid="card" data-article-id={item.article_id} data-slot={item.slot_kind}
      className="absolute inset-0 flex touch-pan-y select-none flex-col overflow-hidden border border-paper/15 bg-ink-2 shadow-[0_18px_40px_-12px_rgba(0,0,0,0.8)]"
      style={{ x, rotate, touchAction: 'pan-y' }}
      drag={locked ? false : 'x'} dragSnapToOrigin dragElastic={0.9} dragMomentum={false} onDragEnd={onDragEnd}
      onPointerDown={onPointerDown} onPointerUp={onPointerUp}
      initial={{ scale: 0.97, opacity: 0.6 }} animate={{ scale: 1, opacity: 1 }}
      custom={exitDir} variants={{ exit: (d: number) => ({ x: d * 520, rotate: reduce ? 0 : d * 16, opacity: 0, transition: { duration: reduce ? 0.12 : 0.28, ease: 'easeIn' } }) }}
      exit="exit"
    >
      <header className="flex items-center gap-2 px-4 pb-2 pt-3">
        {item.favicon_url ? <img src={item.favicon_url} alt="" width={24} height={24} draggable={false} className="h-6 w-6 shrink-0 bg-paper/10" />
          : <span aria-hidden className="grid h-6 w-6 shrink-0 place-items-center bg-paper font-display text-sm font-bold text-ink">{pub.slice(0, 1).toUpperCase()}</span>}
        <div className="min-w-0 flex-1 font-sans">
          <p className="truncate text-[13px] font-bold leading-none text-paper" data-testid="publisher">{pub}</p>
          <p className="mt-1 flex items-center gap-2 text-[11px] leading-none text-paper-dim">
            <span data-testid="age">{relativeAge(item.published_at)}</span>
            {fmt && <span data-testid="format-pill" className="border border-signal/70 px-1.5 py-[3px] font-bold uppercase tracking-[0.12em] text-signal">{fmt}</span>}
          </p>
        </div>
        <ShareButton title={item.title} url={item.url} className="-mr-2 rounded-full border border-paper/20" />
      </header>

      <div className="relative mx-4 min-h-0 flex-[1.05]">
        <CardImage id={item.article_id} src={item.image_url} weights={item.topic_weights} alt="" />
        {item.slot_kind === 'explore' && (
          <span data-testid="explore-flag" className="absolute left-0 top-3 bg-signal px-2 py-1 font-sans text-[10px] font-extrabold uppercase tracking-[0.16em] text-ink">New territory</span>
        )}
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden px-4 pt-4">
        <h1 data-testid="headline" className="line-clamp-4 font-display text-[27px] font-bold leading-[1.06] tracking-tight text-paper">{item.title}</h1>
        <p data-testid="lead" className="line-clamp-4 font-sans text-[15px] leading-snug text-paper-dim">{excerpt(item.lead)}</p>
        <div className="mt-auto pb-1"><TopicChips weights={item.topic_weights} /></div>
      </div>

      <ActionDock disabled={locked} saved={saved} onSave={onToggleSave} onDislike={() => decide('dislike', 'button')} onRead={onRead} onLike={() => decide('like', 'button')} />

      <motion.span aria-hidden style={{ opacity: likeOpacity }} className="pointer-events-none absolute left-5 top-24 -rotate-12 border-4 border-signal px-3 py-1 font-display text-3xl font-black uppercase tracking-wider text-signal">Like</motion.span>
      <motion.span aria-hidden style={{ opacity: nopeOpacity }} className="pointer-events-none absolute right-5 top-24 rotate-12 border-4 border-paper px-3 py-1 font-display text-3xl font-black uppercase tracking-wider text-paper">Pass</motion.span>
      {burst && <HeartBurst key={burst.k} x={burst.x} y={burst.y} />}
    </motion.div>
  );
}
