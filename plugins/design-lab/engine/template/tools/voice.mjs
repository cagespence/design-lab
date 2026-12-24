// Local voice review backend for the gate board (board.mjs).
//
// Keeps one warm Python worker (tools/voice-worker.py: Silero VAD + MLX Whisper) per board server
// process, streams 16 kHz mono PCM from the browser, relays VAD + transcription events over SSE,
// logs raw utterances to stages/gates/<gate>.voice/<session>.jsonl (audio is never written to disk),
// and runs `claude -p` over untouched voice notes to tidy them, which the page asks for each time Talk stops.
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const CMD_AUDIO = 0;
const CMD_FLUSH = 1;
const CMD_RESET = 2;

const DEFAULT_MODEL = process.env.DESIGN_LAB_VOICE_MODEL ?? 'mlx-community/whisper-large-v3-turbo';
const CLEAN_MODEL = process.env.DESIGN_LAB_VOICE_CLEAN_MODEL ?? 'sonnet';

function candidatePythons() {
  const home = homedir();
  return [
    process.env.DESIGN_LAB_VOICE_PYTHON,
    join(home, '.design-lab/voice/.venv/bin/python'),
    join(home, '.design-lab-v2/voice/.venv/bin/python'), // from when v2 was a plugin of its own
    join(home, 'Repositories/scribe/.venv/bin/python'),
  ].filter(Boolean);
}

function findClaude() {
  const home = homedir();
  for (const p of [process.env.CLAUDE_BIN, join(home, '.local/bin/claude'), '/opt/homebrew/bin/claude', '/usr/local/bin/claude'].filter(Boolean)) {
    if (existsSync(p)) return p;
  }
  const r = spawnSync('which', ['claude'], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim().split('\n')[0] || null : null;
}

// Starting Python takes a second or more, so it runs beside the server: a save sent meanwhile isn't held up.
const runOnce = (cmd, args, timeout) => new Promise((done) => {
  let stdout = '', stderr = '';
  const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], timeout });
  p.stdout.on('data', (d) => { stdout += d; });
  p.stderr.on('data', (d) => { stderr += d; });
  p.once('error', (e) => done({ status: null, stdout, stderr: e.message }));
  p.once('close', (status) => done({ status, stdout, stderr }));
});

export async function probeVoicePython(workerPath) {
  for (const py of candidatePythons()) {
    if (!existsSync(py)) continue;
    const r = await runOnce(py, ['-B', workerPath, '--check'], 10000);
    if (r.status === 0) return { available: true, python: py, error: null };
    try {
      const parsed = JSON.parse(r.stdout.trim().split('\n').pop() ?? '{}');
      return { available: false, python: py, error: parsed.error ?? (r.stderr.trim() || 'missing dependencies') };
    } catch {
      return { available: false, python: py, error: r.stderr.trim() || `exit ${r.status}` };
    }
  }
  return {
    available: false,
    python: null,
    error: 'No voice Python found (~/.design-lab/voice/.venv or ~/Repositories/scribe/.venv). Run `lab.mjs doctor` for setup.',
  };
}

function packet(cmd, count, t) {
  const hdr = Buffer.alloc(16);
  hdr.writeUInt8(cmd, 0);
  hdr.writeUInt32LE(count, 4);
  hdr.writeDoubleLE(t, 8);
  return hdr;
}

function stamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function extractJsonObject(text) {
  const s = String(text ?? '');
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('cleanup returned no JSON object');
  return JSON.parse(s.slice(a, b + 1));
}

export function createVoice({ lab, toolsDir }) {
  const workerPath = join(toolsDir, 'voice-worker.py');
  const mock = process.env.DESIGN_LAB_VOICE_MOCK === '1';

  let probe = null;
  let probing = null;
  let claudePath = undefined;
  let proc = null;
  let ready = false;
  let loading = false;
  let workerError = null;
  let model = DEFAULT_MODEL;
  let recording = false;
  let activeGate = null;
  let sessionId = null;
  let logPath = null;
  let flushWaiters = [];
  let stdoutBuf = '';
  const listeners = new Map(); // gate -> Set<res>

  function getProbe() {
    if (mock) return { available: true, python: 'mock', error: null };
    return probe ?? { available: false, python: null, error: null };
  }

  // Finds the voice Python once. Whatever reads the status or starts talking waits for this.
  async function prepare() {
    if (mock || probe) return;
    probing ??= probeVoicePython(workerPath);
    probe = await probing;
  }

  function getClaude() {
    if (mock) return 'mock';
    if (claudePath === undefined) claudePath = findClaude();
    return claudePath;
  }

  function logEvent(rec) {
    if (!logPath) return;
    try {
      appendFileSync(logPath, `${JSON.stringify({ at: new Date().toISOString(), ...rec })}\n`);
    } catch { /* best effort */ }
  }

  function broadcast(gate, payload) {
    const set = listeners.get(gate);
    if (!set?.size) return;
    const msg = `event: voice\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const res of set) {
      try { res.write(msg); } catch { /* closed */ }
    }
  }

  function broadcastAll(payload) {
    for (const gate of listeners.keys()) broadcast(gate, payload);
  }

  function handleWorkerLine(raw) {
    let ev;
    try { ev = JSON.parse(raw); } catch { return; }
    if (ev.type === 'ready') {
      ready = true;
      loading = false;
      workerError = null;
      if (ev.model) model = ev.model;
      broadcastAll(ev);
      return;
    }
    if (ev.type === 'error') {
      loading = false;
      workerError = ev.message ?? 'voice worker failed';
      broadcastAll(ev);
      return;
    }
    if (ev.type === 'flushed') {
      flushWaiters.shift()?.(); // one per flush sent, in order: a cut must not end a later stop early
      if (activeGate) broadcast(activeGate, ev);
      return;
    }
    if (ev.type === 'line') logEvent(ev);
    if (activeGate) broadcast(activeGate, ev);
  }

  function ensureWorker() {
    if (mock) {
      ready = true;
      loading = false;
      workerError = null;
      return true;
    }
    if (proc && proc.exitCode === null) return true;
    const p = getProbe();
    if (!p.available) {
      workerError = p.error;
      return false;
    }
    ready = false;
    loading = true;
    workerError = null;
    stdoutBuf = '';
    proc = spawn(p.python, ['-B', workerPath, '--model', model], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    proc.stdout.on('data', (chunk) => {
      stdoutBuf += chunk.toString('utf8');
      let nl;
      while ((nl = stdoutBuf.indexOf('\n')) >= 0) {
        const line = stdoutBuf.slice(0, nl).trim();
        stdoutBuf = stdoutBuf.slice(nl + 1);
        if (line) handleWorkerLine(line);
      }
    });
    let errTail = '';
    proc.stderr.on('data', (chunk) => {
      errTail = (errTail + chunk.toString('utf8')).slice(-800);
    });
    proc.on('exit', (code) => {
      const wasRunning = proc !== null;
      proc = null;
      ready = false;
      loading = false;
      const waiters = flushWaiters;
      flushWaiters = [];
      for (const fn of waiters) fn();
      if (wasRunning && code !== 0 && code !== null) {
        workerError = errTail.trim().split('\n').pop() || `voice worker exited (${code})`;
        broadcastAll({ type: 'error', message: workerError });
      }
    });
    return true;
  }

  function sendPacket(cmd, t = 0, payload = null) {
    if (mock || !proc || proc.exitCode !== null) return false;
    try {
      const count = payload ? Math.floor(payload.length / 4) : 0;
      proc.stdin.write(packet(cmd, count, t));
      if (payload && count > 0) proc.stdin.write(payload.subarray(0, count * 4));
      return true;
    } catch {
      return false;
    }
  }

  function status() {
    const p = getProbe();
    return {
      available: p.available,
      ready: mock ? true : ready,
      loading: mock ? false : loading,
      recording,
      gate: activeGate,
      session: sessionId,
      model,
      claude: !!getClaude(),
      error: workerError ?? p.error,
      mock,
    };
  }

  function start(gate) {
    if (!ensureWorker()) return { ok: false, error: workerError ?? 'voice is unavailable' };
    recording = true;
    activeGate = gate;
    sessionId = stamp();
    const dir = join(lab, 'stages/gates', `${gate}.voice`);
    mkdirSync(dir, { recursive: true });
    logPath = join(dir, `${sessionId}.jsonl`);
    logEvent({ type: 'start', gate, session: sessionId, model });
    sendPacket(CMD_RESET, 0);
    broadcast(gate, { type: 'status', ...status() });
    return { ok: true, session: sessionId, ready: mock ? true : ready, loading: mock ? false : loading };
  }

  function feedAudio(gate, t, buf) {
    if (!recording || activeGate !== gate) return false;
    if (mock) return true;
    return sendPacket(CMD_AUDIO, Number.isFinite(t) ? t : 0, buf);
  }

  async function stop(gate) {
    if (!recording || (activeGate && activeGate !== gate)) return { ok: true };
    if (!mock && proc && proc.exitCode === null) {
      await new Promise((done) => {
        const timer = setTimeout(done, 8000);
        if (sendPacket(CMD_FLUSH, 0)) flushWaiters.push(() => { clearTimeout(timer); done(); });
        else { clearTimeout(timer); done(); }
      });
    }
    logEvent({ type: 'stop', gate, session: sessionId });
    recording = false;
    const ended = sessionId;
    broadcast(gate, { type: 'status', ...status() });
    return { ok: true, session: ended };
  }

  // End the utterance being spoken, so the words after this are transcribed (and placed) on their own.
  function cut(gate) {
    if (!recording || activeGate !== gate) return { ok: false };
    if (sendPacket(CMD_FLUSH, 0)) flushWaiters.push(() => {});
    return { ok: true };
  }

  function recordClientLog(gate, entry) {
    if (!logPath || activeGate !== gate) return;
    logEvent({ type: 'note', ...entry });
  }

  function subscribe(gate, res) {
    if (!listeners.has(gate)) listeners.set(gate, new Set());
    listeners.get(gate).add(res);
    res.write(`event: voice\ndata: ${JSON.stringify({ type: 'status', ...status() })}\n\n`);
    return () => { listeners.get(gate)?.delete(res); };
  }

  function injectMock(gate, ev) {
    if (!mock) return { ok: false, error: 'mock mode is off' };
    if (ev.type === 'line') logEvent(ev);
    broadcast(gate, ev);
    return { ok: true };
  }

  async function clean(gate, body, gateDoc) {
    const notes = Array.isArray(body?.notes) ? body.notes : [];
    if (!notes.length) return { ok: true, summary: 'No voice notes to clean up.', updates: [], removals: [], answers: [] };
    const allowedIds = new Set(notes.map((n) => n.id));
    const questionIds = new Set((gateDoc?.questions ?? []).map((q) => q.id));

    if (mock) {
      const updates = [];
      const removals = [];
      const seenKey = new Map();
      for (const n of notes) {
        const cleaned = String(n.text ?? '').replace(/\bwrite behaviour\b/gi, 'write behavior').replace(/^(?:um|uh|so|alright)[,\s]+/i, '').trim();
        const key = JSON.stringify({ d: n.about?.direction ?? null, f: n.about?.frame ?? null, s: n.about?.state ?? null, p: n.about?.part ?? null, e: n.about?.element?.selector ?? null, sl: n.about?.slot ?? null, v: n.about?.variant ?? null });
        if (seenKey.has(key) && key !== '{"d":null,"f":null,"s":null,"p":null,"e":null,"sl":null,"v":null}') {
          const prev = seenKey.get(key);
          prev.text = `${prev.text} ${cleaned}`.trim();
          removals.push(n.id);
        } else {
          const u = { id: n.id, text: cleaned };
          const hasBox = n.about?.region && (n.about.region.w > 0.005 || n.about.region.h > 0.005);
          if (hasBox && /\bremove this\b/i.test(cleaned)) u.kind = 'remove';
          else if (hasBox && /\bvariations\b/i.test(cleaned)) u.kind = 'variations';
          seenKey.set(key, u);
          updates.push(u);
        }
      }
      return { ok: true, summary: `Cleaned ${notes.length} note(s).`, updates, removals, answers: [] };
    }

    const claude = getClaude();
    if (!claude) return { ok: false, error: 'claude CLI not found on PATH; cannot run cleanup.' };

    const promptPath = [join(lab, 'prompts/voice-clean.md'), join(toolsDir, '../prompts/voice-clean.md')].find((p) => existsSync(p));
    if (!promptPath) return { ok: false, error: 'prompts/voice-clean.md is missing.' };
    const instructions = readFileSync(promptPath, 'utf8');

    const payload = {
      gate,
      stage: gateDoc?.stage ?? null,
      directions: (gateDoc?.items ?? [])
        .filter((i) => i.kind === 'direction')
        .map((d) => ({
          id: d.id,
          name: d.name,
          parts: (d.parts ?? []).map((p) => ({ id: p.id, name: p.name })),
          slots: (d.slots ?? []).map((s) => ({ id: s.id, label: s.label, options: (s.options ?? []).map((o) => ({ id: o.id, label: o.label })) })),
        })),
      questions: (gateDoc?.questions ?? []).map((q) => ({ id: q.id, question: q.question, directions: q.directions ?? [] })),
      notes: notes.map((n) => ({
        id: n.id,
        about: n.about ?? {},
        kind: n.kind ?? null,
        text: n.text ?? '',
        ...(n.voice?.trail?.length ? { trail: n.voice.trail } : {}),
        written_at: n.written_at ?? null,
      })),
    };

    const fullPrompt = `${instructions.trim()}\n\n## Input JSON\n\n\`\`\`json\n${JSON.stringify(payload, null, 2)}\n\`\`\`\n`;
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== 'CLAUDECODE' && !k.startsWith('CLAUDE_CODE_')));

    const raw = await new Promise((ok, fail) => {
      const child = spawn(claude, [
        '-p', '--model', CLEAN_MODEL, '--output-format', 'json',
        '--disallowedTools', 'Bash,Edit,Write,Read,Glob,Grep,WebFetch,WebSearch',
      ], { cwd: lab, env, stdio: ['pipe', 'pipe', 'pipe'] });
      let out = '';
      let err = '';
      const timer = setTimeout(() => { child.kill('SIGTERM'); fail(new Error('cleanup timed out')); }, 90000);
      child.stdout.on('data', (c) => { out += c.toString('utf8'); });
      child.stderr.on('data', (c) => { err += c.toString('utf8'); });
      child.on('error', (e) => { clearTimeout(timer); fail(e); });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code !== 0) return fail(new Error(err.trim() || out.trim() || `claude exited ${code}`));
        ok(out);
      });
      child.stdin.end(fullPrompt);
    });

    let envelope;
    try { envelope = JSON.parse(raw); } catch { envelope = { result: raw }; }
    if (envelope.is_error) throw new Error(envelope.result || 'claude cleanup failed');
    const parsed = extractJsonObject(envelope.result ?? raw);

    const validKinds = new Set(['remove', 'rework', 'variations', 'note']);
    const updates = (Array.isArray(parsed.updates) ? parsed.updates : [])
      .filter((u) => u && allowedIds.has(u.id) && typeof u.text === 'string' && u.text.trim())
      .map((u) => ({
        id: u.id,
        text: u.text.trim(),
        ...(validKinds.has(u.kind) ? { kind: u.kind } : {}),
      }));
    const removals = (Array.isArray(parsed.removals) ? parsed.removals : [])
      .filter((id) => typeof id === 'string' && allowedIds.has(id));
    const answers = (Array.isArray(parsed.answers) ? parsed.answers : [])
      .filter((a) => a && questionIds.has(a.question) && (typeof a.text === 'string' || a.choice === 'decide' || a.choice === 'both'))
      .map((a) => ({
        question: a.question,
        text: typeof a.text === 'string' ? a.text.trim() : '',
        choice: a.choice === 'decide' || a.choice === 'both' ? a.choice : null,
        from_notes: (Array.isArray(a.from_notes) ? a.from_notes : []).filter((id) => allowedIds.has(id)),
      }));

    return {
      ok: true,
      summary: typeof parsed.summary === 'string' ? parsed.summary : `Cleaned ${notes.length} note(s).`,
      updates,
      removals,
      answers,
    };
  }

  function shutdown() {
    if (proc && proc.exitCode === null) {
      const p = proc;
      proc = null;
      try { p.stdin.end(); } catch { /* ignore */ }
      try { p.kill('SIGTERM'); } catch { /* ignore */ }
    }
  }

  return {
    prepare, status, start, feedAudio, cut, stop, recordClientLog, subscribe, injectMock, clean, shutdown,
  };
}
