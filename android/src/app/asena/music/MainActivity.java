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
import android.net.ConnectivityManager;
import android.net.NetworkInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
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

/**
 * Asena Music for Android: joins rooms and plays along. Home is a page on asenatools.com, so it can
 * change without a new APK. While you're in a room, PlaybackService keeps the music going with the
 * screen off (switch: "Keep playing with the screen off" on the home page, on by default).
 */
public class MainActivity extends Activity {
    static final String HOME = "https://asenatools.com/asena-music/app.html";
    static final String OFFLINE = "file:///android_asset/offline.html";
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
        if (!"https".equals(s) || h == null) return false;
        return h.equals("asenatools.com") || h.endsWith(".asenatools.com") || h.endsWith(".trycloudflare.com") || h.equals(RELAY_HOST);
    }
    /** a friend's room (not the home page or the website) */
    static boolean isRoom(String url) {
        if (url == null) return false;
        Uri u = Uri.parse(url);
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
        live = this;
        web = new RoomWebView(this);
        web.setBackgroundColor(Color.parseColor("#0A0A0C"));
        setContentView(web);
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
            public void onPageFinished(WebView v, String url) { roomChanged(isRoom(url)); }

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

        if (state != null) web.restoreState(state);
        else open(getIntent());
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
        else if (u != null && inApp(u)) web.loadUrl(u.toString());
        else web.loadUrl(HOME);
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
    void leaveRoom() { song = null; artist = null; inRoom = false; web.loadUrl(HOME); }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        if (req == PICK && pick != null) {
            pick.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(res, data));
            pick = null;
            return;
        }
        super.onActivityResult(req, res, data);
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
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
