// Mobile e2e (390x844, isMobile+hasTouch, DSF 1) against `next start` of a NEXT_PUBLIC_DEMO_MODE=1 build.
// Run via e2e/run.sh (builds, starts server on :3100, runs this, kills only its own server).
// Needs Playwright resolvable: NODE_PATH=/opt/node-tools/node_modules  (not a repo dependency).
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

const BASE = process.env.BASE_URL || 'http://localhost:3100';
const OUT = path.join(__dirname, '..', 'qa-artifacts');
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const check = (name, cond, detail = '') => { results.push({ name, pass: !!cond, detail: String(detail) }); console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && detail ? '  -> ' + detail : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch();
  const mkCtx = () => browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36' });
  let ctx, page, cdp;
  const consoleErrors = [];

  async function fresh(url = '/') {
    if (ctx) await ctx.close();
    ctx = await mkCtx();
    await ctx.addInitScript(() => {
      window.__vib = 0;
      navigator.vibrate = (p) => { window.__vib++; window.__vibArgs = (window.__vibArgs || []).concat([p]); return true; };
    });
    page = await ctx.newPage();
    page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push('console: ' + m.text()); });
    cdp = await ctx.newCDPSession(page);
    await page.goto(BASE + url, { waitUntil: 'networkidle' });
    if (url === '/') await page.waitForSelector('[data-testid=card]');
    await sleep(500);
  }
  const touch = async (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
  async function drag(x0, y0, x1, y1, { steps = 8, dwell = 16 } = {}) {
    await touch('touchStart', [{ x: x0, y: y0 }]);
    for (let i = 1; i <= steps; i++) { await touch('touchMove', [{ x: x0 + ((x1 - x0) * i) / steps, y: y0 + ((y1 - y0) * i) / steps }]); await sleep(dwell); }
    await touch('touchEnd', []);
  }
  async function tap(x, y) { await touch('touchStart', [{ x, y }]); await sleep(30); await touch('touchEnd', []); }
  const swipes = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__kbSwipes || [])));
  const settle = async () => { await sleep(250); await page.waitForFunction(() => document.querySelectorAll('[data-testid=card]').length <= 1, null, { timeout: 4000 }).catch(() => {}); await sleep(200); };
  const shot = (n) => page.screenshot({ path: path.join(OUT, n + '.png') });
  const headline = () => page.locator('[data-testid=headline]').first().innerText().catch(() => null);

  // ---------------- Card anatomy ----------------
  await fresh();
  await shot('01-card');
  const card = page.locator('[data-testid=card]').first();
  const cb = await card.boundingBox();
  check('card renders inside 390x844 viewport', cb && cb.width > 300 && cb.height > 500 && cb.x >= 0 && cb.x + cb.width <= 390 && cb.y + cb.height <= 844, JSON.stringify(cb));
  check('no horizontal overflow', await page.evaluate(() => document.documentElement.scrollWidth <= 390), await page.evaluate(() => document.documentElement.scrollWidth));
  check('card aspect is tall portrait (h/w >= 1.4, ~9:16 feel)', cb.height / cb.width >= 1.4, (cb.height / cb.width).toFixed(2));
  check('publisher shown', (await page.locator('[data-testid=publisher]').first().innerText()) === 'Hugging Face');
  check('relative age shown', /^(now|\d+[mhd])$/.test(await page.locator('[data-testid=age]').first().innerText()));
  check('format pill shown (Breaking)', /breaking/i.test(await page.locator('[data-testid=format-pill]').first().innerText()));
  check('no visible timer or ring on the card (removed in v1.2)', (await page.locator('[data-testid=dwell-ring], [role=progressbar]').count()) === 0);
  check('headline present', ((await headline()) || '').startsWith('Open-weight 70B'));
  const lead = await page.locator('[data-testid=lead]').first().innerText();
  check('lead present and <= ~280 chars', lead.length > 20 && lead.length <= 285, lead.length);
  const chips = await page.locator('[aria-label=Topics] li').allInnerTexts();
  check('2-3 topic chips each with %', chips.length >= 2 && chips.length <= 3 && chips.every((c) => /\d+%/.test(c)), JSON.stringify(chips));
  check('gradient fallback when no image_url', (await page.locator('[data-testid=card-gradient]').count()) === 1 && (await page.locator('[data-testid=card-image]').count()) === 0 &&
        /linear-gradient/.test(await page.locator('[data-testid=card-gradient]').first().evaluate((e) => getComputedStyle(e).backgroundImage)));
  const dk = (await page.locator('[data-testid=dock] button').allInnerTexts()).map((s) => s.trim().replace(/\s+/g, ' '));
  check('dock has Dislike, Save, Read Full, Like', dk.length === 4 && /✕/.test(dk[0]) && (await page.locator('[data-testid=btn-save]').count()) === 1 && /Read Full/i.test(dk[2]) && /♥/.test(dk[3]), JSON.stringify(dk));
  check('dock visible within viewport', await page.locator('[data-testid=dock]').evaluate((e) => { const r = e.getBoundingClientRect(); return r.bottom <= innerHeight && r.top > 0; }));
  check('no console/page errors on load', consoleErrors.length === 0, consoleErrors.join(' | ').slice(0, 300));

  // ---------------- Tap targets + safe area ----------------
  const small = await page.evaluate(() => [...document.querySelectorAll('button,a,[role=button],input')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.width < 43.5 || r.height < 43.5); }).map((e) => `${e.tagName}[${e.getAttribute('aria-label') || e.textContent.trim().slice(0, 12)}] ${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`));
  check('all buttons on card >= 44x44', small.length === 0, small.join('; '));
  const sa = await page.evaluate(() => {
    const out = []; for (const ss of document.styleSheets) { let rules; try { rules = ss.cssRules; } catch { continue; } for (const r of rules) { const t = r.cssText || ''; if (/safe-area-inset/.test(t)) out.push(t); } }
    return { rules: out, vf: document.querySelector('meta[name=viewport]')?.content };
  });
  check('CSS body padding references env(safe-area-inset-*) all four sides', sa.rules.some((r) => /^body/.test(r) && ['top', 'right', 'bottom', 'left'].every((s) => r.includes(`safe-area-inset-${s}`))), sa.rules.join(' || '));
  check('viewport meta has viewport-fit=cover', /viewport-fit=cover/.test(sa.vf || ''), sa.vf);

  // ---------------- Save for later (no card change, no swipe event) ----------------
  const hl0 = await headline();
  const sv = page.locator('[data-testid=btn-save]');
  check('save button starts unsaved', (await sv.getAttribute('data-saved')) === 'false');
  await sv.click(); await sleep(200);
  check('save toggles on without advancing the card', (await sv.getAttribute('data-saved')) === 'true' && (await headline()) === hl0);
  check('saving emits no swipe event', (await swipes()).length === 0, JSON.stringify(await swipes()));
  await sv.click(); await sleep(200);
  check('second tap un-saves', (await sv.getAttribute('data-saved')) === 'false');

  // ---------------- Swipe right = like ----------------
  await fresh();
  await sleep(1200);
  await shot('02-before-swipe');
  await drag(80, 420, 340, 430);
  await sleep(150); await shot('03-after-swipe-right');
  await settle();
  let s = await swipes();
  check('swipe right => exactly 1 like event for article 1', s.length === 1 && s[0].action === 'like' && s[0].article_id.endsWith('000000000001'), JSON.stringify(s));
  check('swipe event payload shape (dwell_ms>=1000, opened_full=false)', s[0] && s[0].dwell_ms >= 1000 && s[0].opened_full === false && Object.keys(s[0]).sort().join() === 'action,article_id,dwell_ms,opened_full', JSON.stringify(s[0]));
  check('next card shown after swipe', ((await headline()) || '').startsWith('Speculative decoding'));
  check('next card also has no timer', (await page.locator('[data-testid=dwell-ring]').count()) === 0);

  // ---------------- Swipe left = dislike ----------------
  await drag(320, 420, 60, 410);
  await settle();
  s = await swipes();
  check('swipe left => dislike event for article 2', s.length === 2 && s[1].action === 'dislike' && s[1].article_id.endsWith('000000000002'), JSON.stringify(s[1]));
  check('quick dislike has small dwell (< 2500ms snap)', s[1].dwell_ms < 2500, s[1].dwell_ms);

  // ---------------- Short drag springs back ----------------
  const before = (await swipes()).length; const hl = await headline();
  await drag(180, 420, 225, 422, { steps: 6, dwell: 60 });
  await sleep(900);
  const tr = await page.locator('[data-testid=card]').first().evaluate((e) => new DOMMatrix(getComputedStyle(e).transform).m41);
  check('short drag (45px, slow) springs back: x ~ 0', Math.abs(tr) < 2, tr);
  const aft = await swipes(); const hl2 = await headline();
  check('short drag emits no event and keeps same card', aft.length === before && hl2 === hl, `before=${before} after=${aft.length} ${JSON.stringify(aft.slice(before))} hl=${hl} -> ${hl2}`);
  await shot('04-after-short-drag');

  // ---------------- Double tap ----------------
  await page.evaluate(() => { window.__vib = 0; window.__vibArgs = []; });
  await tap(190, 300); await sleep(80); await tap(192, 302);
  await sleep(120);
  check('double-tap shows heart burst', (await page.locator('[data-testid=heart-burst]').count()) >= 1);
  await shot('05-heart-burst');
  await sleep(700); await settle();
  s = await swipes();
  check('double-tap => exactly 1 like for article 3', s.length === before + 1 && s[before].action === 'like' && s[before].article_id.endsWith('000000000003'), JSON.stringify(s.slice(before)));
  const vib = await page.evaluate(() => ({ n: window.__vib, a: window.__vibArgs }));
  check('navigator.vibrate(30) called exactly once', vib.n === 1 && vib.a[0] === 30, JSON.stringify(vib));
  // single tap does nothing
  const n1 = (await swipes()).length;
  await tap(190, 300); await sleep(900);
  check('single tap alone: no event, no vibrate', (await swipes()).length === n1 && (await page.evaluate(() => window.__vib)) === 1);
  // Rapid 4-tap on one card (two double-taps before decision lands)
  await page.evaluate(() => { window.__vib = 0; });
  await tap(190, 300); await sleep(40); await tap(190, 300); await sleep(40); await tap(190, 300); await sleep(40); await tap(190, 300);
  await sleep(1000); await settle();
  s = await swipes();
  check('rapid 4-tap: still exactly 1 like event for that article', s.length === n1 + 1, `events=${s.length - n1}`);
  const vib4 = await page.evaluate(() => window.__vib);
  check('rapid 4-tap: vibrate called exactly once per like', vib4 === 1, `vibrate calls=${vib4}`);

  // ---------------- Read Full / sheet ----------------
  await fresh();
  const sEnd = async () => (await swipes()).length;
  await page.locator('[data-testid=btn-read]').last().click();
  await page.waitForSelector('[data-testid=read-sheet]');
  await sleep(600); await shot('06-sheet-open');
  check('Read Full opens bottom sheet with body', (await page.locator('[data-testid=sheet-body]').innerText()).includes('Demo body text'));
  const sb = await page.locator('[data-testid=read-sheet] > div').nth(1).boundingBox();
  check('sheet anchored at bottom edge', sb && Math.abs(sb.y + sb.height - 844) < 3, JSON.stringify(sb));
  check('sheet close button >= 44x44', await page.locator('[data-testid=sheet-close]').evaluate((e) => { const r = e.getBoundingClientRect(); return r.width >= 44 && r.height >= 44; }));
  // gestures disabled while open
  await drag(60, 40, 330, 45);
  await sleep(500);
  check('swipe while sheet open: no event, sheet still open', (await sEnd()) === 0 && (await page.locator('[data-testid=read-sheet]').count()) === 1);
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowLeft'); await sleep(300);
  check('arrow keys while sheet open: no event', (await sEnd()) === 0);
  await tap(190, 40); await sleep(150); await tap(190, 40); await sleep(900);   // double tap on backdrop must not like
  check('double-tap on backdrop does not like', (await sEnd()) === 0);
  await sleep(500);
  if ((await page.locator('[data-testid=read-sheet]').count()) === 0) { await page.locator('[data-testid=btn-read]').last().click(); await page.waitForSelector('[data-testid=read-sheet]'); await sleep(600); }
  // close via X
  await page.locator('[data-testid=sheet-close]').click(); await sleep(700);
  check('sheet closes via close button', (await page.locator('[data-testid=read-sheet]').count()) === 0);
  await page.locator('[data-testid=btn-read]').last().click(); await page.waitForSelector('[data-testid=read-sheet]'); await sleep(500);
  await tap(195, 40); await sleep(700);
  check('sheet closes via backdrop tap', (await page.locator('[data-testid=read-sheet]').count()) === 0);
  await page.locator('[data-testid=btn-read]').last().click(); await page.waitForSelector('[data-testid=read-sheet]'); await sleep(500);
  await page.keyboard.press('Escape'); await sleep(700);
  check('sheet closes via Escape', (await page.locator('[data-testid=read-sheet]').count()) === 0);
  check('closing sheet recorded no swipe', (await sEnd()) === 0);
  check('body scroll lock released after close', (await page.evaluate(() => document.body.style.overflow)) !== 'hidden');
  // swipe after read-full => opened_full true; next article false
  await drag(80, 420, 340, 430); await settle();
  s = await swipes();
  check('swipe after Read Full has opened_full=true (article 1, like)', s.length === 1 && s[0].opened_full === true && s[0].action === 'like', JSON.stringify(s));
  await page.locator('[data-testid=btn-like]').last().click(); await settle();
  s = await swipes();
  check('next article swipe opened_full=false', s.length === 2 && s[1].opened_full === false, JSON.stringify(s[1]));
  // Read Full then swipe via button on same article while sheet open -> dock disabled
  await page.locator('[data-testid=btn-read]').last().click(); await page.waitForSelector('[data-testid=read-sheet]'); await sleep(500);
  check('dock buttons disabled while sheet open', await page.locator('[data-testid=btn-like]').last().isDisabled());
  await page.keyboard.press('Escape'); await sleep(600);

  // ---------------- Dock buttons, keyboard, exactly-one, empty state ----------------
  await fresh();
  await page.locator('[data-testid=btn-dislike]').last().click(); await settle();
  await page.locator('[data-testid=btn-like]').last().click(); await settle();
  await page.keyboard.press('ArrowRight'); await settle();
  await page.keyboard.press('ArrowLeft'); await settle();
  s = await swipes();
  check('dock dislike/like + arrow right/left => dislike,like,like,dislike', s.map((x) => x.action).join() === 'dislike,like,like,dislike', s.map((x) => x.action).join());
  // hammer: double-click like button quickly -> one event per article
  const nb = s.length;
  await page.locator('[data-testid=btn-like]').last().dblclick({ delay: 10 }); await settle();
  s = await swipes();
  check('rapid double-click of Like produces exactly one event for that article', s.length - nb === 1 || (s.length - nb === 2 && new Set(s.map((x) => x.article_id)).size === s.length), `new events=${s.length - nb}`);
  // finish deck
  for (let i = 0; i < 10 && (await page.locator('[data-testid=card]').count()) > 0; i++) { await page.keyboard.press('ArrowLeft'); await settle(); }
  s = await swipes();
  await sleep(400); await shot('07-empty');
  check('empty state shown after deck exhausted', (await page.locator('[data-testid=empty]').count()) === 1 && /caught up/i.test(await page.locator('[data-testid=empty]').innerText()));
  check('exactly one event per article across full deck (7 unique)', s.length === 7 && new Set(s.map((x) => x.article_id)).size === 7, `events=${s.length} unique=${new Set(s.map((x) => x.article_id)).size}`);
  check('no cards left, keys after empty do nothing', await (async () => { await page.keyboard.press('ArrowRight'); await sleep(200); return (await swipes()).length === s.length; })());

  // ---------------- Explore flag & image fallback ----------------
  await fresh();
  for (let i = 0; i < 4; i++) { await page.keyboard.press('ArrowRight'); await settle(); }
  check('explore slot card shows "New territory" flag', (await page.locator('[data-testid=explore-flag]').count()) === 1);
  await shot('08-explore-card');

  // ---------------- Static assets ----------------
  await fresh('/login');
  const mres = await page.request.get(BASE + '/manifest.json');
  const man = await mres.json().catch(() => null);
  check('manifest.json 200 + valid JSON', mres.ok() && !!man);
  check('manifest fields (name, start_url, standalone, theme/bg color)', man && man.name && man.start_url && man.display === 'standalone' && man.theme_color && man.background_color);
  let iconsOk = true; let detail = ''; let hasMask512 = false;
  for (const ic of man?.icons || []) {
    const r = await page.request.get(BASE + ic.src); const b = await r.body();
    const w = b.readUInt32BE(16), h = b.readUInt32BE(20); const [sw, sh] = ic.sizes.split('x').map(Number);
    if (!r.ok() || !/image\/png/.test(r.headers()['content-type'] || '') || w !== sw || h !== sh) { iconsOk = false; detail += `${ic.src}:${r.status()} ${w}x${h}; `; }
    if (ic.purpose === 'maskable' && ic.sizes === '512x512') hasMask512 = true;
  }
  check('manifest icons exist as PNG with declared sizes', iconsOk && (man?.icons || []).length >= 3, detail);
  check('manifest has 512x512 maskable icon', hasMask512);
  check('manifest has 192 and 512 "any" icons', ['192x192', '512x512'].every((z) => (man?.icons || []).some((i) => i.sizes === z && /any/.test(i.purpose || 'any'))));
  const sw = await page.request.get(BASE + '/sw.js');
  check('/sw.js served 200 as JavaScript', sw.ok() && /javascript/.test(sw.headers()['content-type'] || ''), `${sw.status()} ${sw.headers()['content-type']}`);
  check('html links manifest', (await page.locator('link[rel=manifest]').count()) === 1);
  await sleep(1500);
  const regs = await page.evaluate(async () => (await navigator.serviceWorker?.getRegistrations())?.length ?? -1).catch(() => -1);
  check('service worker registered', regs >= 1, regs);

  // ---------------- Login ----------------
  await shot('09-login');
  check('login page renders (heading, email, password, buttons)', (await page.locator('h1').innerText()).includes('Kookaburra') && (await page.locator('#email').count()) === 1 && (await page.locator('#password').count()) === 1 && (await page.locator('button').count()) >= 2);
  const lsmall = await page.evaluate(() => [...document.querySelectorAll('button,input,a')].filter((e) => { const r = e.getBoundingClientRect(); return r.height < 43.5 || r.width < 43.5; }).map((e) => e.tagName + e.id));
  check('login tap targets >= 44x44', lsmall.length === 0, lsmall.join());
  await page.fill('#email', 'not-an-email'); await page.fill('#password', 'longenough1');
  await page.getByRole('button', { name: /^sign in$/i }).click();
  await sleep(300);
  const err = page.locator('[data-testid=login-error]');
  check('invalid email rejected inline', (await err.count()) === 1 && /valid email/i.test(await err.innerText()), (await err.count()) ? await err.innerText() : 'no error element');
  check('invalid email: no "check your email" success state', (await page.locator('[data-testid=check-email]').count()) === 0);
  await shot('10-login-error');

  // ---------------- Hot start picker ----------------
  await fresh('/welcome');
  await shot('11-welcome');
  const cont = page.locator('[data-testid=welcome-continue]');
  check('welcome: 15 topic tiles', (await page.locator('[data-testid^=topic-]').count()) === 15);
  check('welcome: continue disabled with 0 picked', await cont.isDisabled());
  await page.locator('[data-testid=topic-foundation_models]').click();
  await page.locator('[data-testid=topic-agentic_workflows]').click();
  check('welcome: still disabled with 2 picked', await cont.isDisabled());
  await page.locator('[data-testid=topic-scientific_ai]').click();
  check('welcome: enabled with 3 picked, shows count', !(await cont.isDisabled()) && /3 topics/i.test(await cont.innerText()), await cont.innerText());
  check('welcome: picked tile is aria-pressed', (await page.locator('[data-testid=topic-scientific_ai]').getAttribute('aria-pressed')) === 'true');
  check('welcome: skip link present', (await page.locator('[data-testid=welcome-skip]').count()) === 1);
  const wsmall = await page.evaluate(() => [...document.querySelectorAll('button,a')].filter((e) => { const r = e.getBoundingClientRect(); return r.height < 43.5 || r.width < 43.5; }).length);
  check('welcome tap targets >= 44x44', wsmall === 0, wsmall);

  // ---------------- Saved page ----------------
  await fresh('/saved');
  await shot('12-saved');
  check('saved: lists items with Remove', (await page.locator('[data-testid=saved-item]').count()) >= 1 && (await page.locator('[data-testid=saved-remove]').count()) >= 1);
  const n0 = await page.locator('[data-testid=saved-item]').count();
  await page.locator('[data-testid=saved-remove]').first().click(); await sleep(200);
  check('saved: remove drops the row', (await page.locator('[data-testid=saved-item]').count()) === n0 - 1);

  // ---------------- Admin dashboard (demo fixtures) ----------------
  await fresh('/admin');
  await shot('13-admin');
  check('admin: KPI tiles render', (await page.locator('[data-testid=kpi-users]').count()) === 1 && (await page.locator('[data-testid=chart-activity]').count()) === 1);
  await page.locator('[data-testid=tab-users]').click(); await sleep(150);
  check('admin: users table lists users', (await page.locator('[data-testid=user-row]').count()) >= 3);
  await page.locator('[data-testid=user-row] a').first().click();
  await page.waitForSelector('[data-testid=chart-evolution]');
  check('admin: user page shows preference evolution + vector', (await page.locator('[data-testid=affinity-bars] li').count()) === 15);
  await shot('14-admin-user');

  await browser.close();
  const failed = results.filter((r) => !r.pass);
  fs.writeFileSync(path.join(OUT, 'e2e-results.json'), JSON.stringify(results, null, 2));
  console.log(`\nE2E: ${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error('E2E crashed', e); process.exit(2); });
