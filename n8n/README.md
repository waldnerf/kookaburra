# Kookaburra n8n layer

Workflows in `workflows/` are generated from Code-node sources in `code/` by `node n8n/build_workflows.mjs` (shared adapter `code/_decision_adapter.js` mirrors `evals/run_eval.mjs`; fix adapters there first, then rebuild). Commit the regenerated JSON.

## n8n environment (container env)

| Var | Purpose |
|---|---|
| `SUPABASE_URL` | e.g. `https://<ref>.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | service role (Pipelines 1, 2 only) |
| (no variable) | the OpenRouter key is an n8n credential of type OpenRouter; its id/name are set in `build_workflows.mjs` |
| `DECISION_MODEL` | optional; overrides `perplexity/pplx-decider-v1.3:free` |
| `GITHUB_WEBHOOK_SECRET` | HMAC secret shared with the GitHub webhook |
| `N8N_API_KEY` | n8n public API key (Settings > n8n API) used by the deployer |
| `GITHUB_TOKEN` | optional; read-only token if the repo is private |
| `N8N_API_BASE` | optional, default `http://localhost:5678/api/v1` |
| `NODE_FUNCTION_ALLOW_BUILTIN=crypto` | Code nodes use Node `crypto` (sha256, HMAC) |
| `N8N_BLOCK_ENV_ACCESS_IN_NODE=false` | lets nodes read `$env.*` (default is blocked in n8n 2.x) |

No external npm packages are needed (`NODE_FUNCTION_ALLOW_EXTERNAL` can stay empty). Secrets are read only via `$env`; none are in the JSON. Optional: move them to n8n credentials by swapping the header expressions.

## Import and bootstrap

1. Set the env vars above, restart n8n. Apply `supabase/migrations/001_*.sql` first.
2. Import once by hand: `n8n_git_deployer.json` (UI: Import from file), then activate it. Webhook URL: `https://<your-n8n-host>/webhook/deploy-workflows` (production URL, not `webhook-test`).
3. GitHub repo > Settings > Webhooks > Add: payload URL above, content type `application/json`, secret = `GITHUB_WEBHOOK_SECRET`, event "Just the push event". Reverse proxy must pass the body unmodified.
4. Push to `main`. The deployer verifies `X-Hub-Signature-256` (constant-time HMAC over the raw body; 401 otherwise), replies 202, then for each added/modified `n8n/workflows/*.json` in a `refs/heads/main` push fetches the raw file at the pushed commit, strips `id/active/tags/pinData/versionId`, upserts by workflow `name` via the n8n API and activates it. Replays update in place. Pipelines 1 and 2 are thus deployed by pushing; no manual import needed.
5. Limits: GitHub lists at most 20 commits per push payload; for larger pushes the compare API is consulted (needs network to api.github.com). Deleted workflow files are not removed from n8n.

## Behaviour notes

- Pipeline 1 (15 min): 13 feeds (fetched inside the `Parse Feeds` Code node, 15s timeout, 4 concurrent) -> top 15 each -> canonical URL (https, lowercase host, no fragment, no `utm_*`/fbclid/gclid/mc_*, no trailing slash) -> sha256 -> existing-hash check against Supabase (no model call for known hashes) -> skip remembered rejects, newest 20 -> gate (1 request per article, 6s apart) -> insert `pending_scoring` with `Prefer: resolution=ignore-duplicates`. Model failure = not inserted, retried next run. Run stats (`GATE_STATS`, `DEDUPE`, `FEED_*`) go to the Code-node console log; `_run_stats` is attached to the first inserted item.
- Pipeline 2 (5 min): `claim_pending_articles` (limit 15) -> scrape waterfall (tier 1 >1,200 chars, tier 2 HTTP + readability-lite, tier 3 `r.jina.ai` only if tier 2 < 500) -> 1 request per article with 15 `score` questions, 6s apart -> PATCH `full_body`, `scrape_tier`, `topic_weights`, `status='ready'`, `scored_at`. Failures: row stays `pending_scoring` (lease expires after 10 min) until `scoring_attempts >= 3`, then `failed` + `failed_reason`. Empty weights => `ready` with `{}`. If tier 2 finds an `og:image` and the row has none, `image_url` is set.

## Feed fallbacks

A feed may carry `fallback_urls` (https only) in `code/p1_feed_list.js`. Per feed, `Parse Feeds` tries `url`, then each fallback in order, stopping at the first that returns 2xx and parses to >=1 item (a non-2xx, timeout, network error or zero-item feed moves on to the next URL). Each emitted item carries in-flight `feed_url_used` and `feed_used_fallback` (not in the insert `row`; no DB change). Console log per feed: `FEED_OK <id> primary|FALLBACK <url> ...` or `FEED_FAILED <id> attempts [...]`; a dead feed never fails the run.

Configured: `hf_papers` -> `https://papers.takara.ai/api/feed`; `anthropic` -> `https://travino.github.io/feeds/feed_anthropic.xml`. All fallbacks are unverified community mirrors; check them before relying on them. Other feeds have none.

## Feed URLs: confirmation status

None were verified over the network at build time. Higher confidence: TechCrunch, VentureBeat, Simon Willison atom, Import AI substack, OpenAI `openai.com/news/rss.xml`, DeepMind `deepmind.google/blog/rss.xml`. **Unconfirmed, check before relying on them:** Hugging Face Daily Papers (no official RSS; uses community feed `jamesg.blog/hf-papers.xml`), Anthropic (no official RSS; uses community-generated `Olshansk/rss-feeds` GitHub-raw feed), Hacker News (`hnrss.org/newest?q=AI+OR+LLM&points=100`; query syntax assumed), Ars Technica (`arstechnica.com/ai/feed/`), and the press feeds added later from third-party directory listings, not publisher pages: The Verge (`theverge.com/rss/ai-artificial-intelligence/index.xml`), Wired (`wired.com/feed/tag/ai/latest/rss`), MIT Technology Review (`technologyreview.com/topic/artificial-intelligence/feed`). arXiv was removed on purpose (volume/science-heavy). A dead feed only logs `FEED_FAILED`; others continue. Edit `code/p1_feed_list.js` and rebuild.

## Checks

```
node n8n/build_workflows.mjs      # regenerate JSON
node n8n/tests/static_checks.mjs  # JSON parse, node --check on all Code nodes, pinned model
node n8n/tests/run_tests.mjs      # stubbed unit runs of the Code-node logic (needs Node 18+)
```

Request/response shapes follow the OpenRouter Decisions API docs but are unverified: run `OPENROUTER_API_KEY=... node evals/run_eval.mjs --probe`.
