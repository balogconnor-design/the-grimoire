import { describe, expect, it } from 'vitest';
import { contrast, contrastChecks, mix, resolveTheme, THEME_PRESETS, themeVars } from '../src/lib/themes';

describe('themes', () => {
  it('computes WCAG contrast', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 0);
    expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 1);
    expect(contrast('#123456', '#123456')).toBe(1);
  });

  it('mixes colors', () => {
    expect(mix('#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(mix('#102030', '#102030', 0.3)).toBe('#102030');
  });

  it('every preset passes WCAG AA for every text pair', () => {
    for (const p of THEME_PRESETS) {
      const failing = contrastChecks(p.colors, p.base).filter((c) => !c.ok);
      expect(failing, p.name).toEqual([]);
    }
  });

  it('flags custom colors that are hard to read', () => {
    const checks = contrastChecks({ bg: '#141414', panel: '#1c1c1c', text: '#333333', accent: '#9b87f5' }, 'dark');
    expect(checks.find((c) => c.label === 'Text on panels')?.ok).toBe(false);
  });

  it('never changes the text over card art', () => {
    for (const p of THEME_PRESETS) {
      expect(Object.keys(themeVars(p.colors, p.base)).filter((k) => k.startsWith('--on-art'))).toEqual([]);
    }
  });

  it('keeps a preset with custom colors, ignores bad values, and falls back to Dark', () => {
    const r = resolveTheme({ preset: 'midnight', custom: { accent: '#ff0000', text: 'red' as string } });
    expect(r.preset.id).toBe('midnight');
    expect(r.colors.accent).toBe('#ff0000');
    expect(r.colors.text).toBe(THEME_PRESETS.find((p) => p.id === 'midnight')!.colors.text);
    expect(r.custom).toBe(true);
    expect(resolveTheme({ preset: 'gone' }).preset.id).toBe('dark');
  });
});
