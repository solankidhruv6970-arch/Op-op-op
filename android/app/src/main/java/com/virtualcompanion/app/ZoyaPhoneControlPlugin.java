package com.virtualcompanion.app;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.media.projection.MediaProjectionManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.activity.result.ActivityResult;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

@CapacitorPlugin(name = "ZoyaPhoneControl")
public class ZoyaPhoneControlPlugin extends Plugin {

    private static final Map<String, String> APP_PACKAGES = new HashMap<>();
    static {
        APP_PACKAGES.put("whatsapp", "com.whatsapp");
        APP_PACKAGES.put("youtube", "com.google.android.youtube");
        APP_PACKAGES.put("chrome", "com.android.chrome");
        APP_PACKAGES.put("spotify", "com.spotify.music");
        APP_PACKAGES.put("instagram", "com.instagram.android");
        APP_PACKAGES.put("gmail", "com.google.android.gm");
        APP_PACKAGES.put("maps", "com.google.android.apps.maps");
        APP_PACKAGES.put("google maps", "com.google.android.apps.maps");
        APP_PACKAGES.put("camera", "com.android.camera");
        APP_PACKAGES.put("settings", "com.android.settings");
        APP_PACKAGES.put("messages", "com.google.android.apps.messaging");
        APP_PACKAGES.put("phone", "com.google.android.dialer");
    }

    @PluginMethod
    public void getServiceStatus(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("platform", "android");
        ret.put("accessibilityEnabled", ZoyaAccessibilityService.isServiceEnabled());
        ret.put("screenCaptureReady", ZoyaScreenCaptureService.isProjectionReady());
        ret.put(
            "hasCameraPermission",
            ContextCompat.checkSelfPermission(getContext(), Manifest.permission.CAMERA)
                == PackageManager.PERMISSION_GRANTED
        );
        ret.put(
            "hasMicPermission",
            ContextCompat.checkSelfPermission(getContext(), Manifest.permission.RECORD_AUDIO)
                == PackageManager.PERMISSION_GRANTED
        );
        ret.put(
            "notificationAccessEnabled",
            SuhaniNotificationListenerService.isNotificationAccessEnabled(getContext())
        );
        call.resolve(ret);
    }

    @PluginMethod
    public void openAccessibilitySettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        JSObject ret = new JSObject();
        ret.put("opened", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestScreenCapture(PluginCall call) {
        MediaProjectionManager manager =
            (MediaProjectionManager) getContext().getSystemService(Context.MEDIA_PROJECTION_SERVICE);
        if (manager == null) {
            call.reject("MediaProjectionManager not available");
            return;
        }
        Intent captureIntent = manager.createScreenCaptureIntent();
        startActivityForResult(call, captureIntent, "handleScreenCaptureResult");
    }

    @ActivityCallback
    private void handleScreenCaptureResult(PluginCall call, ActivityResult result) {
        if (result.getResultCode() == Activity.RESULT_OK && result.getData() != null) {
            Intent serviceIntent = new Intent(getContext(), ZoyaScreenCaptureService.class);
            serviceIntent.putExtra(ZoyaScreenCaptureService.EXTRA_RESULT_CODE, result.getResultCode());
            serviceIntent.putExtra(ZoyaScreenCaptureService.EXTRA_DATA_INTENT, result.getData());

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                getContext().startForegroundService(serviceIntent);
            } else {
                getContext().startService(serviceIntent);
            }

            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
        } else {
            call.reject("Screen capture permission denied by user");
        }
    }

    @PluginMethod
    public void captureScreen(PluginCall call) {
        ZoyaScreenCaptureService service = ZoyaScreenCaptureService.getInstance();
        if (service == null || !ZoyaScreenCaptureService.isProjectionReady()) {
            call.reject("Screen capture is not active. Call requestScreenCapture first.");
            return;
        }
        service.captureFrame((success, base64Jpeg, width, height, error) -> {
            if (!success) {
                call.reject(error != null ? error : "Failed to capture screen");
                return;
            }
            JSObject ret = new JSObject();
            ret.put("base64", base64Jpeg);
            ret.put("mimeType", "image/jpeg");
            ret.put("width", width);
            ret.put("height", height);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void tap(PluginCall call) {
        ZoyaAccessibilityService service = ZoyaAccessibilityService.getInstance();
        if (service == null) {
            call.reject("Accessibility service is not enabled");
            return;
        }
        float x = call.getFloat("x", 540f);
        float y = call.getFloat("y", 960f);
        service.performTap(x, y, (success, message) -> {
            if (success) {
                JSObject ret = new JSObject();
                ret.put("success", true);
                ret.put("message", message);
                call.resolve(ret);
            } else {
                call.reject(message);
            }
        });
    }

    @PluginMethod
    public void typeText(PluginCall call) {
        ZoyaAccessibilityService service = ZoyaAccessibilityService.getInstance();
        if (service == null) {
            call.reject("Accessibility service is not enabled");
            return;
        }
        String text = call.getString("text", "");
        service.performTypeText(text, (success, message) -> {
            if (success) {
                JSObject ret = new JSObject();
                ret.put("success", true);
                ret.put("message", message);
                call.resolve(ret);
            } else {
                call.reject(message);
            }
        });
    }

    @PluginMethod
    public void scroll(PluginCall call) {
        ZoyaAccessibilityService service = ZoyaAccessibilityService.getInstance();
        if (service == null) {
            call.reject("Accessibility service is not enabled");
            return;
        }
        String direction = call.getString("direction", "down");
        service.performScroll(direction, (success, message) -> {
            if (success) {
                JSObject ret = new JSObject();
                ret.put("success", true);
                ret.put("message", message);
                call.resolve(ret);
            } else {
                call.reject(message);
            }
        });
    }

    @PluginMethod
    public void swipe(PluginCall call) {
        ZoyaAccessibilityService service = ZoyaAccessibilityService.getInstance();
        if (service == null) {
            call.reject("Accessibility service is not enabled");
            return;
        }
        float startX = call.getFloat("startX", 540f);
        float startY = call.getFloat("startY", 1300f);
        float endX = call.getFloat("endX", 540f);
        float endY = call.getFloat("endY", 500f);
        long durationMs = call.getInt("durationMs", 320);
        service.performSwipe(startX, startY, endX, endY, durationMs, (success, message) -> {
            if (success) {
                JSObject ret = new JSObject();
                ret.put("success", true);
                ret.put("message", message);
                call.resolve(ret);
            } else {
                call.reject(message);
            }
        });
    }

    @PluginMethod
    public void switchApp(PluginCall call) {
        String rawName = call.getString("appName", "").trim();
        if (rawName.isEmpty()) {
            call.reject("appName is required");
            return;
        }

        if ("settings".equalsIgnoreCase(rawName)) {
            Intent settingsIntent = new Intent(Settings.ACTION_SETTINGS);
            settingsIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(settingsIntent);
            JSObject ret = new JSObject();
            ret.put("success", true);
            ret.put("packageName", "com.android.settings");
            call.resolve(ret);
            return;
        }

        String packageName = APP_PACKAGES.getOrDefault(rawName.toLowerCase(), rawName);
        PackageManager pm = getContext().getPackageManager();
        Intent launchIntent = pm.getLaunchIntentForPackage(packageName);
        if (launchIntent == null) {
            call.reject("App not installed or package not found: " + packageName);
            return;
        }
        launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(launchIntent);

        JSObject ret = new JSObject();
        ret.put("success", true);
        ret.put("packageName", packageName);
        call.resolve(ret);
    }

    @PluginMethod
    public void sendMessage(PluginCall call) {
        String app = call.getString("app", "whatsapp").trim().toLowerCase();
        String recipient = call.getString("recipient", "").trim();
        String message = call.getString("message", "").trim();

        if (message.isEmpty()) {
            call.reject("Message text is required");
            return;
        }

        try {
            if ("sms".equals(app) || "messages".equals(app)) {
                Intent smsIntent = new Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + Uri.encode(recipient)));
                smsIntent.putExtra("sms_body", message);
                smsIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(smsIntent);
            } else {
                String digits = recipient.replaceAll("[^0-9]", "");
                String url = digits.isEmpty()
                    ? "https://wa.me/?text=" + Uri.encode(message)
                    : "https://wa.me/" + digits + "?text=" + Uri.encode(message);
                Intent waIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                waIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(waIntent);
            }

            JSObject ret = new JSObject();
            ret.put("success", true);
            ret.put("app", app);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed to launch messaging app: " + e.getMessage());
        }
    }

    private SharedPreferences getAppPrefs() {
        Context ctx = getContext();
        Context appCtx = ctx != null ? ctx.getApplicationContext() : null;
        return (appCtx != null ? appCtx : ctx).getSharedPreferences("suhani_app_prefs", Context.MODE_PRIVATE);
    }

    @PluginMethod
    public void saveAppConfig(PluginCall call) {
        try {
            String configJson = call.getString("configJson", "");
            String explicitApiKey = call.getString("apiKey", "");
            String explicitServerUrl = call.getString("serverUrl", "");
            boolean clearApiKey = Boolean.TRUE.equals(call.getBoolean("clearApiKey", false));
            boolean clearServerUrl = Boolean.TRUE.equals(call.getBoolean("clearServerUrl", false));

            SharedPreferences prefs = getAppPrefs();
            String existingApiKey = prefs.getString("gemini_api_key", "");
            if (existingApiKey == null) existingApiKey = "";
            String existingServerUrl = prefs.getString("server_url", "");
            if (existingServerUrl == null) existingServerUrl = "";

            String incomingApiKey = explicitApiKey != null ? explicitApiKey.trim() : "";
            String incomingServerUrl = explicitServerUrl != null ? explicitServerUrl.trim() : "";

            org.json.JSONObject jsonObj = null;
            if (configJson != null && !configJson.trim().isEmpty()) {
                try {
                    jsonObj = new org.json.JSONObject(configJson);
                    if (incomingApiKey.isEmpty()) {
                        incomingApiKey = jsonObj.optString("apiKey", "").trim();
                    }
                    if (incomingServerUrl.isEmpty()) {
                        incomingServerUrl = jsonObj.optString("serverUrl", "").trim();
                    }
                } catch (Exception ignored) {}
            }

            SharedPreferences.Editor editor = prefs.edit();
            String finalApiKey;
            if (clearApiKey) {
                finalApiKey = "";
                editor.remove("gemini_api_key");
            } else if (!incomingApiKey.isEmpty()) {
                finalApiKey = incomingApiKey;
                editor.putString("gemini_api_key", finalApiKey);
            } else {
                finalApiKey = existingApiKey;
            }

            String finalServerUrl;
            if (clearServerUrl) {
                finalServerUrl = "";
                editor.remove("server_url");
            } else if (!incomingServerUrl.isEmpty()) {
                finalServerUrl = incomingServerUrl;
                editor.putString("server_url", finalServerUrl);
            } else {
                finalServerUrl = existingServerUrl;
            }

            String jsonToStore = configJson != null ? configJson : "";
            if (jsonObj != null) {
                if (clearApiKey) {
                    jsonObj.remove("apiKey");
                } else if (!finalApiKey.isEmpty()) {
                    jsonObj.put("apiKey", finalApiKey);
                }
                if (clearServerUrl) {
                    jsonObj.remove("serverUrl");
                } else if (!finalServerUrl.isEmpty()) {
                    jsonObj.put("serverUrl", finalServerUrl);
                }
                jsonToStore = jsonObj.toString();
            }

            editor.putString("app_config_json", jsonToStore);
            boolean committed = editor.commit();

            String verifiedApiKey = prefs.getString("gemini_api_key", "");
            boolean hasApiKey = verifiedApiKey != null && !verifiedApiKey.trim().isEmpty();
            String verifiedServerUrl = prefs.getString("server_url", "");
            boolean hasServerUrl = verifiedServerUrl != null && !verifiedServerUrl.trim().isEmpty();

            JSObject ret = new JSObject();
            ret.put("saved", committed);
            ret.put("hasApiKey", hasApiKey);
            ret.put("hasServerUrl", hasServerUrl);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed to save app config: " + e.getMessage());
        }
    }

    @Override
    public void load() {
        super.load();
        SuhaniWakeWordService.setWakeWordListener((transcript, timestamp) -> {
            JSObject data = new JSObject();
            data.put("transcript", transcript);
            data.put("timestamp", timestamp);
            notifyListeners("wakeWordDetected", data, true);
        });
        SuhaniNotificationListenerService.setCallback(item -> {
            JSObject data = new JSObject();
            data.put("id", item.id);
            data.put("packageName", item.packageName);
            data.put("title", item.title);
            data.put("text", item.text);
            data.put("timestamp", item.timestamp);
            notifyListeners("notificationReceived", data, true);
        });
    }

    @PluginMethod
    public void loadAppConfig(PluginCall call) {
        try {
            SharedPreferences prefs = getAppPrefs();
            String configJson = prefs.getString("app_config_json", "");
            String apiKey = prefs.getString("gemini_api_key", "");
            String serverUrl = prefs.getString("server_url", "");

            if (configJson == null) configJson = "";
            if (apiKey == null) apiKey = "";
            if (serverUrl == null) serverUrl = "";

            // Self-heal backup keys from app_config_json for upgrades from older APKs
            if (!configJson.trim().isEmpty()) {
                try {
                    org.json.JSONObject jsonObj = new org.json.JSONObject(configJson);
                    String jsonKey = jsonObj.optString("apiKey", "").trim();
                    String jsonServer = jsonObj.optString("serverUrl", "").trim();
                    boolean needsBackfill = false;
                    SharedPreferences.Editor editor = prefs.edit();

                    if (apiKey.trim().isEmpty() && !jsonKey.isEmpty()) {
                        apiKey = jsonKey;
                        editor.putString("gemini_api_key", apiKey);
                        needsBackfill = true;
                    } else if (!apiKey.trim().isEmpty() && jsonKey.isEmpty()) {
                        jsonObj.put("apiKey", apiKey.trim());
                        configJson = jsonObj.toString();
                    }

                    if (serverUrl.trim().isEmpty() && !jsonServer.isEmpty()) {
                        serverUrl = jsonServer;
                        editor.putString("server_url", serverUrl);
                        needsBackfill = true;
                    } else if (!serverUrl.trim().isEmpty() && jsonServer.isEmpty()) {
                        jsonObj.put("serverUrl", serverUrl.trim());
                        configJson = jsonObj.toString();
                    }

                    if (needsBackfill) {
                        editor.putString("app_config_json", configJson);
                        editor.commit();
                    }
                } catch (Exception ignored) {}
            }

            JSObject ret = new JSObject();
            ret.put("configJson", configJson);
            ret.put("apiKey", apiKey.trim());
            ret.put("serverUrl", serverUrl.trim());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed to load app config: " + e.getMessage());
        }
    }

    @PluginMethod
    public void saveApiKey(PluginCall call) {
        try {
            String apiKey = call.getString("apiKey", "");
            boolean clear = Boolean.TRUE.equals(call.getBoolean("clear", false));
            SharedPreferences prefs = getAppPrefs();
            SharedPreferences.Editor editor = prefs.edit();
            String cleaned = apiKey != null ? apiKey.trim() : "";

            if (clear) {
                editor.remove("gemini_api_key");
            } else if (!cleaned.isEmpty()) {
                editor.putString("gemini_api_key", cleaned);
            }
            boolean committed = editor.commit();
            String stored = prefs.getString("gemini_api_key", "");
            JSObject ret = new JSObject();
            ret.put("saved", committed);
            ret.put("hasApiKey", stored != null && !stored.trim().isEmpty());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed to save API key: " + e.getMessage());
        }
    }

    @PluginMethod
    public void loadApiKey(PluginCall call) {
        try {
            SharedPreferences prefs = getAppPrefs();
            String apiKey = prefs.getString("gemini_api_key", "");
            JSObject ret = new JSObject();
            ret.put("apiKey", apiKey != null ? apiKey.trim() : "");
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed to load API key: " + e.getMessage());
        }
    }

    @PluginMethod
    public void startWakeWord(PluginCall call) {
        try {
            if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.RECORD_AUDIO)
                != PackageManager.PERMISSION_GRANTED) {
                call.reject("Microphone permission is required for Wake Word");
                return;
            }
            Intent serviceIntent = new Intent(getContext(), SuhaniWakeWordService.class);
            serviceIntent.setAction(SuhaniWakeWordService.ACTION_START);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                getContext().startForegroundService(serviceIntent);
            } else {
                getContext().startService(serviceIntent);
            }
            JSObject ret = new JSObject();
            ret.put("started", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed to start wake word service: " + e.getMessage());
        }
    }

    @PluginMethod
    public void stopWakeWord(PluginCall call) {
        try {
            Intent serviceIntent = new Intent(getContext(), SuhaniWakeWordService.class);
            serviceIntent.setAction(SuhaniWakeWordService.ACTION_STOP);
            getContext().startService(serviceIntent);
        } catch (Exception ignored) {
            try {
                getContext().stopService(new Intent(getContext(), SuhaniWakeWordService.class));
            } catch (Exception ignored2) {}
        }
        JSObject ret = new JSObject();
        ret.put("stopped", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void pauseWakeWord(PluginCall call) {
        try {
            if (SuhaniWakeWordService.isServiceRunning()) {
                Intent serviceIntent = new Intent(getContext(), SuhaniWakeWordService.class);
                serviceIntent.setAction(SuhaniWakeWordService.ACTION_PAUSE);
                getContext().startService(serviceIntent);
            }
        } catch (Exception ignored) {}
        JSObject ret = new JSObject();
        ret.put("paused", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void resumeWakeWord(PluginCall call) {
        try {
            if (SuhaniWakeWordService.isServiceRunning()) {
                Intent serviceIntent = new Intent(getContext(), SuhaniWakeWordService.class);
                serviceIntent.setAction(SuhaniWakeWordService.ACTION_RESUME);
                getContext().startService(serviceIntent);
            }
        } catch (Exception ignored) {}
        JSObject ret = new JSObject();
        ret.put("resumed", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void getWakeWordStatus(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("running", SuhaniWakeWordService.isServiceRunning());
        ret.put("paused", SuhaniWakeWordService.isPausedForSession());
        ret.put("hasMicPermission",
            ContextCompat.checkSelfPermission(getContext(), Manifest.permission.RECORD_AUDIO)
                == PackageManager.PERMISSION_GRANTED
        );
        call.resolve(ret);
    }

    @PluginMethod
    public void consumePendingWakeWord(PluginCall call) {
        long ts = SuhaniWakeWordService.consumePendingWakeTimestamp();
        String transcript = SuhaniWakeWordService.getLastWakeTranscript();
        JSObject ret = new JSObject();
        ret.put("detected", ts > 0L);
        ret.put("timestamp", ts);
        ret.put("transcript", transcript);
        call.resolve(ret);
    }

    @PluginMethod
    public void isNotificationAccessEnabled(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put(
            "enabled",
            SuhaniNotificationListenerService.isNotificationAccessEnabled(getContext())
        );
        call.resolve(ret);
    }

    @PluginMethod
    public void openNotificationAccessSettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            JSObject ret = new JSObject();
            ret.put("opened", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Could not open Notification Access Settings: " + e.getMessage());
        }
    }

    @PluginMethod
    public void updateNotificationReaderConfig(PluginCall call) {
        try {
            boolean enabled = call.getBoolean("enabled", false);
            JSArray packagesArr = call.getArray("allowedPackages");
            StringBuilder csv = new StringBuilder();
            if (packagesArr != null) {
                for (int i = 0; i < packagesArr.length(); i++) {
                    String pkg = packagesArr.optString(i, "").trim();
                    if (!pkg.isEmpty()) {
                        if (csv.length() > 0) csv.append(",");
                        csv.append(pkg);
                    }
                }
            }
            SharedPreferences prefs = getContext().getSharedPreferences(
                SuhaniNotificationListenerService.PREFS_NAME,
                Context.MODE_PRIVATE
            );
            boolean saved = prefs.edit()
                .putBoolean(SuhaniNotificationListenerService.PREF_READER_ENABLED, enabled)
                .putString(SuhaniNotificationListenerService.PREF_ALLOWED_PACKAGES, csv.toString())
                .commit();
            JSObject ret = new JSObject();
            ret.put("saved", saved);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed to update notification reader config: " + e.getMessage());
        }
    }

    @PluginMethod
    public void consumePendingNotifications(PluginCall call) {
        List<SuhaniNotificationListenerService.IncomingNotification> list =
            SuhaniNotificationListenerService.consumePendingNotifications();
        JSArray arr = new JSArray();
        for (SuhaniNotificationListenerService.IncomingNotification item : list) {
            JSObject obj = new JSObject();
            obj.put("id", item.id);
            obj.put("packageName", item.packageName);
            obj.put("title", item.title);
            obj.put("text", item.text);
            obj.put("timestamp", item.timestamp);
            arr.put(obj);
        }
        JSObject ret = new JSObject();
        ret.put("items", arr);
        call.resolve(ret);
    }
}
