// Build step 1 (data and saving): the server, loading the gate and its feedback, saves, the save
// error, other windows, Submit, read-only earlier gates, and element picking on a served prototype.
//
//   GATE_BOARD_LAB=<a lab with handoff/ and a real F2 prototype> node test/step1.mjs
//
// It builds a throwaway lab from <lab>/handoff (only read), runs tools/board.mjs on it, and drives
// the built board in Chromium. Run `npm run build` first.
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '../..');
const SERVER = join(REPO, 'plugins/design-lab-v2/engine/template/tools/board.mjs');
const SRC_LAB = process.env.GATE_BOARD_LAB;
if (!SRC_LAB) { console.error('Set GATE_BOARD_LAB to the lab folder that holds handoff/.'); process.exit(2); }
const HANDOFF = join(SRC_LAB, 'handoff');
const PROTO = join(SRC_LAB, 'stages/F2', readdirSync(join(SRC_LAB, 'stages/F2')).find((d) => existsSync(join(SRC_LAB, 'stages/F2', d, 'app/index.html'))), 'app');
const PROTO_REL = PROTO.slice(SRC_LAB.length + 1) + '/';
const PORT = 4400 + Math.floor(Math.random() * 400);
const BASE = `http://127.0.0.1:${PORT}`;

const results = [];
let failed = 0;
async function check(name, fn) {
  try { await fn(); results.push(`ok   ${name}`); }
  catch (e) { failed++; results.push(`FAIL ${name}\n     ${String(e.message).split('\n')[0]}`); }
}
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function makeLab(live) {
  const dir = mkdtempSync(join(tmpdir(), 'gate-board-step1-'));
  const args = [join(HERE, '../scripts/fixture-lab.mjs'), HANDOFF, dir, '--proto', PROTO];
  if (live) args.push('--live', live);
  execFileSync('node', args);
  return dir;
}
// Since step 2 the notes sit in the panel, which home opens closed (D43): open it to type.
async function panel(p) {
  await p.getByTestId('count').waitFor();
  if (!(await p.getByTestId('home-panel').count())) await p.getByTestId('count').click();
  await p.getByTestId('home-panel').waitFor();
}
const countOf = async (p) => [await p.locator('[data-testid=count] [data-count=notes]').textContent(), await p.locator('[data-testid=count] [data-count=answers]').count() ? (await p.locator('[data-testid=count] [data-count=answers]').textContent()).replace(/\D/g, '') : '0'];
const fbPath = (lab, gate) => join(lab, 'stages/gates', `${gate}.feedback.json`);
const readFb = (lab, gate) => JSON.parse(readFileSync(fbPath(lab, gate), 'utf8'));

let server = null;
async function startServer(lab) {
  server = spawn('node', [SERVER, '--lab', lab, '--port', String(PORT)], { stdio: ['ignore', 'pipe', 'pipe'] });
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
async function waitFor(fn, ms = 3000, what = 'condition') {
  const end = Date.now() + ms;
  for (;;) { try { if (await fn()) return; } catch { /* keep trying */ } if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await sleep(50); }
}

const browser = await chromium.launch();
const labs = [];
try {
  // ---- the gate-3 example: load, save, other windows, picking ------------------------------------
  const lab = makeLab('gate-3'); labs.push(lab);
  const original = readFb(lab, 'gate-3');
  await startServer(lab);
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('gate-board:home', 'grid'); } catch { /* frames */ } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await check('A1 one command, an address on 127.0.0.1; the board opens on the live gate', async () => {
    await page.goto(BASE);
    await page.getByTestId('count').waitFor();
    assert(await page.title() === 'Tally · Prototypes', `tab title ${await page.title()} (B4)`);
  });

  await check('G1 examples/gate-3.feedback.json loads: every note, answer and the after-submit gate note', async () => {
    const [n, a] = await countOf(page);
    assert(n === '8' && a === '2', `count ${n} notes, ${a} answers`);
    await panel(page);
    const answers = original.notes.filter((n) => n.about.question).length;
    assert(await page.locator('[data-note]').count() === original.notes.length - 1 - answers, 'every non-gate note listed');
    assert(await page.locator('[data-testid=question][data-folded]').count() === answers, 'every answer, folded under its question');
    assert(await page.getByLabel('Note on the whole gate').inputValue() === original.notes.find((n) => n.id === 'gate').text, 'gate note text');
    assert(await page.getByTestId('submitted').isVisible(), 'header says Submitted (row 51)');
    assert((await page.getByTestId('late').first().textContent()).includes('sent as'), 'submitted words shown (row 80)');
  });

  await check('G1/A3 a change saves within a second; everything else in the file is kept as it was', async () => {
    const t0 = Date.now();
    await page.getByLabel('Note 1', { exact: true }).fill('The totals bar is the whole idea. Keep it exactly here, and larger.');
    await waitFor(() => readFb(lab, 'gate-3').notes.find((n) => n.id === 'n1').text.endsWith('larger.'), 1500, 'the save');
    const dt = Date.now() - t0;
    assert(dt < 1500, `saved after ${dt} ms`);
    const now = readFb(lab, 'gate-3');
    const strip = (d) => ({ ...d, saved_at: null, notes: d.notes.filter((n) => n.id !== 'n1') });
    assert(JSON.stringify(strip(now)) === JSON.stringify(strip(original)), 'other notes and fields unchanged');
    const n1 = now.notes.find((n) => n.id === 'n1');
    assert(n1.after_submit === true && n1.text_at_submit === original.notes.find((n) => n.id === 'n1').text, 'changed after submit keeps the submitted words (E5)');
    assert(n1.written_at === original.notes.find((n) => n.id === 'n1').written_at, 'written_at kept');
  });

  await check('E6 another window\'s change appears without a reload', async () => {
    const other = await ctx.newPage();
    await other.goto(BASE);
    await panel(other);
    await sleep(300);
    await other.getByLabel('Note on the whole gate').fill('From the other window.');
    await waitFor(async () => (await page.getByLabel('Note on the whole gate').inputValue()) === 'From the other window.', 3000, 'the first window to update');
    await other.close();
  });

  await check('E6 typing is never overwritten by another window', async () => {
    const other = await ctx.newPage();
    await other.goto(BASE);
    await panel(other);
    const field = page.getByLabel('Note 4', { exact: true });
    await field.click();
    await field.pressSequentially(' Mine.');
    const typed = await field.inputValue();
    await other.getByLabel('Note 4', { exact: true }).fill('Theirs, typed later.');
    await sleep(1500);
    assert(await field.inputValue() === typed, 'the focused field kept what was typed here');
    await page.getByLabel('Note on the whole gate').click(); // blur: this window's words save
    await other.close();
  });

  await check('D2 (risk) pick an element inside a real prototype served on the board\'s origin', async () => {
    await page.goto(`${BASE}/?proto=${PROTO_REL}`);
    const frame = page.getByTestId('proto');
    await frame.scrollIntoViewIfNeeded();
    await waitFor(() => page.frameLocator('[data-testid=proto]').locator('button').first().isVisible(), 5000, 'the prototype');
    const proto = page.frameLocator('[data-testid=proto]');
    const target = proto.locator('button:visible').first();
    const name = (await target.textContent()).trim();
    // Outside comment mode the prototype works as normal: nothing is picked.
    await page.getByTestId('comment').click();
    assert(await page.getByTestId('comment').getAttribute('aria-pressed') === 'true', 'Comment lit (D1)');
    const box = await target.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.getByTestId('hover-outline').waitFor({ timeout: 2000 });
    const ol = await page.getByTestId('hover-outline').boundingBox();
    assert(Math.abs(ol.x - box.x) < 2 && Math.abs(ol.width - box.width) < 2, 'outline sits on the element');
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    const label = await page.getByTestId('picked-label').textContent();
    assert(label.includes(name), `card names the element: ${label}`);
    await page.locator('.note-card textarea').fill('Picked inside the prototype.');
    await page.keyboard.press('Enter');
    await waitFor(() => readFb(lab, 'gate-3').notes.some((n) => n.text === 'Picked inside the prototype.'), 1500, 'the pick note on disk');
    const n = readFb(lab, 'gate-3').notes.find((x) => x.text === 'Picked inside the prototype.');
    assert(n.about.element?.selector && n.about.element.label.includes(name), 'about.element stored');
    assert(n.about.url.startsWith(`${BASE}/${PROTO_REL}`), 'about.url stored');
    const r = n.about.region;
    assert(r && r.w > 0 && r.h > 0 && r.x >= 0 && r.x + r.w <= 1.0001, 'about.region as fractions');
    assert(typeof n.number === 'number', 'numbered');
    const sel = await proto.locator(n.about.element.selector).count();
    assert(sel === 1, `selector finds exactly one element (found ${sel})`);
    await page.keyboard.press('Escape');
    assert(await page.getByTestId('comment').getAttribute('aria-pressed') === 'false', 'Escape turns comment mode off (row 91)');
  });

  await check('A6 a server stop is said at once in the error colour; nothing typed is lost; it saves when back', async () => {
    await page.goto(BASE);
    await panel(page);
    await sleep(300);
    await stopServer();
    await page.getByTestId('save-error').waitFor({ timeout: 4000 });
    const color = await page.getByTestId('save-error').evaluate((e) => getComputedStyle(e).color);
    const ref = await page.evaluate(() => { const d = document.createElement('div'); d.style.color = 'var(--ui-destructive)'; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; });
    assert(color === ref, `banner colour ${color} is the error colour ${ref}`);
    await page.getByLabel('Note on the whole gate').fill('Typed while the server was down.');
    await sleep(800);
    assert(await page.getByTestId('save-status').textContent() === 'Not saved', 'status says Not saved (row 72)');
    const stash = await page.evaluate(() => localStorage.getItem('gate-board:gate-3:unsaved'));
    assert(stash && stash.includes('Typed while the server was down.'), 'kept in localStorage');
    // A reload while the server is down still has it once the server is back.
    await startServer(lab);
    await waitFor(() => readFb(lab, 'gate-3').notes.find((n) => n.id === 'gate').text === 'Typed while the server was down.', 20000, 'the retry to land');
    await page.getByTestId('save-error').waitFor({ state: 'detached', timeout: 5000 });
  });

  await check('A6 a change made before closing the tab while the server is down is sent on the next visit', async () => {
    await stopServer();
    await page.getByTestId('save-error').waitFor({ timeout: 4000 });
    await page.getByLabel('Note on the whole gate').fill('Left in a closed tab.');
    await sleep(700);
    await page.close();
    await startServer(lab);
    const again = await ctx.newPage();
    await again.goto(BASE);
    await waitFor(() => readFb(lab, 'gate-3').notes.find((n) => n.id === 'gate').text === 'Left in a closed tab.', 4000, 'the stashed change to save');
    await again.close();
  });

  await check('A4 an earlier gate opens read-only with its notes as they were; the server refuses writes to it', async () => {
    const p = await ctx.newPage();
    await p.goto(`${BASE}/?gate=calibration`);
    await panel(p);
    assert(await p.locator('[data-count=picks]').count() === 1, 'calibration picks loaded');
    assert(await p.getByText('Read only').isVisible(), 'says Read only (m9)');
    assert(await p.getByTestId('submit').count() === 0, 'no Submit');
    assert(await p.getByTestId('home-panel').locator('textarea').count() === 0, 'no fields: the words read as text');
    const res = await p.evaluate(async () => (await fetch('/api/gates/calibration/feedback', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ format: 1, gate: 'calibration', submitted: true, notes: [], picks: [] }) })).status);
    assert(res === 409, `PUT to an earlier gate → ${res}`);
    const cal = JSON.parse(readFileSync(join(HANDOFF, 'examples/calibration.feedback.json'), 'utf8'));
    assert(JSON.stringify(readFb(lab, 'calibration')) === JSON.stringify(cal), 'calibration file untouched');
    await p.close();
  });
  await stopServer();
  await ctx.close();

  // ---- a live gate with nothing written: Submit, late notes, not sent ------------------------------
  const lab2 = makeLab('gate-2'); labs.push(lab2);
  await startServer(lab2);
  const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx2.addInitScript(() => { try { localStorage.setItem('gate-board:home', 'grid'); } catch { /* frames */ } });
  const p2 = await ctx2.newPage();

  await check('row 67 edge-empty: a live gate with no notes', async () => {
    await p2.goto(BASE);
    await panel(p2);
    assert((await countOf(p2)).join() === '0,0', 'count 0');
    assert(!existsSync(fbPath(lab2, 'gate-2')), 'nothing written before the owner writes');
    assert(await p2.title() === 'Tally · Storyboards', `title ${await p2.title()}`);
  });

  await check('row 73 edge-notsent: Submit with the server down is not claimed as sent; it sends when back', async () => {
    await p2.getByLabel('Note on the whole gate').fill('Overall: Ledger.');
    await waitFor(() => existsSync(fbPath(lab2, 'gate-2')), 2000, 'first save');
    await stopServer();
    await p2.getByTestId('submit').click();
    await p2.getByTestId('save-error').waitFor({ timeout: 4000 });
    assert((await p2.getByTestId('save-error').textContent()).startsWith('Not sent'), 'says Not sent');
    assert(await p2.getByTestId('submitted').count() === 0, 'header does not say Submitted');
    await startServer(lab2);
    await p2.getByTestId('submitted').waitFor({ timeout: 20000 });
    const d = readFb(lab2, 'gate-2');
    assert(d.submitted === true && d.submitted_at, 'submitted on disk');
  });

  await check('rows 51/101 + E5 Submit: header says Submitted; later notes are after_submit; submitted words kept; first time kept', async () => {
    const before = readFb(lab2, 'gate-2');
    await p2.getByLabel('Note on the whole gate').fill('Overall: Ledger, and keep the inbox summary.');
    await waitFor(() => readFb(lab2, 'gate-2').notes.find((n) => n.id === 'gate').text.includes('inbox'), 2000, 'save');
    const g = readFb(lab2, 'gate-2').notes.find((n) => n.id === 'gate');
    assert(g.after_submit === true && g.text_at_submit === 'Overall: Ledger.', 'text_at_submit kept');
    assert(readFb(lab2, 'gate-2').submitted_at === before.submitted_at, 'first submit time kept');
    assert(await p2.getByTestId('late').isVisible(), 'labelled after submit (row 80)');
  });
  await stopServer();
  await ctx2.close();

  // ---- broken feedback file: load failure -----------------------------------------------------------
  const lab3 = makeLab('gate-3'); labs.push(lab3);
  writeFileSync(fbPath(lab3, 'gate-3'), '{ "format": 1, "gate": "gate-3", "notes": [ ');
  await startServer(lab3);
  const p3 = await browser.newPage();
  await p3.addInitScript(() => { try { localStorage.setItem('gate-board:home', 'grid'); } catch { /* frames */ } });
  await check('row 71 edge-loadfail: saved notes failed to load: banner, Submit waits, nothing overwritten', async () => {
    await p3.goto(BASE);
    await p3.getByTestId('load-error').waitFor({ timeout: 4000 });
    assert(await p3.getByTestId('submit').isDisabled(), 'Submit waits');
    await p3.getByLabel('Note on the whole gate').fill('x').catch(() => {});
    await sleep(800);
    assert(readFileSync(fbPath(lab3, 'gate-3'), 'utf8').endsWith('[ '), 'the broken file was not overwritten');
    writeFileSync(fbPath(lab3, 'gate-3'), readFileSync(join(HANDOFF, 'examples/gate-3.feedback.json')));
    await p3.getByTestId('load-error').waitFor({ state: 'detached', timeout: 20000 });
    assert((await countOf(p3)).join() === '8,2', 'loads once fixed');
  });
  await p3.close();
  await stopServer();

  // ---- no gate live -----------------------------------------------------------------------------------
  const lab4 = makeLab(null); labs.push(lab4);
  for (const g of readdirSync(join(lab4, 'board/gates'))) {
    const p = join(lab4, 'board/gates', g, 'gate.json'); const d = JSON.parse(readFileSync(p, 'utf8'));
    if (d.status === 'live') { d.status = 'submitted'; writeFileSync(p, JSON.stringify(d)); }
  }
  await startServer(lab4);
  const p4 = await browser.newPage();
  await p4.addInitScript(() => { try { localStorage.setItem('gate-board:home', 'grid'); } catch { /* frames */ } });
  await check('row 68 / B3 edge-nogate: says nothing waits and links to the last gate', async () => {
    await p4.goto(BASE);
    await p4.getByText('Nothing is waiting on you').waitFor();
    const href = await p4.getByRole('link', { name: /Last gate/ }).getAttribute('href');
    assert(href === '/?gate=gate-3' || href === '/?gate=gate-2', `links to ${href}`);
  });
  await p4.close();
  await stopServer();

  // ---- server rules --------------------------------------------------------------------------------
  await startServer(lab);
  await check('server: 127.0.0.1 only, allowlist, no climbing out, no cross-origin writes, live gate only', async () => {
    const get = async (p, init) => (await fetch(BASE + p, init)).status;
    assert(await get('/files/lab.json') === 403, 'lab.json not served');
    assert(await get('/files/.git/config') === 403, '.git refused');
    assert(await get('/files/stages/gates/gate-3.feedback.json') === 200, 'stages served');
    assert(await get('/api/gates/gate-3/feedback', { method: 'PUT', headers: { origin: 'http://evil.test' }, body: '{}' }) === 403, 'cross-origin write refused');
    assert(await get('/api/gates/Gate_3/feedback') === 400, 'bad gate name');
    assert(await get('/api/gates/gate-3/crops/n1.png', { method: 'PUT', body: 'not a png' }) === 400, 'crop must be a PNG');
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c636060f80f0000010100005a4d6e1a0000000049454e44ae426082', 'hex');
    assert(await get('/api/gates/gate-3/crops/n9.png', { method: 'PUT', body: png }) === 200, 'crop written');
    assert(existsSync(join(lab, 'stages/gates/gate-3.crops/n9.png')), 'crop on disk');
    assert(readdirSync(join(lab, 'stages/gates')).every((f) => !f.endsWith('.tmp')), 'no temp files left');
  });
  await stopServer();

  await check('no page errors', async () => assert(!errors.length, errors.join('; ')));
} finally {
  await stopServer();
  await browser.close();
  for (const l of labs) rmSync(l, { recursive: true, force: true });
}

console.log(results.join('\n'));
console.log(failed ? `\n${failed} failed` : `\nall ${results.length} passed`);
process.exit(failed ? 1 : 0);
