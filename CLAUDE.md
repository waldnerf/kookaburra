# Kookaburra — Hyper-Personalized AI News App (Beta v1.1)

English-only AI & tech news. Small beta (10–100 users). Zero-cost stack. Android-ready PWA.

## Stack rules (non-negotiable)

| Layer | Choice | Rule |
|---|---|---|
| Frontend | Next.js App Router + TypeScript + Tailwind + Framer Motion on Vercel Hobby | PWA: `public/manifest.json`, `env(safe-area-inset-*)` padding, pointer events (not touch/mouse), min tap target 44×44px. Must wrap into Capacitor/TWA later. |
| UI | `frontend-design` skill for every UI component | Editorial newsroom look: distinctive serif/display headline + crisp sans metadata, ONE dominant surface theme, ONE sharp accent. No Inter/Roboto defaults, no purple gradients. |
| DB/Auth | Supabase Free (Postgres + JSONB + email/password auth + RLS) | All ranking and swipe-learning math lives in Postgres RPCs (<50ms). **Never route swipe events through n8n.** |
| Orchestration | Self-hosted n8n on Hostinger VPS (Docker) | Pipelines decoupled only via `articles.status`. Pipeline 2 batches of 10–15 rows (reverse-proxy 502 timeouts). |
| CD | Git is the source of truth: `n8n/workflows/*.json` | GitHub `push` to `main` → `n8n_git_deployer` webhook → upsert + activate via `http://localhost:5678/api/v1/workflows`. |
| LLM | OpenRouter Decisions API, **`perplexity/pplx-decider-v1.3:free`** | Always a pinned id, never a `~latest` alias. Override with env `DECISION_MODEL`. |

## Status machine

`articles.status`: `pending_scoring` → `ready` | `failed`. Pipeline 1 inserts `pending_scoring`; Pipeline 2 moves to `ready`/`failed`. The app only reads `ready`.

## The 15 topic keys (single source of truth)

Identical in `CLAUDE.md`, `n8n/`, `supabase/`, `src/`, `evals/`. Never rename, add, or reorder without updating all layers and the QA alignment check.

| # | Key | Scope |
|---|---|---|
| 1 | `foundation_models` | New LLM/multimodal releases, weights, benchmarks, capabilities |
| 2 | `agentic_workflows` | Autonomous agents, tool use, MCP, multi-agent orchestration |
| 3 | `inference_systems` | Serving, quantization, speculative decoding, vLLM, latency/cost |
| 4 | `ai_coding_devex` | AI code editors, coding agents, automated testing, SDLC tooling |
| 5 | `rag_knowledge_graphs` | RAG, embeddings, vector DBs, knowledge graphs |
| 6 | `enterprise_ai_roi` | Production deployments, change management, case studies, ROI |
| 7 | `ai_governance_safety` | Guardrails, evals, observability, red-teaming, alignment, control planes |
| 8 | `ai_regulation_policy` | EU AI Act, export controls, copyright lawsuits, government policy |
| 9 | `chips_compute_infra` | GPUs, ASICs, foundries, data center power, cloud capacity |
| 10 | `open_source_ecosystem` | Open-weight models, permissive licenses, local inference, frameworks |
| 11 | `robotics_embodied_ai` | Humanoids, VLA models, autonomous vehicles, physical AI |
| 12 | `multimodal_media_gen` | Image, video, audio, 3D generation and creative pipelines |
| 13 | `ai_funding_ma` | Venture rounds, acquisitions, acqui-hires, valuations |
| 14 | `cybersecurity_ai` | AI offensive/defensive security, prompt injection, vuln research |
| 15 | `scientific_ai` | AI for biology, drug discovery, materials, climate, mathematics |

Content formats (`articles.content_format`): `breaking_news`, `deep_analysis`, `paper`, `opinion`. (`noise` is rejected at the gate and never stored.)

## Decision model contract

- Endpoint: `POST https://openrouter.ai/api/v1/decisions`, `Authorization: Bearer $OPENROUTER_API_KEY`. Body: `{model, state, questions}`; response: `answers.<name>`.
- Question types used: `noul` (answer `noul`, 0–1), `choice` (`criteria` object, answer `choice`), `score` (`criteria` array of 4 levels, answer `score` 0–3 and optional `confidence`; fallback = highest of `probabilities`).
- Free-tier limits: 20 requests/min; 50/day, or 1,000/day after buying $10 of credits. So: one request per article per pipeline, 6s between requests, max 20 new articles per Pipeline 1 run, rejects remembered 14 days.
- Payload shapes follow OpenRouter's docs but are not yet verified live: run `node evals/run_eval.mjs --probe`, then check thresholds against the eval.

**Pipeline 1 gate** (input: `title` + `lead`). Article survives only if ALL hold:

| Field | Primitive | Pass condition |
|---|---|---|
| `is_substantive_news` | `noul` | ≥ 0.70 |
| `in_domain_universe` | `noul` | ≥ 0.75 |
| `is_pure_pr_puff` | `noul` | ≤ 0.65 |
| `content_format` | `choice` (`breaking_news`,`deep_analysis`,`paper`,`opinion`,`noise`) | ≠ `noise` |

**Pipeline 2 scoring** (input: `title` + `full_body` truncated to 7,000 chars). One request per article with 15 `score` questions, one per topic: `0` Unrelated, `1` Tangential, `2` Secondary theme, `3` Core subject.
`weight = score / 3.0`. Drop if `confidence < 0.45` or `weight < 0.25`. Store the sparse JSONB `{topic_key: weight}` in `articles.topic_weights`, set `status='ready'`.

## Ingest rules

- Dedup key: `articles.url_hash = sha256(canonical_url)` (hex, 64 chars). Check Supabase before calling the model.
- Feeds (top 15 items each): Hugging Face Daily Papers (sole research source; arXiv dropped), OpenAI, Anthropic, DeepMind, Hacker News, TechCrunch AI, VentureBeat AI, Ars Technica AI, The Verge AI, Wired AI, MIT Technology Review AI, Simon Willison, Import AI.
- 3-tier scraping waterfall (cheapest first): (1) RSS `<content:encoded>` stripped locally if > 1,200 chars; (2) HTTP GET + Readability/DOM extraction in an n8n Code node; (3) `GET https://r.jina.ai/<canonical_url>` only if tier 2 yields < 500 chars. Truncate `full_body` to 7,000 chars.
- Workflow cadence: A every 15 min; B every 5 min, batch of 15 ordered by `published_at desc`.

## Swipe learning (Postgres only)

Reward `r` (`record_swipe_and_update_profile`):

| Action | Condition | r |
|---|---|---|
| like | `dwell_ms >= 12000` or `opened_full` | +1.4 |
| like | otherwise | +1.0 |
| dislike | `dwell_ms >= 2500` | −0.45 |
| dislike | `dwell_ms < 2500` (snap reject) | −0.75 |

EMA update, with `a_k` = article topic weight, `u_k` = user topic affinity, `f_m` = user format multiplier:
- `u_k' = clip(u_k + 0.12 · r · a_k, −1.0, 1.0)`
- `f_m' = clip(f_m + 0.06 · r, 0.6, 1.4)`  (default `f_m = 1.0`)

Deck (`get_personalized_deck`): unseen `ready` articles from last 72h, `score = Σ(u_k·a_k) · f_m · exp(−age_hours/24)`. 80/20 mixer: every 5th slot is exploration = highest-weight (`a_k ≥ 0.80`) articles in topics where `topic_exposure_counts[k] < 5`; the rest are top exploitation scores.

## Card UX (9:16)

Header: favicon + publisher + relative age + format pill. **No visible timer or ring** (dwell is still measured silently and sent with the swipe). Body: OG image (else deterministic topic gradient), bold headline, ~280-char lead, top 2–3 topic chips with `%`. Dock: Dislike ✕ · Save 🔖 · Read Full ↗ · Like ♥.
Gestures: double-tap = Like (heart burst + `navigator.vibrate(30)`); swipe right = Like; swipe left = Dislike; Read Full = bottom sheet with `full_body` (`opened_full = true`). Save toggles a bookmark without advancing the card and is **not** a learning signal.

## Hot start, saves, admin (migration `002`)

- **Hot start:** `user_profiles.onboarded_at` null → `/welcome` picker (≥ 3 of the 15 topics, optional formats, or skip). RPC `set_initial_preferences(topics[], formats[])` sets `u_k = max(u_k, 0.5)` per chosen topic and `f_m = max(f_m, 1.15)` per chosen format; never touches exposure counts; empty arrays = skip.
- **Save for later:** `saved_articles(user_id, article_id, saved_at)`; RPCs `save_article`, `unsave_article`, `get_saved_articles` (RLS read-own; writes only via RPC); page `/saved`.
- **Preference history:** `preference_snapshots` gets one row per swipe (written inside `record_swipe_and_update_profile`) plus the onboarding seed.
- **Admin:** table `admin_users`; `is_admin()`; RPCs `admin_overview`, `admin_daily_activity`, `admin_list_users`, `admin_user_detail`, `admin_preference_history`, `admin_recent_swipes` all call `require_admin()` (errcode `42501`). Pages `/admin` and `/admin/users/[id]`. First admin is added by SQL: `insert into admin_users select id from auth.users where email = '…';`

## Spec-driven development (SDD)

Vendored from [zhsama/claude-sub-agent](https://github.com/zhsama/claude-sub-agent) @ `ff1f025` (prompts reviewed; Markdown only): 8 `spec-*` agents in `.claude/agents/` and `/agent-workflow` in `.claude/commands/`.
Use for new features: `spec-analyst` → `spec-architect` → `spec-planner` → `spec-developer` → `spec-reviewer`/`spec-tester` → `spec-validator`. Specs go in `.claude/specs/`.
**This file overrides any stack suggestion from those agents** (Supabase RPC logic, n8n via `pipeline-worker`, fixed 15 topic keys, decision model pinned). Use `pipeline-worker` and `qa-tester` for n8n and verification; do not let `spec-developer` edit `n8n/workflows/`.

## Repo layout

```
CLAUDE.md
docs/PRD.md                product requirements (CLAUDE.md wins on constants)
.claude/agents/            pipeline-worker.md, qa-tester.md
supabase/migrations/       001_initial_schema_and_rpcs.sql, 002_onboarding_saves_admin.sql
n8n/workflows/             pipeline_1_ingest_gate.json, pipeline_2_topic_scorer.json, n8n_git_deployer.json
evals/                     golden_articles.json, run_eval.mjs
src/app/ (/, /login, /welcome, /saved, /admin), src/components/swipe/, src/components/admin/, public/manifest.json, .env.example
```

## Working agreements

- Execute in order; verify each layer before the next. Report failures with output, never skip a failing check.
- Delegate n8n JSON + scraping code nodes to `pipeline-worker`; delegate verification to `qa-tester`.
- Secrets only via env/n8n credentials; never commit keys. `.env.example` lists names only.
- Commands: `npm run typecheck`, `npm run lint`, `npm run build`, `node evals/run_eval.mjs`.
