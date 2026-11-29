package app.thegrimoire;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

/**
 * In-app updates (src/lib/apkUpdate.ts): download a release APK and hand it to Android's installer,
 * which asks the user to confirm. Before that, the APK is checked: same package, a newer version, and
 * signed with the same key as the installed app. A mismatched APK is never offered to the installer, so
 * nobody ends up at "App not installed" (whose only way out is uninstalling, which deletes the data).
 */
@CapacitorPlugin(name = "ApkUpdater")
public class ApkUpdaterPlugin extends Plugin {

    private static final String ALLOWED_HOST = "github.com";

    /** A downloaded APK is only needed until the installer has it: remove it the next time the app starts. */
    @Override
    public void load() {
        File apk = new File(new File(getContext().getCacheDir(), "updates"), "update.apk");
        if (apk.exists()) apk.delete();
    }

    /** Whether Android lets this app open the installer (Android 8+ asks once per app). */
    @PluginMethod
    public void canInstall(PluginCall call) {
        boolean allowed = Build.VERSION.SDK_INT < Build.VERSION_CODES.O || getContext().getPackageManager().canRequestPackageInstalls();
        JSObject ret = new JSObject();
        ret.put("allowed", allowed);
        call.resolve(ret);
    }

    /** Open the "Install unknown apps" switch for this app. */
    @PluginMethod
    public void openInstallSettings(PluginCall call) {
        Intent intent = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName()))
            : new Intent(Settings.ACTION_SECURITY_SETTINGS);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        String url = call.getString("url");
        if (url == null || !"https".equals(Uri.parse(url).getScheme()) || !ALLOWED_HOST.equals(Uri.parse(url).getHost())) {
            call.reject("Only release downloads from GitHub are allowed.", "BAD_URL");
            return;
        }
        new Thread(() -> {
            try {
                File dir = new File(getContext().getCacheDir(), "updates");
                if (!dir.exists() && !dir.mkdirs()) throw new Exception("Couldn't make a folder for the download.");
                File apk = new File(dir, "update.apk");
                download(url, apk);
                String problem = verify(apk);
                if (problem != null) {
                    apk.delete();
                    call.reject(problem, "VERIFY");
                    return;
                }
                Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk);
                Intent install = new Intent(Intent.ACTION_VIEW);
                install.setDataAndType(uri, "application/vnd.android.package-archive");
                install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(install);
                call.resolve();
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "The download failed.", "DOWNLOAD");
            }
        }).start();
    }

    private void download(String url, File to) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
        conn.setInstanceFollowRedirects(true); // GitHub redirects to its file host (https to https)
        conn.setRequestProperty("User-Agent", "TheGrimoire-Updater");
        conn.setConnectTimeout(20000);
        conn.setReadTimeout(30000);
        try {
            int status = conn.getResponseCode();
            if (status != 200) throw new Exception("GitHub answered " + status + ".");
            long total = conn.getContentLengthLong();
            try (InputStream in = conn.getInputStream(); OutputStream out = new FileOutputStream(to)) {
                byte[] buf = new byte[64 * 1024];
                long loaded = 0;
                int lastPercent = -1;
                int n;
                while ((n = in.read(buf)) != -1) {
                    out.write(buf, 0, n);
                    loaded += n;
                    int percent = total > 0 ? (int) (loaded * 100 / total) : -1;
                    if (percent != lastPercent) {
                        lastPercent = percent;
                        JSObject p = new JSObject();
                        p.put("percent", percent);
                        notifyListeners("progress", p);
                    }
                }
            }
        } finally {
            conn.disconnect();
        }
    }

    /** null when the APK is safe to install over this app, otherwise why not (shown to the user). */
    @SuppressWarnings("deprecation")
    private String verify(File apk) throws Exception {
        PackageManager pm = getContext().getPackageManager();
        String pkg = getContext().getPackageName();
        int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        PackageInfo downloaded = pm.getPackageArchiveInfo(apk.getAbsolutePath(), flags);
        PackageInfo installed = pm.getPackageInfo(pkg, flags);
        if (downloaded == null) return "The download isn't a valid app file.";
        if (!pkg.equals(downloaded.packageName)) return "The download is a different app.";
        if (versionCode(downloaded) <= versionCode(installed)) return "The download isn't newer than the app you have.";
        Set<String> a = signers(downloaded), b = signers(installed);
        if (a.isEmpty() || !a.equals(b)) {
            return "The download is signed differently from the app you have (for example a test build), so Android would refuse it as an update. Nothing was installed.";
        }
        return null;
    }

    @SuppressWarnings("deprecation")
    private static long versionCode(PackageInfo info) {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.P ? info.getLongVersionCode() : info.versionCode;
    }

    @SuppressWarnings("deprecation")
    private static Set<String> signers(PackageInfo info) {
        Signature[] sigs = null;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            if (info.signingInfo != null) sigs = info.signingInfo.getApkContentsSigners();
        } else {
            sigs = info.signatures;
        }
        Set<String> out = new HashSet<>();
        if (sigs != null) for (Signature s : sigs) out.add(Arrays.toString(s.toByteArray()));
        return out;
    }
}
