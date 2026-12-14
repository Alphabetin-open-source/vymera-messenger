package com.vymera.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;

import androidx.core.app.NotificationCompat;
import androidx.core.app.Person;

/**
 * Device-native notification builders — same technology Android uses for
 * cellular/SIM calls (CallStyle + ringtone) and SMS (MessagingStyle +
 * default notification sound).
 */
public final class SystemNotifs {
    private SystemNotifs() {}

    public static final String CALL_CHANNEL = "vymera-sys-call-v1";
    public static final String MISSED_CHANNEL = "vymera-missed-v1";
    /** One live incoming-call card. A second invite replaces it and rings again. */
    public static final int INCOMING_CALL_ID = 7100;
    public static final int MISSED_CALL_ID = 7200;
    // v4: PUBLIC lock-screen (OEM secret/hide-content still shows arrival).
    public static final String MSG_CHANNEL = "vymera-sys-msg-v5";

    public static void ensureCallChannel(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        NotificationChannel ch = new NotificationChannel(
            CALL_CHANNEL, "Phone calls", NotificationManager.IMPORTANCE_MAX);
        ch.setDescription("Incoming Vymera voice and video calls");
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
        NotificationChannel missed = new NotificationChannel(
            MISSED_CHANNEL, "Missed calls", NotificationManager.IMPORTANCE_DEFAULT);
        missed.setDescription("Missed voice and video calls");
        missed.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        missed.setSound(null, null);
        nm.createNotificationChannel(missed);
    }

    public static void ensureMessageChannel(Context ctx, boolean publicLock) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        NotificationChannel ch = new NotificationChannel(
            MSG_CHANNEL, "Messages", NotificationManager.IMPORTANCE_MAX);
        ch.setDescription("Chat messages");
        // Always PUBLIC on the channel — per-notification visibility can still
        // hide preview text; OEM "secret" lock mode needs the channel public.
        ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            try { ch.setAllowBubbles(true); } catch (Throwable ignored) {}
        }
        ch.setShowBadge(true);
        ch.enableLights(true);
        ch.enableVibration(true);
        ch.setVibrationPattern(new long[]{0, 250, 250, 250});
        Uri tone = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
        int usage = AudioAttributes.USAGE_NOTIFICATION;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            usage = AudioAttributes.USAGE_NOTIFICATION_COMMUNICATION_INSTANT;
        }
        ch.setSound(tone, new AudioAttributes.Builder()
            .setUsage(usage)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build());
        nm.createNotificationChannel(ch);
        NotificationChannel missed = new NotificationChannel(
            MISSED_CHANNEL, "Missed calls", NotificationManager.IMPORTANCE_DEFAULT);
        missed.setDescription("Missed voice and video calls");
        missed.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        missed.enableVibration(false);
        missed.setSound(null, null);
        nm.createNotificationChannel(missed);
    }

    /** Drop every previous incoming-call card so the next one can ring on top. */
    public static void dismissIncomingRing(Context ctx) {
        if (ctx == null) return;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        try { nm.cancel(INCOMING_CALL_ID); } catch (Exception ignored) {}
        for (int i = 7000; i < INCOMING_CALL_ID; i++) {
            try { nm.cancel(i); } catch (Exception ignored) {}
        }
    }

    /** SIM-style incoming call card (Answer / Decline + full-screen intent). */
    public static void notifyIncomingCall(
        Context ctx,
        String callId,
        String callerId,
        String callerName,
        String callType,
        PendingIntent open,
        PendingIntent answer,
        PendingIntent decline
    ) {
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        ensureCallChannel(ctx);

        String name = (callerName == null || callerName.length() == 0) ? "Vymera" : callerName;
        String text = "video".equals(callType) ? "Incoming video call" : "Incoming voice call";
        Person caller = new Person.Builder()
            .setName(name)
            .setImportant(true)
            .build();

        int req = INCOMING_CALL_ID;
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CALL_CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_vymera)
            .setContentTitle(name)
            .setContentText(text)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setAutoCancel(false)
            .setTimeoutAfter(180_000)
            .setOnlyAlertOnce(false)
            .setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE))
            .setVibrate(new long[]{0, 800, 400, 800})
            .setContentIntent(open)
            .setFullScreenIntent(open, true)
            .addPerson(caller);

        // Android 12+ CallStyle = same system UI family as cellular calls.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && answer != null && decline != null) {
            try {
                b.setStyle(NotificationCompat.CallStyle.forIncomingCall(caller, decline, answer));
            } catch (Throwable t) {
                b.addAction(0, "Decline", decline).addAction(0, "Answer", answer);
            }
        } else if (answer != null && decline != null) {
            b.addAction(0, "Decline", decline).addAction(0, "Answer", answer);
        }

        if (PendingCall.wasEnded(ctx, callId)) return;
        // A missed-call or unanswered card on the call channel swallows the
        // next full-screen ring. Clear those, then post this invite fresh.
        dismissIncomingRing(ctx);
        try {
            android.os.PowerManager pm = (android.os.PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                android.os.PowerManager.WakeLock wl = pm.newWakeLock(
                    android.os.PowerManager.SCREEN_BRIGHT_WAKE_LOCK
                        | android.os.PowerManager.ACQUIRE_CAUSES_WAKEUP
                        | android.os.PowerManager.ON_AFTER_RELEASE,
                    "vymera:call-wake");
                wl.setReferenceCounted(false);
                wl.acquire(4000);
            }
        } catch (Throwable ignored) {}
        nm.notify(req, b.build());
    }

    /**
     * Power button: keep the incoming-call card, drop sound and vibration.
     * Low importance so Android does not turn the screen back on.
     */
    public static void quietIncomingCall(Context ctx) {
        if (ctx == null) return;
        String callId = PendingCall.getCallId(ctx);
        if (callId == null || callId.length() == 0 || PendingCall.wasEnded(ctx, callId)) return;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        int req = INCOMING_CALL_ID;
        dismissIncomingRing(ctx);
        String quietChannel = "vymera-call-quiet";
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(
                quietChannel, "Calls on silent", NotificationManager.IMPORTANCE_LOW);
            ch.setSound(null, null);
            ch.enableVibration(false);
            ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(ch);
        }
        String name = PendingCall.getName(ctx);
        if (name == null || name.length() == 0) name = "Vymera";
        String type = PendingCall.getType(ctx);
        String text = "video".equals(type) ? "Incoming video call" : "Incoming voice call";
        Intent launch = new Intent(ctx, MainActivity.class);
        launch.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        launch.putExtra("vymera_incoming_call", callId);
        launch.putExtra("vymera_caller_id", PendingCall.getCallerId(ctx));
        launch.putExtra("vymera_caller_name", name);
        launch.putExtra("vymera_call_type", type == null ? "audio" : type);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
        PendingIntent open = PendingIntent.getActivity(ctx, req + 9, launch, flags);
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, quietChannel)
            .setSmallIcon(R.drawable.ic_stat_vymera)
            .setContentTitle(name)
            .setContentText(text)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setSound(null)
            .setVibrate(null)
            .setContentIntent(open);
        nm.notify(req, b.build());
    }

    /** SMS-style conversation notification (MessagingStyle). */
    public static void notifyMessage(
        Context ctx,
        String title,
        String body,
        String chatId,
        boolean preview,
        boolean hideSender,
        boolean sound,
        boolean vibrate
    ) {
        notifyMessage(ctx, title, body, chatId, preview, hideSender, sound, vibrate, "chat");
    }

    public static void notifyMessage(
        Context ctx,
        String title,
        String body,
        String targetId,
        boolean preview,
        boolean hideSender,
        boolean sound,
        boolean vibrate,
        String kind
    ) {
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        boolean publicLock = preview && !hideSender;
        ensureMessageChannel(ctx, publicLock);

        String safeTitle = hideSender ? "Vymera" : (title == null || title.length() == 0 ? "Vymera" : title);
        String safeBody = preview
            ? (body == null || body.length() == 0 ? "New message" : body)
            : "New message";

        Intent launch = new Intent(ctx, MainActivity.class);
        launch.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (targetId != null && targetId.length() > 0) {
            String k = kind == null ? "chat" : kind;
            if ("group".equals(k)) launch.putExtra("vymera_group", targetId);
            else if ("channel".equals(k)) launch.putExtra("vymera_channel", targetId);
            else launch.putExtra("vymera_chat", targetId);
        }
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
        int req = 6100 + Math.abs((targetId == null ? "x" : targetId).hashCode() % 500);
        PendingIntent pi = PendingIntent.getActivity(ctx, req, launch, flags);

        Person me = new Person.Builder().setName("Me").build();
        Person sender = new Person.Builder().setName(safeTitle).setImportant(true).build();
        NotificationCompat.MessagingStyle style = new NotificationCompat.MessagingStyle(me)
            .addMessage(safeBody, System.currentTimeMillis(), sender);

        int id = 8000 + Math.abs((targetId == null || targetId.length() == 0 ? safeTitle : targetId).hashCode() % 1000);
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, MSG_CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_vymera)
            .setContentTitle(safeTitle)
            .setContentText(safeBody)
            .setStyle(style)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setTicker(safeTitle + ": " + safeBody)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setAutoCancel(true)
            .setOnlyAlertOnce(false)
            .setShowWhen(true)
            .setWhen(System.currentTimeMillis())
            .setContentIntent(pi)
            // Never use FSI for chat — that auto-opened the app on some OEMs.
            .addPerson(sender);

        if (sound) {
            b.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION));
        }
        if (vibrate) {
            b.setVibrate(new long[]{0, 250, 250, 250});
        }
        // Heads-up on lock screen even when device is quiet.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            b.setPriority(NotificationCompat.PRIORITY_MAX);
        }
        b.setDefaults(Notification.DEFAULT_ALL);
        // Same chat id would otherwise update in silence. Cancel first so
        // the second message heads-up and sounds again.
        try { nm.cancel(id); } catch (Exception ignored) {}
        nm.notify(id, b.build());
        // Brief wake so shade / lock heads-up is visible (native poll path).
        try {
            android.os.PowerManager pm = (android.os.PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                android.os.PowerManager.WakeLock wl = pm.newWakeLock(
                    android.os.PowerManager.SCREEN_BRIGHT_WAKE_LOCK
                        | android.os.PowerManager.ACQUIRE_CAUSES_WAKEUP
                        | android.os.PowerManager.ON_AFTER_RELEASE,
                    "vymera:msg-wake");
                wl.setReferenceCounted(false);
                wl.acquire(3000);
            }
        } catch (Throwable ignored) {}
    }
}
