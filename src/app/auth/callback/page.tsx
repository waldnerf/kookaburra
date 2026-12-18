'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from '@/hooks/useSession';

// supabase-js (detectSessionInUrl + PKCE) exchanges the ?code= automatically; we just wait for the session.
export default function Callback() {
  const session = useSession();
  const router = useRouter();
  useEffect(() => {
    if (session && typeof session === 'object') router.replace('/');
    else if (session === null) { const t = setTimeout(() => router.replace('/login'), 4000); return () => clearTimeout(t); }
  }, [session, router]);
  return <main className="grid min-h-[100dvh] place-items-center font-display text-2xl italic text-paper-dim">Signing you in…</main>;
}
