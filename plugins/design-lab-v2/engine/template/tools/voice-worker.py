#!/usr/bin/env python3
"""Local speech-to-text worker for the design-lab gate board.

Ported from scribe's Silero VAD + MLX Whisper pipeline (mic only; no Swift,
Core Audio, Accessibility, or ScreenCaptureKit).

Protocol:
  stdin  — binary packets: <B3xId (cmd, count, t_sec) + optional float32 PCM (16 kHz mono)
           cmd 0: audio samples (count * 4 bytes), t = seconds since session start
           cmd 1: flush current utterance and drain pending transcriptions
           cmd 2: reset VAD + Whisper prompt context for a new session
  stdout — one JSON event per line:
           {"type": "ready", "model": "..."}
           {"type": "speech_start", "t": ...}
           {"type": "speech_end", "id": 1, "start": ..., "end": ...}
           {"type": "line", "id": 1, "start": ..., "end": ..., "text": "...", "filler": false}
           {"type": "drop", "id": 1}
           {"type": "flushed"} | {"type": "reset"} | {"type": "error", "message": "..."}
"""

from __future__ import annotations

import argparse
import json
import os
import queue
import re
import struct
import sys
import threading
from collections import deque
from dataclasses import dataclass

DEFAULT_MODEL = "mlx-community/whisper-large-v3-turbo"
LANGUAGE = "en"

SAMPLE_RATE = 16000
CMD_AUDIO = 0
CMD_FLUSH = 1
CMD_RESET = 2
_PACKET = struct.Struct("<B3xId")

# Utterance segmentation (Silero VAD at 16 kHz)
VAD_FRAME = 512                         # 32 ms
FRAME_SEC = VAD_FRAME / SAMPLE_RATE
SPEECH_ON, SPEECH_OFF = 0.5, 0.35       # hysteresis on speech probability
END_SILENCE = round(0.7 / FRAME_SEC)    # pause that ends an utterance
PRE_ROLL = round(0.3 / FRAME_SEC)       # audio kept before speech onset
POST_ROLL = round(0.25 / FRAME_SEC)     # trailing silence kept after speech
MIN_SPEECH = round(0.25 / FRAME_SEC)    # shorter blips are dropped
MAX_UTTERANCE = round(25 / FRAME_SEC)   # Whisper's window is 30 s
SPLIT_LOOKBACK = round(10 / FRAME_SEC)  # how far back to look for a pause to split on
PROMPT_CHARS = 200

FILLER_WORDS = {
    "um", "umm", "uh", "uhm", "erm", "er", "ah", "oh", "mm", "hmm", "mhm", "mm-hmm",
    "yeah", "yep", "yes", "okay", "ok", "so", "right", "alright", "well", "like",
}

_emit_lock = threading.Lock()


def emit(event: dict) -> None:
    with _emit_lock:
        sys.stdout.write(json.dumps(event, ensure_ascii=False) + "\n")
        sys.stdout.flush()


def is_filler(text: str) -> bool:
    words = re.findall(r"[a-z'-]+", text.lower())
    return bool(words) and all(w.strip("'-") in FILLER_WORDS or w in FILLER_WORDS for w in words)


def _unreliable(segment: dict) -> bool:
    return (
        segment.get("compression_ratio", 0.0) > 2.4
        or (segment.get("no_speech_prob", 0.0) > 0.6 and segment.get("avg_logprob", 0.0) < -1.0)
    )


def check_deps() -> int:
    missing = []
    for mod in ("numpy", "torch", "silero_vad", "mlx_whisper"):
        try:
            __import__(mod)
        except Exception as e:  # noqa: BLE001
            missing.append(f"{mod}: {e}")
    if missing:
        emit({"ok": False, "error": "; ".join(missing)})
        return 1
    emit({"ok": True})
    return 0


@dataclass
class Utterance:
    utt_id: int
    start: float
    end: float
    audio: object  # np.ndarray


class Segmenter:
    """Cut 16 kHz mono audio into utterances at pauses using Silero VAD."""

    def __init__(self, vad, on_start, on_utterance) -> None:
        import numpy as np

        self._np = np
        self.vad = vad
        self.on_start = on_start
        self.on_utterance = on_utterance
        self._next_id = 0
        self.reset()

    def reset(self) -> None:
        self.buf = self._np.zeros(0, self._np.float32)
        self.buf_t = 0.0
        self.pre: deque = deque(maxlen=PRE_ROLL)
        self.frames: list = []
        self.start = 0.0
        self.speech = 0
        self.silence = 0
        self.last_dip = 0
        try:
            self.vad.reset_states()
        except Exception:  # noqa: BLE001
            pass

    def feed(self, t: float, samples) -> None:
        np = self._np
        expected = self.buf_t + len(self.buf) / SAMPLE_RATE
        if not len(self.buf) or abs(t - expected) > 0.25:
            self.buf_t = t - len(self.buf) / SAMPLE_RATE
        self.buf = np.concatenate([self.buf, samples])
        n = len(self.buf) // VAD_FRAME
        for i in range(n):
            frame = self.buf[i * VAD_FRAME : (i + 1) * VAD_FRAME]
            self._frame(self.buf_t + i * FRAME_SEC, frame)
        self.buf = self.buf[n * VAD_FRAME :]
        self.buf_t += n * FRAME_SEC

    def _frame(self, t: float, frame) -> None:
        import torch

        prob = self.vad(torch.from_numpy(frame), SAMPLE_RATE).item()
        if not self.frames:
            if prob >= SPEECH_ON:
                self.frames = [*self.pre, frame]
                self.start = max(0.0, t - len(self.pre) * FRAME_SEC)
                self.pre.clear()
                self.speech, self.silence, self.last_dip = 1, 0, 0
                self.on_start(self.start)
            else:
                self.pre.append(frame)
            return

        self.frames.append(frame)
        if prob >= SPEECH_OFF:
            self.speech += 1
            self.silence = 0
        else:
            self.silence += 1
            self.last_dip = len(self.frames)

        if self.silence >= END_SILENCE:
            self._emit(len(self.frames) - self.silence + POST_ROLL)
        elif len(self.frames) >= MAX_UTTERANCE:
            recent = self.last_dip > len(self.frames) - SPLIT_LOOKBACK
            self._emit(self.last_dip if recent else len(self.frames), continues=True)

    def _emit(self, n: int, continues: bool = False) -> None:
        frames, rest = self.frames[:n], self.frames[n:]
        if self.speech >= MIN_SPEECH and frames:
            audio = self._np.concatenate(frames)
            self._next_id += 1
            end = self.start + len(audio) / SAMPLE_RATE
            self.on_utterance(Utterance(self._next_id, self.start, end, audio))
        if continues:
            self.start += n * FRAME_SEC
            self.frames = rest
            self.speech, self.silence, self.last_dip = len(rest), 0, 0
        else:
            self.frames = []
            self.pre.extend(rest)

    def flush(self) -> None:
        if self.frames:
            self._emit(min(len(self.frames), len(self.frames) - self.silence + POST_ROLL))


class Transcriber:
    """Owns the MLX Whisper model on one background thread."""

    def __init__(self, model: str, language: str) -> None:
        self.model = model
        self.language = language
        self._queue: queue.Queue = queue.Queue()
        self._context = ""
        self._thread = threading.Thread(target=self._run, daemon=True)

    def start(self) -> Transcriber:
        self._thread.start()
        return self

    def submit(self, item) -> None:
        self._queue.put(item)

    def _run(self) -> None:
        import numpy as np

        transcribe = None
        try:
            try:
                from huggingface_hub.utils import disable_progress_bars
                disable_progress_bars()
            except Exception:  # noqa: BLE001
                pass
            import mlx_whisper

            mlx_whisper.transcribe(
                np.zeros(SAMPLE_RATE, np.float32),
                path_or_hf_repo=self.model,
                language=self.language,
            )
            transcribe = mlx_whisper.transcribe
            emit({"type": "ready", "model": self.model})
        except Exception as e:  # noqa: BLE001
            emit({"type": "error", "message": f"{type(e).__name__}: {e}"})

        while True:
            item = self._queue.get()
            if item is None:
                return
            if item == "RESET":
                self._context = ""
                emit({"type": "reset"})
                continue
            if item == "FLUSH":
                emit({"type": "flushed"})
                continue
            utt: Utterance = item
            if transcribe is None:
                emit({"type": "drop", "id": utt.utt_id})
                continue
            try:
                result = transcribe(
                    utt.audio,
                    path_or_hf_repo=self.model,
                    language=self.language,
                    condition_on_previous_text=False,
                    initial_prompt=self._context or None,
                )
                text = " ".join(
                    seg["text"].strip()
                    for seg in result.get("segments", [])
                    if not _unreliable(seg)
                )
                text = re.sub(r"\s+", " ", text).strip()
                if not text:
                    emit({"type": "drop", "id": utt.utt_id})
                    continue
                self._context = text[-PROMPT_CHARS:]
                emit({
                    "type": "line",
                    "id": utt.utt_id,
                    "start": round(utt.start, 3),
                    "end": round(utt.end, 3),
                    "text": text,
                    "filler": is_filler(text),
                })
            except Exception as e:  # noqa: BLE001
                emit({"type": "drop", "id": utt.utt_id, "error": str(e)})


def run(model: str, language: str) -> int:
    import numpy as np
    import torch
    from silero_vad import load_silero_vad

    torch.set_num_threads(1)
    vad = load_silero_vad()
    transcriber = Transcriber(model, language).start()

    def on_start(t: float) -> None:
        emit({"type": "speech_start", "t": round(t, 3)})

    def on_utterance(utt: Utterance) -> None:
        emit({
            "type": "speech_end",
            "id": utt.utt_id,
            "start": round(utt.start, 3),
            "end": round(utt.end, 3),
        })
        transcriber.submit(utt)

    segmenter = Segmenter(vad, on_start, on_utterance)
    stream = sys.stdin.buffer
    while True:
        header = stream.read(_PACKET.size)
        if len(header) < _PACKET.size:
            break
        cmd, count, t = _PACKET.unpack(header)
        if cmd == CMD_AUDIO:
            size = count * 4
            data = stream.read(size)
            if len(data) < size:
                break
            samples = np.frombuffer(data, dtype=np.float32).copy()
            segmenter.feed(t, samples)
        elif cmd == CMD_FLUSH:
            segmenter.flush()
            transcriber.submit("FLUSH")
        elif cmd == CMD_RESET:
            segmenter.reset()
            transcriber.submit("RESET")

    segmenter.flush()
    transcriber.submit(None)
    return 0


def main() -> None:
    parser = argparse.ArgumentParser(description="design-lab local voice worker")
    parser.add_argument("--check", action="store_true", help="check dependencies and exit")
    parser.add_argument("--model", default=os.environ.get("DESIGN_LAB_VOICE_MODEL", DEFAULT_MODEL))
    parser.add_argument("--language", default=os.environ.get("DESIGN_LAB_VOICE_LANGUAGE", LANGUAGE))
    args = parser.parse_args()
    if args.check:
        sys.exit(check_deps())
    sys.exit(run(args.model, args.language))


if __name__ == "__main__":
    main()
