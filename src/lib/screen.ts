// Which layout the screen gets. Most of the app lays itself out with CSS widths (900px, 1400px), but
// near-square screens such as a Galaxy Z Fold's inner display (about 700 x 930 CSS px, 4:3) fall
// between those: too wide for the phone layout to look right, too short for the desktop one.
// They get their own tier: <html data-layout="fold-portrait|fold-landscape">, which the CSS and the
// deck page read. The Settings page shows the live numbers (Settings → Screen).
import { useSyncExternalStore } from 'react';

export type LayoutTier = 'phone' | 'fold-portrait' | 'fold-landscape' | 'tablet' | 'desktop';

/** Near-square and mid-sized: between 600 and 1100 CSS px wide, aspect between 2:3 and 3:2. */
export const FOLD_MIN_W = 600;
export const FOLD_MAX_W = 1100;
export const FOLD_MIN_ASPECT = 2 / 3;
export const FOLD_MAX_ASPECT = 3 / 2;

/** The tier for a viewport of width x height CSS px. Pure, for tests. */
export function layoutTier(width: number, height: number): LayoutTier {
  const aspect = width / Math.max(1, height);
  if (width >= FOLD_MIN_W && width <= FOLD_MAX_W && aspect >= FOLD_MIN_ASPECT && aspect <= FOLD_MAX_ASPECT) {
    return width <= height ? 'fold-portrait' : 'fold-landscape';
  }
  if (width <= 900) return 'phone';
  return width <= 1400 ? 'tablet' : 'desktop';
}

export const isFoldTier = (t: LayoutTier) => t === 'fold-portrait' || t === 'fold-landscape';

export interface ScreenInfo {
  width: number; height: number; dpr: number;
  physicalWidth: number; physicalHeight: number;
  orientation: 'portrait' | 'landscape';
  tier: LayoutTier;
}

const read = (): ScreenInfo => {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const dpr = window.devicePixelRatio || 1;
  return {
    width, height, dpr,
    physicalWidth: Math.round(width * dpr), physicalHeight: Math.round(height * dpr),
    orientation: width <= height ? 'portrait' : 'landscape',
    tier: layoutTier(width, height),
  };
};

let current: ScreenInfo | null = null;
const listeners = new Set<() => void>();
function update() {
  const next = read();
  const c = current;
  if (c && c.width === next.width && c.height === next.height && c.dpr === next.dpr) return;
  current = next;
  document.documentElement.dataset.layout = next.tier;
  listeners.forEach((l) => l());
}

/** Keep <html data-layout> in step with the window: resizes, rotation, folding and unfolding. */
export function watchScreen() {
  if (typeof window === 'undefined') return;
  update();
  window.addEventListener('resize', update);
  window.visualViewport?.addEventListener('resize', update);
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => { listeners.delete(l); };
}
const snapshot = () => current ?? (current = read());

export const useScreen = (): ScreenInfo => useSyncExternalStore(subscribe, snapshot, snapshot);
export const useLayoutTier = (): LayoutTier => useScreen().tier;
