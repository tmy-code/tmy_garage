package com.tmycode.updater;

import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

/** Finishes a download, even when the app is in the background or was killed. */
public class UpdateDownloadReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) {
        if (i == null || !DownloadManager.ACTION_DOWNLOAD_COMPLETE.equals(i.getAction())) return;
        final Context app = c.getApplicationContext();
        UpdateStore store = UpdateStore.get(app);
        long id = i.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1L);
        if (id < 0 || id != store.downloadId() || !UpdateStore.DOWNLOADING.equals(store.status())) return;
        final PendingResult pending = goAsync();
        UpdateStore.EXECUTOR.execute(() -> {
            try {
                finish(app);
            } finally {
                pending.finish();
            }
        });
    }

    /** Acts on the DownloadManager's answer. Synchronized and idempotent: the plugin calls it too. */
    static synchronized void finish(Context c) {
        UpdateStore store = UpdateStore.get(c);
        if (!UpdateStore.DOWNLOADING.equals(store.status())) return;
        long id = store.downloadId();
        DownloadManager dm = (DownloadManager) c.getSystemService(Context.DOWNLOAD_SERVICE);
        try {
            int status = -1;
            int reason = 0;
            String localUri = null;
            boolean found = false;
            try (Cursor cur = dm.query(new DownloadManager.Query().setFilterById(id))) {
                if (cur != null && cur.moveToFirst()) {
                    found = true;
                    status = cur.getInt(cur.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                    reason = cur.getInt(cur.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON));
                    localUri = cur.getString(cur.getColumnIndexOrThrow(DownloadManager.COLUMN_LOCAL_URI));
                }
            }
            if (!found) {
                // The user cleared it from the system Downloads app.
                store.setFailed("download-failed");
                UpdateNotifier.showFailed(c, store.texts());
            } else if (status == DownloadManager.STATUS_SUCCESSFUL) {
                succeed(c, store, dm, id, localUri);
            } else if (status == DownloadManager.STATUS_FAILED) {
                String code = reason == DownloadManager.ERROR_INSUFFICIENT_SPACE ? "storage" : "download-failed";
                dm.remove(id);
                store.setFailed(code);
                UpdateNotifier.showFailed(c, store.texts());
            } else {
                // Still running or paused: nothing to do yet.
                return;
            }
        } catch (RuntimeException e) {
            store.setFailed("download-failed");
            UpdateNotifier.showFailed(c, store.texts());
        } finally {
            UpdateStore.notifyChanged();
        }
    }

    /** Forgets the download. Serialized with finish(), so a finishing download can never bring a cleared state back. */
    static synchronized void cancel(Context c) {
        UpdateStore store = UpdateStore.get(c);
        if (store.downloadId() >= 0) {
            DownloadManager dm = (DownloadManager) c.getSystemService(Context.DOWNLOAD_SERVICE);
            dm.remove(store.downloadId());
        }
        store.clear();
        emptyDir(store.updatesDir());
        UpdateNotifier.cancelAll(c);
        UpdateStore.notifyChanged();
    }

    /** After the app was killed in the middle of a verification: nothing will finish it, so report a failure. */
    static synchronized void failStuckVerifying(Context c) {
        UpdateStore store = UpdateStore.get(c);
        if (!UpdateStore.VERIFYING.equals(store.status())) return;
        store.setFailed("download-failed");
        emptyDir(store.updatesDir());
        UpdateNotifier.showFailed(c, store.texts());
        UpdateStore.notifyChanged();
    }

    static void emptyDir(File dir) {
        File[] files = dir.listFiles();
        if (files == null) return;
        for (File f : files) {
            //noinspection ResultOfMethodCallIgnored
            f.delete();
        }
    }

    private static void succeed(Context c, UpdateStore store, DownloadManager dm, long id, String localUri) {
        store.setVerifying();
        UpdateStore.notifyChanged();
        File target = store.readyFile();
        try {
            if (localUri == null) throw new java.io.IOException("no local uri");
            copy(c.getContentResolver(), Uri.parse(localUri), target);
        } catch (Exception e) {
            //noinspection ResultOfMethodCallIgnored
            target.delete();
            dm.remove(id);
            store.setFailed("download-failed");
            UpdateNotifier.showFailed(c, store.texts());
            return;
        }
        // Removes the copy in the app's external downloads folder.
        dm.remove(id);
        try {
            long versionCode = UpdateVerifier.verify(c, target, store.sha256());
            store.setReady(versionCode);
            UpdateNotifier.showReady(c, store.texts());
        } catch (UpdateVerifier.Failure f) {
            store.setFailed(f.code);
            UpdateNotifier.showFailed(c, store.texts());
        }
    }

    private static void copy(ContentResolver resolver, Uri from, File to) throws java.io.IOException {
        try (InputStream in = resolver.openInputStream(from); OutputStream out = new FileOutputStream(to)) {
            if (in == null) throw new java.io.IOException("cannot open download");
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        }
    }
}
