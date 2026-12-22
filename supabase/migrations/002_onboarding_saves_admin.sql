-- Kookaburra 002: hot-start onboarding, save for later, preference history, admin dashboard RPCs.
-- Same rules as 001: all learning math lives here; clients only call RPCs.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
alter table public.user_profiles add column if not exists onboarded_at timestamptz;

-- One row per swipe (and one for the onboarding seed): the evolution of a user's preference vector.
create table if not exists public.preference_snapshots (
  id              bigint generated always as identity primary key,
  user_id         uuid not null references auth.users(id) on delete cascade,
  swipe_count     integer not null,
  topic_affinity  jsonb not null,
  format_affinity jsonb not null,
  source          text not null check (source in ('onboarding','swipe')),
  created_at      timestamptz not null default now()
);
create index if not exists preference_snapshots_user_idx on public.preference_snapshots (user_id, id);

create table if not exists public.saved_articles (
  user_id    uuid not null references auth.users(id) on delete cascade,
  article_id uuid not null references public.articles(id) on delete cascade,
  saved_at   timestamptz not null default now(),
  primary key (user_id, article_id)
);
create index if not exists saved_articles_user_idx on public.saved_articles (user_id, saved_at desc);

create table if not exists public.admin_users (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.preference_snapshots enable row level security;   -- no policies: RPC-only (admin)
alter table public.admin_users          enable row level security;   -- no policies: RPC-only
alter table public.saved_articles       enable row level security;

create policy saved_read_own on public.saved_articles
  for select to authenticated using (user_id = auth.uid());

revoke all on public.preference_snapshots, public.admin_users, public.saved_articles from anon, authenticated;
grant select on public.saved_articles to authenticated;   -- row access still gated by RLS

-- ---------------------------------------------------------------------------
-- Admin gate
-- ---------------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admin_users where user_id = auth.uid());
$$;

create or replace function public.require_admin()
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- record_swipe_and_update_profile: unchanged math, now also writes a preference snapshot.
-- ---------------------------------------------------------------------------
create or replace function public.record_swipe_and_update_profile(
  p_article_id  uuid,
  p_action      text,
  p_dwell_ms    integer default 0,
  p_opened_full boolean default false
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  c_topic_lr constant numeric := 0.12;
  c_fmt_lr   constant numeric := 0.06;
  v_uid      uuid := auth.uid();
  v_article  public.articles%rowtype;
  v_r        numeric;
  v_swipe_id bigint;
  v_prof     public.user_profiles%rowtype;
  v_aff      jsonb;
  v_fmt      jsonb;
  v_expo     jsonb;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if p_action is null or p_action not in ('like','dislike') then
    raise exception 'invalid action: %', p_action using errcode = '22023';
  end if;

  select * into v_article from public.articles where id = p_article_id and status = 'ready';
  if not found then
    raise exception 'article % not found or not ready', p_article_id using errcode = 'P0002';
  end if;

  v_r := public.swipe_reward(p_action, greatest(coalesce(p_dwell_ms,0),0), coalesce(p_opened_full,false));

  insert into public.user_profiles (user_id) values (v_uid) on conflict do nothing;
  select * into v_prof from public.user_profiles where user_id = v_uid for update;

  insert into public.swipe_events (user_id, article_id, action, dwell_ms, opened_full, reward)
  values (v_uid, p_article_id, p_action, greatest(coalesce(p_dwell_ms,0),0), coalesce(p_opened_full,false), v_r)
  on conflict (user_id, article_id) do nothing
  returning id into v_swipe_id;

  if v_swipe_id is null then
    return jsonb_build_object('duplicate', true, 'article_id', p_article_id);
  end if;

  v_aff := v_prof.topic_affinity || coalesce((
    select jsonb_object_agg(
             t.key,
             round(public.clip(coalesce((v_prof.topic_affinity ->> t.key)::numeric, 0)
                               + c_topic_lr * v_r * t.a, -1.0, 1.0), 6))
    from (select key, value::numeric as a from jsonb_each_text(v_article.topic_weights)) t
  ), '{}'::jsonb);

  v_fmt := v_prof.format_affinity;
  if v_article.content_format is not null then
    v_fmt := v_fmt || jsonb_build_object(
      v_article.content_format,
      round(public.clip(coalesce((v_prof.format_affinity ->> v_article.content_format)::numeric, 1.0)
                        + c_fmt_lr * v_r, 0.6, 1.4), 6));
  end if;

  v_expo := v_prof.topic_exposure_counts || coalesce((
    select jsonb_object_agg(t.key, coalesce((v_prof.topic_exposure_counts ->> t.key)::int, 0) + 1)
    from jsonb_each_text(v_article.topic_weights) t
  ), '{}'::jsonb);

  update public.user_profiles
     set topic_affinity = v_aff, format_affinity = v_fmt, topic_exposure_counts = v_expo,
         swipe_count = swipe_count + 1, updated_at = now()
   where user_id = v_uid;

  insert into public.preference_snapshots (user_id, swipe_count, topic_affinity, format_affinity, source)
  values (v_uid, v_prof.swipe_count + 1, v_aff, v_fmt, 'swipe');

  return jsonb_build_object(
    'duplicate', false, 'article_id', p_article_id, 'action', p_action,
    'reward', v_r, 'topic_affinity', v_aff, 'format_affinity', v_fmt);
end $$;

-- ---------------------------------------------------------------------------
-- Hot start: set_initial_preferences
--   chosen topic  : u_k = max(u_k, 0.5)       chosen format : f_m = max(f_m or 1.0, 1.15)
--   empty arrays  : "skip" -> only marks onboarded_at. Exposure counts are never touched.
-- ---------------------------------------------------------------------------
create or replace function public.set_initial_preferences(
  p_topics  text[],
  p_formats text[] default '{}'
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  c_topic_seed constant numeric := 0.5;
  c_fmt_seed   constant numeric := 1.15;
  v_uid    uuid := auth.uid();
  v_topics text[] := coalesce(p_topics, '{}');
  v_fmts   text[] := coalesce(p_formats, '{}');
  v_prof   public.user_profiles%rowtype;
  v_aff    jsonb;
  v_fmt    jsonb;
  v_seeded boolean;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if exists (select 1 from unnest(v_topics) k where k is null or not (k = any (public.topic_keys())))
     or exists (select 1 from unnest(v_fmts) k where k is null or not (k = any (public.content_formats()))) then
    raise exception 'unknown topic or format key' using errcode = '22023';
  end if;
  v_seeded := cardinality(v_topics) > 0 or cardinality(v_fmts) > 0;

  insert into public.user_profiles (user_id) values (v_uid) on conflict do nothing;
  select * into v_prof from public.user_profiles where user_id = v_uid for update;

  v_aff := v_prof.topic_affinity || coalesce((
    select jsonb_object_agg(k, greatest(coalesce((v_prof.topic_affinity ->> k)::numeric, 0), c_topic_seed))
    from (select distinct unnest(v_topics) as k) s
  ), '{}'::jsonb);

  v_fmt := v_prof.format_affinity || coalesce((
    select jsonb_object_agg(k, greatest(coalesce((v_prof.format_affinity ->> k)::numeric, 1.0), c_fmt_seed))
    from (select distinct unnest(v_fmts) as k) s
  ), '{}'::jsonb);

  update public.user_profiles
     set topic_affinity = v_aff, format_affinity = v_fmt,
         onboarded_at = coalesce(onboarded_at, now()), updated_at = now()
   where user_id = v_uid;

  if v_seeded then
    insert into public.preference_snapshots (user_id, swipe_count, topic_affinity, format_affinity, source)
    values (v_uid, v_prof.swipe_count, v_aff, v_fmt, 'onboarding');
  end if;

  return jsonb_build_object('seeded', v_seeded, 'topic_affinity', v_aff, 'format_affinity', v_fmt);
end $$;

-- ---------------------------------------------------------------------------
-- Save for later (not a learning signal)
-- ---------------------------------------------------------------------------
create or replace function public.save_article(p_article_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if not exists (select 1 from public.articles where id = p_article_id and status = 'ready') then
    raise exception 'article % not found or not ready', p_article_id using errcode = 'P0002';
  end if;
  insert into public.saved_articles (user_id, article_id, saved_at) values (v_uid, p_article_id, clock_timestamp()) on conflict do nothing;
  return jsonb_build_object('saved', true, 'article_id', p_article_id);
end $$;

create or replace function public.unsave_article(p_article_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  delete from public.saved_articles where user_id = v_uid and article_id = p_article_id;
  return jsonb_build_object('saved', false, 'article_id', p_article_id);
end $$;

-- Invoker rights: RLS limits rows to the caller's saves and to ready articles.
create or replace function public.get_saved_articles(p_limit integer default 100)
returns table (
  article_id uuid, url text, title text, lead text, publisher text, publisher_domain text,
  favicon_url text, image_url text, published_at timestamptz, content_format text,
  topic_weights jsonb, saved_at timestamptz
)
language sql stable set search_path = public as $$
  select a.id, a.url, a.title, a.lead, a.publisher, a.publisher_domain, a.favicon_url, a.image_url,
         a.published_at, a.content_format, a.topic_weights, s.saved_at
  from public.saved_articles s
  join public.articles a on a.id = s.article_id and a.status = 'ready'
  where s.user_id = auth.uid()
  order by s.saved_at desc
  limit least(greatest(coalesce(p_limit, 100), 1), 200);
$$;

-- ---------------------------------------------------------------------------
-- Admin RPCs (security definer, all gated by require_admin())
-- ---------------------------------------------------------------------------
create or replace function public.admin_overview()
returns jsonb language plpgsql stable security definer set search_path = public, auth as $$
declare r jsonb;
begin
  perform public.require_admin();
  select jsonb_build_object(
    'users_total',      (select count(*) from auth.users),
    'users_new_7d',     (select count(*) from auth.users where created_at >= now() - interval '7 days'),
    'profiles_total',   (select count(*) from public.user_profiles),
    'onboarded',        (select count(*) from public.user_profiles where onboarded_at is not null),
    'active_24h',       (select count(distinct user_id) from public.swipe_events where created_at >= now() - interval '24 hours'),
    'active_7d',        (select count(distinct user_id) from public.swipe_events where created_at >= now() - interval '7 days'),
    'swipes_total',     (select count(*) from public.swipe_events),
    'swipes_24h',       (select count(*) from public.swipe_events where created_at >= now() - interval '24 hours'),
    'likes_total',      (select count(*) from public.swipe_events where action = 'like'),
    'saves_total',      (select count(*) from public.saved_articles),
    'articles', coalesce((select jsonb_object_agg(status, n) from (select status, count(*) n from public.articles group by status) x), '{}'::jsonb),
    'ready_24h',        (select count(*) from public.articles where status = 'ready' and scored_at >= now() - interval '24 hours'),
    'median_ready_minutes', (select round((percentile_cont(0.5) within group (order by extract(epoch from (scored_at - created_at)) / 60.0))::numeric, 1)
                               from public.articles where status = 'ready' and scored_at is not null and scored_at >= now() - interval '7 days'),
    'newest_article_minutes', (select round((extract(epoch from (now() - max(created_at))) / 60.0)::numeric, 0) from public.articles),
    'by_format', coalesce((select jsonb_object_agg(content_format, n) from (
                   select content_format, count(*) n from public.articles where status = 'ready' and content_format is not null group by 1) x), '{}'::jsonb),
    'by_publisher', coalesce((select jsonb_object_agg(publisher, n) from (
                   select coalesce(publisher, 'unknown') as publisher, count(*) n from public.articles where status = 'ready'
                    group by 1 order by n desc limit 12) x), '{}'::jsonb),
    'by_topic', coalesce((select jsonb_object_agg(k, n) from (
                   select t.key k, count(*) n from public.articles a, jsonb_each_text(a.topic_weights) t
                    where a.status = 'ready' and a.published_at >= now() - interval '72 hours' group by 1) x), '{}'::jsonb)
  ) into r;
  return r;
end $$;

create or replace function public.admin_daily_activity(p_days integer default 14)
returns table (day date, swipes integer, likes integer, dislikes integer, active_users integer, signups integer, saves integer)
language plpgsql stable security definer set search_path = public, auth as $$
declare v_days integer := least(greatest(coalesce(p_days, 14), 1), 90);
begin
  perform public.require_admin();
  return query
  select d::date,
         coalesce((select count(*) from public.swipe_events s where s.created_at >= d and s.created_at < d + interval '1 day'), 0)::int,
         coalesce((select count(*) from public.swipe_events s where s.action = 'like' and s.created_at >= d and s.created_at < d + interval '1 day'), 0)::int,
         coalesce((select count(*) from public.swipe_events s where s.action = 'dislike' and s.created_at >= d and s.created_at < d + interval '1 day'), 0)::int,
         coalesce((select count(distinct s.user_id) from public.swipe_events s where s.created_at >= d and s.created_at < d + interval '1 day'), 0)::int,
         coalesce((select count(*) from auth.users u where u.created_at >= d and u.created_at < d + interval '1 day'), 0)::int,
         coalesce((select count(*) from public.saved_articles v where v.saved_at >= d and v.saved_at < d + interval '1 day'), 0)::int
  from generate_series(date_trunc('day', now()) - make_interval(days => v_days - 1), date_trunc('day', now()), interval '1 day') d
  order by 1;
end $$;

create or replace function public.admin_list_users()
returns table (
  user_id uuid, email text, created_at timestamptz, last_swipe_at timestamptz,
  swipe_count integer, likes integer, saves integer, onboarded boolean, top_topics jsonb
)
language plpgsql stable security definer set search_path = public, auth as $$
begin
  perform public.require_admin();
  return query
  select u.id, u.email::text, u.created_at,
         (select max(s.created_at) from public.swipe_events s where s.user_id = u.id),
         coalesce(p.swipe_count, 0),
         (select count(*) from public.swipe_events s where s.user_id = u.id and s.action = 'like')::int,
         (select count(*) from public.saved_articles v where v.user_id = u.id)::int,
         (p.onboarded_at is not null),
         coalesce((select jsonb_agg(x.k order by x.v desc)
                     from (select e.key as k, e.value::numeric as v
                             from jsonb_each_text(coalesce(p.topic_affinity, '{}'::jsonb)) e
                            where e.value::numeric > 0 order by e.value::numeric desc limit 3) x), '[]'::jsonb)
  from auth.users u left join public.user_profiles p on p.user_id = u.id
  order by 4 desc nulls last, u.created_at desc;
end $$;

create or replace function public.admin_user_detail(p_user_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, auth as $$
declare r jsonb;
begin
  perform public.require_admin();
  select jsonb_build_object(
    'user_id', u.id, 'email', u.email, 'created_at', u.created_at,
    'onboarded_at', p.onboarded_at, 'swipe_count', coalesce(p.swipe_count, 0),
    'likes',   (select count(*) from public.swipe_events s where s.user_id = u.id and s.action = 'like'),
    'dislikes',(select count(*) from public.swipe_events s where s.user_id = u.id and s.action = 'dislike'),
    'saves',   (select count(*) from public.saved_articles v where v.user_id = u.id),
    'last_swipe_at', (select max(s.created_at) from public.swipe_events s where s.user_id = u.id),
    'topic_affinity',  coalesce(p.topic_affinity, '{}'::jsonb),
    'format_affinity', coalesce(p.format_affinity, '{}'::jsonb),
    'topic_exposure_counts', coalesce(p.topic_exposure_counts, '{}'::jsonb)
  ) into r
  from auth.users u left join public.user_profiles p on p.user_id = u.id
  where u.id = p_user_id;
  if r is null then raise exception 'user not found' using errcode = 'P0002'; end if;
  return r;
end $$;

-- Downsamples to at most p_max points (always keeps the first and last).
create or replace function public.admin_preference_history(p_user_id uuid, p_max integer default 300)
returns table (swipe_count integer, source text, created_at timestamptz, topic_affinity jsonb, format_affinity jsonb)
language plpgsql stable security definer set search_path = public as $$
declare v_max integer := least(greatest(coalesce(p_max, 300), 10), 1000);
begin
  perform public.require_admin();
  return query
  with numbered as (
    select s.*, row_number() over (order by s.id) as rn, count(*) over () as total
    from public.preference_snapshots s where s.user_id = p_user_id
  )
  select n.swipe_count, n.source, n.created_at, n.topic_affinity, n.format_affinity
  from numbered n
  where n.total <= v_max or (n.rn - 1) % ceil(n.total::numeric / v_max)::int = 0 or n.rn = n.total
  order by n.rn;
end $$;

create or replace function public.admin_recent_swipes(p_user_id uuid, p_limit integer default 30)
returns table (created_at timestamptz, action text, dwell_ms integer, opened_full boolean, reward numeric, title text, publisher text)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.require_admin();
  return query
  select s.created_at, s.action, s.dwell_ms, s.opened_full, s.reward, a.title, a.publisher
  from public.swipe_events s join public.articles a on a.id = s.article_id
  where s.user_id = p_user_id
  order by s.created_at desc
  limit least(greatest(coalesce(p_limit, 30), 1), 200);
end $$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke all on function public.is_admin()                                         from public, anon;
revoke all on function public.require_admin()                                    from public, anon, authenticated;
revoke all on function public.set_initial_preferences(text[], text[])            from public, anon;
revoke all on function public.save_article(uuid)                                 from public, anon;
revoke all on function public.unsave_article(uuid)                               from public, anon;
revoke all on function public.get_saved_articles(integer)                        from public, anon;
revoke all on function public.admin_overview()                                   from public, anon;
revoke all on function public.admin_daily_activity(integer)                      from public, anon;
revoke all on function public.admin_list_users()                                 from public, anon;
revoke all on function public.admin_user_detail(uuid)                            from public, anon;
revoke all on function public.admin_preference_history(uuid, integer)            from public, anon;
revoke all on function public.admin_recent_swipes(uuid, integer)                 from public, anon;
revoke all on function public.record_swipe_and_update_profile(uuid,text,integer,boolean) from public, anon;

grant execute on function public.is_admin()                                       to authenticated;
grant execute on function public.set_initial_preferences(text[], text[])          to authenticated;
grant execute on function public.save_article(uuid)                               to authenticated;
grant execute on function public.unsave_article(uuid)                             to authenticated;
grant execute on function public.get_saved_articles(integer)                      to authenticated;
grant execute on function public.admin_overview()                                 to authenticated;
grant execute on function public.admin_daily_activity(integer)                    to authenticated;
grant execute on function public.admin_list_users()                               to authenticated;
grant execute on function public.admin_user_detail(uuid)                          to authenticated;
grant execute on function public.admin_preference_history(uuid, integer)          to authenticated;
grant execute on function public.admin_recent_swipes(uuid, integer)               to authenticated;
grant execute on function public.record_swipe_and_update_profile(uuid,text,integer,boolean) to authenticated;
