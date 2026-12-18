// Deployer / Verify Signature: HMAC-SHA256 of the RAW body, constant-time compare. Webhook must have rawBody enabled.
// Needs NODE_FUNCTION_ALLOW_BUILTIN=crypto and env GITHUB_WEBHOOK_SECRET.
const crypto = require('crypto');
function verify(rawBuf, header, secret) {
  if (!secret || typeof header !== 'string' || !rawBuf) return false;
  const expected = Buffer.from('sha256=' + crypto.createHmac('sha256', secret).update(rawBuf).digest('hex'), 'utf8');
  const got = Buffer.from(header, 'utf8');
  if (got.length !== expected.length) return false;
  return crypto.timingSafeEqual(got, expected);
}
const item = $input.first();
const headers = (item.json && item.json.headers) || {};
let raw = null;
try { raw = await this.helpers.getBinaryDataBuffer(0, 'data'); } catch (e) {
  const b64 = item.binary && item.binary.data && item.binary.data.data;
  if (b64) raw = Buffer.from(b64, 'base64');
}
const ok = verify(raw, headers['x-hub-signature-256'], $env.GITHUB_WEBHOOK_SECRET);
if (!ok) return [{ json: { ok: false, reason: 'invalid or missing signature' } }];
return [{ json: { ok: true, event: headers['x-github-event'] || '', delivery: headers['x-github-delivery'] || '', body_text: raw.toString('utf8') } }];
