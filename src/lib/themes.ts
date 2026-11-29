// Themes: a few presets, each set by four key colors, plus a custom color for any of the four.
// The rest of the palette (borders, secondary text, accent shades) is worked out from those four,
// on top of the dark or light base in styles.css. Status, MTG and tag colors come from the base.

export type ThemeBase = 'dark' | 'light';
export interface ThemeColors { bg: string; panel: string; text: string; accent: string }
export interface ThemePreset { id: string; name: string; base: ThemeBase; colors: ThemeColors }
/** What's saved in settings: a preset, and any of its four colors changed by hand. */
export interface ThemeChoice { preset: string; custom?: Partial<ThemeColors> }

export const THEME_PRESETS: ThemePreset[] = [
  { id: 'dark', name: 'Dark', base: 'dark', colors: { bg: '#141414', panel: '#1c1c1c', text: '#ececec', accent: '#9b87f5' } },
  { id: 'light', name: 'Light', base: 'light', colors: { bg: '#f3f5f8', panel: '#ffffff', text: '#18202c', accent: '#6a4fd6' } },
  { id: 'midnight', name: 'Midnight', base: 'dark', colors: { bg: '#0f1522', panel: '#172033', text: '#e6ecf5', accent: '#4fb6d8' } },
  { id: 'forest', name: 'Forest', base: 'dark', colors: { bg: '#111914', panel: '#18231c', text: '#e7efe8', accent: '#d4a94a' } },
  { id: 'parchment', name: 'Parchment', base: 'light', colors: { bg: '#f4ecdc', panel: '#fbf6ec', text: '#2b2117', accent: '#9c3d2b' } },
  { id: 'contrast', name: 'High contrast', base: 'dark', colors: { bg: '#000000', panel: '#0d0d0d', text: '#ffffff', accent: '#ffd23f' } },
];

export const COLOR_LABELS: Record<keyof ThemeColors, string> = { bg: 'Background', panel: 'Panels', text: 'Text', accent: 'Accent' };

const presetOf = (id: string | undefined) => THEME_PRESETS.find((p) => p.id === id) ?? THEME_PRESETS[0];

/** The theme to use when none is saved yet: the old dark/light switch's choice, else dark. */
export function legacyThemeChoice(): ThemeChoice {
  try {
    return { preset: localStorage.getItem('deckforge.theme') === 'light' ? 'light' : 'dark' };
  } catch {
    return { preset: 'dark' };
  }
}

/** The preset and its four colors (with any custom ones) for a saved choice. */
export function resolveTheme(choice: ThemeChoice | undefined): { preset: ThemePreset; colors: ThemeColors; custom: boolean } {
  const c = choice ?? legacyThemeChoice();
  const preset = presetOf(c.preset);
  const custom = Object.fromEntries(Object.entries(c.custom ?? {}).filter(([, v]) => isHex(v))) as Partial<ThemeColors>;
  return { preset, colors: { ...preset.colors, ...custom }, custom: Object.keys(custom).length > 0 };
}

// ---------- Color math ----------

const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
const hex = (c: number[]) => '#' + c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');

/** `a` moved toward `b` by `t` (0..1). */
export function mix(a: string, b: string, t: number): string {
  const x = rgb(a), y = rgb(b);
  return hex(x.map((v, i) => v + (y[i] - v) * t));
}

const rgba = (c: string, alpha: number) => `rgba(${rgb(c).join(', ')}, ${alpha})`;

/** WCAG relative luminance. */
function luminance(c: string): number {
  const [r, g, b] = rgb(c).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** White or near-black, whichever reads better on `c`. */
const onColor = (c: string) => (contrast('#ffffff', c) >= contrast('#111111', c) ? '#ffffff' : '#111111');

/** Every CSS variable the four colors set. */
export function themeVars(colors: ThemeColors, base: ThemeBase): Record<string, string> {
  const { bg, panel, text, accent } = colors;
  const dark = base === 'dark';
  const accentStrong = mix(accent, '#000000', dark ? 0.1 : 0.12);
  return {
    '--bg': bg,
    '--bg-2': mix(bg, text, 0.03),
    '--panel': panel,
    '--panel-2': mix(panel, text, dark ? 0.06 : 0.035),
    '--border': mix(panel, text, 0.12),
    '--border-strong': mix(panel, text, 0.2),
    '--text': text,
    '--text-2': mix(text, panel, 0.22),
    '--muted': mix(text, panel, dark ? 0.42 : 0.34), // light panels need it darker to stay readable
    '--accent': accent,
    '--accent-strong': accentStrong,
    '--accent-soft': rgba(accent, dark ? 0.16 : 0.1),
    '--on-accent': onColor(accentStrong),
  };
}

export interface ContrastCheck { label: string; ratio: number; ok: boolean }

/** WCAG AA (4.5:1 for normal text) for the pairs people actually read. */
export function contrastChecks(colors: ThemeColors, base: ThemeBase): ContrastCheck[] {
  const v = themeVars(colors, base);
  const pairs: [string, string, string][] = [
    ['Text on the background', v['--text'], v['--bg']],
    ['Text on panels', v['--text'], v['--panel']],
    ['Secondary text on panels', v['--muted'], v['--panel']],
    ['Links and accents on panels', v['--accent'], v['--panel']],
    ['Links and accents on the background', v['--accent'], v['--bg']],
    ['Button text', v['--on-accent'], v['--accent-strong']],
  ];
  return pairs.map(([label, a, b]) => {
    const ratio = contrast(a, b);
    return { label, ratio, ok: ratio >= 4.5 };
  });
}

// ---------- Applying ----------

/** localStorage copy of the applied theme, read by public/theme-boot.js before the app loads (no flash). */
export const THEME_BOOT_KEY = 'grimoire.theme';
let applied: string[] = [];

export function applyTheme(choice: ThemeChoice | undefined) {
  const { preset, colors, custom } = resolveTheme(choice);
  const root = document.documentElement;
  // The two built-in presets are exactly styles.css; anything else sets its colors inline.
  const vars = custom || (preset.id !== 'dark' && preset.id !== 'light') ? themeVars(colors, preset.base) : {};
  for (const k of applied) root.style.removeProperty(k);
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  applied = Object.keys(vars);
  root.dataset.theme = preset.base;
  // Colors the browser/phone status bar to match, including the installed app.
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', colors.bg);
  try {
    localStorage.setItem(THEME_BOOT_KEY, JSON.stringify({ base: preset.base, vars, bg: colors.bg }));
  } catch { /* storage unavailable: the theme still applies once settings load */ }
}
