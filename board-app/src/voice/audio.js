// Browser microphone capture for local voice review.
// Captures mono mic audio via getUserMedia + an inline AudioWorklet, resamples to 16 kHz Float32
// PCM, and emits ~200 ms chunks with session-relative timestamps plus a smoothed 0-100 VU level.

const TARGET_RATE = 16000;
const CHUNK_SAMPLES = 3200; // 200 ms at 16 kHz
const METER_FLOOR = -60;
const METER_CEIL = -10;

const WORKLET_CODE = `
class PcmDownsampler extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / ${TARGET_RATE};
    this.pos = 0;
    this.out = new Float32Array(${CHUNK_SAMPLES});
    this.len = 0;
  }
  process(inputs) {
    const ch = inputs[0]?.[0];
    if (!ch || !ch.length) return true;
    let p = this.pos;
    while (p < ch.length) {
      const i = Math.floor(p);
      const frac = p - i;
      const a = ch[i];
      const b = i + 1 < ch.length ? ch[i + 1] : a;
      this.out[this.len++] = a + (b - a) * frac;
      if (this.len === this.out.length) {
        const copy = this.out;
        this.port.postMessage(copy, [copy.buffer]);
        this.out = new Float32Array(${CHUNK_SAMPLES});
        this.len = 0;
      }
      p += this.ratio;
    }
    this.pos = p - ch.length;
    return true;
  }
}
registerProcessor('pcm-downsampler', PcmDownsampler);
`;

function levelPercent(samples) {
  if (!samples.length) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  const rms = Math.sqrt(sum / samples.length);
  if (rms < 1e-6) return 0;
  const db = 20 * Math.log10(rms);
  return Math.max(0, Math.min(100, ((db - METER_FLOOR) / (METER_CEIL - METER_FLOOR)) * 100));
}

function smoothLevel(prev, samples) {
  const decayed = prev * 0.5 ** (samples.length / TARGET_RATE / 0.15);
  const next = Math.max(levelPercent(samples), decayed);
  return next > 0.5 ? next : 0;
}

export async function startMic({ sessionStartMs, onChunk, onLevel }) {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Microphone capture is not available in this browser');
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
  });
  const ctx = new AudioContext();
  if (ctx.state === 'suspended') await ctx.resume();

  const blobUrl = URL.createObjectURL(new Blob([WORKLET_CODE], { type: 'application/javascript' }));
  let node;
  let source;
  let sink;
  let level = 0;
  try {
    await ctx.audioWorklet.addModule(blobUrl);
    source = ctx.createMediaStreamSource(stream);
    node = new AudioWorkletNode(ctx, 'pcm-downsampler');
    sink = ctx.createGain();
    sink.gain.value = 0;
    node.port.onmessage = (e) => {
      const samples = e.data;
      if (!(samples instanceof Float32Array) || !samples.length) return;
      const nowSec = (performance.now() - sessionStartMs) / 1000;
      const tStart = Math.max(0, nowSec - samples.length / TARGET_RATE);
      level = smoothLevel(level, samples);
      onLevel?.(level);
      onChunk?.(tStart, samples);
    };
    source.connect(node);
    node.connect(sink);
    sink.connect(ctx.destination);
  } catch (err) {
    URL.revokeObjectURL(blobUrl);
    stream.getTracks().forEach((tr) => tr.stop());
    ctx.close().catch(() => {});
    throw err;
  }
  URL.revokeObjectURL(blobUrl);

  return {
    stop() {
      try { node.port.onmessage = null; } catch { /* ignore */ }
      try { source.disconnect(); node.disconnect(); sink.disconnect(); } catch { /* ignore */ }
      stream.getTracks().forEach((tr) => tr.stop());
      ctx.close().catch(() => {});
      onLevel?.(0);
    },
  };
}
