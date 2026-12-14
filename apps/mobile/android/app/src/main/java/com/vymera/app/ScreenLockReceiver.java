package com.vymera.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * When the keyguard comes up, arm quiet alert polls immediately so
 * lock-screen message/call fallback keeps working without FCM.
 */
public class ScreenLockReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (Intent.ACTION_SCREEN_OFF.equals(action)
            || Intent.ACTION_USER_PRESENT.equals(action)
            || Intent.ACTION_SCREEN_ON.equals(action)) {
            try {
                AlertPollReceiver.schedule(context.getApplicationContext());
            } catch (Exception ignored) {}
        }
    }
}
