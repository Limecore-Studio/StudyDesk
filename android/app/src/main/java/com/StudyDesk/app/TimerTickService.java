package com.StudyDesk.app;

// StudyDesk#332 (v1.24) — "Keep ticking in the background".
//
// The v1.23 tick (#329) is Web Audio in the WebView, and a backgrounded
// WebView's timers are throttled or suspended, so it stops when the app leaves
// the screen. With this optional setting on, a foreground service plays the
// same tick natively while the app is in the background.
//
// ── Why a foreground service, and which type ──────────────────────────────
// Only a foreground service may keep producing sound for a backgrounded app.
// It plays audio, so its type is mediaPlayback: Android 14+ needs
// FOREGROUND_SERVICE_MEDIA_PLAYBACK in the manifest for it. Both
// FOREGROUND_SERVICE permissions are install-time ("normal") permissions:
// no runtime prompt. No WAKE_LOCK: while the AudioTrack streams, the audio
// system keeps the CPU awake itself, and the stream is what paces the ticks.
//
// ── Lifecycle (the web layer drives it, see lib/timerTick.js) ─────────────
//   - Started from JS only while the app is on screen. Android 12+ refuses to
//     start a foreground service from the background, so it starts with the
//     block, silent, and becomes audible when the activity stops
//     (FocusModePlugin.handleOnStop → setAppVisible(false)).
//   - Stopped from JS on a pause, the end of a block, a break, or when either
//     setting is switched off; and by itself at `endsAt`, because a
//     backgrounded WebView cannot tell it the block ended. The switch to a
//     break that follows is silence anyway.
//   - Stopped when the task is swiped away from Recents.
//
// ── The sound ─────────────────────────────────────────────────────────────
// Synthesised here, like tickSound.js: a decaying sine (2000 / 1500 Hz,
// alternating) with a 4 ms noise click on top, at the same 0.4 peak. No
// binary asset, MIT like the rest of this file. Played on the media stream
// (the web tick's volume) without audio focus, so music keeps playing.
//
// ── Ringer and Do Not Disturb ─────────────────────────────────────────────
// The same rule as FocusModePlugin.quietMode: silent, vibrate or any DND
// filter keeps it quiet unless the user opted in ("Tick in silent mode"),
// re-read before each tick.

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.os.Build;
import android.os.IBinder;

public class TimerTickService extends Service {

    static final String ACTION_START = "com.StudyDesk.app.TICK_START";
    static final String EXTRA_ENDS_AT = "endsAt";
    static final String EXTRA_WHEN_QUIET = "whenQuiet";
    static final String EXTRA_TITLE = "title";
    static final String EXTRA_TEXT = "text";

    private static final String CHANNEL_ID = "studydesk_tick";
    private static final int NOTIFICATION_ID = 4202;
    private static final int RATE = 44100;
    private static final float GAIN = 0.4f;

    /** Whether the app's activity is on screen. While it is, the web tick plays and this one is silent. */
    private static volatile boolean appVisible = true;

    private volatile long endsAt = 0L;       // 0 = no end (stopwatch)
    private volatile boolean whenQuiet = false;
    private volatile boolean running = false;
    private Thread worker;
    private final Object lock = new Object();

    static void setAppVisible(boolean visible) {
        appVisible = visible;
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || !ACTION_START.equals(intent.getAction())) {
            // A restart by the system after the process died: the block's state
            // lives in the WebView, so there is nothing reliable to tick for.
            stopSelf();
            return START_NOT_STICKY;
        }
        endsAt = intent.getLongExtra(EXTRA_ENDS_AT, 0L);
        whenQuiet = intent.getBooleanExtra(EXTRA_WHEN_QUIET, false);
        Notification n = buildNotification(
                intent.getStringExtra(EXTRA_TITLE), intent.getStringExtra(EXTRA_TEXT));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIFICATION_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        } else {
            startForeground(NOTIFICATION_ID, n);
        }
        if (worker == null) {
            running = true;
            worker = new Thread(this::loop, "StudyDeskTick");
            worker.start();
        }
        return START_NOT_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        stopSelf();
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        running = false;
        synchronized (lock) { lock.notifyAll(); }
        if (worker != null) worker.interrupt();
        worker = null;
        super.onDestroy();
    }

    // ── The tick loop ─────────────────────────────────────────────────────

    private void loop() {
        short[] high = tick(2000);
        short[] low = tick(1500);
        short[] silence = new short[RATE];
        boolean alt = false;
        AudioTrack track = null;
        try {
            while (running) {
                if (endsAt > 0 && System.currentTimeMillis() >= endsAt) break;
                if (appVisible) {
                    // The web tick has the job. Release the audio device and wait.
                    if (track != null) { track.release(); track = null; }
                    synchronized (lock) { lock.wait(1000); }
                    continue;
                }
                if (track == null) track = openTrack();
                if (track == null) break;
                alt = !alt;
                short[] second = quiet() ? silence : (alt ? high : low);
                // A blocking write of exactly one second of audio: the stream's
                // own clock spaces the ticks, with no timer that deep sleep
                // could delay.
                track.write(second, 0, second.length);
            }
        } catch (InterruptedException ignored) {
            // onDestroy
        } catch (Throwable t) {
            // The tick is decoration: a failed audio device ends it, never the app.
        } finally {
            if (track != null) {
                try { track.release(); } catch (Throwable ignored) { /* already gone */ }
            }
            if (running) stopSelf();
        }
    }

    private AudioTrack openTrack() {
        try {
            int min = AudioTrack.getMinBufferSize(RATE, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT);
            AudioTrack t = new AudioTrack.Builder()
                    .setAudioAttributes(new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                            .build())
                    .setAudioFormat(new AudioFormat.Builder()
                            .setSampleRate(RATE)
                            .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                            .build())
                    .setTransferMode(AudioTrack.MODE_STREAM)
                    .setBufferSizeInBytes(Math.max(min, RATE)) // about half a second
                    .build();
            t.play();
            return t;
        } catch (Throwable e) {
            return null;
        }
    }

    /** One second of audio that starts with a tick: tickSound.js's shape, rendered to PCM. */
    static short[] tick(double freq) {
        short[] out = new short[RATE];
        int attack = (int) (RATE * 0.002);
        int toneLen = (int) (RATE * 0.05);
        double decay = Math.log(0.0005 / GAIN) / (0.045 - 0.002); // exponential ramp to 0.0005 at 45 ms
        int clickLen = Math.max(1, (int) (RATE * 0.004));
        java.util.Random rnd = new java.util.Random(7);
        for (int i = 0; i < toneLen; i++) {
            double t = (double) i / RATE;
            double env = i < attack ? GAIN * i / attack : GAIN * Math.exp(decay * (t - 0.002));
            double s = Math.sin(2 * Math.PI * freq * t) * env;
            if (i < clickLen) {
                double k = 1 - (double) i / clickLen;
                s += (rnd.nextDouble() * 2 - 1) * k * k * GAIN * 0.25;
            }
            out[i] = (short) Math.round(Math.max(-1, Math.min(1, s)) * 32767);
        }
        return out;
    }

    /** Ringer on silent/vibrate or DND filtering anything, unless the user opted in. */
    private boolean quiet() {
        if (whenQuiet) return false;
        try {
            AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            if (am != null && am.getRingerMode() != AudioManager.RINGER_MODE_NORMAL) return true;
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            return nm != null && nm.getCurrentInterruptionFilter() > NotificationManager.INTERRUPTION_FILTER_ALL;
        } catch (Throwable t) {
            return true; // as quietMode: the wrong answer there is a sound in a silent room
        }
    }

    // ── The service's own notification ────────────────────────────────────

    private Notification buildNotification(String title, String text) {
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        // Created on every start, like FocusModePlugin's chip: Android keeps the
        // user's settings and only takes the new name, so a language change
        // renames the channel.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && nm != null) {
            NotificationChannel ch = new NotificationChannel(
                    CHANNEL_ID, title != null ? title : "Timer tick", NotificationManager.IMPORTANCE_LOW);
            ch.setSound(null, null);
            ch.enableVibration(false);
            ch.setShowBadge(false);
            nm.createNotificationChannel(ch);
        }
        Intent open = new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(this, NOTIFICATION_ID, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder b = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(this, CHANNEL_ID)
                : new Notification.Builder(this);
        b.setSmallIcon(FocusModePlugin.smallIcon(this))
                .setContentTitle(title != null ? title : "StudyDesk")
                .setContentText(text != null ? text : "")
                .setContentIntent(pi)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setShowWhen(false);
        return b.build();
    }
}
