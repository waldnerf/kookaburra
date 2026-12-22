'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ActivityBars, DailyLines, HBars, Kpi, Legend, Panel } from '@/components/admin/charts';
import { useSession } from '@/hooks/useSession';
import { NotAdminError, adminDaily, adminOverview, adminUsers } from '@/lib/adminApi';
import { relativeAge } from '@/lib/format';
import { DEMO_MODE } from '@/lib/supabase/client';
import { FORMAT_LABELS, TOPIC_LABELS, isTopicKey, type ContentFormat } from '@/lib/topics';
import type { AdminDay, AdminOverview, AdminUserRow } from '@/lib/types';

const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : '–');
const label = (k: string) => (isTopicKey(k) ? TOPIC_LABELS[k] : FORMAT_LABELS[k as ContentFormat] ?? k);

export default function Admin() {
  const session = useSession();
  const router = useRouter();
  const [tab, setTab] = useState<'overview' | 'users'>('overview');
  const [ov, setOv] = useState<AdminOverview | null>(null);
  const [days, setDays] = useState<AdminDay[]>([]);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [state, setState] = useState<'loading' | 'ok' | 'denied' | 'error'>('loading');

  useEffect(() => { if (session === null && !DEMO_MODE) router.replace('/login'); }, [session, router]);
  useEffect(() => {
    if (!DEMO_MODE && (!session || typeof session !== 'object')) return;
    Promise.all([adminOverview(), adminDaily(14), adminUsers()])
      .then(([o, d, u]) => { setOv(o); setDays(d); setUsers(u); setState('ok'); })
      .catch((e) => setState(e instanceof NotAdminError ? 'denied' : 'error'));
  }, [session]);

  return (
    <main className="mx-auto min-h-[100dvh] max-w-5xl px-5 pb-16" data-testid="admin">
      <header className="flex items-center justify-between pt-4">
        <span className="flex items-center gap-2">
          <img src="/brand/kookaburra-mark.png" alt="" width={20} height={28} className="h-7 w-auto" />
          <span className="font-display text-xl font-bold italic text-paper">Kookaburra<span className="text-signal">.</span> <span className="font-sans text-[11px] font-bold not-italic uppercase tracking-[0.2em] text-paper-dim">Admin</span></span>
        </span>
        <Link href="/" className="flex min-h-tap items-center font-sans text-[11px] font-bold uppercase tracking-[0.16em] text-paper-dim">← App</Link>
      </header>

      {state === 'loading' && <p className="mt-16 font-display text-3xl italic text-paper-dim">Loading…</p>}
      {state === 'denied' && <p data-testid="admin-denied" className="mt-16 font-display text-3xl italic text-paper">Not authorised.<span className="mt-2 block font-sans text-sm not-italic text-paper-dim">This page is for the Kookaburra owner.</span></p>}
      {state === 'error' && <p className="mt-16 font-display text-3xl italic text-paper">Couldn’t load the dashboard.</p>}

      {state === 'ok' && ov && (
        <>
          <nav className="mt-4 flex gap-1 border-b border-paper/15" role="tablist">
            {(['overview', 'users'] as const).map((t) => (
              <button key={t} type="button" role="tab" aria-selected={tab === t} data-testid={`tab-${t}`} onClick={() => setTab(t)}
                      className={`min-h-tap px-4 font-sans text-[12px] font-bold uppercase tracking-[0.16em] ${tab === t ? 'border-b-2 border-signal text-paper' : 'text-paper-dim'}`}>{t === 'overview' ? 'Overview' : `Users · ${users.length}`}</button>
            ))}
          </nav>

          {tab === 'overview' && (
            <div className="mt-6 space-y-6" data-testid="overview">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <Kpi label="Users" value={ov.users_total} sub={`+${ov.users_new_7d} this week`} testId="kpi-users" />
                <Kpi label="Active" value={ov.active_24h} sub={`${ov.active_7d} in 7 days`} testId="kpi-active" />
                <Kpi label="Swipes" value={ov.swipes_total} sub={`${ov.swipes_24h} in 24 h`} testId="kpi-swipes" />
                <Kpi label="Like rate" value={pct(ov.likes_total, ov.swipes_total)} sub={`${ov.likes_total} likes`} testId="kpi-likes" />
                <Kpi label="Saves" value={ov.saves_total} sub={`${(ov.swipes_total ? (ov.saves_total / ov.swipes_total) * 100 : 0).toFixed(1)}% of swipes`} />
                <Kpi label="Onboarded" value={pct(ov.onboarded, ov.profiles_total)} sub={`${ov.onboarded} of ${ov.profiles_total}`} />
                <Kpi label="Swipes / user" value={ov.users_total ? (ov.swipes_total / ov.users_total).toFixed(1) : '–'} />
                <Kpi label="Ready articles" value={ov.articles.ready ?? 0} sub={`${ov.ready_24h} new in 24 h`} />
              </div>

              <Panel title="Swipes per day" note="Last 14 days (UTC). Accent = likes, grey = dislikes.">
                <ActivityBars days={days} />
                <Legend items={[{ name: 'Likes', color: '#FF7F3E' }, { name: 'Dislikes', color: '#8C877B' }]} />
              </Panel>
              <Panel title="Users, signups and saves per day"><DailyLines days={days} /></Panel>

              <div className="grid gap-6 md:grid-cols-2">
                <Panel title="Pipeline health" note="From the articles table.">
                  <dl className="grid grid-cols-2 gap-y-2 font-sans text-sm">
                    <dt className="text-paper-dim">Ready</dt><dd className="text-right tabular-nums text-paper">{ov.articles.ready ?? 0}</dd>
                    <dt className="text-paper-dim">Pending scoring</dt><dd className="text-right tabular-nums text-paper">{ov.articles.pending_scoring ?? 0}</dd>
                    <dt className="text-paper-dim">Failed</dt><dd className="text-right tabular-nums text-paper">{ov.articles.failed ?? 0}</dd>
                    <dt className="text-paper-dim">Median ingest → ready (7 d)</dt><dd className="text-right tabular-nums text-paper">{ov.median_ready_minutes != null ? `${ov.median_ready_minutes} min` : '–'}</dd>
                    <dt className="text-paper-dim">Newest article</dt><dd className="text-right tabular-nums text-paper">{ov.newest_article_minutes != null ? `${ov.newest_article_minutes} min ago` : '–'}</dd>
                  </dl>
                </Panel>
                <Panel title="Ready articles by format"><HBars data={ov.by_format} labels={label} /></Panel>
                <Panel title="Ready articles by topic" note="Last 72 h; an article counts once per topic."><HBars data={ov.by_topic} labels={label} /></Panel>
                <Panel title="Ready articles by publisher"><HBars data={ov.by_publisher} /></Panel>
              </div>
            </div>
          )}

          {tab === 'users' && (
            <div className="mt-6 overflow-x-auto" data-testid="users">
              <table className="w-full min-w-[720px] border-collapse text-left font-sans text-sm">
                <thead>
                  <tr className="border-b border-paper/25 text-[11px] uppercase tracking-[0.12em] text-paper-dim">
                    <th className="py-2 pr-3 font-bold">User</th><th className="pr-3 font-bold">Joined</th><th className="pr-3 font-bold">Last swipe</th>
                    <th className="pr-3 text-right font-bold">Swipes</th><th className="pr-3 text-right font-bold">Like rate</th><th className="pr-3 text-right font-bold">Saves</th><th className="font-bold">Top topics</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.user_id} data-testid="user-row" className="border-b border-paper/10">
                      <td className="py-2.5 pr-3">
                        <Link href={`/admin/users/${u.user_id}`} className="font-bold text-paper underline decoration-signal underline-offset-4">{u.email ?? u.user_id.slice(0, 8)}</Link>
                        {!u.onboarded && <span className="ml-2 text-[10px] font-bold uppercase tracking-wider text-paper-faint">no hot start</span>}
                      </td>
                      <td className="pr-3 text-paper-dim">{new Date(u.created_at).toLocaleDateString()}</td>
                      <td className="pr-3 text-paper-dim">{u.last_swipe_at ? `${relativeAge(u.last_swipe_at)} ago` : '–'}</td>
                      <td className="pr-3 text-right tabular-nums text-paper">{u.swipe_count}</td>
                      <td className="pr-3 text-right tabular-nums text-paper">{pct(u.likes, u.swipe_count)}</td>
                      <td className="pr-3 text-right tabular-nums text-paper">{u.saves}</td>
                      <td className="text-paper-dim">{u.top_topics.map(label).join(', ') || '–'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!users.length && <p className="mt-6 font-sans text-paper-dim">No users yet.</p>}
            </div>
          )}
        </>
      )}
    </main>
  );
}
