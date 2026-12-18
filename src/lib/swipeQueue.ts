import { DEMO_MODE, getSupabase } from './supabase/client';
import type { SwipePayload } from './types';

// Client -> record_swipe_and_update_profile RPC only. Never n8n, never a service-role key.
const KEY = 'kb:swipe-queue:v1';
let flushing = false;

const load = (): SwipePayload[] => {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; }
};
const save = (q: SwipePayload[]) => { try { localStorage.setItem(KEY, JSON.stringify(q)); } catch { /* quota */ } };

export const demoLog: SwipePayload[] = [];
if (typeof window !== 'undefined') (window as unknown as { __kbSwipes?: SwipePayload[] }).__kbSwipes = demoLog;

/** Outcome: 'ok' (incl. duplicate), 'drop' (article gone / bad input), 'retry' (transient). */
async function send(p: SwipePayload): Promise<'ok' | 'drop' | 'retry'> {
  if (DEMO_MODE) { demoLog.push(p); return 'ok'; }
  try {
    const { error } = await getSupabase().rpc('record_swipe_and_update_profile', {
      p_article_id: p.article_id, p_action: p.action, p_dwell_ms: Math.round(p.dwell_ms), p_opened_full: p.opened_full,
    });
    if (!error) return 'ok'; // {duplicate:true} also arrives as success
    if (error.code === 'P0002' || error.code === '22023') return 'drop'; // not found/ready, invalid action
    if (error.code === '28000') return 'retry'; // not authenticated yet (session refresh)
    return 'retry';
  } catch { return 'retry'; }
}

export async function flushSwipes(): Promise<void> {
  if (flushing) return;
  flushing = true;
  try {
    let q = load();
    for (let attempt = 0; q.length && attempt < 4; attempt++) {
      const next: SwipePayload[] = [];
      for (const p of q) if ((await send(p)) === 'retry') next.push(p);
      q = next; save(q);
      if (!q.length) break;
      await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
    }
  } finally { flushing = false; }
}

export function recordSwipe(p: SwipePayload): void {
  const q = load();
  if (!q.some((x) => x.article_id === p.article_id)) q.push(p); // at-most-one per article client side
  save(q);
  void flushSwipes();
}

if (typeof window !== 'undefined') window.addEventListener('online', () => void flushSwipes());
