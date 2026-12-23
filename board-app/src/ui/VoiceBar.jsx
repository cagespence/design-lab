import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@ui-sdk/react/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@ui-sdk/react/tooltip';
import { useMeter, useVoiceControl } from '../voice/context.js';
import { Icon } from './icons.jsx';
import { IconButton } from './IconButton.jsx';

// Talk: on, words go to a running note on the screen in view until something is placed.
export function TalkButton({ prefix = '' }) {
  const voice = useVoiceControl();
  if (!voice?.available) return null;
  const live = voice.recording && !voice.once;
  return (
    <Tooltip>
      <TooltipTrigger render={<Button className="dk talkb" aria-pressed={live} aria-label={live ? 'Stop talking' : 'Talk'} data-testid={prefix ? `${prefix}-talk` : 'talk'}
        onClick={() => (voice.once ? voice.stop() : voice.toggle())} />}>
        {live ? <span className="vstopi" aria-hidden="true" /> : <Icon name="mic" />}
        <span className="dk-w">{live ? 'Stop' : 'Talk'}</span>
      </TooltipTrigger>
      <TooltipContent>{live ? 'Stop talking' : 'Talk while you look around, or hold ⌥ and click to talk about one thing'}<kbd>T</kbd></TooltipContent>
    </Tooltip>
  );
}

// Fix mishearings and fillers in the voice notes nobody has edited. It sits with the notes it changes.
export function CleanButton({ prefix = '' }) {
  const voice = useVoiceControl();
  if (!voice?.available || !voice.claude || voice.recording || !voice.cleanableCount) return null;
  return (
    <Button className="cleanb" disabled={voice.cleaning} data-testid={prefix ? `${prefix}-voice-clean` : 'voice-clean'} onClick={() => voice.clean()}
      title="Fix misheard words, drop the ums and join split thoughts in your voice notes">
      <Icon name="sparkle" /><span>{voice.cleaning ? 'Cleaning…' : `Clean up ${voice.cleanableCount}`}</span>
    </Button>
  );
}

// Speak into one note or field: listens until it's saved or left. `focus` puts the caret there first.
// `here`: the words are going into this one, so only its mic is lit.
export function MicButton({ focus, testid, here = true }) {
  const voice = useVoiceControl();
  if (!voice?.available) return null;
  const lit = voice.recording && here;
  return (
    <IconButton icon="mic" className="ib micb" label={lit ? 'Listening' : 'Speak this note'} aria-pressed={lit} data-testid={testid}
      onPointerDown={(e) => e.preventDefault()}
      onClick={() => { focus?.(); if (voice.recording) { if (voice.once) voice.stop(); } else voice.start({ once: true }); }} />
  );
}

export function Meter() {
  const m = useMeter(useVoiceControl());
  return (
    <span className="vmeter" aria-hidden="true" data-hot={m?.speaking ? '' : undefined}>
      {[1, 2, 3, 4, 5].map((i) => <span key={i} className={i <= (m?.level ?? 0) ? 'on' : ''} />)}
    </span>
  );
}

// Where the voice status floats: right above the microphone.
export function VoiceSlot({ on = true }) {
  const voice = useVoiceControl();
  const ref = useRef(null);
  useEffect(() => {
    if (!on || !voice) return undefined;
    voice.setSlot(ref.current);
    return () => voice.setSlot((s) => (s === ref.current ? null : s));
  }, [on, !!voice]);
  return <span className="voice-slot" ref={ref} />;
}

// What it heard, and where the words are going.
export function VoiceStatus() {
  const voice = useVoiceControl();
  const m = useMeter(voice);
  if (!voice) return null;
  if (!voice.recording) {
    if (!voice.error) return null;
    return (
      <div className="voice-pill voice-err" role="alert" data-testid="voice-error">
        <span className="vmsg">{voice.error}</span>
        <IconButton icon="close" label="Dismiss" onClick={() => voice.dismissError()} />
      </div>
    );
  }
  const { dest } = voice;
  // Words going to an open note show up in it; the rest are shown here as they're heard.
  const words = dest?.kind === 'view' && m.line;
  const pill = (
    <div className="voice-pill" role="status" data-voice-ui="" data-to={dest?.kind} data-testid="voice-pill">
      <span className="vhead">
        <Meter />
        {voice.loading && !voice.ready ? <span className="vmsg">Getting ready, keep talking…</span>
          : dest && <span className="vtarget" title={dest.title} data-testid="voice-target">{dest.kind === 'pin' && <Icon name="pin" />}{dest.label}</span>}
        {!voice.slot && <Button className="vstop" onClick={() => voice.stop()} data-testid="voice-stop">Stop</Button>}
      </span>
      {words && <Heard key={m.line} text={m.line} />}
    </div>
  );
  return voice.slot ? createPortal(pill, voice.slot) : pill;
}

// The last thing heard, for as long as it takes to check it.
function Heard({ text }) {
  const [on, setOn] = useState(true);
  useEffect(() => { const id = setTimeout(() => setOn(false), 6000); return () => clearTimeout(id); }, []);
  return on ? <span className="vline" data-testid="voice-last">{text}</span> : null;
}
