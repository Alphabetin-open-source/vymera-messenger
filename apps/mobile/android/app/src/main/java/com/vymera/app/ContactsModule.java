package com.vymera.app;

import android.Manifest;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.provider.ContactsContract;

import androidx.core.content.ContextCompat;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.WritableArray;
import com.facebook.react.bridge.WritableMap;

/** Reads the device address book so Vymera can show contacts who use the app. */
public class ContactsModule extends ReactContextBaseJavaModule {
    ContactsModule(ReactApplicationContext context) {
        super(context);
    }

    @Override
    public String getName() {
        return "VymeraContacts";
    }

    @ReactMethod
    public void getContacts(Promise promise) {
        if (ContextCompat.checkSelfPermission(getReactApplicationContext(), Manifest.permission.READ_CONTACTS)
                != PackageManager.PERMISSION_GRANTED) {
            promise.reject("denied", "Contacts permission not granted");
            return;
        }
        Cursor cursor = null;
        try {
            cursor = getReactApplicationContext().getContentResolver().query(
                ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                new String[] {
                    ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                    ContactsContract.CommonDataKinds.Phone.NUMBER
                },
                null, null,
                ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " ASC"
            );
            WritableArray out = Arguments.createArray();
            if (cursor != null) {
                int nameIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME);
                int numIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER);
                int n = 0;
                while (cursor.moveToNext() && n < 2000) {
                    WritableMap row = Arguments.createMap();
                    row.putString("name", nameIdx >= 0 ? cursor.getString(nameIdx) : "");
                    row.putString("number", numIdx >= 0 ? cursor.getString(numIdx) : "");
                    out.pushMap(row);
                    n++;
                }
            }
            promise.resolve(out);
        } catch (Exception e) {
            promise.reject("contacts", e.getMessage());
        } finally {
            if (cursor != null) cursor.close();
        }
    }
}
