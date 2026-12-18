// Pipeline 2 / Collect Scrape Failures: OQ-5 retry cap. Below the cap the row stays pending_scoring (claim lease
// expires after 10 min and it is retried); at the cap it becomes failed with failed_reason.
const MAX_ATTEMPTS = 3;
return $input.all().map((i) => i.json).filter((a) => a.scrape_error).map((a) => {
  const patch = { failed_reason: String(a.scrape_error).slice(0, 500) };
  if ((a.scoring_attempts || 0) >= MAX_ATTEMPTS) patch.status = 'failed';
  return { json: { id: a.id, patch } };
});
