package com.vymera.app;

import android.app.AlarmManager;
import android.app.Notification;
import android.telephony.TelephonyManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.app.KeyguardManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.SystemClock;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

import androidx.core.app.NotificationCompat;

/**
 * Incoming-call helper only. Idle chat must not keep a sticky shade card —
 * closed-app messages use FCM / Expo push + AlertPollReceiver instead.
 */
public class VymeraConnectionService extends Service {
    public static final String CHANNEL = "vymera-bg-silent";
    public static final String ACTION_VISIBLE = "com.vymera.app.APP_VISIBLE";
    public static final String ACTION_HIDDEN = "com.vymera.app.APP_HIDDEN";
    public static final String ACTION_SHOW_CALL = "com.vymera.app.SHOW_CALL";
    public static final int NOTIF_ID = 42;
    private volatile boolean polling = false;
    private volatile boolean appVisible = false;
    private Thread poller;

    @Override
    public void onCreate() {
        super.onCreate();
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(
                CHANNEL, "Background", NotificationManager.IMPORTANCE_MIN);
            ch.setDescription("Quiet background");
            ch.setLockscreenVisibility(Notification.VISIBILITY_SECRET);
            ch.setSound(null, null);
            ch.enableLights(false);
            ch.enableVibration(false);
            ch.setShowBadge(false);
            nm.createNotificationChannel(ch);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_VISIBLE.equals(intent.getAction())) {
            appVisible = true;
            hideForegroundNotice();
            cancelRestart();
            stopSelf();
            return START_NOT_STICKY;
        }
        if (intent != null && ACTION_HIDDEN.equals(intent.getAction())
            || intent == null
            || intent.getAction() == null) {
            appVisible = false;
            // Stay alive in :alerts. The main app is frozen when the screen
            // locks; this long-poll is what still rings and shows messages.
            try {
                enterForeground(buildNotification(R.drawable.ic_stat_vymera));
            } catch (Exception ignored) {}
            startPolling();
            return START_STICKY;
        }
        if (intent != null && ACTION_SHOW_CALL.equals(intent.getAction())) {
            String callId = intent.getStringExtra("callId");
            String callerId = intent.getStringExtra("callerId");
            String name = intent.getStringExtra("callerName");
            String type = intent.getStringExtra("callType");
            try {
                enterForeground(buildNotification(R.drawable.ic_stat_vymera));
            } catch (Exception ignored) {}
            showCall(callId, callerId, name == null ? "Incoming call" : name, type == null ? "audio" : type);
            // Drop the silent FGS card once the call notification is up.
            hideForegroundNotice();
            stopSelf();
            return START_NOT_STICKY;
        }
        appVisible = false;
        try {
            enterForeground(buildNotification(R.drawable.ic_stat_vymera));
        } catch (Exception ignored) {}
        startPolling();
        return START_STICKY;
    }

    private void hideForegroundNotice() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE);
            } else {
                stopForeground(true);
            }
        } catch (Exception ignored) {}
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.cancel(NOTIF_ID);
        } catch (Exception ignored) {}
    }

    private void startPolling() {
        if (polling) return;
        polling = true;
        poller = new Thread(new Runnable() {
            public void run() {
                while (polling) {
                    try {
                        pullAlerts();
                        Thread.sleep(120);
                    } catch (InterruptedException e) {
                        break;
                    } catch (Exception ignored) {}
                }
            }
        });
        poller.start();
    }

    private void pullAlerts() {
        HttpURLConnection conn = null;
        try {
            SharedPreferences prefs = getSharedPreferences("vymera_presence", Context.MODE_MULTI_PROCESS);
            String api = prefs.getString("api", null);
            String token = prefs.getString("token", null);
            if (api == null || token == null || token.length() == 0) return;
            conn = (HttpURLConnection) new URL(alertsUrl(api)).openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(25000);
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
            for (int i = 0; i < alerts.length(); i++) showAlert(alerts.getJSONObject(i));
        } catch (Exception ignored) {
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private String alertsUrl(String api) {
        String base = api.endsWith("/") ? api.substring(0, api.length() - 1) : api;
        if (base.contains("/api")) return base + "/users/alerts";
        return base + "/api/users/alerts";
    }

    private void showAlert(JSONObject alert) {
        String kind = alert.optString("kind", "message");
        String title = alert.optString("title", "Vymera");
        String body = alert.optString("body", "New message");
        JSONObject payload = new JSONObject();
        try { payload = new JSONObject(alert.optString("payload", "{}")); } catch (Exception ignored) {}
        boolean locked = false;
        try {
            KeyguardManager km = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            locked = (km != null && km.isKeyguardLocked()) || (pm != null && !pm.isInteractive());
        } catch (Exception ignored) {}
        // A locked phone must still ring. Skipping here is why the call
        // never appeared and only a missed-call notice showed up later.
        if ("incoming-call".equals(kind)) {
            long createdAt = 0L;
            try {
                String raw = payload.optString("createdAt", "");
                if (raw != null && raw.length() > 0) createdAt = Long.parseLong(raw);
            } catch (Exception ignored) {}
            String inviteId = payload.optString("callId");
            if (PendingCall.wasEnded(this, inviteId)) return;
            if (createdAt <= 0L || System.currentTimeMillis() - createdAt > 45_000L) {
                return;
            }
            showCall(
                payload.optString("callId"),
                payload.optString("callerId"),
                title,
                payload.optString("callType", "audio")
            );
        } else if (!appVisible || locked) {
            String msgType = payload.optString("type", "");
            String targetId;
            String notifKind;
            if ("channel-post".equals(msgType) || payload.optString("channelId", "").length() > 0) {
                notifKind = "channel";
                targetId = payload.optString("channelId", "");
            } else if ("group-message".equals(msgType)
                || (payload.optString("groupId", "").length() > 0 && payload.optString("chatId", "").length() == 0)) {
                notifKind = "group";
                targetId = payload.optString("groupId", "");
            } else {
                notifKind = "chat";
                targetId = payload.optString("chatId", payload.optString("groupId", ""));
            }
            showMessage(title, body, targetId, notifKind);
        }
    }

    private void showMessage(String title, String body, String targetId, String kind) {
        SharedPreferences prefs = getSharedPreferences("vymera_presence", Context.MODE_MULTI_PROCESS);
        boolean preview = prefs.getBoolean("notif_preview", false);
        boolean hideSender = prefs.getBoolean("notif_hide_sender", false);
        SystemNotifs.notifyMessage(this, title, body, targetId, preview, hideSender, true, true, kind);
    }

    private boolean phoneLineBusy() {
        // Cellular only — MODE_IN_CALL sticks after VoIP and caused false busy.
        try {
            TelephonyManager tm = (TelephonyManager) getSystemService(Context.TELEPHONY_SERVICE);
            if (tm != null && tm.getCallState() != TelephonyManager.CALL_STATE_IDLE) return true;
        } catch (Exception ignored) {}
        return false;
    }

    private void rejectAsBusy(String callId) {
        if (callId == null || callId.length() == 0) return;
        HttpURLConnection conn = null;
        try {
            SharedPreferences prefs = getSharedPreferences("vymera_presence", Context.MODE_MULTI_PROCESS);
            String api = prefs.getString("api", null);
            String token = prefs.getString("token", null);
            if (api == null || token == null) return;
            conn = (HttpURLConnection) new URL(api + "/calls/" + callId + "/reject").openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            conn.setRequestProperty("Authorization", "Bearer " + token);
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setDoOutput(true);
            byte[] body = "{\"reason\":\"busy\"}".getBytes("UTF-8");
            java.io.OutputStream out = conn.getOutputStream();
            out.write(body);
            out.close();
            conn.getResponseCode();
        } catch (Exception ignored) {
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private void showCall(String callId, String callerId, String callerName, String callType) {
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        String channelId = "vymera-call-fs-v4";
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(channelId, "Incoming calls", NotificationManager.IMPORTANCE_HIGH);
            ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            ch.setBypassDnd(true);
            ch.enableVibration(true);
            ch.setVibrationPattern(new long[]{0, 800, 400, 800});
            Uri ringtone = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
            ch.setSound(ringtone, new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build());
            nm.createNotificationChannel(ch);
        }
        if (PendingCall.wasEnded(this, callId)) return;
        String previous = PendingCall.getCallId(this);
        if (previous != null && previous.length() > 0 && !previous.equals(callId)) {
            int old = 7000 + Math.abs(previous.hashCode() % 1000);
            try { nm.cancel(old); } catch (Exception ignored) {}
        }
        if (phoneLineBusy()) {
            rejectAsBusy(callId);
            return;
        }
        String name = callerName == null || callerName.length() == 0 ? "Vymera" : callerName;
        String type = callType == null ? "audio" : callType;
        PendingCall.save(this, callId, callerId, name, type, "");
        Intent launch = new Intent(this, MainActivity.class);
        launch.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        launch.setData(android.net.Uri.parse("vymera://call-open/" + (callId == null ? "0" : callId)));
        launch.putExtra("vymera_incoming_call", callId == null ? "" : callId);
        launch.putExtra("vymera_caller_id", callerId == null ? "" : callerId);
        launch.putExtra("vymera_caller_name", name);
        launch.putExtra("vymera_call_type", type);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
        int req = callId == null ? 7001 : 7000 + Math.abs(callId.hashCode() % 1000);
        PendingIntent open = PendingIntent.getActivity(this, req, launch, flags);

        Intent answerIntent = new Intent(this, CallAnswerActivity.class);
        answerIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        answerIntent.putExtra("callId", callId == null ? "" : callId);
        answerIntent.putExtra("callerId", callerId == null ? "" : callerId);
        answerIntent.putExtra("callerName", name);
        answerIntent.putExtra("callType", type);
        PendingIntent answer = PendingIntent.getActivity(this, req + 1, answerIntent, flags);

        Intent declineIntent = new Intent(this, CallActionReceiver.class);
        declineIntent.setAction("com.vymera.app.DECLINE_CALL");
        declineIntent.putExtra("callId", callId == null ? "" : callId);
        declineIntent.putExtra("notifId", req);
        PendingIntent decline = PendingIntent.getBroadcast(this, req + 2, declineIntent, flags);

        // Device CallStyle — same system technology as a normal SIM call.
        SystemNotifs.notifyIncomingCall(this, callId, callerId, name, type, open, answer, decline);
    }

    private PendingIntent wakeIntent() {
        Intent intent = new Intent(this, VymeraConnectionService.class);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            return PendingIntent.getForegroundService(this, 77, intent, flags);
        }
        return PendingIntent.getService(this, 77, intent, flags);
    }

    private void cancelRestart() {
        try {
            AlarmManager alarms = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
            if (alarms == null) return;
            alarms.cancel(wakeIntent());
        } catch (Exception ignored) {}
    }

    private void scheduleRestart() {
        try {
            AlarmManager alarms = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
            if (alarms == null) return;
            PendingIntent pi = wakeIntent();
            long when = SystemClock.elapsedRealtime() + 20000;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                alarms.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, when, pi);
            } else {
                alarms.set(AlarmManager.ELAPSED_REALTIME_WAKEUP, when, pi);
            }
        } catch (Exception ignored) {}
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        appVisible = false;
        markOffline();
        try {
            enterForeground(buildNotification(R.drawable.ic_stat_vymera));
            startPolling();
        } catch (Exception ignored) {
            try { AlertPollReceiver.schedule(getApplicationContext()); } catch (Exception ignored2) {}
        }
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        polling = false;
        if (poller != null) poller.interrupt();
        super.onDestroy();
    }

    private void markOffline() {
        Thread worker = new Thread(new Runnable() {
            public void run() {
                HttpURLConnection conn = null;
                try {
                    SharedPreferences prefs = getSharedPreferences("vymera_presence", Context.MODE_MULTI_PROCESS);
                    String api = prefs.getString("api", null);
                    String token = prefs.getString("token", null);
                    if (api == null || token == null || api.length() == 0) return;
                    conn = (HttpURLConnection) new URL(api + "/users/status").openConnection();
                    conn.setRequestMethod("PUT");
                    conn.setConnectTimeout(4000);
                    conn.setReadTimeout(4000);
                    conn.setDoOutput(true);
                    conn.setRequestProperty("Authorization", "Bearer " + token);
                    conn.setRequestProperty("Content-Type", "application/json");
                    byte[] body = "{\"isOnline\":false,\"gone\":true}".getBytes("UTF-8");
                    conn.getOutputStream().write(body);
                    conn.getResponseCode();
                } catch (Exception ignored) {
                } finally {
                    if (conn != null) conn.disconnect();
                }
            }
        });
        worker.start();
        try { worker.join(2500); } catch (InterruptedException ignored) {}
    }

    private Notification buildNotification(int icon) {
        return new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(icon)
            .setContentTitle("Vymera")
            .setContentText("Connected")
            .setOngoing(true)
            .setSilent(true)
            .setShowWhen(false)
            .setPriority(NotificationCompat.PRIORITY_MIN)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setVisibility(NotificationCompat.VISIBILITY_SECRET)
            .build();
    }

    private void enterForeground(Notification notification) {
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(NOTIF_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING);
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIF_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        } else {
            startForeground(NOTIF_ID, notification);
        }
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
