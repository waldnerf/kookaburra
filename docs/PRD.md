# PRD — Kookaburra: Hyper-Personalized AI News App (Beta v1.1)

Status: Draft v1.1. Source: owner brief. Items marked **[Proposed]** were added by Claude and need owner confirmation; everything else is from the brief. Implementation constants live in `CLAUDE.md` (it wins on numbers).

## 1. Problem & goal
AI/tech readers drown in feeds. Kookaburra gives each reader a short, swipeable deck of English-language AI & tech news that learns their taste from swipes and dwell time, at near-zero infrastructure cost.

## 2. Scope
- **Users:** closed beta, 10–100 users. English-only. Domain: AI & tech news across a fixed 15-topic taxonomy.
- **Platform:** mobile web app / PWA (Next.js on Vercel Hobby), designed to wrap into Android via Capacitor or TWA later.
- **Zero-cost constraint:** Vercel Hobby, Supabase Free, self-hosted n8n on a Hostinger VPS, free scraping tiers; only paid line item is Jev ($0.042 / 1M input tokens).

### Non-goals (beta)
Non-English content; iOS-specific work; push notifications; social features; comments; editor-curated front page; payments; any ranking or learning outside Postgres; n8n involvement in swipe handling. **[Proposed list — confirm]**

## 3. Users & stories
| ID | Story | Acceptance criteria |
|---|---|---|
| U1 | As a reader I sign in with a magic link or OAuth | Session persists; each user gets a profile row automatically |
| U2 | I see one full-screen card at a time | 9:16 layout; shows favicon, publisher, relative age, format pill, dwell ring (0→15s), image or deterministic topic gradient, headline, ~280-char lead, 2–3 topic chips with %, bottom dock |
| U3 | I like by swipe right, double-tap, or ♥ | Double-tap triggers heart burst + `navigator.vibrate(30)`; event recorded once per article |
| U4 | I dislike by swipe left or ✕ | Recorded once per article |
| U5 | I read the full text | "Read Full ↗" opens bottom sheet with stored `full_body`; swipe records `opened_full = true` |
| U6 | My deck improves as I swipe | Liked topics rise in ranking; dislikes lower them; 1 in 5 cards is exploration |
| U7 | I install it on my phone | `manifest.json` valid; safe-area padding; tap targets ≥ 44×44px; pointer-event gestures |

## 4. Functional requirements

### 4.1 Taxonomy
Fifteen fixed keys, identical in every layer (see `CLAUDE.md`): `foundation_models`, `agentic_workflows`, `inference_systems`, `ai_coding_devex`, `rag_knowledge_graphs`, `enterprise_ai_roi`, `ai_governance_safety`, `ai_regulation_policy`, `chips_compute_infra`, `open_source_ecosystem`, `robotics_embodied_ai`, `multimodal_media_gen`, `ai_funding_ma`, `cybersecurity_ai`, `scientific_ai`.

### 4.2 Pipeline 1 — Ingest & gate (n8n, every 15 min)
- Poll feeds, top 15 items each: Hugging Face Daily Papers (sole research source; arXiv dropped), OpenAI, Anthropic, DeepMind, Hacker News, TechCrunch AI, VentureBeat AI, Ars Technica AI, The Verge AI, Wired AI, MIT Technology Review AI, Simon Willison, Import AI.
- Dedupe on `articles.url_hash = sha256(canonical_url)`.
- Jev gate on title + lead: `is_substantive_news` ≥ 0.70, `in_domain_universe` ≥ 0.75, `is_pure_pr_puff` ≤ 0.65, `content_format` ≠ `noise`.
- Insert survivors with `status = 'pending_scoring'`, storing `raw_rss_html` if present.

### 4.3 Pipeline 2 — Topic scorer (n8n, every 5 min, batch ≤ 15)
- Dequeue `pending_scoring` by `published_at desc`.
- 3-tier scrape: RSS `content:encoded` (> 1,200 chars) → HTTP GET + Readability (n8n Code node) → `r.jina.ai` only if tier 2 < 500 chars. Truncate `full_body` to 7,000 chars.
- Jev `score` on all 15 topics in parallel (0–3); weight = score / 3; drop confidence < 0.45 or weight < 0.25; save sparse `topic_weights`; set `status = 'ready'` (or `failed`).

### 4.4 Pipeline 3 — Git deployer (n8n webhook)
`POST /webhook/deploy-workflows` on GitHub push to `main`: verify `X-Hub-Signature-256`, detect changes under `n8n/workflows/*.json`, fetch raw JSON, strip `id/active/tags/pinData/versionId`, upsert + activate via local n8n API. Git is the single source of truth.

### 4.5 Personalization (Postgres RPCs, < 50 ms)
- Reward `r`: like with dwell ≥ 12 s or opened full = +1.4; like = +1.0; dislike with dwell ≥ 2.5 s = −0.45; dislike under 2.5 s = −0.75.
- Profile EMA: `u_k' = clip(u_k + 0.12·r·a_k, −1, 1)`; `f_m' = clip(f_m + 0.06·r, 0.6, 1.4)`.
- Deck: unseen `ready` articles from the last 72 h, score = `Σ(u_k·a_k) · f_m · exp(−age_h/24)`. 80% exploitation; every 5th slot exploration (weight ≥ 0.80 in topics with exposure count < 5).

### 4.6 Gestures
Double-tap = like; swipe right = like; swipe left = dislike; Read Full = bottom sheet.

## 5. Non-functional requirements
- **Performance:** ranking and swipe RPCs < 50 ms. **[Proposed]** card-to-card transition ≥ 55 fps on a mid-range Android.
- **Reliability:** pipelines decoupled via `articles.status`; Pipeline 2 batches ≤ 15 to avoid 502 timeouts from the reverse proxy; failed rows are retried and then marked `failed`.
- **Security:** RLS on all tables; users read only `ready` articles and their own profile/swipes; profile writes only via the swipe RPC; secrets only in env/n8n credentials; webhook signature verified.
- **Cost:** infra $0 beyond Jev usage. **[Proposed]** alert if Jev spend > a set monthly cap (owner to set).
- **Model pinning:** Jev always `jev-1.14.0`.
- **Design:** editorial newsroom look, serif/display headline + crisp sans metadata, one dominant surface theme, one sharp accent; no Inter/Roboto defaults, no purple gradients.

## 6. Success metrics **[Proposed — owner to confirm targets]**
- Gate precision: ≥ 90% of sampled `ready` articles judged on-topic by owner (via `evals/golden_articles.json`).
- Topic scoring agreement with golden set: ≥ 80%.
- Median new-user like rate rises after ~30 swipes versus first 10.
- Pipeline freshness: median ingest-to-`ready` latency < 20 min.
- D7 return rate among beta users.

## 7. Risks & open questions
1. Jev primitive payload shapes (`noul`, `choice`, `score`) are unverified against TypeSafe docs; to be settled in the Step 4 smoke test.
2. Scraping legality/robots and paywalls for tier 2/3 (full text is stored and re-displayed in-app). **[Proposed]** decide whether to show an excerpt only.
3. Definition of "exposure" for the explore rule: currently one count per topic present on each swiped article.
4. Cold start: new users have zero affinity, so ranking falls back to recency until first swipes. **[Proposed]** optional topic-picker onboarding.
5. n8n on a single VPS is a single point of failure; no monitoring defined.
6. Hostinger reverse proxy timeouts constrain batch size and the workflow runtime.

## 8. Delivery plan (from brief)
1. `CLAUDE.md`. 2. Agents (`pipeline-worker`, `qa-tester`). 3. Supabase migration + RPCs. 4. Jev eval harness. 5. n8n workflows via `pipeline-worker`. 6. Next.js PWA. 7. QA via `qa-tester`.
Steps 1–3 are done; migration verified locally on Postgres 16.
