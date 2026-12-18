// Pipeline 1 / Apply Gate: parse Jev responses, keep survivors (all four conditions), build insert rows.
// Jev failure => article not inserted, re-evaluated next run (hash not stored).
// @@JEV_ADAPTER@@
const sources = $('Build Gate Payload').all();
const results = $input.all();
let evaluated = 0, failed = 0, inputChars = 0;
const rows = [];
results.forEach((res, i) => {
  const p = res.pairedItem;
  const idx = typeof p === 'number' ? p : (p && typeof p.item === 'number' ? p.item : i);
  const src = sources[idx] && sources[idx].json;
  if (!src) return;
  inputChars += src.input_chars || 0;
  try {
    if (!res.json || res.json.error) throw new Error('jev call failed: ' + JSON.stringify(res.json && res.json.error).slice(0, 200));
    const g = parseGateResponse(res.json);
    evaluated++;
    if (!gateDecision(g)) return;
    rows.push({ json: { feed_id: src.feed_id, feed_url_used: src.feed_url_used, feed_used_fallback: src.feed_used_fallback, row: {
      ...src.row,
      content_format: g.content_format,
      jev_gate: { model: JEV_MODEL, ...g, thresholds: GATE, evaluated_at: new Date().toISOString() },
    } } });
  } catch (e) {
    failed++;
    console.log('GATE_FAILED', src.feed_id, src.row.url, String(e.message).slice(0, 200));
  }
});
const stats = { items_evaluated: evaluated, gate_failures: failed, gate_passed: rows.length, total_input_chars: inputChars };
console.log('GATE_STATS', JSON.stringify(stats));
if (rows.length) rows[0].json._run_stats = stats;
return rows;
