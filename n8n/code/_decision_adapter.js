// Decision adapter (OpenRouter Decisions API): mirrors evals/run_eval.mjs exactly.
// Injected into Code nodes by n8n/build_workflows.mjs. Change evals/ first, then here.
const DECISION_URL = 'https://openrouter.ai/api/v1/decisions';
const DECISION_MODEL = 'perplexity/pplx-decider-v1.3:free'; // pinned. never a ~latest alias. Override with env DECISION_MODEL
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
const FORMAT_DESC = {
  breaking_news: 'A short report of something that just happened.',
  deep_analysis: 'A long-form explanation or analysis.',
  paper: 'A research paper or technical report.',
  opinion: 'A commentary or personal viewpoint.',
  noise: 'An ad, job post, event listing or other non-article.',
};
const GATE = { substantive: 0.70, domain: 0.75, pr_puff_max: 0.65 };
const SCORE = { min_confidence: 0.45, min_weight: 0.25, body_max_chars: 7000 };

function buildGatePayload({ title, lead }, model = DECISION_MODEL) {
  return {
    model,
    state: `TITLE: ${title}\nLEAD: ${lead ?? ''}`,
    questions: {
      is_substantive_news: { type: 'noul', instructions: 'Is this a substantive news item or research result, not filler?' },
      in_domain_universe: { type: 'noul', instructions: 'Is this about AI or closely related tech?' },
      is_pure_pr_puff: { type: 'noul', instructions: 'Is this pure marketing/PR puff with no concrete news?' },
      content_format: { type: 'choice', instructions: 'What is the content format?', criteria: FORMAT_DESC },
    },
  };
}
function parseGateResponse(json) {
  const a = json?.answers;
  const noul = (k) => Number(a?.[k]?.noul ?? NaN);
  const out = {
    is_substantive_news: noul('is_substantive_news'),
    in_domain_universe: noul('in_domain_universe'),
    is_pure_pr_puff: noul('is_pure_pr_puff'),
    content_format: a?.content_format?.choice,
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
// One request per article: all 15 topics are questions on the same state.
function buildScorePayload({ title, full_body }, model = DECISION_MODEL) {
  const body = String(full_body ?? '').slice(0, SCORE.body_max_chars);
  return {
    model,
    state: `TITLE: ${title}\n\n${body}`,
    questions: Object.fromEntries(TOPIC_KEYS.map((topic) => [topic, {
      type: 'score',
      instructions: `How central is this topic to the article? Topic "${topic}": ${TOPIC_DESC[topic]}`,
      criteria: ['Unrelated', 'Tangential', 'Secondary theme', 'Core subject'],
    }])),
  };
}
// Returns { topic: { score 0..3, confidence } }. `confidence` is optional in the API: fall back to the top probability.
function parseScoreResponse(json) {
  return Object.fromEntries(TOPIC_KEYS.map((topic) => {
    const a = json?.answers?.[topic];
    const score = Number(a?.score ?? NaN);
    const probs = Object.values(a?.probabilities ?? {}).map(Number);
    const confidence = Number(a?.confidence ?? (probs.length ? Math.max(...probs) : NaN));
    if (Number.isNaN(score) || Number.isNaN(confidence)) throw new Error(`unrecognised score response for ${topic}: ` + JSON.stringify(a ?? json).slice(0, 300));
    return [topic, { score, confidence }];
  }));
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
