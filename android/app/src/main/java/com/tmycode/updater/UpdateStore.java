package com.tmycode.updater;

import android.content.Context;
import android.content.SharedPreferences;
import androidx.annotation.Nullable;
import java.io.File;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONException;
import org.json.JSONObject;

/** The saved state of the update download, kept in SharedPreferences so it survives the app being killed. */
final class UpdateStore {
    static final String IDLE = "idle";
    static final String DOWNLOADING = "downloading";
    static final String VERIFYING = "verifying";
    static final String READY = "ready";
    static final String FAILED = "failed";

    /** One thread for the checksum fetch and the verification, so they never run twice at once. */
    static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor();
    /** Another thread for the checksum fetch (a network call, up to 15 s), so it never delays the receiver's work. */
    static final ExecutorService FETCH_EXECUTOR = Executors.newSingleThreadExecutor();

    private static final String PREFS = "app_updater";
    private static UpdateStore instance;
    private static volatile Runnable listener;

    private final Context context;
    private final SharedPreferences prefs;

    private UpdateStore(Context c) {
        this.context = c.getApplicationContext();
        this.prefs = this.context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static synchronized UpdateStore get(Context c) {
        if (instance == null) instance = new UpdateStore(c);
        return instance;
    }

    String status() {
        return prefs.getString("status", IDLE);
    }

    String version() {
        return prefs.getString("version", "");
    }

    String fileName() {
        return prefs.getString("fileName", "");
    }

    String sha256() {
        return prefs.getString("sha256", "");
    }

    long downloadId() {
        return prefs.getLong("downloadId", -1L);
    }

    long readyVersionCode() {
        return prefs.getLong("readyVersionCode", 0L);
    }

    String errorCode() {
        return prefs.getString("errorCode", "");
    }

    /** The notification texts that the TS side gave when it started the download. */
    JSONObject texts() {
        try {
            return new JSONObject(prefs.getString("texts", "{}"));
        } catch (JSONException e) {
            return new JSONObject();
        }
    }

    // commit(), not apply(): the receiver reads the state right after it is written.
    void startDownloading(long id, String version, String fileName, String sha256, JSONObject texts) {
        prefs.edit()
            .clear()
            .putString("status", DOWNLOADING)
            .putLong("downloadId", id)
            .putString("version", version)
            .putString("fileName", fileName)
            .putString("sha256", sha256)
            .putString("texts", texts.toString())
            .commit();
    }

    void setVerifying() {
        prefs.edit().putString("status", VERIFYING).commit();
    }

    void setReady(long versionCode) {
        prefs.edit().putString("status", READY).putLong("readyVersionCode", versionCode).remove("errorCode").commit();
    }

    void setFailed(String code) {
        prefs.edit().putString("status", FAILED).putString("errorCode", code).commit();
    }

    void clear() {
        prefs.edit().clear().commit();
    }

    File updatesDir() {
        File dir = new File(context.getFilesDir(), "updates");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    File readyFile() {
        return new File(updatesDir(), fileName());
    }

    static void setListener(@Nullable Runnable onChange) {
        listener = onChange;
    }

    static void notifyChanged() {
        Runnable l = listener;
        if (l != null) l.run();
    }
}
