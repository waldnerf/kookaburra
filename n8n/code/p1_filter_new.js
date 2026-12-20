// Pipeline 1 / Filter New: drop stored or previously rejected articles, newest first, capped per run.
// The cap and the reject memory keep the free OpenRouter quota (20/min, 1000/day) from being exhausted.
const MAX_NEW_PER_RUN = 20;
const existing = new Set($input.all().map((i) => i.json && i.json.url_hash).filter(Boolean));
const rejected = typeof $getWorkflowStaticData === 'function' ? $getWorkflowStaticData('global').rejected || {} : {};
const all = $('Parse Feeds').all();
const time = (i) => Date.parse(i.json.row.published_at) || 0;
const fresh = all.filter((i) => !existing.has(i.json.row.url_hash) && !rejected[i.json.row.url_hash]).sort((a, b) => time(b) - time(a));
console.log('DEDUPE parsed', all.length, 'existing', existing.size, 'new', fresh.length);
return fresh.slice(0, MAX_NEW_PER_RUN).map((i) => ({ json: i.json }));
