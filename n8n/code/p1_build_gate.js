// Pipeline 1 / Build Gate Payload: input = title + lead.
// @@JEV_ADAPTER@@
return $input.all().map((i) => {
  const payload = buildGatePayload({ title: i.json.row.title, lead: i.json.row.lead });
  return { json: { ...i.json, payload, input_chars: payload.input.length } };
});
