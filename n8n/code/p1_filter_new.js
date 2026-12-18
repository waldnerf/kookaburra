// Pipeline 1 / Filter New: drop articles whose url_hash already exists (zero Jev calls for them).
const existing = new Set($input.all().map((i) => i.json && i.json.url_hash).filter(Boolean));
const all = $('Parse Feeds').all();
const fresh = all.filter((i) => !existing.has(i.json.row.url_hash));
console.log('DEDUPE parsed', all.length, 'existing', existing.size, 'new', fresh.length);
return fresh.map((i) => ({ json: i.json }));
