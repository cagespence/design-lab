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
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));

  await check('voice status reports available in mock mode; closed gate refuses voice writes (409)', async () => {
    const st = await (await fetch(`${BASE}/api/voice/status`)).json();
    assert(st.available && st.ready && st.mock, `unexpected status: ${JSON.stringify(st)}`);
    const denied = await fetch(`${BASE}/api/gates/calibration/voice/start`, { method: 'POST' });
    assert(denied.status === 409, `expected 409 on closed gate, got ${denied.status}`);
  });

  await check('Talk toggle starts voice review, hovers live prototype element without blocking clicks, creates note + crop, stitches pause, drops filler', async () => {
    await page.goto(BASE);
    await page.getByTestId('talk').waitFor();
    // Open the prototype card.
    await page.locator('.tile .th').first().click();
    await page.getByTestId('proto').waitFor();
    await waitFor(() => page.frameLocator('[data-testid=proto]').locator('button:visible').first().isVisible(), 5000, 'prototype buttons');

    // Toggle Talk ON.
    await page.getByTestId('card-talk').click();
    await page.getByTestId('voice-pill').waitFor();
    assert(await page.getByTestId('card-talk').getAttribute('aria-pressed') === 'true', 'Talk toggle lit');

    // Hover a button inside the live prototype.
    const proto = page.frameLocator('[data-testid=proto]');
    const btn = proto.locator('button:visible').first();
    const box = await btn.boundingBox();
    assert(box, 'button has bounding box');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await waitFor(async () => (await page.getByTestId('voice-target').textContent()).includes('Button'), 3000, 'voice target shows Button');
    assert(await page.getByTestId('voice-hover').isVisible(), 'subtle passive hover highlight shown');

    // Prototype clicks still work while Talk is ON (not blocked like Comment mode).
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await sleep(150);

    // Emit speech_end + line #1, then a second pause on the same element within 5s, plus a filler.
    await inject('gate-3', { type: 'speech_end', id: 1, start: 0.2, end: 1.5 });
    await sleep(100);
    await inject('gate-3', { type: 'line', id: 1, start: 0.2, end: 1.5, text: 'Um, this write behaviour button feels crowded.', filler: false });
    await inject('gate-3', { type: 'line', id: 2, start: 1.8, end: 2.0, text: 'Um...', filler: true });
    await inject('gate-3', { type: 'speech_end', id: 3, start: 2.5, end: 3.8 });
    await inject('gate-3', { type: 'line', id: 3, start: 2.5, end: 3.8, text: 'Move it into the header.', filler: false });

    await waitFor(() => existsSync(fbPath(lab, 'gate-3')) && readFb(lab, 'gate-3').notes.some((n) => n.text.includes('Move it into the header.')), 4000, 'stitched prototype note saved');
    const fb = readFb(lab, 'gate-3');
    assert(fb.notes.length === 1, `expected 1 stitched note (filler dropped), got ${fb.notes.length}`);
    const n1 = fb.notes[0];
    assert(n1.text === 'Um, this write behaviour button feels crowded. Move it into the header.', `unexpected text: ${n1.text}`);
    assert(n1.about.element?.selector && n1.about.element.label.includes('Button'), 'anchored to prototype element');
    assert(n1.about.region && n1.about.region.w > 0, 'has normalized region');
    assert(n1.voice && n1.voice.edited === false, 'marked as untouched voice note');
    await waitFor(() => !!readFb(lab, 'gate-3').notes[0].crop, 4000, 'crop saved to feedback');
    const cropRel = readFb(lab, 'gate-3').notes[0].crop;
    assert(existsSync(join(lab, cropRel)), `crop PNG written at ${cropRel}`);
  });

  await check('Static frame part hover anchors to part + crop; hybrid Comment box accepts voice dictation', async () => {
    // Switch to Frames mode.
    await page.getByTestId('switch').getByText('Frames').click();
    await page.getByTestId('frame-stage').waitFor();
    await sleep(250);
    const fbox = await page.locator('[data-testid="frame-stage"] .fbox').boundingBox();
    assert(fbox && fbox.width > 10, 'frame box visible');

    // Hover inside part p1 (x: 0.05..0.95, y: 0.05..0.30).
    await page.mouse.move(fbox.x + fbox.width * 0.5, fbox.y + fbox.height * 0.15);
    await waitFor(async () => (await page.getByTestId('voice-target').textContent()).includes('Totals bar'), 3000, 'part target shown');
    await sleep(150);
    await inject('gate-3', { type: 'speech_end', id: 4, start: 10.0, end: 11.2 });
    await sleep(100);
    await inject('gate-3', { type: 'line', id: 4, start: 10.0, end: 11.2, text: 'So, keep the totals bar bold at the top.', filler: false });
    await waitFor(() => readFb(lab, 'gate-3').notes.some((n) => n.about?.part === 'p1'), 4000, 'part note saved');
    const partNote = readFb(lab, 'gate-3').notes.find((n) => n.about?.part === 'p1');
    assert(partNote.about.frame === 'f2-inbox-s01-01', 'part note carries frame id');

    // Hybrid box-and-speak: toggle Comment, click frame to open NoteCard, dictate into it.
    await page.getByTestId('comment').click();
    await page.mouse.click(fbox.x + fbox.width * 0.5, fbox.y + fbox.height * 0.7);
    await page.getByTestId('notecard').waitFor();
    await inject('gate-3', { type: 'line', id: 5, start: 15.0, end: 16.0, text: 'Dictated inside the open comment card.', filler: false });
    await waitFor(async () => (await page.getByTestId('note-text').inputValue()).includes('Dictated inside'), 3000, 'dictated into NoteCard');
    await page.getByTestId('note-save').click();
    await waitFor(() => readFb(lab, 'gate-3').notes.some((n) => n.text.includes('Dictated inside')), 3000, 'dictated card saved');
    await page.getByTestId('comment').click(); // turn comment mode off
  });

  await check('Manual edit protects a voice note from explicit Clean up; Clean up + Undo work cleanly', async () => {
    // Stop Talk via toggle.
    await page.getByTestId('card-talk').click();
    await page.getByTestId('voice-pill').waitFor({ state: 'detached', timeout: 3000 });

    // Open notes panel and manually edit the part note (n2).
    await page.getByTestId('card-count').click();
    await page.getByTestId('card-panel').waitFor();
    const partField = page.getByLabel('Note 2', { exact: true });
    await partField.fill('Edited by hand — keep exact text.');
    await partField.blur();
    await waitFor(() => readFb(lab, 'gate-3').notes.find((n) => n.id === 'n2')?.voice?.edited === true, 3000, 'manual edit marks voice.edited');

    // Clean up button appears with count (1) — only n1 is untouched!
    await page.getByTestId('card-voice-clean').waitFor();
    const btnText = await page.getByTestId('card-voice-clean').textContent();
    assert(btnText.includes('(1)'), `expected Clean up (1), got ${btnText}`);

    // Click explicit Clean up.
    await page.getByTestId('card-voice-clean').click();
    await page.getByTestId('toast').waitFor();
    await waitFor(() => readFb(lab, 'gate-3').notes.find((n) => n.id === 'n1')?.text.includes('write behavior'), 3000, 'cleaned text saved');
    const afterClean = readFb(lab, 'gate-3');
    assert(afterClean.notes.find((n) => n.id === 'n1').text === 'this write behavior button feels crowded. Move it into the header.', 'mock cleaner fixed typo & stripped filler');
    assert(afterClean.notes.find((n) => n.id === 'n2').text === 'Edited by hand — keep exact text.', 'manually edited voice note untouched');

    // Undo restores exact pre-cleanup text.
    await page.getByTestId('undo').click();
    await waitFor(() => readFb(lab, 'gate-3').notes.find((n) => n.id === 'n1')?.text.includes('write behaviour'), 3000, 'undo restored original text');
    await page.getByTestId('card-voice-clean').waitFor();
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

  await check('Multi-frame HTML sketch re-attaches passive voice hover tracking after switching frames', async () => {
    const cal = JSON.parse(readFileSync(join(lab, 'board/gates/calibration/gate.json'), 'utf8'));
    writeFileSync(join(lab, 'board/gates/calibration/gate.json'), JSON.stringify({ ...cal, status: 'closed' }, null, 2));
    const vis = JSON.parse(readFileSync(join(lab, 'board/gates/gate-visual/gate.json'), 'utf8'));
    writeFileSync(join(lab, 'board/gates/gate-visual/gate.json'), JSON.stringify({ ...vis, status: 'live', published_at: '2026-12-17T12:00:00Z' }, null, 2));

    await page.goto(BASE);
    await page.locator('.grid .tile .th').first().click();
    await page.getByTestId('frame-html').waitFor();
    await waitFor(() => page.frameLocator('[data-testid=frame-html]').locator('#desk-btn').isVisible(), 4000, 'desktop sketch HTML loaded');

    // Toggle Talk ON and hover #desk-btn on frame 1.
    await page.getByTestId('card-talk').click();
    await page.getByTestId('voice-pill').waitFor();
    const deskBox = await page.frameLocator('[data-testid=frame-html]').locator('#desk-btn').boundingBox();
    assert(deskBox, 'desk-btn has bounding box');
    await page.mouse.move(deskBox.x + deskBox.width / 2, deskBox.y + deskBox.height / 2);
    await waitFor(async () => (await page.getByTestId('voice-target').textContent()).includes('Desktop Action'), 3000, 'voice target tracks frame 1 button');

    // Switch to frame 2 (Dark preview) in Strip -> passive hover tracking must re-attach to the new iframe!
    await page.locator('[data-testid=strip] .st').nth(1).click();
    await waitFor(() => page.frameLocator('[data-testid=frame-html]').locator('#dark-btn').isVisible(), 4000, 'dark sketch HTML loaded');
    await sleep(200);
    const darkBox = await page.frameLocator('[data-testid=frame-html]').locator('#dark-btn').boundingBox();
    assert(darkBox, 'dark-btn has bounding box');
    await page.mouse.move(darkBox.x + darkBox.width / 2, darkBox.y + darkBox.height / 2);
    await waitFor(async () => (await page.getByTestId('voice-target').textContent()).includes('Dark Action'), 3000, 'voice target tracks frame 2 button after frame switch');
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
