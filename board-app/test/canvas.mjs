// The canvas: every flow at a scenario gate, and moving between it, a frame and the prototype.
//
//   node test/canvas.mjs        (run `npm run build` first)
//
// It builds a throwaway lab with two directions over two scenarios and drives the built board.
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const ENGINE = join(REPO, 'plugins/design-lab-v2/engine');
const PORT = 5250 + Math.floor(Math.random() * 300);
const BASE = `http://127.0.0.1:${PORT}`;
const results = []; let failed = 0;
async function check(name, fn) {
  try { await fn(); results.push(`ok   ${name}`); }
  catch (e) { failed++; results.push(`FAIL ${name}\n     ${String(e.message).split('\n')[0]}`); }
}
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, what, ms = 4000) {
  const end = Date.now() + ms;
  for (;;) { try { if (await fn()) return; } catch { /* retry */ } if (Date.now() > end) throw new Error(`timed out: ${what}`); await sleep(50); }
}

const browser = await chromium.launch();
const lab = mkdtempSync(join(tmpdir(), 'design-lab-canvas-'));
execFileSync(process.execPath, [join(ENGINE, 'bin/lab.mjs'), 'init', lab, '--name', 'Canvas Test', '--no-git']);
const W = (p, s) => { mkdirSync(dirname(join(lab, p)), { recursive: true }); writeFileSync(join(lab, p), s); };
const shooter = await browser.newPage({ viewport: { width: 720, height: 450 } });
const STATES = [['s01-start', 's01', 'Start'], ['s01-draft', 's01', 'Draft'], ['s01-sent', 's01', 'Sent'], ['s02-start', 's02', 'Return']];
const items = [];
for (const [id, name] of [['f2-a', 'Alpha'], ['f2-b', 'Beta']]) {
  W(`stages/F2/${id}/app/index.html`, `<!doctype html><meta charset="utf-8"><body style="margin:40px;font:16px system-ui"><h1></h1><button>Go on</button><script>
    const r = () => { document.querySelector('h1').textContent = '${name} ' + (location.hash || '#s01-start'); };
    window.gateScreen = () => location.hash || '#s01-start'; window.gateApplyScreen = (s) => { location.hash = s; r(); };
    addEventListener('hashchange', r); r();</script></body>`);
  const frames = [];
  for (const [key, scn, caption] of STATES) {
    const src = `stages/F2/${id}/captures/${id}-${key}-desktop.png`;
    await shooter.setContent(`<body style="font:40px system-ui">${name} ${caption}</body>`);
    mkdirSync(join(lab, dirname(src)), { recursive: true });
    await shooter.screenshot({ path: join(lab, src) });
    frames.push({ id: `${id}-${key}-desktop`, src: key === 's01-sent' && id === 'f2-b' ? src.replace('.png', '-gone.png') : src, scenario: scn, step: frames.filter((f) => f.scenario === scn).length + 1, caption, key: true });
  }
  items.push({
    kind: 'direction', id, name, one_liner: `${name} idea`, recommended: id === 'f2-a', prototype: `stages/F2/${id}/app/index.html`,
    prototype_starts: STATES.map(([key, scenario, caption]) => ({ hash: `#${key}`, caption, scenario })),
    images: frames.map((f) => ({ src: f.src, caption: f.caption })), frames,
    critics: id === 'f2-a' ? [{ critic: 'first-time-user', points: [{ where: 's01-draft', issue: 'The button "Go on" says nothing.', suggestion: 'Name the next step.' }] }] : [],
  });
}
await shooter.close();
W('board/gates/gate-3/gate.json', JSON.stringify({
  gate_id: 'gate-3', lab_name: 'Canvas Test', stage: 'F2', status: 'live', published_at: '2026-12-17T10:00:00Z', title: 'Prototypes',
  scenarios: [{ id: 's01', person: 'Dario', goal: 'Send the report' }, { id: 's02', person: 'Dario', goal: 'Come back later' }], items,
}));
const fb = () => { const p = join(lab, 'stages/gates/gate-3.feedback.json'); return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')).notes : []; };

const errors = [];
const server = spawn(process.execPath, [join(ENGINE, 'template/tools/board.mjs'), '--lab', lab, '--port', String(PORT)], { stdio: ['ignore', 'pipe', 'pipe'] });
try {
  await new Promise((ok, no) => { server.stdout.once('data', ok); server.once('exit', (c) => no(new Error(`server exited ${c}`))); });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(6000);
  page.on('pageerror', (e) => errors.push(e.message));
  const T = (id) => page.getByTestId(id);
  const frame = (id) => page.locator(`[data-frame="${id}-desktop"]`);
  const box = (id) => frame(id).boundingBox();
  const barDir = () => page.locator('.cv-dir').textContent();
  const barCur = () => page.locator('.cv-cur').textContent();

  await check('a scenario gate opens on the canvas, with every frame of every direction on it', async () => {
    await page.goto(BASE);
    await T('canvas').waitFor();
    assert(await T('cv-frame').count() === 8, `8 frames, got ${await T('cv-frame').count()}`);
    const [a, b] = [await box('f2-a-s01-draft'), await box('f2-b-s01-draft')];
    assert(Math.abs(a.x - b.x) < 1 && b.y > a.y, 'the same moment in two directions, one above the other');
    await waitFor(async () => await page.locator('.cv-f .standin').count() === 1, 'a picture that is missing shows its words');
    await waitFor(async () => (await page.locator('.cv-n:has([data-frame="f2-a-s01-draft-desktop"]) .ag-n').textContent()) === '1', 'the frame says an agent left a note there');
  });

  await check('row names never run into the frames, at the opening size or with everything in view', async () => {
    const clash = () => page.evaluate(() => {
      const f = [...document.querySelectorAll('.cv-f')].map((e) => e.getBoundingClientRect());
      return [...document.querySelectorAll('.cv-l > *')].filter((l) => { const a = l.getBoundingClientRect(); return f.some((b) => a.left < b.right && a.right > b.left && a.top < b.bottom - 1 && a.bottom - 3 > b.top); }).length;
    });
    assert(await clash() === 0, 'opening size');
    await T('cv-zoom').click(); await sleep(100);
    assert(await clash() === 0, 'everything in view');
    const out = await page.evaluate(() => [...document.querySelectorAll('.cv-f')].filter((e) => { const r = e.getBoundingClientRect(); return r.right > innerWidth || r.bottom > innerHeight; }).length);
    assert(out === 0, `${out} frames out of view`);
    await T('cv-zoom').click(); await sleep(100);
  });

  await check('wheel pans; ⌘ or ctrl + wheel zooms at the pointer; the percentage goes back', async () => {
    const a = await box('f2-a-s01-draft');
    await page.mouse.move(a.x + 10, a.y + 10);
    await page.keyboard.down('Control'); await page.mouse.wheel(0, -60); await page.mouse.wheel(0, -60); await page.keyboard.up('Control'); await sleep(80);
    const c = await box('f2-a-s01-draft');
    assert(c.width > a.width * 1.5 && Math.abs((c.x + 10 * (c.width / a.width)) - (a.x + 10)) < 3, 'zoomed around the pointer');
    await page.mouse.wheel(60, 0); await sleep(80);
    const b = await box('f2-a-s01-draft');
    assert(Math.abs(c.x - b.x - 60) < 2 && Math.abs(c.width - b.width) < 1, `panned ${c.x - b.x}`);
    await T('cv-zoom').click(); await sleep(80);
    const d = await box('f2-a-s01-draft');
    assert(Math.abs(d.x - a.x) < 1 && Math.abs(d.width - a.width) < 1, 'back at the opening size');
  });

  await check('a frame opens in place; arrows walk the flow and compare directions; Esc goes back out', async () => {
    const was = await box('f2-a-s01-draft');
    await frame('f2-a-s01-start').click();
    await T('cv-bar').waitFor();
    assert(await barDir() === 'Alpha' && await barCur() === 'Start', 'the bar says where');
    await page.keyboard.press('ArrowRight');
    await waitFor(async () => await barCur() === 'Draft', 'next step');
    await page.keyboard.press('ArrowDown');
    await waitFor(async () => await barDir() === 'Beta' && await barCur() === 'Draft', 'the same step in the other direction');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Escape');
    await waitFor(async () => await T('cv-bar').count() === 0, 'out again');
    const now = await box('f2-a-s01-draft');
    assert(Math.abs(now.x - was.x) < 1 && Math.abs(now.width - was.width) < 1, 'where it was before');
  });

  await check('a note on a frame, right on the canvas', async () => {
    await frame('f2-a-s01-draft').click();
    await T('cv-bar').waitFor();
    const r = await box('f2-a-s01-draft');
    await page.keyboard.press('c');
    await page.mouse.click(r.x + r.width * 0.5, r.y + r.height * 0.5);
    await T('notecard').waitFor();
    await page.keyboard.type('Clear enough');
    await page.keyboard.press('Enter');
    await waitFor(() => fb().some((n) => n.text === 'Clear enough'), 'saved');
    const n = fb().find((x) => x.text === 'Clear enough');
    assert(n.about.frame === 'f2-a-s01-draft-desktop' && Math.abs(n.about.region.x - 0.5) < 0.02 && Math.abs(n.about.region.y - 0.5) < 0.02, JSON.stringify(n.about));
    await page.keyboard.press('Escape');
  });

  await check('Run from here starts the prototype at that moment, and Back lands on that frame', async () => {
    await page.keyboard.press('Enter');
    await T('proto').waitFor();
    await waitFor(async () => (await page.frameLocator('[data-testid=proto]').locator('h1').textContent()) === 'Alpha #s01-draft', 'started at the draft');
    await T('back').click();
    await T('cv-bar').waitFor();
    assert(await barCur() === 'Draft', 'the frame it ran from');
  });

  await check('in the prototype: the same scenario in another direction, or another scenario, in one step', async () => {
    await page.keyboard.press('Enter');
    await T('where-dir').click();
    await page.getByRole('menuitem', { name: 'Beta' }).click();
    await waitFor(async () => await T('card-dir').textContent() === 'Beta', 'Beta');
    assert((await T('where-scn').getAttribute('aria-label')).includes('Send the report'), 'on the same scenario');
    await T('where-scn').click();
    await T('scenario').getByRole('button', { name: /Come back later/ }).click();
    await waitFor(async () => (await page.frameLocator('[data-testid=proto]').locator('h1').textContent()) === 'Beta #s02-start', 'the other scenario');
    await T('where-dir').click();
    await T('to-across').click();
    assert(await T('across').isVisible(), 'side by side');
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    await waitFor(async () => await T('canvas').isVisible() && await T('card').count() === 0, 'canvas');
  });

  await check('rows by direction, and the grid when wanted; both remembered where it matters', async () => {
    if (await T('cv-bar').count()) await page.keyboard.press('Escape');
    await T('display').click(); await T('way-by-dir').click(); await sleep(100);
    const [a, b] = [await box('f2-a-s01-start'), await box('f2-a-s02-start')];
    assert(Math.abs(a.x - b.x) < 1 && b.y > a.y, 'one direction\'s scenarios together');
    await T('way-grid').click();
    assert(await page.locator('.grid .tile').count() === 4, 'the grid');
    await page.reload();
    await page.locator('.grid .tile').first().waitFor();
    await T('display').click(); await T('way-by-dir').click();
    await T('canvas').waitFor();
  });

  await check('agree with an agent from its list, and it is recorded as an answer to that note', async () => {
    await T('way-by-scn').click(); await page.keyboard.press('Escape');
    await sleep(100);
    await frame('f2-a-s01-draft').click();
    await T('cv-run').click();
    await T('card-agents').click();
    await T('agent-note').first().hover();
    await waitFor(async () => await T('agent-pin').count() >= 1, 'its number on the design');
    await T('agent-agree').first().click();
    await waitFor(() => fb().some((n) => n.about.agent_note?.response === 'agree'), 'saved');
  });

  // Pictures that change file while the canvas moves, or a canvas drawn as one big layer, show black for a moment.
  await check('nothing blinks: moving in and out keeps every picture, and a prototype has its picture until it is there', async () => {
    await page.goto(BASE); await page.getByTestId('canvas').waitFor(); await sleep(600);
    await page.evaluate(() => {
      window.changed = [];
      new MutationObserver((list) => { for (const m of list) if (!m.target.matches('.fimg-full')) window.changed.push(`${m.attributeName} of ${m.target.className}`); })
        .observe(document.querySelector('.cv-w'), { subtree: true, attributes: true, attributeFilter: ['src'] });
    });
    await page.locator('[data-frame="f2-a-s01-draft-desktop"]').click(); await page.getByTestId('cv-run').waitFor(); await sleep(700);
    assert(await page.locator('.fimg-full').count() <= 1, 'only the open one is shown at full size');
    assert(await page.evaluate(() => getComputedStyle(document.querySelector('.cv-w')).willChange) === 'auto', 'the canvas is not one big layer');
    await page.keyboard.press('Escape'); await sleep(700);
    const changed = await page.evaluate(() => window.changed); assert(!changed.length, `pictures changed: ${changed.join(', ')}`);
    await page.route('**/f2-a/app/index.html*', async (r) => { await sleep(500); await r.continue(); });
    await page.locator('[data-frame="f2-a-s01-draft-desktop"]').click(); await page.getByTestId('cv-run').click();
    await page.locator('.until:not([data-gone]) img').waitFor({ timeout: 400 });
    await page.locator('.until[data-gone]').waitFor({ state: 'attached' });
    await page.unrouteAll({ behavior: 'wait' });
  });

  await check('no page errors', async () => assert(!errors.length, errors.join(' | ')));
} finally {
  server.kill();
  await browser.close();
  rmSync(lab, { recursive: true, force: true });
}
console.log(results.join('\n'));
console.log(failed ? `\n${failed} failed` : `\nall ${results.length} passed`);
process.exit(failed ? 1 : 0);
