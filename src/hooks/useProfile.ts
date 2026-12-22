'use client';
import { useEffect, useState } from 'react';
import { DEMO_MODE, getSupabase } from '@/lib/supabase/client';

export interface ProfileState {
  loading: boolean;
  onboarded: boolean;
  isAdmin: boolean;
}

/** Own profile flags: has the user done the hot-start picker, and are they an admin. */
export function useProfile(enabled: boolean): ProfileState {
  const [state, setState] = useState<ProfileState>({ loading: true, onboarded: DEMO_MODE, isAdmin: DEMO_MODE });
  useEffect(() => {
    if (DEMO_MODE || !enabled) return;
    let alive = true;
    (async () => {
      const sb = getSupabase();
      const [{ data: prof }, { data: admin }] = await Promise.all([
        sb.from('user_profiles').select('onboarded_at').maybeSingle(),
        sb.rpc('is_admin'),
      ]);
      if (alive) setState({ loading: false, onboarded: !!(prof as { onboarded_at: string | null } | null)?.onboarded_at, isAdmin: admin === true });
    })().catch(() => alive && setState({ loading: false, onboarded: true, isAdmin: false })); // fail open: never lock a user out
    return () => { alive = false; };
  }, [enabled]);
  return state;
}
