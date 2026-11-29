// Android app: download a release APK and open Android's installer (ApkUpdaterPlugin.java). The native
// side checks the APK first (same app, newer, same signing key), so an update never asks anyone to uninstall.
import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';

interface ApkUpdaterPlugin {
  canInstall(): Promise<{ allowed: boolean }>;
  openInstallSettings(): Promise<void>;
  downloadAndInstall(o: { url: string }): Promise<void>;
  addListener(event: 'progress', fn: (p: { percent: number }) => void): Promise<PluginListenerHandle>;
}

const ApkUpdater = registerPlugin<ApkUpdaterPlugin>('ApkUpdater');

/** The release workflow names each APK the-grimoire-<version>.apk, on the v<version> release. */
export const apkUrl = (version: string) => `https://github.com/balogconnor-design/the-grimoire/releases/download/v${version}/the-grimoire-${version}.apk`;

export type InstallResult = 'installer-opened' | 'needs-permission';

/**
 * Download and open the installer. The first time, Android needs "Install unknown apps" allowed for
 * The Grimoire: this opens that switch and returns 'needs-permission' (tap again after allowing).
 * Throws with a readable message when the download fails or the APK doesn't check out.
 */
export async function installUpdate(version: string, onProgress?: (percent: number) => void): Promise<InstallResult> {
  if (!(await ApkUpdater.canInstall()).allowed) {
    await ApkUpdater.openInstallSettings();
    return 'needs-permission';
  }
  const sub = onProgress ? await ApkUpdater.addListener('progress', (p) => onProgress(p.percent)) : undefined;
  try {
    await ApkUpdater.downloadAndInstall({ url: apkUrl(version) });
    return 'installer-opened';
  } finally {
    await sub?.remove();
  }
}
