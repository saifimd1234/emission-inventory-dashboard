import type { CSSProperties } from 'react';

/* The design's hairline range slider: a track, a filled span, a native input on top. */
export default function Slider({ value, min, max, step, onChange, fill, label }: {
  value: number; min: number; max: number; step: number;
  onChange: (v: number) => void;
  fill?: CSSProperties;
  label?: string;
}) {
  const pos = max > min ? (value - min) / (max - min) * 100 : 0;
  return (
    <div className="slider">
      <div className="slider-track" />
      <div className="slider-fill" style={fill || { left: 0, width: pos + '%' }} />
      <input type="range" aria-label={label} min={min} max={max} step={step} value={value}
        onChange={e => onChange(Number(e.target.value))} />
    </div>
  );
}
