// Comprehensive self-contained Playwright tests for design-lab-v2 board-app features & fixes:
//   1. Multi-frame visual / Probes sketches (light desktop + phone + dark ordering, Strip + keyboard stepping)
//   2. F0 clusters, multi-standout badges (unranked), PartCrop (no stray ", step 1" + src fallback),
//      InfoPopover (bet/tradeoff, all 5 critic points with issue + suggestion, audit pass+gaps, markdown thesis),
//      GateInfo openAxes, "Open questions" heading, and malformed question ID sanitization (HTTP 200)
//   3. harden gate-2b NOT misclassified as Combine, #edge-* live starts, #s02_review underscore start,
//      Edge cases + Dark mode scenario grouping, single-direction hiding Across, summary/topProblems/stance
//   4. LiveStage data-profile switcher ({ id, label } normalization, malformed drop, missing setter guard,
//      persistence across scenario stepping / mode toggle / SSE rev refresh, goNote gateApplyScreen sync,
//      Start menu clearing stale screens[k], :focus-visible outline) and SSE gate-close immediate readOnly.
//   5. Round 2 regressions: prototype WITHOUT window.gateDataProfile replaying typical note from stress
//      (restoring typical, pill aria-pressed, and note pin visible), step/open/close clearing stale screens[k],
//      clustered sketch visual order matching Prev/Next & N of M, sketch Strip/onLabel preferring label over caption,
//      and stepping backward into multi-frame frames-only Dark mode while mode === 'proto' landing on last frame.
//
//   node board-app/test/v2.mjs
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '../..');
const ENGINE = join(REPO, 'plugins/design-lab-v2/engine');
const SERVER = join(ENGINE, 'template/tools/board.mjs');
const PORT = 4900 + Math.floor(Math.random() * 300);
const BASE = `http://127.0.0.1:${PORT}`;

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
  for (;;) {
    try { if (await fn()) return; } catch { /* retry */ }
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(50);
  }
}

// Valid 16x10 PNGs so static frames and crops load cleanly.
const PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000100000000a0802000000370671310000001349444154789c63c8c9c907041805a360148c0200698002857b4bc6460000000049454e44ae426082',
  'hex',
);

const W = (lab, relPath, value) => {
  const p = join(lab, relPath);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, Buffer.isBuffer(value) ? value : (typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n'));
};
const R = (lab, relPath) => JSON.parse(readFileSync(join(lab, relPath), 'utf8'));

function makeV2Lab() {
  const lab = mkdtempSync(join(tmpdir(), 'design-lab-v2-board-'));
  W(lab, 'lab.json', { name: 'V2 Lab' });
  mkdirSync(join(lab, 'stages/gates'), { recursive: true });

  // Shared dummy PNGs for frames.
  for (const rel of [
    'stages/visual/v1-calm/captures/v1-desktop.png',
    'stages/visual/v1-calm/captures/v1-phone.png',
    'stages/visual/v1-calm/captures/v1-dark.png',
    'stages/visual/v2-sharp/captures/v2-desktop.png',
    'stages/F0/f0-a/captures/a.png',
    'stages/F0/f0-b/captures/b.png',
    'stages/F0/f0-c/captures/c.png',
    'stages/F0/f0-a/captures/fallback-part.png',
    'stages/harden/h1/captures/s01.png',
    'stages/harden/h1/captures/s02.png',
    'stages/harden/h1/captures/edge.png',
    'stages/harden/h1/captures/dark.png',
    'stages/F3/r2-a/captures/s01.png',
    'stages/F3/r2-a/captures/s02.png',
    'stages/F3/r2-a/captures/dark-1.png',
    'stages/F3/r2-a/captures/dark-2.png',
    'stages/F3/r2-b/captures/s01.png',
  ]) W(lab, rel, PNG);

  // ---- Gate 0: visual multi-frame sketch gate ----
  W(lab, 'board/gates/gate-visual/gate.json', {
    gate_id: 'gate-visual',
    lab_name: 'V2 Lab',
    stage: 'visual',
    status: 'closed',
    published_at: '2026-12-18T08:00:00Z',
    title: 'Visual directions',
    ask: 'Pick the visual language.',
    items: [
      {
        kind: 'direction',
        id: 'v1-calm',
        name: 'Calm Editorial',
        one_liner: 'Warm neutral surfaces and crisp hairline rules',
        recommended: true,
        sketch: { src: 'stages/visual/v1-calm/captures/v1-desktop.png', label: 'Desktop', theme: 'light' },
        images: [
          { id: 'desktop', src: 'stages/visual/v1-calm/captures/v1-desktop.png', label: 'Desktop', caption: 'Desktop view', theme: 'light', viewport: 'desktop', width: 1440, height: 900 },
          { id: 'phone', src: 'stages/visual/v1-calm/captures/v1-phone.png', label: 'Phone', caption: 'Phone view', theme: 'light', viewport: 'phone', width: 390, height: 844 },
          { id: 'dark', src: 'stages/visual/v1-calm/captures/v1-dark.png', label: 'Dark preview', caption: 'Preview', theme: 'dark', viewport: 'desktop', width: 1440, height: 900 },
        ],
      },
      {
        kind: 'direction',
        id: 'v2-sharp',
        name: 'Sharp Utility',
        one_liner: 'High-contrast monochrome workspace',
        sketch: { src: 'stages/visual/v2-sharp/captures/v2-desktop.png', caption: 'Desktop' },
        images: [{ id: 'desktop', src: 'stages/visual/v2-sharp/captures/v2-desktop.png', label: 'Desktop', theme: 'light' }],
      },
    ],
  });

  // Seed a note on v1-calm's dark frame so NotesPanel verifies onLabel prefers label ('Dark preview') over caption ('Preview').
  W(lab, 'stages/gates/gate-visual.feedback.json', {
    gate_id: 'gate-visual',
    notes: [
      { id: 'n1', number: 1, about: { direction: 'v1-calm', frame: 'v1-calm@dark' }, text: 'Dark contrast looks crisp', written_at: '2026-12-18T08:05:00Z' },
    ],
    picks: [],
  });

  // ---- Gate 1: F0 gate with clusters, 2 unranked standouts, parts, 5 critic points, audit pass+gap, open_axes, malformed question ID ----
  W(lab, 'board/gates/gate-1/gate.json', {
    gate_id: 'gate-1',
    lab_name: 'V2 Lab',
    stage: 'F0',
    status: 'live',
    published_at: '2026-12-18T09:00:00Z',
    title: 'Concepts',
    ask: 'Choose two distinct bets to sculpt.',
    clusters: [
      { name: 'Queue-first', directions: ['f0-a'], tradeoff: 'Fast batch triage, less calendar visibility' },
      { name: 'Calendar-first', directions: ['f0-b'], tradeoff: 'Clear time blocking, slower bulk review' },
    ],
    open_axes: [
      { id: 'density', label: 'Row density', question: 'Compact table rows or two-line summary cards?' },
      { id: 'drawer', name: 'Detail pane', question: 'Inline expansion or side drawer?' },
    ],
    questions: [
      { id: 'Q1_Booking', question: 'Should auto-hold require confirmation?', directions: ['f0-a'] },
    ],
    items: [
      // Deliberately place unclustered direction FIRST in items to verify visual cluster order == Prev/Next & N of M.
      {
        kind: 'direction',
        id: 'f0-c',
        name: 'Split Desk',
        one_liner: 'Unclustered hybrid concept',
        recommended: false,
        sketch: { src: 'stages/F0/f0-c/captures/c.png', shows: 'Split layout' },
        images: [{ src: 'stages/F0/f0-c/captures/c.png', label: 'Desktop' }],
      },
      {
        kind: 'direction',
        id: 'f0-a',
        name: 'Triage Inbox',
        one_liner: 'Single keyboard-first queue',
        cluster: 'Queue-first',
        bet: 'Treat every booking request like an email to clear to zero',
        tradeoff: 'Hides weekly capacity unless opened',
        recommended: true,
        sketch: { src: 'stages/F0/f0-a/captures/a.png', shows: 'Queue workspace' },
        images: [{ src: 'stages/F0/f0-a/captures/a.png', label: 'Desktop' }],
        parts: [
          { id: 'p1', name: 'Quick action strip', frame: 'f0-a@sketch', region: { x: 0.1, y: 0.1, w: 0.5, h: 0.15 } },
          { id: 'p2', name: 'Fallback part', frame: 'nonexistent-frame', src: 'stages/F0/f0-a/captures/fallback-part.png', region: { x: 0.2, y: 0.5, w: 0.4, h: 0.2 } },
        ],
        critics: [
          {
            critic: 'clarity',
            points: [
              { where: 'Header', issue: 'Status count blends into title', suggestion: 'Split total into a tabular pill' },
              { where: 'Row 1', issue: 'Action order flips on hover', suggestion: 'Pin primary button to right edge' },
              { where: 'Filters', issue: 'Three filter menus overlap', suggestion: 'Merge into one segmented strip' },
              { where: 'Sidebar', issue: 'Empty gap under stats', suggestion: 'Surface upcoming deadlines here' },
              { where: 'Footer', issue: 'Undo hint disappears too fast', suggestion: 'Keep Undo bar for 8 seconds' },
            ],
          },
        ],
        audit: {
          pass: true,
          gaps: [{ rule: 'R4', what: 'Timezone abbreviation missing on secondary timestamp' }],
        },
        thesis: '# Core thesis\n\n**Thesis.** One fast inbox for approvals.\n\n## Key moves\n- Keyboard shortcuts for every action\n- Inline **conflict** badge',
        assumes: ['Users triage once every morning'],
      },
      {
        kind: 'direction',
        id: 'f0-b',
        name: 'Week Canvas',
        one_liner: 'Spatial weekly board with drag-to-place',
        cluster: 'Calendar-first',
        bet: 'Make schedule conflicts immediately visual',
        tradeoff: 'Needs horizontal space on smaller viewports',
        recommended: true,
        sketch: { src: 'stages/F0/f0-b/captures/b.png', shows: 'Weekly calendar' },
        images: [{ src: 'stages/F0/f0-b/captures/b.png', label: 'Desktop' }],
      },
    ],
  });

  // ---- Hardened prototype (with { id, label } + malformed profile entries, #edge-* starts, #s02_review) ----
  W(lab, 'stages/harden/h1/app/index.html', `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><style>body{margin:0;font:15px system-ui;padding:20px;background:#fff;color:#111}#profile-banner{padding:8px 12px;background:#eef;border-radius:6px;margin-bottom:12px}#route-label{font-weight:700}</style></head>
<body>
  <div id="profile-banner"></div>
  <h1 id="route-label"></h1>
  <button id="primary-btn">Run action</button>
  <script>
    let activeProfile = 'typical';
    const PROFILES = [
      { id: 'typical', label: 'Typical (12 items)' },
      { id: 'empty', label: 'Empty state' },
      { id: 'stress', label: 'Stress (200 rows)' },
      {},
      { label: 'Missing id should drop' },
    ];
    function render() {
      const h = location.hash || '#s01-start';
      document.getElementById('profile-banner').textContent = 'PROFILE:' + activeProfile;
      document.getElementById('route-label').textContent = 'ROUTE:' + h;
    }
    window.gateDataProfiles = () => PROFILES;
    window.gateDataProfile = () => activeProfile;
    window.gateSetDataProfile = (id) => {
      if (PROFILES.some((p) => p && p.id === id)) { activeProfile = id; render(); }
    };
    window.gateScreen = () => {
      const h = location.hash || '#s01-start';
      return activeProfile !== 'typical' ? h + ';profile=' + activeProfile : h;
    };
    window.gateApplyScreen = (s) => {
      const str = String(s || '');
      const [hash, ...rest] = str.split(';');
      if (hash) location.hash = hash;
      const m = /(?:^|;)profile=([^;]+)/.exec(rest.join(';'));
      activeProfile = (m && PROFILES.some((p) => p && p.id === m[1])) ? m[1] : 'typical';
      render();
    };
    addEventListener('hashchange', render);
    render();
  </script>
</body>
</html>`);

  // ---- Prototype WITHOUT gateSetDataProfile (only gateDataProfiles) ----
  W(lab, 'stages/harden/h-nosetter/app/index.html', `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"></head>
<body>
  <h1>No Setter Proto</h1>
  <script>
    window.gateDataProfiles = () => ['typical', 'stress'];
  </script>
</body>
</html>`);

  // ---- Gate 2b: harden stage (MUST NOT be labeled Combine!) ----
  W(lab, 'board/gates/gate-2b/gate.json', {
    gate_id: 'gate-2b',
    lab_name: 'V2 Lab',
    stage: 'harden',
    status: 'closed',
    revision: 1,
    published_at: '2026-12-18T10:00:00Z',
    title: 'Hardened prototype',
    ask: 'Verify hardened edge cases and stress profiles.',
    scenarios: [
      { id: 's01', person: 'Dario', goal: 'Clear Monday queue' },
      { id: 's02', person: 'Dario', goal: 'Inspect flagged item' },
    ],
    items: [
      {
        kind: 'direction',
        id: 'h1',
        name: 'Triage Inbox',
        one_liner: 'Hardened keyboard queue with stress data',
        summary: 'Consolidated all review actions into one responsive rail.',
        strengths: ['Zero overflow under 200 rows'],
        top_problems: ['Dense toolbar on 1024px split screens'],
        base: 'f0-a',
        base_name: 'Triage Inbox',
        stance: 'hardened for edge states and long names',
        recommended: true,
        prototype: 'stages/harden/h1/app/index.html',
        prototype_starts: [
          { hash: '#s01-start', caption: 'Monday queue' },
          { hash: '#s02_review', caption: 'Flagged review' },
          { hash: '#edge-empty', caption: 'Empty workspace' },
          { hash: '#edge-error', caption: 'Sync failure' },
        ],
        frames: [
          { id: 'h1-s01-1', src: 'stages/harden/h1/captures/s01.png', group: 'Scenario 1: Clear Monday queue', caption: 'Queue overview', step: 1, key: true },
          { id: 'h1-s02-1', src: 'stages/harden/h1/captures/s02.png', group: 'Scenario 2: Inspect flagged item', caption: 'Flagged detail', step: 1, key: true },
          { id: 'h1-edge-1', src: 'stages/harden/h1/captures/edge.png', group: 'Edge cases', caption: 'Empty workspace', step: 1, key: true },
          { id: 'h1-dark-1', src: 'stages/harden/h1/captures/dark.png', group: 'Dark mode', caption: 'Dark workspace', step: 1, key: true },
        ],
      },
    ],
  });

  // ---- Gate no-setter: verifies .profile-switch hidden when gateSetDataProfile is missing ----
  W(lab, 'board/gates/gate-nosetter/gate.json', {
    gate_id: 'gate-nosetter',
    lab_name: 'V2 Lab',
    stage: 'harden',
    status: 'closed',
    published_at: '2026-12-18T07:00:00Z',
    title: 'No setter check',
    scenarios: [{ id: 's01', person: 'Dario', goal: 'Check missing setter' }],
    items: [
      {
        kind: 'direction',
        id: 'h-nosetter',
        name: 'No Setter Proto',
        one_liner: 'Exposes gateDataProfiles without gateSetDataProfile',
        prototype: 'stages/harden/h-nosetter/app/index.html',
        prototype_starts: [{ hash: '#s01-start', caption: 'Start' }],
        frames: [],
      },
    ],
  });

  // ---- Real build-harden.md prototype WITHOUT window.gateDataProfile (typical omits profile= in gateScreen) ----
  const NO_GETTER_PROTO = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><style>body{margin:0;font:15px system-ui;padding:24px;background:#fff;color:#111}#profile-banner{padding:8px 12px;background:#eef;border-radius:6px;margin-bottom:12px}#route-label{font-weight:700}#primary-btn{padding:10px 16px;font-size:15px}</style></head>
<body>
  <div id="profile-banner"></div>
  <h1 id="route-label"></h1>
  <button id="primary-btn">Approve batch</button>
  <script>
    let activeProfile = 'typical';
    const PROFILES = ['typical', 'empty', 'stress'];
    function render() {
      const h = location.hash || '#s01-start';
      document.getElementById('profile-banner').textContent = 'PROFILE:' + activeProfile;
      document.getElementById('route-label').textContent = 'ROUTE:' + h;
    }
    window.gateDataProfiles = () => PROFILES;
    window.gateSetDataProfile = (id) => {
      if (PROFILES.includes(id)) { activeProfile = id; render(); }
    };
    window.gateScreen = () => {
      const h = location.hash || '#s01-start';
      return activeProfile !== 'typical' ? h + ';profile=' + activeProfile : h;
    };
    window.gateApplyScreen = (s) => {
      const str = String(s || '');
      const [hash, ...rest] = str.split(';');
      if (hash) location.hash = hash;
      const m = /(?:^|;)profile=([^;]+)/.exec(rest.join(';'));
      activeProfile = (m && PROFILES.includes(m[1])) ? m[1] : 'typical';
      render();
    };
    addEventListener('hashchange', render);
    render();
  </script>
</body>
</html>`;
  W(lab, 'stages/F3/r2-a/app/index.html', NO_GETTER_PROTO);
  W(lab, 'stages/F3/r2-b/app/index.html', NO_GETTER_PROTO);

  // ---- Gate round2: 2-direction F3 gate (no gateDataProfile, stale screens[k], multi-frame Dark mode backward step) ----
  W(lab, 'board/gates/gate-round2/gate.json', {
    gate_id: 'gate-round2',
    lab_name: 'V2 Lab',
    stage: 'F3',
    status: 'closed',
    published_at: '2026-12-18T11:00:00Z',
    title: 'Final takes',
    ask: 'Confirm polish takes and dark frames.',
    scenarios: [
      { id: 's01', person: 'Dario', goal: 'Clear Monday queue' },
      { id: 's02', person: 'Dario', goal: 'Inspect flagged item' },
    ],
    items: [
      {
        kind: 'direction',
        id: 'r2-a',
        name: 'Triage Calm',
        one_liner: 'Hardened prototype without window.gateDataProfile',
        prototype: 'stages/F3/r2-a/app/index.html',
        prototype_starts: [
          { hash: '#s01-start', caption: 'Monday queue' },
          { hash: '#s02-review', caption: 'Flagged review' },
        ],
        frames: [
          { id: 'r2-a-s01-1', src: 'stages/F3/r2-a/captures/s01.png', group: 'Scenario 1: Clear Monday queue', caption: 'Queue overview', step: 1, key: true },
          { id: 'r2-a-s02-1', src: 'stages/F3/r2-a/captures/s02.png', group: 'Scenario 2: Inspect flagged item', caption: 'Flagged detail', step: 1, key: true },
          { id: 'r2-a-dark-1', src: 'stages/F3/r2-a/captures/dark-1.png', group: 'Dark mode', caption: 'Dark queue', step: 1, key: true },
          { id: 'r2-a-dark-2', src: 'stages/F3/r2-a/captures/dark-2.png', group: 'Dark mode', caption: 'Dark detail', step: 2 },
        ],
      },
      {
        kind: 'direction',
        id: 'r2-b',
        name: 'Triage Crisp',
        one_liner: 'Second take for backward stepping into Dark mode',
        prototype: 'stages/F3/r2-b/app/index.html',
        prototype_starts: [
          { hash: '#s01-start', caption: 'Monday queue' },
        ],
        frames: [
          { id: 'r2-b-s01-1', src: 'stages/F3/r2-b/captures/s01.png', group: 'Scenario 1: Clear Monday queue', caption: 'Queue overview', step: 1, key: true },
        ],
      },
    ],
  });

  return lab;
}

const lab = makeV2Lab();
let server = null;
const browser = await chromium.launch();
const errors = [];

try {
  server = spawn(process.execPath, [SERVER, '--lab', lab, '--port', String(PORT)], {
    stdio: ['ignore', 'pipe', 'pipe'],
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

  // ---- 1. Multi-frame visual gate (desktop + phone + dark ordering & Strip navigation) ----
  await check('visual gate renders multi-frame sketches with Strip & keyboard stepping, and omits Strip on single-frame cards', async () => {
    await page.goto(`${BASE}/?gate=gate-visual`);
    await page.locator('.grid .tile').first().waitFor();
    assert((await page.title()) === 'V2 Lab · Visual directions', `title: ${await page.title()}`);

    // GateInfo uses stage-aware plural ("2 visual directions", not "2 sketches").
    await page.getByTestId('gate-info').click();
    const gpop = await page.locator('.gate-pop').textContent();
    assert(gpop.includes('2 visual directions at this gate.'), `GateInfo text: ${gpop}`);
    await page.keyboard.press('Escape');

    // First tile shows "3 frames"; second tile (single-frame) has no frame count.
    const t0 = page.locator('.grid .tile[data-dir="v1-calm"]');
    const t1 = page.locator('.grid .tile[data-dir="v2-sharp"]');
    assert((await t0.locator('.cf').textContent()).includes('3 frames'), 'multi-frame tile shows 3 frames');
    assert((await t1.locator('.cf').count()) === 0, 'single-frame tile stays clean');

    // Open Calm Editorial -> Strip shows Desktop (active), Phone, Dark preview (preferring label over caption on sketches).
    await t0.locator('.th').click();
    await page.getByTestId('strip').waitFor();
    const thumbs = page.locator('[data-testid=strip] .st');
    assert((await thumbs.count()) === 3, `expected 3 strip thumbs, got ${await thumbs.count()}`);
    assert((await thumbs.nth(0).getAttribute('aria-current')) === 'true', 'Desktop is frame 1');
    const stripLabels = await thumbs.locator('.lb').allTextContents();
    assert(stripLabels.join('|') === 'Desktop|Phone|Dark preview', `expected sketch Strip labels to prefer label over caption, got: ${stripLabels.join('|')}`);
    assert((await page.locator('.cap-t').textContent()).includes('1 of 3') && (await page.locator('.cap-t').textContent()).includes('Desktop'), 'caption shows 1 of 3 · Desktop');

    // Open NotesPanel -> seeded dark-frame note onLabel must prefer label ('Dark preview') over caption ('Preview').
    await page.getByTestId('card-count').click();
    const noteLink = await page.locator('[data-testid=note] button.lnk').first().textContent();
    assert(noteLink === 'Dark preview', `expected sketch note onLabel 'Dark preview', got '${noteLink}'`);
    await page.getByTestId('card-count').click();

    // ArrowRight steps to Phone (2 of 3), then Next button steps to Dark preview (3 of 3).
    await page.keyboard.press('ArrowRight');
    await waitFor(async () => (await page.locator('.cap-t').textContent()).includes('2 of 3'), 2000, 'stepped to Phone');
    assert((await thumbs.nth(1).getAttribute('aria-current')) === 'true', 'Phone is active');
    await page.getByTestId('next').click();
    await waitFor(async () => (await page.locator('.cap-t').textContent()).includes('3 of 3'), 2000, 'stepped to Dark preview');
    assert((await page.locator('.cap-t').textContent()).includes('Dark preview'), 'Dark preview caption');

    // Next from 3 of 3 rolls into Sharp Utility (single-frame) -> NO Strip rendered!
    await page.getByTestId('next').click();
    await waitFor(async () => (await page.getByTestId('card-dir').textContent()) === 'Sharp Utility', 2000, 'rolled to Sharp Utility');
    assert((await page.getByTestId('strip').count()) === 0, 'single-frame sketch card omits Strip');
  });

  // ---- 2. F0 gate: clusters, 2 standouts, PartCrop, InfoPopover, Open questions, malformed QID ----
  await check('F0 gate renders clusters, multi-standout badges, rich InfoPopover (5 critic fixes, audit pass+note, markdown, PartCrop), Open questions, and sanitized Q1 answer', async () => {
    await page.goto(`${BASE}/`);
    await page.locator('.grid .csec').first().waitFor();

    // Clusters: Queue-first, Calendar-first, plus trailing Other directions (even though f0-c was first in items!).
    const clusters = await page.locator('.grid .csec .cln').allTextContents();
    assert(clusters.join('|') === 'Queue-first|Calendar-first|Other directions', `clusters: ${clusters.join('|')}`);
    assert((await page.locator('.grid .csec .clt').first().textContent()).includes('Fast batch triage'), 'cluster tradeoff rendered');
    const tileOrder = await page.locator('.grid .tile').evaluateAll((els) => els.map((e) => e.dataset.dir));
    assert(tileOrder.join('|') === 'f0-a|f0-b|f0-c', `visual cluster tile order: ${tileOrder.join('|')}`);

    // Both unranked standouts keep their Standout badge!
    assert((await page.locator('.grid .pick').count()) === 2, `expected 2 Standout badges, got ${await page.locator('.grid .pick').count()}`);

    // GateInfo shows openAxes and "3 concepts at this gate."
    await page.getByTestId('gate-info').click();
    const axes = await page.getByTestId('open-axes').textContent();
    assert(axes.includes('Row density') && axes.includes('Detail pane'), `openAxes: ${axes}`);
    assert((await page.locator('.gate-pop').textContent()).includes('3 concepts at this gate.'), '3 concepts count');
    await page.keyboard.press('Escape');

    // Open first tile in cluster 1 (f0-a Triage Inbox) -> MUST show "1 of 3" and step in visual cluster order!
    await page.locator('.tile[data-dir="f0-a"] .th').click();
    assert((await page.getByTestId('pos').textContent()) === '1 of 3', `expected 1 of 3 for first cluster tile, got ${await page.getByTestId('pos').textContent()}`);
    assert(await page.getByTestId('prev').isDisabled(), 'Prev disabled on 1 of 3');
    await page.getByTestId('next').click();
    assert((await page.getByTestId('card-dir').textContent()) === 'Week Canvas', 'Next stepped to cluster 2 (Week Canvas)');
    assert((await page.getByTestId('pos').textContent()) === '2 of 3', '2 of 3 on Week Canvas');
    await page.getByTestId('next').click();
    assert((await page.getByTestId('card-dir').textContent()) === 'Split Desk', 'Next stepped to trailing Other directions (Split Desk)');
    assert((await page.getByTestId('pos').textContent()) === '3 of 3', '3 of 3 on Split Desk');
    assert(await page.getByTestId('next').isDisabled(), 'Next disabled on 3 of 3');
    await page.getByTestId('prev').click();
    await page.getByTestId('prev').click();
    assert((await page.getByTestId('card-dir').textContent()) === 'Triage Inbox' && (await page.getByTestId('pos').textContent()) === '1 of 3', 'stepped back to Triage Inbox 1 of 3');

    await page.getByTestId('card-count').click();
    assert((await page.getByTestId('foot-note').getAttribute('placeholder')) === 'A note on this concept', 'stage-aware concept note placeholder');

    // InfoPopover: bet/tradeoff, PartCrop without ", step 1" + fallback src, all 5 critic points with issue + suggestion, audit pass with 1 note, markdown thesis.
    await page.getByTestId('info').click();
    const pop = page.getByTestId('info-pop');
    await pop.waitFor();
    assert((await pop.getByTestId('bet-meta').textContent()).includes('email to clear to zero'), 'bet shown');
    assert((await pop.locator('.part').count()) === 2, 'both parts rendered');
    assert((await pop.locator('.part .pw').count()) === 0, 'no stray ", step 1" on sketch parts');
    const fallbackBg = await pop.locator('.part').nth(1).locator('.pc').evaluate((e) => getComputedStyle(e).backgroundImage);
    assert(fallbackBg.includes('fallback-part.png'), `fallback part.src used: ${fallbackBg}`);

    const auditStatus = await pop.getByTestId('audit-status').textContent();
    assert(auditStatus === 'Passed with 1 note.', `audit status: ${auditStatus}`);
    assert((await pop.locator('h4').count()) >= 2 && (await pop.locator('.info-scroll ul').count()) >= 1, 'markdown headings and bullets formatted');

    // What the agents left is a list beside the design, not text in the popover: every point, with its suggestion on opening.
    await pop.getByTestId('info-agents').click();
    const said = page.getByTestId('agent-note');
    await said.first().waitFor();
    const last = said.filter({ hasText: 'Undo hint disappears too fast' });
    assert((await last.count()) === 1, 'the 5th critic point is listed');
    await last.locator('.ag-t').click();
    assert((await last.textContent()).includes('Keep Undo bar for 8 seconds'), `its suggestion: ${await last.textContent()}`);

    // Close card, open HomePanel -> "Open questions" heading + answer uppercase "Q1_Booking" cleanly (HTTP 200).
    await page.keyboard.press('Escape'); // closes Card
    await page.getByTestId('count').click();
    const qHeading = await page.getByTestId('questions').locator('.gname').textContent();
    assert(qHeading === 'Open questions', `questions heading: ${qHeading}`);

    const badResponses = [];
    page.on('response', (res) => { if (res.url().includes('/feedback') && res.status() >= 400) badResponses.push(res.status()); });
    const qField = page.getByTestId('questions').locator('textarea').first();
    await qField.fill('Yes, require confirmation before auto-hold.');
    await qField.press('Enter');
    await waitFor(() => existsSync(join(lab, 'stages/gates/gate-1.feedback.json')) && R(lab, 'stages/gates/gate-1.feedback.json').notes.length > 0, 4000, 'Q1_Booking answer saved');
    assert(badResponses.length === 0, `unexpected HTTP errors saving feedback: ${badResponses.join(',')}`);
    const fb1 = R(lab, 'stages/gates/gate-1.feedback.json');
    const ans = fb1.notes.find((n) => n.about?.question === 'Q1_Booking');
    assert(ans && ans.id === 'a-q1-booking', `expected sanitized id a-q1-booking, got ${JSON.stringify(ans)}`);
  });

  // ---- 3 & 4. harden gate-2b: stage label, #edge-* live starts, single-dir hiding Across, profile switcher, SSE close ----
  await check('gate-2b (harden) is not Combine, #edge-* runs live, single-dir hides Across, and profile switcher persists & syncs', async () => {
    // Flip gate-1 closed and gate-2b live.
    W(lab, 'board/gates/gate-1/gate.json', { ...R(lab, 'board/gates/gate-1/gate.json'), status: 'closed' });
    W(lab, 'board/gates/gate-2b/gate.json', { ...R(lab, 'board/gates/gate-2b/gate.json'), status: 'live' });

    await page.goto(`${BASE}/`);
    await page.locator('.grid .dsec').waitFor();
    assert((await page.title()) === 'V2 Lab · Hardened prototype', `gate-2b title: ${await page.title()}`);
    assert((await page.locator('.top-title').textContent()) === 'V2 Lab hardened prototype', `top title: ${await page.locator('.top-title').textContent()}`);

    // GateInfo singular count: "1 hardened prototype, 4 scenarios at this gate."
    await page.getByTestId('gate-info').click();
    assert((await page.locator('.gate-pop').textContent()).includes('1 hardened prototype, 4 scenarios at this gate.'), 'singular hardened prototype count');
    await page.keyboard.press('Escape');

    // Single-direction gate hides Across triggers on Grid and in Card.
    assert((await page.locator('.grid .tile .sn').count()) === 0, 'no clickable Across links on single-direction grid');
    assert((await page.locator('.grid .tile .sn-static').count()) === 4, '4 static scenario labels rendered');
    const scnLabels = await page.locator('.grid .tile .sn-static .sn-t').allTextContents();
    assert(scnLabels.includes('Edge cases') && scnLabels.includes('Dark mode'), `scenario labels: ${scnLabels.join(', ')}`);

    // Open Edge cases tile -> runs in LIVE prototype mode (not forced Frames) with zero "said" banner!
    await page.locator('.tile[data-scn="edge"] .th').click();
    await page.getByTestId('proto').waitFor();
    assert((await page.getByTestId('said').count()) === 0, 'Edge cases runs live without fallback banner');
    assert((await page.getByTestId('to-across').count()) === 0, 'no to-across button on single-direction card');
    await waitFor(async () => (await page.frameLocator('[data-testid=proto]').locator('#route-label').textContent()) === 'ROUTE:#edge-empty', 3000, 'edge prototype loaded #edge-empty');

    // InfoPopover surfaces summary, topProblems, and stance when thesis is absent.
    await page.getByTestId('info').click();
    const pop = page.getByTestId('info-pop');
    await pop.waitFor();
    assert((await pop.getByTestId('dir-summary').textContent()).includes('responsive rail'), 'summary rendered');
    assert((await pop.getByTestId('dir-stance').textContent()).includes('hardened for edge states'), 'stance rendered');
    await page.keyboard.press('Escape');

    // Profile switcher: 3 valid { id, label } buttons, malformed entries dropped (zero "[object Object]").
    const profBtns = page.locator('[data-testid=profile-switch] .prof-b');
    await profBtns.first().waitFor();
    assert((await profBtns.count()) === 3, `expected 3 profile buttons, got ${await profBtns.count()}`);
    const labels = await profBtns.allTextContents();
    assert(labels.join('|') === 'Typical (12 items)|Empty state|Stress (200 rows)', `profile labels: ${labels.join('|')}`);
    assert(!labels.some((l) => l.includes('[object Object]')), 'no [object Object]');

    // :focus-visible keyboard outline check on .prof-b.
    await profBtns.nth(2).focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    const focusOutline = await profBtns.nth(2).evaluate((el) => {
      const st = getComputedStyle(el);
      return { style: st.outlineStyle, width: st.outlineWidth };
    });
    assert(focusOutline.style !== 'none' && focusOutline.width !== '0px', `prof-b focus outline: ${JSON.stringify(focusOutline)}`);

    // Switch to Stress -> persists across scenario stepping (Prev to s02_review), Frames->Prototype toggle, AND SSE rev++!
    await page.locator('.prof-b[data-profile="stress"]').click();
    await waitFor(async () => (await page.frameLocator('[data-testid=proto]').locator('#profile-banner').textContent()) === 'PROFILE:stress', 2000, 'switched to stress');
    assert((await page.locator('.prof-b[data-profile="stress"]').getAttribute('aria-pressed')) === 'true', 'stress pressed');

    // Step Prev from Edge cases -> Scenario 2 (#s02_review) -> stress persists!
    await page.getByTestId('prev').click();
    await waitFor(async () => (await page.frameLocator('[data-testid=proto]').locator('#route-label').textContent()) === 'ROUTE:#s02_review', 3000, 'stepped to #s02_review');
    await waitFor(async () => (await page.frameLocator('[data-testid=proto]').locator('#profile-banner').textContent()) === 'PROFILE:stress', 3000, 'stress persisted across scenario step');
    assert((await page.locator('.prof-b[data-profile="stress"]').getAttribute('aria-pressed')) === 'true', 'stress pill stayed pressed');

    // Toggle Frames -> Prototype -> stress persists!
    await page.locator('.switch [data-slot=segmented-control-item]', { hasText: 'Frames' }).click();
    await page.getByTestId('frame-stage').waitFor();
    await page.locator('.switch [data-slot=segmented-control-item]', { hasText: 'Prototype' }).click();
    await waitFor(async () => (await page.frameLocator('[data-testid=proto]').locator('#profile-banner').textContent()) === 'PROFILE:stress', 3000, 'stress persisted across Frames->Prototype toggle');

    // Trigger SSE rev++ -> stress persists!
    const g2b = R(lab, 'board/gates/gate-2b/gate.json');
    W(lab, 'board/gates/gate-2b/gate.json', { ...g2b, revision: 2 });
    await sleep(300);
    await waitFor(async () => (await page.frameLocator('[data-testid=proto]').locator('#profile-banner').textContent()) === 'PROFILE:stress', 3000, 'stress persisted across SSE rev refresh');

    // Switch to Scenario 1 (#s01-start), switch to Empty state, make a comment note (records screen "#s01-start;profile=empty").
    await page.getByTestId('prev').click();
    await waitFor(async () => (await page.frameLocator('[data-testid=proto]').locator('#route-label').textContent()) === 'ROUTE:#s01-start', 3000, 'stepped to #s01-start');
    await page.locator('.prof-b[data-profile="empty"]').click();
    await waitFor(async () => (await page.frameLocator('[data-testid=proto]').locator('#profile-banner').textContent()) === 'PROFILE:empty', 2000, 'switched to empty');
    await sleep(80);
    await page.getByTestId('comment').click();
    const btnPos = await page.getByTestId('proto').evaluate((f) => {
      const fr = f.getBoundingClientRect();
      const r = f.contentDocument.querySelector('#primary-btn').getBoundingClientRect();
      return { x: fr.left + r.left + r.width / 2, y: fr.top + r.top + r.height / 2 };
    });
    await page.mouse.click(btnPos.x, btnPos.y);
    await page.getByTestId('notecard').waitFor();
    await page.keyboard.type('Empty state CTA looks sharp');
    await page.keyboard.press('Enter');
    await page.getByTestId('comment').click();

    // Switch back to Typical, open NotesPanel, click the Empty-state note -> goNote replays gateApplyScreen AND syncs aria-pressed to empty!
    await page.locator('.prof-b[data-profile="typical"]').click();
    await waitFor(async () => (await page.locator('.prof-b[data-profile="typical"]').getAttribute('aria-pressed')) === 'true', 2000, 'back on typical');
    await page.getByTestId('card-count').click();
    await page.locator('[data-testid=note] button.lnk').first().click();
    await waitFor(async () => (await page.frameLocator('[data-testid=proto]').locator('#profile-banner').textContent()) === 'PROFILE:empty', 3000, 'goNote replayed empty profile');
    await waitFor(async () => (await page.locator('.prof-b[data-profile="empty"]').getAttribute('aria-pressed')) === 'true', 3000, 'profile pill synced to empty after goNote');

    // Now pick #s02_review from the Start menu while screens[k] was set by goNote -> must NOT yank back to #s01-start!
    await page.getByTestId('start').click();
    await page.locator('.start-item', { hasText: 'Flagged review' }).click();
    await waitFor(async () => (await page.frameLocator('[data-testid=proto]').locator('#route-label').textContent()) === 'ROUTE:#s02_review', 3000, 'Start menu cleared stale screen and opened #s02_review');

    // Close card, then close gate-2b on disk -> SSE immediately flips UI to Read only!
    await page.keyboard.press('Escape');
    W(lab, 'board/gates/gate-2b/gate.json', { ...R(lab, 'board/gates/gate-2b/gate.json'), status: 'closed' });
    await page.locator('.tag[data-kind=readonly]').waitFor({ timeout: 4000 });
    assert((await page.getByTestId('submit').count()) === 0, 'Submit hidden immediately after SSE gate closure');
  });

  // ---- 5. Missing gateSetDataProfile hides .profile-switch ----
  await check('prototype exposing gateDataProfiles without gateSetDataProfile hides profile-switch', async () => {
    await page.goto(`${BASE}/?gate=gate-nosetter`);
    await page.locator('.grid .tile .th').first().click();
    await page.getByTestId('proto').waitFor();
    await page.frameLocator('[data-testid=proto]').locator('h1').waitFor();
    await sleep(200);
    assert((await page.getByTestId('profile-switch').count()) === 0, 'profile-switch hidden when gateSetDataProfile is missing');
  });

  // ---- 6. Round 2 fixes: goNote without gateDataProfile, step/open/close clearing stale screens[k], backward step into Dark mode ----
  await check('Round 2: goNote restores typical profile + pin without gateDataProfile, step/open/close clear stale screens[k], and backward step into Dark mode lands on last frame', async () => {
    W(lab, 'board/gates/gate-round2/gate.json', { ...R(lab, 'board/gates/gate-round2/gate.json'), status: 'live' });
    await page.goto(`${BASE}/`);
    await page.locator('.grid .dsec[data-dir="r2-a"]').waitFor();

    // Open r2-a Scenario 1 (#s01-start, typical profile) — prototype has NO window.gateDataProfile!
    await page.locator('.tile[data-dir="r2-a"][data-scn="s01"] .th').click();
    await page.getByTestId('proto').waitFor();
    await waitFor(async () => (await page.frameLocator('[data-testid=proto]').locator('#profile-banner').textContent()) === 'PROFILE:typical', 3000, 'r2-a loaded typical');

    // Leave a mark in typical (records screen "#s01-start" with NO profile= suffix).
    await page.getByTestId('comment').click();
    const clickPrimaryBtn = async () => {
      const btnPos = await page.getByTestId('proto').evaluate((f) => {
        const fr = f.getBoundingClientRect();
        const r = f.contentDocument.querySelector('#primary-btn').getBoundingClientRect();
        return { x: fr.left + r.left + r.width / 2, y: fr.top + r.top + r.height / 2 };
      });
      await page.mouse.click(btnPos.x, btnPos.y);
    };
    await clickPrimaryBtn();
    await page.getByTestId('notecard').waitFor();
    await page.keyboard.type('Typical CTA spacing is great');
    await page.keyboard.press('Enter');
    await page.getByTestId('comment').click();
    await waitFor(async () => (await page.getByTestId('pin').count()) === 1, 2000, 'typical note pin shown');

    // Switch to stress -> typical pin hides because screen changed to "#s01-start;profile=stress".
    await page.locator('.prof-b[data-profile="stress"]').click();
    await waitFor(async () => (await page.frameLocator('[data-testid=proto]').locator('#profile-banner').textContent()) === 'PROFILE:stress', 2000, 'switched to stress');
    await waitFor(async () => (await page.getByTestId('pin').count()) === 0, 2000, 'typical pin hidden under stress');

    // Click the typical note in NotesPanel -> MUST restore typical, flip pill aria-pressed to typical, AND show the pin!
    await page.getByTestId('card-count').click();
    await page.locator('[data-testid=note]', { hasText: 'Typical CTA spacing is great' }).locator('button.lnk').click();
    await waitFor(async () => (await page.frameLocator('[data-testid=proto]').locator('#profile-banner').textContent()) === 'PROFILE:typical', 3000, 'goNote restored typical without gateDataProfile');
    await waitFor(async () => (await page.locator('.prof-b[data-profile="typical"]').getAttribute('aria-pressed')) === 'true', 3000, 'typical pill pressed after goNote');
    await waitFor(async () => (await page.getByTestId('pin').count()) === 1, 3000, 'typical note pin visible after goNote');

    // Leave a second note in empty profile on s01 (records screen "#s01-start;profile=empty").
    await page.locator('.prof-b[data-profile="empty"]').click();
    await waitFor(async () => (await page.frameLocator('[data-testid=proto]').locator('#profile-banner').textContent()) === 'PROFILE:empty', 2000, 'switched to empty');
    await sleep(80);
    await page.getByTestId('comment').click();
    await clickPrimaryBtn();
    await page.getByTestId('notecard').waitFor();
    await page.keyboard.type('Empty CTA is clean');
    await page.keyboard.press('Enter');
    await page.getByTestId('comment').click();

    // Replay the empty note via NotesPanel (sets view.screens['r2-a|s01'] = '#s01-start;profile=empty').
    await page.locator('.prof-b[data-profile="typical"]').click();
    await waitFor(async () => (await page.locator('.prof-b[data-profile="typical"]').getAttribute('aria-pressed')) === 'true', 2000, 'back to typical');
    await page.locator('[data-testid=note]', { hasText: 'Empty CTA is clean' }).locator('button.lnk').click();
    await waitFor(async () => (await page.frameLocator('[data-testid=proto]').locator('#profile-banner').textContent()) === 'PROFILE:empty', 3000, 'replayed empty note');

    // Step Next to s02 -> switch profile to stress -> step Prev back to s01 -> MUST stay on stress (stale screens[k] cleared by step)!
    await page.getByTestId('next').click();
    await waitFor(async () => (await page.frameLocator('[data-testid=proto]').locator('#route-label').textContent()) === 'ROUTE:#s02-review', 3000, 'stepped to s02');
    await page.locator('.prof-b[data-profile="stress"]').click();
    await waitFor(async () => (await page.frameLocator('[data-testid=proto]').locator('#profile-banner').textContent()) === 'PROFILE:stress', 2000, 'switched s02 to stress');
    await page.getByTestId('prev').click();
    await waitFor(async () => (await page.frameLocator('[data-testid=proto]').locator('#route-label').textContent()) === 'ROUTE:#s01-start', 3000, 'stepped back to s01');
    await waitFor(async () => (await page.frameLocator('[data-testid=proto]').locator('#profile-banner').textContent()) === 'PROFILE:stress', 3000, 's01 stayed on stress after stepping back');
    assert((await page.locator('.prof-b[data-profile="stress"]').getAttribute('aria-pressed')) === 'true', 'stress pill stayed pressed on s01');

    // Verify close() + open() also clears stale screens[k]: replay empty note -> close to grid -> open s02 -> switch to stress -> close -> open s01 -> stays stress!
    await page.locator('[data-testid=note]', { hasText: 'Empty CTA is clean' }).locator('button.lnk').click();
    await waitFor(async () => (await page.frameLocator('[data-testid=proto]').locator('#profile-banner').textContent()) === 'PROFILE:empty', 3000, 'replayed empty note again');
    await page.getByTestId('back').click();
    await page.locator('.tile[data-dir="r2-a"][data-scn="s02"] .th').click();
    await waitFor(async () => (await page.frameLocator('[data-testid=proto]').locator('#route-label').textContent()) === 'ROUTE:#s02-review', 3000, 'opened s02 from grid');
    await page.locator('.prof-b[data-profile="stress"]').click();
    await waitFor(async () => (await page.frameLocator('[data-testid=proto]').locator('#profile-banner').textContent()) === 'PROFILE:stress', 2000, 's02 stress from grid');
    await page.getByTestId('back').click();
    await page.locator('.tile[data-dir="r2-a"][data-scn="s01"] .th').click();
    await waitFor(async () => (await page.frameLocator('[data-testid=proto]').locator('#route-label').textContent()) === 'ROUTE:#s01-start', 3000, 'opened s01 from grid');
    await waitFor(async () => (await page.frameLocator('[data-testid=proto]').locator('#profile-banner').textContent()) === 'PROFILE:stress', 3000, 's01 stayed on stress after close/open');
    await page.getByTestId('back').click();

    // Stepping BACKWARD into a multi-frame frames-only Dark mode scenario while mode === 'proto' MUST land on the LAST dark frame (2 of 2)!
    await page.locator('.tile[data-dir="r2-b"][data-scn="s01"] .th').click();
    await page.getByTestId('proto').waitFor();
    await waitFor(async () => (await page.getByTestId('card-dir').textContent()) === 'Triage Crisp', 2000, 'opened r2-b in proto mode');
    await page.getByTestId('prev').click();
    await page.getByTestId('frame-stage').waitFor();
    assert((await page.getByTestId('said').count()) === 1, 'Dark mode shows frames fallback banner while mode is proto');
    const darkCap2 = `${await page.getByTestId('pos').textContent()} ${await page.locator('.cap-t').textContent()}`;
    assert(darkCap2.includes('2 of 2') && darkCap2.includes('Dark detail'), `expected backward step to land on 2 of 2 Dark detail, got: ${darkCap2}`);
    assert((await page.locator('[data-testid=strip] .st').nth(1).getAttribute('aria-current')) === 'true', 'last dark frame active in Strip');
    await page.getByTestId('prev').click();
    await waitFor(async () => (await page.getByTestId('pos').textContent()) === '1 of 2', 2000, 'stepped backward to dark frame 1 of 2');
    assert((await page.locator('.cap-t').textContent()).includes('Dark queue'), 'dark frame 1 caption');
  });

  await check('no uncaught page errors', async () => {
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
