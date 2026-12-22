'use client';

export function BookmarkIcon({ filled, size = 22 }: { filled: boolean; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={2} strokeLinejoin="round">
      <path d="M6 3h12v18l-6-4.5L6 21V3z" />
    </svg>
  );
}

export function ActionDock({ onDislike, onRead, onLike, onSave, saved, disabled }: {
  onDislike: () => void; onRead: () => void; onLike: () => void; onSave: () => void; saved: boolean; disabled?: boolean;
}) {
  const base = 'min-h-tap min-w-tap select-none font-sans transition-transform active:scale-95 disabled:opacity-40';
  return (
    <div className="grid grid-cols-[auto_auto_1fr_auto] items-center gap-3 px-4 pb-1 pt-3" data-testid="dock">
      <button type="button" aria-label="Dislike" data-testid="btn-dislike" disabled={disabled} onClick={onDislike}
              className={`${base} grid h-14 w-14 place-items-center rounded-full border-2 border-paper/40 text-2xl text-paper`}>✕</button>
      <button type="button" aria-label={saved ? 'Remove from saved' : 'Save for later'} aria-pressed={saved} data-testid="btn-save" data-saved={saved} disabled={disabled} onClick={onSave}
              className={`${base} grid h-12 w-12 place-items-center rounded-full border-2 ${saved ? 'border-signal text-signal' : 'border-paper/30 text-paper'}`}>
        <BookmarkIcon filled={saved} />
      </button>
      <button type="button" aria-label="Read full article" data-testid="btn-read" disabled={disabled} onClick={onRead}
              className={`${base} h-12 border border-paper/30 px-3 text-sm font-bold uppercase tracking-[0.14em] text-paper`}>Read Full ↗</button>
      <button type="button" aria-label="Like" data-testid="btn-like" disabled={disabled} onClick={onLike}
              className={`${base} grid h-14 w-14 place-items-center rounded-full bg-signal text-2xl text-ink`}>♥</button>
    </div>
  );
}
