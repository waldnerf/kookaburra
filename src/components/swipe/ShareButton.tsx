'use client';
import { useEffect, useState } from 'react';
import { shareArticle, type ShareResult } from '@/lib/share';

export function ShareIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 15V3" /><path d="M7.5 7.5 12 3l4.5 4.5" /><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />
    </svg>
  );
}

export function ShareButton({ title, url, label, className = '', testId = 'btn-share' }: {
  title: string; url: string; label?: string; className?: string; testId?: string;
}) {
  const [res, setRes] = useState<ShareResult | null>(null);
  useEffect(() => {
    if (!res || res === 'cancelled') return;
    const t = window.setTimeout(() => setRes(null), 1800);
    return () => window.clearTimeout(t);
  }, [res]);
  const msg = res === 'copied' ? 'Link copied' : res === 'failed' ? 'Couldn’t share' : null;
  return (
    <span className="relative inline-flex">
      <button type="button" aria-label="Share article" data-testid={testId} onClick={() => void shareArticle({ title, url }).then(setRes)}
              className={`grid min-h-tap min-w-tap select-none place-items-center text-paper transition-transform active:scale-95 ${label ? 'inline-flex items-center gap-2 font-sans text-sm font-bold uppercase tracking-[0.14em]' : ''} ${className}`}>
        <ShareIcon size={label ? 18 : 20} />{label}
      </button>
      {msg && <span role="status" data-testid="share-toast" className="pointer-events-none absolute right-0 top-full z-10 whitespace-nowrap bg-paper px-2 py-1 font-sans text-[11px] font-bold text-ink">{msg}</span>}
    </span>
  );
}
