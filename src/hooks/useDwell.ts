'use client';
import { useEffect, useRef } from 'react';

/**
 * Silently accumulates visible time (ms) on the current card while `active`; pauses when the page is hidden.
 * No UI and no re-render: the value is only read when the swipe is recorded (dwell feeds the reward).
 */
export function useDwell(active: boolean, resetKey: string) {
  const ms = useRef(0);

  useEffect(() => { ms.current = 0; }, [resetKey]);

  useEffect(() => {
    if (!active) return;
    let last = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      if (!document.hidden) ms.current += now - last;
      last = now;
    }, 100);
    return () => window.clearInterval(id);
  }, [active, resetKey]);

  return { dwellRef: ms };
}
