import { LIFE_COLORS, LIFE_FONTS } from '../lib/lifeStyle';
import { setSettings, useSettings } from '../lib/store';

/** Pick the typeface and color of the life numbers, with a live sample of each. */
export function LifeNumberStyle({ sample = 40 }: { sample?: number }) {
  const s = useSettings();
  const font = s.lifeFont ?? 'default';
  const color = s.lifeColor;
  const preset = LIFE_COLORS.some((c) => c.color === color);
  return (
    <div className="life-number-style">
      <div className="life-font-options" role="radiogroup" aria-label="Life number typeface">
        {LIFE_FONTS.map((f) => (
          <button
            key={f.id} type="button" role="radio" aria-checked={font === f.id} aria-label={f.label}
            className={`life-font-option ${font === f.id ? 'on' : ''}`}
            onClick={() => setSettings({ lifeFont: f.id })}
          >
            <span className="life-font-sample" style={{ fontFamily: f.family, color, fontSize: `${2 * (f.scale ?? 1)}rem` }}>{sample}</span>
            <span className="small">{f.label}</span>
          </button>
        ))}
      </div>
      <div className="life-color-options" role="radiogroup" aria-label="Life number color">
        {LIFE_COLORS.map((c) => (
          <button
            key={c.label} type="button" role="radio" aria-checked={color === c.color} aria-label={c.label} title={c.label}
            className={`life-color-swatch ${color === c.color ? 'on' : ''} ${c.color ? '' : 'auto'}`} style={c.color ? { background: c.color } : undefined}
            onClick={() => setSettings({ lifeColor: c.color })}
          >{c.color ? '' : 'A'}</button>
        ))}
        <label className={`life-color-swatch custom ${color && !preset ? 'on' : ''}`} title="Any color" style={color && !preset ? { background: color } : undefined}>
          <span aria-hidden>{color && !preset ? '' : '+'}</span>
          <input type="color" value={color ?? '#ffffff'} aria-label="Any color" onChange={(e) => setSettings({ lifeColor: e.target.value })} />
        </label>
      </div>
    </div>
  );
}
