// Pipeline 2 / Build Score Payloads: one `score` call per (article, topic) = 15 per article. title + body (<=7000).
// @@JEV_ADAPTER@@
const out = [];
for (const i of $input.all()) {
  const a = i.json;
  if (a.scrape_error) continue;
  for (const topic of TOPIC_KEYS) out.push({ json: { id: a.id, topic, payload: buildScorePayload({ title: a.title, full_body: a.full_body }, topic) } });
}
return out;
