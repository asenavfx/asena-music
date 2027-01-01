package app.asena.music;

import android.Manifest;
import android.app.Activity;
import android.app.DownloadManager;
import android.os.Environment;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.ConnectivityManager;
import android.net.NetworkInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

/**
 * Asena Music for Android: opens your own room (the PC app's room server, running inside the app; see
 * NodeRunner), and joins friends' rooms. The join page is on asenatools.com, so it can change without a new APK. While you're in a room, PlaybackService keeps the music going with the
 * screen off (switch: "Keep playing with the screen off" on the home page, on by default).
 */
public class MainActivity extends Activity {
    static final String HOME = "https://asenatools.com/asena-music/app.html";
    static final String OFFLINE = "file:///android_asset/offline.html";
    static final String STARTING = "file:///android_asset/starting.html";
    static final int PICK = 7;

    static volatile MainActivity live; // for the notification buttons
    WebView web;
    ValueCallback<Uri[]> pick;
    SharedPreferences prefs;
    boolean inRoom = false;
    String song = null, artist = null;

    /** a WebView that, while you're in a room with the switch on, never hears that the screen went off,
     *  so the player inside keeps going */
    static class RoomWebView extends WebView {
        boolean keepAlive = false;
        RoomWebView(android.content.Context c) { super(c); }
        @Override protected void onWindowVisibilityChanged(int v) {
            super.onWindowVisibilityChanged(keepAlive && v != View.VISIBLE ? View.VISIBLE : v);
        }
        @Override public void onWindowFocusChanged(boolean has) { super.onWindowFocusChanged(keepAlive || has); }
    }

    /** the Asena relay's backup host name (keep in step with src/config.js and AndroidManifest.xml) */
    static final String RELAY_HOST = "187-127-210-187.sslip.io";

    static boolean inApp(Uri u) {
        if (u == null) return false;
        String s = u.getScheme(), h = u.getHost();
        if ("file".equals(s)) return true;
        if ("http".equals(s) && mine(u)) return true;
        if (!"https".equals(s) || h == null) return false;
        return h.equals("asenatools.com") || h.endsWith(".asenatools.com") || h.endsWith(".trycloudflare.com") || h.equals(RELAY_HOST);
    }
    /** your own room, running inside the app */
    static boolean mine(Uri u) { return "http".equals(u.getScheme()) && ("localhost".equals(u.getHost()) || "127.0.0.1".equals(u.getHost())); }
    /** your room or a friend's (not the join page or the website) */
    static boolean isRoom(String url) {
        if (url == null) return false;
        Uri u = Uri.parse(url);
        if (mine(u)) return true;
        String h = u.getHost(), p = u.getPath() == null ? "/" : u.getPath();
        if (h == null || !"https".equals(u.getScheme())) return false;
        if (h.endsWith(".trycloudflare.com")) return true;
        return (h.equals("music.asenatools.com") || h.equals(RELAY_HOST)) && !p.startsWith("/_s");
    }
    boolean background() { return prefs.getBoolean("background", true); }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        prefs = getSharedPreferences("asena", MODE_PRIVATE);
        NodeRunner.ensure(getApplicationContext());
        live = this;
        web = new RoomWebView(this);
        web.setBackgroundColor(Color.parseColor("#0A0A0C"));
        FrameLayout box = new FrameLayout(this);
        box.setBackgroundColor(Color.parseColor("#0A0A0C"));
        box.addView(web);
        setContentView(box);
        // Android 15+ draws apps under the status bar, gesture bar and keyboard: keep the page clear of them
        if (Build.VERSION.SDK_INT >= 35) box.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            @Override public WindowInsets onApplyWindowInsets(View v, WindowInsets w) {
                Insets i = w.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(i.left, i.top, i.right, i.bottom);
                return WindowInsets.CONSUMED;
            }
        });
        screenFlag();

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setSupportZoom(false);
        s.setUserAgentString(s.getUserAgentString() + " AsenaMusicApp/2");
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);
        web.addJavascriptInterface(new Bridge(), "AsenaApp");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if (inApp(u)) return false;
                if ("about".equals(u.getScheme()) || "blob".equals(u.getScheme()) || "data".equals(u.getScheme())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (ActivityNotFoundException e) { /* nothing can open it */ }
                return true;
            }

            @Override
            public void onPageFinished(WebView v, String url) {
                boolean own = url != null && mine(Uri.parse(url));
                if (own) v.clearHistory(); // Back goes to the home screen, not to "Starting"
                PlaybackService.leaveText = own ? "Close" : "Leave room";
                roomChanged(isRoom(url));
            }

            @Override
            public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame() && !online()) v.loadUrl(OFFLINE);
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            // photo picker for your profile picture and chat pictures
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (pick != null) pick.onReceiveValue(null);
                pick = cb;
                try { startActivityForResult(p.createIntent(), PICK); }
                catch (ActivityNotFoundException e) { pick = null; return false; }
                return true;
            }
        });

        open(getIntent()); // not restoreState: your room has to start again first
    }

    /** the page tells us what's playing, and the home page has the on/off switch */
    class Bridge {
        // who you are, so every room lets you straight in after the first one
        @JavascriptInterface public String getName() { return prefs.getString("name", ""); }
        @JavascriptInterface public void setName(String n) { if (n != null && !n.trim().isEmpty()) prefs.edit().putString("name", n.trim().length() > 24 ? n.trim().substring(0, 24) : n.trim()).apply(); }
        @JavascriptInterface public String getColor() { return prefs.getString("color", ""); }
        @JavascriptInterface public void setColor(String c) { if (c != null && c.matches("#[0-9a-fA-F]{6}")) prefs.edit().putString("color", c).apply(); }
        @JavascriptInterface public boolean getBackground() { return background(); }
        @JavascriptInterface public void setBackground(final boolean on) {
            prefs.edit().putBoolean("background", on).apply();
            runOnUiThread(new Runnable() { public void run() { screenFlag(); roomChanged(inRoom); } });
        }
        // "Download" on a free (Creative Commons) song: saved to Music/Asena Music, no questions asked
        @JavascriptInterface public String download(String url, String name) {
            if (url == null || !url.matches("https://archive\\.org/download/[\\w.-]+/[^?#]+\\.mp3")) return "Only free songs can be downloaded";
            if (Build.VERSION.SDK_INT < 29 && checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                runOnUiThread(new Runnable() { public void run() { requestPermissions(new String[] { Manifest.permission.WRITE_EXTERNAL_STORAGE }, 4); } });
                return "Allow storage, then tap Download again";
            }
            String file = (name == null ? "" : name).replaceAll("[\\\\/:*?\"<>|\\x00-\\x1f]+", " ").trim();
            if (file.isEmpty()) file = "song.mp3";
            if (!file.toLowerCase().endsWith(".mp3")) file += ".mp3";
            try {
                DownloadManager.Request r = new DownloadManager.Request(Uri.parse(url))
                    .setTitle(file).setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                    .setDestinationInExternalPublicDir(Environment.DIRECTORY_MUSIC, "Asena Music/" + file);
                ((DownloadManager) getSystemService(DOWNLOAD_SERVICE)).enqueue(r);
                return "Saving to Music/Asena Music";
            } catch (Exception e) { return "Couldn't download that song"; }
        }
        // the "couldn't start" screen's Try again (Node can only start once per process)
        @JavascriptInterface public void restart() {
            startActivity(Intent.makeRestartActivityTask(getComponentName()));
            Runtime.getRuntime().exit(0);
        }
        // the join page's "Back to my room"
        @JavascriptInterface public boolean hasRoom() { return NodeRunner.hostUrl(MainActivity.this).startsWith("http"); }
        @JavascriptInterface public void myRoom() { runOnUiThread(new Runnable() { public void run() { openMine(0); } }); }
        @JavascriptInterface public void nowPlaying(final String title, final String by, final boolean playing) {
            runOnUiThread(new Runnable() { public void run() {
                song = title; artist = by;
                if (inRoom && background()) PlaybackService.update(MainActivity.this, title == null || title.isEmpty() ? "Asena Music" : title, by == null || by.isEmpty() ? "Listening with friends" : by, playing);
            } });
        }
    }

    /** in a room with the switch on: run the playback service; otherwise keep the screen on instead */
    void roomChanged(boolean room) {
        inRoom = room;
        ((RoomWebView) web).keepAlive = room && background();
        screenFlag();
        if (room && background()) {
            askNotifications();
            PlaybackService.update(this, song != null ? song : "Asena Music", artist != null ? artist : "Listening with friends", true);
        } else PlaybackService.stop(this);
    }
    void screenFlag() {
        if (background()) getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }
    void askNotifications() {
        if (Build.VERSION.SDK_INT >= 33 && !prefs.getBoolean("askedNotif", false)
            && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            prefs.edit().putBoolean("askedNotif", true).apply();
            requestPermissions(new String[] { Manifest.permission.POST_NOTIFICATIONS }, 3);
        }
    }

    boolean online() {
        ConnectivityManager cm = (ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
        NetworkInfo n = cm == null ? null : cm.getActiveNetworkInfo();
        return n != null && n.isConnected();
    }

    void open(Intent i) {
        Uri u = i == null ? null : i.getData();
        if (!online()) web.loadUrl(OFFLINE);
        else if (u != null && inApp(u)) { waitFor++; web.loadUrl(u.toString()); }
        else openMine(0);
    }
    /** open your own room; it takes a few seconds to start the first time, the starting page says so if it can't */
    int waitFor = 0; // which openMine is still waiting (opening something else cancels it)
    void openMine(final int tries) {
        if (tries == 0) waitFor++;
        final int me = waitFor;
        String h = NodeRunner.hostUrl(this);
        if (h.startsWith("http")) { web.loadUrl(h); return; }
        if (h.startsWith("ERR") || tries > 240) { web.loadUrl(STARTING + "#" + Uri.encode(h.isEmpty() ? "It took too long" : h)); return; } // say so, never pretend it is the join page
        if (tries == 0) web.loadUrl(STARTING);
        new Handler().postDelayed(new Runnable() { public void run() { if (me == waitFor) openMine(tries + 1); } }, 250);
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        if (i == null) return;
        String a = i.getAction();
        if (i.getData() != null) open(i);
    }

    void togglePlay() { web.evaluateJavascript("(function(){var b=document.getElementById('playBtn');if(b)b.click();})()", null); }
    void skip() { web.evaluateJavascript("(function(){if(typeof can==='function'&&can())send({type:'skip'});else if(typeof toast==='function')toast('Only the host or a DJ can skip');})()", null); }
    void leaveRoom() {
        song = null; artist = null; inRoom = false;
        String u = web.getUrl();
        if (u != null && mine(Uri.parse(u))) { quit(); return; }
        openMine(0);
    }
    /** "Close" on your own room: the room stops (Node can't restart in the same process) */
    void quit() {
        PlaybackService.stop(this);
        finishAndRemoveTask();
        android.os.Process.killProcess(android.os.Process.myPid());
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        if (req == PICK && pick != null) {
            pick.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(res, data));
            pick = null;
            return;
        }
        super.onActivityResult(req, res, data);
    }

    // note: the WebView is deliberately NOT paused in onPause/onStop, so a room keeps playing

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else if (inRoom && background()) moveTaskToBack(true); // leaving with Back would stop the music; just go home
        else super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        if (live == this) live = null;
        PlaybackService.stop(this);
        if (web != null) { web.setVisibility(View.GONE); web.destroy(); }
        super.onDestroy();
    }
}
