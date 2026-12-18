'use client';
import { useEffect, useRef, useState } from 'react';

export const DWELL_RING_MS = 15000;

/** Accumulates visible time while `active`. Pauses when the page is hidden. */
export function useDwell(active: boolean, resetKey: string) {
  const ms = useRef(0);
  const [display, setDisplay] = useState(0);

  useEffect(() => { ms.current = 0; setDisplay(0); }, [resetKey]);

  useEffect(() => {
    if (!active) return;
    let last = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      if (!document.hidden) ms.current += now - last;
      last = now;
      setDisplay(Math.min(ms.current, DWELL_RING_MS));
    }, 100);
    return () => window.clearInterval(id);
  }, [active, resetKey]);

  return { dwellRef: ms, ringMs: display };
}
