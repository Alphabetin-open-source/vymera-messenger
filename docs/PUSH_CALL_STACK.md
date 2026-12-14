# Vymera push & call technology stack

Aligned with production messaging apps (WhatsApp-style).

## Push delivery
- **FCM HTTP v1** via Firebase Admin SDK (`messaging.sendEachForMulticast`).
- Expo Push API for `ExponentPushToken…` devices (also maps to FCM under the hood).
- **Incoming call** → Android / Expo priority **high**, data-focused, short TTL (~3 min).
- **Normal message** → Android priority **normal** / Expo **default**, notification + data, channel `vymera-sys-msg-v4`.

## Android handling
- Locked / background ring → **NotificationCompat.CallStyle** + **Full-Screen Intent** (`SystemNotifs` / `WakeScreenModule` / `VymeraConnectionService`).
- Channels: call = `vymera-sys-call-v1` (ringtone, PUBLIC, bypass DND); messages = `vymera-sys-msg-v4` (PUBLIC lock screen).
- **Answer** → `CallAnswerActivity` (native, show-when-locked) → `MainActivity` IncomingCall.
- **Decline** → `CallActionReceiver` PendingIntent → REST reject.
- App open + unlocked → **WebSocket** `incoming-call` → React `IncomingCall` / `CallListener` (no duplicate FSI shade).
- Active call → **VymeraCallService** foreground service (microphone) + WebRTC (`react-native-webrtc` / InCallManager).

## Fallback
- Quiet `AlertPollReceiver` + `VymeraConnectionService` poll `/users/alerts` if push was delayed (Doze / OEM).
