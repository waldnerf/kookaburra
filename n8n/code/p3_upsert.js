// Deployer / Upsert and Activate: upsert by workflow name via the local n8n public API, then activate.
// Replays are idempotent (same name => PUT). Throws at the end if any file failed so the execution shows red.
const base = ($env.N8N_API_BASE || 'http://localhost:5678/api/v1').replace(/\/$/, '');
const H = { 'X-N8N-API-KEY': $env.N8N_API_KEY, Accept: 'application/json' };
const call = (method, path, body) => this.helpers.httpRequest({ method, url: base + path, headers: H, body, json: true, timeout: 30000 });
async function findByName(name) {
  let cursor = '';
  for (let n = 0; n < 20; n++) {
    const r = await call('GET', '/workflows?limit=250' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''));
    const hit = (r.data || []).find((w) => w.name === name);
    if (hit) return hit;
    cursor = r.nextCursor;
    if (!cursor) return null;
  }
  return null;
}
const results = [];
for (const i of $input.all()) {
  const { path, workflow, error } = i.json;
  if (error) { results.push({ path, error }); continue; }
  try {
    const existing = await findByName(workflow.name);
    let id, action;
    if (existing) { await call('PUT', '/workflows/' + existing.id, workflow); id = existing.id; action = 'updated'; }
    else { const c = await call('POST', '/workflows', workflow); id = c.id; action = 'created'; }
    await call('POST', '/workflows/' + id + '/activate');
    results.push({ path, name: workflow.name, id, action, activated: true });
  } catch (e) { results.push({ path, name: workflow && workflow.name, error: String(e.message).slice(0, 300) }); }
}
console.log('DEPLOY_RESULT', JSON.stringify(results));
if (results.some((r) => r.error)) throw new Error('deploy failed: ' + JSON.stringify(results.filter((r) => r.error)));
return results.map((r) => ({ json: r }));
