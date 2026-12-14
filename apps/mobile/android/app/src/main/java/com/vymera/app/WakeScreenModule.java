package com.vymera.app;

import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.media.RingtoneManager;
import android.net.Uri;
import android.app.KeyguardManager;
import android.os.Build;
import android.os.PowerManager;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.WritableMap;
import android.provider.Settings;
import android.view.Window;
import android.view.WindowManager;

import androidx.core.app.NotificationCompat;

import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.modules.core.DeviceEventManagerModule;

/**
 * Reliably turns the phone screen on for incoming messages/calls.
 *
 * react-native-incall-manager's turnScreenOn() only restores window
 * brightness (and silently no-ops when no activity is attached), so it
 * cannot wake a locked device. This module uses the two mechanisms that
 * actually work:
 *
 *  1. A PowerManager wake lock with ACQUIRE_CAUSES_WAKEUP — briefly
 *     turns the display on (used for messages and as a call fallback).
 *  2. A full-screen-intent notification — the same mechanism WhatsApp
 *     and Signal use: it wakes the screen AND launches MainActivity
 *     over the lock screen for incoming calls.
 */
public class WakeScreenModule extends ReactContextBaseJavaModule {
    private static final String CALL_CHANNEL = "vymera-call-screen-v2";
    private static final String MSG_CHANNEL = "vymera-messages-v2";
    private static PowerManager.WakeLock wakeLock = null;
    private static ReactApplicationContext reactContext;

    WakeScreenModule(ReactApplicationContext context) {
        super(context);
        reactContext = context;
    }

    /** Power button while a call is ringing: stop sound, keep the call card. */
    public static void onPowerSilence(Context ctx) {
        boolean wasRinging = RingPlayer.isPlaying();
        RingPlayer.stop();
        String callId = ctx == null ? "" : PendingCall.getCallId(ctx);
        boolean liveInvite = callId != null && callId.length() > 0
            && !PendingCall.wasEnded(ctx, callId)
            && !PendingCall.isStale(ctx);
        if (!wasRinging && !liveInvite) return;
        releaseWakeLock();
        if (liveInvite) {
            try { SystemNotifs.quietIncomingCall(ctx); } catch (Exception ignored) {}
        }
        try {
            if (reactContext != null && reactContext.hasActiveCatalystInstance()) {
                reactContext
                    .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter.class)
                    .emit("vymera-silence-ring", null);
            }
        } catch (Exception ignored) {}
    }

    public static void releaseWakeLock() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        } catch (Exception ignored) {}
        wakeLock = null;
    }

    @Override
    public String getName() {
        return "VymeraWake";
    }

    /** True when the screen is off or the keyguard is still locked. */
    @ReactMethod
    public void isDeviceLocked(Promise promise) {
        try {
            Context ctx = getReactApplicationContext();
            PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
            KeyguardManager km = (KeyguardManager) ctx.getSystemService(Context.KEYGUARD_SERVICE);
            boolean screenOff = pm != null && !pm.isInteractive();
            boolean locked = km != null && km.isKeyguardLocked();
            promise.resolve(screenOff || locked);
        } catch (Exception e) {
            promise.resolve(false);
        }
    }

    /** Wake the display for `seconds` (also lifts lock-screen window flags). */
    @ReactMethod
    public void wakeScreen(int seconds) {
        try {
            PowerManager pm = (PowerManager) getReactApplicationContext()
                    .getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                releaseWake();
                @SuppressWarnings("deprecation")
                int flags = PowerManager.SCREEN_BRIGHT_WAKE_LOCK
                        | PowerManager.ACQUIRE_CAUSES_WAKEUP
                        | PowerManager.ON_AFTER_RELEASE;
                wakeLock = pm.newWakeLock(flags, "vymera:wake");
                wakeLock.acquire(Math.max(1, seconds) * 1000L);
            }
        } catch (Exception ignored) {}

        final Activity activity = getCurrentActivity();
        if (activity != null) {
            activity.runOnUiThread(new Runnable() {
                public void run() {
                    Window w = activity.getWindow();
                    if (w != null) {
                        w.addFlags(
                            WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
                            | WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                            | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    }
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
                        activity.setShowWhenLocked(true);
                        activity.setTurnScreenOn(true);
                    }
                }
            });
        }
    }

    @ReactMethod
    public void isPhoneBusy(Promise promise) {
        // Cellular line only. AudioManager.MODE_IN_CALL sticks after WebRTC/VoIP
        // and was falsely rejecting new invites as "User busy".
        try {
            android.telephony.TelephonyManager tm = (android.telephony.TelephonyManager)
                getReactApplicationContext().getSystemService(Context.TELEPHONY_SERVICE);
            if (tm != null && tm.getCallState() != android.telephony.TelephonyManager.CALL_STATE_IDLE) {
                promise.resolve(true);
                return;
            }
        } catch (Exception ignored) {}
        promise.resolve(false);
    }

    /** Notification-stream volume 0..1. Silent / vibrate ringer → 0. */
    @ReactMethod
    public void getNotificationVolume(Promise promise) {
        try {
            android.media.AudioManager am = (android.media.AudioManager)
                getReactApplicationContext().getSystemService(Context.AUDIO_SERVICE);
            if (am == null) {
                promise.resolve(1.0);
                return;
            }
            int mode = am.getRingerMode();
            if (mode == android.media.AudioManager.RINGER_MODE_SILENT
                || mode == android.media.AudioManager.RINGER_MODE_VIBRATE) {
                promise.resolve(0.0);
                return;
            }
            int max = am.getStreamMaxVolume(android.media.AudioManager.STREAM_NOTIFICATION);
            if (max <= 0) {
                promise.resolve(1.0);
                return;
            }
            int vol = am.getStreamVolume(android.media.AudioManager.STREAM_NOTIFICATION);
            promise.resolve((double) vol / (double) max);
        } catch (Exception e) {
            promise.resolve(1.0);
        }
    }

    @ReactMethod
    public void rememberSession(String apiBase, String token) {
        try {
            getReactApplicationContext()
                .getSharedPreferences("vymera_presence", Context.MODE_MULTI_PROCESS)
                .edit()
                .putString("api", apiBase == null ? "" : apiBase)
                .putString("token", token == null ? "" : token)
                .commit();
        } catch (Exception ignored) {}
    }

    /** Lock-screen privacy for AlertPoll when the JS runtime is dead. */
    @ReactMethod
    public void rememberNotifPrivacy(boolean showPreview, boolean hideSender) {
        try {
            getReactApplicationContext()
                .getSharedPreferences("vymera_presence", Context.MODE_MULTI_PROCESS)
                .edit()
                .putBoolean("notif_preview", showPreview)
                .putBoolean("notif_hide_sender", hideSender)
                .commit();
        } catch (Exception ignored) {}
    }

    /** Open OEM auto-start / battery pages when available (Xiaomi, Oppo, Vivo, etc.). */
    @ReactMethod
    public void openOemAutostartSettings() {
        Context ctx = getReactApplicationContext();
        String pkg = ctx.getPackageName();
        String[][] intents = new String[][] {
            { "com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity" },
            { "com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity" },
            { "com.huawei.systemmanager", "com.huawei.systemmanager.optimize.process.ProtectActivity" },
            { "com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity" },
            { "com.oppo.safe", "com.oppo.safe.permission.startup.StartupAppListActivity" },
            { "com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity" },
            { "com.iqoo.secure", "com.iqoo.secure.ui.phoneoptimize.AddWhiteListActivity" },
            { "com.samsung.android.lool", "com.samsung.android.sm.battery.ui.BatteryActivity" },
            { "com.oneplus.security", "com.oneplus.security.chainlaunch.view.ChainLaunchAppListActivity" },
        };
        for (String[] row : intents) {
            try {
                Intent i = new Intent();
                i.setClassName(row[0], row[1]);
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(i);
                return;
            } catch (Exception ignored) {}
        }
        try {
            Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            i.setData(Uri.parse("package:" + pkg));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(i);
        } catch (Exception ignored) {}
    }

    @ReactMethod
    public void getPendingCall(Promise promise) {
        try {
            Context ctx = getReactApplicationContext();
            android.content.SharedPreferences prefs = ctx.getSharedPreferences("vymera_presence", Context.MODE_MULTI_PROCESS);
            String callId = prefs.getString("pendingCallId", "");
            String callerId = prefs.getString("pendingCallerId", "");
            String callerName = prefs.getString("pendingCallerName", "");
            String callType = prefs.getString("pendingCallType", "audio");
            String action = prefs.getString("pendingAction", "");
            boolean fromIntent = false;
            Activity activity = getCurrentActivity();
            Intent intent = activity == null ? null : activity.getIntent();
            if (intent != null && intent.getData() != null
                && "vymera".equals(intent.getData().getScheme())
                && "call-answer".equals(intent.getData().getHost())) {
                fromIntent = true;
                action = "answer";
                String path = intent.getData().getLastPathSegment();
                if (path != null && path.length() > 0) callId = path;
                String qCaller = intent.getData().getQueryParameter("caller");
                String qName = intent.getData().getQueryParameter("name");
                String qType = intent.getData().getQueryParameter("type");
                if (qCaller != null) callerId = qCaller;
                if (qName != null && qName.length() > 0) callerName = qName;
                if (qType != null && qType.length() > 0) callType = qType;
            }
            if (intent != null && intent.getStringExtra("vymera_incoming_call") != null
                && intent.getStringExtra("vymera_incoming_call").length() > 0) {
                fromIntent = true;
                callId = intent.getStringExtra("vymera_incoming_call");
                if (intent.getStringExtra("vymera_caller_id") != null) callerId = intent.getStringExtra("vymera_caller_id");
                if (intent.getStringExtra("vymera_caller_name") != null) callerName = intent.getStringExtra("vymera_caller_name");
                if (intent.getStringExtra("vymera_call_type") != null) callType = intent.getStringExtra("vymera_call_type");
                if (intent.getStringExtra("vymera_call_action") != null) action = intent.getStringExtra("vymera_call_action");
            }
            if (callId == null || callId.length() == 0) {
                promise.resolve(null);
                return;
            }
            // Drop stale pending invites left by late push/alert delivery.
            if (!fromIntent && PendingCall.isStale(ctx)) {
                PendingCall.clear(ctx);
                promise.resolve(null);
                return;
            }
            WritableMap map = Arguments.createMap();
            map.putString("callId", callId);
            map.putString("callerId", callerId);
            map.putString("callerName", callerName);
            map.putString("callType", callType);
            map.putString("action", action);
            map.putBoolean("fromIntent", fromIntent);
            promise.resolve(map);
        } catch (Exception e) {
            promise.resolve(null);
        }
    }

    @ReactMethod
    public void clearPendingCall() {
        try {
            PendingCall.clear(getReactApplicationContext());
            Activity activity = getCurrentActivity();
            Intent intent = activity == null ? null : activity.getIntent();
            if (intent != null) {
                intent.setData(null);
                intent.removeExtra("vymera_incoming_call");
                intent.removeExtra("vymera_caller_id");
                intent.removeExtra("vymera_caller_name");
                intent.removeExtra("vymera_call_type");
                intent.removeExtra("vymera_call_action");
            }
        } catch (Exception ignored) {}
    }

    @ReactMethod
    public void requestFullScreenIntent() {
        try {
            if (Build.VERSION.SDK_INT < 34) return;
            Context ctx = getReactApplicationContext();
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null || nm.canUseFullScreenIntent()) return;
            Intent intent = new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT);
            intent.setData(Uri.parse("package:" + ctx.getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);
        } catch (Exception ignored) {}
    }

    /** Foreground: socket is enough. Background: keep the alert process awake. */
    @ReactMethod
    public void setAppVisible(boolean visible) {
        try {
            Context ctx = getReactApplicationContext();
            if (visible) {
                Intent stop = new Intent(ctx, VymeraConnectionService.class);
                stop.setAction(VymeraConnectionService.ACTION_VISIBLE);
                ctx.startService(stop);
            } else {
                Intent go = new Intent(ctx, VymeraConnectionService.class);
                go.setAction(VymeraConnectionService.ACTION_HIDDEN);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    ctx.startForegroundService(go);
                } else {
                    ctx.startService(go);
                }
            }
        } catch (Exception ignored) {}
    }

    /** Hold a long-poll in the background so a locked phone still rings. */
    @ReactMethod
    public void startConnectionService() {
        try {
            Context ctx = getReactApplicationContext();
            Intent go = new Intent(ctx, VymeraConnectionService.class);
            go.setAction(VymeraConnectionService.ACTION_HIDDEN);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ctx.startForegroundService(go);
            } else {
                ctx.startService(go);
            }
        } catch (Exception ignored) {}
    }

    @ReactMethod
    public void stopConnectionService() {
        try {
            Context ctx = getReactApplicationContext();
            AlertPollReceiver.cancel(ctx);
            ctx.stopService(new Intent(ctx, VymeraConnectionService.class));
            VymeraCallService.stop(ctx);
        } catch (Exception ignored) {}
    }

    /** Ongoing call card only — the one shade notification WhatsApp also shows. */
    @ReactMethod
    public void startCallForeground(String peerName, String callType) {
        try {
            VymeraCallService.start(getReactApplicationContext(), peerName, callType);
        } catch (Exception ignored) {}
    }

    @ReactMethod
    public void stopCallForeground() {
        try {
            VymeraCallService.stop(getReactApplicationContext());
        } catch (Exception ignored) {}
    }

    /**
     * Tear down every call-related shade card / FGS so hang-up does not
     * leave a Vymera logo notification behind.
     */
    @ReactMethod
    public void clearAllCallUi() {
        try {
            Context ctx = getReactApplicationContext();
            VymeraCallService.stop(ctx);
            PendingCall.clear(ctx);
            NotificationManager nm =
                (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.cancel(VymeraCallService.NOTIF_ID);
                // Incoming CallStyle / FSI ids use 7000..7999
                for (int i = 7000; i <= SystemNotifs.INCOMING_CALL_ID; i++) nm.cancel(i);
                nm.cancel(7001);
            }
            ctx.stopService(new Intent(ctx, VymeraConnectionService.class));
        } catch (Exception ignored) {}
    }

    /** One-time system dialog so the OEM does not freeze the app when the screen locks. */
    @ReactMethod
    public void requestBatteryExemption() {
        try {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return;
            Context ctx = getReactApplicationContext();
            PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
            if (pm != null && pm.isIgnoringBatteryOptimizations(ctx.getPackageName())) return;
            Intent i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
            i.setData(Uri.parse("package:" + ctx.getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(i);
        } catch (Exception ignored) {}
    }

    /** SMS-style MessagingStyle heads-up (same tech as device SMS). */
    @ReactMethod
    public void showMessageNotification(String title, String body, String chatId, boolean sound, boolean vibrate) {
        showMessageNotificationTyped(title, body, chatId, sound, vibrate, "chat");
    }

    @ReactMethod
    public void showMessageNotificationTyped(
        String title, String body, String targetId, boolean sound, boolean vibrate, String kind
    ) {
        Context ctx = getReactApplicationContext();
        boolean preview = true;
        boolean hideSender = false;
        try {
            android.content.SharedPreferences prefs = ctx.getSharedPreferences("vymera_presence", Context.MODE_MULTI_PROCESS);
            preview = prefs.getBoolean("notif_preview", false);
            hideSender = prefs.getBoolean("notif_hide_sender", false);
        } catch (Exception ignored) {}
        SystemNotifs.notifyMessage(
            ctx, title, body, targetId, preview, hideSender, sound, vibrate,
            kind == null ? "chat" : kind
        );
        // Do NOT call wakeScreen() for messages — that set SHOW_WHEN_LOCKED /
        // TURN_SCREEN_ON on MainActivity and made the app pop over the lock
        // screen without a user tap (looked like auto-open).
    }

    /**
     * Read + clear chat/group/channel extras from the activity intent
     * (set by SystemNotifs content PendingIntent).
     */
    @ReactMethod
    public void consumeLaunchExtras(Promise promise) {
        try {
            Activity activity = getCurrentActivity();
            Intent intent = activity == null ? null : activity.getIntent();
            if (intent == null) {
                promise.resolve(null);
                return;
            }
            String chatId = intent.getStringExtra("vymera_chat");
            String groupId = intent.getStringExtra("vymera_group");
            String channelId = intent.getStringExtra("vymera_channel");
            intent.removeExtra("vymera_chat");
            intent.removeExtra("vymera_group");
            intent.removeExtra("vymera_channel");
            if ((chatId == null || chatId.length() == 0)
                && (groupId == null || groupId.length() == 0)
                && (channelId == null || channelId.length() == 0)) {
                promise.resolve(null);
                return;
            }
            WritableMap map = Arguments.createMap();
            if (chatId != null && chatId.length() > 0) map.putString("chatId", chatId);
            if (groupId != null && groupId.length() > 0) map.putString("groupId", groupId);
            if (channelId != null && channelId.length() > 0) map.putString("channelId", channelId);
            promise.resolve(map);
        } catch (Exception e) {
            promise.resolve(null);
        }
    }

    /** Remove the message notification once that chat has been read. */
    @ReactMethod
    public void dismissMessageNotification(String chatId) {
        try {
            NotificationManager nm = (NotificationManager)
                getReactApplicationContext().getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null || chatId == null) return;
            int id = 8000 + Math.abs(chatId.hashCode() % 1000);
            nm.cancel(id);
        } catch (Exception ignored) {}
    }

    /**
     * Post a full-screen-intent incoming-call notification. This is what
     * actually lights up a locked phone on Android 10+ and surfaces the
     * app over the keyguard — heads-up notifications alone don't.
     */
    @ReactMethod
    public void openIncomingScreen(String callId, String callerId, String callerName, String callType) {
        try {
            Context ctx = getReactApplicationContext();
            PendingCall.save(ctx, callId, callerId, callerName, callType, "");
            Intent launch = new Intent(ctx, MainActivity.class);
            launch.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            launch.putExtra("vymera_incoming_call", callId == null ? "" : callId);
            launch.putExtra("vymera_caller_id", callerId == null ? "" : callerId);
            launch.putExtra("vymera_caller_name", callerName == null ? "Vymera" : callerName);
            launch.putExtra("vymera_call_type", callType == null ? "audio" : callType);
            ctx.startActivity(launch);
        } catch (Exception ignored) {}
    }

    @ReactMethod
    public void startIncomingRing() {
        RingPlayer.start(getReactApplicationContext());
    }

    @ReactMethod
    public void stopIncomingRing() {
        RingPlayer.stop();
    }

    @ReactMethod
    public void rememberEndedCall(String callId) {
        PendingCall.rememberEnded(getReactApplicationContext(), callId);
        RingPlayer.stop();
    }

    @ReactMethod
    public void showIncomingCall(String callId, String callerId, String callerName, String callType) {
        Context ctx = getReactApplicationContext();
        if (PendingCall.wasEnded(ctx, callId)) return;
        String previous = PendingCall.getCallId(ctx);
        if (previous != null && previous.length() > 0 && !previous.equals(callId)) {
            try {
                NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) nm.cancel(7000 + Math.abs(previous.hashCode() % 1000));
            } catch (Exception ignored) {}
        }
        PendingCall.save(ctx, callId, callerId, callerName, callType, "");

        Intent launch = new Intent(ctx, MainActivity.class);
        launch.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
                | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        launch.putExtra("vymera_incoming_call", callId == null ? "" : callId);
        launch.putExtra("vymera_caller_id", callerId == null ? "" : callerId);
        launch.putExtra("vymera_caller_name", callerName == null ? "Vymera" : callerName);
        launch.putExtra("vymera_call_type", callType == null ? "audio" : callType);
        try { ctx.startActivity(launch); } catch (Exception ignored) {}

        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        int reqCode = callId == null ? 7001 : 7000 + Math.abs(callId.hashCode() % 1000);
        PendingIntent open = PendingIntent.getActivity(ctx, reqCode, launch, piFlags);

        Intent answerIntent = new Intent(ctx, CallAnswerActivity.class);
        answerIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        answerIntent.putExtra("callId", callId == null ? "" : callId);
        answerIntent.putExtra("callerId", callerId == null ? "" : callerId);
        answerIntent.putExtra("callerName", callerName == null ? "Vymera" : callerName);
        answerIntent.putExtra("callType", callType == null ? "audio" : callType);
        PendingIntent answer = PendingIntent.getActivity(ctx, reqCode + 1, answerIntent, piFlags);

        Intent declineIntent = new Intent(ctx, CallActionReceiver.class);
        declineIntent.setAction("com.vymera.app.DECLINE_CALL");
        declineIntent.putExtra("callId", callId == null ? "" : callId);
        declineIntent.putExtra("notifId", reqCode);
        PendingIntent decline = PendingIntent.getBroadcast(ctx, reqCode + 2, declineIntent, piFlags);

        // Device CallStyle UI — same family as a normal SIM incoming call.
        SystemNotifs.notifyIncomingCall(ctx, callId, callerId, callerName, callType, open, answer, decline);
    }

    /** Cancel the incoming-call notification once answered/rejected/ended. */
    @ReactMethod
    public void dismissIncomingCall(String callId) {
        try {
            NotificationManager nm = (NotificationManager)
                getReactApplicationContext().getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                int reqCode = callId == null ? 7001
                    : 7000 + Math.abs(callId.hashCode() % 1000);
                nm.cancel(reqCode);
            }
        } catch (Exception ignored) {}
    }

    /** After a call, leave the lock screen. Do not keep a green window on top. */
    @ReactMethod
    public void leaveIfLocked() {
        final Activity activity = getCurrentActivity();
        if (activity == null) return;
        activity.runOnUiThread(new Runnable() {
            public void run() {
                try {
                    Window w = activity.getWindow();
                    if (w != null) {
                        w.clearFlags(
                            WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                            | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
                            | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
                            | WindowManager.LayoutParams.FLAG_DISMISS_KEYGUARD);
                    }
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
                        activity.setShowWhenLocked(false);
                        activity.setTurnScreenOn(false);
                    }
                    KeyguardManager km = (KeyguardManager) activity.getSystemService(Context.KEYGUARD_SERVICE);
                    if (km != null && km.isKeyguardLocked()) activity.moveTaskToBack(true);
                } catch (Exception ignored) {}
            }
        });
    }

    @ReactMethod
    public void releaseWake() {
        releaseWakeLock();
    }

    /**
     * Stick the call to the loudspeaker or the earpiece.
     * setSpeakerphoneOn alone flips back when Android re-picks a communication device.
     */
    @ReactMethod
    public void setCallAudioRoute(String route) {
        try {
            AudioManager am = (AudioManager) getReactApplicationContext().getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return;
            am.setMode(AudioManager.MODE_IN_COMMUNICATION);
            boolean speaker = "speaker".equals(route);
            int wanted = speaker ? AudioDeviceInfo.TYPE_BUILTIN_SPEAKER : AudioDeviceInfo.TYPE_BUILTIN_EARPIECE;
            if ("bluetooth".equals(route)) wanted = AudioDeviceInfo.TYPE_BLUETOOTH_SCO;
            if ("wired".equals(route)) wanted = AudioDeviceInfo.TYPE_WIRED_HEADSET;
            if (Build.VERSION.SDK_INT >= 31) {
                AudioDeviceInfo match = null;
                for (AudioDeviceInfo device : am.getAvailableCommunicationDevices()) {
                    if (device.getType() == wanted) {
                        match = device;
                        break;
                    }
                }
                if (match != null) am.setCommunicationDevice(match);
                else am.clearCommunicationDevice();
            }
            am.setSpeakerphoneOn(speaker);
        } catch (Exception ignored) {}
    }
}
