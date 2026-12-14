package com.vymera.app;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.VibrationEffect;
import android.os.Vibrator;

/**
 * Incoming-call ring we can stop the moment the power button turns
 * the screen off (WhatsApp silent-on-power). Notification-channel
 * sound ignores that button, so the ring lives here.
 */
public final class RingPlayer {
    private static Ringtone ringtone;
    private static Vibrator vibrator;
    private static boolean playing;

    private RingPlayer() {}

    public static boolean isPlaying() {
        return playing;
    }

    public static void start(Context ctx) {
        stop();
        if (ctx == null) return;
        try {
            AudioManager am = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
            int mode = am == null ? AudioManager.RINGER_MODE_NORMAL : am.getRingerMode();
            if (mode == AudioManager.RINGER_MODE_NORMAL) {
                Uri uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
                ringtone = RingtoneManager.getRingtone(ctx.getApplicationContext(), uri);
                if (ringtone != null) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                        ringtone.setAudioAttributes(new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                            .build());
                    }
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                        ringtone.setLooping(true);
                    }
                    ringtone.play();
                }
            }
            if (mode != AudioManager.RINGER_MODE_SILENT) {
                vibrator = (Vibrator) ctx.getSystemService(Context.VIBRATOR_SERVICE);
                if (vibrator != null) {
                    long[] pattern = new long[]{0, 800, 400, 800};
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        vibrator.vibrate(VibrationEffect.createWaveform(pattern, 0));
                    } else {
                        vibrator.vibrate(pattern, 0);
                    }
                }
            }
            playing = true;
        } catch (Exception ignored) {
            playing = false;
        }
    }

    public static void stop() {
        playing = false;
        try {
            if (ringtone != null) {
                if (ringtone.isPlaying()) ringtone.stop();
                ringtone = null;
            }
        } catch (Exception ignored) {}
        try {
            if (vibrator != null) vibrator.cancel();
        } catch (Exception ignored) {}
        vibrator = null;
    }
}
