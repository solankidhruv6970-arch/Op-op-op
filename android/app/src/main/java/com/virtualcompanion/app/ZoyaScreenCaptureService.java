package com.virtualcompanion.app;

import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.PixelFormat;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.Image;
import android.media.ImageReader;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.util.Base64;
import android.util.DisplayMetrics;
import android.view.WindowManager;
import androidx.core.app.NotificationCompat;

import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;

public class ZoyaScreenCaptureService extends Service {
    public static final String EXTRA_RESULT_CODE = "resultCode";
    public static final String EXTRA_DATA_INTENT = "dataIntent";
    private static final String CHANNEL_ID = "zoya_screen_capture_channel";
    private static final int NOTIFICATION_ID = 4102;

    private static volatile ZoyaScreenCaptureService instance;

    private MediaProjection mediaProjection;
    private ImageReader imageReader;
    private VirtualDisplay virtualDisplay;
    private int screenWidth;
    private int screenHeight;
    private int screenDensity;

    public interface CaptureCallback {
        void onCaptured(boolean success, String base64Jpeg, int width, int height, String error);
    }

    public static boolean isProjectionReady() {
        return instance != null && instance.mediaProjection != null;
    }

    public static ZoyaScreenCaptureService getInstance() {
        return instance;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        createNotificationChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        Notification notification = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("Zoya Screen Control")
            .setContentText("Screen vision active when permitted in Settings")
            .setSmallIcon(android.R.drawable.ic_menu_view)
            .setOngoing(true)
            .build();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
            );
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }

        if (intent != null) {
            int resultCode = intent.getIntExtra(EXTRA_RESULT_CODE, Activity.RESULT_CANCELED);
            Intent dataIntent = intent.getParcelableExtra(EXTRA_DATA_INTENT);
            if (resultCode == Activity.RESULT_OK && dataIntent != null) {
                MediaProjectionManager manager =
                    (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
                if (manager != null) {
                    cleanupProjection();
                    mediaProjection = manager.getMediaProjection(resultCode, dataIntent);
                    setupVirtualDisplay();
                }
            }
        }

        return START_STICKY;
    }

    private void setupVirtualDisplay() {
        WindowManager wm = (WindowManager) getSystemService(Context.WINDOW_SERVICE);
        DisplayMetrics metrics = new DisplayMetrics();
        if (wm != null && wm.getDefaultDisplay() != null) {
            wm.getDefaultDisplay().getRealMetrics(metrics);
        } else {
            metrics = getResources().getDisplayMetrics();
        }

        // Scale down slightly for fast AI vision processing
        screenWidth = Math.max(360, metrics.widthPixels / 2);
        screenHeight = Math.max(640, metrics.heightPixels / 2);
        screenDensity = metrics.densityDpi;

        imageReader = ImageReader.newInstance(screenWidth, screenHeight, PixelFormat.RGBA_8888, 2);
        virtualDisplay = mediaProjection.createVirtualDisplay(
            "ZoyaScreenCapture",
            screenWidth,
            screenHeight,
            screenDensity,
            DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
            imageReader.getSurface(),
            null,
            null
        );
    }

    public void captureFrame(final CaptureCallback callback) {
        if (mediaProjection == null || imageReader == null) {
            callback.onCaptured(false, null, 0, 0, "Screen capture permission not granted yet");
            return;
        }

        new Handler(Looper.getMainLooper()).post(() -> {
            Image image = null;
            try {
                image = imageReader.acquireLatestImage();
                if (image == null) {
                    callback.onCaptured(false, null, 0, 0, "No screen frame ready yet, try again");
                    return;
                }

                Image.Plane[] planes = image.getPlanes();
                ByteBuffer buffer = planes[0].getBuffer();
                int pixelStride = planes[0].getPixelStride();
                int rowStride = planes[0].getRowStride();
                int rowPadding = rowStride - pixelStride * screenWidth;

                Bitmap rawBitmap = Bitmap.createBitmap(
                    screenWidth + rowPadding / pixelStride,
                    screenHeight,
                    Bitmap.Config.ARGB_8888
                );
                rawBitmap.copyPixelsFromBuffer(buffer);
                Bitmap cropped = Bitmap.createBitmap(rawBitmap, 0, 0, screenWidth, screenHeight);
                if (rawBitmap != cropped) {
                    rawBitmap.recycle();
                }

                ByteArrayOutputStream out = new ByteArrayOutputStream();
                cropped.compress(Bitmap.CompressFormat.JPEG, 70, out);
                cropped.recycle();

                String base64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
                callback.onCaptured(true, base64, screenWidth, screenHeight, null);
            } catch (Exception e) {
                callback.onCaptured(false, null, 0, 0, e.getMessage());
            } finally {
                if (image != null) {
                    image.close();
                }
            }
        });
    }

    private void cleanupProjection() {
        if (virtualDisplay != null) {
            virtualDisplay.release();
            virtualDisplay = null;
        }
        if (imageReader != null) {
            imageReader.close();
            imageReader = null;
        }
        if (mediaProjection != null) {
            mediaProjection.stop();
            mediaProjection = null;
        }
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "Zoya Screen Capture",
                NotificationManager.IMPORTANCE_LOW
            );
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) {
                manager.createNotificationChannel(channel);
            }
        }
    }

    @Override
    public void onDestroy() {
        super.onDestroy();
        cleanupProjection();
        instance = null;
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
