// Pipeline 1 / Parse Feeds: fetch each feed (primary url, then optional fallback_urls in order; first with >=1 parsed item wins),
// then RSS/Atom -> normalized rows (top 15 per feed), canonical URL, sha256 url_hash, in-run dedupe.
// A failed feed (non-2xx/timeout/network/zero items on every URL) logs FEED_FAILED and never fails the run.
// Uses this.helpers.httpRequest (built in), 15s timeout, bounded concurrency.
// Needs NODE_FUNCTION_ALLOW_BUILTIN=crypto.
const crypto = require('crypto');
const TRACKING = /^(utm_|fbclid$|gclid$|mc_cid$|mc_eid$)/i;

// OQ-8: https, lowercase host, strip fragment, strip utm_*/click-id params, strip trailing slash.
// Written without the URL class: it is not available inside n8n's Code-node sandbox.
function safeDecode(s) { try { return decodeURIComponent(s); } catch (e) { return s; } }
function canonicalizeUrl(raw) {
  const m = /^(https?):\/\/([^\/?#]*)([^?#]*)(\?[^#]*)?(#.*)?$/i.exec(String(raw).trim());
  if (!m) return null;
  const host = m[2].replace(/^[^@]*@/, '').toLowerCase().replace(/:(80|443)$/, '');
  if (!host) return null;
  let path = m[3].replace(/\/+$/, '').replace(/ /g, '%20');
  let query = '';
  if (m[4]) {
    const kept = m[4].slice(1).split('&').filter((p) => p && !TRACKING.test(safeDecode(p.split('=')[0])));
    if (kept.length) query = '?' + kept.join('&');
  }
  if (!path && query) path = '/';
  return 'https://' + host + path + query;
}
const sha256Hex = (s) => crypto.createHash('sha256').update(s).digest('hex');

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
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/(p|div|li|h[1-6]|blockquote)>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' '))
    .replace(/[ \t\f\v\u00a0]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/\u0000/g, '').trim();
}
// Text of the first <name>...</name>; CDATA kept verbatim, otherwise entity-decoded.
function tagText(block, name) {
  const m = new RegExp('<' + name + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + name + '>', 'i').exec(block);
  if (!m) return '';
  const raw = m[1];
  if (/<!\[CDATA\[/.test(raw)) return raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim();
  return decodeEntities(raw).trim();
}
function attr(tag, name) {
  const m = new RegExp('\\b' + name + '\\s*=\\s*("([^"]*)"|\'([^\']*)\')', 'i').exec(tag);
  return m ? decodeEntities(m[2] ?? m[3]) : '';
}
function itemLink(block) {
  const t = tagText(block, 'link');
  if (/^https?:\/\//i.test(t)) return t;
  const tags = block.match(/<link\b[^>]*>/gi) || [];
  const pick = tags.find((x) => /rel\s*=\s*["']alternate["']/i.test(x) && attr(x, 'href')) || tags.find((x) => !/rel\s*=/i.test(x) && attr(x, 'href'));
  if (pick) return attr(pick, 'href');
  const guid = tagText(block, 'guid');
  return /^https?:\/\//i.test(guid) ? guid : '';
}
function itemImage(block, html) {
  const mc = (block.match(/<media:(?:content|thumbnail)\b[^>]*>/gi) || []).find((x) => attr(x, 'url') && (!attr(x, 'medium') || attr(x, 'medium') === 'image') && !/video|audio/i.test(attr(x, 'type')));
  if (mc) return attr(mc, 'url');
  const enc = (block.match(/<(?:enclosure|link)\b[^>]*>/gi) || []).find((x) => /image\//i.test(attr(x, 'type')) && (attr(x, 'url') || attr(x, 'href')));
  if (enc) return attr(enc, 'url') || attr(enc, 'href');
  const img = /<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/i.exec(html || '');
  if (img && /^https?:\/\//i.test(img[1]) && !/1x1|pixel|spacer|tracking/i.test(img[1])) return decodeEntities(img[1]);
  return null;
}
function hostOf(u) { const m = /^https?:\/\/([^\/?#:]+)/i.exec(String(u)); return m ? m[1].toLowerCase().replace(/^www\./, '') : null; }

const FETCH_TIMEOUT = 15000, CONCURRENCY = 4;
const UA = 'Mozilla/5.0 (compatible; KookaburraBot/1.0)';
const ACCEPT = 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*';

// Parse one feed document into candidate rows (valid title + canonical link), before cross-feed dedupe.
function parseFeed(feed, xml) {
  const blocks = [...xml.matchAll(/<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi)].map((m) => m[2]).slice(0, feed.max_items || 15);
  const cands = [];
  for (const b of blocks) {
    const title = stripHtml(tagText(b, 'title'));
    const link = itemLink(b);
    const canonical = link && canonicalizeUrl(link);
    if (!title || !canonical) continue;
    const encoded = tagText(b, 'content:encoded') || tagText(b, 'content');
    const desc = tagText(b, 'description') || tagText(b, 'summary') || encoded;
    let lead = stripHtml(desc).replace(/\s+/g, ' ');
    if (lead.length < 20) lead = '';
    lead = lead.slice(0, 600);
    let ts = Date.parse(tagText(b, 'pubDate') || tagText(b, 'published') || tagText(b, 'updated') || tagText(b, 'dc:date'));
    const now = Date.now();
    if (Number.isNaN(ts) || ts > now + 3600e3) ts = now;
    const domain = (feed.domain_from_link && hostOf(canonical)) || feed.publisher_domain;
    cands.push({ hash: sha256Hex(canonical), row: {
      url: link,
      canonical_url: canonical,
      url_hash: sha256Hex(canonical),
      title: title.slice(0, 500),
      lead: lead || null,
      publisher: feed.publisher,
      publisher_domain: domain,
      favicon_url: 'https://www.google.com/s2/favicons?domain=' + encodeURIComponent(domain) + '&sz=64',
      image_url: itemImage(b, encoded || desc),
      published_at: new Date(ts).toISOString(),
      raw_rss_html: encoded ? encoded.replace(/\u0000/g, '').slice(0, 100000) : null,
    } });
  }
  return { blocks: blocks.length, cands };
}

async function fetchText(url) {
  const r = await this.helpers.httpRequest({ method: 'GET', url, headers: { 'User-Agent': UA, Accept: ACCEPT }, timeout: FETCH_TIMEOUT, json: false, returnFullResponse: false });
  return (Buffer.isBuffer(r) ? r.toString('utf8') : typeof r === 'string' ? r : '').slice(0, 5000000);
}
async function pool(list, n, fn) {
  const res = new Array(list.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) { const j = i++; res[j] = await fn(list[j]); } }));
  return res;
}
// Sequential per feed: primary first, then fallbacks (https only) until one yields >=1 parsed item.
async function loadFeed(feed) {
  const urls = [feed.url, ...(Array.isArray(feed.fallback_urls) ? feed.fallback_urls : [])].filter((u) => /^https:\/\//i.test(String(u)));
  const attempts = [];
  for (let k = 0; k < urls.length; k++) {
    try {
      const xml = await fetchText.call(this, urls[k]);
      if (!xml.trim()) throw new Error('empty response');
      const parsed = parseFeed(feed, xml);
      if (!parsed.cands.length) throw new Error('zero items');
      return { feed, parsed, url: urls[k], fallback: k > 0, attempts };
    } catch (e) {
      attempts.push({ url: urls[k], error: String((e && (e.message || e.code)) || e).slice(0, 120) });
    }
  }
  return { feed, parsed: null, attempts };
}

const loaded = await pool($input.all().map((i) => i.json).filter((f) => f && f.url), CONCURRENCY, (f) => loadFeed.call(this, f));
const seen = new Set();
const out = [];
for (const r of loaded) {
  const { feed } = r;
  if (!r.parsed) {
    console.log('FEED_FAILED', feed.feed_id, 'attempts', JSON.stringify(r.attempts));
    continue;
  }
  let kept = 0;
  for (const c of r.parsed.cands) {
    if (seen.has(c.hash)) continue;
    seen.add(c.hash);
    out.push({ json: { feed_id: feed.feed_id, feed_url_used: r.url, feed_used_fallback: r.fallback, row: c.row } });
    kept++;
  }
  console.log('FEED_OK', feed.feed_id, r.fallback ? 'FALLBACK' : 'primary', r.url, 'items', r.parsed.blocks, 'kept', kept, r.attempts.length ? 'failed_before ' + JSON.stringify(r.attempts) : '');
}
return out;
