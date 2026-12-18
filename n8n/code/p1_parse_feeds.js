// Pipeline 1 / Parse Feeds: RSS/Atom -> normalized rows (top 15 per feed), canonical URL, sha256 url_hash, in-run dedupe.
// Needs NODE_FUNCTION_ALLOW_BUILTIN=crypto.
const crypto = require('crypto');
const TRACKING = /^(utm_|fbclid$|gclid$|mc_cid$|mc_eid$)/i;

// OQ-8: https, lowercase host, strip fragment, strip utm_*/click-id params, strip trailing slash.
function canonicalizeUrl(raw) {
  let u;
  try { u = new URL(String(raw).trim()); } catch (e) { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  u.protocol = 'https:';
  if (u.port === '80' || u.port === '443') u.port = '';
  u.hash = '';
  for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
  u.pathname = u.pathname.replace(/\/+$/, '');
  let s = u.toString();
  if (u.pathname === '/' && !u.search) s = s.replace(/\/$/, '');
  return s;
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
function hostOf(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return null; } }

const feeds = $('Feed List').all();
const results = $input.all();
const seen = new Set();
const out = [];
results.forEach((res, i) => {
  const p = res.pairedItem;
  const idx = typeof p === 'number' ? p : (p && typeof p.item === 'number' ? p.item : i);
  const feed = feeds[idx] && feeds[idx].json;
  if (!feed) return;
  const xml = res.json && res.json.data;
  if (!res.json || res.json.error || typeof xml !== 'string' || !xml.trim()) {
    console.log('FEED_FAILED', feed.feed_id, feed.url, JSON.stringify(res.json && res.json.error || 'empty').slice(0, 200));
    return;
  }
  const blocks = [...xml.matchAll(/<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi)].map((m) => m[2]).slice(0, feed.max_items || 15);
  let kept = 0;
  for (const b of blocks) {
    const title = stripHtml(tagText(b, 'title'));
    const link = itemLink(b);
    const canonical = link && canonicalizeUrl(link);
    if (!title || !canonical) continue;
    const hash = sha256Hex(canonical);
    if (seen.has(hash)) continue;
    seen.add(hash);
    const encoded = tagText(b, 'content:encoded') || tagText(b, 'content');
    const desc = tagText(b, 'description') || tagText(b, 'summary') || encoded;
    let lead = stripHtml(desc).replace(/\s+/g, ' ');
    if (lead.length < 20) lead = '';
    lead = lead.slice(0, 600);
    let ts = Date.parse(tagText(b, 'pubDate') || tagText(b, 'published') || tagText(b, 'updated') || tagText(b, 'dc:date'));
    const now = Date.now();
    if (Number.isNaN(ts) || ts > now + 3600e3) ts = now;
    const domain = (feed.domain_from_link && hostOf(canonical)) || feed.publisher_domain;
    out.push({ json: {
      feed_id: feed.feed_id,
      row: {
        url: link,
        canonical_url: canonical,
        url_hash: hash,
        title: title.slice(0, 500),
        lead: lead || null,
        publisher: feed.publisher,
        publisher_domain: domain,
        favicon_url: 'https://www.google.com/s2/favicons?domain=' + encodeURIComponent(domain) + '&sz=64',
        image_url: itemImage(b, encoded || desc),
        published_at: new Date(ts).toISOString(),
        raw_rss_html: encoded ? encoded.replace(/\u0000/g, '').slice(0, 100000) : null,
      },
    } });
    kept++;
  }
  console.log('FEED_OK', feed.feed_id, 'items', blocks.length, 'kept', kept);
});
return out;
