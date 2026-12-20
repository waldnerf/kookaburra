// JSON parse, node --check of every Code node, no ~latest model aliases.
import { readFileSync, writeFileSync, mkdtempSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const dir = fileURLToPath(new URL('../workflows/', import.meta.url));
const tmp = mkdtempSync(path.join(tmpdir(), 'n8ncheck-'));
let fail = 0, codeNodes = 0;
for (const f of readdirSync(dir).filter((x) => x.endsWith('.json'))) {
  const text = readFileSync(dir + f, 'utf8');
  const w = JSON.parse(text);
  if (/(jev|decider)-latest|"~[a-z]+\//i.test(text)) { console.log('FAIL unpinned model alias in', f); fail++; }
  for (const n of w.nodes.filter((x) => x.type === 'n8n-nodes-base.code')) {
    const p = path.join(tmp, `${f}.${n.name.replace(/\W+/g, '_')}.js`);
    writeFileSync(p, '(async function(){\n' + n.parameters.jsCode + '\n})');
    try { execFileSync(process.execPath, ['--check', p], { stdio: 'pipe' }); codeNodes++; } catch (e) { console.log('FAIL node --check', f, n.name, String(e.stderr).slice(0, 300)); fail++; }
  }
  if (/eyJ|sk-[A-Za-z0-9]{10}/.test(text)) { console.log('FAIL possible secret in', f); fail++; }
  console.log('ok', f, 'nodes', w.nodes.length);
}
console.log(`code nodes checked: ${codeNodes}; failures: ${fail}`);
process.exit(fail ? 1 : 0);
