// Local point-and-talk voice review hook for the gate board.
//
// - Toggle activation only (Talk button in Header / Card bar).
// - Passive hover tracking across frames, parts, live prototypes, calibration pairs, and questions.
// - Instant crop capture on VAD speech_end (before Whisper returns) so crops match what you pointed at.
// - Live stitching into ordinary notes in `store`, plus dictation into an open Comment note card.
// - Explicit Clean up button (claude -p via board.mjs) over untouched voice notes, with Undo toast.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as api from '../data/api.js';
import { nextNoteId } from '../data/feedback.js';
import { answerId } from '../model/notes.js';
import { cropFrame, cropLive } from '../pick/crop.js';
import { startMic } from './audio.js';
import { attachPassiveProto, hitTestBoard, HoverTracker, viewFallback } from './tracker.js';

const STITCH_GAP_SEC = 5.0;

export function useVoice({ g, view, set, state, store, readOnly, demo, act, draft }) {
  const disabled = readOnly || !!demo;
  const [status, setStatus] = useState({ available: false, ready: false, loading: false, claude: false, mock: false, error: null });
  const [recording, setRecording] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [level, setLevel] = useState(0);
  const [targetLabel, setTargetLabel] = useState('');
  const [targetRect, setTargetRect] = useState(null);
  const [lastLine, setLastLine] = useState('');
  const [cleaning, setCleaning] = useState(false);
  const [voiceError, setVoiceError] = useState(null);

  const trackerRef = useRef(new HoverTracker());
  const micRef = useRef(null);
  const esRef = useRef(null);
  const startMsRef = useRef(0);
  const sessionRef = useRef(null);
  const pendingRef = useRef(new Map()); // uttId -> { target, cropPromise }
  const lastNoteRef = useRef(null); // { id, targetKey, end }

  // Keep latest reactive refs for event callbacks without tearing down listeners.
  const latestRef = useRef({ g, view, state, store, act, draft, recording });
  latestRef.current = { g, view, state, store, act, draft, recording };

  // Probe voice availability once for live gates.
  useEffect(() => {
    if (disabled || !g) return;
    let cancelled = false;
    api.getVoiceStatus().then(
      (s) => { if (!cancelled) setStatus(s); },
      () => { if (!cancelled) setStatus((o) => ({ ...o, available: false })); },
    );
    return () => { cancelled = true; };
  }, [disabled, g?.id]);

  // Helper to record a target sample and update the live pill + hover outline.
  const recordTarget = useCallback((trg) => {
    if (!trg) return;
    const t = Math.max(0, (performance.now() - startMsRef.current) / 1000);
    trackerRef.current.record(t, trg);
    setTargetLabel(trg.label ?? '');
    setTargetRect(trg.rect ?? null);
  }, []);

  // Expose calibration pick recording so clicking "This one" anchors the sentence being spoken.
  const recordPick = useCallback((pair, side) => {
    if (!latestRef.current.recording) return;
    const t = Math.max(0, (performance.now() - startMsRef.current) / 1000);
    trackerRef.current.recordPick(t, pair, side);
  }, []);

  // Update fallback target whenever the owner navigates to a new card/frame/pair while talking.
  useEffect(() => {
    if (!recording || !g) return;
    const fb = viewFallback(g, view);
    recordTarget(fb);
  }, [recording, g, view.card?.t, view.card?.dir, view.card?.scn, view.card?.pair, view.mode, view.fpos]);

  // Passive board pointer tracking while recording.
  useEffect(() => {
    if (!recording || !g) return;
    let lastMove = 0;
    const onMove = (e) => {
      const now = performance.now();
      if (now - lastMove < 80) return;
      lastMove = now;
      const hit = hitTestBoard(e.clientX, e.clientY, latestRef.current.g, latestRef.current.view);
      if (hit) recordTarget(hit);
    };
    window.addEventListener('pointermove', onMove, { capture: true, passive: true });
    return () => window.removeEventListener('pointermove', onMove, { capture: true });
  }, [recording, g, recordTarget]);

  // Passive iframe hover tracking whenever a live prototype or standalone HTML frame iframe is mounted while recording.
  const fposKey = view.card?.t === 'item'
    ? (view.fpos?.[`${view.card.dir}|${view.card.scn}`] ?? '')
    : view.card?.t === 'sketch'
      ? (view.fpos?.[view.card.dir] ?? '')
      : '';
  const protoKey = recording && (view.card?.t === 'item' || view.card?.t === 'sketch')
    ? `${view.card.t}|${view.card.dir}|${view.card.scn ?? ''}|${view.mode}|${fposKey}|${view.runs?.[`${view.card.dir}|${view.card.scn}`] ?? 0}|${g?.revision ?? 1}`
    : null;
  useEffect(() => {
    if (!protoKey) return;
    let detach = null;
    const tryAttach = () => {
      const iframe = document.querySelector('[data-testid="proto"], [data-testid="frame-html"]');
      if (!iframe) return false;
      detach = attachPassiveProto(iframe, () => latestRef.current, recordTarget);
      return true;
    };
    if (!tryAttach()) {
      const id = setTimeout(tryAttach, 150);
      return () => { clearTimeout(id); detach?.(); };
    }
    return () => { detach?.(); };
  }, [protoKey, recordTarget]);

  const captureCrop = (target) => {
    if (!target) return null;
    if (target.kind === 'element' && target.iframe) {
      const doc = target.iframe.contentDocument;
      let el = target.el?.isConnected ? target.el : null;
      if (!el && doc && target.about?.element?.selector) {
        try { el = doc.querySelector(target.about.element.selector); } catch { /* ignore */ }
      }
      return cropLive(target.iframe, el, target.region)
        .catch(() => (el ? cropLive(target.iframe, null, target.region).catch(() => null) : null));
    }
    if ((target.kind === 'frame-point' || target.kind === 'part') && target.src && target.region) {
      return cropFrame(target.src, target.region).catch(() => null);
    }
    return null;
  };

  const commitLine = useCallback((ev) => {
    const text = String(ev.text ?? '').trim();
    if (!text || ev.filler) return;
    setLastLine(text);

    const { g: curG, view: curView, store: curStore, act: curAct, draft: curDraft } = latestRef.current;
    const pend = pendingRef.current.get(ev.id);
    pendingRef.current.delete(ev.id);

    // Hybrid box-and-speak: if a Comment note card is open, dictate directly into it.
    if (curView.comp) {
      const curText = curDraft.current?.cid === curView.comp.cid ? curDraft.current.text : (curView.comp.text ?? '');
      const joined = curText.trim() ? `${curText.trim()} ${text}` : text;
      curDraft.current = { cid: curView.comp.cid, text: joined };
      curAct.patchComp({ text: joined });
      return;
    }

    const fallback = viewFallback(curG, curView);
    const target = pend?.target ?? trackerRef.current.resolve(ev.start ?? 0, ev.end ?? 0, fallback);
    const cropPromise = pend?.cropPromise ?? captureCrop(target);
    const doc = curStore.get().doc;
    const session = sessionRef.current;

    // Calibration pair: append to that pair's reason note (r-<pairId>).
    if (target.kind === 'pair' && target.pair) {
      const id = `r-${target.pair}`;
      const old = doc.notes.find((n) => n.id === id);
      const pick = doc.picks.find((p) => p.pair === target.pair)?.pick ?? target.side ?? null;
      const joined = old?.text?.trim() ? `${old.text.trim()} ${text}` : text;
      curStore.putNote(id, {
        about: { pair: target.pair, side: pick, reason: true },
        text: joined,
        voice: { session, targetKey: target.key, edited: false },
      });
      set((v) => ({ ...v, flash: id }));
      api.logVoiceNote(curG.id, { noteId: id, targetKey: target.key, label: target.label, text });
      return;
    }

    // Hovering a chair question: append to that question's answer note (a-<qid>).
    if (target.kind === 'question' && target.question) {
      const id = answerId(target.question);
      const old = doc.notes.find((n) => n.id === id);
      const joined = old?.text?.trim() ? `${old.text.trim()} ${text}` : text;
      curStore.putNote(id, {
        about: { question: target.question },
        question: target.questionText ?? curG.questions.find((q) => q.id === target.question)?.question ?? '',
        choice: null,
        text: joined,
        voice: { session, targetKey: target.key, edited: false },
      });
      set((v) => ({ ...v, flash: id }));
      api.logVoiceNote(curG.id, { noteId: id, targetKey: target.key, label: target.label, text });
      return;
    }

    // Whole-gate note (cursor on home grid background).
    if (target.key === 'gate') {
      const old = doc.notes.find((n) => n.id === 'gate');
      const joined = old?.text?.trim() ? `${old.text.trim()} ${text}` : text;
      curStore.putNote('gate', {
        about: {},
        text: joined,
        voice: { session, targetKey: 'gate', edited: false },
      });
      set((v) => ({ ...v, flash: 'gate' }));
      api.logVoiceNote(curG.id, { noteId: 'gate', targetKey: 'gate', label: target.label, text });
      return;
    }

    // Stitch consecutive pauses on the exact same target within 5s into one note.
    const prev = lastNoteRef.current;
    if (prev && prev.targetKey === target.key && (ev.start ?? 0) - prev.end <= STITCH_GAP_SEC) {
      const existing = doc.notes.find((n) => n.id === prev.id);
      if (existing && existing.voice && !existing.voice.edited) {
        const joined = `${existing.text.trim()} ${text}`.trim();
        curStore.putNote(existing.id, { text: joined, voice: existing.voice });
        lastNoteRef.current = { id: existing.id, targetKey: target.key, end: ev.end ?? prev.end };
        set((v) => ({ ...v, flash: existing.id }));
        api.logVoiceNote(curG.id, { noteId: existing.id, targetKey: target.key, label: target.label, text, stitched: true });
        return;
      }
    }

    // Otherwise create a brand new note and attach the pre-captured crop.
    const id = nextNoteId(doc);
    curStore.putNote(id, {
      about: target.about ?? {},
      text,
      voice: { session, targetKey: target.key, edited: false },
    });
    lastNoteRef.current = { id, targetKey: target.key, end: ev.end ?? 0 };
    if (cropPromise) {
      cropPromise.then((blob) => { if (blob) curStore.putCrop(id, blob); }, () => {});
    }
    set((v) => ({ ...v, flash: id }));
    api.logVoiceNote(curG.id, { noteId: id, targetKey: target.key, label: target.label, text });
  }, [set]);

  const stop = useCallback(async () => {
    micRef.current?.stop();
    micRef.current = null;
    setRecording(false);
    setSpeaking(false);
    setLevel(0);
    setTargetRect(null);
    const gate = latestRef.current.g?.id;
    if (gate) {
      try { await api.stopVoice(gate); } catch { /* ignore */ }
    }
    // Give any final flushed SSE line a brief beat to arrive before closing EventSource.
    setTimeout(() => {
      if (!latestRef.current.recording) {
        esRef.current?.close();
        esRef.current = null;
      }
    }, 600);
  }, []);

  const start = useCallback(async () => {
    if (disabled || !g) return;
    setVoiceError(null);
    trackerRef.current.clear();
    pendingRef.current.clear();
    lastNoteRef.current = null;
    setLastLine('');
    startMsRef.current = performance.now();

    let res;
    try {
      res = await api.startVoice(g.id);
    } catch (e) {
      setVoiceError(e.message);
      return;
    }
    sessionRef.current = res.session ?? null;
    setStatus((s) => ({ ...s, ready: !!res.ready, loading: !!res.loading }));

    esRef.current?.close();
    esRef.current = api.voiceEvents(g.id, {
      onEvent(ev) {
        if (ev.type === 'status') {
          setStatus((s) => ({ ...s, ...ev }));
        } else if (ev.type === 'ready') {
          setStatus((s) => ({ ...s, ready: true, loading: false, error: null }));
        } else if (ev.type === 'error') {
          setVoiceError(ev.message ?? 'Voice worker error');
          setStatus((s) => ({ ...s, loading: false, error: ev.message }));
        } else if (ev.type === 'speech_start') {
          setSpeaking(true);
        } else if (ev.type === 'speech_end') {
          setSpeaking(false);
          const { g: curG, view: curView } = latestRef.current;
          const target = trackerRef.current.resolve(ev.start ?? 0, ev.end ?? 0, viewFallback(curG, curView));
          const cropPromise = captureCrop(target);
          pendingRef.current.set(ev.id, { target, cropPromise });
        } else if (ev.type === 'drop') {
          setSpeaking(false);
          pendingRef.current.delete(ev.id);
        } else if (ev.type === 'line') {
          setSpeaking(false);
          commitLine(ev);
        }
      },
      onError() {
        // SSE auto-reconnects; ignore transient disconnects unless worker died.
      },
    });

    if (!status.mock) {
      try {
        micRef.current = await startMic({
          sessionStartMs: startMsRef.current,
          onLevel: setLevel,
          onChunk: (t, samples) => { api.sendVoiceAudio(g.id, t, samples).catch(() => {}); },
        });
      } catch (e) {
        esRef.current?.close();
        esRef.current = null;
        api.stopVoice(g.id).catch(() => {});
        setVoiceError(e.message || 'Microphone access denied');
        return;
      }
    }

    setRecording(true);
    recordTarget(viewFallback(g, view));
  }, [disabled, g, view, status.mock, commitLine, recordTarget]);

  const toggle = useCallback(() => {
    if (recording) stop(); else start();
  }, [recording, start, stop]);

  // Clean up on unmount.
  useEffect(() => () => {
    micRef.current?.stop();
    esRef.current?.close();
  }, []);

  // Untouched voice notes eligible for explicit cleanup.
  const cleanable = useMemo(
    () => (state?.doc?.notes ?? []).filter((n) => n.voice && !n.voice.edited && (n.text ?? '').trim()),
    [state?.doc?.notes],
  );

  const clean = useCallback(async () => {
    if (disabled || !g || cleaning || !cleanable.length) return;
    setCleaning(true);
    setVoiceError(null);
    const snapshot = cleanable.map((n) => structuredClone(n));
    const existingAnswers = new Map();
    for (const q of g.questions) {
      const a = store.get().doc.notes.find((n) => n.id === answerId(q.id));
      if (a) existingAnswers.set(a.id, structuredClone(a));
    }

    try {
      const res = await api.cleanVoice(g.id, { notes: snapshot });
      const puts = [];
      const deletes = [];
      const removedSet = new Set(res.removals ?? []);
      const updatedMap = new Map((res.updates ?? []).map((u) => [u.id, u]));

      for (const id of removedSet) deletes.push(id);
      for (const orig of snapshot) {
        if (removedSet.has(orig.id)) continue;
        const u = updatedMap.get(orig.id);
        const patch = {
          text: u?.text ?? orig.text,
          voice: { ...orig.voice, cleaned: true, edited: true },
        };
        if (u?.kind) patch.kind = u.kind;
        puts.push({ id: orig.id, patch });
      }

      const createdAnswerIds = [];
      for (const ans of res.answers ?? []) {
        const aid = answerId(ans.question);
        const prevAns = store.get().doc.notes.find((n) => n.id === aid);
        if (!prevAns) createdAnswerIds.push(aid);
        const qObj = g.questions.find((q) => q.id === ans.question);
        puts.push({
          id: aid,
          patch: {
            about: { question: ans.question },
            question: qObj?.question ?? '',
            text: ans.text || prevAns?.text || '',
            choice: ans.choice ?? (ans.text ? null : prevAns?.choice ?? null),
          },
        });
      }

      store.batchNotes({ puts, deletes });
      set((v) => ({
        ...v,
        toast: {
          text: res.summary || `Cleaned up ${snapshot.length} voice ${snapshot.length === 1 ? 'note' : 'notes'}.`,
          restoreNotes: {
            puts: [
              ...snapshot.map(({ id, ...rest }) => ({ id, patch: rest })),
              ...[...existingAnswers.entries()].map(([id, { id: _i, ...rest }]) => ({ id, patch: rest })),
            ],
            deletes: createdAnswerIds,
          },
        },
      }));
    } catch (e) {
      setVoiceError(e.message || 'Cleanup failed');
    } finally {
      setCleaning(false);
    }
  }, [disabled, g, cleaning, cleanable, store, set]);

  return {
    available: !disabled && status.available,
    ready: status.ready,
    loading: status.loading,
    claude: status.claude,
    mock: status.mock,
    recording,
    speaking,
    level,
    targetLabel,
    targetRect,
    lastLine,
    cleaning,
    cleanableCount: cleanable.length,
    error: voiceError,
    unavailableReason: !disabled && !status.available ? status.error : null,
    toggle,
    stop,
    clean,
    recordPick,
    dismissError: () => setVoiceError(null),
  };
}
