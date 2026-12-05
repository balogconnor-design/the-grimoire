import { useState } from 'react';
import { installUpdate } from '../lib/apkUpdate';
import { isPortable } from '../lib/device';
import { installPortableUpdate } from '../lib/portableUpdate';
import { RELEASES_PAGE } from '../lib/updates';

type State = { kind: 'idle' } | { kind: 'downloading'; percent: number } | { kind: 'permission' } | { kind: 'opened' } | { kind: 'error'; message: string };

/**
 * "Download and install" for a newer version, with a release-page fallback. Android: download the APK
 * (with progress) and open the system installer. Portable Windows app: the launcher swaps the files in,
 * then the page reloads into the new version.
 */
export function UpdateInstall({ version }: { version: string }) {
  const portable = isPortable();
  const [state, setState] = useState<State>({ kind: 'idle' });
  const start = async () => {
    setState({ kind: 'downloading', percent: -1 });
    try {
      if (portable) {
        await installPortableUpdate(version);
        setState({ kind: 'opened' });
        window.location.reload();
        return;
      }
      const r = await installUpdate(version, (percent) => setState({ kind: 'downloading', percent }));
      setState(r === 'needs-permission' ? { kind: 'permission' } : { kind: 'opened' });
    } catch (e) {
      setState({ kind: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  };
  const busy = state.kind === 'downloading' || (portable && state.kind === 'opened');
  const label = state.kind === 'downloading' ? (state.percent >= 0 ? `Downloading… ${state.percent}%` : 'Downloading…')
    : portable && state.kind === 'opened' ? 'Restarting…'
      : state.kind === 'opened' ? 'Install again' : `Download and install ${version}`;
  return (
    <div className="update-install">
      <div className="row-actions">
        <button className="btn btn-primary btn-sm" onClick={() => void start()} disabled={busy}>{label}</button>
        <a className="link-btn small" href={RELEASES_PAGE} target="_blank" rel="noopener">Release page</a>
      </div>
      <p className="muted small" role="status">
        {state.kind === 'permission' && 'Android needs your OK first: turn on "Allow from this source" for The Grimoire, come back, and tap the button again. This is only asked once.'}
        {state.kind === 'opened' && (portable ? 'Installed. Reloading into the new version…' : 'Android is asking you to confirm: tap Update. Your decks, collection and settings stay.')}
        {state.kind === 'downloading' && portable && 'Downloading and installing. This takes a moment; keep this window open.'}
        {state.kind === 'error' && `${state.message} You can also get it from the release page.`}
        {state.kind === 'idle' && (portable ? 'Replaces the app next to The Grimoire.exe. The data folder stays.' : 'Installs over this app. Your data stays.')}
      </p>
    </div>
  );
}
