// Pipeline 2 / Scrape Waterfall (fixed order): tier 1 RSS content:encoded (>1200 chars stripped)
//   -> tier 2 HTTP GET + Readability-lite DOM extraction -> tier 3 r.jina.ai only if tier 2 < 500 chars.
// full_body truncated to 7000. Uses this.helpers.httpRequest (built in); no npm imports.
const T1_MIN = 1200, T2_MIN = 500, BODY_MAX = 7000, MIN_USABLE = 80;
const UA = 'Mozilla/5.0 (compatible; KookaburraBot/1.0)';

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function decodeEntities(s) {
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const cp = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try { return String.fromCodePoint(cp); } catch (x) { return m; }
    }
    return ENT[e.toLowerCase()] ?? m;
  });
}
function stripHtml(html) {
  return decodeEntities(String(html ?? '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/(p|div|li|h[1-6]|blockquote)>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' '))
    .replace(/[ \t\f\v\u00a0]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/\u0000/g, '').trim();
}
const linkDensity = (inner) => {
  const t = stripHtml(inner).length || 1;
  const l = (inner.match(/<a\b[\s\S]*?<\/a>/gi) || []).reduce((n, a) => n + stripHtml(a).length, 0);
  return l / t;
};
function blocksText(container) {
  const parts = [];
  const re = /<(p|h[1-4]|li|blockquote|pre)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let m;
  while ((m = re.exec(container))) {
    const tag = m[1].toLowerCase(), inner = m[2];
    const t = stripHtml(inner).replace(/\s+/g, ' ');
    const min = /^h/.test(tag) ? 8 : tag === 'li' ? 40 : 25;
    if (t.length < min) continue;
    if (linkDensity(inner) > 0.6) continue;
    parts.push(t);
  }
  return parts.join('\n\n');
}
// Resolve a possibly relative href against the page URL (no URL class in the n8n sandbox).
function resolveUrl(href, base) {
  const h = String(href).trim();
  if (/^https?:\/\//i.test(h)) return h;
  const b = /^(https?:)\/\/([^\/?#]+)([^?#]*)/i.exec(String(base));
  if (!b) return null;
  if (h.startsWith('//')) return b[1] + h;
  if (h.startsWith('/')) return b[1] + '//' + b[2] + h;
  if (/^[a-z][a-z0-9+.-]*:/i.test(h)) return null;
  return b[1] + '//' + b[2] + b[3].replace(/[^\/]*$/, '') + h;
}
function metaImage(html, base) {
  for (const re of [
    /<meta\b[^>]*\b(?:property|name)\s*=\s*["'](?:og:image|twitter:image)["'][^>]*\bcontent\s*=\s*["']([^"']+)["']/i,
    /<meta\b[^>]*\bcontent\s*=\s*["']([^"']+)["'][^>]*\b(?:property|name)\s*=\s*["'](?:og:image|twitter:image)["']/i,
  ]) {
    const m = re.exec(html);
    if (m) { const u = resolveUrl(decodeEntities(m[1]), base); if (u) return u; }
  }
  return null;
}
// Readability-lite: drop chrome, prefer <article>, then <main>, then whole body; keep dense paragraphs.
function readabilityLite(html, base) {
  const image = metaImage(html, base);
  const h = html.replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|svg|iframe|form|template|nav|header|footer|aside)\b[\s\S]*?<\/\1>/gi, '');
  const cands = [];
  const arts = [...h.matchAll(/<article\b[^>]*>([\s\S]*?)<\/article>/gi)].map((m) => blocksText(m[1])).sort((a, b) => b.length - a.length);
  if (arts[0]) cands.push(arts[0]);
  const main = /<main\b[^>]*>([\s\S]*?)<\/main>/i.exec(h);
  if (main) cands.push(blocksText(main[1]));
  cands.push(blocksText(h));
  const text = cands.find((c) => c.length >= T2_MIN) ?? cands.reduce((a, b) => (b.length > a.length ? b : a), '');
  return { text, image };
}
function cleanJina(t) {
  let s = String(t ?? '');
  const i = s.indexOf('Markdown Content:');
  if (i >= 0) s = s.slice(i + 'Markdown Content:'.length);
  return s.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s*/gm, '').replace(/\*\*|__/g, '').replace(/\u0000/g, '').replace(/\n{3,}/g, '\n\n').trim();
}
async function get(url, headers, timeout) {
  const r = await this.helpers.httpRequest({ method: 'GET', url, headers, timeout, json: false, returnFullResponse: false });
  const s = Buffer.isBuffer(r) ? r.toString('utf8') : typeof r === 'string' ? r : JSON.stringify(r);
  return s.slice(0, 2000000);
}
async function pool(list, n, fn) {
  const res = new Array(list.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) { const j = i++; res[j] = await fn(list[j]); } }));
  return res;
}
async function scrape(row) {
  const rss = stripHtml(row.raw_rss_html);
  const base = { id: row.id, title: row.title, lead: row.lead, scoring_attempts: row.scoring_attempts, image_url: row.image_url ?? null };
  if (rss.length > T1_MIN) return { ...base, full_body: rss.slice(0, BODY_MAX), scrape_tier: 1, found_image: null };
  const url = row.canonical_url || row.url;
  let t2 = '', image = null;
  try {
    const html = await get.call(this, url, { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml' }, 15000);
    const r = readabilityLite(html, url); t2 = r.text; image = r.image;
  } catch (e) { console.log('TIER2_FAILED', row.id, String(e.message).slice(0, 120)); }
  let body = t2, tier = 2;
  if (t2.length < T2_MIN) {
    try {
      const t3 = cleanJina(await get.call(this, 'https://r.jina.ai/' + url, { 'User-Agent': UA, Accept: 'text/plain' }, 25000));
      if (t3.length > t2.length) { body = t3; tier = 3; }
    } catch (e) { console.log('TIER3_FAILED', row.id, String(e.message).slice(0, 120)); }
  }
  if (body.length < MIN_USABLE && rss.length >= MIN_USABLE) { body = rss; tier = 1; }
  if (body.length < MIN_USABLE) return { ...base, scrape_error: 'scrape_failed: no usable body (tier2=' + t2.length + ' chars)' };
  return { ...base, full_body: body.slice(0, BODY_MAX), scrape_tier: tier, found_image: image };
}
const rows = $input.all().map((i) => i.json).filter((r) => r && r.id);
const done = await pool(rows, 5, (r) => scrape.call(this, r).catch((e) => ({ id: r.id, title: r.title, scoring_attempts: r.scoring_attempts, scrape_error: 'scrape_exception: ' + String(e.message).slice(0, 200) })));
console.log('SCRAPE claimed', rows.length, 'ok', done.filter((d) => !d.scrape_error).length);
return done.map((d) => ({ json: d }));
