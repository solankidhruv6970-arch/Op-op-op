package com.virtualcompanion.app;

import android.graphics.Color;
import android.media.AudioManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.webkit.WebSettings;
import androidx.core.view.WindowCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private final Handler audioRouteHandler = new Handler(Looper.getMainLooper());
    private boolean audioRouteWatching = false;

    // When the WebView opens the microphone (echoCancellation), Android switches to
    // MODE_IN_COMMUNICATION: sound then goes to the call earpiece and follows the CALL volume.
    // Switch back to MODE_NORMAL so Suhani plays on the loudspeaker with the MEDIA volume slider.
    private final Runnable audioRouteFixer = new Runnable() {
        @Override
        public void run() {
            forceMediaAudioRoute();
            if (audioRouteWatching) {
                audioRouteHandler.postDelayed(this, 400);
            }
        }
    };

    private void forceMediaAudioRoute() {
        try {
            AudioManager am = (AudioManager) getSystemService(AUDIO_SERVICE);
            if (am == null) return;
            // Leave real phone calls / ringtones alone
            if (am.getMode() == AudioManager.MODE_IN_COMMUNICATION) {
                am.setMode(AudioManager.MODE_NORMAL);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    am.clearCommunicationDevice();
                }
                am.setSpeakerphoneOn(false);
            }
        } catch (Exception ignored) {
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(ZoyaPhoneControlPlugin.class);
        registerPlugin(ContactCallPlugin.class);
        registerPlugin(ZoyaExtrasPlugin.class);
        super.onCreate(savedInstanceState);

        // Volume buttons always control the MEDIA slider while the app is open
        setVolumeControlStream(AudioManager.STREAM_MUSIC);

        int bgDark = Color.parseColor("#0A0C10");
        getWindow().setStatusBarColor(bgDark);
        getWindow().setNavigationBarColor(bgDark);
        WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView())
            .setAppearanceLightStatusBars(false);

        if (getBridge() != null && getBridge().getWebView() != null) {
            WebSettings settings = getBridge().getWebView().getSettings();
            settings.setDomStorageEnabled(true);
            settings.setDatabaseEnabled(true);
            settings.setJavaScriptCanOpenWindowsAutomatically(true);
            settings.setMediaPlaybackRequiresUserGesture(false);
            getBridge().getWebView().setBackgroundColor(bgDark);
        }
    }

    // Once: ask for "no battery restriction" and "show over other apps" so the wake word keeps working in background
    private void askBackgroundAccessOnce() {
        try {
            android.content.SharedPreferences prefs = getSharedPreferences("suhani_app_prefs", MODE_PRIVATE);
            if (prefs.getBoolean("bg_access_asked", false)) return;
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return;
            android.os.PowerManager pm = (android.os.PowerManager) getSystemService(POWER_SERVICE);
            boolean battery = pm == null || pm.isIgnoringBatteryOptimizations(getPackageName());
            boolean overlay = android.provider.Settings.canDrawOverlays(this);
            if (battery && overlay) return;
            prefs.edit().putBoolean("bg_access_asked", true).apply();
            android.content.Intent intent;
            if (!battery) {
                intent = new android.content.Intent(
                    android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                    android.net.Uri.parse("package:" + getPackageName()));
            } else {
                intent = new android.content.Intent(
                    android.provider.Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    android.net.Uri.parse("package:" + getPackageName()));
            }
            startActivity(intent);
        } catch (Exception ignored) {
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        askRuntimePermissions();
        audioRouteHandler.postDelayed(new Runnable() {
            @Override
            public void run() {
                askBackgroundAccessOnce();
            }
        }, 2500);
        if (!audioRouteWatching) {
            audioRouteWatching = true;
            audioRouteHandler.post(audioRouteFixer);
        }
    }

    // Capacitor pauses the WebView when the app goes to background, which kills the live voice session.
    // Resume it right away so Suhani keeps listening and acting while other apps are open.
    private void keepWebViewAlive() {
        try {
            if (getBridge() != null && getBridge().getWebView() != null) {
                final android.webkit.WebView wv = getBridge().getWebView();
                wv.onResume();
                wv.resumeTimers();
            }
        } catch (Exception ignored) {
        }
    }

    @Override
    public void onPause() {
        audioRouteWatching = false;
        audioRouteHandler.removeCallbacks(audioRouteFixer);
        super.onPause();
        keepWebViewAlive();
        audioRouteHandler.postDelayed(new Runnable() {
            @Override
            public void run() {
                keepWebViewAlive();
            }
        }, 300);
    }

    @Override
    public void onStop() {
        super.onStop();
        keepWebViewAlive();
        audioRouteHandler.postDelayed(new Runnable() {
            @Override
            public void run() {
                keepWebViewAlive();
            }
        }, 300);
    }

    // Shows the normal Android "Allow" popups for everything the assistant needs, one after another
    private void askRuntimePermissions() {
        try {
            java.util.ArrayList<String> missing = new java.util.ArrayList<>();
            String[] wanted = new String[] {
                android.Manifest.permission.RECORD_AUDIO,
                android.Manifest.permission.READ_CONTACTS,
                android.Manifest.permission.CALL_PHONE,
                android.Manifest.permission.CAMERA
            };
            for (String perm : wanted) {
                if (androidx.core.content.ContextCompat.checkSelfPermission(this, perm)
                    != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                    missing.add(perm);
                }
            }
            if (Build.VERSION.SDK_INT >= 33
                && androidx.core.content.ContextCompat.checkSelfPermission(this, "android.permission.POST_NOTIFICATIONS")
                    != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                missing.add("android.permission.POST_NOTIFICATIONS");
            }
            if (!missing.isEmpty()) {
                androidx.core.app.ActivityCompat.requestPermissions(this, missing.toArray(new String[0]), 7201);
            }
        } catch (Exception ignored) {
        }
    }
}
