// End-to-end test of local voice review on the gate board (mock STT + mock cleanup, real board server + Chromium).
//
//   node board-app/test/voice.mjs
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '../..');
const ENGINE = join(REPO, 'plugins/design-lab-v2/engine');
const SERVER = join(ENGINE, 'template/tools/board.mjs');
const PORT = 4500 + Math.floor(Math.random() * 300);
const BASE = `http://127.0.0.1:${PORT}`;

const results = [];
let failed = 0;
async function check(name, fn) {
  try { await fn(); results.push(`ok   ${name}`); }
  catch (e) { failed++; results.push(`FAIL ${name}\n     ${String(e.message).split('\n')[0]}`); }
}
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms = 4000, what = 'condition') {
  const end = Date.now() + ms;
  for (;;) { try { if (await fn()) return; } catch { /* retry */ } if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await sleep(50); }
}

// Tiny valid 16x10 PNG (solid gray) so static frame captures load and crop cleanly.
const PNG_1X1 = Buffer.from('89504e470d0a1a0a0000000d49484452000000100000000a0802000000370671310000001349444154789c63c8c9c907041805a360148c0200698002857b4bc6460000000049454e44ae426082', 'hex');

function makeVoiceLab() {
  const lab = mkdtempSync(join(tmpdir(), 'design-lab-voice-'));
  execFileSync(process.execPath, [join(ENGINE, 'bin/lab.mjs'), 'init', lab, '--name', 'Voice Test', '--no-git']);

  // Copy real Tally inbox fixture prototype + shared assets into stages/F2/f2-inbox/.
  const dir = join(lab, 'stages/F2/f2-inbox');
  mkdirSync(join(dir, 'captures'), { recursive: true });
  cpSync(join(REPO, 'board-app/fixture/prototypes/inbox'), join(dir, 'app'), { recursive: true });
  cpSync(join(REPO, 'board-app/fixture/prototypes/shared'), join(dir, 'shared'), { recursive: true });
  writeFileSync(join(dir, 'captures/f2-inbox-s01-01.png'), PNG_1X1);

  // Two gates: gate-3 (live) and calibration (closed initially; we flip it live for the pair test).
  mkdirSync(join(lab, 'board/gates/gate-3'), { recursive: true });
  writeFileSync(join(lab, 'board/gates/gate-3/gate.json'), JSON.stringify({
    gate_id: 'gate-3',
    lab_name: 'Voice Test',
    stage: 'F2',
    status: 'live',
    published_at: '2026-12-17T10:00:00Z',
    title: 'Prototypes',
    scenarios: [{ id: 's01', person: 'Dario', goal: 'Review Monday queue' }],
    questions: [{ id: 'q1', question: 'Should bulk approve stay visible?', directions: ['f2-inbox'] }],
    items: [{
      kind: 'direction',
      id: 'f2-inbox',
      name: 'Approval inbox',
      one_liner: 'Single queue with inline review',
      recommended: true,
      prototype: 'stages/F2/f2-inbox/app/index.html',
      prototype_starts: [{ hash: '#s01-monday', caption: 'Monday queue', scenario: 's01' }],
      images: [{ src: 'stages/F2/f2-inbox/captures/f2-inbox-s01-01.png', caption: 'Monday queue' }],
      frames: [{ id: 'f2-inbox-s01-01', src: 'stages/F2/f2-inbox/captures/f2-inbox-s01-01.png', scenario: 's01', step: 1, caption: 'Queue overview', key: true }],
      parts: [{ id: 'p1', name: 'Totals bar', what: 'Summary counts at top', frame: 'f2-inbox-s01-01', region: { x: 0.05, y: 0.05, w: 0.9, h: 0.25 } }],
    }],
  }, null, 2));

  mkdirSync(join(lab, 'board/gates/calibration'), { recursive: true });
  writeFileSync(join(lab, 'board/gates/calibration/gate.json'), JSON.stringify({
    gate_id: 'calibration',
    lab_name: 'Voice Test',
    stage: 'Calibration',
    status: 'closed',
    published_at: '2026-12-16T10:00:00Z',
    title: 'Calibration',
    items: [
      { kind: 'pair', id: 'p01', question: 'Which list density is calmer?', a: { src: 'stages/F2/f2-inbox/captures/f2-inbox-s01-01.png', caption: 'Compact' }, b: { src: 'stages/F2/f2-inbox/captures/f2-inbox-s01-01.png', caption: 'Airy' } },
      { kind: 'pair', id: 'p02', question: 'Which filter bar works better?', a: { src: 'stages/F2/f2-inbox/captures/f2-inbox-s01-01.png', caption: 'Inline' }, b: { src: 'stages/F2/f2-inbox/captures/f2-inbox-s01-01.png', caption: 'Drawer' } },
    ],
  }, null, 2));

  // Multi-frame HTML sketch direction for verifying passive voice hover tracking across sketch frame switches.
  const vDir = join(lab, 'stages/visual/v-calm');
  mkdirSync(join(vDir, 'app'), { recursive: true });
  writeFileSync(join(vDir, 'app/desktop.html'), '<!doctype html><html><body style="margin:0;padding:40px"><button id="desk-btn" style="padding:16px 24px">Desktop Action</button></body></html>');
  writeFileSync(join(vDir, 'app/dark.html'), '<!doctype html><html><body style="margin:0;padding:40px;background:#111;color:#fff"><button id="dark-btn" style="padding:16px 24px">Dark Action</button></body></html>');
  mkdirSync(join(lab, 'board/gates/gate-visual'), { recursive: true });
  writeFileSync(join(lab, 'board/gates/gate-visual/gate.json'), JSON.stringify({
    gate_id: 'gate-visual',
    lab_name: 'Voice Test',
    stage: 'visual',
    status: 'closed',
    published_at: '2026-12-16T09:00:00Z',
    title: 'Visual directions',
    items: [{
      kind: 'direction',
      id: 'v-calm',
      name: 'Calm Editorial',
      one_liner: 'Two live HTML frames',
      sketch: { html: 'stages/visual/v-calm/app/desktop.html', label: 'Desktop', width: 800, height: 500 },
      images: [
        { id: 'desktop', html: 'stages/visual/v-calm/app/desktop.html', label: 'Desktop', theme: 'light', width: 800, height: 500 },
        { id: 'dark', html: 'stages/visual/v-calm/app/dark.html', label: 'Dark preview', theme: 'dark', width: 800, height: 500 },
      ],
    }],
  }, null, 2));

  return lab;
}

const fbPath = (lab, gate) => join(lab, 'stages/gates', `${gate}.feedback.json`);
const readFb = (lab, gate) => JSON.parse(readFileSync(fbPath(lab, gate), 'utf8'));

let server = null;
async function startServer(lab) {
  server = spawn(process.execPath, [SERVER, '--lab', lab, '--port', String(PORT)], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, DESIGN_LAB_VOICE_MOCK: '1' },
  });
  const line = await new Promise((ok, fail) => {
    server.stdout.once('data', (d) => ok(String(d).trim()));
    server.once('exit', (c) => fail(new Error(`server exited ${c}`)));
  });
  assert(line === `${BASE}/`, `server printed ${line}`);
}
async function stopServer() {
  if (!server) return;
  const s = server; server = null;
  await new Promise((r) => { s.once('exit', r); s.kill(); });
}

async function inject(gate, ev) {
  const res = await fetch(`${BASE}/api/gates/${gate}/voice/mock`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(ev),
  });
  assert(res.ok, `mock inject failed (${res.status})`);
}

const lab = makeVoiceLab();
const browser = await chromium.launch();
const errors = [];
try {
  await startServer(lab);
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('gate-board:home', 'grid'); } catch { /* frames */ } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));

  await check('voice status reports available in mock mode; closed gate refuses voice writes (409)', async () => {
    const st = await (await fetch(`${BASE}/api/voice/status`)).json();
    assert(st.available && st.ready && st.mock, `unexpected status: ${JSON.stringify(st)}`);
    const denied = await fetch(`${BASE}/api/gates/calibration/voice/start`, { method: 'POST' });
    assert(denied.status === 409, `expected 409 on closed gate, got ${denied.status}`);
  });

  // Said now, on the board's own clock; `words()` delivers the transcript, as late as you like.
  let id = 0, began = 0;
  const talkOn = async () => {
    await page.getByTestId('card-talk').click();
    await page.getByTestId('voice-pill').waitFor();
    began = Date.now();
    await sleep(200);
  };
  const say = async (gate, text, filler = false) => {
    const k = ++id, start = (Date.now() - began) / 1000;
    await inject(gate, { type: 'speech_start', t: start });
    await inject(gate, { type: 'speech_end', id: k, start, end: start + 0.5 });
    await sleep(60);
    return () => inject(gate, { type: 'line', id: k, start, end: start + 0.5, text, filler });
  };
  const notes = (gate = 'gate-3') => (existsSync(fbPath(lab, gate)) ? readFb(lab, gate).notes : []);
  const saved = (re, gate) => waitFor(() => notes(gate).some((n) => re.test(n.text)), 4000, `saved: ${re}`);
  const buttonIn = async (frame = 'proto') => {
    const btn = page.frameLocator(`[data-testid=${frame}]`).locator('button:visible').first();
    const r = await btn.boundingBox();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  };

  await check('Wandering: hovering and clicking the prototype while talking never pins the words to anything', async () => {
    await page.goto(BASE);
    await page.getByTestId('talk').waitFor();
    await page.locator('.tile .th').first().click();
    await page.getByTestId('proto').waitFor();
    await waitFor(() => page.frameLocator('[data-testid=proto]').locator('button:visible').first().isVisible(), 5000, 'prototype buttons');
    await talkOn();
    assert(await page.getByTestId('card-talk').getAttribute('aria-pressed') === 'true', 'Talk toggle lit');

    const q = await buttonIn();
    await page.mouse.move(q.x, q.y);
    await sleep(700);
    assert(!(await page.getByTestId('voice-target').textContent()).includes('Button'), 'resting on a button does not aim at it');
    await (await say('gate-3', 'Um, this write behaviour feels crowded.'))();
    await (await say('gate-3', 'Um...', true))();
    await page.mouse.click(q.x, q.y); // clicks still reach the prototype
    await (await say('gate-3', 'Move it into the header.'))();
    await saved(/Move it into the header/);
    assert(notes().length === 1, `one running note, filler dropped: ${JSON.stringify(notes().map((n) => n.text))}`);
    const n = notes()[0];
    assert(/^Um, this write behaviour feels crowded\.\s+Move it into the header\.$/.test(n.text), `text: ${n.text}`);
    assert(n.about.direction && n.about.scenario && !n.about.element && !n.about.region, `about the scenario, nothing else: ${JSON.stringify(n.about)}`);
    assert(n.voice?.edited === false, 'an untouched voice note');
  });

  await check('Pinning: ⌥-click puts a note on that element; words that arrive after it is saved still land on it', async () => {
    const q = await buttonIn();
    await page.keyboard.down('Alt');
    await page.mouse.move(q.x + 1, q.y);
    await page.mouse.click(q.x + 1, q.y);
    await page.keyboard.up('Alt');
    await page.getByTestId('notecard').waitFor();
    await waitFor(async () => (await page.getByTestId('voice-target').textContent()).includes('Button'), 3000, 'the words are aimed at the button');
    await (await say('gate-3', 'This label is unclear.'))();
    await waitFor(async () => (await page.getByTestId('note-text').inputValue()).includes('This label is unclear'), 3000, 'spoken into the note');
    const late = await say('gate-3', 'Say what it does.');
    await page.getByTestId('note-save').click();
    await sleep(200);
    await late();
    await saved(/Say what it does/);
    const n = notes().find((x) => /label is unclear/.test(x.text));
    assert(n.text === 'This label is unclear. Say what it does.', `text: ${n.text}`);
    assert(n.about.element?.selector && n.about.element.label.includes('Button') && n.about.region?.w > 0, 'on the element');
    await waitFor(() => !!notes().find((x) => x.id === n.id).crop, 4000, 'crop saved');
    assert(existsSync(join(lab, notes().find((x) => x.id === n.id).crop)), 'crop PNG written');

    // Put away, the words go back to the running note.
    await sleep(700);
    await (await say('gate-3', 'The rest is calm.'))();
    await saved(/The rest is calm/);
    assert(/Move it into the header/.test(notes().find((x) => /rest is calm/.test(x.text)).text), 'back on the running note');
  });

  await check('On a frame: a named part or a spot takes dictation while its note is open', async () => {
    await page.getByTestId('start').click(); await page.getByTestId('to-frames').click();
    await page.getByTestId('frame-stage').waitFor();
    await sleep(250);
    const partTag = page.getByTestId('part-tag').first();
    await page.locator('[data-testid="frame-stage"] .fbox').hover();
    await partTag.click();
    await page.getByTestId('notecard').waitFor();
    await (await say('gate-3', 'So, keep the totals bar bold.'))();
    await waitFor(async () => (await page.getByTestId('note-text').inputValue()).includes('totals bar'), 3000, 'dictated');
    await page.getByTestId('note-save').click();
    await saved(/totals bar bold/);
    const n = notes().find((x) => x.about?.part === 'p1');
    assert(n?.about.frame === 'f2-inbox-s01-01', 'on the part, with its frame');
    await page.getByTestId('card-talk').click();
    await page.getByTestId('voice-pill').waitFor({ state: 'detached', timeout: 4000 });
  });

  await check('When Talk stops the words are tidied by themselves, and Undo brings them back for good', async () => {
    const run = () => notes().find((n) => /write behaviou?r/.test(n.text));
    await waitFor(() => /write behavior/.test(run()?.text), 6000, 'tidied without a press');
    const { id } = run();
    await page.getByTestId('undo').click();
    await waitFor(() => /write behaviour/.test(notes().find((n) => n.id === id)?.text), 3000, 'undo restored the words');
    await talkOn(); await (await say('gate-3', 'Um, the filters could go on the left.'))(); await saved(/filters could go/);
    await page.getByTestId('card-talk').click();
    await waitFor(() => notes().some((n) => n.text === 'the filters could go on the left.'), 6000, 'the new words are tidied');
    assert(/write behaviour/.test(notes().find((n) => n.id === id).text), 'what was undone stays as it was said');
  });

  await check('Whatever the owner does while it tidies wins, and a failure keeps the words', async () => {
    const route = '**/voice/clean'; let release, asked = 0; const held = new Promise((ok) => { release = ok; });
    await page.route(route, async (r) => { asked++; if (asked === 1) await held; await r.continue(); });
    await talkOn(); await (await say('gate-3', 'Um, the header is too tall.'))(); await saved(/header is too tall/);
    await page.getByTestId('card-talk').click(); await waitFor(() => asked === 1, 6000, 'tidying has begun');
    const mine = notes().find((n) => /header is too tall/.test(n.text));
    await page.getByTestId('card-count').click(); await page.getByTestId('card-panel').waitFor();
    const field = page.locator(`[data-nid="${mine.id}"]`); await field.fill('My own words.'); await field.blur();
    await saved(/^My own words\.$/); release(); await sleep(900);
    assert(notes().find((n) => n.id === mine.id)?.text === 'My own words.', 'an edit made meanwhile stands');
    await page.unroute(route); await page.route(route, (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"no"}' }));
    await talkOn(); await (await say('gate-3', 'Um, the footer is fine.'))(); await saved(/footer is fine/);
    await page.getByTestId('card-talk').click();
    await waitFor(async () => /Saved as you said it/.test(await page.getByTestId('toast').textContent()), 6000, 'it says so');
    assert(notes().some((n) => n.text === 'Um, the footer is fine.'), 'the words are kept'); assert(!await page.getByTestId('voice-error').count(), 'no alarm');
    await page.unroute(route); await page.getByTestId('card-voice-clean').click();
    await waitFor(() => notes().some((n) => n.text === 'the footer is fine.'), 4000, 'and can be tidied after all');
  });

  await check('gate.mjs record ingests voice-created notes and crops cleanly', async () => {
    const out = execFileSync(process.execPath, [join(lab, 'tools/gate.mjs'), 'record', 'gate-3'], { cwd: lab, encoding: 'utf8' });
    const rec = JSON.parse(out.slice(out.indexOf('{')));
    assert(rec.notes.length >= 3, `expected >= 3 recorded notes, got ${rec.notes.length}`);
    assert(rec.notes.some((n) => n.crop && n.about?.element?.selector), 'recorded element note with crop');
    assert(rec.notes.some((n) => n.about?.part === 'p1'), 'recorded part note');
  });

  await check('Calibration pick-and-talk anchors reason to the pair just picked even after auto-advance', async () => {
    // Make calibration the live gate.
    const g3 = JSON.parse(readFileSync(join(lab, 'board/gates/gate-3/gate.json'), 'utf8'));
    writeFileSync(join(lab, 'board/gates/gate-3/gate.json'), JSON.stringify({ ...g3, status: 'closed' }, null, 2));
    const cal = JSON.parse(readFileSync(join(lab, 'board/gates/calibration/gate.json'), 'utf8'));
    writeFileSync(join(lab, 'board/gates/calibration/gate.json'), JSON.stringify({ ...cal, status: 'live', published_at: '2026-12-17T11:00:00Z' }, null, 2));

    await page.goto(BASE);
    await page.locator('.pair-tile .th').first().click();
    await page.getByTestId('card-talk').click();
    await page.getByTestId('voice-pill').waitFor();

    // Click "This one" on side A of pair 1 (which auto-advances to pair 2), then finish speaking.
    await page.getByTestId('pick-a').click();
    await sleep(100);
    await inject('calibration', { type: 'speech_end', id: 1, start: 0.1, end: 1.0 });
    await inject('calibration', { type: 'line', id: 1, start: 0.1, end: 1.0, text: 'Compact keeps everything visible without scrolling.', filler: false });

    await waitFor(() => existsSync(fbPath(lab, 'calibration')) && readFb(lab, 'calibration').notes.some((n) => n.id === 'r-p01'), 4000, 'reason saved to p01');
    const calFb = readFb(lab, 'calibration');
    const r1 = calFb.notes.find((n) => n.id === 'r-p01');
    assert(r1?.about?.pair === 'p01' && r1.about.side === 'a' && r1.text.includes('Compact keeps everything visible'), `unexpected calibration reason: ${JSON.stringify(r1)}`);
    await page.getByTestId('card-talk').click();
  });

  await check('A sketch with several HTML frames: ⌥-click still pins after moving to another frame', async () => {
    const cal = JSON.parse(readFileSync(join(lab, 'board/gates/calibration/gate.json'), 'utf8'));
    writeFileSync(join(lab, 'board/gates/calibration/gate.json'), JSON.stringify({ ...cal, status: 'closed' }, null, 2));
    const vis = JSON.parse(readFileSync(join(lab, 'board/gates/gate-visual/gate.json'), 'utf8'));
    writeFileSync(join(lab, 'board/gates/gate-visual/gate.json'), JSON.stringify({ ...vis, status: 'live', published_at: '2026-12-17T12:00:00Z' }, null, 2));

    await page.goto(BASE);
    await page.locator('.grid .tile .th').first().click();
    await waitFor(() => page.frameLocator('[data-testid=frame-html]').locator('#desk-btn').isVisible(), 4000, 'desktop sketch loaded');
    await talkOn();
    await page.locator('[data-testid=strip] .st').nth(1).click();
    await waitFor(() => page.frameLocator('[data-testid=frame-html]').locator('#dark-btn').isVisible(), 4000, 'dark sketch loaded');
    await sleep(250);
    const q = await buttonIn('frame-html');
    await page.mouse.move(q.x, q.y);
    await sleep(500);
    assert(!(await page.getByTestId('voice-target').textContent()).includes('Dark Action'), 'hovering does not aim');
    await page.keyboard.down('Alt'); await page.mouse.click(q.x, q.y); await page.keyboard.up('Alt');
    await waitFor(async () => (await page.getByTestId('voice-target').textContent()).includes('Dark Action'), 3000, '⌥-click aims at the button on the second frame');
    await page.keyboard.press('Escape');
    await page.getByTestId('card-talk').click();
  });

  await check('no page errors', async () => assert(!errors.length, errors.join('; ')));
  await ctx.close();
} finally {
  await stopServer();
  await browser.close();
  rmSync(lab, { recursive: true, force: true });
}

console.log(results.join('\n'));
console.log(failed ? `\n${failed} failed` : `\nall ${results.length} passed`);
process.exit(failed ? 1 : 0);
