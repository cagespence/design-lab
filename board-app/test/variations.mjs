// End-to-end Playwright test of:
//   1. Standalone HTML/CSS rendering at F0 sketches & F1 storyboards (crisp zoom, real DOM element picking)
//   2. Declarative zero-JS variation slots at F1 with global persistence across frames and [ / ] flipping
//   3. Live F2 prototype in-gate variations micro-round (mark Variations -> Request variations ->
//      jobs.mjs variations -> capture.mjs -> gate.mjs refresh -> live SSE reload with zero page refresh!)
//   4. Smart edge pill placement, live click-through inside variants, global persistence across scenarios,
//      variant-scoped comment marks, NotesPanel replay, and Voice (Talk) targeting active variants.
//
//   node board-app/test/variations.mjs
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '../..');
const ENGINE = join(REPO, 'plugins/design-lab-v2/engine');
const SERVER = join(ENGINE, 'template/tools/board.mjs');
const PORT = 4600 + Math.floor(Math.random() * 300);
const BASE = `http://127.0.0.1:${PORT}`;
const PW_FROM = join(REPO, 'board-app/package.json');

const results = [];
let failed = 0;
async function check(name, fn) {
  try { await fn(); results.push(`ok   ${name}`); }
  catch (e) { failed++; results.push(`FAIL ${name}\n     ${String(e.message).split('\n')[0]}`); }
}
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms = 6000, what = 'condition') {
  const end = Date.now() + ms;
  for (;;) { try { if (await fn()) return; } catch { /* retry */ } if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await sleep(50); }
}

const W = (lab, relPath, value) => {
  const p = join(lab, relPath);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n');
};
const R = (lab, relPath) => JSON.parse(readFileSync(join(lab, relPath), 'utf8'));
const runTool = (lab, tool, ...args) => execFileSync(process.execPath, [join(lab, 'tools', tool), ...args], {
  cwd: lab,
  env: { ...process.env, PLAYWRIGHT_FROM: PW_FROM },
  encoding: 'utf8',
});

function makeLab() {
  const lab = mkdtempSync(join(tmpdir(), 'design-lab-variations-'));
  execFileSync(process.execPath, [join(ENGINE, 'bin/lab.mjs'), 'init', lab, '--name', 'Var Lab', '--no-git']);

  // Minimal scenarios in brief so gate.mjs refresh knows titles.
  W(lab, 'brief/people-and-scenarios.md', `# Var Lab\n\n## Scenarios\n\n| # | Person | Entry | Goal | Success |\n|---|---|---|---|---|\n| 1 | Dario | Inbox | Clear Monday queue | Approved |\n| 2 | Dario | Review | Inspect flagged item | Resolved |\n`);

  // ---- F0 standalone HTML sketch ----
  W(lab, 'stages/F0/f0-01-inbox/styles.css', '*{box-sizing:border-box}html,body{margin:0;background:#fff;color:#111;font:16px system-ui}header{display:flex;justify-content:space-between;padding:16px 24px;border-bottom:1px solid #ddd}main{padding:24px}');
  W(lab, 'stages/F0/f0-01-inbox/frames/f0-01-inbox-desktop.html', `<!doctype html>
<html lang="en" data-frame="f0-01-inbox-desktop" data-viewport="desktop" data-caption="Inbox sketch">
<head><meta charset="utf-8"><link rel="stylesheet" href="../styles.css"></head>
<body><header><h1>Approval Sketch</h1><button id="sketch-cta">Approve all</button></header><main><p>Pending expenses</p></main></body>
</html>`);
  W(lab, 'stages/F0/f0-01-inbox/meta.json', { id: 'f0-01-inbox', name: 'Approval Sketch', one_liner: 'Grayscale live HTML sketch' });
  runTool(lab, 'capture.mjs', 'frames', 'stages/F0/f0-01-inbox');
  const f0Man = R(lab, 'stages/F0/f0-01-inbox/captures/manifest.json')[0];
  W(lab, 'board/gates/gate-1/gate.json', {
    gate_id: 'gate-1', lab_name: 'Var Lab', stage: 'F0', status: 'closed', published_at: '2026-12-17T08:00:00Z',
    title: 'Sketches', items: [{
      kind: 'direction', id: 'f0-01-inbox', dir: 'stages/F0/f0-01-inbox', name: 'Approval Sketch', one_liner: 'Live HTML sketch',
      recommended: true,
      sketch: { src: f0Man.file, html: f0Man.source, width: f0Man.width, height: f0Man.height, viewport: 'desktop', caption: f0Man.caption },
      images: [{ src: f0Man.file, html: f0Man.source, width: f0Man.width, height: f0Man.height, viewport: 'desktop', caption: f0Man.caption }],
    }],
  });

  // ---- F1 standalone HTML storyboard frames with declarative zero-JS variation slot (global) ----
  W(lab, 'stages/F1/f1-01-inbox/styles.css', '*{box-sizing:border-box}html,body{margin:0;background:#fff;color:#111;font:16px system-ui}[hidden]{display:none!important}header{display:flex;align-items:center;justify-content:space-between;padding:12px 24px;border-bottom:1px solid #ccc;background:#f7f7f7}main{padding:24px}');
  const f1Header = `
    <div data-var-slot="header" data-var-slot-label="Header bar" data-var-scope="global" data-var-note="n99">
      <div data-var-opt="original" data-var-label="Original"><header data-h="orig"><strong>Approvals (Original)</strong><button>Approve</button></header></div>
      <div data-var-opt="compact" data-var-label="Compact single row" hidden><header data-h="compact"><strong>Compact Bar</strong><button>Approve</button></header></div>
      <div data-var-opt="split" data-var-label="Split with search" hidden><header data-h="split"><strong>Split Header</strong><input aria-label="Search" placeholder="Search"><button>Approve</button></header></div>
      <div data-var-opt="tabs" data-var-label="Two-tier tabs" hidden><header data-h="tabs"><strong>Tabbed Header</strong><nav><button>Waiting</button><button>Done</button></nav></header></div>
    </div>`;
  W(lab, 'stages/F1/f1-01-inbox/frames/f1-01-inbox-s01-1.html', `<!doctype html><html data-frame="f1-01-inbox-s01-1" data-viewport="desktop" data-caption="Step 1: Queue"><head><link rel="stylesheet" href="../styles.css"></head><body>${f1Header}<main><h2>Queue step 1</h2></main></body></html>`);
  W(lab, 'stages/F1/f1-01-inbox/frames/f1-01-inbox-s01-2.html', `<!doctype html><html data-frame="f1-01-inbox-s01-2" data-viewport="desktop" data-caption="Step 2: Detail"><head><link rel="stylesheet" href="../styles.css"></head><body>${f1Header}<main><h2>Detail step 2</h2></main></body></html>`);
  W(lab, 'stages/F1/f1-01-inbox/meta.json', { id: 'f1-01-inbox', name: 'Approval Storyboard', one_liner: 'Standalone F1 frames', key_frames: ['f1-01-inbox-s01-1'] });
  runTool(lab, 'capture.mjs', 'frames', 'stages/F1/f1-01-inbox');
  const f1Man = R(lab, 'stages/F1/f1-01-inbox/captures/manifest.json');
  const f1Slots = R(lab, 'stages/F1/f1-01-inbox/captures/slots.json');
  W(lab, 'board/gates/gate-2/gate.json', {
    gate_id: 'gate-2', lab_name: 'Var Lab', stage: 'F1', status: 'closed', published_at: '2026-12-17T09:00:00Z',
    title: 'Storyboards', revision: 1, fulfilled_notes: ['n99'],
    scenarios: [{ id: 's01', person: 'Dario', goal: 'Clear Monday queue' }],
    items: [{
      kind: 'direction', id: 'f1-01-inbox', dir: 'stages/F1/f1-01-inbox', name: 'Approval Storyboard', one_liner: 'Standalone F1 frames',
      recommended: true, slots: f1Slots,
      images: f1Man.map((m, i) => ({ src: m.file, caption: m.caption, start: i })),
      frames: f1Man.map((m, i) => ({ id: m.id, src: m.file, html: m.source, width: m.width, height: m.height, viewport: m.viewport, caption: m.caption, group: 'Scenario 1: Clear Monday queue', scenario: 's01', step: i + 1, key: i === 0 })),
    }],
  });

  // ---- F2 live prototype (initially WITHOUT variation slots — we add them mid-gate!) ----
  W(lab, 'stages/F2/f2-inbox/app/index.html', `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="app.css"></head><body><div id="app"></div><script src="app.js"></script></body></html>`);
  W(lab, 'stages/F2/f2-inbox/app/app.css', '*{box-sizing:border-box}html,body{margin:0;font:15px system-ui;background:#fff;color:#111}header{display:flex;align-items:center;justify-content:space-between;padding:14px 20px;background:#f4f4f6;border-bottom:1px solid #ddd}main{padding:24px}button{padding:6px 12px;border:1px solid #999;background:#fff;color:#111;cursor:pointer}.pill{background:#eef;border-color:#99c;border-radius:999px}');
  W(lab, 'stages/F2/f2-inbox/app/app.js', `
    let clicks = 0;
    function render() {
      const h = location.hash || '#s01-monday';
      document.getElementById('app').innerHTML =
        '<header id="top-header"><strong class="brand">Approvals</strong><button id="hdr-act">Refresh (' + clicks + ')</button></header>'
        + '<main><h2 id="scn-title">' + (h.includes('s02') ? 'Flagged Review' : 'Monday Queue') + '</h2><p>Items waiting</p></main>';
      document.getElementById('hdr-act').onclick = () => { clicks++; render(); };
    }
    window.gateScreen = () => (location.hash || '#s01-monday');
    window.gateApplyScreen = (s) => { if (s) location.hash = s; render(); };
    addEventListener('hashchange', render);
    render();
  `);
  W(lab, 'stages/F2/f2-inbox/states.json', [
    { id: 'f2-inbox-s01-monday', hash: '#s01-monday', viewport: 'desktop', caption: 'Monday queue' },
    { id: 'f2-inbox-s02-review', hash: '#s02-review', viewport: 'desktop', caption: 'Flagged review' },
  ]);
  W(lab, 'stages/F2/f2-inbox/meta.json', { id: 'f2-inbox', name: 'Approval inbox', one_liner: 'Live F2 prototype', key_states: ['f2-inbox-s01-monday'] });
  runTool(lab, 'capture.mjs', 'states', 'stages/F2/f2-inbox');
  const f2Man = R(lab, 'stages/F2/f2-inbox/captures/manifest.json');
  W(lab, 'board/gates/gate-3/gate.json', {
    gate_id: 'gate-3', lab_name: 'Var Lab', stage: 'F2', status: 'live', revision: 1, fulfilled_notes: [],
    published_at: '2026-12-17T10:00:00Z', title: 'Prototypes',
    scenarios: [
      { id: 's01', person: 'Dario', goal: 'Clear Monday queue' },
      { id: 's02', person: 'Dario', goal: 'Inspect flagged item' },
    ],
    items: [{
      kind: 'direction', id: 'f2-inbox', dir: 'stages/F2/f2-inbox', name: 'Approval inbox', one_liner: 'Live F2 prototype',
      recommended: true, slots: [],
      prototype: 'stages/F2/f2-inbox/app/index.html',
      prototype_starts: [
        { hash: '#s01-monday', caption: 'Monday queue', scenario: 's01' },
        { hash: '#s02-review', caption: 'Flagged review', scenario: 's02' },
      ],
      images: f2Man.map((m, i) => ({ src: m.file, caption: m.caption, start: i })),
      frames: f2Man.map((m, i) => ({ id: m.id, src: m.file, viewport: m.viewport, caption: m.caption, group: i === 0 ? 'Scenario 1: Clear Monday queue' : 'Scenario 2: Inspect flagged item', scenario: i === 0 ? 's01' : 's02', step: 1, key: i === 0 })),
    }],
  });

  return lab;
}

const lab = makeLab();
let server = null;
const browser = await chromium.launch();
const errors = [];

try {
  server = spawn(process.execPath, [SERVER, '--lab', lab, '--port', String(PORT)], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, DESIGN_LAB_VOICE_MOCK: '1' },
  });
  const line = await new Promise((ok, fail) => {
    server.stdout.once('data', (d) => ok(String(d).trim()));
    server.once('exit', (c) => fail(new Error(`server exited ${c}`)));
  });
  assert(line === `${BASE}/`, `server printed ${line}`);

  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });

  await ctx.addInitScript(() => { try { localStorage.setItem('gate-board:home', 'grid'); } catch { /* frames */ } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${page.url()}: ${e.message}`));

  // ---- 1. F0 Sketch renders as real HTML/CSS (crisp zoom, real DOM element picking, no Request variations) ----
  await check('F0 sketch renders as real HTML/CSS iframe with DOM element picking and crisp zoom', async () => {
    // Temporarily open gate-1 as live so we can test commenting on F0 HTML too.
    const g1 = R(lab, 'board/gates/gate-1/gate.json');
    const g3 = R(lab, 'board/gates/gate-3/gate.json');
    W(lab, 'board/gates/gate-1/gate.json', { ...g1, status: 'live' });
    W(lab, 'board/gates/gate-3/gate.json', { ...g3, status: 'closed' });

    await page.goto(`${BASE}/?gate=gate-1`);
    await page.locator('.tile .th').first().click();
    await page.getByTestId('frame-html').waitFor();
    const heading = await page.frameLocator('[data-testid=frame-html]').locator('h1').textContent();
    assert(heading === 'Approval Sketch', `expected live HTML heading, got ${heading}`);

    // Zoom to 200% keeps real HTML iframe (scaled via CSS transform).
    await page.getByRole('button', { name: /Zoom in/ }).click();
    await page.getByRole('button', { name: /Zoom in/ }).click();
    assert((await page.getByTestId('zoom').textContent()) === '200%', 'zoomed to 200%');
    await page.getByRole('button', { name: /Zoom out/ }).click();
    await page.getByRole('button', { name: /Zoom out/ }).click();

    // Comment mode picks real DOM button inside F0 HTML sketch.
    await page.getByTestId('comment').click();
    const btnBox = await page.getByTestId('frame-html').evaluate((f) => {
      const fr = f.getBoundingClientRect();
      const s = fr.width / (f.contentWindow.innerWidth || fr.width);
      const r = f.contentDocument.querySelector('#sketch-cta').getBoundingClientRect();
      return { x: fr.left + (r.left + r.width / 2) * s, y: fr.top + (r.top + r.height / 2) * s };
    });
    await page.mouse.click(btnBox.x, btnBox.y);
    await page.getByTestId('notecard').waitFor();
    const elLabel = await page.locator('.nc-t').textContent();
    assert(/Approve all/.test(elLabel), `picked real button in F0 HTML: ${elLabel}`);
    await page.getByTestId('notecard').locator('[data-k=variations]').click();
    await page.keyboard.press('Enter');
    await sleep(300);
    // F0 sketches intentionally do not show Request variations button.
    assert(await page.getByTestId('request-variations').count() === 0, 'no Request variations button on F0 sketches');

    // Restore gate-1 closed and gate-3 live.
    W(lab, 'board/gates/gate-1/gate.json', { ...g1, status: 'closed' });
    W(lab, 'board/gates/gate-3/gate.json', { ...g3, status: 'live' });
  });

  // ---- 2. F1 standalone HTML storyboards + declarative zero-JS variation slots + global persistence ----
  const pickOption = async (id) => { await page.getByTestId('slot-label').click(); await page.locator(`[data-testid=slot-list] [data-opt="${id}"]`).click(); await page.keyboard.press('Escape'); };
  await check('F1 standalone HTML frames flip declarative variation slots via pill & [ / ] and persist globally across frames', async () => {
    await page.goto(`${BASE}/?gate=gate-2`);
    await page.locator('.tile .th').first().click();
    await page.getByTestId('frame-html').waitFor();
    await page.getByTestId('slot').waitFor();

    const readHeader = () => page.frameLocator('[data-testid=frame-html]').locator('[data-var-opt]:not([hidden]) header').getAttribute('data-h');
    assert((await readHeader()) === 'orig', 'starts on Original');
    assert((await page.getByTestId('slot').getAttribute('data-variant')) === 'original', 'the first option shows');

    // In the bar under the design, no hovering: a list with every option -> Compact single row.
    assert((await page.getByTestId('slot-label').getAttribute('aria-label')).includes('Original'), 'the option is named');
    await pickOption('compact');
    await waitFor(async () => (await readHeader()) === 'compact', 2000, 'F1 flipped to compact');
    assert((await page.getByTestId('slot-label').getAttribute('aria-label')).includes('Compact single row'), 'pill updated to 2/4 Compact single row');

    // Keyboard ] flips forward to 3/4 Split with search; [ flips back to 2/4.
    await page.keyboard.press(']');
    await waitFor(async () => (await readHeader()) === 'split', 2000, '] flips to split');
    await page.keyboard.press('[');
    await waitFor(async () => (await readHeader()) === 'compact', 2000, '[ flips back to compact');

    // Step to Frame 2 in the same direction -> global slot automatically persists on 2/4 Compact!
    await page.getByTestId('next').click();
    await waitFor(async () => {
      const h2 = await page.frameLocator('[data-testid=frame-html]').locator('h2').textContent();
      return /Detail step 2/.test(h2 ?? '');
    }, 3000, 'stepped to F1 frame 2');
    await waitFor(async () => (await readHeader()) === 'compact', 3000, 'global slot persisted on F1 frame 2');
  });

  // ---- 3. Full in-gate Variations micro-round on live F2 prototype via SSE ----
  await check('In-gate micro-round: mark Variations -> Request variations -> SSE live refresh -> flip, persist globally, comment & voice', async () => {
    await page.goto(`${BASE}/`);
    await page.locator('.tile .th').first().click();
    await page.getByTestId('proto').waitFor();
    await page.frameLocator('[data-testid=proto]').locator('#top-header').waitFor();
    assert(await page.getByTestId('slot').count() === 0, 'initially no variation slots');

    // Mark the header bar with Variations intention in Comment mode.
    await page.getByTestId('comment').click();
    const hdrBox = await page.getByTestId('proto').evaluate((f) => {
      const fr = f.getBoundingClientRect();
      const r = f.contentDocument.querySelector('#top-header').getBoundingClientRect();
      return { x: fr.left + r.left + 80, y: fr.top + r.top + r.height / 2 };
    });
    await page.mouse.click(hdrBox.x, hdrBox.y);
    await page.getByTestId('notecard').waitFor();
    await page.getByTestId('notecard').locator('[data-k=variations]').click();
    await page.keyboard.type('Show me 3 cleaner header layouts');
    await page.keyboard.press('Enter');
    await page.getByTestId('comment').click(); // exit comment mode

    // Request variations button appears right inside the open card bar!
    await page.getByTestId('card-request-variations').waitFor();
    assert((await page.getByTestId('card-request-variations').textContent()).includes('1'), 'shows 1 pending variation');
    await page.getByTestId('card-request-variations').click();

    // Status immediately switches to requested, and disk file stages/gates/gate-3.variations.json exists.
    await page.getByTestId('card-variations-status').waitFor();
    await waitFor(() => existsSync(join(lab, 'stages/gates/gate-3.variations.json')), 3000, 'variations.json written');
    assert(R(lab, 'stages/gates/gate-3.variations.json').status === 'requested', 'variations status is requested');

    // Orchestrator runs jobs.mjs variations while the board stays open -> SSE updates UI to "Building variations…"!
    runTool(lab, 'jobs.mjs', 'variations', 'F2', 'gate-3');
    await waitFor(async () => /Building variations/.test((await page.getByTestId('card-variations-status').textContent()) ?? ''), 4000, 'SSE updated to Building variations');

    // Builder writes 3 new variants + original with window.gateSlots / window.gateSetSlot and runs capture + gate refresh.
    W(lab, 'stages/F2/f2-inbox/app/app.js', `
      let clicks = 0;
      const SLOTS = { header: 'original' };
      const HEADER_OPTS = [
        { id: 'original', label: 'Original', html: () => '<header id="top-header" data-var-slot="header"><strong class="brand">Approvals</strong><button id="hdr-act">Refresh (' + clicks + ')</button></header>' },
        { id: 'compact', label: 'Compact bar', html: () => '<header id="top-header" data-var-slot="header" style="padding:8px 16px"><strong class="brand">Approvals · Compact</strong><button id="hdr-act">Refresh (' + clicks + ')</button></header>' },
        { id: 'split', label: 'Split with search', html: () => '<header id="top-header" data-var-slot="header"><strong class="brand">Approvals</strong><input id="hdr-search" aria-label="Search" placeholder="Filter queue"><button id="hdr-act" class="pill">Filter pill (' + clicks + ')</button></header>' },
        { id: 'tabs', label: 'Two-tier tabs', html: () => '<header id="top-header" data-var-slot="header" style="flex-direction:column;align-items:stretch;gap:8px"><div><strong class="brand">Approvals</strong></div><div><button id="hdr-act">Waiting (' + clicks + ')</button></div></header>' },
      ];
      function render() {
        const h = location.hash || '#s01-monday';
        const opt = HEADER_OPTS.find((o) => o.id === SLOTS.header) || HEADER_OPTS[0];
        document.getElementById('app').innerHTML = opt.html()
          + '<main><h2 id="scn-title">' + (h.includes('s02') ? 'Flagged Review' : 'Monday Queue') + '</h2><p>Items waiting</p></main>';
        const b = document.getElementById('hdr-act');
        if (b) b.onclick = () => { clicks++; render(); };
      }
      window.gateSlots = () => [{
        id: 'header', label: 'Header bar', scope: 'global', from_note: 'n1', active: SLOTS.header,
        options: HEADER_OPTS.map(({ id, label }) => ({ id, label })),
      }];
      window.gateSetSlot = (id, opt) => {
        if (id === 'header' && HEADER_OPTS.some((o) => o.id === opt)) { SLOTS.header = opt; render(); }
      };
      window.gateScreen = () => (location.hash || '#s01-monday') + (SLOTS.header !== 'original' ? ';slot:header=' + SLOTS.header : '');
      window.gateApplyScreen = (s) => {
        const [hash, rest] = String(s || '').split(';');
        if (hash) location.hash = hash;
        const m = /slot:header=([a-z0-9-]+)/.exec(rest || '');
        if (m) SLOTS.header = m[1];
        render();
      };
      addEventListener('hashchange', render);
      render();
    `);
    runTool(lab, 'capture.mjs', 'states', 'stages/F2/f2-inbox');
    runTool(lab, 'gate.mjs', 'refresh', 'gate-3');

    // Live SSE refresh delivers the new variation slot WITHOUT reloading the page!
    await page.getByTestId('slot').waitFor({ timeout: 5000 });
    assert(await page.getByTestId('card-variations-status').count() === 0, 'building pill cleared on refresh');
    assert(await page.getByTestId('box').count() === 0, 'fulfilled n1 request box stepped aside so the new slot stays clean');

    // The variations sit in the bar under the design, never over it.
    const [barRect, protoRect] = await Promise.all([page.getByTestId('slots-dock').boundingBox(), page.getByTestId('proto').boundingBox()]);
    assert(barRect.y >= protoRect.y + protoRect.height - 1, `bar below the design (bar.y=${barRect.y}, design ends ${protoRect.y + protoRect.height})`);

    // Flip to 2/4 Compact bar and verify live interaction INSIDE the header still works!
    await pickOption('compact');
    await waitFor(async () => /Compact/.test((await page.frameLocator('[data-testid=proto]').locator('.brand').textContent()) ?? ''), 2000, 'flipped to Compact bar');
    await page.frameLocator('[data-testid=proto]').locator('#hdr-act').click();
    await waitFor(async () => /Refresh \(1\)/.test((await page.frameLocator('[data-testid=proto]').locator('#hdr-act').textContent()) ?? ''), 2000, 'button inside variant stayed live and clickable');

    // Switch to Scenario 2 -> global persistence keeps 2/4 Compact bar!
    await page.getByTestId('next').click();
    await waitFor(async () => /Flagged Review/.test((await page.frameLocator('[data-testid=proto]').locator('#scn-title').textContent()) ?? ''), 3000, 'moved to scenario 2');
    await waitFor(async () => /Compact/.test((await page.frameLocator('[data-testid=proto]').locator('.brand').textContent()) ?? ''), 3000, 'global header slot persisted on scenario 2');

    // Flip to 3/4 Split with search WHILE IN COMMENT MODE, click the filter pill inside 3/4, leave a note!
    await page.getByTestId('comment').click();
    await pickOption('split');
    await waitFor(async () => await page.frameLocator('[data-testid=proto]').locator('#hdr-search').count() === 1, 2000, 'flipped to 3/4 Split with search while in comment mode');

    const pillBtn = await page.getByTestId('proto').evaluate((f) => {
      const fr = f.getBoundingClientRect();
      const r = f.contentDocument.querySelector('#hdr-act').getBoundingClientRect();
      return { x: fr.left + r.left + r.width / 2, y: fr.top + r.top + r.height / 2 };
    });
    await page.mouse.click(pillBtn.x, pillBtn.y);
    await page.getByTestId('notecard').waitFor();
    const [cardTitle, cardOn] = [await page.locator('.nc-t').textContent(), await page.getByTestId('note-element').textContent()];
    assert(/Filter pill/.test(cardTitle ?? '') && /Header bar · Split with search/.test(cardOn ?? ''), `the note names the element, then the option it's in: ${cardTitle} / ${cardOn}`);
    await page.keyboard.type('Love this filter pill, combine with 2 compact height');
    await page.keyboard.press('Enter');
    await page.getByTestId('comment').click(); // exit comment mode

    // Wait for debounced save to disk and verify feedback.json has variant metadata + passive variants map.
    await waitFor(() => {
      const fb = existsSync(join(lab, 'stages/gates/gate-3.feedback.json')) ? R(lab, 'stages/gates/gate-3.feedback.json') : null;
      return fb?.notes?.some((n) => n.about?.slot === 'header' && n.about?.variant === 'split') && fb?.variants?.['f2-inbox']?.header === 'split';
    }, 4000, 'variant note and active_variants saved to feedback.json');

    // Flip back to 1/4 Original -> note pin from 3/4 hides cleanly (variant-scoped marksOn)!
    await page.keyboard.press(']'); // 4/4 tabs
    await page.keyboard.press(']'); // 1/4 original
    await waitFor(async () => (await page.getByTestId('slot').getAttribute('data-variant')) === 'original', 2000, 'cycled back to original');
    assert(await page.getByTestId('pin').count() === 0, 'variant 3/4 pin hidden when viewing 1/4 Original');

    // Open NotesPanel -> verify n1 shows "Variations ready" badge, and clicking n2 jumps back to 3/4 Split with search!
    await page.getByTestId('card-count').click();
    await page.getByTestId('var-ready-badge').waitFor();
    await page.locator('[data-testid=note]').nth(1).locator('button.lnk').first().click();
    await waitFor(async () => (await page.getByTestId('slot').getAttribute('data-variant')) === 'split', 3000, 'clicking variant note restored 3/4 Split with search');
    await waitFor(async () => (await page.getByTestId('pin').count()) === 1, 2000, 'variant 3/4 pin reappeared');

    // A note on one option, then one on all of them, from the bar.
    const saved = (re) => waitFor(() => R(lab, 'stages/gates/gate-3.feedback.json').notes.some((n) => re.test(n.text)), 4000, `saved ${re}`);
    const noted = (re) => R(lab, 'stages/gates/gate-3.feedback.json').notes.find((n) => re.test(n.text)).about;
    await page.getByTestId('slot-label').click(); await page.getByTestId('slot-row-note').click();
    await page.getByTestId('notecard').waitFor();
    await page.keyboard.type('Best of the four');
    await page.keyboard.press('Enter');
    await saved(/Best of the four/);
    assert(noted(/Best of the four/).slot === 'header' && noted(/Best of the four/).variant === 'split', `on this option: ${JSON.stringify(noted(/Best of the four/))}`);
    await page.getByTestId('slot-label').click(); await page.getByTestId('slot-row-note').click();
    await page.locator('[data-testid=notecard] [data-scope=all]').click();
    await page.getByTestId('note-text').fill('None of these feel calm');
    await page.keyboard.press('Enter');
    await saved(/None of these/);
    assert(noted(/None of these/).slot === 'header' && noted(/None of these/).slot_scope === 'all' && !noted(/None of these/).variant, `on all of them: ${JSON.stringify(noted(/None of these/))}`);

    // Speaking into an option's note puts the words on that option.
    await page.getByTestId('card-talk').click();
    await page.getByTestId('voice-pill').waitFor();
    const began = Date.now();
    await sleep(200);
    await page.getByTestId('slot-label').click(); await page.getByTestId('slot-row-note').click();
    await page.getByTestId('notecard').waitFor();
    await sleep(200);
    const inject = (ev) => fetch(`${BASE}/api/gates/gate-3/voice/mock`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(ev) });
    const at = (Date.now() - began) / 1000;
    await inject({ type: 'speech_start', t: at });
    await inject({ type: 'speech_end', id: 1, start: at, end: at + 0.5 });
    await inject({ type: 'line', id: 1, start: at, end: at + 0.5, text: 'Keep this inline search from split' });
    await waitFor(async () => /inline search/.test(await page.getByTestId('note-text').inputValue()), 3000, 'dictated into the note');
    await page.getByTestId('note-save').click();
    await saved(/inline search/);
    assert(noted(/inline search/).slot === 'header' && noted(/inline search/).variant === 'split', 'voice note on the option');
    await page.getByTestId('card-talk').click();
  });

  await check('no uncaught page errors across the entire flow', async () => {
    assert(errors.length === 0, errors.join(' | '));
  });
} finally {
  await browser.close().catch(() => {});
  if (server) {
    const s = server; server = null;
    await new Promise((r) => { s.once('exit', r); s.kill(); });
  }
  rmSync(lab, { recursive: true, force: true });
}

for (const r of results) console.log(r);
console.log(`\n${results.length - failed} passed, ${failed} failed.`);
process.exit(failed ? 1 : 0);
