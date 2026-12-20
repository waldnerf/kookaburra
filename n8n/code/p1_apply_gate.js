// Pipeline 1 / Apply Gate: parse decision responses, keep survivors (all four conditions), build insert rows.
// Model failure => article not inserted, re-evaluated next run (hash not stored).
// @@ADAPTER@@
const sources = $('Build Gate Payload').all();
const results = $input.all();
let evaluated = 0, failed = 0, inputChars = 0;
const rows = [];
// Remember rejects (14 days) so they are not re-evaluated every run.
const memory = typeof $getWorkflowStaticData === 'function' ? $getWorkflowStaticData('global') : {};
const cutoff = Date.now() - 14 * 24 * 3600 * 1000;
memory.rejected = Object.fromEntries(Object.entries(memory.rejected || {}).filter(([, t]) => t > cutoff));
results.forEach((res, i) => {
  const p = res.pairedItem;
  const idx = typeof p === 'number' ? p : (p && typeof p.item === 'number' ? p.item : i);
  const src = sources[idx] && sources[idx].json;
  if (!src) return;
  inputChars += src.input_chars || 0;
  try {
    if (!res.json || res.json.error) throw new Error('decision call failed: ' + JSON.stringify(res.json && res.json.error).slice(0, 200));
    const g = parseGateResponse(res.json);
    evaluated++;
    if (!gateDecision(g)) { memory.rejected[src.row.url_hash] = Date.now(); return; }
    rows.push({ json: { feed_id: src.feed_id, feed_url_used: src.feed_url_used, feed_used_fallback: src.feed_used_fallback, row: {
      ...src.row,
      content_format: g.content_format,
      gate_result: { model: src.payload.model, ...g, thresholds: GATE, evaluated_at: new Date().toISOString() },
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
