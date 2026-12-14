package com.vymera.app;

import android.app.Activity;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;

/**
 * Opened by the notification Answer button. Android allows a notification
 * tap to start an activity. That activity then opens the real call screen.
 * The notification stays up until the call screen is actually showing.
 */
public class CallAnswerActivity extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        }
        Intent in = getIntent();
        String callId = in == null ? "" : in.getStringExtra("callId");
        String callerId = in == null ? "" : in.getStringExtra("callerId");
        String name = in == null ? "" : in.getStringExtra("callerName");
        String type = in == null ? "audio" : in.getStringExtra("callType");
        if (callId == null) callId = "";
        if (callerId == null) callerId = "";
        if (name == null) name = "";
        if (type == null || type.length() == 0) type = "audio";

        PendingCall.save(this, callId, callerId, name, type, "answer");

        Intent app = new Intent(this, MainActivity.class);
        app.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        app.putExtra("vymera_incoming_call", callId);
        app.putExtra("vymera_caller_id", callerId);
        app.putExtra("vymera_caller_name", name);
        app.putExtra("vymera_call_type", type);
        app.putExtra("vymera_call_action", "answer");
        startActivity(app);
        finish();
    }
}
