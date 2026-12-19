package com.virtualcompanion.app;

import android.graphics.Color;
import android.os.Bundle;
import android.webkit.WebSettings;
import androidx.core.view.WindowCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(ZoyaPhoneControlPlugin.class);
        super.onCreate(savedInstanceState);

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
}
