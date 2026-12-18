# User Stories

Legend: Priority MoSCoW; Size S/M/L; Layer supabase | n8n | frontend | evals | qa; Status DONE or TODO. FR/NFR refs are in `requirements.md`. Constants (keys, thresholds) are defined there and in CLAUDE.md; stories do not restate them. Build order: E5-DONE -> E9 (smoke test) -> E6/E7/E8 (via `pipeline-worker`) -> E1-E4, E10 (frontend) -> E11.

## E1 Auth & profile

### 1.1 Auto profile on signup [DONE]
As a reader I want a profile created when I sign up so that swipes can personalize my deck.
- WHEN a row is inserted in `auth.users` THEN `user_profiles` has a matching row.
- Must | S | deps: none | layer: supabase | FR-013

### 1.2 Supabase client and magic-link sign-in [TODO]
As a reader I want to sign in by emailed link so that I need no password.
- WHEN I submit a valid email THEN I see "check your email" and receive a link; WHEN I open it THEN I land on the deck with a session.
- IF the email is invalid or the request fails THEN an inline error shows.
- Only the anon key is in the client; env names listed in `.env.example`.
- Must | M | deps: Supabase project, 1.1 | layer: frontend | FR-010, NFR-020

### 1.3 OAuth sign-in [TODO]
As a reader I want one-tap OAuth so that sign-in is faster.
- WHEN I choose the provider (OQ-3 default Google) THEN a session is established and a profile exists.
- Should | S | deps: 1.2 | layer: frontend | FR-011

### 1.4 Session persistence, route guard, sign-out [TODO]
As a reader I want to stay signed in so that I do not re-authenticate every visit.
- WHEN I reopen the app with a valid session THEN I see the deck.
- IF unauthenticated THEN deck routes redirect to sign-in. WHEN I sign out THEN the session clears.
- Must | S | deps: 1.2 | layer: frontend | FR-012

## E2 Card deck UI

### 2.1 Editorial design system [TODO]
As a reader I want a distinctive newsroom look so that the app feels credible.
- Theme tokens (one dominant surface, one sharp accent), serif/display headline font, sans metadata font, loaded via `next/font`; no Inter/Roboto defaults, no purple gradients.
- Built using the `frontend-design` skill.
- Must | M | deps: none | layer: frontend | FR-023

### 2.2 Card component (9:16) [TODO]
As a reader I want one full-screen card at a time so that I can triage quickly.
- GIVEN a deck item THEN header, body, and dock render per FR-021; headline bold; lead truncated at ~280 chars.
- Relative age renders (`5m`, `3h`, `2d`); favicon falls back to publisher initial; format pill shows one of the four formats.
- Must | L | deps: 2.1 | layer: frontend | FR-021

### 2.3 Dwell ring and dwell timer hook [TODO]
As a reader I want a ring that fills over 15 s so that I see my reading time.
- WHILE card is active and page visible THEN `dwell_ms` accumulates; ring fills 0->15 s and holds full.
- WHEN page is hidden THEN the timer pauses.
- Must | S | deps: 2.2 | layer: frontend | FR-022

### 2.4 Topic chips with percent [TODO]
As a reader I want to see why a card is shown so that I trust the ranking.
- GIVEN `topic_weights` THEN top 2-3 keys render as human labels with `round(w*100)%`; zero keys -> no chips.
- Label map covers exactly the 15 keys (checked by QA alignment).
- Must | S | deps: 2.2 | layer: frontend | FR-021, FR-001

### 2.5 Image with deterministic topic gradient fallback [TODO]
As a reader I want a visual on every card so that the deck never looks broken.
- IF `image_url` missing or errors THEN a gradient derived from the top topic key (stable per article) shows; same input -> same output (unit test).
- Must | S | deps: 2.2 | layer: frontend | FR-021

### 2.6 Deck loading, prefetch, empty and error states [TODO]
As a reader I want a continuous deck so that swiping never stalls.
- WHEN the deck loads THEN `get_personalized_deck` (limit 20) populates; WHEN <= 5 remain THEN next page prefetches and de-duplicates by `article_id`.
- Empty -> "You're caught up" state; error -> retry button.
- Must | M | deps: 1.4, 2.2, 5.5 | layer: frontend | FR-020

### 2.7 Card stack transitions [TODO]
As a reader I want smooth card-to-card motion so that the app feels native.
- Framer Motion exit/enter; target >= 55 fps on mid-range Android; reduced-motion respected.
- Should | M | deps: 2.2, 3.1 | layer: frontend | NFR-002, NFR-050

## E3 Gestures & swipe capture

### 3.1 Pointer-event swipe left/right [TODO]
As a reader I want to swipe right to like and left to dislike so that triage is one gesture.
- WHEN drag passes the commit threshold THEN card exits and the action is recorded; ELSE springs back, no event.
- Uses pointer events with `touch-action` set so vertical scroll in sheet is unaffected; no touch/mouse handlers.
- Must | M | deps: 2.2 | layer: frontend | FR-030, FR-103

### 3.2 Double-tap like with heart burst and vibration [TODO]
As a reader I want to double-tap to like so that I can react one-handed.
- WHEN double-tap THEN heart burst plays, `navigator.vibrate(30)` called if available (no error otherwise), like recorded once.
- Must | S | deps: 2.2, 3.3 | layer: frontend | FR-031

### 3.3 Swipe recording client (RPC call, retry, idempotency) [TODO]
As a reader I want every swipe recorded exactly once so that my profile learns correctly.
- WHEN an action fires THEN client calls `record_swipe_and_update_profile(article_id, action, dwell_ms, opened_full)` and advances optimistically.
- IF network error THEN queued retry; IF `duplicate:true` THEN treated as success; IF P0002 THEN card skipped silently.
- Never calls n8n; no service-role key.
- Must | M | deps: 1.4, 5.2 | layer: frontend | FR-032

### 3.4 Dock Like and Dislike buttons [TODO]
As a reader I want visible buttons so that gestures are not the only way.
- Buttons >= 44x44 px, accessible names; trigger the same path as swipes (3.3).
- Must | S | deps: 2.2, 3.3 | layer: frontend | FR-030, FR-102, NFR-050

### 3.5 Keyboard and reduced-motion alternatives [TODO]
As a reader using assistive tech I want non-gesture controls so that I can use the deck.
- Arrow keys left/right trigger dislike/like on desktop; `prefers-reduced-motion` replaces burst and spring with fades.
- Could | S | deps: 3.4 | layer: frontend | NFR-050

## E4 Read Full sheet

### 4.1 Bottom sheet with full_body [TODO]
As a reader I want to read the full text without leaving so that I can decide to like.
- WHEN Read Full tapped THEN sheet opens with title, `full_body`, and source link; closes by drag-down, backdrop, or close button.
- IF `full_body` null THEN shows lead and source link.
- Must | M | deps: 2.2 | layer: frontend | FR-040

### 4.2 opened_full tracking [TODO]
As a reader I want my reading effort to count so that the app learns more strongly from articles I read.
- WHEN sheet opens THEN `opened_full=true` for that article; passed on the next swipe; like then yields r=+1.4 (verified by qa E2E against RPC result).
- Must | S | deps: 4.1, 3.3 | layer: frontend | FR-041

### 4.3 Gesture and scroll isolation [TODO]
As a reader I want scrolling inside the sheet not to swipe the card so that I do not like or dislike by accident.
- WHILE sheet open THEN card swipes/double-tap are disabled and background scroll locked; dwell continues.
- Must | S | deps: 4.1, 3.1 | layer: frontend | FR-040

## E5 Personalization loop (consume existing RPCs)

### 5.1 Reward function [DONE]
`swipe_reward` implements the reward table. Must | S | layer: supabase | FR-050

### 5.2 `record_swipe_and_update_profile` [DONE]
Idempotent, security definer, EMA updates for topic, format, exposure, `swipe_count`. Must | M | layer: supabase | FR-051, FR-032

### 5.3 `get_personalized_deck` [DONE]
72h, unseen, decay, every 5th slot explore, limit 1-50. Must | M | layer: supabase | FR-052

### 5.4 RLS and grants [DONE]
Read-only clients; anon revoked; `claim_pending_articles` service-role only. Must | S | layer: supabase | FR-033, NFR-020

### 5.5 Frontend deck integration [TODO]
As a reader I want the deck to reflect my taste so that the feed improves as I swipe.
- Typed wrapper for RPC rows (`slot_kind`, `position`, `topic_weights`); order preserved as returned; no client re-ranking.
- WHEN swipes accumulate THEN subsequent deck fetches exclude swiped articles (server-side).
- Must | S | deps: 2.6 | layer: frontend | FR-020, FR-052

### 5.6 Cold-start fallback verification [TODO]
As a new reader I want a sensible first deck so that I am not shown an empty feed.
- GIVEN zero affinity THEN deck is recency-ordered; explore slots still appear when eligible articles exist. Verified by qa; no new product scope (topic-picker is Won't).
- Must | S | deps: 5.3 | layer: qa | FR-053

### 5.7 Topic-picker onboarding [Proposed]
As a new reader I want to pick topics so that day one is personalized. Won't (needs owner confirmation; would write affinity outside the swipe RPC, which conflicts with NFR-020).
- Won't | M | layer: frontend | PRD 7.4

## E6 Pipeline 1 ingest/gate

### 6.1 Feed fetch and normalization [TODO]
As the owner I want the 11 source feeds polled so that the pool stays fresh.
- WHEN trigger fires every 15 min THEN top 15 items per feed normalized to {title, lead, url, publisher, favicon, image, published_at, raw_rss_html}.
- One feed failing does not stop the others.
- Must | L | deps: none | layer: n8n | FR-060

### 6.2 Canonical URL and hash dedupe [TODO]
As the owner I want duplicates skipped before spending tokens so that cost stays minimal.
- `url_hash = sha256(canonical_url)` (64 hex); existing hash -> dropped with zero Jev calls; in-run duplicates collapse.
- Must | M | deps: 6.1, 5.4 | layer: n8n | FR-061

### 6.3 Jev gate call [TODO]
As the owner I want only substantive in-domain news kept so that the deck has quality.
- Payload pins `jev-1.14.0`, input title + lead; four conditions per CLAUDE.md; boundary tests in 9.3 style fixtures.
- Must | M | deps: 6.2, 9.4 | layer: n8n | FR-062, NFR-031

### 6.4 Insert survivors [TODO]
As the owner I want gated articles stored as `pending_scoring` so that Pipeline 2 can pick them up.
- Insert via service role with `content_format`, `jev_gate`, `raw_rss_html`; unique-violation on `url_hash` treated as no-op.
- Must | S | deps: 6.3 | layer: n8n | FR-063

### 6.5 Error handling and retries [TODO]
As the owner I want transient Jev/network failures not to lose articles so that coverage is stable.
- IF Jev errors THEN item not inserted and re-evaluated next run; failures logged with feed and url.
- Must | S | deps: 6.3 | layer: n8n | FR-064

### 6.6 Workflow JSON, schedule, credentials [TODO]
As the owner I want Pipeline 1 versioned in Git so that deploys are reproducible.
- `n8n/workflows/pipeline_1_ingest_gate.json` created by `pipeline-worker`; schedule 15 min; secrets only via n8n credentials/env; no `jev-latest`; no keys in JSON.
- Must | M | deps: 6.1-6.5 | layer: n8n | NFR-020, NFR-031

### 6.7 Per-run cost/size log [TODO]
As the owner I want to see Jev input volume per run so that I can watch spend.
- Execution output includes items evaluated, gate pass count, total input chars. No alerting.
- Could | S | deps: 6.3 | layer: n8n | NFR-030

## E7 Pipeline 2 scoring/scraping

### 7.1 Claim batch [TODO consume DONE RPC]
As the owner I want atomic batches so that runs never double-score.
- Every 5 min call `claim_pending_articles(15)` via service role; never > 15 rows.
- Must | S | deps: 5.4 | layer: n8n | FR-070, FR-074

### 7.2 Tier 1 RSS extraction [TODO]
- IF stripped `content:encoded` > 1,200 chars THEN use it, `scrape_tier=1`, no HTTP fetch.
- Must | S | deps: 7.1 | layer: n8n | FR-071

### 7.3 Tier 2 HTTP + Readability Code node [TODO]
- Otherwise HTTP GET and Readability/DOM extraction in an n8n Code node; timeouts bounded; `scrape_tier=2`.
- Must | M | deps: 7.2 | layer: n8n | FR-071

### 7.4 Tier 3 Jina fallback [TODO]
- IF tier 2 < 500 chars THEN `GET https://r.jina.ai/<canonical_url>`; `scrape_tier=3`; result truncated to 7,000.
- Must | S | deps: 7.3 | layer: n8n | FR-071

### 7.5 Parallel topic scoring [TODO]
As the owner I want each article tagged with weighted topics so that ranking works.
- 15 parallel `score` calls with `jev-1.14.0` on title + truncated body; apply drop rules; output sparse map.
- Must | L | deps: 7.4, 9.4 | layer: n8n | FR-072

### 7.6 Finalize ready/failed with retry cap [TODO]
- Success -> `ready` + `topic_weights` + `scored_at`; failure -> stays `pending_scoring` until attempts cap (OQ-5) then `failed` + `failed_reason`.
- Must | M | deps: 7.5 | layer: n8n | FR-073

### 7.7 Workflow JSON and schedule [TODO]
- `n8n/workflows/pipeline_2_topic_scorer.json` by `pipeline-worker`; 5-min schedule; service-role credential via n8n; no secrets in JSON.
- Must | M | deps: 7.1-7.6 | layer: n8n | NFR-010, NFR-020

## E8 Git deployer

### 8.1 Webhook and signature verification [TODO]
- `POST /webhook/deploy-workflows`; HMAC `X-Hub-Signature-256` check, constant-time; invalid -> 401, no side effects.
- Must | M | deps: none | layer: n8n | FR-080

### 8.2 Change detection and raw fetch [TODO]
- Only `main` pushes touching `n8n/workflows/*.json`; fetch raw JSON for each changed file.
- Must | M | deps: 8.1 | layer: n8n | FR-081

### 8.3 Sanitize, upsert, activate [TODO]
- Strip `id/active/tags/pinData/versionId`; upsert by name; activate via `http://localhost:5678/api/v1/workflows`; replay creates no duplicates.
- Must | M | deps: 8.2 | layer: n8n | FR-082

### 8.4 Bootstrap runbook and workflow JSON [TODO]
- `n8n/workflows/n8n_git_deployer.json` plus short bootstrap steps (import once manually, set secrets, add GitHub webhook) in the `pipeline-worker` handoff notes.
- Must | S | deps: 8.1-8.3 | layer: n8n | FR-080-082

## E9 Jev eval harness

### 9.1 Golden articles set [TODO]
- `evals/golden_articles.json`: owner-reviewed articles with expected gate result, `content_format`, expected topic keys/scores; schema validated; keys only from the 15.
- Must | M | deps: owner review | layer: evals | FR-090

### 9.2 Eval runner [TODO]
- `node evals/run_jev_eval.mjs` imports same thresholds/payload shape as pipelines (shared constants file or identical literal verified by QA); reads key from env; reports gate precision/recall and topic agreement; non-zero exit below NFR-040 targets.
- Must | M | deps: 9.1, 9.4 | layer: evals | FR-091

### 9.3 Threshold boundary fixtures [TODO]
- Unit-style fixtures for gate (0.70/0.75/0.65) and scoring (0.45 confidence, 0.25 weight) logic that run offline without Jev.
- Should | S | deps: 9.2 | layer: evals | FR-062, FR-072

### 9.4 Live Jev smoke test (Step 4) [TODO]
- One live call each for `noul`, `choice`, `score`; record actual shapes; update CLAUDE.md Jev contract if different; blocks 6.3/7.5 final wiring only.
- Must | S | deps: Jev API key | layer: evals | FR-092, OQ-1

## E10 PWA / Android-readiness

### 10.1 Manifest and icons [TODO]
- Valid `public/manifest.json` with 192/512 and maskable icons, standalone, theme colors matching 2.1; linked in layout metadata.
- Must | S | deps: 2.1 | layer: frontend | FR-100

### 10.2 Safe-area and viewport handling [TODO]
- `viewport-fit=cover`; padding via `env(safe-area-inset-*)` on header and dock; 100dvh card height.
- Must | S | deps: 2.2 | layer: frontend | FR-101

### 10.3 Tap-target and pointer-event audit [TODO]
- All interactive elements >= 44x44 px; grep shows no `ontouch*`/`onmouse*` gesture handlers.
- Must | S | deps: 3.1, 3.4 | layer: qa | FR-102, FR-103

### 10.4 Capacitor/TWA readiness notes and optional service worker [TODO]
- Checklist: https origin, manifest, assetlinks placeholder, no server-only dependency for core screens. Optional offline shell service worker (Could).
- Should | S | deps: 10.1 | layer: frontend | FR-104, FR-105

## E11 QA & verification

### 11.1 CLAUDE.md and project conventions [DONE]
- Stack rules, constants, status machine, Jev contract, SDD workflow. Must | S | layer: qa

### 11.2 Subagents `pipeline-worker`, `qa-tester` and vendored `spec-*` agents [DONE]
- In `.claude/agents/`, `/agent-workflow` in `.claude/commands/`. Must | S | layer: qa

### 11.3 Migration 001 verification [DONE]
- Verified locally on Postgres 16. Re-run as regression after any schema change. Must | S | layer: supabase

### 11.4 Taxonomy alignment check [TODO]
- Script/grep compares the 15 keys (and order) across CLAUDE.md, `supabase/`, `n8n/`, `src/`, `evals/`; also asserts formats and absence of `jev-latest`.
- Must | S | deps: layers exist | layer: qa | FR-001, NFR-031

### 11.5 RPC behavior and latency tests [TODO]
- Against local PG: reward boundaries (2499/2500, 11999/12000), clip limits, idempotent repeat, explore every 5th slot, 72h cutoff, RLS denial for anon and cross-user reads; p95 < 50 ms on seeded data (NFR-001).
- Must | M | deps: 5.1-5.4 | layer: qa | FR-050-052, NFR-001, NFR-020

### 11.6 Frontend build gates and E2E swipe flow [TODO]
- `npm run typecheck`, `lint`, `build` pass; E2E: sign in -> deck -> swipe/double-tap/Read Full -> RPC rows verified once per article.
- Must | L | deps: E1-E4 | layer: qa | NFR-070, FR-030-041

### 11.7 Pipeline integration test and freshness [TODO]
- Seed feed items: dedupe skips known hash with no Jev call; gate rejects noise; P2 batch <= 15; tier thresholds; end-to-end ingest-to-`ready` < 20 min median over a sample.
- Must | L | deps: E6, E7 | layer: qa | FR-060-074, NFR-040

### 11.8 Security review [TODO]
- Secrets scan (no keys committed, service role absent from frontend bundle), webhook signature negative test, RLS re-check, `.env.example` names-only.
- Must | M | deps: E1, E8 | layer: qa | NFR-020

## Story counts

E1 4 | E2 7 | E3 5 | E4 3 | E5 7 | E6 7 | E7 7 | E8 4 | E9 4 | E10 4 | E11 8 = 60 stories.
DONE: 1.1, 5.1, 5.2, 5.3, 5.4, 11.1, 11.2, 11.3 (8). Proposed/Won't: 5.7. Could: 3.5, 6.7.
