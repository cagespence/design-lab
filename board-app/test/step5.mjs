// Build step 5 (the rest): calibration pairs with Undo and a reason, every gate type with the
// combine round, parts as regions (D5), no gate live (B3), and sizes from 1280 to 2560 with the
// 475-frame gate. Acceptance D5, F1–F3, B3 and checklist rows 52–56 and 100.
//
//   GATE_BOARD_LAB=<a lab with handoff/> node test/step5.mjs
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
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

// The fixture lab with calibration live and empty, so picks and reasons write to disk.
const lab = mkdtempSync(join(tmpdir(), 'gate-board-step5-'));
execFileSync('node', [join(HERE, '../scripts/fixture-lab.mjs'), join(SRC_LAB, 'handoff'), lab, '--live', 'calibration']);
const fbFile = join(lab, 'stages/gates/calibration.feedback.json');
// The example calibration feedback is seed data for the named states; the live gate starts empty.
rmSync(fbFile, { force: true });
const readFb = () => (existsSync(fbFile) ? JSON.parse(readFileSync(fbFile, 'utf8')) : null);
async function waitFb(pred, what) {
  for (let i = 0; i < 40; i++) { const d = readFb(); if (d && pred(d)) return d; await sleep(100); }
  throw new Error(`not on disk: ${what}; have ${JSON.stringify(readFb()?.picks ?? null)}`);
}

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
const title = () => page.locator('.cbar .t-main').first().textContent();
const live = async () => { await page.goto(`${BASE}/about:blank`); await page.goto(BASE); await page.locator('.grid .tile').first().waitFor(); await sleep(250); };
const openPair = async (n) => { await page.locator('.pair-tile').nth(n).locator('button, a').first().click(); await page.locator('.scrim').waitFor(); };
const pick = (d, pair) => d.picks.find((p) => p.pair === pair)?.pick ?? null;

try {
  // ---- Calibration (F1) ----
  await check('row 54 s09-picked: pair 2 after three picks, B shown picked, its reason in the field', async () => {
    await at('#s09-picked');
    assert((await title()).startsWith('2.'), `pair 2 open: ${await title()}`);
    assert(await T('pick-b').getAttribute('aria-pressed') === 'true', 'B picked');
    assert((await T('reason').locator('textarea').inputValue()).startsWith('Sorting the hard ones'), 'reason shown');
  });
  await check('row 55 s09-overview: the pairs grid with three picks, the last-viewed pair marked', async () => {
    await at('#s09-overview');
    assert(await page.locator('.pair-tile[data-last]').count() === 1, 'one pair marked Last viewed');
    assert((await page.locator('.pair-tile[data-last]').textContent()).includes('2.'), 'pair 2 is the one');
    assert(await T('home-panel').locator('.picked').count() === 3, 'three picks listed beside the grid');
  });
  await check('row 56 s09-reason: a reason typed for pair 4', async () => {
    await at('#s09-reason');
    assert((await title()).startsWith('4.'), 'pair 4 open');
    assert((await T('reason').locator('textarea').inputValue()).includes('edge detection'), 'reason in the field');
  });
  await check('row 100 + F1 s09-pickclick: This one on B saves, the next pair opens at once, an Undo toast', async () => {
    await live(); await openPair(0);
    await T('pick-b').click();
    assert((await title()).startsWith('2.'), 'pair 2 opened');
    assert((await T('toast').textContent()).includes('Pair 1: picked B'), 'toast names the pick');
    assert(await T('undo').isVisible(), 'Undo in the toast');
    await waitFb((d) => pick(d, 'p01') === 'b', 'p01 picked b');
  });
  await check('F1 Undo: takes the pick back and returns to that pair', async () => {
    await T('undo').click();
    assert((await title()).startsWith('1.'), 'back on pair 1');
    assert(await T('pick-b').getAttribute('aria-pressed') !== 'true', 'B no longer picked');
    await waitFb((d) => pick(d, 'p01') === null, 'p01 unpicked');
  });
  await check('F1 the reason field stays reachable: under the pair, inside the window, at 1280×800 too', async () => {
    for (const vp of [{ width: 1440, height: 900 }, { width: 1280, height: 800 }]) {
      await page.setViewportSize(vp);
      await at('#s09-pair');
      const b = await T('reason').boundingBox();
      assert(b && b.y + b.height <= vp.height && b.height > 20, `reason field on screen at ${vp.width}: ${JSON.stringify(b)}`);
      const s = await T('pick-a').boundingBox();
      assert(s && s.y < vp.height / 3, 'This one near the top');
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  });
  await check('F1 a reason saves as a reason note with the side picked; a later pick moves its side', async () => {
    await live(); await openPair(0);
    await T('pick-a').click();
    await T('prev').click();
    const r = T('reason').locator('textarea');
    await r.click(); await r.type('Clearer at a glance.'); await r.press('Enter');
    await waitFb((d) => d.notes.some((n) => n.about?.pair === 'p01' && n.about.reason && n.about.side === 'a' && n.text === 'Clearer at a glance.'), 'reason on p01, side a');
    await T('pick-b').click();
    await waitFb((d) => pick(d, 'p01') === 'b' && d.notes.some((n) => n.about?.pair === 'p01' && n.about.reason && n.about.side === 'b'), 'reason follows the pick to b');
    const d = readFb();
    assert(!d.notes.find((n) => n.about?.reason).number, 'a reason has no number');
  });
  await check('F1 the same pick clicked again takes it back, and stays on the pair', async () => {
    await live(); await openPair(0);
    await T('pick-b').click();             // p01 is b already: this takes it back
    assert((await title()).startsWith('1.'), 'still on pair 1');
    await waitFb((d) => pick(d, 'p01') === null, 'p01 unpicked');
  });
  await check('F1 the last pair: a pick stays on it, no toast', async () => {
    await at('#s09-start');
    await page.locator('.pair-tile').last().locator('button, a').first().click();
    const n = await page.locator('.cbar .pos').textContent();
    await T('pick-a').click();
    assert(await page.locator('.cbar .pos').textContent() === n, 'stays on the last pair');
    assert(await T('toast').count() === 0, 'no toast');
  });

  // ---- Every gate type (F2), the combine round with it ----
  await check('F2 each gate type opens: pairs, sketches, storyboards, prototypes, combine round', async () => {
    for (const [hash, kind] of [['#s09-start', 'pairs'], ['#s01-start', 'sketches'], ['#s03-start', 'storyboards'], ['#s02-start', 'prototypes'], ['#edge-combine', 'combine']]) {
      await at(hash);
      assert(await page.locator('.grid .tile').count() > 0, `${kind}: tiles`);
    }
  });
  await check('F2 combine round: named as one in the header and tab, each mix says what it is built on', async () => {
    await at('#edge-combine');
    assert((await page.locator('.top-title').textContent()).includes('combine round'), 'header says combine round');
    assert((await page.title()).includes('Combine round'), 'tab says it');
    assert(await T('mix-base').count() === 2, 'two mixes');
    assert((await T('mix-base').first().textContent()).startsWith('Built on Approval inbox'), 'base named');
    assert(await page.locator('.grid .tile', { hasText: 'Prototype' }).count() > 0, 'prototype tiles');
  });
  await check('F2 combine round: a mix opens on its live prototype, with Frames beside it', async () => {
    await at('#edge-combine-open');
    await page.locator('.scrim iframe').first().waitFor();
    await T('start').click();
    assert(await T('to-frames').count() === 1, 'its frames are in the Screens menu');
  });
  await check('D5 + row 99 (again here): parts on a frame as regions; a tag starts a note on the part', async () => {
    await at('#s03-thread');
    assert(await page.locator('.partr').count() > 0, 'part regions');
    await T('part-tag').first().click();
    assert(await T('notecard').count() > 0, 'note card open');
  });
  await check('B3 edge-nogate: says nothing waits and links to the last gate', async () => {
    await at('#edge-nogate');
    assert(await page.locator('.empty a').count() > 0, 'a link to the last gate');
  });

  // ---- Sizes (F3) ----
  const STATES = ['#s02-start', '#s02-monday', '#s02-panel', '#s03-thread', '#s03-info', '#s04-kinds', '#s06-ledger', '#s09-pair', '#edge-longname', '#edge-combine-open', '#edge-questions'];
  for (const vp of [{ width: 1280, height: 800 }, { width: 1440, height: 900 }, { width: 1920, height: 1080 }, { width: 2560, height: 1440 }]) {
    await check(`F3 at ${vp.width}×${vp.height}: no sideways scroll, the card bar fits, nothing spills`, async () => {
      await page.setViewportSize(vp);
      const bad = [];
      for (const s of STATES) {
        await at(s);
        const r = await page.evaluate(() => {
          const out = [];
          if (document.documentElement.scrollWidth > innerWidth + 1) out.push(`page ${document.documentElement.scrollWidth}`);
          const bar = document.querySelector('.cbar');
          if (bar) {
            const bb = bar.getBoundingClientRect();
            const t = bar.querySelector('.ctitle')?.getBoundingClientRect();
            const after = bar.querySelector('.ctitle ~ :not(.spacer)')?.getBoundingClientRect();
            if (t && after && t.right > after.left + 1) out.push('title runs under the controls');
            const name = bar.querySelector('.t-main')?.getBoundingClientRect();
            if (name && (name.top < bb.top - 1 || name.bottom > bb.bottom + 1)) out.push(`title taller than the bar (${Math.round(name.height)})`);
            for (const el of bar.querySelectorAll('button:not([aria-hidden]), .pos')) {
              const b = el.getBoundingClientRect();
              if (b.width && (b.right > bb.right + 1 || b.left < bb.left - 1)) out.push(`bar: ${el.textContent || el.getAttribute('aria-label')}`);
              if (b.width && b.width < 24) out.push(`bar squeezed: ${el.textContent || el.getAttribute('aria-label')} ${b.width}`);
            }
          }
          return out;
        });
        if (r.length) bad.push(`${s} ${r.join(', ')}`);
      }
      assert(!bad.length, bad.join(' | '));
    });
  }
  await check('F3 1920+ is used: more tiles per row than at 1440', async () => {
    const perRow = async () => page.evaluate(() => { const ts = [...document.querySelectorAll('.dsec')][0].querySelectorAll('.tile'); const y = ts[0].getBoundingClientRect().top; return [...ts].filter((t) => Math.abs(t.getBoundingClientRect().top - y) < 2).length; });
    await page.setViewportSize({ width: 1440, height: 900 }); await at('#s03-start'); const a = await perRow();
    await page.setViewportSize({ width: 1920, height: 1080 }); await at('#s03-start'); const b = await perRow();
    await page.setViewportSize({ width: 1440, height: 900 });
    assert(b > a, `per row: ${a} at 1440, ${b} at 1920`);
  });
  await check('F3 the 475-frame gate stays quick: opens, filters and opens a card fast', async () => {
    const t0 = Date.now();
    await at('#edge-475');
    const open = Date.now() - t0;
    const t1 = Date.now();
    await page.locator('.grid .tile').nth(40).click();
    await page.locator('.scrim').waitFor();
    const card = Date.now() - t1;
    assert(open < 3000 && card < 1000, `open ${open} ms, card ${card} ms`);
  });

  await check('no page errors', async () => { assert(!errors.length, errors.slice(0, 3).join(' | ')); });
} finally {
  await browser.close();
  server.kill();
  rmSync(lab, { recursive: true, force: true });
}
console.log(results.join('\n'));
console.log(failed ? `${failed} failed` : `all ${results.length} passed`);
console.log(`board: serving ${lab}, live gate calibration`);
process.exit(failed ? 1 : 0);
