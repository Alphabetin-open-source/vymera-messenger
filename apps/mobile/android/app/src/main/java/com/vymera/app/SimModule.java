package com.vymera.app;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.telephony.SubscriptionInfo;
import android.telephony.SubscriptionManager;
import android.telephony.TelephonyManager;

import androidx.core.app.ActivityCompat;

import com.facebook.react.bridge.ActivityEventListener;
import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.WritableArray;
import com.facebook.react.bridge.WritableMap;
import com.google.android.gms.auth.api.identity.GetPhoneNumberHintIntentRequest;
import com.google.android.gms.auth.api.identity.Identity;

import java.util.HashSet;
import java.util.List;
import java.util.Set;

public class SimModule extends ReactContextBaseJavaModule implements ActivityEventListener {
    private static final int HINT_REQUEST = 7741;
    private final ReactApplicationContext reactContext;
    private Promise hintPromise;

    public SimModule(ReactApplicationContext reactContext) {
        super(reactContext);
        this.reactContext = reactContext;
        reactContext.addActivityEventListener(this);
    }

    @Override
    public String getName() {
        return "SimModule";
    }

    private String clean(String value) {
        return value == null ? "" : value.trim();
    }

    private boolean cardInSlot(TelephonyManager tm, int slot) {
        if (tm == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false;
        try {
            int state = tm.getSimState(slot);
            return state == TelephonyManager.SIM_STATE_READY
                    || state == TelephonyManager.SIM_STATE_PIN_REQUIRED
                    || state == TelephonyManager.SIM_STATE_PUK_REQUIRED
                    || state == TelephonyManager.SIM_STATE_NETWORK_LOCKED;
        } catch (Exception e) {
            return false;
        }
    }

    private boolean anySimPresent(TelephonyManager tm) {
        if (cardInSlot(tm, 0) || cardInSlot(tm, 1)) return true;
        if (tm == null) return false;
        int state = tm.getSimState();
        return state == TelephonyManager.SIM_STATE_READY
                || state == TelephonyManager.SIM_STATE_PIN_REQUIRED
                || state == TelephonyManager.SIM_STATE_PUK_REQUIRED
                || state == TelephonyManager.SIM_STATE_NETWORK_LOCKED;
    }

    private String lineForSubscription(int subscriptionId) {
        try {
            TelephonyManager tm = (TelephonyManager) reactContext.getSystemService(Context.TELEPHONY_SERVICE);
            if (tm == null) return "";
            TelephonyManager specific = tm.createForSubscriptionId(subscriptionId);
            return clean(specific.getLine1Number());
        } catch (Exception e) {
            return "";
        }
    }

    private String numberFor(SubscriptionManager sm, SubscriptionInfo info) {
        String n = clean(info.getNumber());
        if (n.length() == 0) n = lineForSubscription(info.getSubscriptionId());
        if (n.length() == 0 && Build.VERSION.SDK_INT >= 33) {
            try {
                n = clean(sm.getPhoneNumber(info.getSubscriptionId()));
            } catch (Exception ignored) {}
        }
        return n;
    }

    private void putSlot(WritableArray slots, WritableArray numbers, Set<Integer> seen, SubscriptionInfo info, SubscriptionManager sm) {
        if (info == null || !seen.add(info.getSubscriptionId())) return;
        String n = numberFor(sm, info);
        WritableMap slot = Arguments.createMap();
        slot.putInt("slot", info.getSimSlotIndex() + 1);
        CharSequence carrier = info.getCarrierName();
        slot.putString("carrier", carrier == null ? "" : carrier.toString());
        slot.putString("number", n);
        slots.pushMap(slot);
        if (n.length() > 0) numbers.pushString(n);
    }

    @ReactMethod
    public void getSimInfo(Promise promise) {
        try {
            WritableMap map = Arguments.createMap();
            WritableArray numbers = Arguments.createArray();
            WritableArray slots = Arguments.createArray();
            TelephonyManager tm = (TelephonyManager) reactContext.getSystemService(Context.TELEPHONY_SERVICE);
            boolean present = anySimPresent(tm);
            boolean canRead = ActivityCompat.checkSelfPermission(reactContext, Manifest.permission.READ_PHONE_STATE) == PackageManager.PERMISSION_GRANTED
                    || ActivityCompat.checkSelfPermission(reactContext, Manifest.permission.READ_PHONE_NUMBERS) == PackageManager.PERMISSION_GRANTED;
            if (canRead) {
                SubscriptionManager sm = SubscriptionManager.from(reactContext);
                Set<Integer> seen = new HashSet<>();
                for (int slot = 0; slot < 2; slot++) {
                    try {
                        putSlot(slots, numbers, seen, sm.getActiveSubscriptionInfoForSimSlotIndex(slot), sm);
                    } catch (Exception ignored) {}
                }
                List<SubscriptionInfo> list = sm.getActiveSubscriptionInfoList();
                if (list != null) {
                    for (SubscriptionInfo info : list) {
                        putSlot(slots, numbers, seen, info, sm);
                    }
                }
                if (slots.size() > 0) present = true;
                if (numbers.size() == 0 && tm != null) {
                    String line = clean(tm.getLine1Number());
                    if (line.length() > 0) numbers.pushString(line);
                }
            }
            map.putBoolean("present", present);
            map.putArray("numbers", numbers);
            map.putArray("slots", slots);
            promise.resolve(map);
        } catch (Exception e) {
            promise.reject("SIM_ERROR", e.getMessage());
        }
    }

    @ReactMethod
    public void requestPhoneHint(Promise promise) {
        Activity activity = getCurrentActivity();
        if (activity == null) {
            promise.resolve(null);
            return;
        }
        if (hintPromise != null) {
            hintPromise.resolve(null);
            hintPromise = null;
        }
        hintPromise = promise;
        try {
            GetPhoneNumberHintIntentRequest request = GetPhoneNumberHintIntentRequest.builder().build();
            Identity.getSignInClient(activity)
                    .getPhoneNumberHintIntent(request)
                    .addOnSuccessListener(pending -> {
                        try {
                            activity.startIntentSenderForResult(pending.getIntentSender(), HINT_REQUEST, null, 0, 0, 0);
                        } catch (Exception e) {
                            if (hintPromise != null) {
                                hintPromise.resolve(null);
                                hintPromise = null;
                            }
                        }
                    })
                    .addOnFailureListener(e -> {
                        if (hintPromise != null) {
                            hintPromise.resolve(null);
                            hintPromise = null;
                        }
                    });
        } catch (Exception e) {
            hintPromise = null;
            promise.resolve(null);
        }
    }

    @Override
    public void onActivityResult(Activity activity, int requestCode, int resultCode, Intent data) {
        if (requestCode != HINT_REQUEST || hintPromise == null) return;
        Promise promise = hintPromise;
        hintPromise = null;
        if (resultCode != Activity.RESULT_OK || data == null) {
            promise.resolve(null);
            return;
        }
        try {
            promise.resolve(Identity.getSignInClient(activity).getPhoneNumberFromIntent(data));
        } catch (Exception e) {
            promise.resolve(null);
        }
    }

    @Override
    public void onNewIntent(Intent intent) {}
}
