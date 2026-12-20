'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from '@/hooks/useSession';
import { getSupabase } from '@/lib/supabase/client';

export default function Login() {
  const session = useSession();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (session && typeof session === 'object') router.replace('/'); }, [session, router]);

  const redirectTo = typeof window !== 'undefined' ? `${window.location.origin}/auth/callback` : undefined;

  async function magic(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return setError('Enter a valid email address.');
    setState('sending');
    const { error } = await getSupabase().auth.signInWithOtp({ email, options: { emailRedirectTo: redirectTo } });
    if (error) { setState('idle'); setError(error.message); } else setState('sent');
  }
  async function google() {
    setError(null);
    const { error } = await getSupabase().auth.signInWithOAuth({ provider: 'google', options: { redirectTo } });
    if (error) setError(error.message);
  }

  return (
    <main className="mx-auto flex min-h-[100dvh] max-w-[480px] flex-col justify-between px-6 py-10">
      <div>
        <img src="/brand/kookaburra-mark.png" alt="" width={52} height={72} className="h-[72px] w-auto" />
        <p className="mt-6 font-sans text-[11px] font-bold uppercase tracking-[0.2em] text-signal">AI &amp; Tech · Daily</p>
        <h1 className="mt-4 font-display text-6xl font-bold italic leading-[0.95] tracking-tight text-paper">Kookaburra<span className="text-signal">.</span></h1>
        <p className="mt-5 max-w-[22ch] font-display text-2xl leading-snug text-paper/90">The AI news that matters to <em>you</em>, one swipe at a time.</p>
      </div>
      <div className="space-y-4">
        <button type="button" onClick={google} className="min-h-tap w-full bg-signal font-sans text-sm font-extrabold uppercase tracking-[0.16em] text-ink">Continue with Google</button>
        {state !== 'sent' && <p className="text-center font-sans text-[11px] font-bold uppercase tracking-[0.2em] text-paper-faint">or</p>}
        {state === 'sent' ? (
          <p data-testid="check-email" className="border-l-4 border-signal pl-4 font-sans text-lg text-paper">Check your email — we sent a sign-in link to <b>{email}</b>.</p>
        ) : (
          <form onSubmit={magic} className="space-y-3" noValidate>
            <label htmlFor="email" className="block font-sans text-[11px] font-bold uppercase tracking-[0.16em] text-paper-dim">Email</label>
            <input id="email" type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@work.com"
                   className="min-h-tap w-full border-b-2 border-paper/40 bg-transparent py-2 font-sans text-xl text-paper outline-none placeholder:text-paper-faint focus:border-signal" />
            <button type="submit" disabled={state === 'sending'} className="min-h-tap w-full border border-paper/40 font-sans text-sm font-bold uppercase tracking-[0.16em] text-paper disabled:opacity-50">
              {state === 'sending' ? 'Sending…' : 'Email me a link'}
            </button>
          </form>
        )}
        {error && <p role="alert" data-testid="login-error" className="font-sans text-sm text-signal">{error}</p>}
      </div>
    </main>
  );
}
