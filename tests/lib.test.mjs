// Unit tests for pure functions in src/lib (format.ts, gradient.ts, topics.ts).
// The .ts sources use extensionless imports, which node's type-stripping cannot resolve, so we transpile
// with the repo's own typescript into a scratch dir (offline, no extra deps).
import assert from 'node:assert/strict';
import { test, before } from 'node:test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(root, 'package.json'));
const ts = require('typescript');
const out = mkdtempSync(path.join(tmpdir(), 'kb-lib-'));
writeFileSync(path.join(out, 'package.json'), '{"type":"commonjs"}');
for (const f of ['topics', 'format', 'gradient']) {
  const src = readFileSync(path.join(root, `src/lib/${f}.ts`), 'utf8');
  writeFileSync(path.join(out, `${f}.js`), ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText);
}
const { relativeAge, excerpt, topChips } = require(path.join(out, 'format.js'));
const { topicGradient } = require(path.join(out, 'gradient.js'));
const { TOPIC_KEYS, TOPIC_LABELS, isTopicKey } = require(path.join(out, 'topics.js'));

const NOW = Date.parse('2026-03-10T12:00:00Z');
const ago = (s) => new Date(NOW - s * 1000).toISOString();

test('relativeAge buckets', () => {
  assert.equal(relativeAge(ago(0), NOW), 'now');
  assert.equal(relativeAge(ago(59), NOW), 'now');
  assert.equal(relativeAge(ago(60), NOW), '1m');
  assert.equal(relativeAge(ago(59 * 60 + 59), NOW), '59m');
  assert.equal(relativeAge(ago(3600), NOW), '1h');
  assert.equal(relativeAge(ago(23 * 3600 + 3599), NOW), '23h');
  assert.equal(relativeAge(ago(24 * 3600), NOW), '1d');
  assert.equal(relativeAge(ago(71 * 3600), NOW), '2d');
  assert.equal(relativeAge(new Date(NOW + 5 * 3600_000).toISOString(), NOW), 'now', 'future dates clamp to now');
});

test('excerpt', () => {
  assert.equal(excerpt(null), '');
  assert.equal(excerpt(undefined), '');
  assert.equal(excerpt('  a \n\n b\t c  '), 'a b c', 'whitespace collapsed');
  const exact = 'x'.repeat(280);
  assert.equal(excerpt(exact), exact, '280 chars untouched');
  const long = 'word '.repeat(100);
  const e = excerpt(long);
  assert(e.endsWith('…'));
  assert(e.length <= 281, `len ${e.length}`);
  assert(!/\s…$/.test(e), 'no dangling space before ellipsis');
  assert(!e.slice(0, -1).endsWith('wor'), 'cut on word boundary');
  assert(excerpt('y'.repeat(500)).length <= 281, 'no spaces: hard cut');
});

test('topChips', () => {
  assert.deepEqual(topChips(null), []);
  assert.deepEqual(topChips({}), []);
  const c = topChips({ foundation_models: 1, open_source_ecosystem: 0.67, ai_coding_devex: 0.33, scientific_ai: 0.2 });
  assert.equal(c.length, 3, 'max 3');
  assert.deepEqual(c.map((x) => x.pct), [100, 67, 33]);
  assert.deepEqual(c.map((x) => x.key), ['foundation_models', 'open_source_ecosystem', 'ai_coding_devex']);
  assert.equal(c[0].label, TOPIC_LABELS.foundation_models);
  assert.equal(topChips({ foundation_models: 1, scientific_ai: 0.5 }).length, 2);
  assert.deepEqual(topChips({ bogus_key: 1, foundation_models: 0.5 }).map((x) => x.key), ['foundation_models'], 'unknown keys ignored');
  assert.deepEqual(topChips({ foundation_models: 0 }), [], 'zero weights ignored');
  assert.equal(topChips({ foundation_models: 0.666 })[0].pct, 67);
  assert.equal(topChips({ a_b: 1, foundation_models: 1, scientific_ai: 1, ai_funding_ma: 1 }, 2).length, 2, 'custom max');
});

test('topicGradient deterministic + distinct', () => {
  const w = { foundation_models: 1, scientific_ai: 0.4 };
  const g1 = topicGradient(w, 'id-1');
  assert.equal(g1, topicGradient(w, 'id-1'));
  assert.match(g1, /^linear-gradient\(\d+deg, hsl\(\d+ \d+% \d+%\) 0%, hsl\(\d+ \d+% \d+%\) 100%\)$/);
  assert.notEqual(topicGradient({ scientific_ai: 1 }, 'id-1'), topicGradient({ foundation_models: 1 }, 'id-1'), 'different top topic -> different hue');
  assert.equal(topicGradient({}, 'zzz'), topicGradient(null, 'zzz'), 'empty and null weights equivalent');
  assert.equal(topicGradient({}, 'zzz'), topicGradient(undefined, 'zzz'));
  assert.notEqual(topicGradient({}, 'a'), topicGradient({}, 'b'));
  const all = TOPIC_KEYS.map((k) => topicGradient({ [k]: 1 }, 'same'));
  assert.equal(new Set(all).size, 15, 'each of the 15 topics yields a distinct gradient');
  for (const g of all) { const h = [...g.matchAll(/hsl\((\d+) /g)].map((m) => +m[1]); assert(h.every((x) => x >= 0 && x < 360), g); }
});

test('topics helpers', () => {
  assert.equal(TOPIC_KEYS.length, 15);
  assert(isTopicKey('scientific_ai'));
  assert(!isTopicKey('scientific'));
});
