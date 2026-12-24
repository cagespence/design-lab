// Can someone who has never seen the board find its tools? Jev plays that person on the running
// board: it gets a goal in plain words, a picture of the window and a close-up of everything that can
// be pressed, picks one, the board really presses it, and it looks again, until the goal is met or it
// has pressed four things. It never sees names, tooltips or code, so an icon has to speak for itself.
//
//   node look/find.mjs <round> [--app <built app>] [--only goal,goal]
//
// The pictures show the invented trip planner only (lab.mjs) and go to TypeSafe.
import { spawn } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { ENGINE, makeLab } from './lab.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const [round, ...rest] = process.argv.slice(2);
const flag = (n) => { const i = rest.indexOf(`--${n}`); return i < 0 ? null : rest[i + 1]; };
if (!round) { console.error('usage: find.mjs <round> [--app dir] [--only goal,goal]'); process.exit(2); }
const MOST = 4;

const has = (id) => (p) => p.getByTestId(id).count().then((n) => n > 0);
const inProto = (p, fn) => p.getByTestId('proto').evaluate(fn).catch(() => null);
// From: where the person is. Goal: what they want, in words the board doesn't use where possible.
// Done: whether the board got there, read from what it shows. Best: the fewest presses.
const GOALS = {
  version: ['proto', 'The designers made more than one version of how the days are listed. See a different version of the list.', (p) => inProto(p, (f) => [...f.contentDocument.querySelectorAll('[data-var-slot=days] > [data-var-opt]')].findIndex((e) => !e.hidden) > 0)],
  comment: ['proto', 'Write a remark about the "Swap a day" button in the design.', has('notecard')],
  speak: ['proto', 'You would rather say your thoughts out loud than type them.', has('voice-pill')],
  over: ['proto', 'You clicked around in the prototype. Start it over from the beginning.', (p) => inProto(p, (f) => !f.contentWindow.__used)],
  stills: ['proto', 'Instead of the working prototype, look at still pictures of its screens.', has('frame-stage')],
  jump: ['proto', 'Skip ahead to the screen called "Shared with four people" without clicking through the design.', (p) => inProto(p, (f) => /s01-shared/.test(f.contentWindow.location.hash))],
  alone: ['proto', 'Open the prototype by itself in a new browser tab.', (p) => p.context().pages().length > 1],
  other: ['proto', 'There is a second design for the same situation. Switch to that one.', async (p) => (await p.getByTestId('card-dir').textContent().catch(() => '')) === 'Ask first'],
  beside: ['proto', 'See both designs next to each other.', has('across')],
  who: ['proto', 'You forgot what the person in this scenario is trying to do. Read it.', has('scenario')],
  idea: ['proto', 'Read about the idea behind this design.', has('info-pop')],
  next: ['proto', 'Move on to the next scenario.', async (p) => /s02/.test(await inProto(p, (f) => f.contentWindow.location.hash) ?? '')],
  agents: ['proto', 'Read what the AI reviewers thought of this design.', has('agent-note')],
  mine: ['proto', 'Read the notes you wrote earlier.', has('notes-panel')],
  back: ['proto', 'Leave this prototype and go back to the overview.', async (p) => !(await has('card')(p))],
  closer: ['canvas', 'Everything is a bit small. Make it all bigger.', async (p) => (await p.evaluate(() => window.__z)) < (await p.locator('.cv-f').first().boundingBox()).width - 4],
  grid: ['canvas', 'You would rather see this as a simple grid of tiles.', (p) => p.locator('.grid .tile').count().then((n) => n > 0)],
  hide: ['canvas', 'You only care about the design "Plan first". Hide the other one.', async (p) => (await p.locator('.cv-f').count()) > 0 && (await p.locator('.cv-f[data-frame^="f2-ask"]').count()) === 0],
  round: ['canvas', 'Find out what you are being asked to decide in this review.', (p) => p.locator('.gate-pop').count().then((n) => n > 0)],
  send: ['proto', 'You are done reviewing. Hand in your feedback.', has('submitted')],
};

const only = flag('only')?.split(',');
const goals = Object.entries(GOALS).filter(([k]) => !only || only.includes(k));
const CACHE = join(ENGINE, 'template/stages'), had = existsSync(CACHE);
const out = join(HERE, 'rounds', `find-${round}`); rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), 'board-find-')), lab = join(tmp, 'lab');
const browser = await chromium.launch();
const servers = new Set();
try {
  const { callJev } = await import(join(ENGINE, 'template/tools/decide.mjs'));
  const jev = async (q) => { for (let i = 0; ; i++) try { return await callJev(q); } catch (e) { if (i > 2 || /HTTP 4/.test(e.message)) throw e; await new Promise((r) => setTimeout(r, 700 * (i + 1))); } };
  await makeLab(lab, browser);
  let port = 7100 + Math.floor(Math.random() * 200);
  // Every goal gets a lab of its own, so nothing pressed on the way to one is there for the next.
  const serve = async (key) => {
    const own = join(tmp, key), at = port++; cpSync(lab, own, { recursive: true });
    const server = spawn(process.execPath, [join(ENGINE, 'template/tools/board.mjs'), '--lab', own, '--port', String(at), ...(flag('app') ? ['--app', resolve(flag('app'))] : [])], { stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, DESIGN_LAB_VOICE_MOCK: '1' } });
    servers.add(server);
    await new Promise((ok, no) => { server.stdout.once('data', ok); server.once('exit', (c) => no(new Error(`server exited ${c}`))); });
    return { server, base: `http://127.0.0.1:${at}` };
  };

  const go = async ([key, [from, goal, done]]) => {
    const { server, base } = await serve(key);
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
    await ctx.addInitScript(() => { try { localStorage.setItem('gate-board:home', 'canvas'); } catch { /* frames */ } });
    const p = await ctx.newPage(); p.setDefaultTimeout(6000);
    const trail = []; let met = false, seen = 0;
    try {
      await p.goto(base); await p.getByTestId('canvas').waitFor(); await p.waitForTimeout(500);
      if (from === 'proto') {
        await p.locator('[data-frame="f2-plan-s01-draft-desktop"]').click(); await p.getByTestId('cv-run').click();
        await p.frameLocator('[data-testid=proto]').locator('h1').waitFor(); await p.waitForTimeout(400);
        await inProto(p, (f) => { f.contentWindow.__used = true; });
        await p.mouse.move(700, 450); await p.keyboard.press('Shift'); // the arrival card has been read
        await p.waitForTimeout(100);
      } else { await p.keyboard.press('Shift'); await p.waitForTimeout(100); await p.evaluate(() => { window.__z = document.querySelector('.cv-f').getBoundingClientRect().width; }); }
      for (let i = 0; i < MOST && !met; i++) {
        const list = await p.evaluate(controls);
        if (!i) seen = list.filter((c) => !c.design).length;
        const shot = join(out, `${key}-${i + 1}.png`); await p.screenshot({ path: shot });
        const images = { IMG_WINDOW_SHOT: shot }, looks = {};
        for (const c of list) {
          const f = join(out, `${key}-${i + 1}-c${c.n}.png`), x = Math.max(0, c.l - 3), y = Math.max(0, c.t - 3);
          await p.screenshot({ path: f, clip: { x, y, width: Math.min(1440 - x, Math.min(c.w, 420) + 6), height: Math.min(900 - y, Math.min(c.h, 200) + 6) } });
          images[`IMG_LOOK_${String(c.n).padStart(3, '0')}`] = f;
          looks[`n${c.n}`] = { looks_like: `IMG_LOOK_${String(c.n).padStart(3, '0')}`, place: c.where };
        }
        const ask = (criteria) => ({ type: 'choice', criteria,
          instructions: 'A person is using a design review tool for the first time. The design under review fills the middle of `window`; the tool\'s own controls float around it. They want to reach `goal`. Each option is something they can press, shown as a close-up with its place in the window. Which one would they press next?' });
        // Asked in both orders, so a lean towards the first ones listed cancels out.
        const { answers } = await jev({ state: { goal, window: 'IMG_WINDOW_SHOT', already_pressed: trail.length ? trail.map((t) => `${t.says ? `“${t.says}”` : 'an icon'} at the ${t.where}, which did not get them there by itself`) : 'nothing yet' }, images, maxSide: 1440,
          questions: { a: ask(looks), b: ask(Object.fromEntries(Object.entries(looks).reverse())) } });
        const p2 = (k) => ((answers.a.probabilities?.[k] ?? 0) + (answers.b.probabilities?.[k] ?? 0)) / 2;
        const pick = [...list].sort((x, y) => p2(`n${y.n}`) - p2(`n${x.n}`))[0];
        trail.push({ says: pick.says, n: pick.n, where: pick.where, name: pick.name, p: +p2(`n${pick.n}`).toFixed(2) });
        await p.mouse.click(pick.x, pick.y); await p.waitForTimeout(550);
        met = !!(await done(p));
      }
    } catch (e) { trail.push({ name: `ERROR ${e.message.split('\n')[0]}` }); }
    await p.screenshot({ path: join(out, `${key}-end.png`) }).catch(() => {});
    await ctx.close(); server.kill(); servers.delete(server);
    return { key, met, seen, trail };
  };
  const res = await pool(goals, 5, go);
  const ok = res.filter((r) => r.met);
  console.log(`${round}: ${ok.length} of ${res.length} goals met, ${ok.filter((r) => r.trail.length === 1).length} on the first press; ${(ok.reduce((a, r) => a + r.trail.length, 0) / (ok.length || 1)).toFixed(1)} presses when met; ${Math.max(...res.filter((r) => GOALS[r.key][0] === 'proto').map((r) => r.seen), 0)} controls around the prototype`);
  for (const r of res) console.log(`  ${r.met ? 'yes' : 'NO '} ${r.key.padEnd(8)}${r.trail.map((t) => `${t.name || '?'} (${t.p ?? '-'})`).join('  >  ')}`);
  writeFileSync(join(out, 'result.json'), JSON.stringify(res, null, 1));
  appendFileSync(join(HERE, 'rounds', 'find.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), round, met: ok.length, of: res.length, goals: Object.fromEntries(res.map((r) => [r.key, r.met ? r.trail.length : 0])) })}\n`);
} finally { for (const x of servers) x.kill(); await browser.close(); rmSync(tmp, { recursive: true, force: true }); if (!had) rmSync(CACHE, { recursive: true, force: true }); }

// Everything that can be pressed right now, the board's and the design's, with only its place in words.
function controls() {
  const found = [], Q = 'button, a[href], [role=button], [role=radio], [role=menuitem], [role=slider], label.check, textarea, input';
  const add = (e, dx, dy, k, design) => {
    const r = e.getBoundingClientRect(); if (r.width < 6 || r.height < 6) return;
    const x = dx + (r.x + r.width / 2) * k, y = dy + (r.y + r.height / 2) * k;
    if (x < 2 || y < 2 || x > innerWidth - 2 || y > innerHeight - 2) return;
    const top = document.elementFromPoint(x, y);
    if (design ? top?.dataset.testid !== 'proto' && top?.dataset.testid !== 'hit' : !(top && (e === top || e.contains(top) || top.contains(e) && top.matches(Q)))) return;
    if (found.some((f) => f.e !== e && f.e.contains?.(e))) return;
    const off = e.disabled || e.getAttribute('aria-disabled') === 'true' || e.hasAttribute('data-disabled');
    const v = y < innerHeight / 3 ? 'top' : y > innerHeight * 2 / 3 ? 'bottom' : 'middle', h = x < innerWidth / 3 ? 'left' : x > innerWidth * 2 / 3 ? 'right' : 'center';
    found.push({ e, x, y, l: dx + r.x * k, t: dy + r.y * k, w: r.width * k, h: r.height * k, off, design, says: (e.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 40), where: `${v} ${h} of the window`, name: `${design ? 'design: ' : ''}${(e.getAttribute('aria-label') || e.innerText || e.placeholder || e.dataset.testid || '').replace(/\s+/g, ' ').trim().slice(0, 44)}` });
  };
  for (const e of document.querySelectorAll(Q)) if (!e.closest('[inert]')) add(e, 0, 0, 1, false);
  const f = document.querySelector('[data-testid=proto]');
  if (f?.contentDocument) { const b = f.getBoundingClientRect(); for (const e of f.contentDocument.querySelectorAll('button')) add(e, b.x, b.y, b.width / f.contentWindow.innerWidth, true); }
  return found.filter((c) => !c.off).map(({ e, off, ...c }, i) => ({ n: i + 1, ...c }));
}
async function pool(list, n, fn) {
  const res = []; let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < list.length) { const k = i++; res[k] = await fn(list[k]); } }));
  return res;
}
