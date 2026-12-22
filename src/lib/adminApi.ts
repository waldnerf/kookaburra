import { DEMO_DAYS, DEMO_OVERVIEW, DEMO_SWIPES, DEMO_USERS, demoDetail, demoHistory } from './demoAdmin';
import { DEMO_MODE, getSupabase } from './supabase/client';
import type { AdminDay, AdminOverview, AdminSnapshot, AdminSwipe, AdminUserDetail, AdminUserRow } from './types';

export class NotAdminError extends Error { constructor() { super('Not authorised'); } }

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await getSupabase().rpc(fn, args);
  if (error) { if (error.code === '42501') throw new NotAdminError(); throw error; }
  return data as T;
}

export const adminOverview = (): Promise<AdminOverview> => (DEMO_MODE ? Promise.resolve(DEMO_OVERVIEW) : rpc('admin_overview'));
export const adminDaily = (days = 14): Promise<AdminDay[]> => (DEMO_MODE ? Promise.resolve(DEMO_DAYS) : rpc('admin_daily_activity', { p_days: days }));
export const adminUsers = (): Promise<AdminUserRow[]> => (DEMO_MODE ? Promise.resolve(DEMO_USERS) : rpc('admin_list_users'));
export const adminUser = (id: string): Promise<AdminUserDetail> => (DEMO_MODE ? Promise.resolve(demoDetail(id)) : rpc('admin_user_detail', { p_user_id: id }));
export const adminHistory = (id: string): Promise<AdminSnapshot[]> => (DEMO_MODE ? Promise.resolve(demoHistory()) : rpc('admin_preference_history', { p_user_id: id, p_max: 300 }));
export const adminSwipes = (id: string): Promise<AdminSwipe[]> => (DEMO_MODE ? Promise.resolve(DEMO_SWIPES) : rpc('admin_recent_swipes', { p_user_id: id, p_limit: 30 }));
