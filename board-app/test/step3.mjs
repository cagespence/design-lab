// Build step 3 (comment mode): points and boxes on frames, box kinds, moving and resizing, part
// regions, and element picking on the live prototype, with crops. Acceptance D1–D10 and the
// checklist rows about comment mode, opened by their #state hashes against the fixture; then the
// same on the lab's real gate 3c (full-resolution frames, a real F2 prototype) writing to disk.
//
//   GATE_BOARD_LAB=<a lab with handoff/ and board/build/> node test/step3.mjs
import { spawn, execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const HERE = dirname(fileURLToPath(import.meta.url));
const SERVER = resolve(HERE, '../../plugins/design-lab-v2/engine/template/tools/board.mjs');
const SRC_LAB = process.env.GATE_BOARD_LAB;
if (!SRC_LAB) { console.error('Set GATE_BOARD_LAB to the lab folder that holds handoff/.'); process.exit(2); }
const PORT = 4400 + Math.floor(Math.random() * 400);
const BASE = `http://127.0.0.1:${PORT}`;

const results = []; let failed = 0;
async function check(name, fn) {
  try { await fn(); results.push(`ok   ${name}`); }
  catch (e) { failed++; results.push(`FAIL ${name}\n     ${String(e.message).split('\n')[0]}`); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The fixture lab, with the lab's real gate 3c as the live gate (so the board writes to disk).
const lab = mkdtempSync(join(tmpdir(), 'gate-board-step3-'));
execFileSync('node', [join(HERE, '../scripts/fixture-lab.mjs'), join(SRC_LAB, 'handoff'), lab, '--live', 'gate-3']);
{
  const real = JSON.parse(readFileSync(join(SRC_LAB, 'board/build/gate.json'), 'utf8'));
  for (const it of real.items) {
    for (const f of it.frames ?? []) f.src = `board/build/${f.src}`;
    if (it.prototype) it.prototype = `board/build/${it.prototype}`;
  }
  real.status = 'live';
  real.published_at = '2026-12-02T00:00:00Z';
  mkdirSync(join(lab, 'board/gates/gate-3c'), { recursive: true });
  writeFileSync(join(lab, 'board/gates/gate-3c/gate.json'), JSON.stringify(real));
  cpSync(join(SRC_LAB, 'board/build/img/gate-3c'), join(lab, 'board/build/img/gate-3c'), { recursive: true });
  cpSync(join(SRC_LAB, 'board/build/proto/gate-3c'), join(lab, 'board/build/proto/gate-3c'), { recursive: true });
}
const feedbackFile = join(lab, 'stages/gates/gate-3c.feedback.json');
const readFeedback = () => (existsSync(feedbackFile) ? JSON.parse(readFileSync(feedbackFile, 'utf8')) : null);

const server = spawn('node', [SERVER, '--lab', lab, '--port', String(PORT)], { stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((ok) => server.stdout.once('data', ok));
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await ctx.addInitScript(() => { try { localStorage.setItem('gate-board:home', 'grid'); } catch { /* frames */ } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(`${page.url()}: ${e.message}`));
const at = async (hash) => { await page.goto(`${BASE}/about:blank`); await page.goto(`${BASE}/${hash}`); await page.locator('.top, .scrim, .empty').first().waitFor(); await sleep(250); };
const T = (id) => page.getByTestId(id);
const count = async () => Number(await T('card-count').locator('[data-count=notes]').textContent());
const pressed = async () => (await T('comment').getAttribute('aria-pressed')) === 'true';
const center = async (loc) => { const b = await loc.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
const proto = () => page.frameLocator('[data-testid=proto]');
const screenNow = () => page.locator('[data-testid=proto]').evaluate((f) => f.contentWindow.gateScreen?.());
// Where an element inside the prototype sits on the board's page.
async function inProto(sel) {
  return page.locator('[data-testid=proto]').evaluate((f, s) => {
    const r = f.getBoundingClientRect(); const e = f.contentDocument.querySelector(s).getBoundingClientRect();
    return { x: r.left + e.left, y: r.top + e.top, w: e.width, h: e.height };
  }, sel);
}
async function liveReady() { await proto().locator('.tot').waitFor({ timeout: 5000 }); await sleep(200); }

try {
  // ---- Comment mode on a frame (D1, D3, D4, D6) ----
  await check('row 28 s04-start: a frame from the grid, comment mode off, the Comment control unlit', async () => {
    await at('#s04-start');
    assert(await T('comment').isVisible(), 'Comment control in the card bar (D1)');
    assert(!(await pressed()), 'off');
    assert(await T('hit').count() === 0, 'no drawing sheet while off');
  });

  await check('row 29 s04-comment: the control lit, the frame framed, crosshair: click for a point, drag for a box', async () => {
    await at('#s04-comment');
    assert(await pressed(), 'lit');
    assert(await T('frame-stage').getAttribute('data-comment') === '', 'the stage is framed in the comment colour');
    assert(await T('hit').evaluate((e) => getComputedStyle(e).cursor) === 'crosshair', 'crosshair');
  });

  await check('row 93 s04-draw: a click on the frame places a point and opens the note card there, one Save', async () => {
    await at('#s04-comment');
    await page.mouse.click(700, 300);
    assert(await T('notecard').isVisible(), 'note card');
    assert(await T('note-save').count() === 1, 'one Save');
    assert(await page.locator('.pin.pt.drawing').count() === 1, 'a point placed');
    assert(await T('notecard').locator('[data-testid=kinds]').count() === 0, 'a point has no kinds');
    assert(await T('note-save').isDisabled(), 'nothing to save without words');
    const focused = await page.evaluate(() => document.activeElement?.tagName);
    assert(focused === 'TEXTAREA', 'the field has focus');
    const card = await T('notecard').boundingBox(); const pin = await page.locator('.pin.pt.drawing').boundingBox();
    assert(Math.abs(card.y - pin.y) < 200 && Math.abs(card.x - pin.x) < 420, 'the card sits at the point');
  });

  await check('row 94 s04-drawsave: click, type, Enter: note 1 saved and flashed, comment mode stays on', async () => {
    await at('#s04-comment');
    const before = await count();
    await page.mouse.click(700, 300);
    await page.keyboard.type('This empty state is great.');
    await page.keyboard.press('Enter');
    assert(await T('notecard').count() === 0, 'card closed');
    assert(await T('pin').count() === 1, 'a numbered pin');
    assert((await T('pin').textContent()) === '1', 'numbered 1');
    assert(await count() === before + 1, 'counted');
    assert(await pressed(), 'still in comment mode');
  });

  await check('rows 30 + 95 s04-typing: Escape in the note card keeps the words and closes the card', async () => {
    await at('#s04-typing');
    assert(await T('notecard').isVisible(), 'card open with words');
    assert((await T('note-text').inputValue()) === 'This empty state is great.', 'the words');
    await page.keyboard.press('Escape');
    assert(await T('notecard').count() === 0, 'closed');
    assert(await T('pin').count() === 1, 'kept as note 1');
    assert(await pressed(), 'comment mode still on');
  });

  await check('row 96 s04-esc2: a second Escape turns comment mode off; a third closes the card', async () => {
    await at('#s04-typing');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    assert(!(await pressed()), 'off');
    assert(await T('card').isVisible(), 'card still open');
    await page.keyboard.press('Escape');
    assert(await T('card').count() === 0, 'then the card closes');
  });

  await check('row 31 s04-pinned: the point saved as note 1, flashed', async () => {
    await at('#s04-pinned');
    assert(await T('pin').count() === 1, 'pin');
    assert(await page.locator('.pin.flash').count() === 1, 'flashed');
  });

  await check('D3 a drag draws a box: the note card carries the four kinds (row 32)', async () => {
    await at('#s04-comment');
    await page.mouse.move(500, 200); await page.mouse.down(); await page.mouse.move(600, 260, { steps: 5 }); await page.mouse.move(700, 330, { steps: 5 }); await page.mouse.up();
    assert(await page.locator('.boxm.drawing.sel').count() === 1, 'a box');
    const kinds = await T('notecard').locator('.kb').allTextContents();
    assert(kinds.join(',') === 'Remove,Rework,Variations,Note', `kinds ${kinds}`);
  });

  await check('row 32 s04-kinds: the four kinds, Note on; a plain note box needs words', async () => {
    await at('#s04-kinds');
    assert(await T('notecard').locator('.kb').count() === 4, 'four');
    assert(await T('notecard').locator('.kb[aria-pressed=true]').textContent() === 'Note', 'Note on');
    assert(await T('note-save').isDisabled(), 'Save waits for words');
    await T('notecard').locator('.kb[data-k=remove]').click();
    assert(!(await T('note-save').isDisabled()), 'a Remove box needs no words (D4)');
  });

  await check('row 97 s04-kindclick: one click on Rework, a few words, Enter: saved as a rework box', async () => {
    await at('#s04-kinds');
    await T('notecard').locator('[data-k=rework]').click();
    await T('note-text').fill('Make this panel narrower.');
    await T('note-text').press('Enter');
    const box = page.locator('[data-testid=box]');
    assert(await box.count() === 1, 'a box');
    assert(await box.getAttribute('data-kind') === 'rework', 'rework');
    assert(await box.locator('.kic').count() === 1, 'its kind shows on the box');
  });

  await check('rows 33/34/35 s04-scratch, s04-rework, s04-variations: Remove with no words, Rework with words, Variations', async () => {
    await at('#s04-scratch');
    assert(await page.locator('[data-testid=box][data-kind=remove]').count() === 1, 'remove box');
    assert(await count() === 1, 'a wordless Remove counts as a note');
    await at('#s04-rework');
    assert(await T('notecard').locator('[data-k=rework][aria-pressed=true]').count() === 1, 'rework on');
    await at('#s04-variations');
    assert(await page.locator('[data-testid=box][data-kind=variations]').count() === 1, 'variations box');
  });

  await check('row 36 s04-select: a saved box selected: handles and kinds only, no note card', async () => {
    await at('#s04-select');
    const box = page.locator('[data-testid=box]');
    assert(await box.locator('.hnd').count() === 4, 'four handles');
    assert(await box.locator('.kinds .kb').count() === 4, 'kinds');
    assert(await T('notecard').count() === 0, 'no note card (chair problem 3)');
  });

  await check('D4 a kind is one click on the box', async () => {
    await at('#s04-select');
    await page.locator('[data-testid=box] .kinds [data-k=rework]').click();
    assert(await page.locator('[data-testid=box]').getAttribute('data-kind') === 'rework', 'now rework');
    assert(await T('notecard').count() === 0, 'no card needed');
  });

  await check('rows 37 + D3 s04-resize: four equal corner handles resize; the body moves', async () => {
    await at('#s04-resize');
    const box = page.locator('[data-testid=box]');
    const b0 = await box.boundingBox();
    const sw = await center(box.locator('.hnd[data-h=sw]'));
    await page.mouse.move(...sw); await page.mouse.down(); await page.mouse.move(sw[0] - 40, sw[1] + 30, { steps: 6 }); await page.mouse.up();
    const b1 = await box.boundingBox();
    assert(b1.width > b0.width + 30 && b1.height > b0.height + 20 && b1.x < b0.x - 30, `bigger: ${b0.width}×${b0.height} → ${b1.width}×${b1.height}`);
    const nw = await center(box.locator('.hnd[data-h=nw]'));
    await page.mouse.move(...nw); await page.mouse.down(); await page.mouse.move(nw[0] + 30, nw[1] + 20, { steps: 6 }); await page.mouse.up();
    const b2 = await box.boundingBox();
    assert(b2.x > b1.x + 20 && b2.width < b1.width - 20, 'the opposite corner resizes too');
    const sizes = await box.locator('.hnd').evaluateAll((els) => els.map((e) => `${e.offsetWidth}x${e.offsetHeight}`));
    assert(new Set(sizes).size === 1, `equal handles ${sizes}`);
    await page.mouse.move(b2.x + b2.width / 2, b2.y + b2.height / 2); await page.mouse.down();
    await page.mouse.move(b2.x + b2.width / 2 - 60, b2.y + b2.height / 2 + 40, { steps: 6 }); await page.mouse.up();
    const b3 = await box.boundingBox();
    assert(Math.abs(b3.x - (b2.x - 60)) < 3 && Math.abs(b3.width - b2.width) < 2, 'moved by its body, same size');
  });

  await check('rows 38 + 98 s04-off: boxes shown with comment mode off; a number still opens its note', async () => {
    await at('#s04-off');
    assert(!(await pressed()), 'off');
    assert(await page.locator('[data-testid=box]').count() === 2, 'two boxes');
    await page.locator('[data-testid=box][data-kind=rework] [data-testid=pin]').click();
    assert(await T('notecard').isVisible(), 'note card');
    assert((await T('note-text').inputValue()).startsWith('Say it the way Dario'), 'its words');
    assert(await T('note-delete').count() === 1, 'a saved note can be deleted');
  });

  await check('a saved note changed and removed from its card', async () => {
    await at('#s04-off');
    await page.locator('[data-testid=box][data-kind=rework] [data-testid=pin]').click();
    await T('note-text').fill('Shorter.');
    await T('note-text').press('Enter');
    await page.locator('[data-testid=box][data-kind=rework] [data-testid=pin]').click();
    assert((await T('note-text').inputValue()) === 'Shorter.', 'changed');
    await T('note-delete').click();
    assert(await page.locator('[data-testid=box]').count() === 1, 'removed');
  });

  await check('the ✕ on a new note throws it away; moving on keeps what is typed', async () => {
    await at('#s04-typing');
    await T('note-close').click();
    assert(await T('pin').count() === 0, 'discarded');
    await at('#s04-typing');
    await T('next').click();
    assert(await count() === 1, 'next saved it');
  });

  await check('row 6 s01-mark: a point on a sketch, the note card open at it with one Save', async () => {
    await at('#s01-mark');
    assert(await T('notecard').isVisible(), 'card');
    assert(await page.locator('.pin.pt.drawing').count() === 1, 'point');
    assert((await T('note-text').inputValue()).includes('wrong front door'), 'words');
  });

  // ---- Parts (D5) ----
  await check('row 23 + D5 s03-thread: named parts as dashed regions with tags on the frame', async () => {
    await at('#s03-thread');
    const n = await page.locator('.partr').count();
    assert(n >= 1, 'a part region');
    assert(await page.locator('.partr').first().evaluate((e) => getComputedStyle(e).borderTopStyle) === 'dashed', 'dashed');
  });

  await check('row 99 s03-tagclick: a part tag starts a note on that part', async () => {
    await at('#s03-thread');
    const name = await T('part-tag').first().textContent();
    await T('part-tag').first().click();
    assert((await T('notecard').getAttribute('aria-label')) === name, `titled ${name}`);
    await T('note-text').fill('Keep this.');
    await T('note-text').press('Enter');
    assert(await page.locator('[data-testid=box]').count() === 1, 'saved as a box on the part');
  });

  await check('rows 25/26/27 s03-part, s03-box, s03-pinned', async () => {
    await at('#s03-part');
    assert(await T('notecard').isVisible() && (await T('note-text').inputValue()).includes('headline'), 'card on the part');
    await at('#s03-box');
    assert(await page.locator('.boxm.drawing').count() === 1, 'a box being written');
    await at('#s03-pinned');
    assert(await page.locator('[data-testid=box].flash').count() === 1, 'saved, numbered, flashed');
  });

  // ---- The live prototype (D2) ----
  await check('row 13 s02-comment: comment mode on the live prototype, framed in the comment colour', async () => {
    await at('#s02-comment'); await liveReady();
    assert(await pressed(), 'lit');
    assert(await T('live-stage').getAttribute('data-comment') === '', 'framed');
  });

  await check('row 14 s02-hover + D2: hover outlines the element under the pointer', async () => {
    await at('#s02-hover'); await liveReady();
    const tot = await inProto('.tot');
    const hov = await T('hover').boundingBox();
    assert(Math.abs(hov.x - tot.x) < 3 && Math.abs(hov.y - tot.y) < 3 && Math.abs(hov.width - tot.w) < 3, 'outline on the totals bar');
    await at('#s02-comment'); await liveReady();
    const row = await inProto('.rw');
    await page.mouse.move(row.x + 40, row.y + row.h / 2);
    await sleep(100);
    const h = await T('hover').boundingBox();
    assert(h && Math.abs(h.y - row.y) < 4, 'follows the pointer');
  });

  await check('rows 15 + 89 s02-pickclick: a click on the totals bar picks it; the note card names it', async () => {
    await at('#s02-comment'); await liveReady();
    const tot = await inProto('.tot');
    const s0 = await screenNow();
    await page.mouse.click(tot.x + 30, tot.y + tot.h / 2);
    assert(await T('notecard').isVisible(), 'note card');
    const label = await page.locator('.nc-t').textContent();
    assert(/waiting/.test(label), `names the element: ${label}`);
    assert(await screenNow() === s0, 'the prototype did not react');
  });

  await check('row 90 s02-picksave: pick, type, Enter: the note is saved on that element, listed in the panel', async () => {
    await at('#s02-comment'); await liveReady();
    const tot = await inProto('.tot');
    await page.mouse.click(tot.x + 30, tot.y + tot.h / 2);
    await page.keyboard.type('Watching the total drop is the whole point.');
    await page.keyboard.press('Enter');
    assert(await T('pin').count() === 1, 'pinned on the element');
    await T('card-count').click();
    const li = T('card-panel').locator('[data-note]');
    assert(await li.count() === 1, 'listed');
    assert(await li.getAttribute('data-level') === 'prototype', 'a prototype note');
  });

  await check('row 16 s02-note: saved, pinned, listed with a crop of the element (not the whole screen)', async () => {
    await at('#s02-note'); await liveReady();
    assert(await T('pin').count() === 1, 'pin');
    const img = T('card-panel').locator('img.crop');
    await img.waitFor({ timeout: 5000 });
    const [w, h] = await img.evaluate((e) => [e.naturalWidth, e.naturalHeight]);
    const tot = await inProto('.tot');
    assert(w > 100 && h < 120 && Math.abs(w / h - tot.w / tot.h) < 0.5, `crop ${w}×${h} is the totals bar`);
  });

  await check('row 91 s02-modeoff: Escape turns comment mode off; the prototype works normally again', async () => {
    await at('#s02-comment'); await liveReady();
    const s0 = await screenNow();
    const row = await inProto('.rw:not(.done) .ck input');
    await page.mouse.click(row.x + row.w / 2, row.y + row.h / 2);
    assert(await screenNow() === s0, 'a click while commenting does nothing to the prototype');
    await T('notecard').count() && await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    assert(!(await pressed()), 'off');
    await page.mouse.click(row.x + row.w / 2, row.y + row.h / 2);
    await sleep(100);
    assert(await screenNow() !== s0, 'the prototype reacts again');
  });

  await check('D10: comment mode is not offered in the across view', async () => {
    await at('#s02-across');
    assert(await T('comment').count() === 0, 'no Comment control');
  });

  await check('read only: no Comment control; numbers still show', async () => {
    await at('#s12-start');
    await page.locator('.grid .tile .th').first().click();
    assert(await T('comment').count() === 0, 'no Comment control (row 64)');
  });

  // ---- A real gate on disk: gate 3c's full-resolution frames and its F2 prototype ----
  await check('gate 3c on disk: a box on a full-resolution frame saves with its region, kind and a PNG crop', async () => {
    await page.goto(`${BASE}/`); await page.locator('.grid .tile').first().waitFor();
    await page.locator('.grid .tile .th').first().click();
    await page.locator('.switch [data-slot=segmented-control-item]', { hasText: 'Frames' }).click();
    await page.waitForFunction(() => document.querySelector('[data-testid=frame-stage] img')?.complete);
    await T('comment').click();
    const img = await T('frame-stage').locator('img').boundingBox();
    await page.mouse.move(img.x + img.width * 0.2, img.y + img.height * 0.2); await page.mouse.down();
    await page.mouse.move(img.x + img.width * 0.4, img.y + img.height * 0.3, { steps: 4 });
    await page.mouse.move(img.x + img.width * 0.5, img.y + img.height * 0.4, { steps: 4 }); await page.mouse.up();
    await T('notecard').locator('[data-k=variations]').click();
    await T('note-save').click();
    let n;
    for (let i = 0; i < 40 && !n?.crop; i++) { await sleep(150); n = readFeedback()?.notes.find((x) => x.kind === 'variations'); }
    assert(n, 'saved to disk');
    const r = n.about.region;
    assert(Math.abs(r.x - 0.2) < 0.01 && Math.abs(r.y - 0.2) < 0.01 && Math.abs(r.w - 0.3) < 0.01 && Math.abs(r.h - 0.2) < 0.01, `region ${JSON.stringify(r)}`);
    assert(n.about.frame && n.about.direction && n.about.scenario && n.number === 1, 'about the frame, numbered');
    assert(n.text === '', 'no words needed');
    assert(n.crop === `stages/gates/gate-3c.crops/${n.id}.png`, `crop ${n.crop}`);
    const png = readFileSync(join(lab, n.crop));
    const w = png.readUInt32BE(16), h = png.readUInt32BE(20);
    assert(Math.abs(w / h - (0.3 * 1800) / (0.2 * 1125)) < 0.05, `crop ${w}×${h} is the box`);
  });

  await check('gate 3c on disk: an element picked in the real F2 prototype saves element, region, state, url and a crop', async () => {
    await T('switch').locator('[data-slot=segmented-control-item]', { hasText: 'Prototype' }).click();
    const f = page.locator('[data-testid=proto]');
    await f.waitFor(); await sleep(800);
    const target = await f.evaluate((fr) => {
      const doc = fr.contentDocument; const r = fr.getBoundingClientRect();
      const el = [...doc.querySelectorAll('button')].find((b) => { const x = b.getBoundingClientRect(); return x.width > 20 && x.height > 10 && x.top > 0 && x.bottom < fr.clientHeight; });
      const x = el.getBoundingClientRect();
      return { x: r.left + x.left + x.width / 2, y: r.top + x.top + x.height / 2, text: el.innerText.trim() };
    });
    if (!(await pressed())) await T('comment').click();
    await page.mouse.click(target.x, target.y);
    assert(/^Button/.test(await page.locator('.nc-t').textContent()), 'a button picked');
    await page.keyboard.type('Clear what this does.');
    await page.keyboard.press('Enter');
    let n;
    for (let i = 0; i < 40 && !n?.crop; i++) { await sleep(150); n = readFeedback()?.notes.find((x) => x.about.element); }
    assert(n, 'saved to disk');
    assert(n.about.element.label.startsWith('Button') && n.about.element.selector && n.about.state && n.about.url.includes('/board/build/proto/'), JSON.stringify(n.about));
    assert(n.text === 'Clear what this does.', 'words');
    assert(n.crop && existsSync(join(lab, n.crop)), 'crop saved');
    const png = readFileSync(join(lab, n.crop));
    assert(png.readUInt32BE(16) < 600, 'the element, not the whole screen');
  });

  await check('no page errors', async () => assert(!errors.length, errors.slice(0, 3).join(' | ')));
} finally {
  await browser.close();
  server.kill();
  rmSync(lab, { recursive: true, force: true });
}
console.log(results.join('\n'));
console.log(failed ? `\n${failed} failed` : `\nall ${results.length} passed`);
process.exit(failed ? 1 : 0);
