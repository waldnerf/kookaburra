#!/usr/bin/env node
// Jev eval harness: measures Pipeline 1 gate accuracy and Pipeline 2 topic scoring against hand-labelled data.
//
//   node evals/run_jev_eval.mjs --dry-run         # validate payloads, no network (CI-safe)
//   JEV_API_KEY=... node evals/run_jev_eval.mjs   # live run
//   options: --file evals/golden_articles.json --limit N --concurrency 4 --probe
//
// IMPORTANT: the request/response shapes in buildGatePayload/buildScorePayload and parse* are ASSUMED from
// the owner's brief (CLAUDE.md "Jev contract"). Run with --probe once against the live API; if the shape is
// wrong, fix ONLY the four functions marked ADAPTER below (n8n Code nodes must be updated to match).

import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const JEV_URL = 'https://api.typesafe.ai/v1/systemone';
export const JEV_MODEL = 'jev-1.14.0'; // pinned. never jev-latest
export const PRICE_PER_M_INPUT = 0.042; // USD, output is free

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

// Thresholds (CLAUDE.md)
export const GATE = { substantive: 0.70, domain: 0.75, pr_puff_max: 0.65 };
export const SCORE = { min_confidence: 0.45, min_weight: 0.25, body_max_chars: 7000 };

// ---- ADAPTER 1/4: gate request ------------------------------------------------------------------
export function buildGatePayload({ title, lead }) {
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
// ---- ADAPTER 2/4: gate response -----------------------------------------------------------------
export function parseGateResponse(json) {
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
export function gateDecision(g) {
  return g.is_substantive_news >= GATE.substantive && g.in_domain_universe >= GATE.domain &&
         g.is_pure_pr_puff <= GATE.pr_puff_max && g.content_format !== 'noise';
}

// ---- ADAPTER 3/4: topic score request (one call per topic; 15 run in parallel) -------------------
export function buildScorePayload({ title, full_body }, topic) {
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
// ---- ADAPTER 4/4: topic score response -----------------------------------------------------------
export function parseScoreResponse(json, topic) {
  const r = (json?.results ?? json)?.[topic] ?? json?.results ?? json;
  const score = Number(r?.value ?? r?.score);
  const confidence = Number(r?.confidence);
  if (Number.isNaN(score) || Number.isNaN(confidence)) throw new Error('unrecognised score response shape: ' + JSON.stringify(json).slice(0, 400));
  return { score, confidence };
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

async function callJev(payload, key) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(JEV_URL, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify(payload) });
    if (res.ok) return res.json();
    if ((res.status === 429 || res.status >= 500) && attempt < 3) { await new Promise(r => setTimeout(r, 500 * 2 ** attempt)); continue; }
    throw new Error(`Jev HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
}
const approxTokens = (p) => Math.ceil(JSON.stringify(p).length / 4);

function validatePayload(p, where) {
  if (p.model !== JEV_MODEL) throw new Error(`${where}: model must be ${JEV_MODEL}, got ${p.model}`);
  if (/latest/i.test(JSON.stringify(p))) throw new Error(`${where}: payload mentions "latest"`);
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
  const key = process.env.JEV_API_KEY;
  const dry = flag('--dry-run') || !key;
  if (golden.model !== JEV_MODEL) throw new Error(`golden file model ${golden.model} != ${JEV_MODEL}`);
  for (const it of items) for (const k of Object.keys(it.topics ?? {})) if (!TOPIC_KEYS.includes(k)) throw new Error(`${it.id}: unknown topic key ${k}`);

  // Payload validation + cost estimate (always)
  let tokens = 0;
  for (const it of items) {
    const g = buildGatePayload(it); validatePayload(g, it.id + ':gate'); tokens += approxTokens(g);
    for (const t of TOPIC_KEYS) { const s = buildScorePayload(it, t); validatePayload(s, `${it.id}:${t}`); tokens += approxTokens(s); }
  }
  const cost = (tokens / 1e6) * PRICE_PER_M_INPUT;
  console.log(`items=${items.length} calls=${items.length * 16} ~input_tokens=${tokens} ~cost=$${cost.toFixed(4)} model=${JEV_MODEL}`);
  if (dry) { console.log(flag('--dry-run') ? 'dry-run OK (payloads valid, no network)' : 'no JEV_API_KEY: dry-run only'); return { dry: true, tokens, cost }; }

  if (flag('--probe')) { // print one raw response of each kind so the adapters can be verified
    const it = items[0];
    console.log('GATE RAW:', JSON.stringify(await callJev(buildGatePayload(it), key), null, 2));
    console.log('SCORE RAW:', JSON.stringify(await callJev(buildScorePayload(it, TOPIC_KEYS[0]), key), null, 2));
    return { probe: true };
  }

  const conc = Number(opt('--concurrency', 4));
  const res = await pool(items, conc, async (it) => {
    const gate = parseGateResponse(await callJev(buildGatePayload(it), key));
    const scores = Object.fromEntries(await Promise.all(TOPIC_KEYS.map(async (t) => [t, parseScoreResponse(await callJev(buildScorePayload(it, t), key), t)])));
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
