# PRD — Kookaburra: Hyper-Personalized AI News App (Beta v1.2)

Status: Draft v1.2. Source: owner brief plus owner change requests of 2026-12-22 (hot start, admin dashboard, no timer, save for later). Items marked **[Proposed]** were added by Claude and need owner confirmation; everything else is from the brief. Implementation constants live in `CLAUDE.md` (it wins on numbers).

## 1. Problem & goal
AI/tech readers drown in feeds. Kookaburra gives each reader a short, swipeable deck of English-language AI & tech news that learns their taste from swipes, and lets them keep stories for later. A new reader states their interests up front so the first deck is already relevant. The owner can see how the product and each reader's taste evolve. Near-zero infrastructure cost.

## 2. Scope
- **Users:** closed beta, 10–100 users. English-only. Domain: AI & tech news across a fixed 15-topic taxonomy.
- **Platform:** mobile web app / PWA (Next.js on Vercel Hobby), designed to wrap into Android via Capacitor or TWA later. The admin dashboard is a responsive page in the same app (desktop-first).
- **Zero-cost constraint:** Vercel Hobby, Supabase Free, self-hosted n8n on a Hostinger VPS, free scraping tiers, and OpenRouter's free decision model (`perplexity/pplx-decider-v1.3:free`).

### Non-goals (beta)
Non-English content; iOS-specific work; push notifications; social features; comments; editor-curated front page; payments; any ranking or learning outside Postgres; n8n involvement in swipe handling; folders, tags or notes on saved articles; admin edits of user data. **[Proposed list — confirm]**

## 3. Users & stories
| ID | Story | Acceptance criteria |
|---|---|---|
| U1 | As a reader I sign in with email and password | Create account or sign in on `/login`; session persists; each user gets a profile row automatically |
| U2 | I see one full-screen card at a time | 9:16 layout; shows favicon, publisher, relative age, format pill, image or deterministic topic gradient, headline, ~280-char lead, 2–3 topic chips with %, bottom dock. **No visible timer or progress ring.** |
| U3 | I like by swipe right, double-tap, or ♥ | Double-tap triggers heart burst + `navigator.vibrate(30)`; event recorded once per article |
| U4 | I dislike by swipe left or ✕ | Recorded once per article |
| U5 | I read the full text | "Read Full ↗" opens bottom sheet with stored `full_body`; swipe records `opened_full = true` |
| U6 | My deck improves as I swipe | Liked topics rise in ranking; dislikes lower them; 1 in 5 cards is exploration |
| U7 | I install it on my phone | `manifest.json` valid; safe-area padding; tap targets ≥ 44×44px; pointer-event gestures |
| U8 | **Hot start:** on first sign-in I say what I care about | Before the first deck I see a one-screen picker of the 15 topics (and 4 formats); I must choose at least 3 topics or tap "Skip for now"; my choices seed my profile so the first deck is already personalised; I only see this once and can reopen it from the header |
| U9 | **Save for later:** I keep a story without deciding on it | A bookmark button on every card and in the Read Full sheet toggles saved; saving does not advance the card and does not count as a like or dislike; a **Saved** page lists my saved stories newest first, lets me read the full text, open the source, or remove them |
| A1 | **Admin:** I see how the whole product is doing | `/admin` shows totals (users, active users, swipes, like rate, saves), a 14-day activity chart, pipeline health, and article mix |
| A2 | **Admin:** I see each user's activity | A table of every user with signup date, last activity, swipes, likes, saves, top topics; opens a user detail page |
| A3 | **Admin:** I see how a user's preferences evolved | The user page charts their topic-affinity vector over their swipe history and shows their current vector and format multipliers |

## 4. Functional requirements

### 4.1 Taxonomy
Fifteen fixed keys, identical in every layer (see `CLAUDE.md`): `foundation_models`, `agentic_workflows`, `inference_systems`, `ai_coding_devex`, `rag_knowledge_graphs`, `enterprise_ai_roi`, `ai_governance_safety`, `ai_regulation_policy`, `chips_compute_infra`, `open_source_ecosystem`, `robotics_embodied_ai`, `multimodal_media_gen`, `ai_funding_ma`, `cybersecurity_ai`, `scientific_ai`.

### 4.2 Pipeline 1 — Ingest & gate (n8n, every 15 min)
- Poll feeds, top 15 items each: Hugging Face Daily Papers (sole research source; arXiv dropped), OpenAI, Anthropic, DeepMind, Hacker News, TechCrunch AI, VentureBeat AI, Ars Technica AI, The Verge AI, Wired AI, MIT Technology Review AI, Simon Willison, Import AI.
- Dedupe on `articles.url_hash = sha256(canonical_url)`.
- Decision-model gate on title + lead: `is_substantive_news` ≥ 0.70, `in_domain_universe` ≥ 0.75, `is_pure_pr_puff` ≤ 0.65, `content_format` ≠ `noise`.
- Insert survivors with `status = 'pending_scoring'`, storing `raw_rss_html` if present.

### 4.3 Pipeline 2 — Topic scorer (n8n, every 5 min, batch ≤ 15)
- Dequeue `pending_scoring` by `published_at desc`.
- 3-tier scrape: RSS `content:encoded` (> 1,200 chars) → HTTP GET + Readability (n8n Code node) → `r.jina.ai` only if tier 2 < 500 chars. Truncate `full_body` to 7,000 chars.
- Decision-model `score` on all 15 topics in one request (0–3); weight = score / 3; drop confidence < 0.45 or weight < 0.25; save sparse `topic_weights`; set `status = 'ready'` (or `failed`).

### 4.4 Pipeline 3 — Git deployer (n8n webhook)
`POST /webhook/deploy-workflows` on GitHub push to `main`: verify `X-Hub-Signature-256`, detect changes under `n8n/workflows/*.json`, fetch raw JSON, strip `id/active/tags/pinData/versionId`, upsert + activate via local n8n API. Git is the single source of truth.

### 4.5 Personalization (Postgres RPCs, < 50 ms)
- Reward `r`: like with dwell ≥ 12 s or opened full = +1.4; like = +1.0; dislike with dwell ≥ 2.5 s = −0.45; dislike under 2.5 s = −0.75. Dwell is still measured silently in the client (no visible timer) and sent with the swipe.
- Profile EMA: `u_k' = clip(u_k + 0.12·r·a_k, −1, 1)`; `f_m' = clip(f_m + 0.06·r, 0.6, 1.4)`.
- Deck: unseen `ready` articles from the last 72 h, score = `Σ(u_k·a_k) · f_m · exp(−age_h/24)`. 80% exploitation; every 5th slot exploration (weight ≥ 0.80 in topics with exposure count < 5).
- Saving an article is **not** a learning signal in beta. **[Proposed — open question 8]**

### 4.6 Gestures
Double-tap = like; swipe right = like; swipe left = dislike; Read Full = bottom sheet; bookmark button = save / unsave (no card change).

### 4.7 Hot start (onboarding)
- **Trigger:** a signed-in user whose `user_profiles.onboarded_at` is null is sent from `/` to `/welcome` before any deck loads.
- **Screen:** headline "What do you want to read about?"; 15 topic tiles (label plus one-line scope from the taxonomy); at least 3 must be chosen to continue; an optional second row picks preferred formats (breaking news, analysis, papers, opinion); a **Skip for now** link.
- **Seeding (Postgres only, RPC `set_initial_preferences`):** each chosen topic starts at affinity `u_k = 0.5` (never lowers an existing higher value); each chosen format starts at multiplier `f_m = 1.15`; unchosen topics stay at 0; `onboarded_at` is set. Exposure counts are not touched, so exploration still shows new territory. Skipping sets `onboarded_at` only.
- **Re-entry:** a header link "Interests" reopens the picker; re-submitting only raises affinities, it never erases learned dislikes.
- **History:** the seed is recorded as the first point of the user's preference history (source `onboarding`).

### 4.8 Save for later
- **Data:** table `saved_articles (user_id, article_id, saved_at)`, one row per user and article; RLS lets a user read only their own rows; writes only through RPCs `save_article` / `unsave_article` (idempotent).
- **Card:** a bookmark button in the dock (between ✕ and Read Full) and in the Read Full sheet; filled when saved; toggling is optimistic and reverts on error; it never advances the card.
- **Saved page `/saved`:** newest saved first, each row shows publisher, age, headline and lead; tapping opens the Read Full sheet; a row action removes it; empty state "Nothing saved yet." Saved articles stay available as long as the article row exists (not limited to the 72 h deck window).
- A saved article still appears in the deck until the user swipes it. **[Proposed]**

### 4.9 Admin dashboard (`/admin`)
- **Access:** only users listed in table `admin_users`. Every admin RPC checks `is_admin()` and raises `42501` otherwise; non-admins who open `/admin` see "Not authorised". The first admin is added by SQL (owner action). No admin writes in beta.
- **Overview tab:**
  - Tiles: total users, new users (7 d), active users (24 h / 7 d), total swipes, swipes (24 h), like rate, saves, onboarded share, average swipes per user.
  - 14-day chart: swipes (likes vs dislikes), active users, signups, saves per day.
  - Content: `ready` / `pending_scoring` / `failed` counts, ready in last 24 h, median ingest-to-ready minutes, newest article age; article mix by format, by publisher, and by topic.
- **Users tab:** table (email, signed up, last swipe, swipes, like rate, saves, onboarded, top 3 topics), sortable by activity; row opens the user page.
- **User page:** current topic-affinity vector (15 bars, −1…+1) and format multipliers; **evolution chart** — topic affinity versus swipe number for the user's strongest topics, with the onboarding seed as point 0; recent swipes (headline, action, dwell, time); saved list count.
- **History storage:** table `preference_snapshots (user_id, swipe_count, topic_affinity, format_affinity, source, created_at)`, one row per swipe plus the onboarding seed, written inside the existing swipe RPC. Admin-only read via RPC.
- **Privacy:** the admin sees emails and swipe history of beta users; the sign-up page tells users that usage is analysed to improve the product. **[Proposed — owner to confirm wording]**

## 5. Non-functional requirements
- **Performance:** ranking and swipe RPCs < 50 ms (the added snapshot insert must stay inside this). Admin RPCs < 500 ms at 100 users. **[Proposed]** card-to-card transition ≥ 55 fps on a mid-range Android.
- **Reliability:** pipelines decoupled via `articles.status`; Pipeline 2 batches ≤ 15 to avoid 502 timeouts from the reverse proxy; failed rows are retried and then marked `failed`.
- **Security:** RLS on all tables; users read only `ready` articles and their own profile, swipes and saves; profile writes only via RPCs; admin data only via `is_admin()`-checked security-definer RPCs, never table grants; secrets only in env/n8n credentials; webhook signature verified.
- **Cost:** infra $0; the free decision model is limited to 50 requests a day, 1,000 with $10 of credits. **[Proposed]** snapshot retention: keep all in beta (about 0.5 KB per swipe), revisit at 100 users.
- **Model pinning:** the decision model is always a pinned id (`perplexity/pplx-decider-v1.3:free`), overridable with `DECISION_MODEL`.
- **Design:** editorial newsroom look, serif/display headline + crisp sans metadata, one dominant surface theme, one sharp accent; no Inter/Roboto defaults, no purple gradients. Admin pages use the same palette, with data colours kept to the accent plus neutral tones.

## 6. Success metrics **[Proposed — owner to confirm targets]**
- Gate precision: ≥ 90% of sampled `ready` articles judged on-topic by owner (via `evals/golden_articles.json`).
- Topic scoring agreement with golden set: ≥ 80%.
- **Hot start:** ≥ 80% of new users complete the picker rather than skip; like rate on the first 10 cards is higher for onboarded users than skipped users.
- Median new-user like rate rises after ~30 swipes versus first 10.
- **Save for later:** ≥ 20% of active users save at least one article per week; share of saved articles later opened.
- Pipeline freshness: median ingest-to-`ready` latency < 20 min (shown on the admin dashboard).
- D7 return rate among beta users (shown on the admin dashboard once data exists).

## 7. Risks & open questions
1. The OpenRouter Decisions API payload shapes (`noul`, `choice`, `score`) follow the docs but are verified only by the live pipeline run; check thresholds with `node evals/run_eval.mjs`.
2. Scraping legality/robots and paywalls for tier 2/3 (full text is stored and re-displayed in-app). **[Proposed]** decide whether to show an excerpt only.
3. Definition of "exposure" for the explore rule: currently one count per topic present on each swiped article. Hot start does not change exposure counts.
4. Cold start is addressed by the hot-start picker; users who skip still start with recency ranking.
5. n8n on a single VPS is a single point of failure; no monitoring defined beyond the admin pipeline-health tiles.
6. Hostinger reverse proxy timeouts constrain batch size and the workflow runtime.
7. Without a visible timer, dwell is the only passive signal and users cannot see it; if dwell proves noisy, consider replacing it with explicit "opened full" only.
8. Should a save count as a mild positive signal (for example r = +0.5)? Left out of v1.2 to keep learning explainable.
9. Seed strength (0.5 topics, 1.15 formats) is a guess; tune from the admin evolution charts after the first beta week.
10. Snapshot-per-swipe storage grows linearly; add a retention job if the free database nears its limit.

## 8. Delivery plan
Original (done): 1. `CLAUDE.md`. 2. Agents. 3. Supabase migration + RPCs. 4. Decision-model eval harness. 5. n8n workflows. 6. Next.js PWA. 7. QA.
v1.2 (this change): 8. PRD update. 9. Migration `002` (onboarding, saves, preference snapshots, admin RPCs). 10. Hot-start screen, timer removed, save button and Saved page. 11. Admin dashboard. 12. SQL, lib and e2e tests updated. 13. First admin added by SQL after the owner signs up.
