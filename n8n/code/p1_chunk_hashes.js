// Pipeline 1 / Chunk Hashes: batches of 40 url_hashes for the Supabase existence check (keeps URLs short).
const hashes = $input.all().map((i) => i.json.row.url_hash);
const out = [];
for (let i = 0; i < hashes.length; i += 40) out.push({ json: { hash_list: hashes.slice(i, i + 40).join(',') } });
return out;
