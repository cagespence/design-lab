import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack } from '@ui-sdk/react/slider';
import { IconButton } from './IconButton.jsx';

// The tile size: one control for the grid and for the across view (graft 2).
export function SizeControl({ label, value, min, max, onChange }) {
  const clamp = (x) => Math.max(min, Math.min(max, Math.round(x)));
  return (
    <div className="size" role="group" aria-label={label}>
      <IconButton icon="zoomout" label="Smaller tiles" onClick={() => onChange(clamp(value - 40))} disabled={value <= min} />
      <Slider value={value} min={min} max={max} step={1} onValueChange={(x) => onChange(clamp(x))} className="size-slider">
        <SliderControl><SliderTrack><SliderIndicator /><SliderThumb aria-label={label} data-testid="size" /></SliderTrack></SliderControl>
      </Slider>
      <IconButton icon="zoomin" label="Bigger tiles" onClick={() => onChange(clamp(value + 40))} disabled={value >= max} />
    </div>
  );
}
