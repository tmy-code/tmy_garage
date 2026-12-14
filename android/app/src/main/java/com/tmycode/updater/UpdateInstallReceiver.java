package com.tmycode.updater;

import android.content.ActivityNotFoundException;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.os.Build;

/** The result of an UpdateInstaller session. Not exported: only our own PendingIntent reaches it. */
public class UpdateInstallReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            // Android still wants a confirmation (first session install, or before Android 12): show its window.
            Intent confirm = Build.VERSION.SDK_INT >= 33
                ? intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent.class)
                : intent.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirm != null) {
                confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                try {
                    context.startActivity(confirm);
                    return;
                } catch (ActivityNotFoundException | SecurityException e) {
                    // Fall through to the failure below.
                }
            }
            fail(context);
            return;
        }
        // Success: Android replaces the app, which starts fresh and tidies up in load().
        // Aborted: the user said no in Android's window; the update stays ready for "Installer".
        if (status == PackageInstaller.STATUS_SUCCESS || status == PackageInstaller.STATUS_FAILURE_ABORTED) return;
        fail(context);
    }

    private static void fail(Context context) {
        UpdateStore store = UpdateStore.get(context);
        store.setFailed("install-failed");
        UpdateStore.notifyChanged();
    }
}
