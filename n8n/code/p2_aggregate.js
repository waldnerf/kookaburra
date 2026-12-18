// Pipeline 2 / Aggregate Scores: per article, parse its 15 Jev responses, apply drop rules (sparseWeights),
// emit PATCH body. Any missing/failed topic call => whole article is a failure (no partial weights).
// OQ-10: empty weights => status 'ready' with {}. OQ-5: failure at attempts >= 3 => 'failed'.
// @@JEV_ADAPTER@@
const MAX_ATTEMPTS = 3;
const articles = $('Scrape Waterfall').all().map((i) => i.json).filter((a) => !a.scrape_error);
const sources = $('Build Score Payloads').all();
const per = {}; // id -> { topic: {score,confidence} | {error} }
$input.all().forEach((res, i) => {
  const p = res.pairedItem;
  const idx = typeof p === 'number' ? p : (p && typeof p.item === 'number' ? p.item : i);
  const src = sources[idx] && sources[idx].json;
  if (!src) return;
  per[src.id] = per[src.id] || {};
  try {
    if (!res.json || res.json.error) throw new Error('jev call failed: ' + JSON.stringify(res.json && res.json.error).slice(0, 200));
    per[src.id][src.topic] = parseScoreResponse(res.json, src.topic);
  } catch (e) { per[src.id][src.topic] = { error: String(e.message).slice(0, 200) }; }
});
const out = [];
let ready = 0, failed = 0;
for (const a of articles) {
  const m = per[a.id] || {};
  const bad = TOPIC_KEYS.filter((k) => !m[k] || m[k].error);
  let patch;
  if (bad.length) {
    patch = { failed_reason: ('jev_scoring_failed: ' + bad.length + ' topics (' + bad.slice(0, 3).join(',') + ') ' + (m[bad[0]] && m[bad[0]].error || 'no response')).slice(0, 500) };
    if ((a.scoring_attempts || 0) >= MAX_ATTEMPTS) patch.status = 'failed';
    failed++;
  } else {
    patch = {
      full_body: String(a.full_body).slice(0, SCORE.body_max_chars),
      scrape_tier: a.scrape_tier,
      topic_weights: sparseWeights(m),
      status: 'ready',
      scored_at: new Date().toISOString(),
      failed_reason: null,
    };
    if (!a.image_url && a.found_image) patch.image_url = a.found_image;
    ready++;
  }
  out.push({ json: { id: a.id, patch } });
}
console.log('SCORE_STATS ready', ready, 'jev_failed', failed);
return out;
