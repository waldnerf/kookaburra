'use client';
import { motion } from 'framer-motion';

export function HeartBurst({ x, y }: { x: number; y: number }) {
  return (
    <div aria-hidden data-testid="heart-burst" className="pointer-events-none absolute z-30" style={{ left: x, top: y }}>
      <motion.span initial={{ scale: 0.3, opacity: 1, y: 0 }} animate={{ scale: 1.6, opacity: 0, y: -60 }} transition={{ duration: 0.6, ease: 'easeOut' }}
                   className="absolute -left-8 -top-8 block text-6xl leading-none text-signal">♥</motion.span>
      {[-1, 0, 1].map((d) => (
        <motion.span key={d} initial={{ scale: 0.2, opacity: 1, x: 0, y: 0 }} animate={{ scale: 0.8, opacity: 0, x: d * 46, y: -80 - Math.abs(d) * 10 }}
                     transition={{ duration: 0.7, ease: 'easeOut', delay: 0.04 }} className="absolute -left-3 -top-3 block text-2xl leading-none text-paper">♥</motion.span>
      ))}
    </div>
  );
}
