package com.tmycode.updater;

import android.Manifest;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.Settings;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.pm.PackageInfoCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.net.ConnectException;
import java.net.HttpURLConnection;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONObject;

/** The Capacitor bridge of the in-app updater (ADR 0005). Copyable to other apps: it never imports the app's own classes. */
@CapacitorPlugin(
    name = "AppUpdater",
    permissions = @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
)
public class AppUpdaterPlugin extends Plugin {
    // Where the files may come from. GitHub by default; an app whose releases sit behind its own server passes that server's
    // origin (https, host and optional port only) as "allowedOrigin".
    private static final String DEFAULT_ORIGIN = "https://github.com";
    private static final Pattern ORIGIN = Pattern.compile("^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?$");
    private static final Pattern FILE_NAME = Pattern.compile("^[A-Za-z0-9._-]+\\.apk$");
    private static final Pattern SHA_LINE = Pattern.compile("^\\s*([0-9a-fA-F]{64})\\b");

    private volatile boolean installRequested = false;

    @Override
    public void load() {
        Context c = getContext();
        UpdateStore store = UpdateStore.get(c);
        UpdateStore.setListener(() -> notifyListeners("downloadStateChanged", stateJson()));

        // The update was installed (or its file is gone): forget it and tidy up.
        if (UpdateStore.READY.equals(store.status())) {
            boolean installed = installedVersionCode() >= store.readyVersionCode();
            if (installed || !store.readyFile().exists()) {
                store.clear();
                emptyDir(store.updatesDir());
                UpdateNotifier.cancelAll(c);
            }
        }

        final Context app = c.getApplicationContext();
        UpdateStore.EXECUTOR.execute(() -> UpdateDownloadReceiver.failStuckVerifying(app));

        // The "ready" notification opened the app: remember it, and clear the action so a rotation does not fire it twice.
        if (getActivity() != null) {
            Intent intent = getActivity().getIntent();
            if (intent != null && UpdateNotifier.ACTION_INSTALL.equals(intent.getAction())) {
                installRequested = true;
                intent.setAction(Intent.ACTION_MAIN);
            }
        }
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (intent != null && UpdateNotifier.ACTION_INSTALL.equals(intent.getAction())) {
            intent.setAction(Intent.ACTION_MAIN);
            // Only remember the request when nobody listens: a delivered event must not be replayed after a reload.
            if (hasListeners("installRequested")) notifyListeners("installRequested", new JSObject());
            else installRequested = true;
        }
    }

    @Override
    protected void handleOnDestroy() {
        UpdateStore.setListener(null);
        super.handleOnDestroy();
    }

    @PluginMethod
    public void getBuildInfo(PluginCall call) {
        try {
            Context c = getContext();
            PackageInfo info = c.getPackageManager().getPackageInfo(c.getPackageName(), 0);
            JSObject out = new JSObject();
            out.put("versionName", info.versionName == null ? "" : info.versionName);
            out.put("versionCode", PackageInfoCompat.getLongVersionCode(info));
            out.put("debuggable", (c.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
            call.resolve(out);
        } catch (PackageManager.NameNotFoundException e) {
            call.reject("Cannot read the build info", "unknown");
        }
    }

    @PluginMethod
    public void startDownload(PluginCall call) {
        final String version = call.getString("version", "");
        final String apkUrl = call.getString("apkUrl", "");
        final String sha256Url = call.getString("sha256Url", "");
        final String fileName = call.getString("fileName", "");
        final JSObject texts = call.getObject("texts");
        final String origin = call.getString("allowedOrigin", DEFAULT_ORIGIN);
        if (origin == null || !ORIGIN.matcher(origin).matches()) {
            call.reject("Bad update request", "bad-url");
            return;
        }
        final String prefix = origin + "/";
        if (version == null || version.isEmpty() || apkUrl == null || !apkUrl.startsWith(prefix) || !isPlainHttps(apkUrl, origin)
            || sha256Url == null || !sha256Url.startsWith(prefix) || !isPlainHttps(sha256Url, origin) || fileName == null
            || !FILE_NAME.matcher(fileName).matches() || texts == null) {
            call.reject("Bad update request", "bad-url");
            return;
        }
        final Context c = getContext();
        final UpdateStore store = UpdateStore.get(c);
        final DownloadManager dm = (DownloadManager) c.getSystemService(Context.DOWNLOAD_SERVICE);

        if (UpdateStore.DOWNLOADING.equals(store.status()) && version.equals(store.version())) {
            call.resolve();
            return;
        }

        UpdateStore.FETCH_EXECUTOR.execute(() -> {
            try {
                // Nothing is touched before the checksum is known, so a refused call leaves the previous state as it was.
                String sha = fetchChecksum(sha256Url);
                synchronized (UpdateDownloadReceiver.class) {
                    if (UpdateStore.DOWNLOADING.equals(store.status())) {
                        if (version.equals(store.version())) {
                            call.resolve();
                            return;
                        }
                        dm.remove(store.downloadId());
                    }
                    UpdateDownloadReceiver.emptyDir(store.updatesDir());
                    UpdateNotifier.cancelAll(c);
                    UpdateNotifier.ensureChannel(c, texts.optString("channelName"));
                    DownloadManager.Request req = new DownloadManager.Request(Uri.parse(apkUrl))
                        .setTitle(texts.optString("downloadTitle"))
                        .setDescription(texts.optString("downloadText"))
                        .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE)
                        .setDestinationInExternalFilesDir(c, Environment.DIRECTORY_DOWNLOADS, "updater/" + fileName)
                        .setAllowedOverMetered(true);
                    long id = dm.enqueue(req);
                    store.startDownloading(id, version, fileName, sha, texts);
                }
                UpdateStore.notifyChanged();
                call.resolve();
            } catch (CodeException e) {
                call.reject("Update download refused: " + e.code, e.code);
            } catch (RuntimeException e) {
                call.reject("Update download failed", "download-failed");
            }
        });
    }

    /** The URL is plain https on exactly the allowed host and port: no user info, query, fragment or "..". */
    private static boolean isPlainHttps(String url, String origin) {
        Uri u = Uri.parse(url);
        Uri o = Uri.parse(origin + "/");
        return "https".equals(u.getScheme()) && u.getUserInfo() == null && u.getHost() != null
            && u.getHost().equalsIgnoreCase(o.getHost()) && u.getPort() == o.getPort()
            && u.getQuery() == null && u.getFragment() == null && !u.getEncodedPath().contains("..");
    }

    /** An error with the code that the TS side turns into a French message. */
    private static final class CodeException extends Exception {
        final String code;

        CodeException(String code) {
            super(code);
            this.code = code;
        }
    }

    private static String fetchChecksum(String url) throws CodeException {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(url).openConnection();
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(15000);
            conn.setInstanceFollowRedirects(true);
            if (conn.getResponseCode() != 200) throw new CodeException("download-failed");
            try (InputStream in = conn.getInputStream()) {
                ByteArrayOutputStream buf = new ByteArrayOutputStream();
                byte[] chunk = new byte[256];
                int n;
                while (buf.size() < 1024 && (n = in.read(chunk, 0, Math.min(chunk.length, 1024 - buf.size()))) > 0) {
                    buf.write(chunk, 0, n);
                }
                Matcher m = SHA_LINE.matcher(new String(buf.toByteArray(), StandardCharsets.UTF_8));
                if (!m.find()) throw new CodeException("no-checksum");
                return m.group(1).toLowerCase();
            }
        } catch (UnknownHostException | ConnectException | SocketTimeoutException e) {
            throw new CodeException("offline");
        } catch (IOException e) {
            throw new CodeException("download-failed");
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    @PluginMethod
    public void getDownloadState(PluginCall call) {
        Context c = getContext();
        UpdateStore store = UpdateStore.get(c);
        if (UpdateStore.DOWNLOADING.equals(store.status())) {
            DownloadManager dm = (DownloadManager) c.getSystemService(Context.DOWNLOAD_SERVICE);
            long bytes = 0;
            long total = 0;
            boolean waiting = false;
            boolean done = false;
            try (Cursor cur = dm.query(new DownloadManager.Query().setFilterById(store.downloadId()))) {
                if (cur == null || !cur.moveToFirst()) {
                    done = true; // cleared from the system Downloads app: finish() reports the failure
                } else {
                    int status = cur.getInt(cur.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                    int reason = cur.getInt(cur.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON));
                    bytes = cur.getLong(cur.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
                    total = cur.getLong(cur.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
                    if (status == DownloadManager.STATUS_SUCCESSFUL || status == DownloadManager.STATUS_FAILED) done = true;
                    if (status == DownloadManager.STATUS_PAUSED) {
                        waiting = reason == DownloadManager.PAUSED_WAITING_FOR_NETWORK
                            || reason == DownloadManager.PAUSED_QUEUED_FOR_WIFI
                            || reason == DownloadManager.PAUSED_WAITING_TO_RETRY;
                    }
                }
            }
            if (done) {
                final Context app = c.getApplicationContext();
                UpdateStore.EXECUTOR.execute(() -> UpdateDownloadReceiver.finish(app));
                JSObject out = new JSObject();
                out.put("status", UpdateStore.VERIFYING);
                out.put("version", store.version());
                call.resolve(out);
                return;
            }
            JSObject out = new JSObject();
            out.put("status", UpdateStore.DOWNLOADING);
            out.put("version", store.version());
            out.put("bytes", bytes);
            out.put("total", total);
            out.put("waitingForNetwork", waiting);
            call.resolve(out);
            return;
        }
        call.resolve(stateJson());
    }

    private JSObject stateJson() {
        UpdateStore store = UpdateStore.get(getContext());
        JSObject out = new JSObject();
        out.put("status", store.status());
        if (!store.version().isEmpty()) out.put("version", store.version());
        if (UpdateStore.FAILED.equals(store.status())) out.put("code", store.errorCode());
        return out;
    }

    @PluginMethod
    public void cancelDownload(PluginCall call) {
        // Waits for a verification in progress, then clears: the call resolves after the state is really empty.
        UpdateDownloadReceiver.cancel(getContext());
        call.resolve();
    }

    private boolean installAllowed() {
        return Build.VERSION.SDK_INT < 26 || getContext().getPackageManager().canRequestPackageInstalls();
    }

    @PluginMethod
    public void canInstall(PluginCall call) {
        JSObject out = new JSObject();
        out.put("allowed", installAllowed());
        call.resolve(out);
    }

    @PluginMethod
    public void openInstallSettings(PluginCall call) {
        Context c = getContext();
        Intent intent;
        if (Build.VERSION.SDK_INT >= 26) {
            intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + c.getPackageName()));
        } else {
            intent = new Intent(Settings.ACTION_SECURITY_SETTINGS);
        }
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            c.startActivity(intent);
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("No settings screen", "install-failed");
        }
    }

    @PluginMethod
    public void install(PluginCall call) {
        Context c = getContext();
        UpdateStore store = UpdateStore.get(c);
        File file = store.readyFile();
        if (!UpdateStore.READY.equals(store.status()) || !file.isFile()) {
            call.reject("No update is ready", "not-ready");
            return;
        }
        if (!installAllowed()) {
            call.reject("Installing from this app is not allowed", "install-not-allowed");
            return;
        }
        try {
            if (!UpdateVerifier.sha256Hex(file).equalsIgnoreCase(store.sha256())) {
                //noinspection ResultOfMethodCallIgnored
                file.delete();
                store.setFailed("checksum-mismatch");
                UpdateStore.notifyChanged();
                call.reject("Checksum mismatch", "checksum-mismatch");
                return;
            }
        } catch (IOException e) {
            call.reject("Cannot read the update", "install-failed");
            return;
        }
        try {
            // A session first: from the second update on, Android installs it with no window of its own.
            UpdateInstaller.install(c, file);
            UpdateNotifier.cancelAll(c);
            call.resolve();
            return;
        } catch (IOException | SecurityException e) {
            // Sessions refused on this phone: fall back to Android's installer screen.
        }
        try {
            Uri uri = UpdateFileProvider.getUriForFile(c, c.getPackageName() + ".updater", file);
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(uri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            c.startActivity(intent);
        } catch (ActivityNotFoundException | IllegalArgumentException e) {
            call.reject("No installer found", "install-failed");
            return;
        }
        UpdateNotifier.cancelAll(c);
        call.resolve();
    }

    @PluginMethod
    public void takeInstallRequest(PluginCall call) {
        JSObject out = new JSObject();
        out.put("requested", installRequested);
        installRequested = false;
        call.resolve(out);
    }

    @PluginMethod
    public void getNotificationPermission(PluginCall call) {
        call.resolve(permissionResult());
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33) {
            call.resolve(permissionResult());
            return;
        }
        if (getPermissionState("notifications") == PermissionState.GRANTED) {
            call.resolve(permissionResult());
            return;
        }
        requestPermissionForAlias("notifications", call, "notifPermCallback");
    }

    @PermissionCallback
    private void notifPermCallback(PluginCall call) {
        call.resolve(permissionResult());
    }

    private JSObject permissionResult() {
        String state;
        if (Build.VERSION.SDK_INT < 33) {
            state = NotificationManagerCompat.from(getContext()).areNotificationsEnabled() ? "granted" : "denied";
        } else {
            PermissionState s = getPermissionState("notifications");
            if (s == PermissionState.GRANTED) state = "granted";
            else if (s == PermissionState.DENIED) state = "denied";
            else state = "prompt"; // PROMPT and PROMPT_WITH_RATIONALE
        }
        JSObject out = new JSObject();
        out.put("state", state);
        return out;
    }

    private long installedVersionCode() {
        try {
            Context c = getContext();
            return PackageInfoCompat.getLongVersionCode(c.getPackageManager().getPackageInfo(c.getPackageName(), 0));
        } catch (PackageManager.NameNotFoundException e) {
            return 0;
        }
    }

    private static void emptyDir(File dir) {
        UpdateDownloadReceiver.emptyDir(dir);
    }
}
