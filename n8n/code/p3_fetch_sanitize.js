// Deployer / Fetch and Sanitize: fetch raw JSON at the pushed commit sha, validate, strip server-managed keys.
const KEEP = ['name', 'nodes', 'connections', 'settings']; // id, active, tags, pinData, versionId, meta, etc. dropped
const out = [];
for (const i of $input.all()) {
  const { repo, sha, path } = i.json;
  try {
    const headers = { 'User-Agent': 'kookaburra-deployer' };
    if ($env.GITHUB_TOKEN) headers.Authorization = 'Bearer ' + $env.GITHUB_TOKEN;
    const raw = await this.helpers.httpRequest({ method: 'GET', url: `https://raw.githubusercontent.com/${repo}/${sha}/${path}`, headers, json: false, timeout: 20000 });
    // n8n may hand back an already-parsed object (JSON content) or text/Buffer.
    const wf = raw && typeof raw === 'object' && !Buffer.isBuffer(raw) ? raw : JSON.parse(Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw));
    for (const k of KEEP) if (wf[k] === undefined) throw new Error('missing ' + k);
    if (typeof wf.name !== 'string' || !wf.name || !Array.isArray(wf.nodes) || typeof wf.connections !== 'object') throw new Error('invalid workflow shape');
    const clean = {};
    for (const k of KEEP) clean[k] = wf[k];
    out.push({ json: { path, workflow: clean } });
  } catch (e) { out.push({ json: { path, error: 'fetch/sanitize failed: ' + String(e.message).slice(0, 200) } }); }
}
return out;
