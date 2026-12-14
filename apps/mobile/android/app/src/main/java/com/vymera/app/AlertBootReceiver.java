package com.vymera.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** After reboot, bring the alert listener back so calls still ring. */
public class AlertBootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        Context app = context.getApplicationContext();
        try {
            Intent go = new Intent(app, VymeraConnectionService.class);
            go.setAction(VymeraConnectionService.ACTION_HIDDEN);
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
                app.startForegroundService(go);
            } else {
                app.startService(go);
            }
        } catch (Exception ignored) {
            try { AlertPollReceiver.schedule(app); } catch (Exception ignored2) {}
        }
    }
}
