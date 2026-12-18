#!/usr/bin/env node
// Builds n8n/workflows/*.json from n8n/code/*.js (Code-node sources). Run: node n8n/build_workflows.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const adapter = readFileSync(path.join(here, 'code/_jev_adapter.js'), 'utf8').trimEnd();
const code = (f) => readFileSync(path.join(here, 'code', f), 'utf8').trimEnd().replace('// @@JEV_ADAPTER@@', adapter);

let n = 0;
const nid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const node = (name, type, typeVersion, position, parameters, extra = {}) => ({ id: nid(), name, type, typeVersion, position, parameters, ...extra });
const codeNode = (name, file, pos, extra) => node(name, 'n8n-nodes-base.code', 2, pos, { mode: 'runOnceForAllItems', jsCode: code(file) }, extra);
const SB_KEY = '={{ $env.SUPABASE_SERVICE_ROLE_KEY }}';
const sbHeaders = (extra = []) => ({ parameters: [
  { name: 'apikey', value: SB_KEY },
  { name: 'Authorization', value: '=Bearer {{ $env.SUPABASE_SERVICE_ROLE_KEY }}' },
  ...extra,
] });
const http = (name, pos, p, extra = {}) => node(name, 'n8n-nodes-base.httpRequest', 4.2, pos, { authentication: 'none', ...p }, extra);
const jevCall = (name, pos, batchSize) => http(name, pos, {
  method: 'POST', url: 'https://api.typesafe.ai/v1/systemone',
  sendHeaders: true, headerParameters: { parameters: [
    { name: 'Authorization', value: '=Bearer {{ $env.JEV_API_KEY }}' },
    { name: 'Content-Type', value: 'application/json' },
  ] },
  sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify($json.payload) }}',
  options: { timeout: 60000, batching: { batch: { batchSize, batchInterval: 0 } } },
}, { retryOnFail: true, maxTries: 3, waitBetweenTries: 2000, onError: 'continueRegularOutput' });
const chain = (...names) => Object.fromEntries(names.slice(0, -1).map((a, i) => [a, { main: [[{ node: names[i + 1], type: 'main', index: 0 }]] }]));
const wf = (name, nodes, connections, settings = {}) => ({ name, nodes, connections, settings: { executionOrder: 'v1', ...settings } });
const write = (file, obj) => writeFileSync(path.join(here, 'workflows', file), JSON.stringify(obj, null, 2) + '\n');

// ---- Pipeline 1 ----
{
  const nodes = [
    node('Every 15 Minutes', 'n8n-nodes-base.scheduleTrigger', 1.2, [0, 0], { rule: { interval: [{ field: 'minutes', minutesInterval: 15 }] } }),
    codeNode('Feed List', 'p1_feed_list.js', [220, 0]),
    http('Fetch Feed', [440, 0], {
      method: 'GET', url: '={{ $json.url }}', sendHeaders: true,
      headerParameters: { parameters: [{ name: 'User-Agent', value: 'Mozilla/5.0 (compatible; KookaburraBot/1.0)' }, { name: 'Accept', value: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*' }] },
      options: { timeout: 20000, redirect: { redirect: { followRedirects: true, maxRedirects: 5 } }, response: { response: { responseFormat: 'text' } }, batching: { batch: { batchSize: 1, batchInterval: 0 } } },
    }, { retryOnFail: true, maxTries: 2, waitBetweenTries: 2000, onError: 'continueRegularOutput' }),
    codeNode('Parse Feeds', 'p1_parse_feeds.js', [660, 0]),
    codeNode('Chunk Hashes', 'p1_chunk_hashes.js', [880, 0]),
    http('Check Existing Hashes', [1100, 0], {
      method: 'GET', url: '={{ $env.SUPABASE_URL }}/rest/v1/articles?select=url_hash&url_hash=in.({{ $json.hash_list }})',
      sendHeaders: true, headerParameters: sbHeaders(), options: { timeout: 30000 },
    }, { alwaysOutputData: true, retryOnFail: true, maxTries: 3, waitBetweenTries: 2000 }),
    codeNode('Filter New', 'p1_filter_new.js', [1320, 0]),
    codeNode('Build Gate Payload', 'p1_build_gate.js', [1540, 0]),
    jevCall('Jev Gate', [1760, 0], 5),
    codeNode('Apply Gate', 'p1_apply_gate.js', [1980, 0]),
    http('Insert Article', [2200, 0], {
      method: 'POST', url: '={{ $env.SUPABASE_URL }}/rest/v1/articles?on_conflict=url_hash',
      sendHeaders: true, headerParameters: sbHeaders([{ name: 'Content-Type', value: 'application/json' }, { name: 'Prefer', value: 'resolution=ignore-duplicates,return=minimal' }]),
      sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify($json.row) }}',
      options: { timeout: 30000, batching: { batch: { batchSize: 5, batchInterval: 0 } } },
    }, { retryOnFail: true, maxTries: 3, waitBetweenTries: 2000, onError: 'continueRegularOutput' }),
  ];
  const names = nodes.map((x) => x.name);
  write('pipeline_1_ingest_gate.json', wf('Pipeline 1 - Ingest and Gate', nodes, chain(...names), { executionTimeout: 900 }));
}

// ---- Pipeline 2 ----
{
  const nodes = [
    node('Every 5 Minutes', 'n8n-nodes-base.scheduleTrigger', 1.2, [0, 0], { rule: { interval: [{ field: 'minutes', minutesInterval: 5 }] } }),
    http('Claim Batch', [220, 0], {
      method: 'POST', url: '={{ $env.SUPABASE_URL }}/rest/v1/rpc/claim_pending_articles',
      sendHeaders: true, headerParameters: sbHeaders([{ name: 'Content-Type', value: 'application/json' }]),
      sendBody: true, specifyBody: 'json', jsonBody: '={"p_limit": 15}', options: { timeout: 30000 },
    }, { alwaysOutputData: true, retryOnFail: true, maxTries: 3, waitBetweenTries: 2000 }),
    codeNode('Scrape Waterfall', 'p2_scrape.js', [440, 0]),
    codeNode('Build Score Payloads', 'p2_build_scores.js', [660, -100]),
    jevCall('Jev Score', [880, -100], 15),
    codeNode('Aggregate Scores', 'p2_aggregate.js', [1100, -100]),
    codeNode('Collect Scrape Failures', 'p2_collect_failures.js', [660, 120]),
    http('Patch Article', [1320, 0], {
      method: 'PATCH', url: '={{ $env.SUPABASE_URL }}/rest/v1/articles?id=eq.{{ $json.id }}',
      sendHeaders: true, headerParameters: sbHeaders([{ name: 'Content-Type', value: 'application/json' }, { name: 'Prefer', value: 'return=minimal' }]),
      sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify($json.patch) }}',
      options: { timeout: 30000, batching: { batch: { batchSize: 5, batchInterval: 0 } } },
    }, { retryOnFail: true, maxTries: 3, waitBetweenTries: 2000, onError: 'continueRegularOutput' }),
  ];
  const c = (to) => ({ main: [[{ node: to, type: 'main', index: 0 }]] });
  const connections = {
    'Every 5 Minutes': c('Claim Batch'),
    'Claim Batch': c('Scrape Waterfall'),
    'Scrape Waterfall': { main: [[{ node: 'Build Score Payloads', type: 'main', index: 0 }, { node: 'Collect Scrape Failures', type: 'main', index: 0 }]] },
    'Build Score Payloads': c('Jev Score'),
    'Jev Score': c('Aggregate Scores'),
    'Aggregate Scores': c('Patch Article'),
    'Collect Scrape Failures': c('Patch Article'),
  };
  write('pipeline_2_topic_scorer.json', wf('Pipeline 2 - Topic Scorer', nodes, connections, { executionTimeout: 600 }));
}

// ---- Git deployer ----
{
  const nodes = [
    node('Deploy Webhook', 'n8n-nodes-base.webhook', 2, [0, 0], { httpMethod: 'POST', path: 'deploy-workflows', responseMode: 'responseNode', options: { rawBody: true } }),
    codeNode('Verify Signature', 'p3_verify.js', [220, 0]),
    node('Signature OK?', 'n8n-nodes-base.if', 1, [440, 0], { conditions: { boolean: [{ value1: '={{ $json.ok }}', value2: true }] } }),
    node('Respond 401', 'n8n-nodes-base.respondToWebhook', 1.1, [660, 120], { respondWith: 'json', responseBody: '={"error":"invalid signature"}', options: { responseCode: 401 } }),
    node('Respond 202', 'n8n-nodes-base.respondToWebhook', 1.1, [660, -60], { respondWith: 'json', responseBody: '={"status":"accepted"}', options: { responseCode: 202 } }),
    codeNode('Detect Changes', 'p3_detect.js', [880, -60]),
    codeNode('Fetch and Sanitize', 'p3_fetch_sanitize.js', [1100, -60]),
    codeNode('Upsert and Activate', 'p3_upsert.js', [1320, -60]),
  ];
  const c = (to) => ({ main: [[{ node: to, type: 'main', index: 0 }]] });
  const connections = {
    'Deploy Webhook': c('Verify Signature'),
    'Verify Signature': c('Signature OK?'),
    'Signature OK?': { main: [[{ node: 'Respond 202', type: 'main', index: 0 }], [{ node: 'Respond 401', type: 'main', index: 0 }]] },
    'Respond 202': c('Detect Changes'),
    'Detect Changes': c('Fetch and Sanitize'),
    'Fetch and Sanitize': c('Upsert and Activate'),
  };
  write('n8n_git_deployer.json', wf('n8n Git Deployer', nodes, connections, { executionTimeout: 300 }));
}
console.log('built');
