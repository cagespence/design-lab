// Build step 2 (getting around): the grid as home, the fullscreen card over it, Back, one stepper,
// the Prototype | Frames switch, the across view with its size control, the filter, earlier gates
// read-only, and frames at full resolution. Acceptance C1–C12, A4, A5, and the checklist rows that
// are about getting around, opened by their #state hashes against the fixture.
//
//   GATE_BOARD_LAB=<a lab with handoff/ and board/build/> node test/step2.mjs
import { spawn, execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

// The fixture lab, plus the lab's real gate 3c (101 full-resolution frames, its prototype) as an earlier gate.
const lab = mkdtempSync(join(tmpdir(), 'gate-board-step2-'));
execFileSync('node', [join(HERE, '../scripts/fixture-lab.mjs'), join(SRC_LAB, 'handoff'), lab, '--live', 'gate-3']);
{
  const real = JSON.parse(readFileSync(join(SRC_LAB, 'board/build/gate.json'), 'utf8'));
  for (const it of real.items) {
    for (const f of it.frames ?? []) f.src = `board/build/${f.src}`;
    if (it.prototype) it.prototype = `board/build/${it.prototype}`;
  }
  real.status = 'submitted';
  real.published_at = '2026-12-01T00:00:00Z';
  mkdirSync(join(lab, 'board/gates/gate-3c'), { recursive: true });
  writeFileSync(join(lab, 'board/gates/gate-3c/gate.json'), JSON.stringify(real));
  cpSync(join(SRC_LAB, 'board/build/img/gate-3c'), join(lab, 'board/build/img/gate-3c'), { recursive: true });
  cpSync(join(SRC_LAB, 'board/build/proto/gate-3c'), join(lab, 'board/build/proto/gate-3c'), { recursive: true });
}

const server = spawn('node', [SERVER, '--lab', lab, '--port', String(PORT)], { stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((ok) => server.stdout.once('data', ok));
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(`${page.url()}: ${e.message}`));
const at = async (hash) => { await page.goto(`${BASE}/about:blank`); await page.goto(`${BASE}/${hash}`); await page.locator('.top, .scrim, .empty').first().waitFor(); await sleep(150); };
const card = () => page.getByTestId('card');

try {
  await check('row 1 s01-start: the sketches grid, all eight, four columns, pick hint on one, one-line pitch', async () => {
    await at('#s01-start');
    assert(await page.locator('.grid .tile').count() === 8, 'eight sketches');
    const tops = await page.locator('.grid .tile').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
    assert(tops.filter((t) => t === tops[0]).length === 4, `four in the first row, got ${tops.filter((t) => t === tops[0]).length}`);
    assert(await page.locator('.grid .pick').count() === 1, 'judges\' pick on the top rank only (B2)');
    assert(await page.title() === 'Tally · Concepts', `title ${await page.title()} (B4)`);
  });

  await check('row 2 / C11 s01-all: home opens with the notes panel closed; the grid takes the width', async () => {
    await at('#s01-all');
    assert(await page.getByTestId('home-panel').count() === 0, 'panel closed');
    const w = await page.locator('.grid').evaluate((e) => e.getBoundingClientRect().width);
    assert(w > 1400, `grid ${w}px wide`);
  });

  await check('row 3 s01-open: a sketch as a large card over the dimmed grid, Back to sketches, 1 of 8', async () => {
    await at('#s01-open');
    assert(await card().isVisible(), 'card open');
    assert((await page.getByTestId('back').textContent()).includes('Back to concepts'), 'Back to concepts');
    assert(await page.getByTestId('pos').textContent() === '1 of 8', 'position');
    const covers = await card().evaluate((e) => { const r = e.getBoundingClientRect(); return r.top === 0 && r.left === 0 && r.width >= innerWidth; });
    assert(covers, 'covers the whole page, header too (chair defect 4)');
  });

  await check('rows 7 + C1 s02-start: a section per direction, its scenarios as tiles, hero first, Prototype and frame count', async () => {
    await at('#s02-start');
    assert(await page.locator('.dsec').count() === 2, 'two directions');
    const first = await page.locator('.dsec').first().locator('.tile').first();
    assert(await first.locator('.hero').count() === 1, 'hero scenario first');
    assert((await first.locator('.cf').textContent()).includes('Prototype'), 'says Prototype');
    assert(/\d+ frames?/.test(await page.locator('.dsec .cf').nth(1).textContent()), 'says how many frames');
    assert(await page.locator('select').count() === 0, 'no select anywhere (C5)');
  });

  await check('row 8 s02-overview: the grid with tiles made smaller by the size control', async () => {
    await at('#s02-overview');
    const w = await page.locator('.grid .tile').first().evaluate((e) => e.getBoundingClientRect().width);
    assert(Math.abs(w - 170) < 2, `tile ${w}px`);
    await page.getByRole('button', { name: 'Bigger tiles' }).click();
    const w2 = await page.locator('.grid .tile').first().evaluate((e) => e.getBoundingClientRect().width);
    assert(Math.abs(w2 - 230) < 2, `bigger: ${w2}px`); // one press = 60px (step 6, level 5)
  });

  await check('rows 9 + C8 s02-across: one scenario, every direction: a larger prototype tile with a play mark, then frames; size control; nothing cut off', async () => {
    await at('#s02-across');
    assert(await page.locator('.arow').count() === 2, 'a row per direction');
    const lead = page.locator('.arow').first().locator('.atile.lead');
    const fr = page.locator('.arow').first().locator('.atile:not(.lead)').first();
    assert(await lead.locator('.play-over').count() === 1, 'play mark');
    const lw = await lead.evaluate((e) => e.getBoundingClientRect().width), fw = await fr.evaluate((e) => e.getBoundingClientRect().width);
    assert(lw > fw * 1.2, 'prototype tile larger');
    const right = await page.locator('.atile').evaluateAll((els) => Math.max(...els.map((e) => e.getBoundingClientRect().right)));
    assert(right <= 1440, `a tile runs off the edge at ${right}px (chair defect 2)`);
    await page.getByTestId('card').getByRole('button', { name: 'Bigger tiles' }).click();
    const fw2 = await fr.evaluate((e) => e.getBoundingClientRect().width);
    assert(fw2 > fw, 'size control grows the frames (graft 2)');
  });

  await check('rows 10 + C6/C7 s02-monday: live prototype, Prototype | Frames switch, Live from its start, restart, prev/next', async () => {
    await at('#s02-monday');
    const frame = page.frameLocator('[data-testid=proto]');
    await frame.locator('.list-head').waitFor({ timeout: 5000 });
    assert((await frame.locator('.list-head').textContent()).includes('9 waiting'), 'the prototype runs from its start');
    assert(await page.locator('.switch [data-checked]').textContent() === 'Prototype', 'switch on Prototype');
    assert((await page.getByTestId('start').textContent()).startsWith('Monday'), 'names its start');
    assert(await page.getByTestId('restart').isVisible(), 'restart');
    await page.getByTestId('start').click();
    const items = page.locator('.start-item');
    assert(await items.count() === 6, 'every named start offered');
    assert(await items.first().locator('.start-pic').count() === 1, 'each with a picture');
    await page.keyboard.press('Escape');
  });

  await check('row 11 s02-used: the inbox after Approve (its screen replayed)', async () => {
    await at('#s02-used');
    const frame = page.frameLocator('[data-testid=proto]');
    await frame.locator('.list-head').waitFor();
    await sleep(300);
    assert((await frame.locator('.list-head').textContent()).includes('8 waiting'), await frame.locator('.list-head').textContent());
  });

  await check('row 12 s02-ledger: the ledger after approving five ticked rows', async () => {
    await at('#s02-ledger');
    const frame = page.frameLocator('[data-testid=proto]');
    await frame.locator('.tot').waitFor();
    await sleep(300);
    assert((await frame.locator('.tot-sum').textContent()).includes('4 waiting'), await frame.locator('.tot-sum').textContent());
  });

  await check('row 17 s02-frames: only this scenario\'s frames in the strip, labels on two lines', async () => {
    await at('#s02-frames');
    assert(await page.locator('.switch [data-checked]').textContent() === 'Frames 3', 'switch on Frames');
    const n = await page.locator('.strip .st').count();
    assert(n === 3, `${n} frames in the strip (Ledger has three for s02)`);
    const clamp = await page.locator('.strip .lb').first().evaluate((e) => getComputedStyle(e).webkitLineClamp);
    assert(clamp === '2', 'two-line labels');
    assert(await page.locator('.strip .st[aria-current=true]').count() === 1, 'current frame marked');
  });

  await check('rows 18/19 + C6: with no prototype or no frames, the line says what shows instead', async () => {
    await at('#s02-noproto');
    assert((await page.getByTestId('said').textContent()).includes('no prototype start'), 'no prototype');
    await at('#s02-noframes');
    assert((await page.getByTestId('said').textContent()).includes('no captured frames'), 'no frames');
    assert(await page.getByTestId('live-stage').isVisible(), 'the prototype runs');
  });

  await check('row 20 s02-back: the grid with the Ledger s02 tile marked Last viewed', async () => {
    await at('#s02-back');
    const t = page.locator('.tile[data-last]');
    assert(await t.count() === 1 && (await t.textContent()).includes('Last viewed'), 'marked');
    assert(await t.evaluate((e) => e.closest('.dsec').id) === 'dir-f0-05-ledger', 'in Ledger');
  });

  await check('row 22 s03-start: the storyboards grid, a section per direction, twelve scenarios each', async () => {
    await at('#s03-start');
    assert(await page.title() === 'Tally · Storyboards', await page.title());
    const counts = await page.locator('.dsec').evaluateAll((s) => s.map((x) => x.querySelectorAll('.tile').length));
    assert(counts.length === 4 && counts.every((c) => c === 12), JSON.stringify(counts));
  });

  await check('row 24 s03-info: the info popover with pitch, parts, idea, assumes', async () => {
    await at('#s03-info');
    const pop = page.getByTestId('info-pop');
    await pop.waitFor();
    const text = await pop.textContent();
    assert(text.includes('Parts') && text.includes('Assumes'), text.slice(0, 120));
    assert(await pop.locator('.part').count() === 4, 'four parts as crops');
  });

  await check('rows 82/83 + C2: clicking a tile opens it as the card over the dimmed grid', async () => {
    await at('#s01-start');
    await page.locator('.grid .tile .th').nth(2).click();
    assert(await card().isVisible(), 'sketch card');
    await at('#s02-start');
    await page.locator('.grid .tile .th').nth(1).click();
    assert((await page.getByTestId('card-dir').textContent()) === 'Approval inbox', 'item card');
  });

  await check('row 84 + C3/C12: Escape closes the card, back on the grid where it was, the tile marked; instant', async () => {
    await at('#s03-start');
    const grid = page.locator('#ov');
    await grid.evaluate((e) => { e.scrollTop = 900; });
    const tile = page.locator('.dsec').nth(1).locator('.tile .th').nth(3);
    await tile.click();
    await card().waitFor();
    const t0 = Date.now();
    await page.keyboard.press('Escape');
    await card().waitFor({ state: 'detached' });
    const dt = Date.now() - t0;
    assert(dt < 300, `closing took ${dt} ms (C12)`);
    assert(Math.abs(await grid.evaluate((e) => e.scrollTop) - 900) < 100, 'scroll kept');
    assert(await page.locator('.tile[data-last]').count() === 1, 'marked Last viewed');
  });

  await check('row 85 s02-switch: the switch moved to Frames shows only this scenario\'s frames', async () => {
    await at('#s02-monday');
    await page.locator('.switch [data-slot=segmented-control-item]', { hasText: 'Frames' }).click();
    assert(await page.locator('.strip .st').count() === 4, 'four frames');
    assert(await page.getByTestId('live-stage').count() === 0, 'no live prototype');
  });

  await check('rows 86 + C4: one stepper: next steps the frames, then rolls into the next item; previous lands on the last frame', async () => {
    await at('#s02-frames');
    await page.locator('.strip .st').nth(1).click(); // frame 2 of 3
    const pos0 = await page.getByTestId('pos').textContent();
    await page.getByTestId('next').click(); // frame 3 of 3
    assert(await page.getByTestId('pos').textContent() === pos0, 'still the same item');
    assert((await page.locator('.cap-t').textContent()).includes('3 of 3'), 'last frame');
    await page.getByTestId('next').click(); // rolls into the next scenario
    assert(await page.getByTestId('pos').textContent() !== pos0, 'next item');
    assert((await page.locator('.cap-t').textContent()).includes('1 of'), 'its first frame');
    await page.getByTestId('prev').click();
    assert(await page.getByTestId('pos').textContent() === pos0 && (await page.locator('.cap-t').textContent()).includes('3 of 3'), 'back onto the last frame');
    await page.keyboard.press('ArrowRight');
    assert(await page.getByTestId('pos').textContent() !== pos0, 'arrow keys step too');
    await at('#s02-monday');
    const p = await page.getByTestId('pos').textContent();
    await page.getByTestId('next').click();
    assert(await page.getByTestId('pos').textContent() !== p, 'on Prototype, next goes to the next item');
  });

  await check('row 87 s02-gateinfo: the info button in the header opens the ask and the catch-up', async () => {
    await at('#s02-start');
    await page.getByTestId('gate-info').click();
    const pop = page.locator('.gate-pop');
    await pop.waitFor();
    assert((await pop.textContent()).includes('This round'), 'opens');
  });

  await check('row 88: the count beside the notes opens the notes panel beside the card', async () => {
    await at('#s02-monday');
    await page.getByTestId('card-count').click();
    assert(await page.getByTestId('card-panel').isVisible(), 'panel beside the card');
    const cw = await page.locator('.card').evaluate((e) => e.getBoundingClientRect().right);
    const px = await page.getByTestId('card-panel').evaluate((e) => e.getBoundingClientRect().left);
    assert(px >= cw - 1, 'beside, not over');
  });

  await check('row 92 + C3/m17: a frame opened in the across view opens with Back to every direction, and Back returns there', async () => {
    await at('#s02-across');
    await page.locator('.arow').nth(1).locator('.atile:not(.lead) .th').nth(1).click();
    assert((await page.getByTestId('back').textContent()).includes('every direction'), 'Back to every direction');
    assert((await page.locator('.switch [data-checked]').textContent()).startsWith('Frames'), 'on Frames');
    assert((await page.locator('.cap-t').textContent()).includes('2 of'), 'on the frame clicked');
    await page.getByTestId('back').click();
    assert(await page.getByTestId('across').isVisible(), 'back in the across view');
    await page.getByTestId('back').click();
    assert(await card().count() === 0, 'then the grid');
  });

  await check('C8: the across view opens from the scenario\'s name on a tile, its icon shown on hover only', async () => {
    await at('#s02-start');
    const sn = page.locator('.tile .sn').first();
    assert(await sn.locator('.sn-ic').evaluate((e) => getComputedStyle(e).opacity) === '0', 'icon hidden');
    await sn.hover();
    await sleep(50);
    await sn.click();
    assert(await page.getByTestId('across').isVisible(), 'across view');
  });

  await check('C9: narrow the grid and across view to some directions, then Show everything', async () => {
    await at('#s02-start');
    await page.getByTestId('filter').click();
    await page.getByRole('checkbox', { name: 'Approval inbox' }).click();
    await page.keyboard.press('Escape');
    assert(await page.locator('.dsec').count() === 1, 'one direction');
    await page.locator('.tile .sn').first().click();
    assert(await page.locator('.arow').count() === 1, 'across view narrowed too');
    await page.getByTestId('close').click();
    await page.getByTestId('show-everything').click();
    assert(await page.locator('.dsec').count() === 2, 'everything again');
  });

  await check('rows 74 + F3 edge-475: 6 directions, each a section of 13 scenario tiles, quick', async () => {
    const t0 = Date.now();
    await at('#edge-475');
    const counts = await page.locator('.dsec').evaluateAll((s) => s.map((x) => x.querySelectorAll('.tile').length));
    assert(counts.length === 6 && counts.every((c) => c === 13), JSON.stringify(counts));
    assert(Date.now() - t0 < 2500, `took ${Date.now() - t0} ms`);
  });

  await check('rows 77 edge-longname: a long direction name in the card bar, kept whole, with the info popover', async () => {
    await at('#edge-longname');
    const t = page.getByTestId('card-dir');
    const whole = await t.evaluate((e) => e.scrollWidth <= e.clientWidth + 1);
    assert(whole, 'name not cut (chair top problem 1)');
    await page.getByTestId('info-pop').waitFor();
  });

  await check('rows 52/53 s09: calibration pairs as cards; a pair opened with This one above each screen', async () => {
    await at('#s09-start');
    assert(await page.locator('.pair-tile').count() === 14, 'fourteen pairs');
    await at('#s09-pair');
    assert(await page.getByTestId('pick-a').isVisible() && await page.getByTestId('pick-b').isVisible(), 'This one on both');
  });

  await check('rows 58/79 s10-across, edge-tie: scenario 2 across the tied directions', async () => {
    await at('#s10-across');
    assert(await page.locator('.arow').count() === 4, 'four rows');
  });

  await check('A4: an earlier gate opens read-only; Back to the live gate from the gate menu', async () => {
    await page.goto(`${BASE}/?gate=gate-1`);
    await page.locator('.grid').waitFor();
    assert(await page.locator('.tag[data-kind=readonly]').isVisible(), 'Read only');
    assert(await page.getByTestId('submit').count() === 0, 'no Submit');
    await page.getByTestId('gates').click();
    await page.getByRole('menuitem', { name: /open now/ }).click();
    await page.waitForURL(`${BASE}/`);
    await page.waitForFunction(() => document.title === 'Tally · Prototypes', null, { timeout: 5000 });
    assert(await page.locator('.tag[data-kind=readonly]').count() === 0, 'writable');
  });

  await check('A5 + real gate data: frames served at full resolution; Fit, Full size, 200%; scenarios from frame groups', async () => {
    await page.goto(`${BASE}/?gate=gate-3c`);
    await page.locator('.grid .tile').first().waitFor();
    const n = await page.locator('.grid .tile').count();
    assert(n === 14, `14 scenarios from the frame groups, got ${n}`);
    await page.locator('.grid .tile .th').nth(0).click();
    // Its starts and frames share scenarios, so it opens live; the switch shows the frames.
    assert(await page.getByTestId('live-stage').isVisible(), 'the real prototype runs');
    await page.locator('.switch [data-slot=segmented-control-item]', { hasText: 'Frames' }).click();
    const img = page.getByTestId('frame-stage').locator('img');
    await img.waitFor();
    await page.waitForFunction(() => document.querySelector('[data-testid=frame-stage] img')?.complete);
    const nat = await img.evaluate((e) => [e.naturalWidth, e.naturalHeight]);
    assert(nat[0] === 1800 && nat[1] === 1125, `natural ${nat}`);
    const fit = await img.evaluate((e) => e.getBoundingClientRect().width);
    await page.getByRole('button', { name: /Zoom in: full size/ }).click();
    const full = await img.evaluate((e) => e.getBoundingClientRect().width);
    assert(Math.abs(full - 1800) < 2, `full size ${full}`);
    await page.getByRole('button', { name: /Zoom in: 200%/ }).click();
    const big = await img.evaluate((e) => e.getBoundingClientRect().width);
    assert(Math.abs(big - 3600) < 4, `200% ${big}`);
    assert(fit < 1440, `fit ${fit}`);
    assert(await page.getByTestId('zoom').textContent() === '200%', 'label');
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
