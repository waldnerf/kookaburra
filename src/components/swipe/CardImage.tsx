'use client';
import { useState } from 'react';
import { topicGradient } from '@/lib/gradient';

export function CardImage({ id, src, weights, alt }: { id: string; src: string | null; weights: Record<string, number>; alt: string }) {
  const [failed, setFailed] = useState(false);
  const showImg = !!src && !failed;
  return (
    <div className="relative h-full w-full overflow-hidden bg-ink-3" style={showImg ? undefined : { backgroundImage: topicGradient(weights, id) }}
         data-testid={showImg ? 'card-image' : 'card-gradient'}>
      {showImg && <img src={src!} alt={alt} loading="lazy" draggable={false} onError={() => setFailed(true)} className="h-full w-full object-cover" />}
      {!showImg && <div aria-hidden className="absolute inset-0 opacity-[0.12] mix-blend-overlay" style={{ backgroundImage: 'repeating-linear-gradient(0deg,#fff 0 1px,transparent 1px 4px)' }} />}
    </div>
  );
}
