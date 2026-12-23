// Does the board's chrome hang together? Photographs every state of the built board on a neutral
// lab, counts how many different control styles there are, and has Jev judge the pictures.
//
//   node look/look.mjs shoot <round> [--app <built app>] [--css <extra.css>]
//   node look/look.mjs judge <round> [--vs <round>]
//
// Rounds land in look/rounds/ (not committed). Judging sends the pictures to TypeSafe with the lab's
// own Jev call; they only ever show the invented trip planner.
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ENGINE, makeLab } from './lab.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const [cmd, round, ...rest] = process.argv.slice(2);
const flag = (n) => { const i = rest.indexOf(`--${n}`); return i < 0 ? null : rest[i + 1]; };
if (!['shoot', 'judge'].includes(cmd) || !round) { console.error('usage: look.mjs shoot|judge <round> [--app dir] [--css file] [--vs round]'); process.exit(2); }
const dirOf = (r) => join(HERE, 'rounds', r);
const STATES = ['canvas', 'frame', 'proto', 'agents', 'talk', 'note', 'grid', 'proto-dark'];

// The Jev call keeps resized copies in the lab it runs from; here that's the template, which stays clean.
const CACHE = join(ENGINE, 'template/stages'), had = existsSync(CACHE);
if (cmd === 'shoot') await shoot(); else try { await judge(); } finally { if (!had) rmSync(CACHE, { recursive: true, force: true }); }

async function shoot() {
  const { chromium } = await import('playwright');
  const out = dirOf(round); rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const lab = mkdtempSync(join(tmpdir(), 'board-look-'));
  const port = 5600 + Math.floor(Math.random() * 300), base = `http://127.0.0.1:${port}`;
  let server;
  try {
    await makeLab(lab, browser);
    server = spawn(process.execPath, [join(ENGINE, 'template/tools/board.mjs'), '--lab', lab, '--port', String(port), ...(flag('app') ? ['--app', resolve(flag('app'))] : [])], { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, DESIGN_LAB_VOICE_MOCK: '1' } });
    await new Promise((ok, no) => { server.stdout.once('data', ok); server.once('exit', (c) => no(new Error(`server exited ${c}`))); });
    const css = flag('css') ? readFileSync(flag('css'), 'utf8') : null;
    const census = {}, errors = [];
    // One state per tab, side by side. Only the talking one records, so they don't share a session.
    await Promise.all(STATES.map(async (s) => {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: s.endsWith('dark') ? 'dark' : 'light', reducedMotion: 'reduce' });
      await ctx.addInitScript((h) => { try { localStorage.setItem('gate-board:home', h); } catch { /* frames */ } }, s === 'grid' ? 'grid' : 'canvas');
      const p = await ctx.newPage(); p.setDefaultTimeout(8000); p.on('pageerror', (e) => errors.push(`${s}: ${e.message}`));
      try {
        await p.goto(base);
        if (css) await p.addStyleTag({ content: css });
        if (s === 'grid') await p.locator('.tile').first().waitFor(); else await p.getByTestId('canvas').waitFor();
        if (!['canvas', 'grid'].includes(s)) {
          await p.locator('[data-frame="f2-plan-s01-draft-desktop"]').click();
          await p.getByTestId('cv-run').waitFor();
          if (s !== 'frame') { await p.getByTestId('cv-run').click(); await p.getByTestId('slots-dock').waitFor(); }
        }
        if (s === 'agents') await p.getByTestId('card-agents').click();
        if (s === 'note') { await p.getByTestId('slot-label').click(); await p.getByTestId('slot-row-note').first().click(); }
        if (s === 'talk') {
          await p.getByTestId('card-talk').click(); await p.getByTestId('voice-pill').waitFor();
          const say = (ev) => fetch(`${base}/api/gates/gate-2/voice/mock`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(ev) });
          await say({ type: 'speech_start', t: 0.2 }); await say({ type: 'speech_end', id: 1, start: 0.2, end: 1 });
          await say({ type: 'line', id: 1, start: 0.2, end: 1, text: 'I like having a plan before I answer anything', filler: false });
        }
        await p.waitForTimeout(900);
        await p.screenshot({ path: join(out, `${s}.png`) });
        census[s] = await p.evaluate(count);
      } catch (e) { errors.push(`${s}: ${e.message.split('\n')[0]}`); await p.screenshot({ path: join(out, `${s}.png`) }).catch(() => {}); }
      await ctx.close();
    }));
    writeFileSync(join(out, 'census.json'), JSON.stringify(census, null, 1));
    report(census);
    if (errors.length) { console.log(`\n${errors.join('\n')}`); process.exitCode = 1; }
  } finally { server?.kill(); await browser.close(); rmSync(lab, { recursive: true, force: true }); }
}

// Every control of the board itself (not the design, not the frames on the canvas).
function count() {
  const out = [];
  const bars = [...document.querySelectorAll('button, [role=button], a[href], [role=radio]')].filter((e) => !e.closest('.cv-w, .tile, .marks > :not(.notecard), .agents-l, .strip, .notes, .ags') && (!e.closest('[inert]')));
  for (const e of bars) {
    const r = e.getBoundingClientRect(), c = getComputedStyle(e);
    if (r.width < 4 || r.height < 4 || c.visibility === 'hidden' || r.bottom < 0 || r.top > innerHeight) continue;
    const clear = (x) => /, 0\)$|\/ 0\)$|transparent/.test(x);
    const fill = clear(c.backgroundColor) ? 'none' : c.backgroundColor;
    const line = (parseFloat(c.borderTopWidth) && !clear(c.borderTopColor)) || /0px 0px 0px 1px/.test(c.boxShadow) ? 'line' : 'plain';
    out.push({ name: (e.getAttribute('aria-label') || e.innerText || '').replace(/\s+/g, ' ').slice(0, 32), x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), radius: c.borderTopLeftRadius, font: `${parseFloat(c.fontSize)}/${c.fontWeight}`, look: `${line} ${fill}` });
  }
  return out;
}

function tallyOf(census) {
  const all = Object.values(census).flat(), by = (k) => { const m = {}; for (const c of all) m[c[k]] = (m[c[k]] ?? 0) + 1; return m; };
  return { controls: all.length, small: all.filter((c) => Math.min(c.w, c.h) < 28).length, h: by('h'), radius: by('radius'), font: by('font'), look: by('look') };
}
function report(census) {
  const t = tallyOf(census);
  console.log(`${round}: ${t.controls} controls over ${Object.keys(census).length} states, ${t.small} smaller than 28px`);
  for (const k of ['h', 'radius', 'font', 'look']) console.log(`  ${k.padEnd(7)}${Object.keys(t[k]).length} kinds  ${Object.entries(t[k]).sort((a, b) => b[1] - a[1]).map(([v, n]) => `${v} ×${n}`).join(' · ').slice(0, 260)}`);
}

async function judge() {
  const decide = await import(join(ENGINE, 'template/tools/decide.mjs'));
  // The connection can drop between calls: one more try each.
  const callJev = async (q) => { for (let i = 0; ; i++) try { return await decide.callJev(q); } catch (e) { if (i > 2 || /HTTP 4/.test(e.message)) throw e; await new Promise((r) => setTimeout(r, 700 * (i + 1))); } };
  const about = 'The picture is a screenshot of a desktop tool in which a designer reviews prototypes and leaves notes. Judge only the tool itself: its bars, buttons, menus, panels and note cards. Ignore the trip planner shown inside it, which is the design under review.';
  const levels = [
    'The controls look collected from different products: corners, heights, borders and fills change from one control to the next with no reason.',
    'Some controls match, but several bars or groups follow their own style and stand out as strays.',
    'Mostly one style, with a few controls whose corners, height, border or fill do not fit the rest.',
    'One clear system: controls of the same importance look the same everywhere, with at most a small slip.',
    'One clear system applied with care: shape, height, spacing, weight and color all follow the same rules, like a well-made professional tool.',
  ];
  const flaws = {
    corners: 'Do the tool\'s controls mix clearly different corner shapes, such as square buttons next to rounded or pill-shaped ones?',
    buttons: 'Do buttons of the same importance in the tool look different from each other, for example some outlined, some filled and some plain?',
    crowded: 'Is any bar of the tool crowded, with so many controls side by side that it is hard to find one at a glance?',
    groups: 'Is it hard to tell which of the tool\'s controls belong together, because spacing and grouping do not show it?',
    colors: 'Do several different accent colors compete for attention in the tool\'s own controls?',
    cut: 'Is any label in the tool\'s bars cut off so that its meaning is lost?',
  };
  const files = (r) => STATES.filter((s) => existsSync(join(dirOf(r), `${s}.png`)));
  const mean = (l) => l.reduce((a, b) => a + b, 0) / l.length;
  const log = (o) => appendFileSync(join(HERE, 'rounds', 'log.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), ...o })}\n`);
  const alone = await pool(files(round), 4, async (s) => {
    const { answers } = await callJev({ state: { screenshot: 'IMG_BOARD_SHOT' }, images: { IMG_BOARD_SHOT: join(dirOf(round), `${s}.png`) }, questions: {
      cohesion: { type: 'score', instructions: `${about} How well do the tool's own controls hold together as one design system?`, criteria: levels },
      ...Object.fromEntries(Object.entries(flaws).map(([k, q]) => [k, { type: 'noul', instructions: `${about} ${q}` }])),
    } });
    return [s, answers];
  });
  if (process.env.LOOK_RAW) console.log(JSON.stringify(alone[0], null, 1));
  const num = (a) => a?.score ?? a?.noul ?? NaN;
  console.log(`${round}, each state alone (cohesion 0 to 4; the rest is the chance that flaw is there)`);
  const keys = ['cohesion', ...Object.keys(flaws)];
  console.log(`  ${'state'.padEnd(12)}${keys.map((k) => k.padStart(9)).join('')}`);
  for (const [s, a] of alone) console.log(`  ${s.padEnd(12)}${keys.map((k) => num(a[k]).toFixed(2).padStart(9)).join('')}`);
  console.log(`  ${'mean'.padEnd(12)}${keys.map((k) => mean(alone.map(([, a]) => num(a[k]))).toFixed(2).padStart(9)).join('')}`);
  log({ round, alone: Object.fromEntries(alone.map(([s, a]) => [s, Object.fromEntries(keys.map((k) => [k, num(a[k])]))])) });

  const base = flag('vs');
  if (!base) return;
  const asks = {
    cohesion: 'In which one do the tool\'s own bars, buttons and panels look more like one consistent design system?',
    find: 'In which one would someone find the control they need faster?',
    finish: 'In which one does the tool look better made?',
    calm: 'In which one does the tool stay out of the way of the design under review?',
  };
  const ab = about.replace('The picture is a screenshot', 'Both pictures are screenshots');
  const pairs = await pool(files(round).filter((s) => files(base).includes(s)), 3, async (s) => {
    const ask = async (one, two) => {
      const { answers } = await callJev({ state: { first: 'IMG_ONE_SHOT', second: 'IMG_TWO_SHOT' }, images: { IMG_ONE_SHOT: join(dirOf(one), `${s}.png`), IMG_TWO_SHOT: join(dirOf(two), `${s}.png`) },
        questions: Object.fromEntries(Object.entries(asks).map(([k, q]) => [k, { type: 'choice', instructions: `${ab} ${q}`, criteria: { first: 'The tool in `first`.', second: 'The tool in `second`.' } }])) });
      return Object.fromEntries(Object.keys(asks).map((k) => [k, answers[k]?.probabilities?.second ?? NaN]));
    };
    // Both orders, so a lean towards the first or second picture cancels out.
    const [f, b] = await Promise.all([ask(base, round), ask(round, base)]);
    return [s, Object.fromEntries(Object.keys(asks).map((k) => [k, (f[k] + 1 - b[k]) / 2]))];
  });
  const ak = Object.keys(asks);
  console.log(`\n${round} against ${base} (chance that ${round} wins; near 0.50 is a tie)\n  ${'state'.padEnd(12)}${ak.map((k) => k.padStart(9)).join('')}`);
  for (const [s, a] of pairs) console.log(`  ${s.padEnd(12)}${ak.map((k) => a[k].toFixed(2).padStart(9)).join('')}`);
  console.log(`  ${'mean'.padEnd(12)}${ak.map((k) => mean(pairs.map(([, a]) => a[k])).toFixed(2).padStart(9)).join('')}`);
  log({ round, vs: base, pairs: Object.fromEntries(pairs) });
}

async function pool(list, n, fn) {
  const out = []; let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < list.length) { const k = i++; out[k] = await fn(list[k]); } }));
  return out;
}
