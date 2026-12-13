package com.tmycode.updater;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import org.json.JSONObject;

/** The "ready to install" and "failed" notifications (the download progress is DownloadManager's own). */
final class UpdateNotifier {
    static final String ACTION_INSTALL = "com.tmycode.updater.action.INSTALL";
    static final int ID_READY = 4201;
    static final int ID_FAILED = 4202;
    private static final String CHANNEL = "app_updates";

    private UpdateNotifier() {}

    static void ensureChannel(Context c, String channelName) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null) return;
        nm.createNotificationChannel(new NotificationChannel(CHANNEL, channelName, NotificationManager.IMPORTANCE_DEFAULT));
    }

    static void showReady(Context c, JSONObject texts) {
        Intent launch = c.getPackageManager().getLaunchIntentForPackage(c.getPackageName());
        if (launch == null) return;
        launch.setAction(ACTION_INSTALL);
        launch.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        show(c, ID_READY, texts.optString("readyTitle"), texts.optString("readyText"), texts.optString("channelName"), launch);
    }

    static void showFailed(Context c, JSONObject texts) {
        Intent launch = c.getPackageManager().getLaunchIntentForPackage(c.getPackageName());
        if (launch == null) return;
        show(c, ID_FAILED, texts.optString("failedTitle"), texts.optString("failedText"), texts.optString("channelName"), launch);
    }

    static void cancelAll(Context c) {
        NotificationManagerCompat nm = NotificationManagerCompat.from(c);
        nm.cancel(ID_READY);
        nm.cancel(ID_FAILED);
    }

    @SuppressWarnings("MissingPermission")
    private static void show(Context c, int id, String title, String text, String channelName, Intent tap) {
        NotificationManagerCompat nm = NotificationManagerCompat.from(c);
        // The user refused notifications: stay silent, the update screen still shows the state.
        if (!nm.areNotificationsEnabled()) return;
        ensureChannel(c, channelName);
        PendingIntent pending = PendingIntent.getActivity(c, id, tap, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        // Looked up by name so this class does not import the app's R and stays copyable to other apps.
        int icon = c.getResources().getIdentifier("ic_stat_update", "drawable", c.getPackageName());
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, CHANNEL)
            .setContentTitle(title)
            .setContentText(text)
            .setContentIntent(pending)
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT);
        if (icon != 0) b.setSmallIcon(icon);
        else b.setSmallIcon(android.R.drawable.stat_sys_download_done);
        try {
            nm.notify(id, b.build());
        } catch (SecurityException ignored) {
            // The permission was withdrawn between the check and the call.
        }
    }
}
