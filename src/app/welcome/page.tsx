'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from '@/hooks/useSession';
import { DEMO_MODE, getSupabase } from '@/lib/supabase/client';
import { CONTENT_FORMATS, FORMAT_BLURBS, FORMAT_LABELS, MIN_ONBOARDING_TOPICS, TOPIC_BLURBS, TOPIC_KEYS, TOPIC_LABELS, isTopicKey } from '@/lib/topics';

const SEEDED_AT = 0.5; // mirrors set_initial_preferences: topics at/above this were picked (or learned) earlier

export default function Welcome() {
  const session = useSession();
  const router = useRouter();
  const [topics, setTopics] = useState<Set<string>>(new Set());
  const [formats, setFormats] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { if (session === null && !DEMO_MODE) router.replace('/login'); }, [session, router]);

  // Re-entry from the menu: pre-select what the user already likes.
  useEffect(() => {
    if (DEMO_MODE || !session || typeof session !== 'object') return;
    getSupabase().from('user_profiles').select('topic_affinity').maybeSingle().then(({ data }) => {
      const aff = (data as { topic_affinity: Record<string, number> } | null)?.topic_affinity ?? {};
      setTopics(new Set(Object.entries(aff).filter(([k, v]) => isTopicKey(k) && v >= SEEDED_AT).map(([k]) => k)));
    });
  }, [session]);

  const flip = (set: Set<string>, k: string) => { const n = new Set(set); if (n.has(k)) n.delete(k); else n.add(k); return n; };

  const submit = async (skip: boolean) => {
    if (busy) return;
    setBusy(true); setError(null);
    try {
      if (!DEMO_MODE) {
        const { error: e } = await getSupabase().rpc('set_initial_preferences', {
          p_topics: skip ? [] : [...topics], p_formats: skip ? [] : [...formats],
        });
        if (e) throw e;
      }
      router.replace('/');
    } catch { setError('Couldn’t save your interests. Try again.'); setBusy(false); }
  };

  const enough = topics.size >= MIN_ONBOARDING_TOPICS;
  return (
    <main className="mx-auto flex min-h-[100dvh] max-w-[480px] flex-col px-5" data-testid="welcome">
      <header className="pt-6">
        <p className="font-sans text-[11px] font-bold uppercase tracking-[0.2em] text-signal">Welcome · 30 seconds</p>
        <h1 className="mt-3 font-display text-[2.4rem] font-bold italic leading-[1.02] tracking-tight text-paper">What do you want to read about<span className="text-signal">?</span></h1>
        <p className="mt-3 font-sans text-[15px] leading-snug text-paper-dim">Pick at least {MIN_ONBOARDING_TOPICS}. Your first cards will match them, and every swipe sharpens the rest.</p>
      </header>

      <ul className="mt-6 grid grid-cols-1 gap-2" aria-label="Topics">
        {TOPIC_KEYS.map((k) => {
          const on = topics.has(k);
          return (
            <li key={k}>
              <button type="button" data-testid={`topic-${k}`} aria-pressed={on} onClick={() => setTopics((s) => flip(s, k))}
                      className={`flex min-h-[56px] w-full items-center gap-3 border px-4 py-2 text-left transition-colors ${on ? 'border-signal bg-signal/10' : 'border-paper/20'}`}>
                <span aria-hidden className={`grid h-5 w-5 shrink-0 place-items-center border text-[13px] font-black ${on ? 'border-signal bg-signal text-ink' : 'border-paper/40 text-transparent'}`}>✓</span>
                <span className="min-w-0">
                  <span className="block font-sans text-[15px] font-bold text-paper">{TOPIC_LABELS[k]}</span>
                  <span className="block font-sans text-[12px] leading-snug text-paper-dim">{TOPIC_BLURBS[k]}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      <section className="mt-8" aria-label="Formats">
        <h2 className="font-display text-xl font-semibold italic text-paper">Favourite formats <span className="font-sans text-xs font-normal not-italic text-paper-dim">(optional)</span></h2>
        <ul className="mt-3 grid grid-cols-2 gap-2">
          {CONTENT_FORMATS.map((f) => {
            const on = formats.has(f);
            return (
              <li key={f}>
                <button type="button" data-testid={`format-${f}`} aria-pressed={on} onClick={() => setFormats((s) => flip(s, f))}
                        className={`min-h-[56px] w-full border px-3 py-2 text-left ${on ? 'border-signal bg-signal/10' : 'border-paper/20'}`}>
                  <span className="block font-sans text-[14px] font-bold text-paper">{FORMAT_LABELS[f]}</span>
                  <span className="block font-sans text-[11px] leading-tight text-paper-dim">{FORMAT_BLURBS[f]}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <div className="sticky bottom-0 mt-8 bg-ink pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
        {error && <p role="alert" data-testid="welcome-error" className="mb-2 font-sans text-sm text-signal">{error}</p>}
        <button type="button" data-testid="welcome-continue" disabled={!enough || busy} onClick={() => void submit(false)}
                className="min-h-[52px] w-full bg-signal px-5 font-sans text-sm font-extrabold uppercase tracking-[0.16em] text-ink disabled:opacity-40">
          {enough ? `Start reading · ${topics.size} topics` : `Pick ${MIN_ONBOARDING_TOPICS - topics.size} more`}
        </button>
        <button type="button" data-testid="welcome-skip" disabled={busy} onClick={() => void submit(true)}
                className="mt-1 min-h-tap w-full font-sans text-[12px] font-bold uppercase tracking-[0.16em] text-paper-dim">Skip for now</button>
      </div>
    </main>
  );
}
