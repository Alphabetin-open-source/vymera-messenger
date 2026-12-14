package com.vymera.app;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.os.Build;
import android.os.PowerManager;
import android.os.SystemClock;

import androidx.core.app.NotificationCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Short wake + poll of /users/alerts. No sticky foreground notification.
 */
public class AlertPollReceiver extends BroadcastReceiver {
    public static final String ACTION_POLL = "com.vymera.app.POLL_ALERTS";
    // Locked-phone fallback. Push should arrive first; this wakes within a second
    // of the screen going off, then every few seconds while Doze holds the push.
    private static final long INTERVAL_MS = 4000;

    public static void schedule(Context context) {
        scheduleIn(context, 800);
    }

    private static void scheduleIn(Context context, long delayMs) {
        try {
            AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            if (alarms == null) return;
            PendingIntent pi = pending(context);
            long when = SystemClock.elapsedRealtime() + Math.max(400, delayMs);
            // Exact while-idle when allowed — Doze otherwise delays 25m+.
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                try {
                    alarms.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, when, pi);
                } catch (SecurityException se) {
                    alarms.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, when, pi);
                }
            } else {
                alarms.set(AlarmManager.ELAPSED_REALTIME_WAKEUP, when, pi);
            }
        } catch (Exception ignored) {}
    }

    public static void cancel(Context context) {
        try {
            AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            if (alarms == null) return;
            alarms.cancel(pending(context));
        } catch (Exception ignored) {}
    }

    private static PendingIntent pending(Context context) {
        Intent intent = new Intent(context, AlertPollReceiver.class);
        intent.setAction(ACTION_POLL);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getBroadcast(context, 91, intent, flags);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        final PendingResult pendingResult = goAsync();
        final PowerManager.WakeLock lock = grabWake(context);
        new Thread(() -> {
            try {
                pullAlerts(context.getApplicationContext());
            } finally {
                try { if (lock != null && lock.isHeld()) lock.release(); } catch (Exception ignored) {}
                scheduleIn(context.getApplicationContext(), INTERVAL_MS);
                pendingResult.finish();
            }
        }, "vymera-alert-poll").start();
    }

    private PowerManager.WakeLock grabWake(Context context) {
        try {
            PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
            if (pm == null) return null;
            PowerManager.WakeLock lock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "vymera:alert-poll");
            lock.setReferenceCounted(false);
            lock.acquire(5000);
            return lock;
        } catch (Exception e) {
            return null;
        }
    }

    private void pullAlerts(Context context) {
        HttpURLConnection conn = null;
        try {
            SharedPreferences prefs = context.getSharedPreferences("vymera_presence", Context.MODE_MULTI_PROCESS);
            String api = prefs.getString("api", null);
            String token = prefs.getString("token", null);
            if (api == null || token == null || token.length() == 0) return;
            // api may be ".../api" or bare host — normalize alerts path.
            String base = api.endsWith("/") ? api.substring(0, api.length() - 1) : api;
            String alertsUrl = base.contains("/api")
                ? base + "/users/alerts?wait=0"
                : base + "/api/users/alerts?wait=0";
            conn = (HttpURLConnection) new URL(alertsUrl).openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(10000);
            conn.setRequestProperty("Authorization", "Bearer " + token);
            if (conn.getResponseCode() != 200) return;
            InputStream in = conn.getInputStream();
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            byte[] tmp = new byte[2048];
            int n;
            while ((n = in.read(tmp)) >= 0) buf.write(tmp, 0, n);
            in.close();
            JSONObject root = new JSONObject(buf.toString("UTF-8"));
            JSONArray alerts = root.optJSONArray("alerts");
            if (alerts == null) return;
            for (int i = 0; i < alerts.length(); i++) {
                showAlert(context, alerts.getJSONObject(i));
            }
        } catch (Exception ignored) {
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private void showAlert(Context context, JSONObject alert) {
        String kind = alert.optString("kind", "message");
        String title = alert.optString("title", "Vymera");
        String body = alert.optString("body", "New message");
        JSONObject payload = new JSONObject();
        try { payload = new JSONObject(alert.optString("payload", "{}")); } catch (Exception ignored) {}
        String type = payload.optString("type", kind);
        if ("incoming-call".equals(kind) || "incoming-call".equals(type)) {
            // Ignore invites older than 45s (late Doze/push delivery).
            long createdAt = 0L;
            try {
                String raw = payload.optString("createdAt", "");
                if (raw != null && raw.length() > 0) createdAt = Long.parseLong(raw);
            } catch (Exception ignored) {}
            String callId = payload.optString("callId");
            if (PendingCall.wasEnded(context, callId)) return;
            // No timestamp, or older than a normal ring — do not ring later.
            if (createdAt <= 0L || System.currentTimeMillis() - createdAt > 45_000L) {
                return;
            }
            Intent svc = new Intent(context, VymeraConnectionService.class);
            svc.setAction(VymeraConnectionService.ACTION_SHOW_CALL);
            svc.putExtra("callId", payload.optString("callId"));
            svc.putExtra("callerId", payload.optString("callerId"));
            svc.putExtra("callerName", title);
            svc.putExtra("callType", payload.optString("callType", "audio"));
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.startForegroundService(svc);
                } else {
                    context.startService(svc);
                }
            } catch (Exception e) {
                showMessage(context, title, body, "", "chat");
            }
            return;
        }
        String msgType = payload.optString("type", kind);
        String targetId;
        String notifKind;
        if ("channel-post".equals(msgType) || payload.has("channelId") && payload.optString("channelId").length() > 0) {
            notifKind = "channel";
            targetId = payload.optString("channelId", "");
        } else if ("group-message".equals(msgType) || (payload.has("groupId") && payload.optString("groupId").length() > 0
            && payload.optString("chatId", "").length() == 0)) {
            notifKind = "group";
            targetId = payload.optString("groupId", "");
        } else {
            notifKind = "chat";
            targetId = payload.optString("chatId", payload.optString("groupId", ""));
        }
        showMessage(context, title, body, targetId, notifKind);
    }

    private void showMessage(Context context, String title, String body, String targetId, String kind) {
        SharedPreferences prefs = context.getSharedPreferences("vymera_presence", Context.MODE_MULTI_PROCESS);
        boolean preview = prefs.getBoolean("notif_preview", false);
        boolean hideSender = prefs.getBoolean("notif_hide_sender", false);
        // SMS-style MessagingStyle — same tech as device text messages.
        SystemNotifs.notifyMessage(context, title, body, targetId, preview, hideSender, true, true, kind);
    }
}
