import { useEffect, useState } from 'react';
import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack } from '@ui-sdk/react/slider';
import { IconButton } from './IconButton.jsx';

// The tile size: one control for the grid and for the across view (graft 2).
// A drag moves the tiles straight away by setting --tw on `target` (no render of the whole grid per
// step, which is what made zooming feel slow, parked level 5); the board takes the size on release.
export function SizeControl({ label, value, min, max, onChange, target }) {
  const clamp = (x) => Math.max(min, Math.min(max, Math.round(x)));
  const [live, setLive] = useState(value);
  useEffect(() => { setLive(value); }, [value]);
  const move = (x) => {
    const v = clamp(x);
    setLive(v);
    const el = target && document.querySelector(target);
    if (el) el.style.setProperty('--tw', `${v}px`);
  };
  return (
    <div className="isl size" role="group" aria-label={label}>
      <IconButton icon="zoomout" label="Smaller tiles" onClick={() => onChange(clamp(value - 60))} disabled={value <= min} />
      <Slider value={live} min={min} max={max} step={1} onValueChange={move} onValueCommit={(x) => onChange(clamp(x))} className="size-slider">
        <SliderControl><SliderTrack><SliderIndicator /><SliderThumb aria-label={label} data-testid="size" /></SliderTrack></SliderControl>
      </Slider>
      <IconButton icon="zoomin" label="Bigger tiles" onClick={() => onChange(clamp(value + 60))} disabled={value >= max} />
    </div>
  );
}
