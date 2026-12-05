// The Grimoire portable launcher.
// Serves the built app from .\app on a fixed localhost port and opens it in an
// Edge/Chrome "app" window whose browser profile lives in .\data, so decks,
// collection and ledger data travel with the folder (e.g. on a flash drive).
// Compiled by build-portable.ps1 with the .NET Framework csc.exe that ships with Windows;
// version/copyright attributes come from a generated AssemblyInfo file (see the build script).
// It also updates itself: the app asks it (POST /__portable/update) to download a release zip from
// GitHub and swap in the new .exe and app folder. The data folder is never touched.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Management;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

static class Launcher
{
    const string AppName = "The Grimoire";
    const string ExeName = "The Grimoire.exe";

    // Fixed port: the browser keys saved data to the origin (http://localhost:47823), so it must
    // never change, or existing data on the drive would look empty. It is deliberately different
    // from the dev server (5173), so dev and portable data never mix.
    const int Port = 47823;
    static readonly string Url = "http://localhost:" + Port + "/";
    static string root, appDir, profileDir;

    [STAThread]
    static int Main()
    {
        root = AppDomain.CurrentDomain.BaseDirectory;
        appDir = Path.Combine(root, "app");
        profileDir = Path.Combine(root, "data", "browser-profile");
        CleanUpOldFiles();

        if (!File.Exists(Path.Combine(appDir, "index.html")))
            return Fail("The \"app\" folder is missing next to " + ExeName + ".\n" +
                "Copy the whole \"" + AppName + "\" folder, not just the .exe.");

        bool first;
        using (var mutex = new Mutex(true, "TheGrimoirePortable-" + Port, out first))
        {
            if (!first)
            {
                // Already running: just open another window on the same profile.
                OpenBrowser();
                return 0;
            }

            HttpListener listener;
            try
            {
                listener = new HttpListener();
                listener.Prefixes.Add(Url);
                listener.Start();
            }
            catch (Exception e)
            {
                return Fail("Could not start the local server on port " + Port + ".\n" +
                    "Another program may be using it; close it and try again.\n\n" + e.Message);
            }
            new Thread(() => Serve(listener)) { IsBackground = true }.Start();

            Process browser = OpenBrowser();
            if (browser == null)
            {
                Process.Start(Url);
                MessageBox.Show("Microsoft Edge or Google Chrome wasn't found, so " + AppName + " opened in your default browser.\n\n" +
                    "Note: in this mode your data is saved in that browser on this PC, not on the drive.\n\n" +
                    "Click OK to stop " + AppName + ".",
                    AppName, MessageBoxButtons.OK, MessageBoxIcon.Information);
            }
            else
            {
                browser.WaitForExit();
                // The browser may hand off to a sibling process; keep serving until every
                // process using our profile has closed.
                while (ProfileInUse()) Thread.Sleep(2000);
            }
            listener.Stop();
        }
        return 0;
    }

    // ---------- Self-update ----------

    // The release workflow attaches this zip to every v<version> GitHub release (build-portable.ps1 makes it).
    const string ReleaseZip = "https://github.com/balogconnor-design/the-grimoire/releases/download/v{0}/the-grimoire-{0}-portable.zip";
    static readonly object updateLock = new object();

    // Leftovers from the last update. The old .exe can only be deleted once it has stopped running.
    static void CleanUpOldFiles()
    {
        try { var old = Path.Combine(root, ExeName + ".old"); if (File.Exists(old)) File.Delete(old); } catch { }
        try { var old = Path.Combine(root, "app.old"); if (Directory.Exists(old)) Directory.Delete(old, true); } catch { }
        try { var tmp = Path.Combine(root, "update"); if (Directory.Exists(tmp)) Directory.Delete(tmp, true); } catch { }
    }

    // Download the release zip for a version, check it, and swap it in. The new app files are served at
    // once (the app reloads); the new .exe runs from the next start. Throws with a readable message.
    static void InstallUpdate(string version)
    {
        if (!Regex.IsMatch(version, @"^\d+(\.\d+){1,3}$")) throw new Exception("That isn't a version number.");
        lock (updateLock)
        {
            CleanUpOldFiles();
            string tmp = Path.Combine(root, "update");
            Directory.CreateDirectory(tmp);
            string zip = Path.Combine(tmp, "release.zip");
            ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
            try
            {
                using (var web = new WebClient())
                {
                    web.Headers[HttpRequestHeader.UserAgent] = "TheGrimoirePortable";
                    web.DownloadFile(string.Format(ReleaseZip, version), zip);
                }
            }
            catch (WebException e)
            {
                var r = e.Response as HttpWebResponse;
                throw new Exception(r != null && r.StatusCode == HttpStatusCode.NotFound
                    ? "Version " + version + " has no portable download."
                    : "The download failed (" + e.Message + ").");
            }
            string unpacked = Path.Combine(tmp, "unpacked");
            ZipFile.ExtractToDirectory(zip, unpacked);
            // The zip holds one "The Grimoire" folder with the .exe and app\ inside.
            string src = Path.Combine(unpacked, AppName);
            string newExe = Path.Combine(src, ExeName), newApp = Path.Combine(src, "app");
            if (!File.Exists(newExe) || !File.Exists(Path.Combine(newApp, "index.html")))
                throw new Exception("The download doesn't look like The Grimoire.");

            string exe = Path.Combine(root, ExeName), oldExe = exe + ".old";
            string oldApp = Path.Combine(root, "app.old");
            Retry(() => Directory.Move(appDir, oldApp));
            try
            {
                Retry(() => Directory.Move(newApp, appDir));
                // Windows lets a running .exe be renamed (not deleted): move it aside, put the new one in its place.
                if (File.Exists(exe)) File.Move(exe, oldExe);
                try { File.Move(newExe, exe); }
                catch { if (File.Exists(oldExe) && !File.Exists(exe)) File.Move(oldExe, exe); throw; }
            }
            catch
            {
                // Put the old app back so this copy keeps working.
                try
                {
                    if (Directory.Exists(appDir) && Directory.Exists(oldApp)) Directory.Delete(appDir, true);
                    if (!Directory.Exists(appDir) && Directory.Exists(oldApp)) Directory.Move(oldApp, appDir);
                }
                catch { }
                throw;
            }
            foreach (var f in new[] { "README.txt", "LICENSE.txt" })
                try { File.Copy(Path.Combine(src, f), Path.Combine(root, f), true); } catch { }
            CleanUpOldFiles(); // app.old and update\ go now; the old .exe goes on the next start
        }
    }

    // A file the server is sending at that moment blocks moving the folder: try again for a few seconds.
    static void Retry(Action a)
    {
        for (int i = 0; ; i++)
        {
            try { a(); return; }
            catch (IOException) { if (i >= 20) throw; Thread.Sleep(250); }
            catch (UnauthorizedAccessException) { if (i >= 20) throw; Thread.Sleep(250); }
        }
    }

    // POST /__portable/update {"version":"x.y.z.w"} from the app itself. The custom header and the Origin
    // check keep other websites from asking: they can't send that header without a CORS preflight,
    // which this server never approves.
    static void HandleUpdate(HttpListenerContext ctx)
    {
        var req = ctx.Request;
        var res = ctx.Response;
        var origin = req.Headers["Origin"];
        if (req.HttpMethod != "POST" || req.Headers["X-Grimoire-Update"] != "1"
            || (origin != null && origin.TrimEnd('/') + "/" != Url))
        {
            res.StatusCode = 403;
            return;
        }
        string body;
        using (var r = new StreamReader(req.InputStream, Encoding.UTF8)) body = r.ReadToEnd();
        var m = Regex.Match(body, "\"version\"\\s*:\\s*\"([^\"]+)\"");
        string error = null;
        try
        {
            if (!m.Success) throw new Exception("No version given.");
            InstallUpdate(m.Groups[1].Value);
        }
        catch (Exception e) { error = e.Message; }
        var json = error == null ? "{\"ok\":true}"
            : "{\"ok\":false,\"error\":\"" + error.Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\r", " ").Replace("\n", " ") + "\"}";
        var bytes = Encoding.UTF8.GetBytes(json);
        res.StatusCode = error == null ? 200 : 500;
        res.ContentType = "application/json";
        res.Headers["Cache-Control"] = "no-store";
        res.ContentLength64 = bytes.Length;
        res.OutputStream.Write(bytes, 0, bytes.Length);
    }

    static int Fail(string msg)
    {
        MessageBox.Show(msg, AppName, MessageBoxButtons.OK, MessageBoxIcon.Error);
        return 1;
    }

    static string FindBrowser()
    {
        var bases = new[] {
            Environment.GetEnvironmentVariable("ProgramFiles(x86)"),
            Environment.GetEnvironmentVariable("ProgramFiles"),
            Environment.GetEnvironmentVariable("LOCALAPPDATA"),
        };
        var rel = new[] { @"Microsoft\Edge\Application\msedge.exe", @"Google\Chrome\Application\chrome.exe" };
        foreach (var r in rel)
            foreach (var b in bases)
            {
                if (string.IsNullOrEmpty(b)) continue;
                var p = Path.Combine(b, r);
                if (File.Exists(p)) return p;
            }
        return null;
    }

    static Process OpenBrowser()
    {
        var exe = FindBrowser();
        if (exe == null) return null;
        Directory.CreateDirectory(profileDir);
        var args = string.Join(" ", new[] {
            "--app=" + Url,
            "--user-data-dir=\"" + profileDir + "\"",
            "--no-first-run",
            "--no-default-browser-check",
            "--disable-background-mode",
            "--window-size=1500,950",
        });
        return Process.Start(new ProcessStartInfo(exe, args) { UseShellExecute = false });
    }

    static bool ProfileInUse()
    {
        try
        {
            using (var q = new ManagementObjectSearcher(
                "SELECT CommandLine FROM Win32_Process WHERE Name='msedge.exe' OR Name='chrome.exe'"))
            {
                foreach (ManagementObject p in q.Get())
                {
                    var cmd = p["CommandLine"] as string;
                    if (cmd != null && cmd.IndexOf(profileDir, StringComparison.OrdinalIgnoreCase) >= 0) return true;
                }
            }
        }
        catch { }
        return false;
    }

    static readonly Dictionary<string, string> Mime = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase) {
        { ".html", "text/html; charset=utf-8" }, { ".js", "text/javascript; charset=utf-8" },
        { ".mjs", "text/javascript; charset=utf-8" }, { ".css", "text/css; charset=utf-8" },
        { ".json", "application/json" }, { ".map", "application/json" },
        { ".svg", "image/svg+xml" }, { ".png", "image/png" }, { ".jpg", "image/jpeg" }, { ".jpeg", "image/jpeg" },
        { ".gif", "image/gif" }, { ".ico", "image/x-icon" }, { ".webp", "image/webp" }, { ".avif", "image/avif" },
        { ".woff2", "font/woff2" }, { ".woff", "font/woff" }, { ".ttf", "font/ttf" },
        { ".txt", "text/plain; charset=utf-8" }, { ".webmanifest", "application/manifest+json" },
    };

    static void Serve(HttpListener listener)
    {
        string full = Path.GetFullPath(appDir).TrimEnd('\\') + "\\";
        while (listener.IsListening)
        {
            HttpListenerContext ctx;
            try { ctx = listener.GetContext(); } catch { return; }
            ThreadPool.QueueUserWorkItem(_ => Handle(ctx, full));
        }
    }

    static void Handle(HttpListenerContext ctx, string full)
    {
        var res = ctx.Response;
        try
        {
            var rel = Uri.UnescapeDataString(ctx.Request.Url.AbsolutePath).TrimStart('/');
            if (rel == "__portable/update") { HandleUpdate(ctx); return; }
            if (rel == "") rel = "index.html";
            var path = Path.GetFullPath(Path.Combine(full, rel.Replace('/', '\\')));
            if (!path.StartsWith(full, StringComparison.OrdinalIgnoreCase) || !File.Exists(path))
                path = Path.Combine(full, "index.html"); // SPA fallback (the app uses hash routes)
            string type;
            res.ContentType = Mime.TryGetValue(Path.GetExtension(path), out type) ? type : "application/octet-stream";
            // Hashed assets never change; everything else (index.html, favicons) must stay fresh
            // so a rebuilt app on the drive shows up on next launch.
            res.Headers["Cache-Control"] = path.StartsWith(full + "assets\\", StringComparison.OrdinalIgnoreCase)
                ? "public, max-age=31536000, immutable" : "no-cache";
            var bytes = File.ReadAllBytes(path);
            res.ContentLength64 = bytes.Length;
            if (ctx.Request.HttpMethod != "HEAD") res.OutputStream.Write(bytes, 0, bytes.Length);
        }
        catch { try { res.StatusCode = 500; } catch { } }
        finally { try { res.Close(); } catch { } }
    }
}
