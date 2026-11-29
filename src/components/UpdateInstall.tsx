import { useState } from 'react';
import { installUpdate } from '../lib/apkUpdate';
import { RELEASES_PAGE } from '../lib/updates';

type State = { kind: 'idle' } | { kind: 'downloading'; percent: number } | { kind: 'permission' } | { kind: 'opened' } | { kind: 'error'; message: string };

/** Android app: "Download and install" for a newer version, with progress and a release-page fallback. */
export function UpdateInstall({ version }: { version: string }) {
  const [state, setState] = useState<State>({ kind: 'idle' });
  const start = async () => {
    setState({ kind: 'downloading', percent: -1 });
    try {
      const r = await installUpdate(version, (percent) => setState({ kind: 'downloading', percent }));
      setState(r === 'needs-permission' ? { kind: 'permission' } : { kind: 'opened' });
    } catch (e) {
      setState({ kind: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  };
  const busy = state.kind === 'downloading';
  return (
    <div className="update-install">
      <div className="row-actions">
        <button className="btn btn-primary btn-sm" onClick={() => void start()} disabled={busy}>
          {busy ? (state.percent >= 0 ? `Downloading… ${state.percent}%` : 'Downloading…') : state.kind === 'opened' ? 'Install again' : `Download and install ${version}`}
        </button>
        <a className="link-btn small" href={RELEASES_PAGE} target="_blank" rel="noopener">Release page</a>
      </div>
      <p className="muted small" role="status">
        {state.kind === 'permission' && 'Android needs your OK first: turn on "Allow from this source" for The Grimoire, come back, and tap the button again. This is only asked once.'}
        {state.kind === 'opened' && 'Android is asking you to confirm: tap Update. Your decks, collection and settings stay.'}
        {state.kind === 'error' && `${state.message} You can also get it from the release page.`}
        {state.kind === 'idle' && 'Installs over this app. Your data stays.'}
      </p>
    </div>
  );
}
