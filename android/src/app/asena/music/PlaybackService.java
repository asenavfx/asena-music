package app.asena.music;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.drawable.Icon;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

/**
 * Keeps Asena Music alive while you're in a room, so the music keeps going with the screen off.
 * Shows a "Listening in …" notification with Pause / Leave, holds a CPU + Wi-Fi lock, and stops
 * itself when you leave the room or close the app.
 */
public class PlaybackService extends Service {
    static final String CH = "playback";
    static final String ACT_UPDATE = "app.asena.music.UPDATE", ACT_STOP = "app.asena.music.STOP", ACT_TOGGLE = "app.asena.music.TOGGLE", ACT_LEAVE = "app.asena.music.LEAVE", ACT_NEXT = "app.asena.music.NEXT";
    static volatile boolean running = false;

    static volatile String leaveText = "Leave room"; // "Close" in your own room
    MediaSession session; // lock screen, headphones and Bluetooth buttons
    PowerManager.WakeLock cpu;
    WifiManager.WifiLock wifi;
    String title = "Asena Music", text = "Listening with friends";
    boolean playing = true;

    static void update(Context c, String title, String text, boolean playing) {
        Intent i = new Intent(c, PlaybackService.class).setAction(ACT_UPDATE)
            .putExtra("title", title).putExtra("text", text).putExtra("playing", playing);
        if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i);
    }
    static void stop(Context c) {
        if (running) c.startService(new Intent(c, PlaybackService.class).setAction(ACT_STOP));
    }

    @Override public IBinder onBind(Intent i) { return null; }

    @Override
    public int onStartCommand(Intent i, int flags, int id) {
        String a = i == null ? null : i.getAction();
        if (ACT_STOP.equals(a)) { shutdown(); return START_NOT_STICKY; }
        if (ACT_NEXT.equals(a)) { tell(2); return START_NOT_STICKY; }
        if (ACT_TOGGLE.equals(a) || ACT_LEAVE.equals(a)) {
            // hand the button to the open app (same process; no screen is opened)
            final MainActivity m = MainActivity.live;
            final boolean leave = ACT_LEAVE.equals(a);
            if (m != null) m.runOnUiThread(new Runnable() { public void run() { if (leave) m.leaveRoom(); else m.togglePlay(); } });
            if (leave || m == null) shutdown();
            return START_NOT_STICKY;
        }
        if (i != null) {
            if (i.getStringExtra("title") != null) title = i.getStringExtra("title");
            if (i.getStringExtra("text") != null) text = i.getStringExtra("text");
            playing = i.getBooleanExtra("playing", true);
        }
        media();
        Notification n = build();
        if (Build.VERSION.SDK_INT >= 29) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        else startForeground(1, n);
        running = true;
        lock();
        return START_NOT_STICKY;
    }

    /** hand a button to the open app (same process, no screen opens): 0 play/pause, 2 next */
    void tell(final int what) {
        final MainActivity m = MainActivity.live;
        if (m != null) m.runOnUiThread(new Runnable() { public void run() { if (what == 2) m.skip(); else m.togglePlay(); } });
    }
    void media() {
        if (session == null) {
            session = new MediaSession(this, "AsenaMusic");
            session.setCallback(new MediaSession.Callback() {
                @Override public void onPlay() { tell(0); }
                @Override public void onPause() { tell(0); }
                @Override public void onSkipToNext() { tell(2); }
            });
            session.setActive(true);
        }
        session.setMetadata(new MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE, title).putString(MediaMetadata.METADATA_KEY_ARTIST, text).build());
        session.setPlaybackState(new PlaybackState.Builder()
            .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_SKIP_TO_NEXT)
            .setState(playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED, PlaybackState.PLAYBACK_POSITION_UNKNOWN, 1f).build());
    }

    Notification build() {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CH) == null) {
            NotificationChannel ch = new NotificationChannel(CH, "Playing music", NotificationManager.IMPORTANCE_LOW);
            ch.setDescription("Shown while you're listening in a room");
            ch.setShowBadge(false);
            nm.createNotificationChannel(ch);
        }
        int pf = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), pf);
        PendingIntent toggle = PendingIntent.getService(this, 1, new Intent(this, PlaybackService.class).setAction(ACT_TOGGLE), pf);
        PendingIntent next = PendingIntent.getService(this, 3, new Intent(this, PlaybackService.class).setAction(ACT_NEXT), pf);
        PendingIntent leave = PendingIntent.getService(this, 2, new Intent(this, PlaybackService.class).setAction(ACT_LEAVE), pf);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CH) : new Notification.Builder(this);
        b.setSmallIcon(R.drawable.ic_note)
            .setContentTitle(title)
            .setContentText(text)
            .setContentIntent(open)
            .setOngoing(true)
            .setShowWhen(false)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setColor(0xFFA99BFF)
            .setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(0, 1))
            .addAction(new Notification.Action.Builder(Icon.createWithResource(this, playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play), playing ? "Pause" : "Play", toggle).build())
            .addAction(new Notification.Action.Builder(Icon.createWithResource(this, android.R.drawable.ic_media_next), "Skip", next).build())
            .addAction(new Notification.Action.Builder(Icon.createWithResource(this, android.R.drawable.ic_menu_close_clear_cancel), leaveText, leave).build());
        if (Build.VERSION.SDK_INT >= 21) b.setCategory(Notification.CATEGORY_TRANSPORT);
        if (Build.VERSION.SDK_INT >= 31) b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        return b.build();
    }

    void lock() {
        if (cpu == null) {
            cpu = ((PowerManager) getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "AsenaMusic:playback");
            cpu.setReferenceCounted(false);
        }
        if (!cpu.isHeld()) cpu.acquire(6 * 60 * 60 * 1000L); // safety cap: 6 hours
        if (wifi == null) {
            WifiManager wm = (WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE);
            if (wm != null) {
                wifi = wm.createWifiLock(Build.VERSION.SDK_INT >= 29 ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY : WifiManager.WIFI_MODE_FULL_HIGH_PERF, "AsenaMusic:playback");
                wifi.setReferenceCounted(false);
            }
        }
        if (wifi != null && !wifi.isHeld()) wifi.acquire();
    }

    void shutdown() {
        running = false;
        if (session != null) { session.release(); session = null; }
        try { if (cpu != null && cpu.isHeld()) cpu.release(); } catch (Exception e) { }
        try { if (wifi != null && wifi.isHeld()) wifi.release(); } catch (Exception e) { }
        if (Build.VERSION.SDK_INT >= 24) stopForeground(STOP_FOREGROUND_REMOVE); else stopForeground(true);
        stopSelf();
    }

    @Override public void onDestroy() { running = false; if (session != null) { session.release(); session = null; } try { if (cpu != null && cpu.isHeld()) cpu.release(); if (wifi != null && wifi.isHeld()) wifi.release(); } catch (Exception e) { } super.onDestroy(); }
}
