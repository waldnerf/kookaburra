// Runs the Code-node jsCode from built workflow JSON with stubbed n8n globals.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

export const loadWorkflow = (f) => JSON.parse(readFileSync(path.join(here, '../workflows', f), 'utf8'));
export const codeOf = (wfFile, nodeName) => loadWorkflow(wfFile).nodes.find((n) => n.name === nodeName).parameters.jsCode;

// nodes: { 'Node Name': [json,...] }; input: [json | {json, pairedItem, binary}]
export async function runCode(js, { input = [], nodes = {}, env = {}, helpers = {} } = {}) {
  const wrap = (x) => (x && x.json ? x : { json: x });
  const items = input.map(wrap);
  const $input = { all: () => items, first: () => items[0], last: () => items.at(-1) };
  const $ = (name) => ({ all: () => (nodes[name] || []).map(wrap), first: () => wrap((nodes[name] || [])[0]) });
  const fn = new AsyncFunction('$input', '$', '$env', 'require', 'console', 'Buffer', js);
  const logs = [];
  const con = { log: (...a) => logs.push(a.join(' ')) };
  const out = await fn.call({ helpers }, $input, $, env, require, con, Buffer);
  return { out, logs };
}
