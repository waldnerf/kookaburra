import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import * as ev from '../../evals/run_eval.mjs';
import { runCode, codeOf, loadWorkflow } from './harness.mjs';

const P1 = 'pipeline_1_ingest_gate.json', P2 = 'pipeline_2_topic_scorer.json', P3 = 'n8n_git_deployer.json';
let pass = 0;
const t = async (name, fn) => { await fn(); pass++; console.log('ok  ', name); };

// ---- Feed List
await t('feed list: 13 feeds (no arXiv; press feeds present), https urls', async () => {
  const { out } = await runCode(codeOf(P1, 'Feed List'));
  assert.equal(out.length, 13);
  assert(!out.some((o) => /arxiv/i.test(o.json.url)));
  for (const id of ['verge_ai', 'wired_ai', 'mit_tr_ai']) assert(out.some((o) => o.json.feed_id === id), id);
  assert(out.every((o) => /^https:\/\//.test(o.json.url) && o.json.max_items === 15));
  const fb = Object.fromEntries(out.filter((o) => o.json.fallback_urls).map((o) => [o.json.feed_id, o.json.fallback_urls]));
  assert.deepEqual(fb, { hf_papers: ['https://papers.takara.ai/api/feed'], anthropic: ['https://travino.github.io/feeds/feed_anthropic.xml'] });
});

// ---- Parse feeds: canonicalize + sha256 + dedupe + RSS/Atom
const RSS = `<?xml version="1.0"?><rss xmlns:content="x" xmlns:media="m"><channel>
<item><title>Big &amp; Bold Model</title><link>HTTP://Example.COM/Post/?utm_source=tw&amp;id=2#frag</link>
<pubDate>Tue, 10 Mar 2026 10:00:00 GMT</pubDate><description><![CDATA[<p>A lead paragraph that is long enough.</p>]]></description>
<content:encoded><![CDATA[<p>Body <img src="https://img.example.com/a.jpg"></p>]]></content:encoded></item>
<item><title>Dup</title><link>https://example.com/Post?id=2&amp;utm_medium=x</link></item>
<item><title>Other</title><link>https://example.com/other/</link><media:content url="https://cdn.example.com/o.png" medium="image"/></item>
</channel></rss>`;
const ATOM = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Atom Post</title><link rel="alternate" href="https://simonwillison.net/2026/Mar/1/x/"/><published>2026-03-01T00:00:00Z</published><summary>Summary of the atom post here.</summary></entry></feed>`;
await t('parse feeds: canonical url + sha256 + dedupe + image + atom', async () => {
  const feeds = [{ feed_id: 'f1', publisher: 'P', publisher_domain: 'example.com', url: 'https://a.test/1', max_items: 15 }, { feed_id: 'f2', publisher: 'SW', publisher_domain: 'simonwillison.net', url: 'https://a.test/2', max_items: 15 }, { feed_id: 'f3', publisher: 'X', publisher_domain: 'x.com', url: 'https://a.test/3', max_items: 15 }];
  const docs = { 'https://a.test/1': RSS, 'https://a.test/2': ATOM };
  const { out } = await runCode(codeOf(P1, 'Parse Feeds'), { input: feeds, helpers: { httpRequest: async ({ url }) => { if (!docs[url]) throw new Error('boom'); return docs[url]; } } });
  assert.equal(out.length, 3); // dup collapsed, failed feed skipped
  const r = out[0].json.row;
  assert.equal(r.canonical_url, 'https://example.com/Post?id=2');
  assert.equal(r.url_hash, crypto.createHash('sha256').update('https://example.com/Post?id=2').digest('hex'));
  assert.match(r.url_hash, /^[0-9a-f]{64}$/);
  assert.equal(r.title, 'Big & Bold Model');
  assert.equal(r.image_url, 'https://img.example.com/a.jpg');
  assert(r.raw_rss_html.includes('<p>Body'));
  assert.equal(r.favicon_url, 'https://www.google.com/s2/favicons?domain=example.com&sz=64');
  assert.equal(r.published_at, '2026-03-10T10:00:00.000Z');
  assert.equal(out[1].json.row.canonical_url, 'https://example.com/other');
  assert.equal(out[1].json.row.image_url, 'https://cdn.example.com/o.png');
  assert.equal(out[2].json.row.canonical_url, 'https://simonwillison.net/2026/Mar/1/x');
});

// ---- Fetch fallbacks (stub HTTP)
const FB_DOC = (n) => `<rss><channel><item><title>Fallback ${n}</title><link>https://fb.example.org/${n}</link></item></channel></rss>`;
const PR_DOC = (n) => `<rss><channel><item><title>Primary ${n}</title><link>https://pr.example.org/${n}</link></item></channel></rss>`;
const EMPTY = '<rss><channel><title>empty</title></channel></rss>';
const mkFeed = (id, extra = {}) => ({ feed_id: id, publisher: id, publisher_domain: id + '.test', url: `https://${id}.test/feed`, max_items: 15, ...extra });
async function runFetch(feeds, responses) {
  const calls = [];
  const helpers = { httpRequest: async ({ url, timeout }) => {
    calls.push(url);
    assert.equal(timeout, 15000);
    const r = responses[url];
    if (r instanceof Error) throw r;
    if (r === undefined) throw new Error('Request failed with status code 500');
    return r;
  } };
  const res = await runCode(codeOf(P1, 'Parse Feeds'), { input: feeds, helpers });
  return { ...res, calls };
}
await t('fetch fallback: primary ok -> fallback not called', async () => {
  const f = mkFeed('a', { fallback_urls: ['https://a-fb.test/f'] });
  const { out, calls, logs } = await runFetch([f], { [f.url]: PR_DOC(1), 'https://a-fb.test/f': FB_DOC(1) });
  assert.deepEqual(calls, [f.url]);
  assert.equal(out.length, 1);
  assert.equal(out[0].json.feed_used_fallback, false);
  assert.equal(out[0].json.feed_url_used, f.url);
  assert(logs.some((l) => l.includes('FEED_OK') && l.includes(f.url)));
});
await t('fetch fallback: primary 500 -> fallback used and flagged; row shape unchanged', async () => {
  const f = mkFeed('a', { fallback_urls: ['https://a-fb.test/f'] });
  const { out, calls, logs } = await runFetch([f], { 'https://a-fb.test/f': FB_DOC(1) });
  assert.deepEqual(calls, [f.url, 'https://a-fb.test/f']);
  assert.equal(out[0].json.feed_used_fallback, true);
  assert.equal(out[0].json.feed_url_used, 'https://a-fb.test/f');
  assert.deepEqual(Object.keys(out[0].json.row).sort(), ['canonical_url', 'favicon_url', 'image_url', 'lead', 'published_at', 'publisher', 'publisher_domain', 'raw_rss_html', 'title', 'url', 'url_hash']);
  assert(logs.some((l) => l.includes('FALLBACK') && l.includes('https://a-fb.test/f')));
});
await t('fetch fallback: primary empty feed -> fallback used; second fallback only if first fails', async () => {
  const f = mkFeed('a', { fallback_urls: ['https://a-fb.test/1', 'https://a-fb.test/2'] });
  const r1 = await runFetch([f], { [f.url]: EMPTY, 'https://a-fb.test/1': EMPTY, 'https://a-fb.test/2': FB_DOC(2) });
  assert.deepEqual(r1.calls, [f.url, 'https://a-fb.test/1', 'https://a-fb.test/2']);
  assert.equal(r1.out[0].json.feed_url_used, 'https://a-fb.test/2');
  const r2 = await runFetch([f], { [f.url]: EMPTY, 'https://a-fb.test/1': FB_DOC(1), 'https://a-fb.test/2': FB_DOC(2) });
  assert.deepEqual(r2.calls, [f.url, 'https://a-fb.test/1']);
  assert(r2.out[0].json.feed_used_fallback);
});
await t('fetch fallback: all fail -> FEED_FAILED with attempts, other feeds still processed', async () => {
  const bad = mkFeed('bad', { fallback_urls: ['https://bad-fb.test/f'] });
  const good = mkFeed('good');
  const { out, logs } = await runFetch([bad, good], { [good.url]: PR_DOC(9), 'https://bad-fb.test/f': new Error('ETIMEDOUT') });
  assert.equal(out.length, 1);
  assert.equal(out[0].json.feed_id, 'good');
  const l = logs.find((x) => x.startsWith('FEED_FAILED'));
  assert(l && l.includes('bad') && l.includes(bad.url) && l.includes('https://bad-fb.test/f') && l.includes('ETIMEDOUT'));
});
await t('fetch fallback: feeds without fallbacks unchanged (failure logged, success primary)', async () => {
  const a = mkFeed('a'), b = mkFeed('b');
  const { out, calls, logs } = await runFetch([a, b], { [a.url]: PR_DOC(1) });
  assert.deepEqual(calls.sort(), [a.url, b.url].sort());
  assert.equal(out.length, 1);
  assert.equal(out[0].json.feed_used_fallback, false);
  assert(logs.some((x) => x.startsWith('FEED_FAILED b')));
});
await t('fetch fallback: non-https fallback ignored; fallback metadata not in insert row', async () => {
  const f = mkFeed('a', { fallback_urls: ['http://insecure.test/f'] });
  const { out, calls } = await runFetch([f], {});
  assert.deepEqual(calls, [f.url]);
  assert.equal(out.length, 0);
  const g = mkFeed('g');
  const p = await runFetch([g], { [g.url]: PR_DOC(1) });
  const ag = await runCode(codeOf(P1, 'Apply Gate'), {
    input: [{ json: { answers: { is_substantive_news: { noul: 0.9 }, in_domain_universe: { noul: 0.9 }, is_pure_pr_puff: { noul: 0.1 }, content_format: { choice: 'paper' } } }, pairedItem: 0 }],
    nodes: { 'Build Gate Payload': [{ ...p.out[0].json, input_chars: 1, payload: { model: ev.DECISION_MODEL } }] },
  });
  assert.equal(ag.out[0].json.feed_used_fallback, false);
  assert(!('feed_url_used' in ag.out[0].json.row) && !('feed_used_fallback' in ag.out[0].json.row));
});

// ---- Decision adapter parity with evals
await t('gate/score adapter parity with evals/run_eval.mjs', async () => {
  const a = { title: 'T', lead: 'L' };
  const bg = await runCode(codeOf(P1, 'Build Gate Payload'), { input: [{ row: a }] });
  assert.deepEqual(bg.out[0].json.payload, ev.buildGatePayload(a));
  assert.equal(bg.out[0].json.payload.model, ev.DECISION_MODEL);
  const art = { id: 'a1', title: 'T', full_body: 'x'.repeat(9000) };
  const bs = await runCode(codeOf(P2, 'Build Score Payloads'), { input: [art] });
  assert.equal(bs.out.length, 1);
  assert.deepEqual(bs.out[0].json.payload, ev.buildScorePayload(art));
  assert.deepEqual(Object.keys(bs.out[0].json.payload.questions), ev.TOPIC_KEYS);
  assert(bs.out[0].json.payload.state.length < 7100);
  const over = await runCode(codeOf(P2, 'Build Score Payloads'), { input: [art], env: { DECISION_MODEL: 'x/y' } });
  assert.equal(over.out[0].json.payload.model, 'x/y');
});

await t('apply gate: thresholds incl. boundaries, jev failure dropped', async () => {
  const mk = (s, d, p, f) => ({ json: { answers: { is_substantive_news: { noul: s }, in_domain_universe: { noul: d }, is_pure_pr_puff: { noul: p }, content_format: { choice: f } } } });
  const src = [0, 1, 2, 3, 4, 5].map((i) => ({ json: { feed_id: 'f', input_chars: 10, row: { url: 'u' + i, url_hash: 'h' + i, title: 't' }, payload: { model: ev.DECISION_MODEL } } }));
  const input = [
    { ...mk(0.70, 0.75, 0.65, 'paper'), pairedItem: 0 },        // exact boundary: pass
    { ...mk(0.69, 0.9, 0.1, 'paper'), pairedItem: 1 },          // substantive below
    { ...mk(0.9, 0.74, 0.1, 'paper'), pairedItem: 2 },          // domain below
    { ...mk(0.9, 0.9, 0.66, 'paper'), pairedItem: 3 },          // puff above
    { ...mk(0.9, 0.9, 0.1, 'noise'), pairedItem: 4 },           // noise
    { json: { error: 'HTTP 500' }, pairedItem: 5 },             // model error
  ];
  const { out } = await runCode(codeOf(P1, 'Apply Gate'), { input, nodes: { 'Build Gate Payload': src.map((s) => s.json) } });
  assert.equal(out.length, 1);
  assert.equal(out[0].json.row.url, 'u0');
  assert.equal(out[0].json.row.content_format, 'paper');
  assert.equal(out[0].json.row.gate_result.model, ev.DECISION_MODEL);
  assert.equal(out[0].json._run_stats.total_input_chars, 60);
});

await t('filter new: skips remembered rejects, caps at 20 newest', async () => {
  const items = Array.from({ length: 30 }, (_, i) => ({ row: { url_hash: 'h' + i, published_at: new Date(1e12 + i * 1000).toISOString() } }));
  const js = 'const $getWorkflowStaticData = () => ({ rejected: { h29: 1 } });\n' + codeOf(P1, 'Filter New');
  const { out } = await runCode(js, { input: [{}], nodes: { 'Parse Feeds': items } });
  assert.equal(out.length, 20);
  assert.equal(out[0].json.row.url_hash, 'h28');
});

await t('dedupe: chunk + filter new', async () => {
  const items = Array.from({ length: 85 }, (_, i) => ({ json: { row: { url_hash: i.toString(16).padStart(64, '0') } } }));
  const ch = await runCode(codeOf(P1, 'Chunk Hashes'), { input: items.map((i) => i.json) });
  assert.deepEqual(ch.out.map((o) => o.json.hash_list.split(',').length), [40, 40, 5]);
  const fn = await runCode(codeOf(P1, 'Filter New'), { input: [{ url_hash: items[3].json.row.url_hash }, {}], nodes: { 'Parse Feeds': items.map((i) => i.json) } });
  assert.equal(fn.out.length, 20);
});

// ---- Pipeline 2 scrape waterfall
const LONG = 'The quick brown fox jumps over the lazy dog while discussing model inference. '.repeat(20);
const PAGE = `<html><head><meta property="og:image" content="/img/og.png"><title>x</title></head><body>
<nav><p>Home About Contact us today please click</p></nav><header><h1>Site</h1></header>
<article><h2>Heading of the article</h2><p>${LONG}</p><p>Second paragraph with enough words to be kept in the output.</p>
<p><a href="/a">link link link link link link link link link</a></p></article><footer><p>Copyright footer text that should be removed entirely.</p></footer>
<script>var x = "<p>script paragraph that must vanish entirely</p>";</script></body></html>`;
const calls = [];
const mkHelpers = (map) => ({ httpRequest: async (o) => { calls.push(o.url); const v = map(o.url); if (v instanceof Error) throw v; return v; } });
await t('scrape: tier1 (no http), tier2 readability, tier3 jina fallback, failure', async () => {
  const rows = [
    { id: 't1', title: 'A', canonical_url: 'https://a.example/1', raw_rss_html: '<p>' + 'word '.repeat(300) + '</p>', scoring_attempts: 1 },
    { id: 't2', title: 'B', canonical_url: 'https://b.example/2', raw_rss_html: '<p>short</p>', scoring_attempts: 1 },
    { id: 't3', title: 'C', canonical_url: 'https://c.example/3', raw_rss_html: null, scoring_attempts: 1 },
    { id: 'bad', title: 'D', canonical_url: 'https://d.example/4', raw_rss_html: null, scoring_attempts: 3 },
  ];
  const helpers = mkHelpers((u) => {
    if (u === 'https://b.example/2') return PAGE;
    if (u === 'https://c.example/3') return '<html><body><p>tiny</p></body></html>';
    if (u === 'https://r.jina.ai/https://c.example/3') return 'Title: C\nURL Source: x\nMarkdown Content:\n# Head\n' + LONG + ' ![i](http://x/y.png) [link](http://z)';
    return new Error('HTTP 403');
  });
  const { out } = await runCode(codeOf(P2, 'Scrape Waterfall'), { input: rows, helpers });
  const by = Object.fromEntries(out.map((o) => [o.json.id, o.json]));
  assert.equal(by.t1.scrape_tier, 1);
  assert(!calls.some((u) => u.includes('a.example')), 'tier1 must not fetch');
  assert.equal(by.t2.scrape_tier, 2);
  assert(by.t2.full_body.includes('quick brown fox') && !by.t2.full_body.includes('script paragraph') && !by.t2.full_body.includes('Copyright footer') && !by.t2.full_body.includes('Home About'));
  assert.equal(by.t2.found_image, 'https://b.example/img/og.png');
  assert(!calls.includes('https://r.jina.ai/https://b.example/2'), 'jina only when tier2 < 500');
  assert.equal(by.t3.scrape_tier, 3);
  assert(by.t3.full_body.length <= 7000 && !by.t3.full_body.includes('![') && !by.t3.full_body.includes('](') );
  assert(by.bad.scrape_error);
  const f = await runCode(codeOf(P2, 'Collect Scrape Failures'), { input: out.map((o) => o.json) });
  assert.equal(f.out.length, 1);
  assert.equal(f.out[0].json.patch.status, 'failed'); // attempts 3 => failed (OQ-5)
});
await t('scrape: full_body truncated to 7000', async () => {
  const { out } = await runCode(codeOf(P2, 'Scrape Waterfall'), { input: [{ id: 'x', title: 't', raw_rss_html: '<p>' + 'abcdefg '.repeat(2000) + '</p>', scoring_attempts: 1 }] });
  assert.equal(out[0].json.full_body.length, 7000);
});

// ---- Aggregate / sparseWeights
await t('aggregate: sparseWeights drop rules, empty => ready {}, partial failure => retry/failed', async () => {
  const keys = ev.TOPIC_KEYS;
  const arts = [
    { id: 'a1', title: 't', full_body: 'b', scrape_tier: 2, scoring_attempts: 1 },
    { id: 'a2', title: 't', full_body: 'b', scrape_tier: 1, scoring_attempts: 1 },
    { id: 'a3', title: 't', full_body: 'b', scrape_tier: 1, scoring_attempts: 3 },
  ];
  const perTopic1 = { foundation_models: [3, 0.9], agentic_workflows: [2, 0.9], inference_systems: [1, 0.99], ai_coding_devex: [3, 0.44], chips_compute_infra: [2, 0.45] };
  const answers = (f) => ({ answers: Object.fromEntries(keys.map((k) => { const [score, confidence] = f(k); return [k, { score, confidence }]; })) });
  const src = arts.map((a) => ({ id: a.id }));
  const partial = answers(() => [3, 0.9]); delete partial.answers.scientific_ai;
  const input = [
    { json: answers((k) => perTopic1[k] || [0, 0.9]), pairedItem: 0 },
    { json: answers(() => [0, 0.9]), pairedItem: 1 },
    { json: partial, pairedItem: 2 },
  ];
  const { out } = await runCode(codeOf(P2, 'Aggregate Scores'), { input, nodes: { 'Scrape Waterfall': arts, 'Build Score Payloads': src } });
  const by = Object.fromEntries(out.map((o) => [o.json.id, o.json.patch]));
  assert.deepEqual(by.a1.topic_weights, { foundation_models: 1, agentic_workflows: 0.6667, inference_systems: 0.3333, chips_compute_infra: 0.6667 });
  assert.deepEqual(by.a1.topic_weights, ev.sparseWeights(Object.fromEntries(keys.map((k) => [k, { score: (perTopic1[k] || [0])[0], confidence: (perTopic1[k] || [0, 0.9])[1] }]))));
  assert.equal(by.a1.status, 'ready'); assert(by.a1.scored_at); assert.equal(by.a1.scrape_tier, 2);
  assert.deepEqual(by.a2.topic_weights, {}); assert.equal(by.a2.status, 'ready'); // OQ-10
  assert.equal(by.a3.status, 'failed'); assert(by.a3.failed_reason); assert.equal(by.a3.topic_weights, undefined);
  const limited = await runCode(codeOf(P2, 'Aggregate Scores'), { input: [{ json: { error: { message: '429 rate limit' } }, pairedItem: 0 }], nodes: { 'Scrape Waterfall': [arts[2]], 'Build Score Payloads': [src[2]] } });
  assert.equal(limited.out[0].json.patch.status, undefined);
});

// ---- Deployer
const SECRET = 's3cret';
const sign = (buf, s = SECRET) => 'sha256=' + crypto.createHmac('sha256', s).update(buf).digest('hex');
const pushBody = (o = {}) => JSON.stringify({ ref: 'refs/heads/main', before: '0'.repeat(40), after: 'a'.repeat(40), repository: { full_name: 'o/kookaburra' }, commits: [{ added: ['n8n/workflows/pipeline_1_ingest_gate.json', 'README.md'], modified: ['n8n/workflows/x/nested.json', 'src/a.ts'], removed: [] }, { modified: ['n8n/workflows/pipeline_1_ingest_gate.json'] }], ...o });
const verify = async (buf, sig, event = 'push', secret = SECRET) => {
  const helpers = { getBinaryDataBuffer: async () => buf };
  const headers = { 'x-github-event': event }; if (sig !== undefined) headers['x-hub-signature-256'] = sig;
  return (await runCode(codeOf(P3, 'Verify Signature'), { input: [{ headers }], env: { GITHUB_WEBHOOK_SECRET: secret }, helpers })).out[0].json;
};
await t('hmac: valid accepted; wrong/missing/short/tampered/no-secret rejected', async () => {
  const buf = Buffer.from(pushBody());
  assert.equal((await verify(buf, sign(buf))).ok, true);
  assert.equal((await verify(buf, sign(buf, 'wrong'))).ok, false);
  assert.equal((await verify(buf, undefined)).ok, false);
  assert.equal((await verify(buf, 'sha256=abc')).ok, false);
  assert.equal((await verify(Buffer.from(pushBody({ after: 'b'.repeat(40) })), sign(buf))).ok, false);
  assert.equal((await verify(buf, sign(buf), 'push', '')).ok, false);
});
await t('detect: main-only, workflows json only, dedupe; ignores other refs/events', async () => {
  const run = async (body, event = 'push') => (await runCode(codeOf(P3, 'Detect Changes'), { input: [{ ok: true, event, body_text: body }], env: {}, helpers: {} })).out;
  const out = await run(pushBody());
  assert.deepEqual(out.map((o) => o.json.path), ['n8n/workflows/pipeline_1_ingest_gate.json']);
  assert.equal(out[0].json.sha, 'a'.repeat(40));
  assert.equal((await run(pushBody({ ref: 'refs/heads/dev' }))).length, 0);
  assert.equal((await run(pushBody(), 'ping')).length, 0);
  assert.equal((await runCode(codeOf(P3, 'Detect Changes'), { input: [{ ok: false }] })).out.length, 0);
});
await t('fetch/sanitize + upsert: strips keys, create then update (no duplicate), activate', async () => {
  const raw = JSON.stringify({ id: '9', active: true, tags: [1], pinData: {}, versionId: 'v', name: 'WF', nodes: [], connections: {}, settings: { executionOrder: 'v1' } });
  const fs = await runCode(codeOf(P3, 'Fetch and Sanitize'), { input: [{ repo: 'o/r', sha: 'a'.repeat(40), path: 'n8n/workflows/w.json' }], helpers: { httpRequest: async () => raw } });
  const asObj = await runCode(codeOf(P3, 'Fetch and Sanitize'), { input: [{ repo: 'o/r', sha: 'a'.repeat(40), path: 'n8n/workflows/w.json' }], helpers: { httpRequest: async () => JSON.parse(raw) } });
  assert.deepEqual(asObj.out[0].json.workflow, fs.out[0].json.workflow);
  const wfj = fs.out[0].json.workflow;
  assert.deepEqual(Object.keys(wfj), ['name', 'nodes', 'connections', 'settings']);
  const store = []; const log = [];
  const helpers = { httpRequest: async ({ method, url, body }) => {
    log.push(method + ' ' + url.replace('http://localhost:5678/api/v1', ''));
    if (method === 'GET') return { data: store.slice(), nextCursor: null };
    if (method === 'POST' && url.endsWith('/workflows')) { const w = { id: 'n' + (store.length + 1), name: body.name }; store.push(w); return w; }
    return { ok: true };
  } };
  await runCode(codeOf(P3, 'Upsert and Activate'), { input: fs.out, env: { N8N_API_KEY: 'k' }, helpers });
  await runCode(codeOf(P3, 'Upsert and Activate'), { input: fs.out, env: { N8N_API_KEY: 'k' }, helpers });
  assert.equal(store.length, 1);
  assert(log.includes('PUT /workflows/n1') && log.filter((l) => l.endsWith('/activate')).length === 2);
  await assert.rejects(runCode(codeOf(P3, 'Upsert and Activate'), { input: [{ json: { path: 'p', error: 'bad' } }], env: {}, helpers }), /deploy failed/);
});

// ---- Workflow structure
await t('workflow json: required keys, no forbidden keys, pinned model, 15 topic keys', async () => {
  for (const f of [P1, P2, P3]) {
    const w = loadWorkflow(f);
    for (const k of ['name', 'nodes', 'connections', 'settings']) assert(w[k] !== undefined, f + ' missing ' + k);
    for (const k of ['id', 'active', 'tags', 'pinData', 'versionId']) assert(!(k in w), f + ' has ' + k);
    for (const n of w.nodes) for (const c of Object.keys(w.connections)) assert(w.nodes.some((x) => x.name === c));
  }
  const p2 = JSON.stringify(loadWorkflow(P2));
  assert(p2.includes(ev.DECISION_MODEL));
  for (const [f, n] of [[P1, 'Build Gate Payload'], [P1, 'Apply Gate'], [P2, 'Build Score Payloads'], [P2, 'Aggregate Scores']]) {
    const m = /const TOPIC_KEYS = (\[[\s\S]*?\]);/.exec(codeOf(f, n));
    assert.deepEqual(new Function('return ' + m[1])(), ev.TOPIC_KEYS, n);
  }
  const claude = [...readFileSync(new URL('../../CLAUDE.md', import.meta.url), 'utf8').matchAll(/^\| \d+ \| `(\w+)` \|/gm)].map((m) => m[1]);
  assert.deepEqual(claude, ev.TOPIC_KEYS);
});
console.log(`\n${pass} test groups passed`);
