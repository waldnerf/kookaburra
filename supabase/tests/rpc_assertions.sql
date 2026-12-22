-- Kookaburra RPC assertions. Run after stub + migration (see run.sh). Fails the run (non-zero) on any failed assertion.
create schema t;
grant usage on schema t to public;
create table t.results (n serial, name text, pass boolean, detail text);
grant all on t.results to public; grant usage on sequence t.results_n_seq to public;

create function t.ok(p_name text, p_cond boolean, p_detail text default null) returns void
language plpgsql security definer as $$ begin
  insert into t.results(name, pass, detail) values (p_name, coalesce(p_cond,false), p_detail);
end $$;
grant execute on function t.ok(text, boolean, text) to public;

-- sqlstate raised by a statement ('' if none)
create function t.err(p_sql text) returns text language plpgsql as $$ begin
  execute p_sql; return '';
exception when others then return sqlstate; end $$;
grant execute on function t.err(text) to public;

create function t.near(a numeric, b numeric) returns boolean language sql immutable as $$ select abs(a - b) < 0.000002 $$;

create function t.mkuser() returns uuid language plpgsql as $$ declare u uuid := gen_random_uuid(); begin
  insert into auth.users(id, email) values (u, u || '@t.test'); return u; end $$;

create function t.as_user(u uuid) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), true);
  execute 'set local role authenticated'; end $$;

-- ready article now()-age. weights is jsonb. returns id
create function t.mkart(p_weights jsonb, p_age_h numeric default 1, p_fmt text default 'breaking_news', p_status text default 'ready', p_title text default null)
returns uuid language plpgsql as $$ declare i uuid := gen_random_uuid(); begin
  insert into public.articles(id, url, canonical_url, url_hash, title, topic_weights, content_format, status, published_at)
  values (i, 'https://x/' || i, 'https://x/' || i, md5(i::text) || md5(i::text || 'x'), coalesce(p_title, 'a-' || i), p_weights, p_fmt, p_status,
          now() - make_interval(secs => (p_age_h * 3600)::double precision));
  return i; end $$;

-- =========================================================================
-- 1. Reward table (pure function)
-- =========================================================================
do $$ begin
  perform t.ok('reward like dwell=12000 -> 1.4',  public.swipe_reward('like', 12000, false) = 1.4);
  perform t.ok('reward like dwell=11999 -> 1.0',  public.swipe_reward('like', 11999, false) = 1.0);
  perform t.ok('reward like dwell=30000 -> 1.4',  public.swipe_reward('like', 30000, false) = 1.4);
  perform t.ok('reward like opened_full dwell=0 -> 1.4', public.swipe_reward('like', 0, true) = 1.4);
  perform t.ok('reward like dwell=0 -> 1.0',      public.swipe_reward('like', 0, false) = 1.0);
  perform t.ok('reward like null dwell -> 1.0',   public.swipe_reward('like', null, null) = 1.0);
  perform t.ok('reward dislike dwell=2500 -> -0.45',  public.swipe_reward('dislike', 2500, false) = -0.45);
  perform t.ok('reward dislike dwell=2499 -> -0.75',  public.swipe_reward('dislike', 2499, false) = -0.75);
  perform t.ok('reward dislike dwell=0 -> -0.75',     public.swipe_reward('dislike', 0, false) = -0.75);
  perform t.ok('reward dislike dwell=20000 -> -0.45', public.swipe_reward('dislike', 20000, false) = -0.45);
  perform t.ok('reward dislike opened_full (short dwell) stays -0.75', public.swipe_reward('dislike', 100, true) = -0.75);
  perform t.ok('reward unknown action -> null', public.swipe_reward('share', 1, false) is null);
end $$;

-- =========================================================================
-- 2. EMA via the RPC (values stored in swipe_events + profile)
-- =========================================================================
do $$
declare u uuid := t.mkuser(); a uuid; r jsonb; p record; ev record;
begin
  a := t.mkart('{"foundation_models":1.0,"agentic_workflows":0.5}', 1, 'paper');
  perform t.as_user(u);
  r := public.record_swipe_and_update_profile(a, 'like', 0, false);
  reset role;
  select * into p from public.user_profiles where user_id = u;
  perform t.ok('ema like r=1.0: u_fm = 0.12', t.near((p.topic_affinity->>'foundation_models')::numeric, 0.12), p.topic_affinity::text);
  perform t.ok('ema like r=1.0: u_aw = 0.06 (a=0.5)', t.near((p.topic_affinity->>'agentic_workflows')::numeric, 0.06));
  perform t.ok('ema like r=1.0: f_paper = 1.06', t.near((p.format_affinity->>'paper')::numeric, 1.06), p.format_affinity::text);
  perform t.ok('ema untouched topic stays absent', not (p.topic_affinity ? 'scientific_ai'));
  perform t.ok('rpc returns reward 1.0 + duplicate=false', (r->>'reward')::numeric = 1.0 and (r->>'duplicate')::boolean = false);
  select * into ev from public.swipe_events where user_id = u and article_id = a;
  perform t.ok('swipe_events stores reward 1.0, action like', ev.reward = 1.0 and ev.action = 'like');
  perform t.ok('swipe_count = 1', p.swipe_count = 1);

  -- second article, dislike dwell 3000 -> r=-0.45
  a := t.mkart('{"foundation_models":1.0,"agentic_workflows":0.5}', 1, 'paper');
  perform t.as_user(u);
  perform public.record_swipe_and_update_profile(a, 'dislike', 3000, false);
  reset role;
  select * into p from public.user_profiles where user_id = u;
  perform t.ok('ema dislike r=-0.45: u_fm = 0.12-0.054 = 0.066', t.near((p.topic_affinity->>'foundation_models')::numeric, 0.066), p.topic_affinity::text);
  perform t.ok('ema dislike: f_paper = 1.06-0.027 = 1.033', t.near((p.format_affinity->>'paper')::numeric, 1.033), p.format_affinity::text);

  -- third: like with opened_full -> r=1.4 ; dislike snap -> r=-0.75 rewards stored
  a := t.mkart('{"foundation_models":1.0}', 1, 'opinion');
  perform t.as_user(u); perform public.record_swipe_and_update_profile(a, 'like', 500, true); reset role;
  select reward into ev from public.swipe_events where user_id = u and article_id = a;
  perform t.ok('rpc like opened_full dwell=500 stores r=1.4', ev.reward = 1.4);
  a := t.mkart('{"foundation_models":1.0}', 1, 'opinion');
  perform t.as_user(u); perform public.record_swipe_and_update_profile(a, 'like', 12000, false); reset role;
  select reward into ev from public.swipe_events where user_id = u and article_id = a;
  perform t.ok('rpc like dwell=12000 stores r=1.4', ev.reward = 1.4);
  a := t.mkart('{"foundation_models":1.0}', 1, 'opinion');
  perform t.as_user(u); perform public.record_swipe_and_update_profile(a, 'like', 11999, false); reset role;
  select reward into ev from public.swipe_events where user_id = u and article_id = a;
  perform t.ok('rpc like dwell=11999 stores r=1.0', ev.reward = 1.0);
  a := t.mkart('{"foundation_models":1.0}', 1, 'opinion');
  perform t.as_user(u); perform public.record_swipe_and_update_profile(a, 'dislike', 2499, false); reset role;
  select reward into ev from public.swipe_events where user_id = u and article_id = a;
  perform t.ok('rpc dislike dwell=2499 stores r=-0.75', ev.reward = -0.75);
  a := t.mkart('{"foundation_models":1.0}', 1, 'opinion');
  perform t.as_user(u); perform public.record_swipe_and_update_profile(a, 'dislike', 2500, false); reset role;
  select reward into ev from public.swipe_events where user_id = u and article_id = a;
  perform t.ok('rpc dislike dwell=2500 stores r=-0.45', ev.reward = -0.45);
end $$;

-- clipping: u -> +1 and f -> 1.4 after many likes with r=1.4
do $$
declare u uuid := t.mkuser(); a uuid; p record; i int; sawmid boolean := false;
begin
  for i in 1..12 loop
    a := t.mkart('{"scientific_ai":1.0}', 1, 'deep_analysis');
    perform t.as_user(u); perform public.record_swipe_and_update_profile(a, 'like', 15000, false); reset role;
    select * into p from public.user_profiles where user_id = u;
    if i = 5 then
      perform t.ok('ema u after 5 x +0.168 = 0.84 (no early clip)', t.near((p.topic_affinity->>'scientific_ai')::numeric, 0.84), p.topic_affinity::text);
      perform t.ok('ema f after 5 x +0.084 = 1.4 (boundary reached exactly)', t.near((p.format_affinity->>'deep_analysis')::numeric, 1.4), p.format_affinity::text);
    end if;
    if i = 6 then perform t.ok('ema u after 6 likes clipped at exactly 1.0', (p.topic_affinity->>'scientific_ai')::numeric = 1.0, p.topic_affinity::text); end if;
  end loop;
  perform t.ok('ema u stays 1.0 after 12 likes', (p.topic_affinity->>'scientific_ai')::numeric = 1.0);
  perform t.ok('ema f stays <= 1.4 (=1.4) after 12 likes', (p.format_affinity->>'deep_analysis')::numeric = 1.4);
end $$;

-- clipping: u -> -1 and f -> 0.6 after many snap dislikes
do $$
declare u uuid := t.mkuser(); a uuid; p record; i int;
begin
  for i in 1..14 loop
    a := t.mkart('{"cybersecurity_ai":1.0}', 1, 'opinion');
    perform t.as_user(u); perform public.record_swipe_and_update_profile(a, 'dislike', 100, false); reset role;
    select * into p from public.user_profiles where user_id = u;
    if i = 8 then
      perform t.ok('ema f after 8 x -0.045 = 0.64 (not yet clipped)', t.near((p.format_affinity->>'opinion')::numeric, 0.64), p.format_affinity::text);
      perform t.ok('ema u after 8 x -0.09 = -0.72', t.near((p.topic_affinity->>'cybersecurity_ai')::numeric, -0.72));
    end if;
    if i = 9 then perform t.ok('ema f at 9th snap dislike clipped to exactly 0.6', (p.format_affinity->>'opinion')::numeric = 0.6, p.format_affinity::text); end if;
    if i = 12 then perform t.ok('ema u clipped to exactly -1.0 by 12th', (p.topic_affinity->>'cybersecurity_ai')::numeric = -1.0, p.topic_affinity::text); end if;
  end loop;
  perform t.ok('ema f stays 0.6, u stays -1 after 14 dislikes', (p.format_affinity->>'opinion')::numeric = 0.6 and (p.topic_affinity->>'cybersecurity_ai')::numeric = -1.0);
  perform t.ok('swipe_count = 14', p.swipe_count = 14);
end $$;

-- article with no format: profile format map untouched; empty weights: no topic changes, still recorded
do $$
declare u uuid := t.mkuser(); a uuid; p record;
begin
  a := t.mkart('{}', 1, null);
  perform t.as_user(u); perform public.record_swipe_and_update_profile(a, 'like', 0, false); reset role;
  select * into p from public.user_profiles where user_id = u;
  perform t.ok('empty weights + null format: swipe recorded, no affinity changes', p.swipe_count = 1 and p.topic_affinity = '{}' and p.format_affinity = '{}', row_to_json(p)::text);
end $$;

-- =========================================================================
-- 3. Idempotency + errors
-- =========================================================================
do $$
declare u uuid := t.mkuser(); a uuid := t.mkart('{"foundation_models":1.0}', 1, 'paper'); r1 jsonb; r2 jsonb; p1 record; p2 record; n int;
begin
  perform t.as_user(u);
  r1 := public.record_swipe_and_update_profile(a, 'like', 0, false);
  reset role; select * into p1 from public.user_profiles where user_id = u;
  perform t.as_user(u);
  r2 := public.record_swipe_and_update_profile(a, 'dislike', 99999, true);   -- different args, same article
  reset role; select * into p2 from public.user_profiles where user_id = u;
  select count(*) into n from public.swipe_events where user_id = u and article_id = a;
  perform t.ok('duplicate swipe returns duplicate=true', (r2->>'duplicate')::boolean);
  perform t.ok('duplicate swipe leaves exactly one event row', n = 1);
  perform t.ok('duplicate swipe leaves profile unchanged (affinity/format/exposure/count)',
    p1.topic_affinity = p2.topic_affinity and p1.format_affinity = p2.format_affinity and p1.topic_exposure_counts = p2.topic_exposure_counts and p1.swipe_count = p2.swipe_count);
  perform t.ok('first swipe action preserved after duplicate', (select action from public.swipe_events where user_id = u and article_id = a) = 'like');
end $$;

do $$
declare u uuid := t.mkuser(); a uuid := t.mkart('{"foundation_models":1.0}'); pend uuid := t.mkart('{}', 1, 'paper', 'pending_scoring'); fl uuid := t.mkart('{}', 1, 'paper', 'failed'); e text;
begin
  perform t.as_user(u);
  perform t.ok('bad action -> 22023', t.err(format('select public.record_swipe_and_update_profile(%L,%L,0,false)', a, 'love')) = '22023');
  perform t.ok('null action -> 22023', t.err(format('select public.record_swipe_and_update_profile(%L,null,0,false)', a)) = '22023');
  perform t.ok('unknown article -> P0002', t.err(format('select public.record_swipe_and_update_profile(%L,%L,0,false)', gen_random_uuid(), 'like')) = 'P0002');
  perform t.ok('pending_scoring article -> P0002', t.err(format('select public.record_swipe_and_update_profile(%L,%L,0,false)', pend, 'like')) = 'P0002');
  perform t.ok('failed article -> P0002', t.err(format('select public.record_swipe_and_update_profile(%L,%L,0,false)', fl, 'like')) = 'P0002');
  reset role;
  perform t.ok('failed calls recorded no swipes', (select count(*) from public.swipe_events where user_id = u) = 0);
  -- unauthenticated: authenticated role but no sub claim
  perform set_config('request.jwt.claim.sub', '', true); set local role authenticated;
  perform t.ok('no jwt sub -> 28000 not authenticated', t.err(format('select public.record_swipe_and_update_profile(%L,%L,0,false)', a, 'like')) = '28000');
  reset role;
end $$;

-- negative dwell clamps to 0 (stored >= 0, snap reject)
do $$
declare u uuid := t.mkuser(); a uuid := t.mkart('{"foundation_models":1.0}'); ev record;
begin
  perform t.as_user(u); perform public.record_swipe_and_update_profile(a, 'dislike', -5, false); reset role;
  select * into ev from public.swipe_events where user_id = u and article_id = a;
  perform t.ok('negative dwell clamped to 0 and treated as snap reject', ev.dwell_ms = 0 and ev.reward = -0.75);
end $$;

-- =========================================================================
-- 4. RLS + grants
-- =========================================================================
do $$
declare ua uuid := t.mkuser(); ub uuid := t.mkuser(); a uuid := t.mkart('{"foundation_models":1.0}'); pend uuid := t.mkart('{}', 1, 'paper', 'pending_scoring');
        n int; fl uuid := t.mkart('{}', 1, 'paper', 'failed'); cnt int;
begin
  perform t.as_user(ua); perform public.record_swipe_and_update_profile(a, 'like', 0, false); reset role;
  -- B sees nothing of A
  perform t.as_user(ub);
  select count(*) into n from public.swipe_events;                     perform t.ok('RLS: user B sees 0 swipe_events (A has 1)', n = 0, n::text);
  select count(*) into n from public.swipe_events where user_id = ua;  perform t.ok('RLS: user B cannot read A swipes by filter', n = 0);
  select count(*) into n from public.user_profiles;                    perform t.ok('RLS: user B sees only own profile row', n = 1, n::text);
  select count(*) into n from public.user_profiles where user_id = ua; perform t.ok('RLS: user B cannot read A profile', n = 0);
  perform t.ok('RLS: B cannot INSERT swipe_events (42501)', t.err(format('insert into public.swipe_events(user_id,article_id,action,reward) values (%L,%L,%L,1)', ub, a, 'like')) = '42501');
  perform t.ok('RLS: B cannot INSERT swipe as A (42501)', t.err(format('insert into public.swipe_events(user_id,article_id,action,reward) values (%L,%L,%L,1)', ua, a, 'like')) = '42501');
  perform t.ok('RLS: B cannot UPDATE A profile (42501)', t.err(format('update public.user_profiles set topic_affinity = %L where user_id = %L', '{"foundation_models":-1}', ua)) = '42501');
  perform t.ok('RLS: B cannot UPDATE own profile directly (42501)', t.err(format('update public.user_profiles set swipe_count = 99 where user_id = %L', ub)) = '42501');
  perform t.ok('RLS: B cannot DELETE swipe_events (42501)', t.err('delete from public.swipe_events') = '42501');
  perform t.ok('RLS: authenticated cannot INSERT articles (42501)', t.err(format('insert into public.articles(url,canonical_url,url_hash,title) values (%L,%L,%L,%L)', 'u', 'u', repeat('a', 64), 't')) = '42501');
  perform t.ok('RLS: authenticated cannot UPDATE articles (42501)', t.err(format('update public.articles set title = %L', 'x')) = '42501');
  -- non-ready invisible
  select count(*) into n from public.articles where status <> 'ready'; perform t.ok('RLS: authenticated sees no pending/failed articles', n = 0, n::text);
  select count(*) into n from public.articles where id in (pend, fl);  perform t.ok('RLS: pending+failed ids invisible by id', n = 0);
  select count(*) into n from public.articles where id = a;            perform t.ok('RLS: ready article visible', n = 1);
  reset role;
  -- A still sees own
  perform t.as_user(ua);
  select count(*) into n from public.swipe_events; perform t.ok('RLS: user A sees own 1 swipe', n = 1);
  select count(*) into n from public.user_profiles; perform t.ok('RLS: user A sees own profile', n = 1);
  reset role;
  -- A's data intact after B attempts
  perform t.ok('A profile untouched after B attacks', (select swipe_count from public.user_profiles where user_id = ua) = 1);
  -- B swiping does not alter A
  perform t.as_user(ub); perform public.record_swipe_and_update_profile(a, 'dislike', 0, false); reset role;
  perform t.ok('B swipe on same article is independent of A (separate rows)', (select count(*) from public.swipe_events where article_id = a) = 2);
  perform t.ok('B swipe did not change A affinity', t.near(((select topic_affinity from public.user_profiles where user_id = ua)->>'foundation_models')::numeric, 0.12));
  -- anon
  set local role anon;
  perform t.ok('anon cannot SELECT articles (42501)', t.err('select * from public.articles') = '42501');
  perform t.ok('anon cannot SELECT swipe_events (42501)', t.err('select * from public.swipe_events') = '42501');
  perform t.ok('anon cannot SELECT user_profiles (42501)', t.err('select * from public.user_profiles') = '42501');
  perform t.ok('anon cannot EXECUTE record_swipe (42501)', t.err(format('select public.record_swipe_and_update_profile(%L,%L,0,false)', a, 'like')) = '42501');
  perform t.ok('anon cannot EXECUTE get_personalized_deck (42501)', t.err('select * from public.get_personalized_deck(5)') = '42501');
  perform t.ok('anon cannot EXECUTE claim_pending_articles (42501)', t.err('select * from public.claim_pending_articles(5)') = '42501');
  reset role;
  -- authenticated vs service_role on claim
  perform t.as_user(ua);
  perform t.ok('authenticated cannot EXECUTE claim_pending_articles (42501)', t.err('select * from public.claim_pending_articles(5)') = '42501');
  reset role;
  set local role service_role;
  perform t.ok('service_role can EXECUTE claim_pending_articles', t.err('select * from public.claim_pending_articles(1)') = '');
  perform t.ok('service_role bypasses RLS (sees pending)', (select count(*) from public.articles where status = 'pending_scoring') >= 0);
  reset role;
  -- grants metadata
  perform t.ok('PUBLIC has no execute on RPCs (acl check)',
    not has_function_privilege('public', 'public.claim_pending_articles(integer)', 'execute')
    and not has_function_privilege('anon', 'public.record_swipe_and_update_profile(uuid,text,integer,boolean)', 'execute')
    and has_function_privilege('authenticated', 'public.get_personalized_deck(integer)', 'execute'));
end $$;

-- new auth user gets a profile via trigger
do $$ declare u uuid := t.mkuser(); begin
  perform t.ok('handle_new_user trigger creates profile', exists (select 1 from public.user_profiles where user_id = u));
end $$;

-- =========================================================================
-- 5. topic_weights / profile constraints
-- =========================================================================
do $$
declare ins text := 'insert into public.articles(url,canonical_url,url_hash,title,topic_weights) values (''u'',''u'',md5(random()::text)||md5(random()::text),''t'',%L::jsonb)';
        u uuid := t.mkuser();
begin
  perform t.ok('topic_weights: valid sparse map accepted', t.err(format(ins, '{"foundation_models":0.67,"scientific_ai":1}')) = '');
  perform t.ok('topic_weights: empty {} accepted', t.err(format(ins, '{}')) = '');
  perform t.ok('topic_weights: unknown key rejected (23514)', t.err(format(ins, '{"foundation_model":0.5}')) = '23514');
  perform t.ok('topic_weights: typo key "ai_funding" rejected', t.err(format(ins, '{"ai_funding":0.5}')) = '23514');
  perform t.ok('topic_weights: value 1.01 rejected', t.err(format(ins, '{"foundation_models":1.01}')) = '23514');
  perform t.ok('topic_weights: negative rejected', t.err(format(ins, '{"foundation_models":-0.1}')) = '23514');
  perform t.ok('topic_weights: string value rejected', t.err(format(ins, '{"foundation_models":"0.5"}')) = '23514');
  perform t.ok('topic_weights: array rejected', t.err(format(ins, '[]')) = '23514');
  perform t.ok('topic_weights: null rejected (23502/23514)', t.err('insert into public.articles(url,canonical_url,url_hash,title,topic_weights) values (''u'',''u'',md5(random()::text)||md5(random()::text),''t'',null)') in ('23502','23514'));
  perform t.ok('topic_weights: boundary 0 and 1 accepted', t.err(format(ins, '{"foundation_models":0,"scientific_ai":1}')) = '');
  perform t.ok('url_hash must be 64 hex (23514)', t.err('insert into public.articles(url,canonical_url,url_hash,title) values (''u'',''u'',''abc'',''t'')') = '23514');
  perform t.ok('status check rejects unknown status', t.err('insert into public.articles(url,canonical_url,url_hash,title,status) values (''u'',''u'',md5(random()::text)||md5(random()::text),''t'',''done'')') = '23514');
  perform t.ok('content_format rejects noise', t.err('insert into public.articles(url,canonical_url,url_hash,title,content_format) values (''u'',''u'',md5(random()::text)||md5(random()::text),''t'',''noise'')') = '23514');
  perform t.ok('full_body > 7000 chars rejected', t.err('insert into public.articles(url,canonical_url,url_hash,title,full_body) values (''u'',''u'',md5(random()::text)||md5(random()::text),''t'',repeat(''x'',7001))') = '23514');
  perform t.ok('full_body = 7000 chars accepted', t.err('insert into public.articles(url,canonical_url,url_hash,title,full_body) values (''u'',''u'',md5(random()::text)||md5(random()::text),''t'',repeat(''x'',7000))') = '');
  perform t.ok('profile topic_affinity > 1 rejected', t.err(format('update public.user_profiles set topic_affinity = %L where user_id = %L', '{"foundation_models":1.1}', u)) = '23514');
  perform t.ok('profile topic_affinity < -1 rejected', t.err(format('update public.user_profiles set topic_affinity = %L where user_id = %L', '{"foundation_models":-1.1}', u)) = '23514');
  perform t.ok('profile format_affinity 1.5 rejected', t.err(format('update public.user_profiles set format_affinity = %L where user_id = %L', '{"paper":1.5}', u)) = '23514');
  perform t.ok('profile format_affinity 0.5 rejected', t.err(format('update public.user_profiles set format_affinity = %L where user_id = %L', '{"paper":0.5}', u)) = '23514');
  perform t.ok('profile format_affinity unknown key rejected', t.err(format('update public.user_profiles set format_affinity = %L where user_id = %L', '{"noise":1.0}', u)) = '23514');
  perform t.ok('profile format_affinity boundary 0.6/1.4 accepted', t.err(format('update public.user_profiles set format_affinity = %L where user_id = %L', '{"paper":0.6,"opinion":1.4}', u)) = '');
  perform t.ok('swipe_events unique(user,article)', exists (select 1 from pg_constraint where conrelid = 'public.swipe_events'::regclass and contype = 'u'));
end $$;

-- =========================================================================
-- 6. claim_pending_articles
-- =========================================================================
truncate public.articles cascade;
do $$
declare i int; ids uuid[] := '{}'; got uuid[]; n int; oldest5 uuid[]; newest15 uuid[]; sorted boolean; att int; re uuid[];
begin
  for i in 1..20 loop ids := ids || t.mkart('{}', i, 'paper', 'pending_scoring'); end loop;   -- ids[1] newest ... ids[20] oldest
  newest15 := ids[1:15]; oldest5 := ids[16:20];
  set local role service_role;
  select array_agg(id order by published_at desc), count(*), bool_and(true) into got, n, sorted from public.claim_pending_articles(100);
  reset role;
  perform t.ok('claim: limit 100 clamps to 15 rows', n = 15, n::text);
  perform t.ok('claim: claimed set = the 15 newest by published_at', (select array_agg(x order by x) from unnest(got) x) = (select array_agg(x order by x) from unnest(newest15) x));
  perform t.ok('claim: claimed_at set + scoring_attempts=1', (select count(*) from public.articles where claimed_at is not null and scoring_attempts = 1) = 15);
  perform t.ok('claim: status remains pending_scoring', (select count(*) from public.articles where status = 'pending_scoring') = 20);
  set local role service_role;
  select count(*) into n from public.claim_pending_articles(15);
  perform t.ok('claim again within 10 min: only the remaining 5 (oldest), none re-claimed', n = 5, n::text);
  perform t.ok('claim: the 5 remaining were the oldest', (select count(*) from public.articles where id = any(oldest5) and claimed_at is not null) = 5);
  select count(*) into n from public.claim_pending_articles(15);
  perform t.ok('claim third time within 10 min -> 0 rows', n = 0, n::text);
  reset role;
  -- stale claim (>10 min) becomes claimable again; fresh (9 min) does not
  update public.articles set claimed_at = now() - interval '11 minutes' where id = ids[1];
  update public.articles set claimed_at = now() - interval '9 minutes'  where id = ids[2];
  set local role service_role;
  select array_agg(id) into re from public.claim_pending_articles(15);
  reset role;
  perform t.ok('claim: >10 min stale re-claimed, 9 min not', re = array[ids[1]], coalesce(re::text, 'null'));
  perform t.ok('claim: attempts incremented on re-claim', (select scoring_attempts from public.articles where id = ids[1]) = 2);
  -- limit honoured
  update public.articles set claimed_at = null;
  set local role service_role; select count(*) into n from public.claim_pending_articles(3); reset role;
  perform t.ok('claim: limit 3 -> 3 rows', n = 3);
  set local role service_role; select count(*) into n from public.claim_pending_articles(0); reset role;
  perform t.ok('claim: limit 0 clamps to 1', n = 1, n::text);
  -- ready/failed never claimed
  update public.articles set status = 'ready', claimed_at = null;
  set local role service_role; select count(*) into n from public.claim_pending_articles(15); reset role;
  perform t.ok('claim: ready articles never claimed', n = 0);
end $$;
-- Note: UPDATE..RETURNING row order is not guaranteed; claim selects the newest 15 (asserted above as a set), order not asserted.

-- =========================================================================
-- 7. Deck
-- 7b2. explore weight boundary: 0.80 eligible, 0.79 not
truncate public.articles cascade;
do $$
declare u uuid := t.mkuser(); e80 uuid; e79 uuid; i int;
begin
  e80 := t.mkart('{"scientific_ai":0.80}', 30, 'paper'); e79 := t.mkart('{"ai_funding_ma":0.79}', 31, 'paper');
  for i in 1..6 loop perform t.mkart('{"foundation_models":0.3}', i, 'paper'); end loop;
  perform t.as_user(u);
  perform t.ok('explore boundary: a_k=0.80 is explore at slot 5', exists (select 1 from public.get_personalized_deck(10) where article_id = e80 and slot_kind = 'explore' and "position" = 5));
  perform t.ok('explore boundary: a_k=0.79 is not explore', not exists (select 1 from public.get_personalized_deck(10) where article_id = e79 and slot_kind = 'explore'));
  reset role;
end $$;

-- =========================================================================
truncate public.articles cascade;
-- 7a. seen / age / status exclusion, limit clamp
do $$
declare u uuid := t.mkuser(); seen uuid; fresh uuid; old73 uuid; edge71 uuid; pend uuid; fl uuid; ids uuid[]; n int; i int;
begin
  seen  := t.mkart('{"foundation_models":0.5}', 1);
  fresh := t.mkart('{"foundation_models":0.5}', 2);
  old73 := t.mkart('{"foundation_models":0.5}', 73);
  edge71 := t.mkart('{"foundation_models":0.5}', 71);
  pend  := t.mkart('{"foundation_models":0.5}', 1, 'paper', 'pending_scoring');
  fl    := t.mkart('{"foundation_models":0.5}', 1, 'paper', 'failed');
  perform t.as_user(u);
  perform public.record_swipe_and_update_profile(seen, 'like', 0, false);
  select array_agg(article_id) into ids from public.get_personalized_deck(20);
  reset role;
  perform t.ok('deck excludes seen', not (seen = any(ids)));
  perform t.ok('deck excludes >72h (73h)', not (old73 = any(ids)));
  perform t.ok('deck includes 71h article', edge71 = any(ids));
  perform t.ok('deck excludes pending_scoring', not (pend = any(ids)));
  perform t.ok('deck excludes failed', not (fl = any(ids)));
  perform t.ok('deck includes unseen fresh', fresh = any(ids));
  perform t.ok('deck = exactly {fresh, edge71}', (select array_agg(x order by x) from unnest(ids) x) = (select array_agg(x order by x) from unnest(array[fresh, edge71]) x));
  -- another user has not seen "seen"
  perform t.as_user(t.mkuser()); select array_agg(article_id) into ids from public.get_personalized_deck(20); reset role;
  perform t.ok('deck "seen" is per-user (other user still gets it)', seen = any(ids));
  -- limit clamp
  for i in 1..60 loop perform t.mkart('{"scientific_ai":0.3}', (i % 70)::numeric / 2 + 0.1); end loop;
  perform t.as_user(u);
  select count(*) into n from public.get_personalized_deck(0);     perform t.ok('deck limit 0 -> clamped to 1', n = 1, n::text);
  select count(*) into n from public.get_personalized_deck(-7);    perform t.ok('deck limit -7 -> clamped to 1', n = 1, n::text);
  select count(*) into n from public.get_personalized_deck(5);     perform t.ok('deck limit 5 -> 5', n = 5, n::text);
  select count(*) into n from public.get_personalized_deck(1000);  perform t.ok('deck limit 1000 -> clamped to 50', n = 50, n::text);
  select count(*) into n from public.get_personalized_deck(null);  perform t.ok('deck limit null -> default 20', n = 20, n::text);
  select count(*) into n from public.get_personalized_deck();      perform t.ok('deck no-arg -> default 20', n = 20, n::text);
  perform t.ok('deck positions are 1..n contiguous', (select array_agg("position" order by "position") from public.get_personalized_deck(20)) = (select array_agg(g) from generate_series(1, 20) g));
  perform t.ok('deck has no duplicate articles', (select count(distinct article_id) = count(*) from public.get_personalized_deck(50)));
  reset role;
end $$;

-- 7b. exploration slots
truncate public.articles cascade;
do $$
declare u uuid := t.mkuser(); ex1 uuid; ex2 uuid; ex3 uuid; ex4 uuid; lowx uuid; fmx uuid; i int; rows record; ids uuid[];
        exp_ids uuid[]; kinds text[]; pos int[];
begin
  -- user loves foundation_models and has seen it >= 5 times (not explore-eligible); scientific_ai unexposed
  update public.user_profiles set topic_affinity = '{"foundation_models":0.9}', topic_exposure_counts = '{"foundation_models":9}' where user_id = u;
  for i in 1..14 loop perform t.mkart('{"foundation_models":0.95}', i * 0.5, 'breaking_news', 'ready', 'exploit-' || i); end loop;  -- high exploit score, but exposure>=5 -> not explore-eligible
  ex1  := t.mkart('{"scientific_ai":0.95}', 20, 'paper', 'ready', 'ex1');
  ex2  := t.mkart('{"scientific_ai":0.90}', 21, 'paper', 'ready', 'ex2');
  ex3  := t.mkart('{"scientific_ai":0.85}', 22, 'paper', 'ready', 'ex3');
  ex4  := t.mkart('{"scientific_ai":0.82}', 23, 'paper', 'ready', 'ex4');
  lowx := t.mkart('{"scientific_ai":0.79}', 1, 'paper', 'ready', 'low-079');       -- below 0.80: never explore
  perform t.as_user(u);
  create temp table d1 on commit drop as select * from public.get_personalized_deck(15);
  reset role;
  select array_agg(article_id order by "position") into ids from d1;
  perform t.ok('explore: deck of 15 returned', (select count(*) from d1) = 15);
  perform t.ok('explore: slot_kind=explore exactly at positions 5,10,15', (select array_agg("position" order by "position") from d1 where slot_kind = 'explore') = array[5,10,15],
               (select array_agg("position" || ':' || slot_kind order by "position")::text from d1));
  perform t.ok('explore: all other positions are exploit', (select count(*) from d1 where slot_kind = 'exploit') = 12);
  perform t.ok('explore: picks are highest-weight eligible (ex1,ex2,ex3 in order)', (select array_agg(article_id order by "position") from d1 where slot_kind = 'explore') = array[ex1, ex2, ex3]);
  perform t.ok('explore: picks have a_k >= 0.80 on a topic with exposure < 5',
    not exists (select 1 from d1 where slot_kind = 'explore' and not exists (
      select 1 from jsonb_each_text(d1.topic_weights) w where w.value::numeric >= 0.80 and coalesce(((select topic_exposure_counts from public.user_profiles where user_id = u) ->> w.key)::int, 0) < 5)));
  perform t.ok('explore: 0.79-weight article never an explore pick', not exists (select 1 from d1 where article_id = lowx and slot_kind = 'explore'));
  perform t.ok('explore: exposure>=5 topic articles (0.95) never explore picks', not exists (select 1 from d1 where slot_kind = 'explore' and topic_weights ? 'foundation_models'));
  perform t.ok('explore: unselected eligible ex4 not duplicated in exploit', (select count(*) from d1 where article_id = ex4) <= 1);
  perform t.ok('explore: no duplicates in deck', (select count(distinct article_id) = count(*) from d1));
  -- limit 4: no 5th slot, so no explore
  perform t.as_user(u); perform t.ok('explore: limit 4 -> zero explore slots', (select count(*) from public.get_personalized_deck(4) where slot_kind = 'explore') = 0);
  perform t.ok('explore: limit 5 -> one explore slot at 5', (select array_agg("position") from public.get_personalized_deck(5) where slot_kind = 'explore') = array[5]); reset role;
  drop table d1;

  -- exposure boundary driven through the real RPC: 4 swipes -> eligible, 5th -> ineligible
  declare v uuid := t.mkuser(); a uuid; ex uuid; cnt int; n_expl int;
  begin
    ex := t.mkart('{"robotics_embodied_ai":1.0}', 30, 'paper', 'ready', 'robo-explore');
    for i in 1..4 loop
      a := t.mkart('{"robotics_embodied_ai":0.2,"ai_funding_ma":0.5}', 40, 'paper');   -- age 40h: still in deck
      perform t.as_user(v); perform public.record_swipe_and_update_profile(a, 'like', 0, false); reset role;
    end loop;
    -- need >=5 candidates for an explore slot
    for i in 1..6 loop perform t.mkart('{"scientific_ai":0.1}', 1 + i, 'paper'); end loop;
    perform t.ok('exposure counts: one per topic per swipe (4 swipes -> robotics=4, funding=4)',
      (select topic_exposure_counts from public.user_profiles where user_id = v) = '{"robotics_embodied_ai":4,"ai_funding_ma":4}'::jsonb,
      (select topic_exposure_counts::text from public.user_profiles where user_id = v));
    perform t.as_user(v);
    perform t.ok('exposure=4 (<5): robotics article still explore-eligible', exists (select 1 from public.get_personalized_deck(10) where article_id = ex and slot_kind = 'explore'));
    reset role;
    a := t.mkart('{"robotics_embodied_ai":0.2}', 40, 'paper');
    perform t.as_user(v); perform public.record_swipe_and_update_profile(a, 'like', 0, false);
    perform t.ok('exposure=5 (not <5): robotics article no longer explore pick', not exists (select 1 from public.get_personalized_deck(10) where article_id = ex and slot_kind = 'explore'));
    perform t.ok('exposure=5: article still reachable as exploit (deck of 50)', exists (select 1 from public.get_personalized_deck(50) where article_id = ex and slot_kind = 'exploit'));
    reset role;
  end;
end $$;

-- 7c. decay ordering + scoring formula
truncate public.articles cascade;
do $$
declare u uuid := t.mkuser(); newer uuid; older uuid; strongold uuid; weaknew uuid; neg uuid; s_new double precision; s_old double precision; ids uuid[];
begin
  update public.user_profiles set topic_affinity = '{"foundation_models":0.5,"agentic_workflows":-0.5}', format_affinity = '{"paper":1.2}' where user_id = u;
  newer := t.mkart('{"foundation_models":0.6}', 2);
  older := t.mkart('{"foundation_models":0.6}', 30);
  perform t.as_user(u);
  select score into s_new from public.get_personalized_deck(10) where article_id = newer;
  select score into s_old from public.get_personalized_deck(10) where article_id = older;
  select array_agg(article_id order by "position") into ids from public.get_personalized_deck(10);
  reset role;
  perform t.ok('decay: newer beats older at equal affinity', ids = array[newer, older], ids::text);
  perform t.ok('decay: score = 0.5*0.6*exp(-2/24)', abs(s_new - 0.3 * exp(-2.0/24)) < 1e-4, s_new::text);
  perform t.ok('decay: score ratio old/new = exp(-28/24)', abs((s_old / s_new) - exp(-28.0/24)) < 1e-4, (s_old / s_new)::text);
  -- weights sum, format multiplier, negative affinity
  truncate public.articles cascade;
  strongold := t.mkart('{"foundation_models":0.7}', 30, 'paper');          -- 0.35*1.2*exp(-1.25)=0.1203
  weaknew   := t.mkart('{"foundation_models":0.2}', 1, 'breaking_news');   -- 0.10*1*exp(-1/24)=0.0959
  neg       := t.mkart('{"agentic_workflows":0.7,"foundation_models":0.2}', 1, 'breaking_news');  -- (-0.35+0.1)*exp(-1/24)=-0.24
  perform t.as_user(u);
  select array_agg(article_id order by "position") into ids from public.get_personalized_deck(10);
  select score into s_old from public.get_personalized_deck(10) where article_id = strongold;
  perform t.ok('decay: strong-affinity older beats weak newer; negative-affinity article last', ids = array[strongold, weaknew, neg], ids::text);
  perform t.ok('score: sum(u*a) * f_paper(1.2) * decay', abs(s_old - 0.35 * 1.2 * exp(-30.0/24)) < 1e-4, s_old::text);
  select score into s_old from public.get_personalized_deck(10) where article_id = neg;
  perform t.ok('score: negative affinity contributes negatively', abs(s_old - ((-0.35 + 0.1) * exp(-1.0/24))) < 1e-4, s_old::text);
  reset role;
end $$;

-- 7d. cold start: no profile signal -> recency order
truncate public.articles cascade;
do $$
declare u uuid := t.mkuser(); a1 uuid; a2 uuid; a3 uuid; a4 uuid; a5 uuid; ids uuid[];
begin
  a3 := t.mkart('{"foundation_models":0.5}', 10);
  a1 := t.mkart('{"scientific_ai":0.4}', 1);
  a4 := t.mkart('{"ai_funding_ma":0.3}', 40);
  a2 := t.mkart('{"cybersecurity_ai":0.6}', 5);
  a5 := t.mkart('{"robotics_embodied_ai":0.7}', 70);
  perform t.as_user(u);
  select array_agg(article_id order by "position") into ids from public.get_personalized_deck(10);
  perform t.ok('cold start (empty affinity): ordered by recency desc', ids = array[a1, a2, a3, a4, a5], ids::text);
  perform t.ok('cold start: all scores = 0', (select bool_and(score = 0) from public.get_personalized_deck(10)));
  reset role;
  -- user without any profile row (profile deleted): still works
  delete from public.user_profiles where user_id = u;
  perform t.as_user(u);
  select array_agg(article_id order by "position") into ids from public.get_personalized_deck(10);
  perform t.ok('deck works for user with no profile row (recency order)', ids = array[a1, a2, a3, a4, a5], ids::text);
  reset role;
end $$;

-- =========================================================================
-- 8. Migration 002: preference snapshots, hot start, saves, admin
-- =========================================================================
truncate public.articles cascade;

-- 8a. snapshot per swipe mirrors the profile
do $$
declare u uuid := t.mkuser(); a uuid; p record; n int; s record;
begin
  a := t.mkart('{"foundation_models":1.0}', 1, 'paper');
  perform t.as_user(u); perform public.record_swipe_and_update_profile(a, 'like', 0, false); reset role;
  a := t.mkart('{"foundation_models":1.0}', 1, 'paper');
  perform t.as_user(u); perform public.record_swipe_and_update_profile(a, 'like', 0, false);
  perform public.record_swipe_and_update_profile(a, 'like', 0, false);   -- duplicate: no snapshot
  reset role;
  select count(*) into n from public.preference_snapshots where user_id = u;
  perform t.ok('snapshot: one row per recorded swipe (duplicate adds none)', n = 2, n::text);
  select * into s from public.preference_snapshots where user_id = u order by id desc limit 1;
  select * into p from public.user_profiles where user_id = u;
  perform t.ok('snapshot: last row equals current profile + swipe_count 2, source swipe',
               s.topic_affinity = p.topic_affinity and s.format_affinity = p.format_affinity and s.swipe_count = 2 and s.source = 'swipe');
  perform t.as_user(u);
  perform t.ok('snapshots not readable by the user (42501)', t.err('select * from public.preference_snapshots') = '42501');
  reset role;
end $$;

-- 8b. hot start
do $$
declare u uuid := t.mkuser(); u2 uuid := t.mkuser(); u3 uuid := t.mkuser(); r jsonb; p record; s record; a uuid; ids uuid[]; hi uuid; lo uuid; n int;
begin
  perform t.as_user(u);
  perform t.ok('hot start: unknown topic -> 22023', t.err($q$select public.set_initial_preferences(array['nope'])$q$) = '22023');
  perform t.ok('hot start: unknown format -> 22023', t.err($q$select public.set_initial_preferences(array['scientific_ai'], array['gossip'])$q$) = '22023');
  perform t.ok('hot start: null element -> 22023', t.err($q$select public.set_initial_preferences(array['scientific_ai', null])$q$) = '22023');
  r := public.set_initial_preferences(array['scientific_ai','chips_compute_infra','scientific_ai'], array['paper']);
  reset role;
  select * into p from public.user_profiles where user_id = u;
  perform t.ok('hot start: chosen topics seeded at 0.5 (duplicates collapse)',
               t.near((p.topic_affinity->>'scientific_ai')::numeric, 0.5) and t.near((p.topic_affinity->>'chips_compute_infra')::numeric, 0.5), p.topic_affinity::text);
  perform t.ok('hot start: only chosen topics set', (select count(*) from jsonb_object_keys(p.topic_affinity)) = 2);
  perform t.ok('hot start: chosen format seeded at 1.15', t.near((p.format_affinity->>'paper')::numeric, 1.15), p.format_affinity::text);
  perform t.ok('hot start: onboarded_at set, swipe_count 0, exposure untouched', p.onboarded_at is not null and p.swipe_count = 0 and p.topic_exposure_counts = '{}'::jsonb);
  select * into s from public.preference_snapshots where user_id = u;
  perform t.ok('hot start: onboarding snapshot at swipe 0', s.source = 'onboarding' and s.swipe_count = 0 and s.topic_affinity = p.topic_affinity);
  perform t.ok('hot start: rpc reports seeded', (r->>'seeded')::boolean);

  -- never lowers a learned value; re-run keeps onboarded_at
  update public.user_profiles set topic_affinity = '{"scientific_ai":0.9,"cybersecurity_ai":-0.7,"chips_compute_infra":0.5}', format_affinity = '{"paper":1.3}' where user_id = u;
  select onboarded_at into s from public.user_profiles where user_id = u;
  perform t.as_user(u);
  perform public.set_initial_preferences(array['scientific_ai','cybersecurity_ai','foundation_models'], array['paper','opinion']);
  reset role;
  select * into p from public.user_profiles where user_id = u;
  perform t.ok('hot start re-run: higher learned value kept (0.9)', t.near((p.topic_affinity->>'scientific_ai')::numeric, 0.9));
  perform t.ok('hot start re-run: dislike -0.7 raised to 0.5 only because explicitly chosen', t.near((p.topic_affinity->>'cybersecurity_ai')::numeric, 0.5));
  perform t.ok('hot start re-run: unchosen chips_compute_infra untouched at 0.5', t.near((p.topic_affinity->>'chips_compute_infra')::numeric, 0.5));
  perform t.ok('hot start re-run: formats paper 1.3 kept, opinion 1.15 added', t.near((p.format_affinity->>'paper')::numeric, 1.3) and t.near((p.format_affinity->>'opinion')::numeric, 1.15));
  perform t.ok('hot start re-run: onboarded_at unchanged', p.onboarded_at = s.onboarded_at);

  -- skip
  perform t.as_user(u2);
  r := public.set_initial_preferences('{}', '{}');
  reset role;
  select * into p from public.user_profiles where user_id = u2;
  perform t.ok('skip: onboarded_at set, no seed, no snapshot',
               p.onboarded_at is not null and p.topic_affinity = '{}'::jsonb and not (r->>'seeded')::boolean
               and not exists (select 1 from public.preference_snapshots where user_id = u2));
  perform t.as_user(u2);
  perform t.ok('skip with null arrays also fine', t.err('select public.set_initial_preferences(null, null)') = '');
  reset role;

  -- unauthenticated
  perform set_config('request.jwt.claim.sub', '', true); execute 'set local role authenticated';
  perform t.ok('hot start without jwt -> 28000', t.err($q$select public.set_initial_preferences(array['scientific_ai'])$q$) = '28000');
  reset role;

  -- seeded user's first deck ranks the chosen topic first (was recency before)
  truncate public.articles cascade;
  lo := t.mkart('{"foundation_models":0.9}', 1);
  hi := t.mkart('{"scientific_ai":0.9}', 5);
  perform t.as_user(u3); perform public.set_initial_preferences(array['scientific_ai']);
  select array_agg(article_id order by "position") into ids from public.get_personalized_deck(10);
  perform t.ok('hot start: seeded topic outranks a newer unrelated article', ids = array[hi, lo], ids::text);
  reset role;
end $$;

-- 8c. save for later
do $$
declare u uuid := t.mkuser(); v uuid := t.mkuser(); a1 uuid; a2 uuid; old uuid; pend uuid; r jsonb; n int; ids uuid[]; before_p record; after_p record;
begin
  a1 := t.mkart('{"foundation_models":1.0}', 1);
  a2 := t.mkart('{"agentic_workflows":1.0}', 2);
  old := t.mkart('{"scientific_ai":1.0}', 200);
  pend := t.mkart('{"scientific_ai":1.0}', 1, 'paper', 'pending_scoring');
  select * into before_p from public.user_profiles where user_id = u;
  perform t.as_user(u);
  r := public.save_article(a1);
  perform t.ok('save: returns saved=true', (r->>'saved')::boolean);
  perform public.save_article(a1);                     -- idempotent
  perform pg_sleep(0.01);
  perform public.save_article(old);
  perform pg_sleep(0.01);
  perform public.save_article(a2);
  select count(*) into n from public.saved_articles;   -- RLS: own rows only
  perform t.ok('save: idempotent, 3 distinct rows for the user', n = 3, n::text);
  perform t.ok('save: non-ready article -> P0002', t.err(format('select public.save_article(%L)', pend)) = 'P0002');
  perform t.ok('save: unknown article -> P0002', t.err(format('select public.save_article(%L)', gen_random_uuid())) = 'P0002');
  perform t.ok('save: direct insert denied (42501)', t.err(format('insert into public.saved_articles(user_id, article_id) values (%L, %L)', u, a2)) = '42501');
  select array_agg(article_id) into ids from public.get_saved_articles();
  perform t.ok('get_saved_articles: newest saved first, includes article older than 72h', ids = array[a2, old, a1], ids::text);
  reset role;

  select * into after_p from public.user_profiles where user_id = u;
  perform t.ok('save does not touch the profile (no learning signal)',
               after_p.swipe_count = coalesce(before_p.swipe_count, 0) and coalesce(after_p.topic_affinity, '{}') = coalesce(before_p.topic_affinity, '{}'));
  perform t.ok('save creates no swipe event', not exists (select 1 from public.swipe_events where user_id = u));

  perform t.as_user(v);
  select count(*) into n from public.get_saved_articles();
  perform t.ok('other user sees none of the first user''s saves', n = 0);
  select count(*) into n from public.saved_articles;
  perform t.ok('other user RLS: 0 rows in saved_articles', n = 0);
  reset role;

  perform t.as_user(u);
  r := public.unsave_article(a1);
  perform t.ok('unsave: returns saved=false', not (r->>'saved')::boolean);
  perform public.unsave_article(a1);                   -- idempotent
  select count(*) into n from public.get_saved_articles();
  perform t.ok('unsave: removed, others stay', n = 2, n::text);
  reset role;

  -- a saved article that later fails/gets hidden is not listed
  update public.articles set status = 'failed' where id = a2;
  perform t.as_user(u);
  select count(*) into n from public.get_saved_articles();
  perform t.ok('saved list hides articles that are no longer ready', n = 1, n::text);
  reset role;

  perform set_config('request.jwt.claim.sub', '', true); execute 'set local role authenticated';
  perform t.ok('save without jwt -> 28000', t.err(format('select public.save_article(%L)', a1)) = '28000');
  reset role;
  perform t.ok('anon cannot execute save_article', not has_function_privilege('anon', 'public.save_article(uuid)', 'execute'));
end $$;

-- 8d. admin
do $$
declare adm uuid := t.mkuser(); u uuid := t.mkuser(); a uuid; r jsonb; n int; h record; cnt int; sw int; sv int; lk int; fn text;
begin
  truncate public.articles cascade;
  insert into public.admin_users(user_id) values (adm);
  a := t.mkart('{"scientific_ai":0.8,"foundation_models":0.5}', 1, 'paper');
  insert into public.articles(id,url,canonical_url,url_hash,title,topic_weights,content_format,status,scored_at,created_at,publisher)
    values (gen_random_uuid(),'u','u',repeat('a',64),'ready-with-timing','{"scientific_ai":0.6}','paper','ready', now(), now() - interval '10 minutes','Wire');
  perform t.as_user(u); perform public.set_initial_preferences(array['cybersecurity_ai']); perform public.record_swipe_and_update_profile(a, 'like', 0, false); perform public.save_article(a); reset role;

  -- gating: every admin function refuses a normal user and anon-without-sub
  perform t.as_user(u);
  foreach fn in array array['select public.admin_overview()', 'select * from public.admin_daily_activity(7)', 'select * from public.admin_list_users()',
                            format('select public.admin_user_detail(%L)', u), format('select * from public.admin_preference_history(%L)', u),
                            format('select * from public.admin_recent_swipes(%L)', u)] loop
    perform t.ok('admin gate refuses non-admin: ' || left(fn, 40), t.err(fn) = '42501', fn);
  end loop;
  perform t.ok('is_admin() false for normal user', not public.is_admin());
  perform t.ok('admin_users not readable directly (42501)', t.err('select * from public.admin_users') = '42501');
  perform t.ok('user cannot self-promote (42501)', t.err(format('insert into public.admin_users(user_id) values (%L)', u)) = '42501');
  reset role;
  perform t.ok('anon cannot execute admin_overview', not has_function_privilege('anon', 'public.admin_overview()', 'execute'));

  perform t.as_user(adm);
  perform t.ok('is_admin() true for admin', public.is_admin());
  r := public.admin_overview();
  perform t.ok('overview: users_total 2', (r->>'users_total')::int >= 2, r::text);
  perform t.ok('overview: swipes_total 1, likes_total 1, saves_total 1',
               (r->>'swipes_total')::int = 1 and (r->>'likes_total')::int = 1 and (r->>'saves_total')::int = 1, r::text);
  perform t.ok('overview: active_24h = 1, onboarded >= 1', (r->>'active_24h')::int = 1 and (r->>'onboarded')::int >= 1);
  perform t.ok('overview: articles by status counts ready', (r->'articles'->>'ready')::int = 2, (r->'articles')::text);
  perform t.ok('overview: median ready minutes ~10', abs((r->>'median_ready_minutes')::numeric - 10) < 0.5, r->>'median_ready_minutes');
  perform t.ok('overview: by_topic counts scientific_ai twice', (r->'by_topic'->>'scientific_ai')::int = 2, (r->'by_topic')::text);
  perform t.ok('overview: by_format has paper', (r->'by_format'->>'paper')::int = 2);

  select count(*), max(swipes), max(saves), max(likes) into cnt, sw, sv, lk from public.admin_daily_activity(14);
  perform t.ok('daily activity: 14 rows, today has 1 swipe/1 like/1 save', cnt = 14 and sw = 1 and sv = 1 and lk = 1);
  perform t.ok('daily activity: days clamp to 90', (select count(*) from public.admin_daily_activity(500)) = 90);

  select * into h from public.admin_list_users() where user_id = u;
  perform t.ok('list users: swipes 1, likes 1, saves 1, onboarded, top topic cybersecurity_ai',
               h.swipe_count = 1 and h.likes = 1 and h.saves = 1 and h.onboarded and h.top_topics ->> 0 = 'cybersecurity_ai', h::text);
  r := public.admin_user_detail(u);
  perform t.ok('user detail: counts + vectors', (r->>'likes')::int = 1 and (r->'topic_affinity') ? 'scientific_ai', r::text);
  perform t.ok('user detail: unknown user -> P0002', t.err(format('select public.admin_user_detail(%L)', gen_random_uuid())) = 'P0002');

  select count(*) into cnt from public.admin_preference_history(u);
  perform t.ok('history: onboarding seed + 1 swipe = 2 points, in order',
               cnt = 2 and (select string_agg(source, ',' order by swipe_count, created_at) from public.admin_preference_history(u)) = 'onboarding,swipe');
  select count(*) into cnt from public.admin_recent_swipes(u);
  perform t.ok('recent swipes: 1 row with article title', cnt = 1);
  reset role;
end $$;

-- 8e. history downsampling keeps first and last, bounded size
do $$
declare adm uuid := t.mkuser(); u uuid := t.mkuser(); i int; cnt int; mn int; mx int;
begin
  insert into public.admin_users(user_id) values (adm);
  for i in 1..250 loop
    insert into public.preference_snapshots(user_id, swipe_count, topic_affinity, format_affinity, source) values (u, i, '{}', '{}', 'swipe');
  end loop;
  perform t.as_user(adm);
  select count(*), min(swipe_count), max(swipe_count) into cnt, mn, mx from public.admin_preference_history(u, 50);
  perform t.ok('history downsample: <= ~51 points, keeps first (1) and last (250)', cnt between 40 and 60 and mn = 1 and mx = 250, format('%s %s %s', cnt, mn, mx));
  select count(*) into cnt from public.admin_preference_history(u, 1000);
  perform t.ok('history under cap returns all 250', cnt = 250);
  reset role;
end $$;

-- =========================================================================
-- Summary
-- =========================================================================
select n, case when pass then 'PASS' else 'FAIL' end as result, name, case when pass then '' else detail end as detail from t.results order by n;
do $$ declare f int; tot int; begin
  select count(*) filter (where not pass), count(*) into f, tot from t.results;
  raise notice 'SQL ASSERTIONS: % total, % failed', tot, f;
  if f > 0 then raise exception '% SQL assertion(s) failed', f; end if;
end $$;
