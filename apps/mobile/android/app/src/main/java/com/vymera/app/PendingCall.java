package com.vymera.app;

import android.content.Context;
import android.content.SharedPreferences;

/** One incoming call, shared by the alert process and the app screen. */
public final class PendingCall {
    private PendingCall() {}

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences("vymera_presence", Context.MODE_MULTI_PROCESS);
    }

    public static void save(Context ctx, String callId, String callerId, String name, String type, String action) {
        prefs(ctx).edit()
            .putString("pendingCallId", callId == null ? "" : callId)
            .putString("pendingCallerId", callerId == null ? "" : callerId)
            .putString("pendingCallerName", name == null ? "" : name)
            .putString("pendingCallType", type == null ? "audio" : type)
            .putString("pendingAction", action == null ? "" : action)
            .putLong("pendingCallAt", System.currentTimeMillis())
            .commit();
    }

    /** True when the pending invite is older than 45s (stale push). */
    public static boolean isStale(Context ctx) {
        long at = prefs(ctx).getLong("pendingCallAt", 0L);
        if (at <= 0L) return false;
        return System.currentTimeMillis() - at > 45_000L;
    }

    public static String getCallId(Context ctx) {
        return prefs(ctx).getString("pendingCallId", "");
    }

    public static String getCallerId(Context ctx) {
        return prefs(ctx).getString("pendingCallerId", "");
    }

    public static String getName(Context ctx) {
        return prefs(ctx).getString("pendingCallerName", "");
    }

    public static String getType(Context ctx) {
        return prefs(ctx).getString("pendingCallType", "audio");
    }

    /** Call already ended or declined on this phone — never ring it again. */
    public static void rememberEnded(Context ctx, String callId) {
        if (ctx == null || callId == null || callId.length() == 0) return;
        String prev = prefs(ctx).getString("endedCallIds", "");
        String token = callId + ",";
        if (prev.contains(token)) return;
        String next = token + prev;
        if (next.length() > 2400) next = next.substring(0, 2400);
        prefs(ctx).edit().putString("endedCallIds", next).commit();
    }

    public static boolean wasEnded(Context ctx, String callId) {
        if (callId == null || callId.length() == 0) return false;
        String prev = prefs(ctx).getString("endedCallIds", "");
        return prev.contains(callId + ",");
    }

    public static void clear(Context ctx) {
        prefs(ctx).edit()
            .remove("pendingCallId")
            .remove("pendingCallerId")
            .remove("pendingCallerName")
            .remove("pendingCallType")
            .remove("pendingAction")
            .remove("pendingCallAt")
            .commit();
    }
}
