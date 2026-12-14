# Closed-app push: Firebase credentials the operator must provide

Vymera can queue alerts and poll them while the phone is locked, but **reliable WhatsApp-style delivery when the app is swiped away needs Firebase Cloud Messaging**.

## Current gaps (verified)

- No `google-services.json` in the Android app tree
- `FirebaseInitProvider` is removed in `AndroidManifest.xml` until Firebase is wired
- Server has `firebase-admin` but needs a service account env var
- Expo project `661721ab-821b-4f1f-ac61-ed5571de7bc5` also needs FCM V1 credentials in the Expo dashboard for `ExponentPushToken` delivery on Android

## What to provide

### 1) Android app: `google-services.json`

1. Open [Firebase Console](https://console.firebase.google.com/) → create or select a project
2. Add an Android app with package name **`com.vymera.app`**
3. Download **`google-services.json`**
4. Place it at:

```
mobile/android/app/google-services.json
```

5. Ensure the root Android Gradle plugin applies Google services (usual Expo/RN setup)
6. Re-enable Firebase init in the app (remove the `tools:node="remove"` on `FirebaseInitProvider` in `AndroidManifest.xml` once the file is present)
7. Rebuild the APK

### 2) Server: Firebase Admin service account

1. Firebase Console → Project settings → Service accounts → **Generate new private key**
2. On the API server (`backend/.env`) set **one** of:

```bash
# Preferred: entire JSON as a single line
FIREBASE_SERVICE_ACCOUNT_JSON={"type":"service_account","project_id":"...","private_key":"-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n","client_email":"..."}

# Or path to the JSON file on the server
FIREBASE_SERVICE_ACCOUNT_KEY=backend/secrets/firebase-admin.json
```

3. Restart PM2: `pm2 restart vymera-api`
4. Logs should show `Firebase Admin messaging ready` and `sendPush ... fcm N / M`

### 3) Expo dashboard (for Expo push tokens)

1. [Expo dashboard](https://expo.dev/) → project `vymera` / id `661721ab-821b-4f1f-ac61-ed5571de7bc5`
2. Credentials → Android → upload the **same** FCM V1 service account
3. Without this, `ExponentPushToken[...]` registration can succeed while delivery fails

## After credentials are in place

1. Install the new APK and open the app once while online (registers push token)
2. Profile → Notifications → allow notifications, disable battery optimization, OEM autostart
3. Force-stop / swipe away Vymera, lock the phone, send a message/call from another account
4. Server logs should show non-zero `expo`/`fcm` send counts; phone should ring / notify

## Fallback already in the app

Even without Firebase, the app schedules quiet `AlertPollReceiver` exact alarms (~20s) and an alert queue on the server. That helps on many phones but **cannot match FCM reliability under aggressive OEM Doze**.
