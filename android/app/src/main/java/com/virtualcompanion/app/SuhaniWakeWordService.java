package com.virtualcompanion.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;

import java.util.ArrayList;
import java.util.Locale;

/**
 * Free, lightweight on-device Wake Word Foreground Service using Android SpeechRecognizer.
 * Shows a persistent notification ("सुहानी सुन रही है") while enabled so wake-word
 * detection keeps working even when the app is minimized.
 *
 * Automatically pauses microphone capture whenever the main Live Voice session runs
 * (via pauseForLiveSession / resumeAfterLiveSession) to avoid mic contention.
 */
public class SuhaniWakeWordService extends Service {
    public static final String CHANNEL_ID = "suhani_wake_word_channel";
    public static final int NOTIFICATION_ID = 4201;

    public static final String ACTION_START = "com.virtualcompanion.app.WAKE_START";
    public static final String ACTION_STOP = "com.virtualcompanion.app.WAKE_STOP";
    public static final String ACTION_PAUSE = "com.virtualcompanion.app.WAKE_PAUSE";
    public static final String ACTION_RESUME = "com.virtualcompanion.app.WAKE_RESUME";

    private static volatile boolean running = false;
    private static volatile boolean pausedForSession = false;
    private static volatile long lastWakeTimestamp = 0L;
    private static volatile String lastWakeTranscript = "";

    public interface WakeWordListener {
        void onWakeWordDetected(String transcript, long timestamp);
    }

    private static volatile WakeWordListener listener = null;

    private Handler mainHandler;
    private android.os.PowerManager.WakeLock cpuWakeLock;
    private SpeechRecognizer speechRecognizer;
    private boolean isListening = false;
    private boolean destroyed = false;

    public static boolean isServiceRunning() {
        return running;
    }

    public static boolean isPausedForSession() {
        return pausedForSession;
    }

    public static void setWakeWordListener(WakeWordListener next) {
        listener = next;
    }

    public static long consumePendingWakeTimestamp() {
        long ts = lastWakeTimestamp;
        lastWakeTimestamp = 0L;
        return ts;
    }

    public static String getLastWakeTranscript() {
        return lastWakeTranscript != null ? lastWakeTranscript : "";
    }

    public static boolean matchesWakeWord(String text) {
        if (text == null) return false;
        String lower = text.toLowerCase(Locale.ROOT).trim();
        if (lower.isEmpty()) return false;
        return lower.contains("सुहानी")
            || lower.contains("सुहानी जी")
            || lower.contains("suhani")
            || lower.contains("suhaani")
            || lower.contains("sohani")
            || lower.contains("suhni")
            || lower.contains("hey suhani")
            || lower.contains("ok suhani");
    }

    @Override
    public void onCreate() {
        super.onCreate();
        mainHandler = new Handler(Looper.getMainLooper());
        createNotificationChannel();
        try {
            android.os.PowerManager pm = (android.os.PowerManager) getSystemService(POWER_SERVICE);
            if (pm != null) {
                cpuWakeLock = pm.newWakeLock(android.os.PowerManager.PARTIAL_WAKE_LOCK, "suhani:background");
                cpuWakeLock.setReferenceCounted(false);
                cpuWakeLock.acquire();
            }
        } catch (Exception ignored) {}
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : ACTION_START;

        if (ACTION_STOP.equals(action)) {
            stopSelfCleanly();
            return START_NOT_STICKY;
        }

        if (ACTION_PAUSE.equals(action)) {
            pausedForSession = true;
            stopRecognizer();
            updateNotification("सुहानी बातचीत में व्यस्त है...");
            return START_STICKY;
        }

        if (ACTION_RESUME.equals(action)) {
            pausedForSession = false;
            if (running) {
                updateNotification("सुहानी सुन रही है");
                scheduleRestart(450L);
            }
            return START_STICKY;
        }

        // Start foreground immediately with persistent notification
        startForegroundCompat(buildNotification("सुहानी सुन रही है"));
        running = true;
        pausedForSession = false;
        destroyed = false;
        scheduleRestart(250L);
        return START_STICKY;
    }

    private void startForegroundCompat(Notification notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            int fgsType = 0;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                fgsType = ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE;
            }
            try {
                if (fgsType != 0) {
                    startForeground(NOTIFICATION_ID, notification, fgsType);
                } else {
                    startForeground(NOTIFICATION_ID, notification);
                }
            } catch (Exception e) {
                startForeground(NOTIFICATION_ID, notification);
            }
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "सुहानी वेक वर्ड",
                NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("वेक वर्ड \"सुहानी\" सुनने के लिए स्थायी सूचना");
            channel.setShowBadge(false);
            NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null) {
                manager.createNotificationChannel(channel);
            }
        }
    }

    private Notification buildNotification(String text) {
        Intent launchIntent = new Intent(this, MainActivity.class);
        launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pendingIntent = PendingIntent.getActivity(this, 0, launchIntent, piFlags);

        Intent stopIntent = new Intent(this, SuhaniWakeWordService.class);
        stopIntent.setAction(ACTION_STOP);
        PendingIntent stopPi = PendingIntent.getService(this, 1, stopIntent, piFlags);

        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("सुहानी (Virtual Companion)")
            .setContentText(text)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setContentIntent(pendingIntent)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "बंद करें", stopPi)
            .build();
    }

    private void updateNotification(String text) {
        try {
            NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null) {
                manager.notify(NOTIFICATION_ID, buildNotification(text));
            }
        } catch (Exception ignored) {}
    }

    private void scheduleRestart(long delayMs) {
        if (mainHandler == null || destroyed || !running || pausedForSession) return;
        mainHandler.removeCallbacks(startListeningRunnable);
        mainHandler.postDelayed(startListeningRunnable, delayMs);
    }

    private final Runnable startListeningRunnable = new Runnable() {
        @Override
        public void run() {
            if (destroyed || !running || pausedForSession || isListening) return;
            try {
                if (!SpeechRecognizer.isRecognitionAvailable(getApplicationContext())) {
                    scheduleRestart(3500L);
                    return;
                }
                if (speechRecognizer == null) {
                    speechRecognizer = SpeechRecognizer.createSpeechRecognizer(getApplicationContext());
                    speechRecognizer.setRecognitionListener(recognitionListener);
                }

                Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "hi-IN");
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, "hi-IN");
                intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
                intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
                intent.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true);

                isListening = true;
                speechRecognizer.startListening(intent);
            } catch (Exception e) {
                isListening = false;
                scheduleRestart(1800L);
            }
        }
    };

    private final RecognitionListener recognitionListener = new RecognitionListener() {
        @Override
        public void onReadyForSpeech(Bundle params) {}

        @Override
        public void onBeginningOfSpeech() {}

        @Override
        public void onRmsChanged(float rmsdB) {}

        @Override
        public void onBufferReceived(byte[] buffer) {}

        @Override
        public void onEndOfSpeech() {
            isListening = false;
        }

        @Override
        public void onError(int error) {
            isListening = false;
            long delay = (error == SpeechRecognizer.ERROR_RECOGNIZER_BUSY
                || error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) ? 2500L : 700L;
            if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) {
                updateNotification("वेक वर्ड के लिए माइक अनुमति चाहिए");
            }
            scheduleRestart(delay);
        }

        @Override
        public void onResults(Bundle results) {
            isListening = false;
            if (checkBundleForWakeWord(results)) {
                return;
            }
            scheduleRestart(450L);
        }

        @Override
        public void onPartialResults(Bundle partialResults) {
            checkBundleForWakeWord(partialResults);
        }

        @Override
        public void onEvent(int eventType, Bundle params) {}
    };

    private boolean checkBundleForWakeWord(Bundle bundle) {
        if (bundle == null || !running || pausedForSession) return false;
        ArrayList<String> matches = bundle.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        if (matches == null || matches.isEmpty()) return false;

        for (String candidate : matches) {
            if (matchesWakeWord(candidate)) {
                long now = System.currentTimeMillis();
                // Prevent double-trigger within 2.5 seconds
                if (now - lastWakeTimestamp < 2500L) {
                    return true;
                }
                lastWakeTimestamp = now;
                lastWakeTranscript = candidate;
                pausedForSession = true;
                stopRecognizer();
                updateNotification("सुहानी जाग गई...");

                WakeWordListener cb = listener;
                if (cb != null) {
                    cb.onWakeWordDetected(candidate, now);
                }

                // Bring MainActivity to front
                Intent launchIntent = new Intent(this, MainActivity.class);
                launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                launchIntent.putExtra("suhani_wake_word", true);
                launchIntent.putExtra("suhani_wake_transcript", candidate);
                try {
                    startActivity(launchIntent);
                } catch (Exception ignored) {}
                return true;
            }
        }
        return false;
    }

    private void stopRecognizer() {
        isListening = false;
        if (mainHandler != null) {
            mainHandler.removeCallbacks(startListeningRunnable);
        }
        if (speechRecognizer != null) {
            try {
                speechRecognizer.stopListening();
                speechRecognizer.cancel();
                speechRecognizer.destroy();
            } catch (Exception ignored) {}
            speechRecognizer = null;
        }
    }

    private void stopSelfCleanly() {
        destroyed = true;
        running = false;
        pausedForSession = false;
        stopRecognizer();
        try {
            stopForeground(true);
        } catch (Exception ignored) {}
        stopSelf();
    }

    @Override
    public void onDestroy() {
        try {
            if (cpuWakeLock != null && cpuWakeLock.isHeld()) cpuWakeLock.release();
        } catch (Exception ignored) {}
        destroyed = true;
        running = false;
        pausedForSession = false;
        stopRecognizer();
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
