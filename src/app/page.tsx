'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { BookmarkIcon } from '@/components/swipe/ActionDock';
import { SwipeDeck } from '@/components/swipe/SwipeDeck';
import { useProfile } from '@/hooks/useProfile';
import { useSession } from '@/hooks/useSession';
import { DEMO_MODE, getSupabase } from '@/lib/supabase/client';

export default function Home() {
  const session = useSession();
  const router = useRouter();
  const [menu, setMenu] = useState(false);
  const signedIn = session === 'demo' || (!!session && typeof session === 'object');
  const profile = useProfile(signedIn);

  useEffect(() => { if (session === null && !DEMO_MODE) router.replace('/login'); }, [session, router]);
  // Hot start: first sign-in goes through the interests picker before any deck loads.
  useEffect(() => { if (signedIn && !DEMO_MODE && !profile.loading && !profile.onboarded) router.replace('/welcome'); }, [signedIn, profile, router]);

  const ready = signedIn && (DEMO_MODE || (!profile.loading && profile.onboarded));
  return (
    <main className="mx-auto flex h-[100dvh] max-w-[480px] flex-col px-2 pb-2">
      <header className="relative flex h-12 shrink-0 items-center justify-between px-2">
        <span className="flex items-center gap-2">
          <img src="/brand/kookaburra-mark.png" alt="" width={20} height={28} className="h-7 w-auto" />
          <span className="font-display text-xl font-bold italic tracking-tight text-paper">Kookaburra<span className="text-signal">.</span></span>
        </span>
        {signedIn && (
          <nav className="flex items-center">
            <Link href="/saved" data-testid="nav-saved" className="flex min-h-tap min-w-tap items-center justify-center gap-1.5 font-sans text-[11px] font-bold uppercase tracking-[0.16em] text-paper-dim">
              <BookmarkIcon filled={false} size={16} />Saved
            </Link>
            <button type="button" data-testid="nav-menu" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((m) => !m)}
                    className="min-h-tap min-w-tap font-sans text-[11px] font-bold uppercase tracking-[0.16em] text-paper-dim">Menu</button>
          </nav>
        )}
        {menu && (
          <div role="menu" data-testid="menu" className="absolute right-2 top-11 z-30 min-w-[168px] border border-paper/20 bg-ink-2 py-1 shadow-xl">
            <Link role="menuitem" href="/welcome" className="flex min-h-tap items-center px-4 font-sans text-sm text-paper">Interests</Link>
            {profile.isAdmin && <Link role="menuitem" href="/admin" data-testid="nav-admin" className="flex min-h-tap items-center px-4 font-sans text-sm text-paper">Admin</Link>}
            {!DEMO_MODE && (
              <button role="menuitem" type="button" className="flex min-h-tap w-full items-center px-4 text-left font-sans text-sm text-paper-dim"
                      onClick={() => getSupabase().auth.signOut().then(() => router.replace('/login'))}>Sign out</button>
            )}
          </div>
        )}
      </header>
      <div className="relative min-h-0 flex-1">{ready ? <SwipeDeck /> : <div className="grid h-full place-items-center font-display text-2xl italic text-paper-dim">Loading…</div>}</div>
    </main>
  );
}
