import type { CapacitorConfig } from '@capacitor/cli';

// The Android app: the same Vite build (dist/) inside a WebView, fully offline.
// The app id is permanent: changing it makes a different app that can't update this one.
const config: CapacitorConfig = {
  appId: 'app.thegrimoire',
  appName: 'The Grimoire',
  webDir: 'dist',
  android: {
    // Backups and exports are files the user saves through the share sheet; nothing else is shared.
    allowMixedContent: false,
  },
};

export default config;
