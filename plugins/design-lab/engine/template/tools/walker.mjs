// A small browser a walker agent drives one command at a time, the way a person would:
// it only sees what's on screen, and acts on numbered controls.
//
//   node tools/walker.mjs start <session> <url> <viewport from lab.json> [shotsDir]
//   node tools/walker.mjs <session> look
//   node tools/walker.mjs <session> click <n>
//   node tools/walker.mjs <session> type <n> "<text>"
//   node tools/walker.mjs <session> press <Key>
//   node tools/walker.mjs <session> scroll up|down
//   node tools/walker.mjs <session> shot <label>
//   node tools/walker.mjs <session> stop
//
// "start" runs a background server for the session, which stops by itself after 15 idle minutes.
// Every action is logged to stages/tmp/walker/<session>.log.jsonl with "changed": whether anything
// on screen changed. An action that changed nothing says so, and three in a row add a warning
// (tools/walks-summary.mjs counts them as dead clicks).
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { appendFileSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_VIEWPORT, LAB, VIEWPORTS, ensureDir, playwright, viewportOptions } from './lib.mjs';

const SESSIONS = ensureDir(join(LAB, 'stages/tmp/walker'));
const sessionFile = (s) => join(SESSIONS, `${s}.json`);
const [first, ...rest] = process.argv.slice(2);

async function startSession([session, url, viewport = DEFAULT_VIEWPORT, shotsDir]) {
  if (!session || !url) throw new Error(`usage: walker.mjs start <session> <url> <${Object.keys(VIEWPORTS).join('|')}> [shotsDir]`);
  rmSync(sessionFile(session), { force: true });
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), 'serve', session, url, viewport, shotsDir ?? join(SESSIONS, session)], { detached: true, stdio: 'ignore' });
  child.unref();
  for (let i = 0; i < 100 && !existsSync(sessionFile(session)); i++) await new Promise((r) => setTimeout(r, 150));
  if (!existsSync(sessionFile(session))) throw new Error('walker server did not start');
  console.log(await send(session, 'look', []));
}

async function send(session, cmd, args) {
  if (!existsSync(sessionFile(session))) throw new Error(`no session "${session}". Run start first.`);
  const { port } = JSON.parse(readFileSync(sessionFile(session), 'utf8'));
  const res = await fetch(`http://127.0.0.1:${port}/`, { method: 'POST', body: JSON.stringify({ cmd, args }) });
  return res.text();
}

// Runs inside the page. Numbers every control that is on screen and collects the text a person can see.
function snapshot() {
  const vw = innerWidth, vh = innerHeight;
  const onScreen = (r) => r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < vh && r.left < vw;
  const visible = (el) => { const s = getComputedStyle(el); return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05; };
  document.querySelectorAll('[data-walk-ref]').forEach((el) => el.removeAttribute('data-walk-ref'));
  const sel = 'a[href],button,input,select,textarea,summary,[contenteditable="true"],[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[role=radio],[role=switch],[role=option],[role=slider],[onclick],[tabindex]:not([tabindex="-1"])';
  const controls = [];
  let below = 0;
  for (const el of document.querySelectorAll(sel)) {
    if (!visible(el)) continue;
    const r = el.getBoundingClientRect();
    if (!onScreen(r)) { if (r.top >= vh) below++; continue; }
    const n = controls.length + 1;
    el.setAttribute('data-walk-ref', String(n));
    const role = el.getAttribute('role') || (el.tagName === 'A' ? 'link' : el.tagName === 'INPUT' ? `input:${el.type}` : el.tagName.toLowerCase());
    const lab = el.labels?.[0];
    const label = lab ? ([...lab.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' ').trim() || lab.innerText) : '';
    const own = el.tagName === 'SELECT' ? '' : el.innerText;
    const name = (el.getAttribute('aria-label') || label || own || el.getAttribute('placeholder') || el.getAttribute('title') || el.getAttribute('name') || '').trim().replace(/\s+/g, ' ').slice(0, 80);
    const state = [el.disabled && 'disabled', el.checked && 'checked', el.getAttribute('aria-pressed') === 'true' && 'pressed', el.getAttribute('aria-selected') === 'true' && 'selected', el.getAttribute('aria-expanded') === 'true' && 'expanded'].filter(Boolean).join(', ');
    const value = 'value' in el && el.value && !['button', 'submit'].includes(el.type) ? ` = "${String(el.value).slice(0, 40)}"` : '';
    controls.push(`[${n}] ${role} "${name}"${value}${state ? ` (${state})` : ''}`);
  }
  const text = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const t = walker.currentNode.textContent.trim();
    const p = walker.currentNode.parentElement;
    if (!t || !p || !visible(p)) continue;
    if (onScreen(p.getBoundingClientRect())) text.push(t.replace(/\s+/g, ' '));
  }
  const scrollable = document.scrollingElement.scrollHeight > vh + 4;
  return [
    `Screen ${vw}×${vh}${location.hash ? ` at ${location.hash}` : ''}${scrollable ? `, page scrolls (${Math.round(scrollY)} of ${document.scrollingElement.scrollHeight - vh}px)` : ''}`,
    '',
    'You see:',
    text.join(' | ').slice(0, 3500),
    '',
    'Controls on screen:',
    ...controls,
    below ? `(${below} more controls below the fold)` : '',
  ].join('\n');
}

// Runs inside the page. What a person sees, as one string: the hash, the visible text, the controls
// with their values and states, and the scroll position. Unlike snapshot() it touches nothing, so
// taking it before an action can't renumber the controls the walker is about to use.
function screenKey() {
  const vw = innerWidth, vh = innerHeight;
  const onScreen = (r) => r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < vh && r.left < vw;
  const visible = (el) => { const s = getComputedStyle(el); return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05; };
  const sel = 'a[href],button,input,select,textarea,summary,[contenteditable="true"],[role],[onclick],[tabindex]';
  const controls = [];
  for (const el of document.querySelectorAll(sel)) {
    if (!visible(el) || !onScreen(el.getBoundingClientRect())) continue;
    controls.push([el.tagName, el.getAttribute('role'), el.getAttribute('aria-label'), el.innerText?.slice(0, 80), 'value' in el ? el.value : '', el.checked, el.disabled, el.getAttribute('aria-pressed'), el.getAttribute('aria-selected'), el.getAttribute('aria-expanded')].join('\u0001'));
  }
  const text = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const t = walker.currentNode.textContent.trim();
    const p = walker.currentNode.parentElement;
    if (t && p && visible(p) && onScreen(p.getBoundingClientRect())) text.push(t);
  }
  return [location.hash, Math.round(scrollX), Math.round(scrollY), text.join('\u0002'), controls.join('\u0002')].join('\u0003');
}

async function serveSession([session, url, viewport, shotsDir]) {
  const { chromium } = playwright();
  const browser = await chromium.launch();
  const page = await browser.newPage(viewportOptions(viewport));
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url.startsWith('/') ? `file://${resolve(url)}` : url, { waitUntil: 'load' });
  await page.waitForTimeout(250);
  const log = join(SESSIONS, `${session}.log.jsonl`);
  writeFileSync(log, ''); // a fresh log per session, so a re-run walk doesn't count the last one's dead clicks
  let actions = 0;
  let unchangedStreak = 0;
  const screenHash = async () => createHash('sha1').update(await page.evaluate(screenKey).catch(() => '')).digest('hex');
  let idle;
  const bump = () => { clearTimeout(idle); idle = setTimeout(stop, 15 * 60 * 1000); };
  async function stop() { await browser.close().catch(() => {}); rmSync(sessionFile(session), { force: true }); process.exit(0); }
  const target = (n) => page.locator(`[data-walk-ref="${n}"]`).first();

  const server = createServer(async (req, res) => {
    bump();
    let body = '';
    for await (const chunk of req) body += chunk;
    const { cmd, args = [] } = JSON.parse(body || '{}');
    let out;
    const isAction = ['click', 'type', 'press', 'scroll'].includes(cmd);
    const prevHash = isAction ? await screenHash() : null;
    try {
      if (cmd === 'look') out = await page.evaluate(snapshot);
      else if (cmd === 'stop') { res.end(`stopped after ${actions} actions`); appendFileSync(log, JSON.stringify({ cmd }) + '\n'); return stop(); }
      else if (cmd === 'shot') {
        ensureDir(shotsDir);
        const p = join(shotsDir, `${args[0] ?? `shot-${actions}`}.png`);
        await page.screenshot({ path: p });
        out = `saved ${p}`;
      } else {
        actions += 1;
        if (cmd === 'click') await target(args[0]).click({ timeout: 3000 });
        else if (cmd === 'type') {
          const el = target(args[0]);
          const editable = await el.evaluate((e) => ['INPUT', 'TEXTAREA'].includes(e.tagName) || e.isContentEditable);
          if (editable) await el.fill(args.slice(1).join(' '), { timeout: 3000 });
          else { await el.click({ timeout: 3000 }); await page.keyboard.type(args.slice(1).join(' ')); }
        } else if (cmd === 'press') await page.keyboard.press(args[0]);
        else if (cmd === 'scroll') await page.mouse.wheel(0, args[0] === 'up' ? -600 : 600);
        else throw new Error(`unknown command ${cmd}`);
        await page.waitForTimeout(300);
        out = `Action ${actions}: ${cmd} ${args.join(' ')} — done.\n\n${await page.evaluate(snapshot)}`;
      }
    } catch (e) {
      out = `That didn't work: ${e.message.split('\n')[0]}\n\n${await page.evaluate(snapshot).catch(() => '')}`;
    }
    let changed;
    if (isAction) {
      changed = (await screenHash()) !== prevHash;
      unchangedStreak = changed ? 0 : unchangedStreak + 1;
      if (!changed) out += '\n\nNothing on screen changed.';
      if (unchangedStreak >= 3) out += '\nWarning: 3 actions in a row changed nothing on screen. Try another path or give up.';
    }
    if (errors.length) out += `\n\n(The page reported ${errors.length} script error(s).)`;
    appendFileSync(log, JSON.stringify(isAction ? { cmd, args, actions, changed } : { cmd, args, actions }) + '\n');
    res.end(out);
  });
  server.listen(0, '127.0.0.1', () => {
    writeFileSync(sessionFile(session), JSON.stringify({ port: server.address().port, pid: process.pid }));
    bump();
  });
}

try {
  if (first === 'start') await startSession(rest);
  else if (first === 'serve') await serveSession(rest);
  else if (first && rest.length) console.log(await send(first, rest[0], rest.slice(1)));
  else { console.error('usage: walker.mjs start <session> <url> <viewport> [shotsDir] | <session> <command> [args]'); process.exit(2); }
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
