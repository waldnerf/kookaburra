'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from '@/hooks/useSession';
import { getSupabase } from '@/lib/supabase/client';

export default function Login() {
  const session = useSession();
  const router = useRouter();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => { if (session && typeof session === 'object') router.replace('/'); }, [session, router]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null); setNotice(null);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return setError('Enter a valid email address.');
    if (password.length < 8) return setError('Use a password of at least 8 characters.');
    setBusy(true);
    const sb = getSupabase();
    if (mode === 'signin') {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      setBusy(false);
      if (error) setError(error.message);
      return; // useSession picks up the new session and redirects
    }
    const { data, error } = await sb.auth.signUp({ email, password });
    setBusy(false);
    if (error) return setError(error.message);
    if (!data.session) setNotice('Account created. Confirm your email, then sign in.'); // only when "Confirm email" is on in Supabase
  }

  return (
    <main className="mx-auto flex min-h-[100dvh] max-w-[480px] flex-col justify-between px-6 py-10">
      <div>
        <img src="/brand/kookaburra-mark.png" alt="" width={52} height={72} className="h-[72px] w-auto" />
        <p className="mt-6 font-sans text-[11px] font-bold uppercase tracking-[0.2em] text-signal">AI &amp; Tech · Daily</p>
        <h1 className="mt-4 font-display text-[3.2rem] font-bold italic leading-[0.95] tracking-tight text-paper">Kookaburra<span className="text-signal">.</span></h1>
        <p className="mt-5 max-w-[22ch] font-display text-2xl leading-snug text-paper/90">The AI news that matters to <em>you</em>, one swipe at a time.</p>
      </div>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div>
          <label htmlFor="email" className="block font-sans text-[11px] font-bold uppercase tracking-[0.16em] text-paper-dim">Email</label>
          <input id="email" type="email" inputMode="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@work.com"
                 className="min-h-tap w-full border-b-2 border-paper/40 bg-transparent py-2 font-sans text-xl text-paper outline-none placeholder:text-paper-faint focus:border-signal" />
        </div>
        <div>
          <label htmlFor="password" className="block font-sans text-[11px] font-bold uppercase tracking-[0.16em] text-paper-dim">Password</label>
          <input id="password" type="password" autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters"
                 className="min-h-tap w-full border-b-2 border-paper/40 bg-transparent py-2 font-sans text-xl text-paper outline-none placeholder:text-paper-faint focus:border-signal" />
        </div>
        <button type="submit" disabled={busy} className="min-h-tap w-full bg-signal font-sans text-sm font-extrabold uppercase tracking-[0.16em] text-ink disabled:opacity-50">
          {busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : 'Create account'}
        </button>
        <button type="button" onClick={() => { setMode(mode === 'signin' ? 'signup' : 'signin'); setError(null); setNotice(null); }}
                className="min-h-tap w-full border border-paper/40 font-sans text-sm font-bold uppercase tracking-[0.16em] text-paper">
          {mode === 'signin' ? 'New here? Create an account' : 'Have an account? Sign in'}
        </button>
        {notice && <p data-testid="check-email" className="border-l-4 border-signal pl-4 font-sans text-base text-paper">{notice}</p>}
        {error && <p role="alert" data-testid="login-error" className="font-sans text-sm text-signal">{error}</p>}
      </form>
    </main>
  );
}
