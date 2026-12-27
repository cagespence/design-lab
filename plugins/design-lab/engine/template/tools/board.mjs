// The gate board's local server. Serves the board app, every gate's data, full-resolution frames,
// and live prototypes on one origin (127.0.0.1), and saves live gate feedback + crops + variations + voice.
//
//   node tools/board.mjs [--port 4317] [--lab <folder>] [--app <folder>] [--network] [--share]
//
// --network also opens it to this computer's own network (Wi-Fi), with no key: anyone on it can read the lab's
// gates and leave notes. A browser gives a page like that no microphone, so Talk isn't there.
// --share also opens it to the internet through a throwaway Cloudflare tunnel (cloudflared), for a phone or
// someone elsewhere. The link it prints carries a key; without it every request is refused. Whoever has the
// link can read the lab's gates and leave notes. It ends with this process.
import { createServer } from 'node:http';
import { closeSync, createReadStream, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, realpathSync, renameSync, statSync, watch, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { networkInterfaces, tmpdir } from 'node:os';
import zlib, { brotliCompressSync } from 'node:zlib';
import { EventEmitter } from 'node:events';
import { createVoice } from './voice.mjs';
import { act, isListening, publicLive, rulesPath, statOf } from './live-core.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const LAB = realpathSync(resolve(arg('lab', join(HERE, '..'))));
const APP = resolve(arg('app', join(HERE, '..', 'board', 'app')));
const START_PORT = Number(arg('port', process.env.BOARD_PORT ?? 4317));
const HOST = '127.0.0.1';
// This computer's address on its own network, not a VPN's: opened only with --network.
const LAN = process.argv.includes('--network') ? Object.entries(networkInterfaces()).filter(([n]) => /^(en|eth|wl)/.test(n)).flatMap(([, x]) => x)
  .find((x) => x.family === 'IPv4' && !x.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(x.address))?.address ?? null : null;

const NAME = /^[a-z0-9][a-z0-9-]*$/;
const SERVED = ['stages', 'board'];
const MAX_FEEDBACK = 20 * 1024 * 1024;
const MAX_CROP = 15 * 1024 * 1024;
const MAX_AUDIO = 2 * 1024 * 1024;
const voice = createVoice({ lab: LAB, toolsDir: HERE });
let voiceKnown = false; // whether talking works here, so the page can arrive with its Talk button
voice.prepare().then(() => { voiceKnown = true; }, () => {});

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
  // What the live loop's agents pass around, and work nobody has checked yet. (Any case: a Mac's disk doesn't mind.)
  if (/^stages\/live\/[^/]+\/(work|briefs|heard)(\/|$)/i.test(real.slice(LAB.length + 1).split(sep).join('/'))) return { missing: true };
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

// Text goes out compressed when the browser takes it, kept so each version is compressed once.
const TEXT = /^(text\/|application\/json|image\/svg)/;
const packed = new Map(); let packedSize = 0;
function pack(res, req, headers, body, key, level = 5) {
  const br = body.length > 1400 && TEXT.test(headers['content-type']) && /\bbr\b/.test(req.headers['accept-encoding'] ?? '');
  if (br) {
    let out = key && packed.get(key);
    if (!out) {
      out = brotliCompressSync(body, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: level } });
      if (key) { packed.set(key, out); packedSize += out.length; while (packedSize > 30e6) { const [k, v] = packed.entries().next().value; packed.delete(k); packedSize -= v.length; } }
    }
    body = out; headers['content-encoding'] = 'br';
  }
  res.writeHead(200, { ...headers, vary: 'accept-encoding', 'content-length': body.length });
  res.end(req.method === 'HEAD' ? undefined : body);
}
const sendJson = (req, res, body) => pack(res, req, { 'content-type': TYPES['.json'], 'cache-control': 'no-store' }, Buffer.from(JSON.stringify(body)), null, 4);

const FOREVER = 'private, max-age=31536000, immutable'; // for an address that carries the file's version
function sendFile(req, res, path, { cache = 'no-cache', level } = {}) {
  const st = statSync(path);
  const type = TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream';
  const etag = `W/"${st.size.toString(36)}-${Math.round(st.mtimeMs).toString(36)}"`;
  const headers = { 'content-type': type, 'cache-control': cache, etag, 'x-content-type-options': 'nosniff' };
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); return res.end(); }
  if (TEXT.test(type) && st.size < 8e6) return pack(res, req, headers, readFileSync(path), `${path}|${etag}`, level);
  res.writeHead(200, { ...headers, 'content-length': st.size });
  if (req.method === 'HEAD') return res.end();
  createReadStream(path).pipe(res);
}

// Small copies of the captures, for menus and the canvas: made on first use with macOS's own sips and
// kept in the system's temporary folder. Where it can't be made, the capture itself is sent.
const WIDTHS = [320, 960];
const PICTURE = /\.(png|jpe?g|webp|gif|avif)$/i;
const SMALL = join(tmpdir(), 'design-lab-pictures');
const making = new Map(), queue = []; let busy = 0, canShrink = process.platform === 'darwin';
function pngWidth(path) {
  const fd = openSync(path, 'r');
  try { const b = Buffer.alloc(24); return readSync(fd, b, 0, 24, 0) === 24 && b.toString('latin1', 1, 4) === 'PNG' ? b.readUInt32BE(16) : 0; } finally { closeSync(fd); }
}
function small(path, width) {
  if (!canShrink || extname(path).toLowerCase() !== '.png') return Promise.resolve(null);
  const st = statSync(path);
  const out = join(SMALL, `${createHash('sha1').update(`${path}|${st.mtimeMs}|${st.size}|${width}`).digest('hex')}.jpg`);
  if (existsSync(out)) return Promise.resolve(out);
  if (making.has(out)) return making.get(out);
  if (pngWidth(path) < width * 1.25) return Promise.resolve(null);
  const p = new Promise((done) => {
    queue.push(() => {
      const tmp = `${out}.${randomBytes(4).toString('hex')}.jpg`;
      mkdirSync(SMALL, { recursive: true, mode: 0o700 });
      execFile('/usr/bin/sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', width > 400 ? '84' : '80', '--resampleWidth', String(width), path, '--out', tmp], { timeout: 15000 }, (e) => {
        if (e?.code === 'ENOENT') canShrink = false;
        let ok = false; try { if (!e) { renameSync(tmp, out); ok = true; } } catch { /* the capture is sent instead */ }
        making.delete(out); busy--; next(); done(ok ? out : null);
      });
    });
  });
  making.set(out, p); next();
  return p;
}
function next() { while (busy < 3 && queue.length) { busy++; queue.shift()(); } }

// Each picture the gate names, with its version (null: it isn't on disk). The version goes in the
// picture's address, so a browser keeps it for good and never asks for one that isn't there.
// And its shape (height over width), so the canvas is laid out once and not again as each one arrives.
const shapes = new Map(); // path and version → shape
function shapeOf(path, version) {
  const k = `${path}|${version}`;
  if (!shapes.has(k)) {
    let shape = null;
    try {
      const b = Buffer.alloc(24), fd = openSync(path, 'r');
      try { readSync(fd, b, 0, 24, 0); } finally { closeSync(fd); }
      if (b.toString('latin1', 1, 4) === 'PNG' && b.readUInt32BE(16)) shape = Math.round((b.readUInt32BE(20) / b.readUInt32BE(16)) * 1e4) / 1e4;
    } catch { /* the page measures it */ }
    shapes.set(k, shape);
  }
  return shapes.get(k);
}
function withFiles(data) {
  const files = {}, shape = {};
  for (const [, p] of JSON.stringify(data).matchAll(/"([^"\\]+\.(?:png|jpe?g|webp|gif|avif))"/gi)) {
    if (p in files) continue;
    const f = labFile(p.replace(/^\/+/, ''));
    files[p] = f?.stat ? Math.round(f.stat.mtimeMs).toString(36) : null;
    if (f?.stat) { const r = shapeOf(f.path, files[p]); if (r) shape[p] = r; }
    if (f?.stat) for (const w of WIDTHS) small(f.path, w).catch(() => {});
  }
  return { ...data, files, shapes: shape };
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
  try { compact = JSON.stringify(withFiles(JSON.parse(readFileSync(path, 'utf8')))); } catch { return; }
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

// The live loop's state, for as long as a page is open on the gate. Asking the disk for three times beats watching:
// the folder may not be there yet, and nobody listening any more is the one change that no file tells.
const LIVE_EVERY = 120;
const liveSent = new Map(), liveTimers = new Map();
const liveSign = (gate) => [join(LAB, 'stages', 'live', gate, 'live.json'), rulesPath(LAB)].map((p) => { const s = statOf(p); return s ? `${s.ino}:${s.mtimeMs}:${s.size}` : ''; }).join('|') + isListening(LAB, gate);
function announceLive(gate, sign = liveSign(gate)) {
  let body;
  try { body = publicLive(LAB, gate); } catch { return; } // read again at the next look
  liveSent.set(gate, sign);
  if (body) broadcastSse(gate, 'live', JSON.stringify(body));
}
function watchLive(gate) {
  if (liveTimers.has(gate)) return;
  liveSent.set(gate, liveSign(gate));
  liveTimers.set(gate, setInterval(() => {
    if (!listeners.get(gate)?.size) { clearInterval(liveTimers.get(gate)); liveTimers.delete(gate); return; }
    const sign = liveSign(gate);
    if (sign !== liveSent.get(gate)) announceLive(gate, sign);
  }, LIVE_EVERY));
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
  const names = [HOST, 'localhost', ...(LAN ? [LAN] : [])].map((h) => `${h}:${PORT}`);
  if (!names.includes(host)) return false;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const origin = req.headers.origin;
    if (origin && !names.some((h) => origin === `http://${h}`)) return false;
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

    if (parts.length === 3 && req.method === 'GET') return sendJson(req, res, withFiles(data));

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
      watchLive(gate);
      const ping = setInterval(() => {
        try {
          if (res.destroyed || res.writableEnded) { clearInterval(ping); listeners.get(gate)?.delete(res); return; }
          res.write(': ping\n\n');
        } catch { clearInterval(ping); listeners.get(gate)?.delete(res); }
      }, 25000);
      req.on('close', () => { clearInterval(ping); listeners.get(gate)?.delete(res); });
      return;
    }

    if (parts[3] === 'live' && parts.length === 4) {
      if (req.method !== 'GET') return fail(res, 405, 'GET');
      const body = publicLive(LAB, gate);
      return body ? sendJson(req, res, body) : fail(res, 404, `${gate} has no live rounds`);
    }
    if (parts[3] === 'live' && parts[4] === 'action' && parts.length === 5) {
      if (req.method !== 'POST') return fail(res, 405, 'POST');
      if (liveGate() !== gate) return fail(res, 409, `${gate} is not the live gate; earlier gates are read-only`);
      let body;
      try { body = JSON.parse((await readBody(req, MAX_FEEDBACK)).toString('utf8')); } catch (e) { return fail(res, e.status ?? 400, e.status ? 'too large' : 'not JSON'); }
      try { const done = act(LAB, gate, body); announceLive(gate); return json(res, 200, done); } catch (e) { return fail(res, e.status ?? 500, e.message); }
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
    return sendFile(req, res, f.path, url.searchParams.has('v') ? { cache: FOREVER } : {});
  }

  if (parts[0] === 'small') { // /small/<width>/<lab path>?v=<version>
    const width = Number(parts[1]), f = labFile(parts.slice(2).join('/'));
    if (!WIDTHS.includes(width) || !f || !PICTURE.test(parts.at(-1))) return fail(res, 403, 'not served');
    if (f.missing || f.dir) return fail(res, 404, 'not found');
    return sendFile(req, res, await small(f.path, width) ?? f.path, url.searchParams.has('v') ? { cache: FOREVER } : {});
  }

  let appRel;
  try {
    appRel = decodeURIComponent(path).replace(/^\/+/, '');
  } catch {
    return fail(res, 400, 'malformed path');
  }
  if (!appRel.split('/').some((p) => p === '..' || p.startsWith('.'))) {
    const abs = resolve(APP, appRel || 'index.html');
    if (abs !== join(APP, 'index.html') && abs.startsWith(APP + sep) && existsSync(abs) && statSync(abs).isFile()) {
      return sendFile(req, res, abs, { level: 9, cache: appRel.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' });
    }
  }
  const index = join(APP, 'index.html');
  if (!existsSync(index)) return fail(res, 500, `the board isn't built: no ${index}`);
  // The page arrives with its gate, so it draws without asking for it.
  let first = null;
  try {
    const list = listGates(), id = url.searchParams.get('gate') ?? list.live;
    const data = id && NAME.test(id) ? gateData(id) : null;
    first = { list, id, gate: data && withFiles(data), voice: voiceKnown ? voice.status() : null };
  } catch { /* the page asks, and says what's wrong */ }
  const html = readFileSync(index, 'utf8').replace('</head>', () => `<script type="application/json" id="first">${JSON.stringify(first).replace(/</g, '\\u003c')}</script>\n</head>`);
  return pack(res, req, { 'content-type': TYPES['.html'], 'cache-control': 'no-store' }, Buffer.from(html), null, 4);
}

const serve = () => createServer((req, res) => {
  handle(req, res).catch((e) => { if (!res.headersSent) fail(res, 500, e.message); else res.end(); });
});
function openToNetwork(port) {
  if (!LAN) return console.error("board: this computer isn't on a network, so only it can open the board");
  const server = serve();
  server.on('error', (e) => console.error(`board: can't open it to the network: ${e.message}`));
  server.listen(port, LAN, () => console.log(`network: http://${LAN}:${port}/`));
}

function listen(port, tries = 20) {
  const server = serve();
  server.on('error', (e) => {
    if (e.code === 'EADDRINUSE' && tries > 0) return listen(port + 1, tries - 1);
    console.error(`board: ${e.message}`); process.exit(1);
  });
  server.listen(port, HOST, () => {
    PORT = port;
    const { live } = listGates();
    console.log(`http://${HOST}:${port}/`);
    if (process.argv.includes('--network')) openToNetwork(port);
    if (process.argv.includes('--share')) share(port);
    console.error(`board: serving ${LAB}${live ? `, live gate ${live}` : ', no gate live'}`);
  });
}

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { voice.shutdown(); process.exit(0); });
process.on('exit', () => voice.shutdown());
listen(START_PORT);
