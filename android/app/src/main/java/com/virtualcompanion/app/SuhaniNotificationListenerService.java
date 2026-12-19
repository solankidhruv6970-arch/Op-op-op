package com.virtualcompanion.app;

import android.app.Notification;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.provider.Settings;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import android.text.TextUtils;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedList;
import java.util.List;
import java.util.Set;

/**
 * Reads incoming message notifications strictly for user-selected apps when enabled.
 * Pending items are kept strictly in RAM (never persisted to chatHistory or memory.json).
 */
public class SuhaniNotificationListenerService extends NotificationListenerService {
    public static final String PREFS_NAME = "suhani_app_prefs";
    public static final String PREF_READER_ENABLED = "notif_reader_enabled";
    public static final String PREF_ALLOWED_PACKAGES = "notif_reader_allowed_packages";

    public static class IncomingNotification {
        public final String id;
        public final String packageName;
        public final String title;
        public final String text;
        public final long timestamp;

        public IncomingNotification(
            String id,
            String packageName,
            String title,
            String text,
            long timestamp
        ) {
            this.id = id;
            this.packageName = packageName;
            this.title = title;
            this.text = text;
            this.timestamp = timestamp;
        }
    }

    public interface NotificationCallback {
        void onNotificationReceived(IncomingNotification item);
    }

    private static volatile NotificationCallback callback = null;
    private static final Object QUEUE_LOCK = new Object();
    private static final LinkedList<IncomingNotification> PENDING_QUEUE = new LinkedList<>();
    private static final int MAX_QUEUE = 10;

    private static volatile String lastDedupeKey = "";
    private static volatile long lastDedupeTime = 0L;

    public static void setCallback(NotificationCallback cb) {
        callback = cb;
    }

    public static List<IncomingNotification> consumePendingNotifications() {
        synchronized (QUEUE_LOCK) {
            List<IncomingNotification> copy = new ArrayList<>(PENDING_QUEUE);
            PENDING_QUEUE.clear();
            return copy;
        }
    }

    public static boolean isNotificationAccessEnabled(Context context) {
        if (context == null) return false;
        try {
            String flat = Settings.Secure.getString(
                context.getContentResolver(),
                "enabled_notification_listeners"
            );
            if (TextUtils.isEmpty(flat)) return false;
            ComponentName cn = new ComponentName(context, SuhaniNotificationListenerService.class);
            String target = cn.flattenToString();
            String shortTarget = cn.flattenToShortString();
            return flat.contains(target) || flat.contains(shortTarget);
        } catch (Exception e) {
            return false;
        }
    }

    public static Set<String> getAllowedPackages(Context context) {
        if (context == null) return Collections.emptySet();
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String raw = prefs.getString(PREF_ALLOWED_PACKAGES, "");
        if (TextUtils.isEmpty(raw)) return Collections.emptySet();
        Set<String> out = new HashSet<>();
        String[] parts = raw.split(",");
        for (String p : parts) {
            String clean = p.trim();
            if (!clean.isEmpty()) out.add(clean);
        }
        return out;
    }

    public static boolean isReaderEnabled(Context context) {
        if (context == null) return false;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return prefs.getBoolean(PREF_READER_ENABLED, false);
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn == null) return;
        try {
            if (!isReaderEnabled(getApplicationContext())) return;

            String pkg = sbn.getPackageName();
            if (TextUtils.isEmpty(pkg)) return;

            // Never read our own app's notifications
            if (pkg.equals(getPackageName())) return;

            Set<String> allowed = getAllowedPackages(getApplicationContext());
            if (allowed.isEmpty() || !allowed.contains(pkg)) return;

            Notification notification = sbn.getNotification();
            if (notification == null) return;

            // Skip ongoing notifications (calls, timers, media) and group summaries
            if (sbn.isOngoing()) return;
            if ((notification.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;

            Bundle extras = notification.extras;
            if (extras == null) return;

            CharSequence titleCs = extras.getCharSequence(Notification.EXTRA_TITLE);
            CharSequence bigTextCs = extras.getCharSequence(Notification.EXTRA_BIG_TEXT);
            CharSequence textCs = extras.getCharSequence(Notification.EXTRA_TEXT);

            String title = titleCs != null ? titleCs.toString().trim() : "";
            String text = "";
            if (bigTextCs != null && bigTextCs.length() > 0) {
                text = bigTextCs.toString().trim();
            } else if (textCs != null && textCs.length() > 0) {
                text = textCs.toString().trim();
            }

            if (title.isEmpty() && text.isEmpty()) return;

            long now = System.currentTimeMillis();
            String dedupeKey = pkg + "|" + title + "|" + text;
            if (dedupeKey.equals(lastDedupeKey) && (now - lastDedupeTime) < 3500L) {
                return;
            }
            lastDedupeKey = dedupeKey;
            lastDedupeTime = now;

            IncomingNotification item = new IncomingNotification(
                pkg + "_" + now,
                pkg,
                title,
                text,
                now
            );

            NotificationCallback cb = callback;
            if (cb != null) {
                cb.onNotificationReceived(item);
            } else {
                synchronized (QUEUE_LOCK) {
                    PENDING_QUEUE.addLast(item);
                    while (PENDING_QUEUE.size() > MAX_QUEUE) {
                        PENDING_QUEUE.removeFirst();
                    }
                }
            }
        } catch (Exception ignored) {}
    }
}
