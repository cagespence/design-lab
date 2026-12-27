// A private headless browser a walker agent drives one command at a time, the way a person would.
//
//   node tools/walker.mjs start <session> <url> <viewport> [shotsDir]
//   node tools/walker.mjs <session> look
//   node tools/walker.mjs <session> click <n>
//   node tools/walker.mjs <session> type <n> "<text>"
//   node tools/walker.mjs <session> press <Key>
//   node tools/walker.mjs <session> scroll up|down
//   node tools/walker.mjs <session> goto <hash-or-url>     (switch scenario route in a grouped persona session)
//   node tools/walker.mjs <session> profile <name>         (switch window.gateSetDataProfile(name) if present)
//   node tools/walker.mjs <session> shot <label>
//   node tools/walker.mjs <session> stop
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { appendFileSync, existsSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DEFAULT_VIEWPORT, LAB, VIEWPORTS, ensureDir, playwright, viewportOptions } from './lib.mjs';
import { protectedHit } from './guard.mjs';

function realOr(p) {
  let cur = resolve(p);
  const rest = [];
  while (!existsSync(cur) && dirname(cur) !== cur) {
    rest.unshift(basename(cur));
    cur = dirname(cur);
  }
  try { return join(realpathSync(cur), ...rest); } catch { return resolve(p); }
}
const inside = (p, root) => {
  const r = relative(root, p);
  return r === '' || (!r.startsWith('..') && !isAbsolute(r));
};
const strictlyInside = (p, root) => {
  const r = relative(root, p);
  return r !== '' && !r.startsWith('..') && !isAbsolute(r);
};

const STAGES_REAL = realOr(join(LAB, 'stages'));
const FORBIDDEN_STAGES = ['gates', 'runs', 'decisions'].map((d) => realOr(join(LAB, 'stages', d)));
// In the live loop's folder pictures go only where agents write: work/, options/, heard/, fresh/ (see guard.mjs).
const isForbidden = (p) => FORBIDDEN_STAGES.some((f) => inside(p, f)) || !!protectedHit(p);
const SESSION_RE = /^[a-zA-Z0-9._-]+$/;

function validateSession(session) {
  const s = String(session ?? '');
  if (!s || !SESSION_RE.test(s) || s === '.' || s.includes('..')) {
    throw new Error(`Invalid session name "${session}": use only letters, digits, ".", "_", or "-" (no "/" or "..").`);
  }
  return s;
}

function validateShotsDir(shotsDir) {
  const s = String(shotsDir ?? '').trim();
  let candidate;
  if (isAbsolute(s)) {
    candidate = s;
  } else if (/^(?:\.\/)?stages(?:\/|$)/.test(s)) {
    candidate = resolve(LAB, s);
  } else {
    const cwdCand = realOr(resolve(s));
    candidate = strictlyInside(cwdCand, STAGES_REAL) && !isForbidden(cwdCand)
      ? cwdCand
      : resolve(LAB, s);
  }
  const resolved = realOr(candidate);
  if (!strictlyInside(resolved, STAGES_REAL)) {
    throw new Error(`Invalid shotsDir "${shotsDir}": must be strictly inside stages/ (${STAGES_REAL}).`);
  }
  const hit = FORBIDDEN_STAGES.find((f) => inside(resolved, f));
  if (hit) {
    throw new Error(`Invalid shotsDir "${shotsDir}": cannot write inside protected folder (${relative(LAB, hit)}).`);
  }
  if (isForbidden(resolved)) throw new Error(`Invalid shotsDir "${shotsDir}": cannot write inside protected folder (${protectedHit(resolved)}).`);
  return resolved;
}

function validateNavUrl(raw, { allowHash = false, baseUrl = null } = {}) {
  const s = String(raw ?? '').trim();
  if (!s) throw new Error('Navigation URL/path is required.');
  if (allowHash && s.startsWith('#')) {
    if (!baseUrl) throw new Error('Cannot navigate to hash without an active page.');
    return `${baseUrl}${s}`;
  }
  let filePath;
  let search = '';
  let hash = '';
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) {
    if (!/^file:\/\//i.test(s)) {
      throw new Error(`Blocked URL "${s}": walker only opens local files inside stages/.`);
    }
    let parsed;
    try { parsed = new URL(s); } catch { throw new Error(`Malformed file URL "${s}".`); }
    if (parsed.hostname && parsed.hostname !== 'localhost') {
      throw new Error(`Blocked remote file URL "${s}".`);
    }
    search = parsed.search;
    hash = parsed.hash;
    const clean = new URL(parsed.href);
    clean.search = '';
    clean.hash = '';
    filePath = fileURLToPath(clean);
  } else {
    const hashIdx = s.indexOf('#');
    const pathPart = hashIdx >= 0 ? s.slice(0, hashIdx) : s;
    hash = hashIdx >= 0 ? s.slice(hashIdx) : '';
    const cwdCand = resolve(pathPart);
    filePath = existsSync(cwdCand) ? cwdCand : resolve(LAB, pathPart);
  }
  const real = realOr(filePath);
  if (!strictlyInside(real, STAGES_REAL) || FORBIDDEN_STAGES.some((f) => inside(real, f))) {
    throw new Error(`Blocked path "${raw}": walker may only open files inside stages/ (excluding gates, runs, decisions).`);
  }
  return `${pathToFileURL(real).href}${search}${hash}`;
}

const SESSIONS = ensureDir(join(LAB, 'stages/tmp/walker'));
const sessionFile = (s) => join(SESSIONS, `${validateSession(s)}.json`);
const [first, ...rest] = process.argv.slice(2);

async function startSession([session, url, viewport = DEFAULT_VIEWPORT, shotsDir]) {
  if (!session || !url) throw new Error(`usage: walker.mjs start <session> <url> <${Object.keys(VIEWPORTS).join('|')}> [shotsDir]`);
  const safeSession = validateSession(session);
  const safeUrl = validateNavUrl(url);
  const safeShotsDir = validateShotsDir(shotsDir ?? join(SESSIONS, safeSession));
  rmSync(sessionFile(safeSession), { force: true });
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), 'serve', safeSession, safeUrl, viewport, safeShotsDir], { detached: true, stdio: 'ignore' });
  child.unref();
  for (let i = 0; i < 100 && !existsSync(sessionFile(safeSession)); i++) await new Promise((r) => setTimeout(r, 150));
  if (!existsSync(sessionFile(safeSession))) throw new Error('walker server did not start');
  console.log(await send(safeSession, 'look', []));
}

async function send(session, cmd, args) {
  const safeSession = validateSession(session);
  if (cmd === 'goto') {
    const dest = String(args[0] ?? '').trim();
    if (!dest.startsWith('#')) validateNavUrl(dest);
  }
  if (!existsSync(sessionFile(safeSession))) throw new Error(`no session "${safeSession}". Run start first.`);
  const { port } = JSON.parse(readFileSync(sessionFile(safeSession), 'utf8'));
  const res = await fetch(`http://127.0.0.1:${port}/`, { method: 'POST', body: JSON.stringify({ cmd, args }) });
  const text = await res.text();
  if (!res.ok) throw new Error(text || `walker request failed (${res.status})`);
  return text;
}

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
  const safeSession = validateSession(session);
  const navUrl = validateNavUrl(url);
  const safeShotsDir = validateShotsDir(shotsDir ?? join(SESSIONS, safeSession));
  const { chromium } = playwright();
  const browser = await chromium.launch();
  const page = await browser.newPage(viewportOptions(viewport));
  const errors = [];
  const parsedNav = new URL(navUrl);
  const initialHash = parsedNav.hash;
  parsedNav.hash = '';
  let baseUrl = parsedNav.href;
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(navUrl, { waitUntil: 'load' });
  await page.waitForTimeout(250);
  const log = join(SESSIONS, `${safeSession}.log.jsonl`);
  writeFileSync(log, '');
  let actions = 0;
  let unchangedStreak = 0;
  let currentScenario = (initialHash.match(/^#(s\d+)/) ?? [])[1] ?? null;
  const screenHash = async () => createHash('sha1').update(await page.evaluate(screenKey).catch(() => '')).digest('hex');
  let idle;
  const bump = () => { clearTimeout(idle); idle = setTimeout(stop, 15 * 60 * 1000); };
  async function stop() { await browser.close().catch(() => {}); rmSync(sessionFile(safeSession), { force: true }); process.exit(0); }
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
      else if (cmd === 'stop') { res.end(`stopped after ${actions} actions`); appendFileSync(log, JSON.stringify({ cmd, scenario: currentScenario }) + '\n'); return stop(); }
      else if (cmd === 'shot') {
        const label = String(args[0] ?? `shot-${actions}`);
        if (!SESSION_RE.test(label) || label === '.' || label.includes('..')) {
          res.writeHead(403);
          return res.end(`Invalid shot label "${label}": use only letters, digits, ".", "_", or "-".`);
        }
        ensureDir(safeShotsDir);
        const p = join(safeShotsDir, `${label}.png`);
        if (!strictlyInside(realOr(p), safeShotsDir)) {
          res.writeHead(403);
          return res.end(`Blocked shot path "${label}": escapes shotsDir.`);
        }
        await page.screenshot({ path: p });
        out = `saved ${p}`;
      } else if (cmd === 'goto') {
        const dest = String(args[0] ?? '');
        let targetUrl;
        try {
          targetUrl = validateNavUrl(dest, { allowHash: true, baseUrl });
        } catch (err) {
          res.writeHead(403);
          return res.end(err.message);
        }
        if (!dest.trim().startsWith('#')) {
          const parsedDest = new URL(targetUrl);
          parsedDest.hash = '';
          baseUrl = parsedDest.href;
        }
        currentScenario = (new URL(targetUrl).hash.match(/^#(s\d+)/i) ?? [])[1] ?? currentScenario;
        unchangedStreak = 0;
        await page.goto(targetUrl, { waitUntil: 'load' });
        await page.waitForTimeout(250);
        out = `Navigated to ${dest}\n\n${await page.evaluate(snapshot)}`;
      } else if (cmd === 'profile') {
        const prof = String(args[0] ?? 'typical');
        const ok = await page.evaluate((p) => {
          if (typeof window.gateSetDataProfile !== 'function') return false;
          window.gateSetDataProfile(p);
          return true;
        }, prof);
        await page.waitForTimeout(200);
        out = ok ? `Switched data profile to "${prof}".\n\n${await page.evaluate(snapshot)}` : `This prototype does not expose window.gateSetDataProfile().`;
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
    appendFileSync(log, JSON.stringify(isAction ? { cmd, args, actions, changed, scenario: currentScenario } : { cmd, args, actions, scenario: currentScenario }) + '\n');
    res.end(out);
  });
  server.listen(0, '127.0.0.1', () => {
    writeFileSync(sessionFile(safeSession), JSON.stringify({ port: server.address().port, pid: process.pid }));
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
