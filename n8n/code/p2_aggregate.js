// Pipeline 2 / Aggregate Scores: parse each article's response, apply drop rules (sparseWeights), emit PATCH body.
// Any missing topic answer => whole article is a failure (no partial weights).
// OQ-10: empty weights => status 'ready' with {}. OQ-5: failure at attempts >= 3 => 'failed'.
// Rate limits never mark an article 'failed': it stays pending and is retried.
// @@ADAPTER@@
const MAX_ATTEMPTS = 3;
const articles = $('Scrape Waterfall').all().map((i) => i.json).filter((a) => !a.scrape_error);
const sources = $('Build Score Payloads').all();
const per = {}; // id -> { weights: {topic: {score,confidence}} } | { error }
$input.all().forEach((res, i) => {
  const p = res.pairedItem;
  const idx = typeof p === 'number' ? p : (p && typeof p.item === 'number' ? p.item : i);
  const src = sources[idx] && sources[idx].json;
  if (!src) return;
  try {
    if (!res.json || res.json.error) throw new Error('decision call failed: ' + JSON.stringify(res.json && res.json.error).slice(0, 200));
    per[src.id] = { topics: parseScoreResponse(res.json) };
  } catch (e) { per[src.id] = { error: String(e.message).slice(0, 300) }; }
});
const out = [];
let ready = 0, failed = 0;
for (const a of articles) {
  const m = per[a.id] || { error: 'no response' };
  let patch;
  if (m.error) {
    patch = { failed_reason: ('scoring_failed: ' + m.error).slice(0, 500) };
    const rateLimited = /429|rate.?limit|too many requests/i.test(m.error);
    if (!rateLimited && (a.scoring_attempts || 0) >= MAX_ATTEMPTS) patch.status = 'failed';
    failed++;
  } else {
    patch = {
      full_body: String(a.full_body).slice(0, SCORE.body_max_chars),
      scrape_tier: a.scrape_tier,
      topic_weights: sparseWeights(m.topics),
      status: 'ready',
      scored_at: new Date().toISOString(),
      failed_reason: null,
    };
    if (!a.image_url && a.found_image) patch.image_url = a.found_image;
    ready++;
  }
  out.push({ json: { id: a.id, patch } });
}
console.log('SCORE_STATS ready', ready, 'model_failed', failed);
return out;
