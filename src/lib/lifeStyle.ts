// Life tracker: the look of the life numbers (Settings → Life tracker, or ☰ → Life numbers… in a game).
// The fonts are digit-only subsets bundled in public/fonts (see LICENSES.txt there), so they work offline.
import type { CSSProperties } from 'react';

export interface LifeFont { id: string; label: string; family?: string; /** Wide fonts are drawn smaller so 3 digits still fit. */ scale?: number }

export const LIFE_FONTS: LifeFont[] = [
  { id: 'default', label: 'Standard' },
  { id: 'cinzel', label: 'Ancient', family: "'Life Cinzel', Georgia, serif" },
  { id: 'orbitron', label: 'Sci-fi', family: "'Life Orbitron', system-ui, sans-serif", scale: 0.85 },
  { id: 'bangers', label: 'Comic', family: "'Life Bangers', Impact, sans-serif" },
  { id: 'creepster', label: 'Spooky', family: "'Life Creepster', fantasy" },
  { id: 'arcade', label: 'Arcade', family: "'Life Press Start', ui-monospace, monospace", scale: 0.62 },
];

/** Preset colors (undefined = the panel's normal text color). Any other color can be picked too. */
export const LIFE_COLORS: { label: string; color?: string }[] = [
  { label: 'Automatic' },
  { label: 'Gold', color: '#f4c95d' },
  { label: 'Red', color: '#ff6b6b' },
  { label: 'Green', color: '#6be675' },
  { label: 'Blue', color: '#6cb8ff' },
  { label: 'Purple', color: '#c39bff' },
];

export const lifeFont = (id: string | undefined) => LIFE_FONTS.find((f) => f.id === id) ?? LIFE_FONTS[0];

/** CSS variables for the life table (read by .life-total in styles.css). */
export function lifeNumberVars(fontId: string | undefined, color: string | undefined): CSSProperties {
  const f = lifeFont(fontId);
  return {
    ...(f.family ? { '--life-font': f.family } : {}),
    ...(f.scale ? { '--life-scale': String(f.scale) } : {}),
    ...(color ? { '--life-color': color } : {}),
  } as CSSProperties;
}
