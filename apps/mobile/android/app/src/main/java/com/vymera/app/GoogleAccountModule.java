package com.vymera.app;

import android.accounts.Account;
import android.accounts.AccountManager;
import android.app.Activity;
import android.content.Intent;

import com.facebook.react.bridge.ActivityEventListener;
import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.WritableArray;

public class GoogleAccountModule extends ReactContextBaseJavaModule implements ActivityEventListener {
    private static final int REQUEST_CODE = 44121;
    private Promise pending;

    public GoogleAccountModule(ReactApplicationContext reactContext) {
        super(reactContext);
        reactContext.addActivityEventListener(this);
    }

    @Override
    public String getName() {
        return "GoogleAccount";
    }

    @ReactMethod
    public void list(Promise promise) {
        try {
            AccountManager manager = AccountManager.get(getReactApplicationContext());
            Account[] accounts = manager.getAccountsByType("com.google");
            WritableArray names = Arguments.createArray();
            for (Account account : accounts) {
                if (account.name != null && account.name.contains("@")) {
                    names.pushString(account.name);
                }
            }
            promise.resolve(names);
        } catch (Exception e) {
            promise.resolve(Arguments.createArray());
        }
    }

    @ReactMethod
    public void choose(Promise promise) {
        Activity activity = getCurrentActivity();
        if (activity == null) {
            promise.reject("NO_ACTIVITY", "Open backup again and choose the account.");
            return;
        }
        if (pending != null) {
            pending.resolve(null);
        }
        pending = promise;
        Intent intent = AccountManager.newChooseAccountIntent(
                null, null, new String[]{"com.google"}, null, null, null, null);
        activity.startActivityForResult(intent, REQUEST_CODE);
    }

    @Override
    public void onActivityResult(Activity activity, int requestCode, int resultCode, Intent data) {
        if (requestCode != REQUEST_CODE || pending == null) return;
        Promise promise = pending;
        pending = null;
        if (resultCode == Activity.RESULT_OK && data != null) {
            promise.resolve(data.getStringExtra(AccountManager.KEY_ACCOUNT_NAME));
        } else {
            promise.resolve(null);
        }
    }

    @Override
    public void onNewIntent(Intent intent) {}
}
