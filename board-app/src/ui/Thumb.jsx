import { useState } from 'react';
import { fileUrl } from '../data/api.js';

// A frame's picture. Frames are served at full resolution (A5); a frame with no image yet (the
// fixture's, or one the stage didn't capture) shows its caption and what it shows instead.
export function FrameImage({ frame, fit = 'contain', eager = false, onSize, named }) {
  const [gone, setGone] = useState(null); // a picture that isn't on disk shows its words, not a broken icon
  if (frame?.src && gone !== frame.src) {
    return <img className="fimg" src={fileUrl(frame.src)} alt={frame.caption ?? ''} loading={eager ? 'eager' : 'lazy'} decoding="async" style={{ objectFit: fit }} draggable={false}
      onError={() => setGone(frame.src)} onLoad={onSize ? (e) => onSize(e.currentTarget.naturalHeight / e.currentTarget.naturalWidth) : undefined} />;
  }
  return <StandIn title={named ? 'No picture' : frame?.caption} body={frame?.shows} />;
}

export function StandIn({ title, body, live }) {
  return (
    <span className="standin" data-live={live ? '' : undefined} aria-hidden="true">
      {title && <span className="standin-t">{String(title).replace(/^\d+\.\s*/, '')}</span>}
      {body && <span className="standin-b">{body}</span>}
    </span>
  );
}

// A tile's picture for a scenario: its key frame, or the prototype start's caption when there are no frames.
export function GroupPicture({ group }) {
  const f = group.frames.find((x) => x.key && x.src) ?? group.frames.find((x) => x.src) ?? group.frames.find((x) => x.key) ?? group.frames[0];
  if (f) return <FrameImage frame={f} fit="cover" />;
  return <StandIn title={group.start?.caption} live />;
}
