'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { AffinityBars, FormatBars, Kpi, Panel, PreferenceEvolution } from '@/components/admin/charts';
import { useSession } from '@/hooks/useSession';
import { NotAdminError, adminHistory, adminSwipes, adminUser } from '@/lib/adminApi';
import { relativeAge } from '@/lib/format';
import { DEMO_MODE } from '@/lib/supabase/client';
import type { AdminSnapshot, AdminSwipe, AdminUserDetail } from '@/lib/types';

export default function AdminUser() {
  const { id } = useParams<{ id: string }>();
  const session = useSession();
  const router = useRouter();
  const [u, setU] = useState<AdminUserDetail | null>(null);
  const [hist, setHist] = useState<AdminSnapshot[]>([]);
  const [swipes, setSwipes] = useState<AdminSwipe[]>([]);
  const [state, setState] = useState<'loading' | 'ok' | 'denied' | 'error'>('loading');

  useEffect(() => { if (session === null && !DEMO_MODE) router.replace('/login'); }, [session, router]);
  useEffect(() => {
    if (!id || (!DEMO_MODE && (!session || typeof session !== 'object'))) return;
    Promise.all([adminUser(id), adminHistory(id), adminSwipes(id)])
      .then(([d, h, s]) => { setU(d); setHist(h); setSwipes(s); setState('ok'); })
      .catch((e) => setState(e instanceof NotAdminError ? 'denied' : 'error'));
  }, [id, session]);

  return (
    <main className="mx-auto min-h-[100dvh] max-w-5xl px-5 pb-16" data-testid="admin-user">
      <header className="flex items-center justify-between pt-4">
        <Link href="/admin" className="flex min-h-tap items-center font-sans text-[11px] font-bold uppercase tracking-[0.16em] text-paper-dim">← All users</Link>
        <img src="/brand/kookaburra-mark.png" alt="" width={20} height={28} className="h-7 w-auto" />
      </header>
      {state === 'loading' && <p className="mt-16 font-display text-3xl italic text-paper-dim">Loading…</p>}
      {state === 'denied' && <p data-testid="admin-denied" className="mt-16 font-display text-3xl italic text-paper">Not authorised.</p>}
      {state === 'error' && <p className="mt-16 font-display text-3xl italic text-paper">Couldn’t load this user.</p>}
      {state === 'ok' && u && (
        <div className="mt-2 space-y-6">
          <div>
            <h1 className="break-all font-display text-3xl font-bold italic leading-tight text-paper">{u.email ?? u.user_id}</h1>
            <p className="mt-1 font-sans text-sm text-paper-dim">
              Joined {new Date(u.created_at).toLocaleDateString()} · {u.onboarded_at ? `hot start ${new Date(u.onboarded_at).toLocaleDateString()}` : 'no hot start'} · {u.last_swipe_at ? `last swipe ${relativeAge(u.last_swipe_at)} ago` : 'no swipes yet'}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Kpi label="Swipes" value={u.swipe_count} />
            <Kpi label="Like rate" value={u.swipe_count ? `${Math.round((u.likes / u.swipe_count) * 100)}%` : '–'} sub={`${u.likes} likes · ${u.dislikes} dislikes`} />
            <Kpi label="Saved" value={u.saves} />
            <Kpi label="Topics learned" value={Object.values(u.topic_affinity).filter((v) => Math.abs(v) > 0).length} sub="of 15" />
          </div>
          <Panel title="How their taste evolved" note="Topic affinity u_k after each swipe (−1 dislike … +1 love). Click a topic in the legend to hide it.">
            <PreferenceEvolution history={hist} />
          </Panel>
          <div className="grid gap-6 md:grid-cols-2">
            <Panel title="Current preference vector" note="Affinity per topic."><AffinityBars vector={u.topic_affinity} /></Panel>
            <Panel title="Format multipliers" note="1.00 = neutral (range 0.6–1.4)."><FormatBars vector={u.format_affinity} /></Panel>
          </div>
          <Panel title="Recent swipes">
            <ul className="divide-y divide-paper/10 font-sans text-sm" data-testid="recent-swipes">
              {swipes.map((s, i) => (
                <li key={i} className="grid grid-cols-[3.5rem_1fr_auto] items-baseline gap-3 py-2">
                  <span className={`font-bold uppercase tracking-wider text-[11px] ${s.action === 'like' ? 'text-signal' : 'text-paper-dim'}`}>{s.action}</span>
                  <span className="min-w-0 truncate text-paper">{s.title}<span className="text-paper-dim"> · {s.publisher}</span></span>
                  <span className="text-right text-xs tabular-nums text-paper-dim">{(s.dwell_ms / 1000).toFixed(1)}s{s.opened_full ? ' · read' : ''} · {relativeAge(s.created_at)}</span>
                </li>
              ))}
              {!swipes.length && <li className="py-3 text-paper-dim">No swipes yet.</li>}
            </ul>
          </Panel>
        </div>
      )}
    </main>
  );
}
