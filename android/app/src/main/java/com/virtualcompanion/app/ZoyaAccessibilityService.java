package com.virtualcompanion.app;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.graphics.Path;
import android.os.Build;
import android.os.Bundle;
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
