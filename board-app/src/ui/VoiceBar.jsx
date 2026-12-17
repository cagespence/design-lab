import { Button } from '@ui-sdk/react/button';
import { Icon } from './icons.jsx';
import { IconButton } from './IconButton.jsx';

// Talk toggle + explicit Clean up button for Header and Card bars.
export function VoiceControls({ voice, prefix = '' }) {
  if (!voice?.available) return null;
  const tid = (name) => (prefix ? `${prefix}-${name}` : name);
  const showClean = !voice.recording && voice.cleanableCount > 0 && voice.claude;
  return (
    <>
      <Button
        className="talkb"
        aria-pressed={voice.recording}
        aria-label={voice.recording ? 'Stop talking' : 'Talk: point and narrate notes'}
        data-testid={tid('talk')}
        onClick={() => voice.toggle()}
        title={voice.recording ? 'Stop voice review' : 'Talk: point at anything and speak your notes'}
      >
        {voice.recording ? <span className="vdot" aria-hidden="true" /> : <Icon name="mic" />}
        <span>{voice.recording ? 'Stop' : 'Talk'}</span>
      </Button>
      {showClean && (
        <Button
          className="cleanb"
          disabled={voice.cleaning}
          data-testid={tid('voice-clean')}
          onClick={() => voice.clean()}
          title="Merge pause splits, fix misheard UI terms, and tidy untouched voice notes"
        >
          <Icon name="sparkle" />
          <span>{voice.cleaning ? 'Cleaning…' : `Clean up (${voice.cleanableCount})`}</span>
        </Button>
      )}
    </>
  );
}

// Floating live status pill + subtle non-blocking hover highlight while talking.
export function VoiceOverlay({ voice, marking }) {
  if (!voice) return null;
  const bars = Math.round((voice.level / 100) * 5);
  return (
    <>
      {voice.recording && !marking && voice.targetRect && (
        <div
          className="voice-hov"
          data-testid="voice-hover"
          style={{
            left: voice.targetRect.left,
            top: voice.targetRect.top,
            width: voice.targetRect.width,
            height: voice.targetRect.height,
          }}
        />
      )}
      {voice.recording && (
        <div className="voice-pill" role="status" data-voice-ui="" data-testid="voice-pill">
          <span className={`vdot${voice.speaking ? ' hot' : ''}`} aria-hidden="true" />
          <span className="vmeter" aria-hidden="true">
            {[0, 1, 2, 3, 4].map((i) => <span key={i} className={i < bars ? 'on' : ''} />)}
          </span>
          {voice.loading && !voice.ready
            ? <span className="vmsg">Loading Whisper (speech is queued)…</span>
            : (
              <>
                {voice.targetLabel && <span className="vtarget" title={voice.targetLabel} data-testid="voice-target">◆ {voice.targetLabel}</span>}
                {voice.lastLine && <span className="vline" title={voice.lastLine} data-testid="voice-last">› {voice.lastLine}</span>}
                {!voice.lastLine && !voice.targetLabel && <span className="vmsg">Listening…</span>}
              </>
            )}
          <Button className="vstop" onClick={() => voice.stop()} data-testid="voice-stop">Stop</Button>
        </div>
      )}
      {!voice.recording && voice.error && (
        <div className="voice-pill voice-err" role="alert" data-voice-ui="" data-testid="voice-error">
          <span className="vmsg">{voice.error}</span>
          <IconButton icon="close" label="Dismiss voice error" onClick={() => voice.dismissError()} />
        </div>
      )}
    </>
  );
}
