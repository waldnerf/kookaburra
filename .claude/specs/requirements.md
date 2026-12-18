# Kookaburra Requirements (Beta v1.1)

Sources: `docs/PRD.md` (PRD §), `CLAUDE.md` (wins on constants), `supabase/migrations/001_initial_schema_and_rpcs.sql` (DONE, verified on PG16). Priority = MoSCoW. [P] = PRD marks it [Proposed].
Status: DONE = already built and verified. Format: EARS (WHEN/IF/WHILE ... THE system SHALL ...) or Given/When/Then.

## Constants (copied verbatim from CLAUDE.md; do not retype)

- Topic keys (exact order): `foundation_models`, `agentic_workflows`, `inference_systems`, `ai_coding_devex`, `rag_knowledge_graphs`, `enterprise_ai_roi`, `ai_governance_safety`, `ai_regulation_policy`, `chips_compute_infra`, `open_source_ecosystem`, `robotics_embodied_ai`, `multimodal_media_gen`, `ai_funding_ma`, `cybersecurity_ai`, `scientific_ai`
- Content formats stored: `breaking_news`, `deep_analysis`, `paper`, `opinion`. `noise` rejected at gate, never stored.
- Status: `pending_scoring` -> `ready` | `failed`. App reads only `ready`.
- Jev: `POST https://api.typesafe.ai/v1/systemone`, model `jev-1.14.0` pinned (never `jev-latest`); $0.042/1M input tokens, $0 output.
- Gate: `is_substantive_news` noul >= 0.70; `in_domain_universe` noul >= 0.75; `is_pure_pr_puff` noul <= 0.65; `content_format` choice != `noise`. Input title + lead.
- Scoring: `score` 0-3 per topic, 15 parallel calls; input title + full_body (<= 7,000 chars); weight = score/3.0; drop if confidence < 0.45 or weight < 0.25; sparse JSONB `{topic_key: weight}`.
- Reward r: like (dwell_ms >= 12000 or opened_full) +1.4; like +1.0; dislike dwell_ms >= 2500 -0.45; dislike < 2500 -0.75.
- EMA: `u_k' = clip(u_k + 0.12*r*a_k, -1, 1)`; `f_m' = clip(f_m + 0.06*r, 0.6, 1.4)`, default f_m = 1.0.
- Deck: unseen `ready`, last 72h, `score = Sum(u_k*a_k) * f_m * exp(-age_hours/24)`; every 5th slot exploration (a_k >= 0.80, topic exposure < 5).
- Scrape: tier 1 RSS `content:encoded` stripped if > 1,200 chars; tier 2 HTTP GET + Readability/DOM in n8n Code node; tier 3 `GET https://r.jina.ai/<canonical_url>` only if tier 2 < 500 chars.
- Cadence: Pipeline 1 every 15 min; Pipeline 2 every 5 min, batch <= 15, `published_at desc`. Feeds top 15 items each.
- Dedup: `url_hash = sha256(canonical_url)` hex, 64 chars, checked in Supabase before any Jev call.

## Stakeholders

- Beta readers (10-100, English, AI/tech): swipe deck, personalization.
- Owner/operator: runs n8n VPS, Jev budget, approves [Proposed] items, curates golden set.
- Build agents: `pipeline-worker` (n8n JSON, scraping nodes), `qa-tester` (verification), frontend developer. `spec-developer` must not edit `n8n/workflows/`.

## Functional Requirements

### Taxonomy and data
- **FR-001 Taxonomy single source** (PRD 4.1; DONE in SQL). Priority Must. The 15 keys and 4 formats are identical in CLAUDE.md, `supabase/`, `n8n/`, `src/`, `evals/`.
  - AC: GIVEN all layers, WHEN the alignment check runs, THEN every layer's key list equals the Constants list in the same order, and any diff fails QA.
- **FR-002 Status machine** (CLAUDE.md; DONE schema). Must. P1 inserts `pending_scoring`; P2 sets `ready`/`failed`; app reads only `ready`.
  - AC: WHEN an authenticated client selects articles, THEN only `status='ready'` rows return (RLS `articles_read_ready`).

### Auth and profile (PRD U1)
- **FR-010 Sign-in** Must. WHEN a user requests a magic link with a valid email, THEN Supabase sends it and the callback establishes a session.
- **FR-011 OAuth** Should. WHEN a user chooses the configured OAuth provider, THEN a session is established (provider: see OQ-3).
- **FR-012 Session persistence** Must. WHEN the app reopens within session validity, THEN the user lands on the deck without re-authenticating; unauthenticated users are redirected to sign-in.
- **FR-013 Auto profile** (DONE trigger `on_auth_user_created`). Must. WHEN a user is created in `auth.users`, THEN a `user_profiles` row exists with empty affinities and `swipe_count = 0`.

### Card deck (PRD U2, CLAUDE.md Card UX)
- **FR-020 Deck fetch** Must. WHEN the deck screen loads, THEN the client calls `get_personalized_deck` and renders one full-screen card at a time.
  - AC: IF fewer than 5 cards remain unswiped, THEN the client fetches the next page without blocking the current card; IF zero cards, THEN an empty state shows; IF the RPC errors, THEN a retry state shows.
- **FR-021 Card layout** Must. 9:16 card. Header: favicon + publisher + relative age + format pill + dwell ring (0->15s). Body: OG image else deterministic topic gradient, bold headline, ~280-char lead, top 2-3 topic chips with `%`. Dock: Dislike X, Read Full, Like heart.
  - AC: GIVEN `topic_weights`, THEN chips show the 2-3 highest weights as `round(weight*100)%`; GIVEN no image or load failure, THEN the gradient is derived deterministically from the top topic key (same article always same gradient); GIVEN lead > 280 chars, THEN it truncates at ~280 with ellipsis.
- **FR-022 Dwell tracking** Must. WHILE a card is the active visible card, THE client SHALL accumulate `dwell_ms` (paused when page hidden) and drive the ring 0->15s (caps at 15s; `dwell_ms` itself is not capped).
- **FR-023 Design language** Must. Editorial newsroom: serif/display headline, sans metadata, one dominant surface theme, one sharp accent; no Inter/Roboto defaults, no purple gradients; built through the `frontend-design` skill.

### Gestures and swipe capture (PRD U3, U4, 4.6)
- **FR-030 Like/dislike gestures** Must. Swipe right or heart = like; swipe left or X = dislike; implemented with pointer events only.
  - AC: WHEN pointer drag exceeds the commit threshold (OQ-9) horizontally, THEN card animates off and the action is recorded; IF below threshold, THEN card springs back and nothing is recorded.
- **FR-031 Double-tap like** Must. WHEN a double-tap occurs on the card, THEN a heart burst plays, `navigator.vibrate(30)` is called when supported (no error when absent), and a like is recorded.
- **FR-032 Record once** Must (DONE server idempotency). WHEN the client calls `record_swipe_and_update_profile(article_id, action, dwell_ms, opened_full)`, THEN exactly one `swipe_events` row exists per (user, article); a repeat returns `{duplicate:true}` and the UI treats it as success.
  - AC: IF the call fails on network error, THEN the client retries (queued) without double-advancing; IF P0002 (not ready), THEN the card is skipped silently.
- **FR-033 Profile writes only via RPC** Must (DONE). Clients have no insert/update/delete on `articles`, `user_profiles`, `swipe_events`.

### Read Full (PRD U5)
- **FR-040 Bottom sheet** Must. WHEN the user taps Read Full, THEN a bottom sheet opens showing stored `full_body`, and the client sets `opened_full = true` for that article's eventual swipe.
  - AC: GIVEN `full_body` null, THEN the sheet shows lead plus the source link and does not fail; GIVEN sheet open, THEN horizontal card gestures are suppressed and background scroll locks; closing returns to the same card with dwell still counting.
- **FR-041 Reward effect** Must. A like after opening the sheet yields r = +1.4 (server-computed).

### Personalization (PRD 4.5, U6; DONE in SQL)
- **FR-050 Reward** DONE. `swipe_reward` matches the Constants table at the boundaries 2499/2500 ms and 11999/12000 ms.
- **FR-051 Profile update** DONE. Topic affinity, format multiplier, exposure counts (+1 per topic present on swiped article), `swipe_count` updated in one transaction; values clipped.
- **FR-052 Deck ranking** DONE. 72h window, unseen only, decay exp(-age/24), `slot_kind` explore at positions 5, 10, ...; exploit fills the rest.
- **FR-053 Cold start** Must. IF a user has no affinity, THEN ranking degrades to recency (all scores 0, tie-break `published_at desc`); no onboarding picker (see OQ-4).

### Pipeline 1 ingest and gate (PRD 4.2)
- **FR-060 Feed polling** Must. Every 15 min, fetch the top 15 items of each feed: Hugging Face Daily Papers (sole research source; arXiv dropped); OpenAI; Anthropic; DeepMind; Hacker News; TechCrunch AI; VentureBeat AI; Ars Technica AI; The Verge AI; Wired AI; MIT Technology Review AI; Simon Willison; Import AI.
  - AC: IF one feed fails, THEN other feeds still process and the failure is logged.
- **FR-061 Canonicalize and dedupe** Must. Compute `url_hash = sha256(canonical_url)` and check Supabase before calling Jev.
  - AC: GIVEN an existing hash, THEN zero Jev calls are made for it; the same article seen in two feeds in one run inserts once.
- **FR-062 Gate** Must. Jev (`jev-1.14.0`) on title + lead; item survives only if all four conditions in Constants hold.
  - AC: GIVEN thresholds boundary values (0.70, 0.75, 0.65 exact), THEN 0.70 and 0.75 pass, 0.65 passes; GIVEN `noise`, THEN not stored.
- **FR-063 Insert survivors** Must. Insert with `status='pending_scoring'`, `content_format`, `jev_gate` audit JSON, `raw_rss_html` when present, `publisher`, `favicon_url`, `image_url`, `published_at`, via service role.
- **FR-064 Jev failure handling** Must. IF the Jev call errors or times out, THEN the item is not inserted and is retried next run (not marked `failed`).

### Pipeline 2 scoring and scraping (PRD 4.3)
- **FR-070 Claim batch** Must (DONE RPC `claim_pending_articles`). Every 5 min claim <= 15 rows by `published_at desc`, atomically with `skip locked`; stale claims re-claimable after 10 min; increments `scoring_attempts`.
- **FR-071 Scrape waterfall** Must. Tier 1 if RSS `content:encoded` > 1,200 chars after local strip; else tier 2; tier 3 only if tier 2 < 500 chars. Truncate `full_body` to 7,000 chars; record `scrape_tier`.
  - AC: GIVEN tier-1 content of 1,201 chars, THEN no HTTP fetch; GIVEN tier 2 = 499 chars, THEN jina is called; GIVEN tier 2 = 500, THEN not.
- **FR-072 Score** Must. 15 parallel `score` calls (one per topic key) on title + full_body (<=7,000); keep weight = score/3.0 only if confidence >= 0.45 and weight >= 0.25.
  - AC: GIVEN score 1 (0.333) THEN kept (>= 0.25); GIVEN score 0 THEN dropped; GIVEN confidence 0.44 THEN dropped; stored keys are subset of the 15 keys (DB check enforces).
- **FR-073 Finalize** Must. On success set `topic_weights`, `status='ready'`, `scored_at`. On scrape or Jev failure, leave `pending_scoring` for retry until `scoring_attempts` reaches max (OQ-5) then `status='failed'` with `failed_reason`.
- **FR-074 Batch limit** Must. Never exceed 15 rows per execution (proxy 502 timeouts).

### Pipeline 3 Git deployer (PRD 4.4)
- **FR-080 Webhook** Must. `POST /webhook/deploy-workflows` verifies `X-Hub-Signature-256` (HMAC SHA-256, constant-time compare); invalid or missing signature -> 401, nothing deployed.
- **FR-081 Change detection and fetch** Must. Only pushes to `main` touching `n8n/workflows/*.json` trigger deploys; fetch raw JSON from GitHub.
- **FR-082 Upsert and activate** Must. Strip `id`, `active`, `tags`, `pinData`, `versionId`; upsert (match by name) and activate through `http://localhost:5678/api/v1/workflows`.
  - AC: WHEN the same push is replayed, THEN no duplicate workflows are created.

### Eval harness (PRD 6, Delivery step 4)
- **FR-090 Golden set** Must. `evals/golden_articles.json` with owner-labelled articles: expected gate outcome, `content_format`, and expected topic keys/scores (only the 15 keys).
- **FR-091 Runner** Must. `node evals/run_jev_eval.mjs` calls Jev with `jev-1.14.0` using the same payload builders and thresholds as the pipelines; prints gate precision and topic agreement; exits non-zero below target (targets in NFR-040).
- **FR-092 Live contract smoke test** Must. A live call per primitive (`noul`, `choice`, `score`) verifies payload/response shapes; any API difference is fixed in CLAUDE.md "Jev contract" first.

### PWA / Android readiness (PRD U7)
- **FR-100 Manifest** Must. `public/manifest.json` valid (name, short_name, start_url, display standalone, theme/background colour, 192/512 icons incl. maskable).
- **FR-101 Safe areas** Must. Layout pads with `env(safe-area-inset-*)`.
- **FR-102 Tap targets** Must. All interactive elements >= 44x44px.
- **FR-103 Pointer events** Must. No touch/mouse event handlers for gestures.
- **FR-104 Service worker** Could. Offline shell only; no offline deck.
- **FR-105 Capacitor/TWA compatibility** Should. No dependence on server-only features that block wrapping (static-exportable client routes where feasible, https origin, Digital Asset Links doc placeholder). Wrapping itself is out of scope.

## Non-Functional Requirements

- **NFR-001 RPC latency** (PRD 5). `record_swipe_and_update_profile` and `get_personalized_deck` < 50 ms server time at beta scale (e.g., 100 users, ~2,000 ready articles in 72h).
- **NFR-002 Transition smoothness [P]** Should. Card transitions >= 55 fps on a mid-range Android.
- **NFR-010 Reliability** Pipelines coupled only via `articles.status`; P2 batch <= 15; failed rows retried then `failed`; claim lease 10 min.
- **NFR-011 Single VPS risk** (PRD 7.5). Could: document restore-from-Git procedure (Git is source of truth); no monitoring built.
- **NFR-020 Security** RLS on all three tables; anon has no access; articles readable only when `ready`; own profile/swipes only; no direct client writes; webhook signature verified; secrets only in env/n8n credentials; `.env.example` has names only; service-role key never in frontend bundle or `NEXT_PUBLIC_*`.
- **NFR-030 Cost** Infra $0 beyond Jev. Jev spend visible: log input chars/tokens per run. Monthly-cap alert [P] Could (OQ-6).
- **NFR-031 Model pinning** Every Jev payload (n8n, evals) contains `jev-1.14.0`; grep for `jev-latest` returns nothing.
- **NFR-040 Quality targets [P, owner to confirm]** Gate precision >= 90%; topic agreement >= 80% on golden set; median ingest-to-ready < 20 min; like-rate uplift after ~30 swipes (measured post-launch); D7 return (post-launch).
- **NFR-050 Accessibility** Should. Dock actions have accessible names; `prefers-reduced-motion` disables burst/spring animation; gestures have button equivalents (dock).
- **NFR-060 Compatibility** Latest Chrome Android and Safari iOS render the PWA correctly (iOS-specific work is a non-goal, so only no-regression).
- **NFR-070 Build health** `npm run typecheck`, `npm run lint`, `npm run build` pass; `node evals/run_jev_eval.mjs` runs.

## Constraints
Zero-cost stack (Vercel Hobby, Supabase Free, self-hosted n8n); English only; swipe events never go through n8n; all ranking/learning math in Postgres; Jev pinned; Next.js App Router + TS + Tailwind + Framer Motion; CLAUDE.md overrides stack suggestions from `spec-*` agents.

## Assumptions
- Migration 001 is final for beta; changes need a new migration (002+).
- Service-role key is used only by n8n.
- `canonical_url` is computed in n8n; DB only enforces hash shape/uniqueness.
- One swipe per article per user; no undo.

## Out of Scope (PRD non-goals, [Proposed list, confirm])
Non-English content; iOS-specific work; push notifications; social features; comments; editor-curated front page; payments; any ranking/learning outside Postgres; n8n in swipe handling. Also: topic-picker onboarding [P] (Won't), excerpt-only mode [P] (Won't unless OQ-2 answer changes), spend-cap alerting [P] (Could), VPS monitoring (Won't), Capacitor/TWA wrapping itself.

## Open Questions (with defaults so the build is not blocked)

| ID | Question | PRD ref | Default used |
|---|---|---|---|
| OQ-1 | Jev `noul`/`choice`/`score` payload and response shapes unverified | 7.1 | Build against owner-specified shapes in one shared builder per layer; Step 4 live smoke test (FR-092) decides; update CLAUDE.md, then fix builders. Blocks only live runs, not coding. |
| OQ-2 | Scraping legality/paywalls; show excerpt only? | 7.2 | Follow the brief: store and display `full_body` (<= 7,000 chars) in Read Full with a link to the original; revisit before any public launch. |
| OQ-3 | Which OAuth provider? | U1 | Magic link (Must) plus Google OAuth (Should); Google is dropped if provider setup blocks. |
| OQ-4 | Cold-start topic picker? | 7.4 | No (Won't); recency fallback. |
| OQ-5 | Max scoring attempts before `failed` | 5 | 3 attempts (`scoring_attempts >= 3` -> `failed`, reason recorded). |
| OQ-6 | Jev monthly spend cap | 5 [P] | None enforced; log per-run input size; owner sets cap later. |
| OQ-7 | Exposure definition | 7.3 | As implemented: +1 per topic present on each swiped article (like or dislike). |
| OQ-8 | Canonical URL rules | 4.2 | Lowercase host, strip fragment and `utm_*`/tracking params, strip trailing slash, resolve `https`; document in the n8n Code node and golden test. |
| OQ-9 | Swipe commit threshold, deck page size | 4.6 | Commit at >= 25% of card width or velocity > 500 px/s; deck page 20 (RPC max 50), prefetch when <= 5 remain. |
| OQ-10 | Empty `topic_weights` after threshold drops | 4.3 | Mark `ready` with `{}` (shows no chips, never explore-eligible, ranks by recency only for cold users). |
| OQ-11 | Dwell semantics | U3 | Active-card visible time, paused when tab hidden; time with sheet open counts. |
| OQ-12 | Retention/cleanup of old articles | none | None in beta (72h window already limits the deck). |
| OQ-13 | Gate/scoring load per run: 11 feeds x 15 items, Jev concurrency | 4.2 | Sequential per feed, <= 5 concurrent Jev calls; dedupe first keeps cost low. |
