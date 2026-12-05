// Portable Windows app: ask the launcher (portable/Launcher.cs) to download a release zip from GitHub and
// swap in the new app and .exe. The "data" folder next to the .exe is never touched.

/** The release workflow attaches the-grimoire-<version>-portable.zip to each v<version> release. */
export const portableZipUrl = (version: string) =>
  `https://github.com/balogconnor-design/the-grimoire/releases/download/v${version}/the-grimoire-${version}-portable.zip`;

/**
 * Install `version` and resolve once the new files are in place (reload the page to run it).
 * Throws with a readable message. `fetcher` is replaceable in tests.
 */
export async function installPortableUpdate(version: string, fetcher: typeof fetch = fetch): Promise<void> {
  let res: Response;
  try {
    res = await fetcher('/__portable/update', {
      method: 'POST',
      // The launcher only acts on requests carrying this header (see HandleUpdate in Launcher.cs).
      headers: { 'Content-Type': 'application/json', 'X-Grimoire-Update': '1' },
      body: JSON.stringify({ version }),
    });
  } catch {
    throw new Error("Couldn't reach the launcher. Is The Grimoire.exe still running?");
  }
  // Launchers from before self-updating answer every path with the app's index.html.
  const type = res.headers.get('content-type') ?? '';
  if (!type.includes('application/json')) {
    throw new Error('This copy is too old to update itself: download the new zip once, and later versions install from here.');
  }
  const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  if (!res.ok || !body.ok) throw new Error(body.error || `The launcher answered ${res.status}.`);
}
