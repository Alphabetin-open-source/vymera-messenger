package com.vymera.app;

import android.app.Application;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Build;
import android.content.res.Configuration;
import androidx.annotation.NonNull;

import com.facebook.react.PackageList;
import com.facebook.react.ReactApplication;
import com.facebook.react.ReactHost;
import com.facebook.react.ReactNativeHost;
import com.facebook.react.ReactPackage;
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint;
import com.facebook.react.defaults.DefaultReactNativeHost;
import com.facebook.react.soloader.OpenSourceMergedSoMapping;
import com.facebook.soloader.SoLoader;

import expo.modules.ApplicationLifecycleDispatcher;
import expo.modules.ReactNativeHostWrapper;

import java.util.List;

public class MainApplication extends Application implements ReactApplication {

  private final ReactNativeHost mReactNativeHost =
    new ReactNativeHostWrapper(this, new DefaultReactNativeHost(this) {
      @Override
      public boolean getUseDeveloperSupport() {
        return BuildConfig.DEBUG;
      }

      @Override
      protected List<ReactPackage> getPackages() {
        List<ReactPackage> packages = new PackageList(this).getPackages();
        packages.add(new WakeScreenPackage());
        return packages;
      }

      @Override
      protected String getJSMainModuleName() {
        return ".expo/.virtual-metro-entry";
      }

      @Override
      protected boolean isNewArchEnabled() {
        return BuildConfig.IS_NEW_ARCHITECTURE_ENABLED;
      }
  });

  @Override
  public ReactNativeHost getReactNativeHost() {
    return mReactNativeHost;
  }

  @Override
  public ReactHost getReactHost() {
    return ReactNativeHostWrapper.createReactHost(getApplicationContext(), mReactNativeHost);
  }

  @Override
  public void onCreate() {
    super.onCreate();
    try {
      SystemNotifs.ensureMessageChannel(this, true);
      SystemNotifs.ensureCallChannel(this);
    } catch (Exception ignored) {}
    // The alert process only polls for notifications. Starting React Native
    // here crashes that process when the main app is swiped away.
    if (android.os.Build.VERSION.SDK_INT >= 28) {
      String name = getProcessName();
      if (name != null && name.endsWith(":alerts")) return;
    }
    try {
      SoLoader.init(this, OpenSourceMergedSoMapping.INSTANCE);
    } catch (Exception e) {
      SoLoader.init(this, false);
    }
    if (BuildConfig.IS_NEW_ARCHITECTURE_ENABLED) {
      DefaultNewArchitectureEntryPoint.load();
    }
    ApplicationLifecycleDispatcher.onApplicationCreate(this);
    // SCREEN_OFF is not delivered to manifest receivers on Android 8+.
    // A single power press during a ring must silence it.
    try {
      IntentFilter filter = new IntentFilter(Intent.ACTION_SCREEN_OFF);
      BroadcastReceiver silence = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
          if (intent == null || !Intent.ACTION_SCREEN_OFF.equals(intent.getAction())) return;
          WakeScreenModule.onPowerSilence(context.getApplicationContext());
          try {
            Intent go = new Intent(context.getApplicationContext(), VymeraConnectionService.class);
            go.setAction(VymeraConnectionService.ACTION_HIDDEN);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
              context.getApplicationContext().startForegroundService(go);
            } else {
              context.getApplicationContext().startService(go);
            }
          } catch (Exception ignored) {
            try { AlertPollReceiver.schedule(context.getApplicationContext()); } catch (Exception ignored2) {}
          }
        }
      };
      if (Build.VERSION.SDK_INT >= 33) {
        registerReceiver(silence, filter, Context.RECEIVER_NOT_EXPORTED);
      } else {
        registerReceiver(silence, filter);
      }
    } catch (Exception ignored) {}
  }

  @Override
  public void onConfigurationChanged(@NonNull Configuration newConfig) {
    super.onConfigurationChanged(newConfig);
    ApplicationLifecycleDispatcher.onConfigurationChanged(this, newConfig);
  }
}
