import { describe, expect, it } from 'vitest';
import { isFoldTier, layoutTier } from '../src/lib/screen';

describe('layoutTier', () => {
  it('gives a Galaxy Z Fold inner screen the Fold layout, upright and sideways', () => {
    // 1848 x 2448 at about 2.6x, with and without the status and navigation bars.
    expect(layoutTier(704, 933)).toBe('fold-portrait');
    expect(layoutTier(704, 880)).toBe('fold-portrait');
    expect(layoutTier(933, 704)).toBe('fold-landscape');
    expect(layoutTier(933, 650)).toBe('fold-landscape');
    // A bigger Screen zoom setting makes the layout smaller: still the Fold layout.
    expect(layoutTier(616, 816)).toBe('fold-portrait');
    expect(layoutTier(860, 640)).toBe('fold-landscape');
  });
  it('leaves phones, the cover screen and phones turned sideways alone', () => {
    expect(layoutTier(475, 751)).toBe('phone'); // Fold cover screen
    expect(layoutTier(412, 915)).toBe('phone');
    expect(layoutTier(915, 412)).toBe('tablet'); // too wide for its height to be near-square
    expect(layoutTier(390, 844)).toBe('phone');
  });
  it('leaves desktop windows and tall tablets alone', () => {
    expect(layoutTier(1280, 720)).toBe('tablet');
    expect(layoutTier(1920, 1080)).toBe('desktop');
    expect(layoutTier(1366, 1024)).toBe('tablet');
    expect(layoutTier(744, 1133)).toBe('phone'); // iPad mini upright: taller than 3:2
  });
  it('isFoldTier', () => {
    expect(isFoldTier('fold-portrait')).toBe(true);
    expect(isFoldTier('fold-landscape')).toBe(true);
    expect(isFoldTier('phone')).toBe(false);
    expect(isFoldTier('desktop')).toBe(false);
  });
});
