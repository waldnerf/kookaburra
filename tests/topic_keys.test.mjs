// Topic-key alignment across all layers. Run: node tests/topic_keys.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (p) => readFileSync(path.join(root, p), 'utf8');
const ls = (d, re) => readdirSync(path.join(root, d)).filter((f) => re.test(f)).sort();

// Canonical list = CLAUDE.md table rows "| n | `key` | scope |"
const claude = rd('CLAUDE.md');
const CANON = [...claude.matchAll(/^\|\s*(\d+)\s*\|\s*`([a-z_]+)`\s*\|/gm)].map((m) => m[2]);
const KEYLIKE = /\b[a-z]+(?:_[a-z0-9]+)+\b/g;

const lev = (a, b) => {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i-1][j] + 1, d[i][j-1] + 1, d[i-1][j-1] + (a[i-1] === b[j-1] ? 0 : 1));
  return d[a.length][b.length];
};
// Any key-like token within edit distance 1-3 of a canonical key (but not equal) is a probable typo.
const typos = (text) => {
  const bad = new Set();
  for (const tok of new Set(text.match(KEYLIKE) ?? []))
    if (!CANON.includes(tok) && CANON.some((k) => { const l = lev(tok, k); return l > 0 && l <= 2 && tok.length > 8; })) bad.add(tok);
  return [...bad];
};
// Array literal after a marker, e.g. TOPIC_KEYS = [ ... ]
const arrayAfter = (text, re) => {
  const m = re.exec(text); if (!m) return null;
  const start = text.indexOf('[', m.index); const end = text.indexOf(']', start);
  return [...text.slice(start, end).matchAll(/'([a-z_]+)'/g)].map((x) => x[1]);
};

test('CLAUDE.md lists exactly 15 distinct keys numbered 1..15', () => {
  assert.equal(CANON.length, 15);
  assert.equal(new Set(CANON).size, 15);
  const nums = [...claude.matchAll(/^\|\s*(\d+)\s*\|\s*`[a-z_]+`/gm)].map((m) => +m[1]);
  assert.deepEqual(nums, [...Array(15).keys()].map((i) => i + 1));
});

test('supabase/migrations/001*.sql topic_keys() same set and order', () => {
  const f = ls('supabase/migrations', /^001.*\.sql$/)[0];
  const sql = rd('supabase/migrations/' + f);
  const m = /function public\.topic_keys\(\)[\s\S]*?array\[([\s\S]*?)\]/.exec(sql);
  assert(m, 'topic_keys() not found');
  assert.deepEqual([...m[1].matchAll(/'([a-z_]+)'/g)].map((x) => x[1]), CANON);
  assert.deepEqual(typos(sql), []);
});

test('src/lib/topics.ts TOPIC_KEYS order + TOPIC_LABELS has exactly the 15', () => {
  const ts = rd('src/lib/topics.ts');
  assert.deepEqual(arrayAfter(ts, /TOPIC_KEYS\s*=/), CANON);
  const lm = /TOPIC_LABELS[^=]*=\s*\{([\s\S]*?)\n\};/.exec(ts);
  assert(lm, 'TOPIC_LABELS not found');
  const keys = [...lm[1].matchAll(/^\s*([a-z_]+)\s*:/gm)].map((x) => x[1]);
  assert.deepEqual(keys, CANON);
  assert.deepEqual(typos(ts), []);
});

test('other src/** files only reference valid keys', () => {
  const walk = (d) => readdirSync(path.join(root, d), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(d, e.name)) : /\.(tsx?|css)$/.test(e.name) ? [path.join(d, e.name)] : []);
  for (const f of walk('src')) {
    const t = rd(f);
    assert.deepEqual(typos(t), [], f);
    const m = /\bTOPIC_KEYS\s*(?::[^=]+)?=\s*\[/.exec(t);
    if (m && !f.endsWith('topics.ts')) assert.deepEqual(arrayAfter(t, /TOPIC_KEYS\s*(?::[^=]+)?=/), CANON, f);
  }
});

test('evals/run_jev_eval.mjs TOPIC_KEYS order + TOPIC_DESC keys', async () => {
  const js = rd('evals/run_jev_eval.mjs');
  assert.deepEqual(arrayAfter(js, /TOPIC_KEYS\s*=/), CANON);
  const mod = await import(pathToFileURL(path.join(root, 'evals/run_jev_eval.mjs')).href);
  assert.deepEqual(mod.TOPIC_KEYS, CANON);
  assert.deepEqual(Object.keys(mod.TOPIC_DESC), CANON);
  assert.deepEqual(typos(js), []);
});

test('golden_articles.json topic keys valid', () => {
  const g = JSON.parse(rd('evals/golden_articles.json'));
  for (const it of g.items) for (const k of Object.keys(it.topics ?? {})) assert(CANON.includes(k), `${it.id}: ${k}`);
});

test('n8n/code/*.js adapter TOPIC_KEYS order + TOPIC_DESC', () => {
  const js = rd('n8n/code/_jev_adapter.js');
  assert.deepEqual(arrayAfter(js, /TOPIC_KEYS\s*=/), CANON);
  const dm = /TOPIC_DESC\s*=\s*\{([\s\S]*?)\n\};/.exec(js);
  assert.deepEqual([...dm[1].matchAll(/^\s*([a-z_]+)\s*:/gm)].map((x) => x[1]), CANON);
  for (const f of ls('n8n/code', /\.js$/)) assert.deepEqual(typos(rd('n8n/code/' + f)), [], f);
});

test('n8n/workflows/*.json Code nodes: every embedded TOPIC_KEYS equals canon; no typos', () => {
  let found = 0;
  for (const f of ls('n8n/workflows', /\.json$/)) {
    const text = rd('n8n/workflows/' + f);
    const w = JSON.parse(text);
    assert.deepEqual(typos(text), [], f);
    for (const n of w.nodes.filter((x) => x.type === 'n8n-nodes-base.code')) {
      const code = n.parameters.jsCode;
      const arr = arrayAfter(code, /TOPIC_KEYS\s*=/);
      if (arr) { found++; assert.deepEqual(arr, CANON, `${f}/${n.name}`); }
      const dm = /TOPIC_DESC\s*=\s*\{([\s\S]*?)\n\};/.exec(code);
      if (dm) assert.deepEqual([...dm[1].matchAll(/^\s*([a-z_]+)\s*:/gm)].map((x) => x[1]), CANON, `${f}/${n.name} DESC`);
    }
  }
  assert(found > 0, 'no TOPIC_KEYS found in any workflow Code node');
});

test('n8n adapter text embedded in workflows equals n8n/code/_jev_adapter.js', () => {
  const adapter = rd('n8n/code/_jev_adapter.js').trimEnd();
  let n = 0;
  for (const f of ls('n8n/workflows', /\.json$/)) for (const nd of JSON.parse(rd('n8n/workflows/' + f)).nodes) {
    const c = nd.parameters?.jsCode; if (c && c.includes('const TOPIC_KEYS')) { n++; assert(c.includes(adapter), `${f}/${nd.name} adapter drift`); }
  }
  assert(n > 0);
});

test('no jev-latest anywhere; jev-1.14.0 pinned in evals, n8n, golden', () => {
  const skip = new Set(['node_modules', '.next', '.git', 'qa-artifacts']);
  const walk = (d) => readdirSync(path.join(root, d), { withFileTypes: true }).flatMap((e) =>
    skip.has(e.name) ? [] : e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
  const offenders = [];
  for (const f of walk('.')) {
    if (/package-lock|\.(png|ico|jpg|woff2?)$|tests\/topic_keys/.test(f)) continue;
    const t = readFileSync(path.join(root, f), 'utf8');
    // allow prose that forbids it ("Never jev-latest"); flag usage as a value
    for (const l of t.split('\n')) if (/jev-latest/i.test(l) && !/never|not|no |don't|forbid|ban|must|pinned|fail|assert|reject|unpinned/i.test(l)) offenders.push(`${f}: ${l.trim().slice(0, 100)}`);
  }
  assert.deepEqual(offenders, []);
  assert.match(rd('evals/run_jev_eval.mjs'), /JEV_MODEL\s*=\s*'jev-1\.14\.0'/);
  assert.equal(JSON.parse(rd('evals/golden_articles.json')).model, 'jev-1.14.0');
  assert.match(rd('n8n/code/_jev_adapter.js'), /jev-1\.14\.0/);
  for (const f of ['pipeline_1_ingest_gate.json', 'pipeline_2_topic_scorer.json']) assert(rd('n8n/workflows/' + f).includes('jev-1.14.0'), f);
});
