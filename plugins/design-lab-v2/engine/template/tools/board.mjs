// The gate board's local server. Serves the board app, every gate's data, full-resolution frames,
// and live prototypes on one origin (127.0.0.1), and saves live gate feedback + crops + variations + voice.
//
//   node tools/board.mjs [--port 4317] [--lab <folder>] [--app <folder>] [--share]
//
// --share also opens it to the internet through a throwaway Cloudflare tunnel (cloudflared), for a phone or
// someone elsewhere. The link it prints carries a key; without it every request is refused. Whoever has the
// link can read the lab's gates and leave notes. It ends with this process.
import { createServer } from 'node:http';
import { createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, statSync, watch, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { createVoice } from './voice.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const LAB = realpathSync(resolve(arg('lab', join(HERE, '..'))));
const APP = resolve(arg('app', join(HERE, '..', 'board', 'app')));
const START_PORT = Number(arg('port', process.env.BOARD_PORT ?? 4317));
const HOST = '127.0.0.1';

const NAME = /^[a-z0-9][a-z0-9-]*$/;
const SERVED = ['stages', 'board'];
const MAX_FEEDBACK = 20 * 1024 * 1024;
const MAX_CROP = 15 * 1024 * 1024;
const MAX_AUDIO = 2 * 1024 * 1024;
const voice = createVoice({ lab: LAB, toolsDir: HERE });

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf', '.mp4': 'video/mp4', '.webm': 'video/webm',
};

const gatesDir = join(LAB, 'board', 'gates');
const feedbackDir = join(LAB, 'stages', 'gates');
const feedbackPath = (gate) => join(feedbackDir, `${gate}.feedback.json`);
const variationsPath = (gate) => join(feedbackDir, `${gate}.variations.json`);

function readJson(path) { return JSON.parse(readFileSync(path, 'utf8')); }

function gateData(gate) {
  if (!NAME.test(gate)) return null;
  const path = join(gatesDir, gate, 'gate.json');
  return existsSync(path) ? readJson(path) : null;
}

function listGates() {
  if (!existsSync(gatesDir)) return { live: null, gates: [] };
  const gates = [];
  for (const id of readdirSync(gatesDir).sort()) {
    if (!NAME.test(id)) continue;
    let g;
    try { g = gateData(id); } catch { continue; }
    if (!g) continue;
    let fb = null;
    try { if (existsSync(feedbackPath(id))) fb = readJson(feedbackPath(id)); } catch { /* ignore */ }
    gates.push({
      id, title: g.title ?? id, stage: g.stage ?? null, round: g.round ?? null, lab_name: g.lab_name ?? null, status: g.status ?? null,
      published_at: g.published_at ?? null, submitted: !!fb?.submitted, submitted_at: fb?.submitted_at ?? null, saved_at: fb?.saved_at ?? null,
    });
  }
  const live = gates.filter((g) => g.status === 'live').sort((a, b) => String(b.published_at ?? '').localeCompare(String(a.published_at ?? '')))[0]?.id ?? null;
  for (const g of gates) g.live = g.id === live;
  return { live, gates };
}

const liveGate = () => listGates().live;

function emptyFeedback(gate) {
  return { format: 1, gate, submitted: false, submitted_at: null, saved_at: null, notes: [], picks: [] };
}
function readFeedbackText(gate) {
  const path = feedbackPath(gate);
  return existsSync(path) ? readFileSync(path, 'utf8') : JSON.stringify(emptyFeedback(gate));
}
function emptyVariations(gate) {
  return { gate, status: 'idle', requests: [] };
}
function readVariationsText(gate) {
  const path = variationsPath(gate);
  return existsSync(path) ? readFileSync(path, 'utf8') : JSON.stringify(emptyVariations(gate));
}

function labFile(relPath) {
  let decoded;
  try { decoded = decodeURIComponent(relPath); } catch { return null; }
  if (decoded.includes('\0') || decoded.startsWith('/') || decoded.includes('\\')) return null;
  const parts = decoded.split('/').filter(Boolean);
  if (parts.some((p) => p === '..' || p === '.' || p.startsWith('.'))) return null;
  const clean = parts.join('/');
  if (!SERVED.some((root) => clean === root || clean.startsWith(root + '/'))) return null;
  const abs = resolve(LAB, clean);
  if (!existsSync(abs)) return { missing: true };
  let real;
  try { real = realpathSync(abs); } catch { return null; }
  if (!SERVED.some((root) => { const r = join(LAB, root); return real === r || real.startsWith(r + sep); })) return null;
  const st = statSync(real);
  if (st.isDirectory()) {
    const index = join(real, 'index.html');
    if (!existsSync(index)) return { missing: true };
    let realIndex;
    try { realIndex = realpathSync(index); } catch { return null; }
    if (!SERVED.some((root) => { const r = join(LAB, root); return realIndex === r || realIndex.startsWith(r + sep); })) return null;
    return { path: realIndex, dir: true };
  }
  return { path: real, stat: st };
}

function sendFile(res, path, { cache = 'no-cache' } = {}) {
  const st = statSync(path);
  res.writeHead(200, {
    'content-type': TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream',
    'content-length': st.size,
    'cache-control': cache,
    'x-content-type-options': 'nosniff',
  });
  createReadStream(path).pipe(res);
}

function writeWhole(path, data) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = join(dirname(path), `.${randomBytes(6).toString('hex')}.tmp`);
  writeFileSync(tmp, data);
  renameSync(tmp, path);
}

function readBody(req, limit) {
  return new Promise((ok, fail) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > limit) { fail(Object.assign(new Error('too large'), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => ok(Buffer.concat(chunks)));
    req.on('error', fail);
  });
}

function checkFeedback(doc, gate) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return 'not an object';
  if (doc.format !== 1) return 'format must be 1';
  if (doc.gate !== gate) return `gate must be "${gate}"`;
  if (!Array.isArray(doc.notes)) return 'notes must be an array';
  if (!Array.isArray(doc.picks)) return 'picks must be an array';
  if (typeof doc.submitted !== 'boolean') return 'submitted must be true or false';
  if (doc.variants != null && (typeof doc.variants !== 'object' || Array.isArray(doc.variants))) return 'variants must be an object';
  for (const n of doc.notes) {
    if (!n || typeof n.id !== 'string' || !NAME.test(n.id)) return `note id ${JSON.stringify(n?.id)} is not allowed`;
    if (typeof n.about !== 'object' || n.about === null) return `note ${n.id} has no about`;
    if (typeof n.text !== 'string') return `note ${n.id} has no text`;
  }
  return null;
}

const listeners = new Map();
const lastSent = new Map();
const lastGateSent = new Map();
const lastVarSent = new Map();

function broadcastSse(gate, eventName, payloadText) {
  const set = listeners.get(gate);
  if (!set?.size) return;
  const data = `event: ${eventName}\ndata: ${payloadText}\n\n`;
  for (const res of [...set]) {
    try {
      if (res.destroyed || res.writableEnded) { set.delete(res); continue; }
      res.write(data);
    } catch {
      set.delete(res);
    }
  }
}

function announce(gate) {
  const set = listeners.get(gate);
  if (!set?.size) return;
  let compact;
  try { compact = JSON.stringify(JSON.parse(readFeedbackText(gate))); } catch { return; }
  if (lastSent.get(gate) === compact) return;
  lastSent.set(gate, compact);
  broadcastSse(gate, 'feedback', compact);
}
function announceGate(gate) {
  const set = listeners.get(gate);
  if (!set?.size) return;
  const path = join(gatesDir, gate, 'gate.json');
  if (!existsSync(path)) return;
  let compact;
  try { compact = JSON.stringify(JSON.parse(readFileSync(path, 'utf8'))); } catch { return; }
  if (lastGateSent.get(gate) === compact) return;
  lastGateSent.set(gate, compact);
  broadcastSse(gate, 'gate', compact);
}
function announceVariations(gate) {
  const set = listeners.get(gate);
  if (!set?.size) return;
  let compact;
  try { compact = JSON.stringify(JSON.parse(readVariationsText(gate))); } catch { return; }
  if (lastVarSent.get(gate) === compact) return;
  lastVarSent.set(gate, compact);
  broadcastSse(gate, 'variations', compact);
}

let watching = false;
const gateWatchers = new Map();
function watchFeedback(gate) {
  if (!watching) {
    mkdirSync(feedbackDir, { recursive: true });
    watching = true;
    const timers = new Map();
    watch(feedbackDir, (_, name) => {
      const s = String(name ?? '');
      const mf = /^([a-z0-9][a-z0-9-]*)\.feedback\.json$/.exec(s);
      if (mf) { clearTimeout(timers.get(`f:${mf[1]}`)); timers.set(`f:${mf[1]}`, setTimeout(() => announce(mf[1]), 40)); return; }
      const mv = /^([a-z0-9][a-z0-9-]*)\.variations\.json$/.exec(s);
      if (mv) { clearTimeout(timers.get(`v:${mv[1]}`)); timers.set(`v:${mv[1]}`, setTimeout(() => announceVariations(mv[1]), 40)); }
    });
  }
  if (gate && !gateWatchers.has(gate)) {
    const dir = join(gatesDir, gate);
    if (existsSync(dir)) {
      let timer = null;
      const w = watch(dir, (_, name) => {
        if (name && String(name) !== 'gate.json') return;
        clearTimeout(timer);
        timer = setTimeout(() => announceGate(gate), 40);
      });
      gateWatchers.set(gate, w);
    }
  }
}

function json(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-length': Buffer.byteLength(text) });
  res.end(text);
}
const fail = (res, status, error) => json(res, status, { error });

let PORT = START_PORT;
const shared = { host: null, key: randomBytes(18).toString('base64url') };
const sameKey = (k) => { const a = Buffer.from(String(k ?? '')), b = Buffer.from(shared.key); return a.length === b.length && timingSafeEqual(a, b); };

function share(port) {
  const tunnel = spawn('cloudflared', ['tunnel', '--config', '/dev/null', '--url', `http://${HOST}:${port}`], { stdio: ['ignore', 'ignore', 'pipe'] });
  process.on('exit', () => tunnel.kill());
  tunnel.on('error', (e) => console.error(`board: can't share it, cloudflared didn't start (${e.code ?? e.message})`));
  tunnel.on('exit', () => { if (shared.host) console.error('board: the shared link has ended'); shared.host = null; });
  let log = '';
  tunnel.stderr.on('data', (d) => {
    if (shared.host) return;
    log = (log + d).slice(-8000);
    const host = /https:\/\/([a-z0-9-]+\.trycloudflare\.com)/.exec(log)?.[1];
    if (host) { shared.host = host; console.log(`shared: https://${host}/?key=${shared.key}`); }
  });
}

// A throwaway tunnel holds a stream back until it ends, so over the link the page asks for its events
// instead: the same stream, handed over in pieces, each answer sent as soon as there is something in it.
const polls = new Map();
function poll(req, res, url) {
  const id = `${url.pathname}|${url.searchParams.get('poll')}`;
  let p = polls.get(id);
  if (!p) {
    if (polls.size >= 40) return fail(res, 503, 'too many open pages');
    p = { text: '', waiting: null, idle: null, from: Object.assign(new EventEmitter(), { method: 'GET', headers: req.headers, url: url.pathname }) };
    p.give = () => { const r = p.waiting; if (!r) return; p.waiting = null; clearTimeout(p.timer); const text = p.text; p.text = ''; r.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }); r.end(text); };
    p.to = { headersSent: true, destroyed: false, writableEnded: false, on: () => p.to, once: () => p.to, writeHead: () => p.to, flushHeaders() {}, write: (s) => { p.text += s; if (p.waiting) setTimeout(p.give, 20); return true; }, end() { p.to.writableEnded = true; p.give(); } };
    polls.set(id, p);
    handle(p.from, p.to).catch(() => p.to.end());
  }
  clearTimeout(p.idle);
  p.idle = setTimeout(() => { p.to.destroyed = true; p.from.emit('close'); polls.delete(id); }, 45000);
  p.give(); // an older question from the same page
  p.waiting = res;
  p.timer = setTimeout(p.give, p.text ? 0 : 20000);
  res.on('close', () => { if (p.waiting === res) { p.waiting = null; clearTimeout(p.timer); } });
}
function allowed(req) {
  const host = req.headers.host ?? '';
  if (shared.host && host === shared.host) {
    const origin = req.headers.origin;
    if (origin ? origin !== `https://${shared.host}` : req.method !== 'GET' && req.method !== 'HEAD') return false;
    return sameKey(/(?:^|;\s*)gate_key=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1]);
  }
  if (host !== `${HOST}:${PORT}` && host !== `localhost:${PORT}`) return false;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const origin = req.headers.origin;
    if (origin && origin !== `http://${HOST}:${PORT}` && origin !== `http://localhost:${PORT}`) return false;
  }
  return true;
}

async function handle(req, res) {
  const url = new URL(req.url, `http://${HOST}`);
  if (shared.host && req.headers.host === shared.host && url.pathname === '/' && sameKey(url.searchParams.get('key'))) {
    res.writeHead(302, { 'set-cookie': `gate_key=${shared.key}; Path=/; HttpOnly; Secure; SameSite=Lax`, location: '/', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
    return res.end();
  }
  if (!allowed(req)) return fail(res, 403, 'not allowed from this origin');
  if (req.method === 'GET' && url.searchParams.has('poll') && /^\/api\/gates\/.+\/events$/.test(url.pathname)) return poll(req, res, url);
  const path = url.pathname;
  const parts = path.split('/').filter(Boolean);

  if (parts[0] === 'api') {
    if (parts[1] === 'voice' && parts[2] === 'status' && parts.length === 3 && req.method === 'GET') { await voice.prepare(); return json(res, 200, voice.status()); }
    if (parts[1] !== 'gates') return fail(res, 404, 'no such endpoint');
    if (parts.length === 2 && req.method === 'GET') return json(res, 200, listGates());
    const gate = parts[2];
    if (!NAME.test(gate ?? '')) return fail(res, 400, 'bad gate name');
    let data;
    try { data = gateData(gate); } catch (e) { return fail(res, 500, `gate.json can't be read: ${e.message}`); }
    if (!data) return fail(res, 404, `no gate ${gate}`);

    if (parts.length === 3 && req.method === 'GET') return json(res, 200, data);

    if (parts[3] === 'feedback' && parts.length === 4) {
      if (req.method === 'GET') {
        let text;
        try { text = readFeedbackText(gate); JSON.parse(text); } catch (e) { return fail(res, 500, `feedback can't be read: ${e.message}`); }
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
        return res.end(text);
      }
      if (req.method === 'PUT') {
        if (liveGate() !== gate) return fail(res, 409, `${gate} is not the live gate; earlier gates are read-only`);
        let doc;
        try { doc = JSON.parse((await readBody(req, MAX_FEEDBACK)).toString('utf8')); } catch (e) { return fail(res, e.status ?? 400, e.status ? 'too large' : 'not JSON'); }
        const bad = checkFeedback(doc, gate);
        if (bad) return fail(res, 400, bad);
        writeWhole(feedbackPath(gate), JSON.stringify(doc, null, 2) + '\n');
        return json(res, 200, { ok: true, saved_at: doc.saved_at ?? null });
      }
      return fail(res, 405, 'GET or PUT');
    }

    if (parts[3] === 'feedback' && parts[4] === 'events' && parts.length === 5 && req.method === 'GET') {
      watchFeedback(gate);
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
      res.write('retry: 2000\n\n');
      if (!listeners.has(gate)) listeners.set(gate, new Set());
      listeners.get(gate).add(res);
      const ping = setInterval(() => {
        try {
          if (res.destroyed || res.writableEnded) { clearInterval(ping); listeners.get(gate)?.delete(res); return; }
          res.write(': ping\n\n');
        } catch { clearInterval(ping); listeners.get(gate)?.delete(res); }
      }, 25000);
      req.on('close', () => { clearInterval(ping); listeners.get(gate)?.delete(res); });
      return;
    }

    if (parts[3] === 'variations' && parts.length === 4 && req.method === 'GET') {
      let text;
      try { text = readVariationsText(gate); JSON.parse(text); } catch (e) { return fail(res, 500, `variations status can't be read: ${e.message}`); }
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(text);
    }

    if (parts[3] === 'variations' && parts[4] === 'request' && parts.length === 5 && req.method === 'POST') {
      if (liveGate() !== gate) return fail(res, 409, `${gate} is not the live gate; earlier gates are read-only`);
      let body = {};
      try { const raw = (await readBody(req, MAX_FEEDBACK)).toString('utf8').trim(); if (raw) body = JSON.parse(raw); } catch (e) { return fail(res, e.status ?? 400, e.status ? 'too large' : 'not JSON'); }
      let fb;
      try { fb = JSON.parse(readFeedbackText(gate)); } catch { fb = emptyFeedback(gate); }
      const fulfilled = new Set(data.fulfilled_notes ?? []);
      const wanted = Array.isArray(body.noteIds) ? new Set(body.noteIds) : null;
      const requests = (fb.notes ?? [])
        .filter((n) => n?.kind === 'variations' && !fulfilled.has(n.id) && (!wanted || wanted.has(n.id)))
        .map((n) => ({
          id: n.id, ...(n.number != null ? { number: n.number } : {}), direction: n.about?.direction ?? null,
          scenario: n.about?.scenario ?? null, text: (n.text ?? '').trim(), about: n.about ?? {}, ...(n.crop ? { crop: n.crop } : {}),
        }));
      if (!requests.length) return fail(res, 400, 'No pending variation marks to request');
      const doc = { gate, status: 'requested', requested_at: new Date().toISOString(), revision: data.revision ?? 1, requests };
      writeWhole(variationsPath(gate), JSON.stringify(doc, null, 2) + '\n');
      announceVariations(gate);
      return json(res, 200, doc);
    }

    if (parts[3] === 'crops' && parts.length === 5 && req.method === 'PUT') {
      const m = /^([a-z0-9][a-z0-9-]*)\.png$/.exec(parts[4]);
      if (!m) return fail(res, 400, 'bad note id');
      if (liveGate() !== gate) return fail(res, 409, `${gate} is not the live gate; earlier gates are read-only`);
      let body;
      try { body = await readBody(req, MAX_CROP); } catch (e) { return fail(res, e.status ?? 400, 'too large'); }
      if (body.length < 8 || body.readUInt32BE(0) !== 0x89504e47) return fail(res, 400, 'not a PNG');
      writeWhole(join(feedbackDir, `${gate}.crops`, `${m[1]}.png`), body);
      return json(res, 200, { ok: true, crop: `stages/gates/${gate}.crops/${m[1]}.png` });
    }

    if (parts[3] === 'voice' && parts.length === 5) {
      const action = parts[4];
      if (action === 'events' && req.method === 'GET') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
        res.write('retry: 2000\n\n');
        const unsub = voice.subscribe(gate, res);
        const ping = setInterval(() => {
          try {
            if (res.destroyed || res.writableEnded) { clearInterval(ping); unsub(); return; }
            res.write(': ping\n\n');
          } catch { clearInterval(ping); unsub(); }
        }, 25000);
        req.on('close', () => { clearInterval(ping); unsub(); });
        return;
      }
      if (req.method !== 'POST') return fail(res, 405, 'POST');
      if (liveGate() !== gate) return fail(res, 409, `${gate} is not the live gate; earlier gates are read-only`);
      if (action === 'start') { await voice.prepare(); const r = voice.start(gate); return json(res, r.ok ? 200 : 503, r); }
      if (action === 'audio') {
        let body;
        try { body = await readBody(req, MAX_AUDIO); } catch (e) { return fail(res, e.status ?? 400, 'too large'); }
        voice.feedAudio(gate, Number(req.headers['x-voice-time'] ?? '0'), body);
        res.writeHead(204);
        return res.end();
      }
      if (action === 'cut') return json(res, 200, voice.cut(gate));
      if (action === 'stop') return json(res, 200, await voice.stop(gate));
      if (action === 'log') {
        let body; try { body = JSON.parse((await readBody(req, MAX_FEEDBACK)).toString('utf8')); } catch { return fail(res, 400, 'not JSON'); }
        voice.recordClientLog(gate, body);
        return json(res, 200, { ok: true });
      }
      if (action === 'clean') {
        let body; try { body = JSON.parse((await readBody(req, MAX_FEEDBACK)).toString('utf8')); } catch { return fail(res, 400, 'not JSON'); }
        try { const r = await voice.clean(gate, body, data); return json(res, r.ok ? 200 : 503, r); } catch (e) { return fail(res, 500, e.message); }
      }
      if (action === 'mock' && process.env.DESIGN_LAB_VOICE_MOCK === '1') {
        let body; try { body = JSON.parse((await readBody(req, MAX_FEEDBACK)).toString('utf8')); } catch { return fail(res, 400, 'not JSON'); }
        return json(res, 200, voice.injectMock(gate, body));
      }
      return fail(res, 404, 'no such voice endpoint');
    }
    return fail(res, 404, 'no such endpoint');
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, 'read-only');

  if (parts[0] === 'files' || parts[0] === 'stages') {
    const relPath = parts[0] === 'files' ? path.slice('/files/'.length) : path.slice(1);
    const f = labFile(relPath);
    if (!f) return fail(res, 403, 'not served');
    if (f.missing) return fail(res, 404, 'not found');
    if (f.dir && !path.endsWith('/')) { res.writeHead(301, { location: path + '/' + url.search }); return res.end(); }
    return sendFile(res, f.path);
  }

  let appRel;
  try {
    appRel = decodeURIComponent(path).replace(/^\/+/, '');
  } catch {
    return fail(res, 400, 'malformed path');
  }
  if (!appRel.split('/').some((p) => p === '..' || p.startsWith('.'))) {
    const abs = resolve(APP, appRel || 'index.html');
    if (abs.startsWith(APP + sep) && existsSync(abs) && statSync(abs).isFile()) {
      return sendFile(res, abs, { cache: appRel.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' });
    }
  }
  const index = join(APP, 'index.html');
  if (!existsSync(index)) return fail(res, 500, `the board isn't built: no ${index}`);
  return sendFile(res, index);
}

function listen(port, tries = 20) {
  const server = createServer((req, res) => {
    handle(req, res).catch((e) => { if (!res.headersSent) fail(res, 500, e.message); else res.end(); });
  });
  server.on('error', (e) => {
    if (e.code === 'EADDRINUSE' && tries > 0) return listen(port + 1, tries - 1);
    console.error(`board: ${e.message}`); process.exit(1);
  });
  server.listen(port, HOST, () => {
    PORT = port;
    const { live } = listGates();
    console.log(`http://${HOST}:${port}/`);
    if (process.argv.includes('--share')) share(port);
    console.error(`board: serving ${LAB}${live ? `, live gate ${live}` : ', no gate live'}`);
  });
}

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { voice.shutdown(); process.exit(0); });
process.on('exit', () => voice.shutdown());
listen(START_PORT);
