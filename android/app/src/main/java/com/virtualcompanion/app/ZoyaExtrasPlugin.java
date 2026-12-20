package com.virtualcompanion.app;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "ZoyaExtras")
public class ZoyaExtrasPlugin extends Plugin {

    @PluginMethod
    public void multiTouch(PluginCall call) {
        ZoyaAccessibilityService service = ZoyaAccessibilityService.getInstance();
        if (service == null) {
            call.reject("Accessibility service is not enabled");
            return;
        }
        JSArray strokes = call.getArray("strokes");
        service.performMultiTouch(strokes, (success, message) -> {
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
    public void globalAction(PluginCall call) {
        ZoyaAccessibilityService service = ZoyaAccessibilityService.getInstance();
        if (service == null) {
            call.reject("Accessibility service is not enabled");
            return;
        }
        String name = call.getString("name", "");
        service.performGlobal(name, (success, message) -> {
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
    public void requestBackgroundAccess(PluginCall call) {
        String kind = call.getString("kind", "battery");
        try {
            Intent intent;
            if ("overlay".equals(kind)) {
                intent = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:" + getContext().getPackageName()));
            } else {
                intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                    Uri.parse("package:" + getContext().getPackageName()));
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            JSObject ret = new JSObject();
            ret.put("opened", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Could not open settings: " + e.getMessage());
        }
    }

    @PluginMethod
    public void autoSend(PluginCall call) {
        ZoyaAccessibilityService service = ZoyaAccessibilityService.getInstance();
        if (service == null) {
            call.reject("Accessibility service is not enabled");
            return;
        }
        String[] labels = new String[] { "Send", "SEND", "भेजें", "Send message" };
        long timeout = call.getInt("timeoutMs", 8000);
        service.autoPressLabel(labels, timeout, (success, message) -> {
            JSObject ret = new JSObject();
            ret.put("success", success);
            ret.put("message", message);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void composeEmail(PluginCall call) {
        String to = call.getString("to", "").trim();
        String subject = call.getString("subject", "");
        String body = call.getString("body", "");
        try {
            Intent intent = new Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:" + Uri.encode(to)));
            intent.putExtra(Intent.EXTRA_EMAIL, new String[] { to });
            intent.putExtra(Intent.EXTRA_SUBJECT, subject);
            intent.putExtra(Intent.EXTRA_TEXT, body);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            JSObject ret = new JSObject();
            ret.put("success", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Email app nahi khul saka: " + e.getMessage());
        }
    }
}
