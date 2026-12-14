package com.vymera.app;

import android.os.Build;
import android.os.Bundle;

import androidx.core.view.WindowCompat;

import com.facebook.react.ReactActivity;
import com.facebook.react.ReactActivityDelegate;
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint;
import com.facebook.react.defaults.DefaultReactActivityDelegate;

import expo.modules.ReactActivityDelegateWrapper;

public class MainActivity extends ReactActivity {
  @Override
  protected void onCreate(Bundle savedInstanceState) {
    // Set the theme to AppTheme BEFORE onCreate to support 
    // coloring the background, status bar, and navigation bar.
    // This is required for expo-splash-screen.
    setTheme(R.style.AppTheme);
    // Keep the app above the system nav buttons and let adjustResize
    // lift the message box onto the keyboard.
    WindowCompat.setDecorFitsSystemWindows(getWindow(), true);
    super.onCreate(null);
    applyLockScreenFlags(getIntent());
  }

  @Override
  public void onNewIntent(android.content.Intent intent) {
    super.onNewIntent(intent);
    setIntent(intent);
    applyLockScreenFlags(intent);
  }

  /** Only ride over the keyguard for incoming-call launches — not chat taps. */
  private void applyLockScreenFlags(android.content.Intent intent) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O_MR1) return;
    boolean incomingCall = intent != null
        && intent.getStringExtra("vymera_incoming_call") != null
        && intent.getStringExtra("vymera_incoming_call").length() > 0;
    setShowWhenLocked(incomingCall);
    setTurnScreenOn(incomingCall);
  }

  /**
   * Returns the name of the main component registered from JavaScript.
   * This is used to schedule rendering of the component.
   */
  @Override
  protected String getMainComponentName() {
    return "main";
  }

  /**
   * Returns the instance of the {@link ReactActivityDelegate}. Here we use a util class {@link
   * DefaultReactActivityDelegate} which allows you to easily enable Fabric and Concurrent React
   * (aka React 18) with two boolean flags.
   */
  @Override
  protected ReactActivityDelegate createReactActivityDelegate() {
    return new ReactActivityDelegateWrapper(this, BuildConfig.IS_NEW_ARCHITECTURE_ENABLED, new DefaultReactActivityDelegate(
        this,
        getMainComponentName(),
        // If you opted-in for the New Architecture, we enable the Fabric Renderer.
        DefaultNewArchitectureEntryPoint.getFabricEnabled()));
  }

  /**
   * When React Navigation has nothing left to pop, background the task
   * instead of finishing MainActivity (which looked like the app "closing"
   * on the system back / gesture button).
   */
  @Override
  public void invokeDefaultOnBackPressed() {
    if (!moveTaskToBack(false)) {
      super.invokeDefaultOnBackPressed();
    }
  }
}
