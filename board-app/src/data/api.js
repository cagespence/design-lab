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

export const listGates = async () => (await ask('/api/gates')).json();
export const getGate = async (gate) => (await ask(`/api/gates/${gate}`)).json();
export const getFeedback = async (gate) => (await ask(`/api/gates/${gate}/feedback`)).json();
export const getVariations = async (gate) => (await ask(`/api/gates/${gate}/variations`)).json();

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
export const fileUrl = (path) => (path ? `/files/${String(path).replace(/^\/+/, '')}` : null);
// A prototype runs at its own address on the board's origin, so its DOM can be read (D37).
export const protoUrl = (path) => (path ? '/' + String(path).replace(/^\/+/, '') : null);

export function feedbackEvents(gate, { onFeedback, onGate, onVariations, onOpen, onError }) {
  const es = new EventSource(`/api/gates/${gate}/feedback/events`);
  es.addEventListener('feedback', (e) => { try { onFeedback?.(JSON.parse(e.data)); } catch { /* skip a bad event */ } });
  es.addEventListener('gate', (e) => { try { onGate?.(JSON.parse(e.data)); } catch { /* skip */ } });
  es.addEventListener('variations', (e) => { try { onVariations?.(JSON.parse(e.data)); } catch { /* skip */ } });
  es.addEventListener('open', () => onOpen?.());
  es.addEventListener('error', () => onError?.());
  return es;
}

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
  const es = new EventSource(`/api/gates/${gate}/voice/events`);
  es.addEventListener('voice', (e) => { try { onEvent(JSON.parse(e.data)); } catch { /* skip */ } });
  es.addEventListener('open', () => onOpen?.());
  es.addEventListener('error', () => onError?.());
  return es;
}
