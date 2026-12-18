// Jev adapter: mirrors evals/run_jev_eval.mjs (ADAPTER 1-4 + gateDecision + sparseWeights + constants) exactly.
// Injected into every Code node that talks to Jev by n8n/build_workflows.mjs. Fix adapters in evals/ first, then here.
const JEV_URL = 'https://api.typesafe.ai/v1/systemone';
const JEV_MODEL = 'jev-1.14.0'; // pinned
const TOPIC_KEYS = [
  'foundation_models', 'agentic_workflows', 'inference_systems', 'ai_coding_devex',
  'rag_knowledge_graphs', 'enterprise_ai_roi', 'ai_governance_safety', 'ai_regulation_policy',
  'chips_compute_infra', 'open_source_ecosystem', 'robotics_embodied_ai', 'multimodal_media_gen',
  'ai_funding_ma', 'cybersecurity_ai', 'scientific_ai',
];
const TOPIC_DESC = {
  foundation_models: 'New LLM/multimodal releases, weights, benchmarks, capabilities.',
  agentic_workflows: 'Autonomous AI agents, tool use, MCP, multi-agent orchestration.',
  inference_systems: 'Model serving, quantization, speculative decoding, vLLM, latency/cost.',
  ai_coding_devex: 'AI code editors, coding agents, automated testing, SDLC tooling.',
  rag_knowledge_graphs: 'RAG, embeddings, vector databases, knowledge graphs.',
  enterprise_ai_roi: 'Production deployments, change management, case studies, ROI.',
  ai_governance_safety: 'Guardrails, evals, observability, red-teaming, alignment, control planes.',
  ai_regulation_policy: 'EU AI Act, export controls, copyright lawsuits, government policy.',
  chips_compute_infra: 'GPUs, ASICs, foundries, data center power, cloud capacity.',
  open_source_ecosystem: 'Open-weight models, permissive licenses, local inference, frameworks.',
  robotics_embodied_ai: 'Humanoids, VLA models, autonomous vehicles, physical AI.',
  multimodal_media_gen: 'Image, video, audio, 3D generation models and creative pipelines.',
  ai_funding_ma: 'Venture rounds, acquisitions, acqui-hires, startup valuations.',
  cybersecurity_ai: 'AI offensive/defensive security, prompt injection, vulnerability research.',
  scientific_ai: 'AI for biology, drug discovery, materials science, climate, mathematics.',
};
const FORMATS = ['breaking_news', 'deep_analysis', 'paper', 'opinion', 'noise'];
const GATE = { substantive: 0.70, domain: 0.75, pr_puff_max: 0.65 };
const SCORE = { min_confidence: 0.45, min_weight: 0.25, body_max_chars: 7000 };

function buildGatePayload({ title, lead }) {
  return {
    model: JEV_MODEL,
    input: `TITLE: ${title}\nLEAD: ${lead ?? ''}`,
    tasks: [
      { name: 'is_substantive_news', primitive: 'noul', question: 'Is this a substantive news item or research result, not filler?' },
      { name: 'in_domain_universe', primitive: 'noul', question: 'Is this about AI or closely related tech?' },
      { name: 'is_pure_pr_puff', primitive: 'noul', question: 'Is this pure marketing/PR puff with no concrete news?' },
      { name: 'content_format', primitive: 'choice', options: FORMATS, question: 'What is the content format?' },
    ],
  };
}
function parseGateResponse(json) {
  const r = json?.results ?? json;
  const noul = (k) => Number(r?.[k]?.value ?? r?.[k]?.confidence ?? r?.[k]);
  const out = {
    is_substantive_news: noul('is_substantive_news'),
    in_domain_universe: noul('in_domain_universe'),
    is_pure_pr_puff: noul('is_pure_pr_puff'),
    content_format: r?.content_format?.value ?? r?.content_format?.choice ?? r?.content_format,
  };
  if ([out.is_substantive_news, out.in_domain_universe, out.is_pure_pr_puff].some(Number.isNaN) || !FORMATS.includes(out.content_format)) {
    throw new Error('unrecognised gate response shape: ' + JSON.stringify(json).slice(0, 400));
  }
  return out;
}
function gateDecision(g) {
  return g.is_substantive_news >= GATE.substantive && g.in_domain_universe >= GATE.domain &&
         g.is_pure_pr_puff <= GATE.pr_puff_max && g.content_format !== 'noise';
}
function buildScorePayload({ title, full_body }, topic) {
  const body = String(full_body ?? '').slice(0, SCORE.body_max_chars);
  return {
    model: JEV_MODEL,
    input: `TITLE: ${title}\n\n${body}`,
    tasks: [{
      name: topic, primitive: 'score', min: 0, max: 3,
      rubric: { 0: 'Unrelated', 1: 'Tangential', 2: 'Secondary theme', 3: 'Core subject' },
      question: `How central is this topic to the article? Topic "${topic}": ${TOPIC_DESC[topic]}`,
    }],
  };
}
function parseScoreResponse(json, topic) {
  const r = (json?.results ?? json)?.[topic] ?? json?.results ?? json;
  const score = Number(r?.value ?? r?.score);
  const confidence = Number(r?.confidence);
  if (Number.isNaN(score) || Number.isNaN(confidence)) throw new Error('unrecognised score response shape: ' + JSON.stringify(json).slice(0, 400));
  return { score, confidence };
}
function sparseWeights(perTopic) {
  const out = {};
  for (const [k, { score, confidence }] of Object.entries(perTopic)) {
    const w = score / 3.0;
    if (confidence < SCORE.min_confidence || w < SCORE.min_weight) continue;
    out[k] = Math.round(w * 1e4) / 1e4;
  }
  return out;
}
