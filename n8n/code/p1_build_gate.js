// Pipeline 1 / Build Gate Payload: input = title + lead.
// @@ADAPTER@@
return $input.all().map((i) => {
  const payload = buildGatePayload({ title: i.json.row.title, lead: i.json.row.lead }, $env.DECISION_MODEL || DECISION_MODEL);
  return { json: { ...i.json, payload, input_chars: payload.state.length } };
});
