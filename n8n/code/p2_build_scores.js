// Pipeline 2 / Build Score Payloads: one request per article (15 score questions). title + body (<=7000).
// @@ADAPTER@@
return $input.all().filter((i) => !i.json.scrape_error).map((i) => ({ json: {
  id: i.json.id,
  payload: buildScorePayload({ title: i.json.title, full_body: i.json.full_body }, $env.DECISION_MODEL || DECISION_MODEL),
} }));
