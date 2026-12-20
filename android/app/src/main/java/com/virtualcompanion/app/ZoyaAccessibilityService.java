package com.virtualcompanion.app;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.graphics.Path;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import java.util.List;
import android.util.DisplayMetrics;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;

public class ZoyaAccessibilityService extends AccessibilityService {
    private static volatile ZoyaAccessibilityService instance;

    public interface ActionCallback {
        void onComplete(boolean success, String message);
    }

    public static ZoyaAccessibilityService getInstance() {
        return instance;
    }

    public static boolean isServiceEnabled() {
        return instance != null;
    }

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        instance = this;
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        // Observed on demand during voice actions
    }

    @Override
    public void onInterrupt() {
        // No-op
    }

    @Override
    public void onDestroy() {
        super.onDestroy();
        instance = null;
    }

    public void performTap(float x, float y, final ActionCallback callback) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) {
            callback.onComplete(false, "Gesture tap requires Android 7.0+");
            return;
        }
        Path path = new Path();
        path.moveTo(Math.max(1f, x), Math.max(1f, y));
        GestureDescription.StrokeDescription stroke = new GestureDescription.StrokeDescription(path, 0, 60);
        GestureDescription gesture = new GestureDescription.Builder().addStroke(stroke).build();
        boolean dispatched = dispatchGesture(gesture, new GestureResultCallback() {
            @Override
            public void onCompleted(GestureDescription gestureDescription) {
                callback.onComplete(true, "Tapped at (" + Math.round(x) + ", " + Math.round(y) + ")");
            }

            @Override
            public void onCancelled(GestureDescription gestureDescription) {
                callback.onComplete(false, "Tap gesture was cancelled");
            }
        }, null);

        if (!dispatched) {
            callback.onComplete(false, "Failed to dispatch tap gesture");
        }
    }

    public void performSwipe(
        float startX,
        float startY,
        float endX,
        float endY,
        long durationMs,
        final ActionCallback callback
    ) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) {
            callback.onComplete(false, "Gesture swipe requires Android 7.0+");
            return;
        }
        long safeDuration = Math.max(100L, Math.min(2000L, durationMs));
        Path path = new Path();
        path.moveTo(Math.max(1f, startX), Math.max(1f, startY));
        path.lineTo(Math.max(1f, endX), Math.max(1f, endY));

        GestureDescription.StrokeDescription stroke =
            new GestureDescription.StrokeDescription(path, 0, safeDuration);
        GestureDescription gesture = new GestureDescription.Builder().addStroke(stroke).build();

        boolean dispatched = dispatchGesture(gesture, new GestureResultCallback() {
            @Override
            public void onCompleted(GestureDescription gestureDescription) {
                callback.onComplete(true, "Swipe gesture completed");
            }

            @Override
            public void onCancelled(GestureDescription gestureDescription) {
                callback.onComplete(false, "Swipe gesture was cancelled");
            }
        }, null);

        if (!dispatched) {
            callback.onComplete(false, "Failed to dispatch swipe gesture");
        }
    }

    // Multi-finger gesture: several strokes dispatched at the same time (like 2-10 fingers in games)
    public void performMultiTouch(org.json.JSONArray strokes, final ActionCallback callback) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) {
            callback.onComplete(false, "Multi-touch requires Android 7.0+");
            return;
        }
        if (strokes == null || strokes.length() == 0) {
            callback.onComplete(false, "No touches provided");
            return;
        }
        try {
            int maxStrokes = Math.max(1, GestureDescription.getMaxStrokeCount());
            int count = Math.min(strokes.length(), maxStrokes);
            long maxDuration = GestureDescription.getMaxGestureDuration();
            GestureDescription.Builder builder = new GestureDescription.Builder();
            for (int i = 0; i < count; i++) {
                org.json.JSONObject t = strokes.getJSONObject(i);
                float sx = Math.max(1f, (float) t.optDouble("startX", 540));
                float sy = Math.max(1f, (float) t.optDouble("startY", 960));
                float ex = Math.max(1f, (float) t.optDouble("endX", sx));
                float ey = Math.max(1f, (float) t.optDouble("endY", sy));
                long start = Math.max(0L, t.optLong("startMs", 0L));
                long dur = Math.max(10L, Math.min(maxDuration - start, t.optLong("durationMs", 120L)));
                Path path = new Path();
                path.moveTo(sx, sy);
                if (ex != sx || ey != sy) {
                    path.lineTo(ex, ey);
                } else {
                    path.lineTo(sx + 0.1f, sy);
                }
                builder.addStroke(new GestureDescription.StrokeDescription(path, start, Math.max(10L, dur)));
            }
            final int used = count;
            boolean dispatched = dispatchGesture(builder.build(), new GestureResultCallback() {
                @Override
                public void onCompleted(GestureDescription gestureDescription) {
                    callback.onComplete(true, used + "-finger gesture completed");
                }

                @Override
                public void onCancelled(GestureDescription gestureDescription) {
                    callback.onComplete(false, "Multi-touch gesture was cancelled");
                }
            }, null);
            if (!dispatched) {
                callback.onComplete(false, "Failed to dispatch multi-touch gesture");
            }
        } catch (Exception e) {
            callback.onComplete(false, "Multi-touch error: " + e.getMessage());
        }
    }

    public void performGlobal(String name, final ActionCallback callback) {
        String n = name == null ? "" : name.trim().toLowerCase();
        int action;
        switch (n) {
            case "back": action = GLOBAL_ACTION_BACK; break;
            case "home": action = GLOBAL_ACTION_HOME; break;
            case "recents": action = GLOBAL_ACTION_RECENTS; break;
            case "notifications": action = GLOBAL_ACTION_NOTIFICATIONS; break;
            case "quick_settings": action = GLOBAL_ACTION_QUICK_SETTINGS; break;
            case "lock_screen":
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) {
                    callback.onComplete(false, "Lock screen requires Android 9+");
                    return;
                }
                action = GLOBAL_ACTION_LOCK_SCREEN;
                break;
            case "screenshot":
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) {
                    callback.onComplete(false, "Screenshot requires Android 9+");
                    return;
                }
                action = GLOBAL_ACTION_TAKE_SCREENSHOT;
                break;
            default:
                callback.onComplete(false, "Unknown action: " + name);
                return;
        }
        boolean ok = performGlobalAction(action);
        callback.onComplete(ok, ok ? "Done: " + n : "Could not do: " + n);
    }

    // Presses a button (like "Send") by its label once it appears on screen. Retries until timeout.
    public void autoPressLabel(final String[] labels, final long timeoutMs, final ActionCallback callback) {
        final Handler handler = new Handler(Looper.getMainLooper());
        final long deadline = System.currentTimeMillis() + Math.max(1000L, Math.min(15000L, timeoutMs));
        handler.postDelayed(new Runnable() {
            @Override
            public void run() {
                if (tryPressOnce(labels)) {
                    callback.onComplete(true, "Pressed send");
                    return;
                }
                if (System.currentTimeMillis() >= deadline) {
                    callback.onComplete(false, "Send button not found");
                    return;
                }
                handler.postDelayed(this, 600L);
            }
        }, 1500L);
    }

    private boolean tryPressOnce(String[] labels) {
        try {
            AccessibilityNodeInfo root = getRootInActiveWindow();
            if (root == null) return false;
            for (String label : labels) {
                List<AccessibilityNodeInfo> nodes = root.findAccessibilityNodeInfosByText(label);
                if (nodes == null) continue;
                for (AccessibilityNodeInfo n : nodes) {
                    AccessibilityNodeInfo cur = n;
                    int hops = 0;
                    while (cur != null && hops < 4) {
                        if (cur.isClickable() && cur.isEnabled()) {
                            if (cur.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return true;
                        }
                        cur = cur.getParent();
                        hops++;
                    }
                }
            }
        } catch (Exception ignored) {
        }
        return false;
    }

    public void performScroll(String direction, final ActionCallback callback) {
        DisplayMetrics metrics = getResources().getDisplayMetrics();
        float width = metrics.widthPixels;
        float height = metrics.heightPixels;
        float centerX = width * 0.5f;
        float centerY = height * 0.5f;

        String dir = direction == null ? "down" : direction.trim().toLowerCase();
        float startX = centerX;
        float startY = height * 0.72f;
        float endX = centerX;
        float endY = height * 0.28f;

        if ("up".equals(dir)) {
            startY = height * 0.28f;
            endY = height * 0.72f;
        } else if ("left".equals(dir)) {
            startX = width * 0.2f;
            endX = width * 0.8f;
            startY = centerY;
            endY = centerY;
        } else if ("right".equals(dir)) {
            startX = width * 0.8f;
            endX = width * 0.2f;
            startY = centerY;
            endY = centerY;
        }

        performSwipe(startX, startY, endX, endY, 320L, callback);
    }

    public void performTypeText(String text, final ActionCallback callback) {
        if (text == null) {
            callback.onComplete(false, "No text provided");
            return;
        }
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) {
            callback.onComplete(false, "No active window available");
            return;
        }

        AccessibilityNodeInfo target = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
        if (target == null || !target.isEditable()) {
            target = findFirstEditableNode(root);
        }

        if (target == null) {
            callback.onComplete(false, "No editable input field focused on screen");
            return;
        }

        Bundle args = new Bundle();
        args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text);
        boolean ok = target.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args);
        callback.onComplete(ok, ok ? "Typed text into active field" : "Unable to type text into field");
    }

    private AccessibilityNodeInfo findFirstEditableNode(AccessibilityNodeInfo node) {
        if (node == null) return null;
        if (node.isEditable() && node.isVisibleToUser()) {
            return node;
        }
        for (int i = 0; i < node.getChildCount(); i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            AccessibilityNodeInfo found = findFirstEditableNode(child);
            if (found != null) return found;
        }
        return null;
    }
}
