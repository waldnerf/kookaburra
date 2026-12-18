'use client';
import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { DEMO_MODE, getSupabase } from '@/lib/supabase/client';

/** undefined = loading, null = signed out. */
export function useSession(): Session | null | undefined | 'demo' {
  const [session, setSession] = useState<Session | null | undefined>(DEMO_MODE ? null : undefined);
  useEffect(() => {
    if (DEMO_MODE) return;
    const sb = getSupabase();
    sb.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = sb.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);
  return DEMO_MODE ? 'demo' : session;
}
