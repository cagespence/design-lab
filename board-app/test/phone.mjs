// The board on a phone, and shared over a link.
//
//   node test/phone.mjs        (run `npm run build` first)
//
// Drives the built board on the neutral lab in look/lab.mjs with touches. The link is tested against a
// stand-in for cloudflared that only prints an address, so nothing here goes on the internet.
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { networkInterfaces, tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { chromium, devices } from 'playwright';
import { ENGINE, makeLab } from '../look/lab.mjs';

const PORT = 5500 + Math.floor(Math.random() * 300), BASE = `http://127.0.0.1:${PORT}`, HOST = 'stand-in-test.trycloudflare.com';
const results = []; let failed = 0;
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, what, ms = 5000) {
  const end = Date.now() + ms;
  for (;;) { try { if (await fn()) return; } catch { /* retry */ } if (Date.now() > end) throw new Error(`timed out: ${what}`); await sleep(50); }
}
const ask = (path, { method = 'GET', headers = {}, body } = {}) => new Promise((ok, no) => {
  const r = request({ host: '127.0.0.1', port: PORT, path, method, headers: { host: HOST, ...headers } }, (res) => { let text = ''; res.on('data', (d) => { text += d; }); res.on('end', () => ok({ status: res.statusCode, headers: res.headers, text })); });
  r.on('error', no); r.end(body);
});
const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
const lab = mkdtempSync(join(tmpdir(), 'design-lab-phone-'));
let server; const errors = [];
try {
  await makeLab(lab, browser);
  const bin = join(lab, 'bin'); mkdirSync(bin);
  writeFileSync(join(bin, 'cloudflared'), `#!/bin/sh\necho "https://${HOST}" >&2\nexec sleep 300\n`); chmodSync(join(bin, 'cloudflared'), 0o755);
  server = spawn(process.execPath, [join(ENGINE, 'template/tools/board.mjs'), '--lab', lab, '--port', String(PORT), '--share'], { env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}`, DESIGN_LAB_VOICE_MOCK: '1' }, stdio: ['ignore', 'pipe', 'inherit'] });
  let out = ''; server.stdout.on('data', (d) => { out += d; });
  await waitFor(() => /shared: /.test(out), 'the shared link is printed', 10000);
  const key = /\?key=([\w-]+)/.exec(out)[1];

  const { defaultBrowserType, ...iphone } = devices['iPhone 15'];
  const ctx = await browser.newContext({ ...iphone, reducedMotion: 'reduce', permissions: ['microphone'] });
  const page = await ctx.newPage(); page.setDefaultTimeout(6000);
  page.on('pageerror', (e) => errors.push(e.message));
  const touch = await ctx.newCDPSession(page);
  const fingers = (type, ...pts) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  const T = (id) => page.getByTestId(id);
  const proto = page.frameLocator('[data-testid=proto]');
  const notes = () => { const f = join(lab, 'stages/gates/gate-2.feedback.json'); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')).notes : []; };
  const home = async () => { await page.goto(BASE); await T('canvas').waitFor(); await sleep(150); };
  const run = async () => { await home(); await page.locator('[data-frame="f2-plan-s01-draft-desktop"]').tap(); await T('cv-run').tap(); await proto.locator('h1').waitFor(); };
  // Every group of controls inside the window, none over another, everything big enough to press.
  const fits = async (what) => {
    const bad = await page.evaluate(() => {
      const seen = (e) => { const r = e.getBoundingClientRect(); return r.width > 1 && getComputedStyle(e).visibility !== 'hidden' && getComputedStyle(e).opacity !== '0' ? r : null; };
      const name = (e) => (e.getAttribute('aria-label') || e.textContent).trim().slice(0, 30), bad = [];
      if (document.documentElement.scrollWidth > innerWidth) bad.push('the page scrolls sideways');
      const isl = [...document.querySelectorAll('.top .isl, .dock .isl')].map((e) => [e, seen(e)]).filter((x) => x[1]);
      for (const [e, r] of isl) if (r.left < 0 || r.right > innerWidth + 0.5 || r.top < 0 || r.bottom > innerHeight + 0.5) bad.push(`off the screen: ${name(e)}`);
      isl.forEach(([a, r], i) => isl.slice(i + 1).forEach(([b, q]) => { if (r.left < q.right - 1 && q.left < r.right - 1 && r.top < q.bottom - 1 && q.top < r.bottom - 1) bad.push(`${name(a)} is over ${name(b)}`); }));
      for (const e of document.querySelectorAll('.top button, .dock button')) { const r = seen(e), h = e.closest('.isl')?.getBoundingClientRect(); if (r && e.matches('.dock button') && e.scrollWidth > e.clientWidth + 1) bad.push(`more in it than fits: ${name(e)}`); if (r && (r.height < 30 || r.width < 30)) bad.push(`too small: ${name(e)} ${Math.round(r.width)}x${Math.round(r.height)}`); if (r && h && (r.right > h.right + 1 || r.left < h.left - 1)) bad.push(`out of its group: ${name(e)}`); }
      return bad;
    });
    assert(!bad.length, `${what}: ${bad.join('; ')}`);
  };
  async function check(name, fn) {
    try { await fn(); results.push(`ok   ${name}`); }
    catch (e) { failed++; results.push(`FAIL ${name}\n     ${String(e.message).split('\n')[0]}`); }
  }

  await check('every control fits, on each view and at a small phone too', async () => {
    for (const width of [393, 360]) {
      await page.setViewportSize({ width, height: 660 });
      await home(); await fits(`canvas ${width}`);
      await page.locator('[data-frame="f2-plan-s01-draft-desktop"]').tap(); await T('cv-run').waitFor(); await fits(`a frame ${width}`);
      await T('cv-run').tap(); await proto.locator('h1').waitFor(); await fits(`prototype ${width}`);
      const top = await page.locator('.top .stepper').boundingBox(), stage = await T('proto').boundingBox();
      assert(stage.y >= top.y + top.height, `the design starts under the bars: ${stage.y} < ${top.y + top.height}`);
    }
    await page.setViewportSize({ width: 393, height: 660 });
  });

  await check('a design made for a desktop is shown whole, not squeezed', async () => {
    await run();
    const w = await proto.locator('body').evaluate(() => innerWidth), box = await T('proto').boundingBox();
    assert(w >= 1000, `it is laid out ${w} wide`); assert(box.x >= 0 && box.x + box.width <= 393.5, `it is ${Math.round(box.width)} wide on the phone`);
  });

  await check('one finger moves the canvas, two zoom it, and neither opens a frame', async () => {
    await home();
    const at = () => page.locator('[data-frame="f2-plan-s01-draft-desktop"]').boundingBox();
    const a = await at();
    await fingers('touchStart', [200, 400]); for (let i = 1; i <= 5; i++) await fingers('touchMove', [200 - i * 12, 400 - i * 8]); await fingers('touchEnd');
    const b = await at(); assert(Math.abs(b.x - a.x + 60) < 3 && Math.abs(b.width - a.width) < 1, `moved ${Math.round(b.x - a.x)}`);
    await sleep(100);
    await fingers('touchStart', [170, 400]); await fingers('touchStart', [170, 400], [230, 400]);
    for (let i = 1; i <= 6; i++) await fingers('touchMove', [170 - i * 10, 400], [230 + i * 10, 400]);
    await fingers('touchEnd');
    const c = await at(); assert(Math.abs(c.width / b.width - 3) < 0.15, `zoomed ${(c.width / b.width).toFixed(2)} times`);
    await sleep(100); assert(!(await T('cv-run').isVisible()), 'no frame was opened');
  });

  await check('Comment, then a tap: a note on what was tapped', async () => {
    await run(); const before = notes().length;
    await T('comment').tap(); await proto.locator('h1').tap({ force: true });
    const box = page.locator('.notecard textarea'); await box.waitFor();
    const r = await page.locator('.notecard').boundingBox(); assert(r.x >= 0 && r.x + r.width <= 393.5, `the note is on the screen: ${Math.round(r.x)} to ${Math.round(r.x + r.width)}`);
    assert(parseFloat(await box.evaluate((e) => getComputedStyle(e).fontSize)) >= 16, 'big enough that Safari does not zoom in');
    await box.fill('Shorter title'); await page.locator('.notecard').getByRole('button', { name: /save|done|add/i }).first().tap();
    await waitFor(() => notes().length === before + 1, 'the note is saved');
  });

  const swipe0 = async (from, to) => { for (let i = 1; i <= 8; i++) { await fingers('touchMove', [200, from + ((to - from) * i) / 8]); await sleep(12); } };
  const swipe = async (from, to, { hold } = {}) => {
    await fingers('touchStart', [200, from]);
    // Whatever happens the finger is lifted, or every later touch fails too; and not before the page has drawn where it is.
    try { await swipe0(from, to); if (hold) await hold(); await page.evaluate(() => new Promise((ok) => { let n = 6; const f = () => (n-- ? requestAnimationFrame(f) : ok()); f(); })); }
    finally { await fingers('touchEnd'); await sleep(600); }
  };
  // Closed for good, or what it did instead.
  const shut = async (sheet, how) => { try { await waitFor(async () => !(await T(sheet).count()), sheet, 3000); } catch { throw new Error(`${sheet} stayed open after ${how}, at ${Math.round((await T(sheet).boundingBox())?.y ?? -1)}`); } };
  // At rest: the same place for a while.
  const still = async (sheet) => { await T(sheet).waitFor(); let y = null, n = 0; await waitFor(async () => { const b = (await T(sheet).boundingBox())?.y; n = b === y && b < 600 ? n + 1 : 0; y = b; return n > 4; }, `${sheet} comes to rest`); return T(sheet).boundingBox(); };
  await check('menus and notes open as a drawer: it follows the finger, and a swipe down or a press outside closes it', async () => {
    await run();
    for (const [id, sheet] of [['start', 'running'], ['where-scn', 'scenario'], ['card-count', 'card-panel']]) {
      const open = async () => { await sleep(300); await T(id).tap(); return still(sheet); };
      const r = await open(); assert(r.x === 0 && Math.round(r.width) === 393 && r.y >= 90, `${id}: ${JSON.stringify(r)}`);
      await swipe(r.y + 14, r.y + 114, { hold: async () => { await waitFor(async () => Math.abs((await T(sheet).boundingBox()).y - r.y - 100) < 30, `${id} follows a drag of 100`, 1500); await swipe0(r.y + 114, 655); } });
      await shut(sheet, 'a swipe on its handle');
      if (r.height > 300) { await open(); await swipe(r.y + 36, 655); await shut(sheet, 'a swipe on what it holds'); } // a short one, let go slowly half way, may stay
      await open(); await page.touchscreen.tap(196, 40); await shut(sheet, 'a press outside');
      const b = await T(id).boundingBox(), hit = () => page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
      await open(); await page.touchscreen.tap(196, 40); await sleep(80); await hit(); await sleep(900); assert(await T(sheet).count(), `${id}: a press while it was leaving was lost`);
      await page.touchscreen.tap(196, 40); await shut(sheet, 'the last press');
    }
  });
  await check('the notes drawer drags up to full height, and a note in it leads to its place', async () => {
    await run(); await T('card-count').tap();
    const y = (await still('card-panel')).y; await swipe(y + 14, y - 220); const up = (await still('card-panel')).y;
    assert(up < y - 120 && up >= 90, `from ${Math.round(y)} to ${Math.round(up)}`);
    const foot = await T('foot-note').boundingBox(); assert(foot.y + foot.height <= 660.5, 'the field for a note is in sight');
  });

  await check('a swipe on a note scrolls the list; the handle takes only the strip it is in', async () => {
    await run(); await T('card-count').tap(); const y = (await still('card-panel')).y; await swipe(y + 14, y - 220); await still('card-panel');
    const list = page.locator('.dw .pscroll');
    await list.evaluate((e) => { const l = e.querySelector('.note'), pad = document.createElement('div'); pad.style.height = '900px'; l.closest('.notes').after(pad); });
    for (const [what, sel] of [['its words', '.dw .note textarea'], ['its place', '.dw .note button.lnk']]) {
      await list.evaluate((e) => { e.scrollTop = 0; }); const b = await page.locator(sel).first().boundingBox();
      await touch.send('Input.synthesizeScrollGesture', { x: b.x + 30, y: b.y + b.height / 2, yDistance: -150, speed: 900, gestureSourceType: 'touch' }); await sleep(300);
      const got = await list.evaluate((e) => e.scrollTop); assert(got > 80, `a swipe of 150 on ${what} moved it ${Math.round(got)}`);
    }
    const r = await page.locator('.dw-h').boundingBox(), under = await page.evaluate(([x, yy]) => !!document.elementFromPoint(x, yy)?.closest('.dw-h'), [196, r.y + r.height + 6]); assert(!under, 'the handle ends where it is drawn');
  });

  await check('pictures come small, once, and are there before the menu opens', async () => {
    await home(); await sleep(300); const got = [];
    page.on('response', (r) => { const u = new URL(r.url()); if (/\.(png|jpg)$/.test(u.pathname)) got.push(u); });
    await run(); await sleep(1800); got.length = 0;
    await T('start').tap(); await page.locator('.start-pic img').first().waitFor();
    const pics = await page.locator('.start-pic img').evaluateAll((l) => l.map((i) => [i.complete && i.naturalWidth > 0, i.currentSrc]));
    assert(pics.length && pics.every(([ok, src]) => ok && /\/small\/320\/.*\?v=/.test(src)), JSON.stringify(pics[0])); assert(!got.length, `${got.length} fetched on opening`);
    const r = await fetch(pics[0][1]); assert(/immutable/.test(r.headers.get('cache-control')) && !/public/.test(r.headers.get('cache-control')), r.headers.get('cache-control'));
    const full = await fetch(pics[0][1].replace('/small/320/', '/files/')); const [a, b] = [(await r.arrayBuffer()).byteLength, (await full.arrayBuffer()).byteLength];
    if (process.platform === 'darwin') assert(a < b, `small ${a}, whole ${b}`);
    for (const p of ['/small/320/lab.json', '/small/321/stages/x.png', '/small/320/..%2Flab.json', '/small/320/stages/../lab.json']) assert([403, 404].includes((await ask(p, { headers: { host: `127.0.0.1:${PORT}` } })).status), `${p} is refused`);
  });

  await check('Talk: a long sentence fits on the screen, and the button shows how to stop', async () => {
    const inject = (body) => fetch(`${BASE}/api/gates/gate-2/voice/mock`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    let id = 900;
    for (const width of [360, 393]) for (const [where, go] of [['canvas', home], ['prototype', run]]) {
      await page.setViewportSize({ width, height: 660 }); await go();
      const button = page.locator('.dock .talkb'); await button.tap(); await T('voice-pill').waitFor(); await sleep(250);
      id++; await inject({ type: 'speech_start', t: 0.1 }); await inject({ type: 'speech_end', id, start: 0.1, end: 0.6 });
      await inject({ type: 'line', id, start: 0.1, end: 0.6, text: 'This is a really long sentence, just to see how much of it fits on the screen before it runs out.' });
      await T('voice-last').waitFor(); await sleep(250);
      const pill = await T('voice-pill').boundingBox(), dock = await page.locator('.dock .tools').boundingBox(), stop = await button.locator('.vstopi').boundingBox();
      assert(pill.x >= 0 && pill.x + pill.width <= width + 0.5, `${where} at ${width}: it runs from ${Math.round(pill.x)} to ${Math.round(pill.x + pill.width)}`);
      assert(Math.abs(pill.x + pill.width / 2 - width / 2) < 2, `${where} at ${width}: in the middle`);
      assert(pill.y + pill.height <= dock.y, `${where} at ${width}: above the tools`);
      assert(stop?.width >= 12 && stop.height >= 12, `${where} at ${width}: the stop square shows`);
      if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `talk-${where}-${width}.png`) });
      await button.tap(); await T('voice-pill').waitFor({ state: 'detached' });
    }
    await page.setViewportSize({ width: 393, height: 660 });
  });

  await check('the shared link opens nothing without its key', async () => {
    for (const path of ['/', '/?key=wrong', '/small/320/stages/x.png', '/api/gates', '/api/gates/gate-2', '/stages/x']) assert((await ask(path)).status === 403, `${path} is refused`);
    assert((await ask('/', { headers: { cookie: 'gate_key=wrong' } })).status === 403, 'a wrong cookie');
    assert((await ask('/api/gates', { headers: { host: 'other.trycloudflare.com', cookie: `gate_key=${key}` } })).status === 403, 'another address');
    const r = await ask(`/?key=${key}`); assert(r.status === 302 && r.headers.location === '/', 'the key is taken out of the address');
    const cookie = r.headers['set-cookie'][0]; assert(/HttpOnly/.test(cookie) && /Secure/.test(cookie) && /SameSite=Lax/.test(cookie), cookie);
    const mine = { cookie: cookie.split(';')[0] };
    assert((await ask('/api/gates', { headers: mine })).status === 200, 'with the key');
    const put = (origin) => ask('/api/gates/gate-2/feedback', { method: 'PUT', headers: { ...mine, ...(origin && { origin }), 'content-type': 'application/json' }, body: '{' });
    assert((await put('https://elsewhere.example')).status === 403 && (await put()).status === 403, 'another site cannot write');
    assert((await put(`https://${HOST}`)).status !== 403, 'the board can');
  });

  await check('over the link, news arrives by asking', async () => {
    const mine = { cookie: `gate_key=${key}` }, path = '/api/gates/gate-2/voice/events?poll=one';
    const first = await ask(path, { headers: mine }); assert(first.status === 200 && /event: voice/.test(first.text), first.text.slice(0, 80));
    const next = ask(path, { headers: mine }); await sleep(150);
    await fetch(`${BASE}/api/gates/gate-2/voice/mock`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'line', text: 'hello there', t0: 0, t1: 1 }) });
    const got = await Promise.race([next, sleep(3000).then(() => null)]); assert(got && /hello there/.test(got.text), `got ${got?.text}`);
  });

  await check('--network opens it on the network address, and only then', async () => {
    const lan = Object.entries(networkInterfaces()).filter(([n]) => /^(en|eth|wl)/.test(n)).flatMap(([, x]) => x).find((x) => x.family === 'IPv4' && !x.internal)?.address;
    if (!lan) return;
    const get = (port, headers = {}, method = 'GET') => fetch(`http://${lan}:${port}/api/gates/gate-2${method === 'PUT' ? '/feedback' : ''}`, { method, headers, body: method === 'PUT' ? '{' : undefined }).then((r) => r.status, () => 'closed');
    assert(await get(PORT) === 'closed', 'closed without --network');
    const port = PORT + 400, open = spawn(process.execPath, [join(ENGINE, 'template/tools/board.mjs'), '--lab', lab, '--port', String(port), '--network'], { env: { ...process.env, DESIGN_LAB_VOICE_MOCK: '1' }, stdio: ['ignore', 'pipe', 'ignore'] });
    try {
      let said = ''; open.stdout.on('data', (d) => { said += d; }); await waitFor(() => said.includes(`network: http://${lan}:${port}/`), 'the address is printed');
      assert(await get(port) === 200, 'open with it');
      assert(await get(port, { origin: 'http://elsewhere.example' }, 'PUT') === 403, 'another site cannot write');
      assert(await get(port, { origin: `http://${lan}:${port}` }, 'PUT') === 400, 'the board can');
      const p = await ctx.newPage(); await p.goto(`http://${lan}:${port}/`); await p.getByTestId('canvas').waitFor(); assert(!await p.getByTestId('talk').count(), 'no Talk where there is no microphone'); await p.close();
    } finally { open.kill(); }
  });

  if (errors.length) { failed++; results.push(`FAIL page errors\n     ${errors.join('\n     ')}`); }
} catch (e) { failed++; results.push(`FAIL set-up\n     ${e.stack}`); } finally {
  server?.kill(); await browser.close(); rmSync(lab, { recursive: true, force: true });
}
console.log(results.join('\n')); console.log(failed ? `\n${failed} failed` : '\nall passed'); process.exit(failed ? 1 : 0);
