package com.vymera.app;

import android.app.NotificationManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/** Answer and Decline on the incoming-call notification. */
public class CallActionReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        final String callId = intent.getStringExtra("callId");
        final int notifId = intent.getIntExtra("notifId", 0);
        if ("com.vymera.app.ANSWER_CALL".equals(intent.getAction())) {
            String callerId = intent.getStringExtra("callerId");
            String name = intent.getStringExtra("callerName");
            String type = intent.getStringExtra("callType");
            PendingCall.save(context, callId, callerId, name, type, "answer");
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null && notifId != 0) nm.cancel(notifId);
            Intent app = new Intent(context, MainActivity.class);
            app.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            app.putExtra("vymera_incoming_call", callId == null ? "" : callId);
            app.putExtra("vymera_caller_id", callerId == null ? "" : callerId);
            app.putExtra("vymera_caller_name", name == null ? "" : name);
            app.putExtra("vymera_call_type", type == null ? "audio" : type);
            app.putExtra("vymera_call_action", "answer");
            context.startActivity(app);
            return;
        }
        PendingCall.clear(context);
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null && notifId != 0) nm.cancel(notifId);
        final PendingResult pending = goAsync();
        new Thread(new Runnable() {
            public void run() {
                HttpURLConnection conn = null;
                try {
                    SharedPreferences prefs = context.getSharedPreferences("vymera_presence", Context.MODE_MULTI_PROCESS);
                    String api = prefs.getString("api", null);
                    String token = prefs.getString("token", null);
                    if (api == null || token == null || callId == null || callId.length() == 0) return;
                    conn = (HttpURLConnection) new URL(api + "/calls/" + callId + "/reject").openConnection();
                    conn.setRequestMethod("POST");
                    conn.setConnectTimeout(5000);
                    conn.setReadTimeout(5000);
                    conn.setDoOutput(true);
                    conn.setRequestProperty("Authorization", "Bearer " + token);
                    conn.setRequestProperty("Content-Type", "application/json");
                    OutputStream out = conn.getOutputStream();
                    out.write("{}".getBytes("UTF-8"));
                    out.close();
                    conn.getResponseCode();
                } catch (Exception ignored) {
                } finally {
                    if (conn != null) conn.disconnect();
                    pending.finish();
                }
            }
        }).start();
    }
}
