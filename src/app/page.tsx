'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { SwipeDeck } from '@/components/swipe/SwipeDeck';
import { useSession } from '@/hooks/useSession';
import { DEMO_MODE, getSupabase } from '@/lib/supabase/client';

export default function Home() {
  const session = useSession();
  const router = useRouter();
  useEffect(() => { if (session === null && !DEMO_MODE) router.replace('/login'); }, [session, router]);

  const ready = session === 'demo' || (session && typeof session === 'object');
  return (
    <main className="mx-auto flex h-[100dvh] max-w-[480px] flex-col px-2 pb-2">
      <header className="flex h-12 shrink-0 items-center justify-between px-2">
        <span className="flex items-center gap-2">
          <img src="/brand/kookaburra-mark.png" alt="" width={20} height={28} className="h-7 w-auto" />
          <span className="font-display text-xl font-bold italic tracking-tight text-paper">Kookaburra<span className="text-signal">.</span></span>
        </span>
        {ready && !DEMO_MODE && (
          <button type="button" className="min-h-tap min-w-tap font-sans text-[11px] font-bold uppercase tracking-[0.16em] text-paper-dim"
                  onClick={() => getSupabase().auth.signOut().then(() => router.replace('/login'))}>Sign out</button>
        )}
      </header>
      <div className="relative min-h-0 flex-1">{ready ? <SwipeDeck /> : <div className="grid h-full place-items-center font-display text-2xl italic text-paper-dim">Loading…</div>}</div>
    </main>
  );
}
