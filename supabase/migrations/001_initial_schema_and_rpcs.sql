-- Kookaburra 001: schema, RLS, ranking + swipe-learning RPCs.
-- All learning/ranking math runs here (never in n8n). Constants mirror CLAUDE.md.

-- ---------------------------------------------------------------------------
-- Taxonomy (single source of truth, must match CLAUDE.md / n8n / src)
-- ---------------------------------------------------------------------------
create or replace function public.topic_keys()
returns text[] language sql immutable as $$
  select array[
    'foundation_models','agentic_workflows','inference_systems','ai_coding_devex',
    'rag_knowledge_graphs','enterprise_ai_roi','ai_governance_safety','ai_regulation_policy',
    'chips_compute_infra','open_source_ecosystem','robotics_embodied_ai','multimodal_media_gen',
    'ai_funding_ma','cybersecurity_ai','scientific_ai'
  ]::text[];
$$;

create or replace function public.content_formats()
returns text[] language sql immutable as $$
  select array['breaking_news','deep_analysis','paper','opinion']::text[];
$$;

-- True when `m` is a JSON object whose keys are all in `allowed` and whose values are numbers in [lo, hi].
create or replace function public.is_valid_jsonb_map(m jsonb, allowed text[], lo numeric, hi numeric)
returns boolean language sql immutable as $$
  select case
    when m is null or jsonb_typeof(m) <> 'object' then false
    else not exists (
      select 1 from jsonb_each(m) e
      where not (e.key = any (allowed))
         or case when jsonb_typeof(e.value) <> 'number' then true
                 else not ((e.value #>> '{}')::numeric between lo and hi) end
    )
  end;
$$;

create or replace function public.clip(x numeric, lo numeric, hi numeric)
returns numeric language sql immutable as $$
  select greatest(lo, least(hi, x));
$$;

-- Dwell-weighted reward r.
create or replace function public.swipe_reward(p_action text, p_dwell_ms integer, p_opened_full boolean)
returns numeric language sql immutable as $$
  select case
    when p_action = 'like' and (coalesce(p_dwell_ms,0) >= 12000 or coalesce(p_opened_full,false)) then  1.4
    when p_action = 'like'                                                                        then  1.0
    when p_action = 'dislike' and coalesce(p_dwell_ms,0) >= 2500                                  then -0.45
    when p_action = 'dislike'                                                                     then -0.75
  end::numeric;
$$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table if not exists public.articles (
  id              uuid primary key default gen_random_uuid(),
  url             text not null,
  canonical_url   text not null,
  url_hash        text not null unique check (url_hash ~ '^[0-9a-f]{64}$'),   -- sha256(canonical_url)
  title           text not null,
  lead            text,
  publisher       text,
  publisher_domain text,
  favicon_url     text,
  image_url       text,
  published_at    timestamptz not null default now(),
  content_format  text check (content_format = any (public.content_formats())),
  raw_rss_html    text,
  full_body       text check (full_body is null or char_length(full_body) <= 7000),
  scrape_tier     smallint check (scrape_tier between 1 and 3),
  gate_result      jsonb,                                   -- Pipeline 1 triage outputs (audit)
  topic_weights   jsonb not null default '{}'::jsonb
                  check (public.is_valid_jsonb_map(topic_weights, public.topic_keys(), 0, 1)),
  status          text not null default 'pending_scoring'
                  check (status in ('pending_scoring','ready','failed')),
  scoring_attempts smallint not null default 0,
  claimed_at      timestamptz,
  failed_reason   text,
  scored_at       timestamptz,
  created_at      timestamptz not null default now()
);

create index if not exists articles_topic_weights_gin on public.articles using gin (topic_weights jsonb_path_ops);
create index if not exists articles_pending_idx on public.articles (published_at desc) where status = 'pending_scoring';
create index if not exists articles_ready_idx   on public.articles (published_at desc) where status = 'ready';

create table if not exists public.user_profiles (
  user_id               uuid primary key references auth.users(id) on delete cascade,
  topic_affinity        jsonb not null default '{}'::jsonb      -- u_k in [-1, 1]
                        check (public.is_valid_jsonb_map(topic_affinity, public.topic_keys(), -1, 1)),
  format_affinity       jsonb not null default '{}'::jsonb      -- f_m in [0.6, 1.4], missing = 1.0
                        check (public.is_valid_jsonb_map(format_affinity, public.content_formats(), 0.6, 1.4)),
  topic_exposure_counts jsonb not null default '{}'::jsonb      -- swipes seen per topic
                        check (jsonb_typeof(topic_exposure_counts) = 'object'),
  swipe_count           integer not null default 0,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create table if not exists public.swipe_events (
  id           bigint generated always as identity primary key,
  user_id      uuid not null references auth.users(id) on delete cascade,
  article_id   uuid not null references public.articles(id) on delete cascade,
  action       text not null check (action in ('like','dislike')),
  dwell_ms     integer not null default 0 check (dwell_ms >= 0),
  opened_full  boolean not null default false,
  reward       numeric not null,
  created_at   timestamptz not null default now(),
  unique (user_id, article_id)
);
create index if not exists swipe_events_user_created on public.swipe_events (user_id, created_at desc);

-- Auto-create profile on signup.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.user_profiles (user_id) values (new.id) on conflict do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- RLS. Writes to profiles/swipes happen only through the security-definer RPC;
-- n8n uses the service role (bypasses RLS) to write articles.
-- ---------------------------------------------------------------------------
alter table public.articles      enable row level security;
alter table public.user_profiles enable row level security;
alter table public.swipe_events  enable row level security;

create policy articles_read_ready on public.articles
  for select to authenticated using (status = 'ready');

create policy profiles_read_own on public.user_profiles
  for select to authenticated using (user_id = auth.uid());

create policy swipes_read_own on public.swipe_events
  for select to authenticated using (user_id = auth.uid());

revoke all on public.articles, public.user_profiles, public.swipe_events from anon;
revoke insert, update, delete on public.articles, public.user_profiles, public.swipe_events from authenticated;
grant select on public.articles, public.user_profiles, public.swipe_events to authenticated;  -- row access still gated by RLS

-- ---------------------------------------------------------------------------
-- RPC: record_swipe_and_update_profile
--   u_k' = clip(u_k + 0.12 * r * a_k, -1, 1)   for each topic k in the article
--   f_m' = clip(f_m + 0.06 * r, 0.6, 1.4)      for the article's content_format
-- Idempotent per (user, article): a repeat swipe is a no-op.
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

  -- topic affinity EMA
  v_aff := v_prof.topic_affinity || coalesce((
    select jsonb_object_agg(
             t.key,
             round(public.clip(coalesce((v_prof.topic_affinity ->> t.key)::numeric, 0)
                               + c_topic_lr * v_r * t.a, -1.0, 1.0), 6))
    from (select key, value::numeric as a from jsonb_each_text(v_article.topic_weights)) t
  ), '{}'::jsonb);

  -- format multiplier EMA
  v_fmt := v_prof.format_affinity;
  if v_article.content_format is not null then
    v_fmt := v_fmt || jsonb_build_object(
      v_article.content_format,
      round(public.clip(coalesce((v_prof.format_affinity ->> v_article.content_format)::numeric, 1.0)
                        + c_fmt_lr * v_r, 0.6, 1.4), 6));
  end if;

  -- exposure counts (one per topic present on the article)
  v_expo := v_prof.topic_exposure_counts || coalesce((
    select jsonb_object_agg(t.key, coalesce((v_prof.topic_exposure_counts ->> t.key)::int, 0) + 1)
    from jsonb_each_text(v_article.topic_weights) t
  ), '{}'::jsonb);

  update public.user_profiles
     set topic_affinity = v_aff, format_affinity = v_fmt, topic_exposure_counts = v_expo,
         swipe_count = swipe_count + 1, updated_at = now()
   where user_id = v_uid;

  return jsonb_build_object(
    'duplicate', false, 'article_id', p_article_id, 'action', p_action,
    'reward', v_r, 'topic_affinity', v_aff, 'format_affinity', v_fmt);
end $$;

-- ---------------------------------------------------------------------------
-- RPC: get_personalized_deck  (80/20 exploit/explore mixer)
--   score = sum(u_k * a_k) * f_m * exp(-age_hours / 24)       over unseen ready articles, last 72h
--   every 5th slot = exploration: highest-weight (a_k >= 0.80) articles in topics with exposure < 5
-- ---------------------------------------------------------------------------
create or replace function public.get_personalized_deck(p_limit integer default 20)
returns table (
  article_id uuid, url text, title text, lead text, publisher text, publisher_domain text,
  favicon_url text, image_url text, published_at timestamptz, content_format text,
  topic_weights jsonb, score double precision, slot_kind text, "position" integer
)
language sql stable set search_path = public as $$
  with params as (select least(greatest(coalesce(p_limit, 20), 1), 50) as n),
  me as (
    select
      coalesce((select topic_affinity        from public.user_profiles where user_id = auth.uid()), '{}'::jsonb) as aff,
      coalesce((select format_affinity       from public.user_profiles where user_id = auth.uid()), '{}'::jsonb) as fmt,
      coalesce((select topic_exposure_counts from public.user_profiles where user_id = auth.uid()), '{}'::jsonb) as expo
  ),
  cand as (
    select a.*,
      (
        coalesce((select sum(coalesce((me.aff ->> t.key)::numeric, 0) * t.value::numeric)
                  from jsonb_each_text(a.topic_weights) t), 0)
        * coalesce((me.fmt ->> a.content_format)::numeric, 1.0)
        * exp(-(extract(epoch from (now() - a.published_at)) / 3600.0) / 24.0)
      )::double precision as s,
      (select max(t.value::numeric)
         from jsonb_each_text(a.topic_weights) t
        where t.value::numeric >= 0.80
          and coalesce((me.expo ->> t.key)::int, 0) < 5) as explore_w
    from public.articles a cross join me
    where a.status = 'ready'
      and a.published_at >= now() - interval '72 hours'
      and not exists (select 1 from public.swipe_events s
                      where s.user_id = auth.uid() and s.article_id = a.id)
  ),
  explore as (
    select c.id, row_number() over (order by c.explore_w desc, c.published_at desc) as j
    from cand c, params
    where c.explore_w is not null
    order by c.explore_w desc, c.published_at desc
    limit (select least(n, (select count(*) from cand)) / 5 from params)   -- explore only fills real 5th slots
  ),
  exploit as (
    select c.id, row_number() over (order by c.s desc, c.published_at desc) as i
    from cand c
    where c.id not in (select id from explore)
    order by c.s desc, c.published_at desc
    limit (select n - (select count(*) from explore) from params)
  ),
  slots as (
    select id, 'explore'::text as kind, (j * 5)::int as pos from explore
    union all
    select id, 'exploit', (i + (i - 1) / 4)::int from exploit
  )
  select c.id, c.url, c.title, c.lead, c.publisher, c.publisher_domain, c.favicon_url, c.image_url,
         c.published_at, c.content_format, c.topic_weights, c.s, sl.kind,
         (row_number() over (order by sl.pos))::int
  from slots sl join cand c on c.id = sl.id
  order by sl.pos;
$$;

-- ---------------------------------------------------------------------------
-- RPC for n8n Pipeline 2 (service role only): atomic batch claim, no double-scoring.
-- ---------------------------------------------------------------------------
create or replace function public.claim_pending_articles(p_limit integer default 15)
returns setof public.articles
language sql security definer set search_path = public as $$
  update public.articles a
     set claimed_at = now(), scoring_attempts = scoring_attempts + 1
   where a.id in (
     select id from public.articles
      where status = 'pending_scoring'
        and (claimed_at is null or claimed_at < now() - interval '10 minutes')
      order by published_at desc
      limit least(greatest(coalesce(p_limit,15),1),15)
      for update skip locked)
  returning a.*;
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke all on function public.record_swipe_and_update_profile(uuid,text,integer,boolean) from public, anon;
revoke all on function public.get_personalized_deck(integer)                              from public, anon;
revoke all on function public.claim_pending_articles(integer)                             from public, anon, authenticated;
grant execute on function public.record_swipe_and_update_profile(uuid,text,integer,boolean) to authenticated;
grant execute on function public.get_personalized_deck(integer)                              to authenticated;
grant execute on function public.claim_pending_articles(integer)                             to service_role;
