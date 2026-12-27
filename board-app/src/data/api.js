// The local server's API (server.md). Same origin, so plain fetch.

async function ask(path, init) {
  let res;
  try { res = await fetch(path, { cache: 'no-store', ...init }); }
  catch { throw new Error("Can't reach the board's server"); }
  if (!res.ok) {
    let msg = `${res.status}`;
    try { msg = (await res.json()).error ?? msg; } catch { /* not JSON */ }
    throw Object.assign(new Error(msg), { status: res.status });
  }
  return res;
}

// The page is served with its gate inside (board.mjs); that is used once, and asked for after.
const first = (() => { try { return JSON.parse(document.getElementById('first')?.textContent ?? 'null'); } catch { return null; } })();
const once = (key) => { const x = first?.[key]; if (first) first[key] = null; return x; };
let files = {}; // each picture's version, or null when it isn't on disk
let shapes = {}; // and its height over its width, when the server could tell
const known = (gate) => { files = gate?.files ?? {}; shapes = gate?.shapes ?? {}; return gate; };
export const listGates = async () => once('list') ?? (await ask('/api/gates')).json();
export const getGate = async (gate) => known((first?.id === gate && once('gate')) || await (await ask(`/api/gates/${gate}`)).json());
export const getFeedback = async (gate) => (await ask(`/api/gates/${gate}/feedback`)).json();
export const getVariations = async (gate) => (await ask(`/api/gates/${gate}/variations`)).json();

// The live loop (docs/LIVE.md, "The board"): null for a gate that has none.
export async function getLive(gate) {
  try { return await (await ask(`/api/gates/${gate}/live`)).json(); } catch (e) { if (e.status === 404) return null; throw e; }
}
export async function liveAction(gate, action, { leaving = false } = {}) {
  return (await ask(`/api/gates/${gate}/live/action`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(action), keepalive: leaving,
  })).json();
}

export async function requestVariations(gate, body = {}) {
  return (await ask(`/api/gates/${gate}/variations/request`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  })).json();
}

export async function putFeedback(gate, doc) {
  return (await ask(`/api/gates/${gate}/feedback`, {
    method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(doc),
  })).json();
}

// On page hide a normal fetch may be cut off; keepalive lets it finish (up to 64 KB). Bigger
// documents rely on localStorage and are sent on the next visit.
export function putFeedbackOnUnload(gate, doc) {
  const body = JSON.stringify(doc);
  if (body.length > 60000) return;
  try { fetch(`/api/gates/${gate}/feedback`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body, keepalive: true }); } catch { /* stashed already */ }
}

export async function putCrop(gate, id, blob) {
  return (await ask(`/api/gates/${gate}/crops/${id}.png`, { method: 'PUT', headers: { 'content-type': 'image/png' }, body: blob })).json();
}

// Lab-relative path → the URL the server serves it at.
// `width` (320 or 960) asks for a small copy.
export const fileUrl = (path, width) => {
  if (!path) return null;
  const p = String(path).replace(/^\/+/, ''), v = files[path];
  return `/${width ? `small/${width}` : 'files'}/${p}${v ? `?v=${v}` : ''}`;
};
export const shapeOf = (path) => shapes[path] ?? null;
export const isMissing = (path) => files[path] === null;
// Pictures about to be needed, fetched while nothing else is going on.
const ready = new Set();
export function preload(urls) {
  const go = () => { for (const u of urls) if (u && !ready.has(u)) { ready.add(u); const i = new Image(); i.fetchPriority = 'low'; i.src = u; } };
  const id = window.requestIdleCallback ? requestIdleCallback(go, { timeout: 1500 }) : setTimeout(go, 300);
  return () => (window.cancelIdleCallback ? cancelIdleCallback(id) : clearTimeout(id));
}
// A prototype runs at its own address on the board's origin, so its DOM can be read (D37).
export const protoUrl = (path) => (path ? '/' + String(path).replace(/^\/+/, '') : null);

// The board's events. On this computer they stream; over a shared link, which holds streams back, the
// page asks for them again and again (board.mjs, --share).
function eventsFrom(path) {
  if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) return new EventSource(path);
  const on = new EventTarget(), id = Math.random().toString(36).slice(2), stop = new AbortController();
  let up = false, rest = '';
  (async () => {
    while (!stop.signal.aborted) {
      try {
        const r = await fetch(`${path}?poll=${id}`, { cache: 'no-store', signal: stop.signal });
        if (!r.ok) throw new Error(String(r.status));
        if (!up) { up = true; on.dispatchEvent(new Event('open')); }
        const parts = (rest + await r.text()).split('\n\n');
        rest = parts.pop();
        for (const part of parts) {
          const get = (k) => part.split('\n').filter((l) => l.startsWith(`${k}:`)).map((l) => l.slice(k.length + 1).trim()).join('\n');
          if (get('data')) on.dispatchEvent(new MessageEvent(get('event') || 'message', { data: get('data') }));
        }
      } catch {
        if (stop.signal.aborted) return;
        if (up) { up = false; on.dispatchEvent(new Event('error')); }
        await new Promise((done) => { setTimeout(done, 1500); });
      }
    }
  })();
  on.close = () => stop.abort();
  return on;
}

export function feedbackEvents(gate, { onFeedback, onGate, onVariations, onLive, onOpen, onError }) {
  const es = eventsFrom(`/api/gates/${gate}/feedback/events`);
  es.addEventListener('feedback', (e) => { try { onFeedback?.(JSON.parse(e.data)); } catch { /* skip a bad event */ } });
  es.addEventListener('gate', (e) => { try { onGate?.(known(JSON.parse(e.data))); } catch { /* skip */ } });
  es.addEventListener('variations', (e) => { try { onVariations?.(JSON.parse(e.data)); } catch { /* skip */ } });
  es.addEventListener('live', (e) => { try { onLive?.(JSON.parse(e.data)); } catch { /* skip */ } });
  es.addEventListener('open', () => onOpen?.());
  es.addEventListener('error', () => onError?.());
  return es;
}

export const firstVoice = first?.voice ?? null;
export const getVoiceStatus = async () => (await ask('/api/voice/status')).json();
export const startVoice = async (gate) => (await ask(`/api/gates/${gate}/voice/start`, { method: 'POST' })).json();
export const stopVoice = async (gate) => (await ask(`/api/gates/${gate}/voice/stop`, { method: 'POST' })).json();
// End the sentence being said here, so what follows is a new one (a note was placed or put away).
export const cutVoice = (gate) => { fetch(`/api/gates/${gate}/voice/cut`, { method: 'POST', cache: 'no-store' }).catch(() => {}); };
export async function sendVoiceAudio(gate, t, samples) {
  await fetch(`/api/gates/${gate}/voice/audio`, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream', 'x-voice-time': String(t) },
    body: samples.buffer.slice(samples.byteOffset, samples.byteOffset + samples.byteLength),
    cache: 'no-store',
  });
}
export function logVoiceNote(gate, entry) {
  fetch(`/api/gates/${gate}/voice/log`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(entry),
    cache: 'no-store',
  }).catch(() => {});
}
export async function cleanVoice(gate, body) {
  return (await ask(`/api/gates/${gate}/voice/clean`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })).json();
}
export function voiceEvents(gate, { onEvent, onOpen, onError }) {
  const es = eventsFrom(`/api/gates/${gate}/voice/events`);
  es.addEventListener('voice', (e) => { try { onEvent(JSON.parse(e.data)); } catch { /* skip */ } });
  es.addEventListener('open', () => onOpen?.());
  es.addEventListener('error', () => onError?.());
  return es;
}
