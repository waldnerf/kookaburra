// Deployer / Detect Changes: only pushes to refs/heads/main; only added/modified n8n/workflows/*.json.
// GitHub caps commits[] in push payloads (20); when it looks truncated, the compare API is used as a supplement.
const MAIN = 'refs/heads/main';
const RE = /^n8n\/workflows\/[^/]+\.json$/;
const v = $input.first().json;
if (!v.ok || v.event !== 'push') { console.log('DEPLOY_SKIP event', v.event); return []; }
let ev;
try { ev = JSON.parse(v.body_text); } catch (e) { console.log('DEPLOY_SKIP bad json'); return []; }
if (ev.ref !== MAIN || ev.deleted) { console.log('DEPLOY_SKIP ref', ev.ref); return []; }
const repo = ev.repository && ev.repository.full_name;
if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo) || !/^[0-9a-f]{40}$/.test(ev.after || '')) { console.log('DEPLOY_SKIP bad repo/sha'); return []; }
const files = new Set();
const commits = ev.commits || [];
for (const c of commits) for (const f of [...(c.added || []), ...(c.modified || [])]) if (RE.test(f)) files.add(f);
if (commits.length >= 20 && /^[0-9a-f]{40}$/.test(ev.before || '') && !/^0+$/.test(ev.before)) {
  try {
    const headers = { 'User-Agent': 'kookaburra-deployer', Accept: 'application/vnd.github+json' };
    if ($env.GITHUB_TOKEN) headers.Authorization = 'Bearer ' + $env.GITHUB_TOKEN;
    const r = await this.helpers.httpRequest({ method: 'GET', url: `https://api.github.com/repos/${repo}/compare/${ev.before}...${ev.after}`, headers, json: true, timeout: 15000 });
    for (const f of r.files || []) if (f.status !== 'removed' && RE.test(f.filename)) files.add(f.filename);
  } catch (e) { console.log('COMPARE_FAILED', String(e.message).slice(0, 120)); }
}
console.log('DEPLOY_FILES', [...files].join(','));
return [...files].sort().map((path) => ({ json: { repo, sha: ev.after, path } }));
