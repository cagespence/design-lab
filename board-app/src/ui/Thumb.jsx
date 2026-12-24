import { useEffect, useState } from 'react';
import { fileUrl, isMissing } from '../data/api.js';

// A frame's picture, as wide as it is shown: 320 in menus and lists, 960 on the canvas and tiles, 0 for
// the capture itself. `still`: never drawn a moment later than what's around it. A frame with no image yet (the fixture's, or one the stage didn't capture) shows
// its caption and what it shows instead. `under`: the smallest copy shows until the picture is in.
export function FrameImage({ frame, fit = 'contain', width = 960, eager = false, under = false, still = false, onSize, named }) {
  const [gone, setGone] = useState(null); // a picture that isn't on disk shows its words, not a broken icon
  if (frame?.src && gone !== frame.src && !isMissing(frame.src)) {
    return <img className="fimg" src={fileUrl(frame.src, width)} alt={frame.caption ?? ''} loading={eager ? 'eager' : 'lazy'} decoding={still ? 'sync' : 'async'} draggable={false}
      style={{ objectFit: fit, ...(under && { background: `url("${fileUrl(frame.src, 320)}") top / 100% auto no-repeat` }) }}
      onError={() => setGone(frame.src)} onLoad={onSize ? (e) => onSize(e.currentTarget.naturalHeight / e.currentTarget.naturalWidth) : undefined} />;
  }
  return <StandIn title={named ? 'No picture' : frame?.caption} body={frame?.shows} />;
}

// The capture itself over its smaller copy, once it's ready to be drawn: the copy stays, so nothing blinks.
export function FullImage({ frame }) {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    if (!frame.src || isMissing(frame.src)) return undefined;
    let gone = false;
    const url = fileUrl(frame.src, 0), pic = new Image();
    pic.src = url; pic.decode().then(() => { if (!gone) setSrc(url); }, () => {});
    return () => { gone = true; };
  }, [frame.src]);
  return src && <img className="fimg fimg-full" src={src} alt="" decoding="sync" draggable={false} style={{ objectFit: 'cover' }} />;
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
export function GroupPicture({ group, width }) {
  const f = group.frames.find((x) => x.key && x.src) ?? group.frames.find((x) => x.src) ?? group.frames.find((x) => x.key) ?? group.frames[0];
  if (f) return <FrameImage frame={f} fit="cover" width={width} />;
  return <StandIn title={group.start?.caption} live />;
}
