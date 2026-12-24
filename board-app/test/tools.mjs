// The tools: one bar in one place on every view, and notes that behave while the design is in use.
//
//   node test/tools.mjs        (run `npm run build` first)
//
// Drives the built board on the neutral lab in look/lab.mjs, with the pretend microphone.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { ENGINE, makeLab } from '../look/lab.mjs';

const PORT = 5900 + Math.floor(Math.random() * 300), BASE = `http://127.0.0.1:${PORT}`;
const results = []; let failed = 0;
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, what, ms = 4000) {
  const end = Date.now() + ms;
  for (;;) { try { if (await fn()) return; } catch { /* retry */ } if (Date.now() > end) throw new Error(`timed out: ${what}`); await sleep(50); }
}
const browser = await chromium.launch();
const lab = mkdtempSync(join(tmpdir(), 'design-lab-tools-'));
let server; const errors = [];
try {
  await makeLab(lab, browser);
  server = spawn(process.execPath, [join(ENGINE, 'template/tools/board.mjs'), '--lab', lab, '--port', String(PORT)], { env: { ...process.env, DESIGN_LAB_VOICE_MOCK: '1' }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok, no) => { server.stdout.once('data', ok); server.once('exit', (c) => no(new Error(`server exited ${c}`))); });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const page = await ctx.newPage(); page.setDefaultTimeout(6000);
  page.on('pageerror', (e) => errors.push(e.message));
  const T = (id) => page.getByTestId(id);
  const proto = page.frameLocator('[data-testid=proto]');
  const notes = () => { const f = join(lab, 'stages/gates/gate-2.feedback.json'); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')).notes : []; };
  const home = async () => { await page.goto(BASE); await T('canvas').waitFor(); };
  const run = async (key = 's01-draft', dir = 'f2-plan') => { await home(); await page.locator(`[data-frame="${dir}-${key}-desktop"]`).click(); await T('cv-run').click(); await proto.locator('h1').waitFor(); };
  const boxOf = async (sel) => proto.locator(sel).boundingBox();
  async function check(name, fn) {
    try { await fn(); results.push(`ok   ${name}`); }
    catch (e) { failed++; results.push(`FAIL ${name}\n     ${String(e.message).split('\n')[0]}`); }
  }

  await check('the page arrives with every button in place', async () => {
    await page.route('**/api/voice/status', async (r) => { await sleep(700); await r.continue(); });
    await home(); assert(await T('talk').count(), 'Talk is there from the start');
    await page.unrouteAll({ behavior: 'wait' });
  });
  await check('Talk, Comment and Notes sit in the same place on every view, talking or not', async () => {
    const at = async (c) => Object.fromEntries(await Promise.all([['talk', c ? 'card-talk' : 'talk'], ['comment', c ? 'comment' : 'cv-comment'], ['notes', c ? 'card-count' : 'count']].map(async ([k, id]) => { const b = await T(id).boundingBox(); return [k, `${Math.round(b.x)},${Math.round(b.y)},${Math.round(b.width)}`]; })));
    await home(); await T('talk').waitFor();
    const seen = { canvas: await at(false) };
    await page.locator('[data-frame="f2-plan-s01-draft-desktop"]').click(); await T('cv-run').waitFor();
    seen.frame = await at(false);
    await T('cv-run').click(); await proto.locator('h1').waitFor();
    seen.prototype = await at(true);
    await T('card-agents').click(); seen.panel = await at(true); await T('card-agents').click();
    await T('card-talk').click(); await T('voice-pill').waitFor(); seen.talking = await at(true); await T('card-talk').click();
    const kinds = new Set(Object.values(seen).map((x) => JSON.stringify(x)));
    assert(kinds.size === 1, JSON.stringify(seen));
  });

  await check('tooltips are a few words on one line', async () => {
    const seen = {};
    const tips = async (where) => {
      for (const b of await page.locator('[data-slot="tooltip-trigger"]:visible:not([data-disabled])').all()) {
        await b.hover(); const tip = page.locator('[data-slot="tooltip-content"][data-open]').last(); await tip.waitFor(); await sleep(60);
        const text = await tip.innerText(), box = await tip.boundingBox(); seen[text.replace(/\s+/g, ' ')] = 1;
        assert(text.length <= 32 && box.width <= 260 && box.height <= 40, `${where}: "${text}" is ${text.length} letters, ${Math.round(box.width)} by ${Math.round(box.height)}`);
      }
    };
    await home(); await T('talk').waitFor(); await tips('canvas');
    await run(); await tips('prototype');
    if (process.env.SHOW) console.log(Object.keys(seen).join(' | '));
  });

  await check('a reply to an agent keeps its field while it is typed', async () => {
    await run(); await T('card-agents').click();
    await T('agent-reply').first().click();
    await page.keyboard.type('Not now, tell me next time', { delay: 5 });
    await page.keyboard.press('Enter');
    await waitFor(() => notes().some((n) => n.text === 'Not now, tell me next time' && n.about.agent_note), 'the whole reply saved');
    assert(await T('voice-pill').count() === 0, 'no letter started a tool');
  });

  await check('answering, then replying, writes one note', async () => {
    const li = T('agent-note').nth(1);
    await li.getByTestId('agent-agree').click();
    await li.getByTestId('agent-reply').click();
    await page.keyboard.type('Yes, the amount matters', { delay: 5 }); await page.keyboard.press('Enter');
    await waitFor(() => notes().some((n) => n.text === 'Yes, the amount matters' && n.about.agent_note.response === 'agree'), 'both on one note');
  });

  await check('a pin stays with its element while the prototype is used, and comes back with its screen', async () => {
    await run(); await T('comment').click();
    const b = await boxOf('#swap'); await page.mouse.click(b.x + 20, b.y + 10);
    assert((await page.locator('.nc-t').textContent()).includes('Swap a day'), 'the note names the button');
    await page.keyboard.type('Say which day'); await page.keyboard.press('Enter');
    await T('comment').click();
    await waitFor(async () => await T('pin').count() === 1, 'pin shown');
    await page.keyboard.press(']');
    await waitFor(async () => await T('pin').count() === 1, 'still there with another variation');
    await proto.locator('#share').click();
    await waitFor(async () => /Shared/.test(await proto.locator('h1').textContent()), 'moved on');
    await waitFor(async () => await T('pin').count() === 0, 'gone with its screen');
    await page.evaluate(() => { document.querySelector('[data-testid=proto]').contentWindow.location.hash = '#s01-draft'; });
    await waitFor(async () => await T('pin').count() === 1, 'back with its screen, without a restart');
  });

  await check('another direction, and frames or prototype, keep the moment', async () => {
    await run('s01-swap');
    await T('where-dir').click(); await page.getByRole('menuitem', { name: 'Ask first' }).click();
    await waitFor(async () => /s01-swap/.test(await T('proto').evaluate((f) => f.contentWindow.location.hash)), 'the same screen in the other direction');
    await T('start').click(); await T('to-frames').click();
    await waitFor(async () => await T('pos').textContent() === '3 of 4', 'the same screen as a frame');
    await T('next').click();
    await page.getByTestId('to-proto').click();
    await waitFor(async () => /s01-shared/.test(await T('proto').evaluate((f) => f.contentWindow.location.hash)), 'and back to it running');
  });

  await check('the place it started from follows the prototype', async () => {
    await run(); await proto.locator('#share').click();
    await waitFor(async () => /Shared with four/.test(await T('start').getAttribute('data-now')), 'names the screen it is on');
  });

  await check('tabbing through the canvas never scrolls the page under it', async () => {
    await home();
    for (let i = 0; i < 34; i++) await page.keyboard.press('Tab');
    const s = await T('canvas').evaluate((e) => { const o = []; for (let x = e; x; x = x.parentElement) o.push(x.scrollLeft, x.scrollTop); return o; });
    assert(s.every((v) => v === 0), `scrolled ${s}`);
    const seen = await page.evaluate(() => { const a = document.activeElement, r = a.getBoundingClientRect(); return !a.closest('.cv-w') || (r.right > 0 && r.left < innerWidth && r.bottom > 48 && r.top < innerHeight - 48); });
    assert(seen, 'the focused frame is in view');
  });

  await check('only the note being spoken into shows its microphone on', async () => {
    await run(); await T('card-count').click();
    await T('card-talk').click(); await T('voice-pill').waitFor();
    assert(await page.locator('.micb[aria-pressed=true]').count() === 0, 'talking to the scenario lights no note');
    assert(/This scenario/.test(await T('voice-target').textContent()), 'says where the words go');
    await T('slot-label').click(); await T('slot-row-note').first().click();
    await waitFor(async () => await page.locator('.micb[aria-pressed=true]').count() === 1, 'the open note is lit, alone');
    await T('note-close').click(); await T('card-talk').click();
  });

  await check('a deleted note comes back with Undo', async () => {
    await run(); const n = notes().length;
    await T('pin').click(); await T('note-delete').click();
    await waitFor(() => notes().length === n - 1, 'deleted');
    await T('undo').click();
    await waitFor(() => notes().length === n && notes().some((x) => x.text === 'Say which day'), 'back as it was');
  });

  await check('variations: one list with every option a press away; the keys flip and say what shows; its note button always starts a new one', async () => {
    await run(); await T('slot-label').click();
    await T('slot-list').locator('[data-slot-row=days] [data-opt=cards]').click();
    await waitFor(async () => await proto.locator('.cards').isVisible(), 'shows the option');
    assert(await T('slot-list').isVisible(), 'the list stays open to compare');
    await page.keyboard.press('Escape'); assert(await T('card').count() === 1, 'Escape puts the list away, not the design');
    await page.keyboard.press(']'); await waitFor(async () => /3\/3\s*First three/.test(await T('flipped').textContent()), 'says what it landed on');
    for (const t of ['One', 'Two']) { await T('slot-label').click(); await T('slot-list').locator('[data-slot-row=days]').getByTestId('slot-row-note').click(); assert(await T('note-text').inputValue() === '', 'starts empty'); await page.keyboard.type(t); await page.keyboard.press('Enter'); }
    await waitFor(() => ['One', 'Two'].every((t) => notes().some((n) => n.text === t && n.about.slot === 'days')), 'two notes on it');
    await waitFor(async () => {
      const r = await page.locator('.boxm .pin').evaluateAll((e) => e.map((x) => { const b = x.getBoundingClientRect(); return [b.x, b.y]; }));
      return r.length === 3 && r.every((a, i) => r.every((b, k) => i === k || Math.hypot(a[0] - b[0], a[1] - b[1]) >= 20));
    }, 'their numbers sit side by side');
  });

  const say = async (id, start, text) => {
    for (const ev of [{ type: 'speech_start', t: start }, { type: 'speech_end', id, start, end: start + 0.5 }, { type: 'line', id, start, end: start + 0.5, text, filler: false }]) {
      const r = await fetch(`${BASE}/api/gates/gate-2/voice/mock`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(ev) }); assert(r.ok, `mock ${r.status}`);
    }
  };
  const altClick = async (sel) => { const b = await boxOf(sel); await page.keyboard.down('Alt'); await page.mouse.move(b.x + 9, b.y + 9); await page.mouse.click(b.x + 10, b.y + 9); await page.keyboard.up('Alt'); await T('notecard').waitFor(); };

  await check('words typed after Disagree are the reason, not shortcuts', async () => {
    await run(); await T('card-agents').click();
    await T('agent-note').nth(2).getByTestId('agent-disagree').click(); await sleep(120);
    await page.keyboard.type('not now, too early to change', { delay: 5 }); await page.keyboard.press('Enter');
    await waitFor(() => notes().some((n) => n.text === 'not now, too early to change' && n.about.agent_note?.response === 'disagree'), 'saved with the answer');
    assert(await T('voice-pill').count() === 0 && await T('card-panel').isVisible(), 'nothing else happened');
  });

  await check('a remark on one thing ends when it goes quiet and the mouse has left; the next words go to the scenario', async () => {
    await run(); await T('card-talk').click(); await T('voice-pill').waitFor(); const t0 = Date.now(); const now = () => (Date.now() - t0) / 1000;
    await altClick('#swap'); await say(1, now(), 'This should say which day.');
    await waitFor(async () => /which day/.test(await T('note-text').inputValue()), 'in the note');
    await sleep(2600); assert(await T('notecard').count() === 1, 'stays while the mouse is on it');
    const h = await boxOf('h1'); await page.mouse.move(h.x + 5, h.y + 5); await page.mouse.move(h.x + 9, h.y + 9);
    await waitFor(async () => await T('notecard').count() === 0, 'let go');
    await say(2, now(), 'The list reads well.');
    await waitFor(async () => /list reads well/.test(await T('voice-last').textContent()), 'captioned');
    await waitFor(() => notes().some((n) => /list reads well/.test(n.text) && !n.about.element), 'on the scenario');
    assert(notes().find((n) => /which day\./.test(n.text)).about.element.label.includes('Swap'), 'the remark on the button');
    await T('card-talk').click();
    await waitFor(async () => (await T('toast').textContent()).startsWith('2 notes saved'), 'counts this recording only');
    await T('card-talk').click(); await T('voice-pill').waitFor(); await T('card-talk').click();
    await waitFor(async () => (await T('toast').textContent()).startsWith('Nothing heard'), 'and says when it heard nothing');
  });

  await check('a pin never moves to another control that takes its place', async () => {
    await run('s01-swap');
    await altClick('#share'); await page.keyboard.type('Who with?'); await page.keyboard.press('Enter');
    const at = async () => { const p = page.locator('.pin[aria-label*="Who with"]'); return await p.count() ? Math.round((await p.boundingBox()).y) : null; };
    await waitFor(async () => await at() != null, 'pinned'); const y = await at();
    await proto.locator('#share').evaluate((el) => { el.id = ''; const b = el.cloneNode(); b.id = 'share'; b.textContent = 'Rebuild'; el.before(b); }); await page.mouse.move(400, 300); await proto.locator('h1').click();
    await waitFor(async () => await at() > y + 8, 'still on Share trip');
    await proto.locator('button', { hasText: 'Share trip' }).evaluate((el) => el.remove()); await proto.locator('h1').click();
    await waitFor(async () => await at() == null, 'gone with it');
  });

  await check('Escape works from inside the prototype', async () => {
    await run(); await proto.locator('h1').click(); await page.keyboard.press('c');
    await waitFor(async () => await T('comment').getAttribute('aria-pressed') === 'true', 'commenting');
    await page.keyboard.press('Escape'); await waitFor(async () => await T('comment').getAttribute('aria-pressed') === 'false', 'stopped');
    await page.keyboard.press('Escape'); await waitFor(async () => await T('card').count() === 0, 'and out');
  });

  await check('throwing a note away can be undone', async () => {
    await run(); await altClick('#swap'); await page.keyboard.type('Thrown by mistake'); await T('note-close').click();
    await sleep(150); assert(!notes().some((n) => n.text === 'Thrown by mistake'), 'not saved');
    await T('undo').click(); await waitFor(() => notes().some((n) => n.text === 'Thrown by mistake' && n.about.element), 'back, on its element');
  });

  await check('opening the notes shows the design smaller, not in another layout; reloading stays put', async () => {
    await run(); const w = () => T('proto').evaluate((f) => f.contentWindow.innerWidth);
    const before = await w(); await T('card-agents').click(); await T('card-panel').waitFor(); await sleep(100);
    assert(await w() === before, `${before} became ${await w()}`);
    const b = await boxOf('#swap'); await altClick('#swap'); assert((await page.locator('.nc-t').textContent()).includes('Swap'), 'still picks the right thing'); await T('note-close').click();
    await page.reload(); await proto.locator('h1').waitFor(); assert(await T('card').count() === 1 && b, 'still here');
  });

  await check('the agents are one click from a frame on the canvas, and every direction starts with the screen you were on', async () => {
    await home(); await page.locator('[data-frame="f2-plan-s01-draft-desktop"]').click();
    await T('card-agents').click(); await T('card-panel').waitFor(); await proto.locator('h1').waitFor(); await T('agent-pin').first().waitFor();
    await T('where-dir').click(); await T('to-across').click();
    assert(await T('across-now').locator('.th').count() === 2, 'one from each');
  });

  await check('narrow window: nothing in the bars is cut off or overlaps', async () => {
    for (const [w, panel] of [[1180, false], [1180, true], [1024, false]]) {
      await page.setViewportSize({ width: w, height: 760 });
      await run(); if (panel) await T('card-count').click();
      const bad = await page.evaluate(() => { const o = []; for (const bar of document.querySelectorAll('.top, .dock')) { const kids = [...bar.querySelectorAll('button:not([aria-hidden]), a')].map((e) => [e, e.getBoundingClientRect()]).filter(([, r]) => r.width > 0).sort((a, b) => a[1].x - b[1].x); kids.forEach(([e, r], i) => { const name = e.getAttribute('aria-label') ?? e.textContent; if (r.right > innerWidth + 1) o.push(`off: ${name}`); if (i && r.left < kids[i - 1][1].right - 1) o.push(`over: ${name}`); }); } return o; });
      assert(!bad.length, `${w}px${panel ? ' with notes' : ''}: ${bad.join('; ')}`);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  await check('scenarios go by their title; the first time, and on request, it tells the whole story', async () => {
    await page.evaluate(() => sessionStorage.clear()); await run();
    assert(/Plan a first trip.*1 of 2 scenarios/.test(await T('where-scn').textContent()), await T('where-scn').textContent());
    assert(/no idea where to go/.test(await T('arrival').textContent()), 'told on arrival');
    await sleep(450); await T('where-scn').click();
    const said = await T('scenario').textContent();
    assert(/Robin/.test(said) && /no idea where to go/.test(said) && /Return to a plan/.test(said), said);
  });

  await check('a gate says which words are too long, name no job, or only mean something in the lab', async () => {
    const { ownerWords, LIMITS } = await import(join(ENGINE, 'template/tools/words.mjs'));
    const long = 'word '.repeat(LIMITS.caption + 1);
    const has = (g) => ownerWords(g).map((x) => `${x.kind}: ${x.why}`).join(' | ');
    assert(has({ ask: 'Pick one to build', scenarios: [{ id: 's01', person: 'Robin', goal: 'Plan six days', title: 'Plan a trip' }], items: [{ name: 'Plan first', frames: [{ caption: 'A first plan' }] }] }) === '', 'short words pass');
    const bad = has({ ask: 'Pick f0-10 or the other', scenarios: [{ id: 's01', person: 'Robin', goal: 'x', title: 'Robin plans' }, { id: 's02', person: 'Robin', goal: 'y' }], items: [{ frames: [{ caption: long }], prototype_starts: [{ scenario: 's01', caption: 'Same' }, { scenario: 's01', caption: 'Same' }] }] });
    for (const x of ['ask: uses a lab id', 'scenario title: names the person', 'scenario title: missing', 'caption: used twice', `caption: over ${LIMITS.caption}`]) assert(bad.includes(x), `${x} not in ${bad}`);
  });

  await check('no page errors', async () => assert(!errors.length, errors.join(' | ')));
} finally {
  server?.kill(); await browser.close(); rmSync(lab, { recursive: true, force: true });
}
console.log(results.join('\n'));
console.log(failed ? `\n${failed} failed` : '\nAll passed.');
process.exit(failed ? 1 : 0);
