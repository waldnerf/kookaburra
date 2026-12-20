#!/usr/bin/env node
// Decision-model eval: Pipeline 1 gate accuracy and Pipeline 2 topic scoring against hand-labelled data.
//
//   node evals/run_eval.mjs --dry-run                  # validate payloads, no network (CI-safe)
//   OPENROUTER_API_KEY=... node evals/run_eval.mjs     # live run (2 requests per article)
//   options: --file evals/golden_articles.json --limit N --concurrency 1 --probe
//   DECISION_MODEL=... evaluates another decision model.

import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const DECISION_URL = 'https://openrouter.ai/api/v1/decisions';
export const DECISION_MODEL = 'perplexity/pplx-decider-v1.3:free'; // pinned. never a ~latest alias

export const TOPIC_KEYS = [
  'foundation_models', 'agentic_workflows', 'inference_systems', 'ai_coding_devex',
  'rag_knowledge_graphs', 'enterprise_ai_roi', 'ai_governance_safety', 'ai_regulation_policy',
  'chips_compute_infra', 'open_source_ecosystem', 'robotics_embodied_ai', 'multimodal_media_gen',
  'ai_funding_ma', 'cybersecurity_ai', 'scientific_ai',
];
export const TOPIC_DESC = {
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
export const FORMATS = ['breaking_news', 'deep_analysis', 'paper', 'opinion', 'noise'];
const FORMAT_DESC = {
  breaking_news: 'A short report of something that just happened.',
  deep_analysis: 'A long-form explanation or analysis.',
  paper: 'A research paper or technical report.',
  opinion: 'A commentary or personal viewpoint.',
  noise: 'An ad, job post, event listing or other non-article.',
};

// Thresholds (CLAUDE.md)
export const GATE = { substantive: 0.70, domain: 0.75, pr_puff_max: 0.65 };
export const SCORE = { min_confidence: 0.45, min_weight: 0.25, body_max_chars: 7000 };

export function buildGatePayload({ title, lead }, model = DECISION_MODEL) {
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
export function parseGateResponse(json) {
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
export function gateDecision(g) {
  return g.is_substantive_news >= GATE.substantive && g.in_domain_universe >= GATE.domain &&
         g.is_pure_pr_puff <= GATE.pr_puff_max && g.content_format !== 'noise';
}
// One request per article: all 15 topics are questions on the same state.
export function buildScorePayload({ title, full_body }, model = DECISION_MODEL) {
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
export function parseScoreResponse(json) {
  return Object.fromEntries(TOPIC_KEYS.map((topic) => {
    const a = json?.answers?.[topic];
    const score = Number(a?.score ?? NaN);
    const probs = Object.values(a?.probabilities ?? {}).map(Number);
    const confidence = Number(a?.confidence ?? (probs.length ? Math.max(...probs) : NaN));
    if (Number.isNaN(score) || Number.isNaN(confidence)) throw new Error(`unrecognised score response for ${topic}: ` + JSON.stringify(a ?? json).slice(0, 300));
    return [topic, { score, confidence }];
  }));
}
// Pipeline 2 rule: normalise, drop low-confidence / low-weight, keep sparse map.
export function sparseWeights(perTopic) {
  const out = {};
  for (const [k, { score, confidence }] of Object.entries(perTopic)) {
    const w = score / 3.0;
    if (confidence < SCORE.min_confidence || w < SCORE.min_weight) continue;
    out[k] = Math.round(w * 1e4) / 1e4;
  }
  return out;
}

async function decide(payload, key) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(DECISION_URL, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify(payload) });
    if (res.ok) return res.json();
    if ((res.status === 429 || res.status >= 500) && attempt < 3) { await new Promise(r => setTimeout(r, 5000 * 2 ** attempt)); continue; }
    throw new Error(`OpenRouter HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
}
const approxTokens = (p) => Math.ceil(JSON.stringify(p).length / 4);

function validatePayload(p, where) {
  if (!p.model || /latest/i.test(p.model)) throw new Error(`${where}: model must be pinned, got ${p.model}`);
}

async function pool(items, n, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const j = i++; out[j] = await fn(items[j], j); } }));
  return out;
}

export async function main(argv = process.argv.slice(2)) {
  const flag = (n) => argv.includes(n);
  const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
  const here = path.dirname(fileURLToPath(import.meta.url));
  const file = opt('--file', path.join(here, 'golden_articles.json'));
  const golden = JSON.parse(await readFile(file, 'utf8'));
  let items = golden.items.slice(0, Number(opt('--limit', golden.items.length)));
  const key = process.env.OPENROUTER_API_KEY;
  const model = process.env.DECISION_MODEL || DECISION_MODEL;
  const dry = flag('--dry-run') || !key;
  for (const it of items) for (const k of Object.keys(it.topics ?? {})) if (!TOPIC_KEYS.includes(k)) throw new Error(`${it.id}: unknown topic key ${k}`);

  // Payload validation + size estimate (always)
  let tokens = 0;
  for (const it of items) {
    for (const [name, p] of [['gate', buildGatePayload(it, model)], ['score', buildScorePayload(it, model)]]) { validatePayload(p, `${it.id}:${name}`); tokens += approxTokens(p); }
  }
  console.log(`items=${items.length} requests=${items.length * 2} ~input_tokens=${tokens} model=${model}`);
  if (dry) { console.log(flag('--dry-run') ? 'dry-run OK (payloads valid, no network)' : 'no OPENROUTER_API_KEY: dry-run only'); return { dry: true, tokens }; }

  if (flag('--probe')) { // print one raw response of each kind so the parsers can be verified
    const it = items[0];
    console.log('GATE RAW:', JSON.stringify(await decide(buildGatePayload(it, model), key), null, 2));
    console.log('SCORE RAW:', JSON.stringify(await decide(buildScorePayload(it, model), key), null, 2));
    return { probe: true };
  }

  const conc = Number(opt('--concurrency', 1));
  const res = await pool(items, conc, async (it) => {
    const gate = parseGateResponse(await decide(buildGatePayload(it, model), key));
    const scores = parseScoreResponse(await decide(buildScorePayload(it, model), key));
    return { it, gate, pass: gateDecision(gate), weights: sparseWeights(scores), scores };
  });

  // Metrics
  let tp = 0, fp = 0, fn = 0, tn = 0, fmtOk = 0, fmtN = 0, absErr = 0, cells = 0, exact = 0, topHit = 0, topN = 0;
  for (const r of res) {
    const exp = r.it.gate.expect_pass;
    if (r.pass && exp) tp++; else if (r.pass && !exp) fp++; else if (!r.pass && exp) fn++; else tn++;
    if (r.it.gate.content_format) { fmtN++; if (r.gate.content_format === r.it.gate.content_format) fmtOk++; }
    if (exp) {
      for (const t of TOPIC_KEYS) { const lab = r.it.topics?.[t] ?? 0; const pr = r.scores[t].score; absErr += Math.abs(lab - pr); cells++; if (lab === pr) exact++; }
      const labTop = Object.entries(r.it.topics ?? {}).sort((a, b) => b[1] - a[1])[0]?.[0];
      const prTop = Object.entries(r.weights).sort((a, b) => b[1] - a[1])[0]?.[0];
      if (labTop) { topN++; if (labTop === prTop) topHit++; }
    }
  }
  const pct = (a, b) => (b ? (100 * a / b).toFixed(1) + '%' : 'n/a');
  console.log(JSON.stringify({
    gate: { precision: pct(tp, tp + fp), recall: pct(tp, tp + fn), accuracy: pct(tp + tn, res.length), tp, fp, fn, tn },
    format_agreement: pct(fmtOk, fmtN),
    topics: { exact_agreement: pct(exact, cells), mean_abs_error: cells ? +(absErr / cells).toFixed(3) : null, top_topic_hit: pct(topHit, topN) },
  }, null, 2));
  for (const r of res) if (r.pass !== r.it.gate.expect_pass) console.log(`MISS ${r.it.id}: expected pass=${r.it.gate.expect_pass}, got ${r.pass}`, r.gate);
  return { res };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((e) => { console.error(e.message); process.exit(1); });
}
