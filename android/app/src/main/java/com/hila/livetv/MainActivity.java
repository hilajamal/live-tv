package com.hila.livetv;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.PictureInPictureParams;
import android.content.Intent;
import android.content.res.Configuration;
import android.os.Build;
import android.util.Rational;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.view.SurfaceView;
import android.graphics.Bitmap;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.VideoSize;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.hls.HlsMediaSource;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.common.MimeTypes;

/** Thin WebView shell around the shared www/ UI (assets/www). */
public class MainActivity extends Activity {
    static MainActivity instance;
    static final String OLD = "com.hila.livetv";
    static final int VOICE = 71;
    @Override protected void onActivityResult(int req, int res, Intent d) {
        super.onActivityResult(req, res, d);
        if (req != VOICE || res != RESULT_OK || d == null) return;
        java.util.ArrayList<String> r = d.getStringArrayListExtra(android.speech.RecognizerIntent.EXTRA_RESULTS);
        if (r != null && !r.isEmpty()) js("window.tvVoice && window.tvVoice(" + org.json.JSONObject.quote(r.get(0)) + ")");
    }
    private BgWebView web;

    /** With the screen off / app in the background the WebView normally tells the page it is hidden, and the
     *  page's media gets suspended. While a phone is playing, it keeps telling the page it is still on screen. */
    static class BgWebView extends WebView {
        boolean keepAlive;
        BgWebView(android.content.Context c) { super(c); }
        @Override protected void onWindowVisibilityChanged(int visibility) {
            if (keepAlive && visibility != View.VISIBLE) super.onWindowVisibilityChanged(View.VISIBLE);
            else super.onWindowVisibilityChanged(visibility);
        }
    }
    private boolean isTv, playing, resumed, inPip;
    private String playingName = "", playingUrl = "";
    private long pipLeftAt;

    // ---------- the TV's own player (hardware 4K/HEVC, full quality) under the transparent page ----------
    private SurfaceView surface;
    private ExoPlayer nplayer;
    private String nUrl = "";
    private void nPlayNow(String url) { nPlayAt(url, 0); }
    private void nPlayAt(String url, long startMs) {
        try {
            if (nplayer == null) {
                nplayer = new ExoPlayer.Builder(this, new DefaultRenderersFactory(this).setEnableDecoderFallback(true))
                        // after a jump one second in hand is enough to go on (the default is two and a half)
                        .setLoadControl(new androidx.media3.exoplayer.DefaultLoadControl.Builder().setBufferDurationsMs(50000, 50000, 1000, 3000).build()).build();
                nplayer.setVideoSurfaceView(surface);
                nplayer.addListener(new Player.Listener() {
                    @Override public void onRenderedFirstFrame() { js("window.tvNative && window.tvNative('frame')"); }
                    @Override public void onPlayerError(PlaybackException e) { log("native error " + e.getErrorCodeName()); js("window.tvNative && window.tvNative('error')"); }
                    @Override public void onVideoSizeChanged(VideoSize v) { js("window.tvNative && window.tvNative('size'," + v.height + ")"); }
                    @Override public void onPlaybackStateChanged(int st) { if (st == Player.STATE_ENDED) js("window.tvNative && window.tvNative('ended')"); }
                });
            }
            nUrl = url;
            DefaultHttpDataSource.Factory http = new DefaultHttpDataSource.Factory().setAllowCrossProtocolRedirects(true)
                    .setUserAgent(web.getSettings().getUserAgentString()).setConnectTimeoutMs(10000).setReadTimeoutMs(15000);
            MediaItem.Builder mi = new MediaItem.Builder().setUri(url);
            if (url.contains(".m3u8")) mi.setMimeType(MimeTypes.APPLICATION_M3U8);
            nplayer.setMediaSource(new DefaultMediaSourceFactory(http).createMediaSource(mi.build()));
            nplayer.setSeekParameters(androidx.media3.exoplayer.SeekParameters.EXACT);
            if (startMs > 0) nplayer.seekTo(startMs);
            surface.setVisibility(View.VISIBLE);
            nplayer.setPlayWhenReady(true);
            nplayer.prepare();
            log("native play " + url);
        } catch (Exception e) { log("native start error " + e); js("window.tvNative && window.tvNative('error')"); }
    }
    private void nStopNow() {
        nUrl = "";
        if (nplayer != null) { try { nplayer.stop(); nplayer.clearMediaItems(); } catch (Exception ignored) {} }
        if (surface != null) surface.setVisibility(View.GONE);
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        instance = this;
        final java.io.File crashFile = new java.io.File(getFilesDir(), "crash.txt");
        final Thread.UncaughtExceptionHandler prev = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((t, ex) -> {
            try (java.io.PrintWriter w = new java.io.PrintWriter(new java.io.FileWriter(crashFile))) { ex.printStackTrace(w); } catch (Exception ignored) {}
            if (prev != null) prev.uncaughtException(t, ex);
        });
        isTv = getPackageManager().hasSystemFeature(PackageManager.FEATURE_LEANBACK);
        // Android 13+: the "playing in the background" notification needs permission (asked once)
        if (!isTv && Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED)
            requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 3);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        web = new BgWebView(this);
        // transparent page over the TV's own player (black comes from the page itself while nothing plays natively)
        web.setBackgroundColor(isTv ? Color.TRANSPARENT : Color.BLACK);
        web.setFocusable(true);
        web.setFocusableInTouchMode(true);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(true);
        // the UI lives in file:///android_asset and pulls playlists/streams from other hosts
        s.setAllowFileAccessFromFileURLs(true);
        s.setAllowUniversalAccessFromFileURLs(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setTextZoom(100);   // the phone's "large font" setting would push the card texts over each other

        web.addJavascriptInterface(new Bridge(), "AndroidApp");
        web.setWebViewClient(new WebViewClient() {
            @Override public void onPageStarted(WebView v, String url, Bitmap fav) { super.onPageStarted(v, url, fav); runOnUiThread(MainActivity.this::nStopNow); }
        });
        web.setWebChromeClient(new WebChromeClient() {
            // no grey "play" circle while a channel loads
            @Override public Bitmap getDefaultVideoPoster() { return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888); }
        });
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        surface = new SurfaceView(this);
        surface.setVisibility(View.GONE);
        root.addView(surface, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        root.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);
        hideSystemUi();
        web.loadUrl("file:///android_asset/www/index.html");
        if (crashFile.exists()) {
            try {
                byte[] buf = new byte[(int) Math.min(crashFile.length(), 8000)];
                try (java.io.FileInputStream in = new java.io.FileInputStream(crashFile)) { int n = in.read(buf); if (n < 0) n = 0; buf = java.util.Arrays.copyOf(buf, n); }
                String txt = new String(buf).replace("\n", " | ");
                crashFile.delete();
                final String msg = txt.length() > 600 ? txt.substring(0, 600) : txt;
                web.postDelayed(() -> log("LAST CRASH: " + msg), 6000);
            } catch (Exception ignored) {}
        }
        web.requestFocus();
    }

    private void hideSystemUi() {
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
    }

    /** Lets the page lock phones/tablets to landscape while a channel is full screen. */
    private class Bridge {
        /** Phones only: playback may go on outside the app (floating window / sound with the screen off). */
        @JavascriptInterface public boolean canBackground() { return !isTv; }
        @JavascriptInterface public void setPlaying(final boolean on, final String name, final String url) {
            runOnUiThread(() -> { if (playing != on) log("playing=" + on); playing = on; playingName = name == null ? "" : name; if (url != null && !url.isEmpty()) playingUrl = url; updatePip(); syncService(); });
        }
        @JavascriptInterface public void enterPip() { runOnUiThread(MainActivity.this::goPip); }
        /** TVs: the channel plays in the TV's own player under the page. */
        @JavascriptInterface public boolean nAvail() { return isTv; }
        @JavascriptInterface public void nPlay(final String url) { runOnUiThread(() -> nPlayNow(url)); }
        @JavascriptInterface public void nPlayAt(final String url, final double startSec) { runOnUiThread(() -> MainActivity.this.nPlayAt(url, (long) (startSec * 1000))); }
        @JavascriptInterface public void nSeek(final double sec) { runOnUiThread(() -> { if (nplayer == null) return;
            long to = (long) (sec * 1000);
            // to the nearest full picture on the way there: decoding from it to the exact moment takes a 4K film seconds
            nplayer.setSeekParameters(to >= nplayer.getCurrentPosition() ? androidx.media3.exoplayer.SeekParameters.NEXT_SYNC : androidx.media3.exoplayer.SeekParameters.PREVIOUS_SYNC);
            nplayer.seekTo(to); }); }
        /** where the TV's own player is: position, length, playing, buffering, picture size */
        @JavascriptInterface public String nState() {
            final String[] out = { "{}" };
            final java.util.concurrent.CountDownLatch l = new java.util.concurrent.CountDownLatch(1);
            runOnUiThread(() -> {
                try {
                    if (nplayer != null) {
                        long d = nplayer.getDuration();
                        VideoSize v = nplayer.getVideoSize();
                        out[0] = "{\"pos\":" + nplayer.getCurrentPosition() / 1000.0 + ",\"dur\":" + (d > 0 ? d / 1000.0 : 0) +
                                ",\"playing\":" + nplayer.isPlaying() + ",\"want\":" + nplayer.getPlayWhenReady() +
                                ",\"buf\":" + (nplayer.getPlaybackState() == Player.STATE_BUFFERING) + ",\"ready\":" + (nplayer.getPlaybackState() == Player.STATE_READY) +
                                ",\"ended\":" + (nplayer.getPlaybackState() == Player.STATE_ENDED) + ",\"w\":" + v.width + ",\"h\":" + v.height + "}";
                    }
                } catch (Exception ignored) {}
                l.countDown();
            });
            try { l.await(300, java.util.concurrent.TimeUnit.MILLISECONDS); } catch (InterruptedException ignored) {}
            return out[0];
        }
        @JavascriptInterface public void nStop() { runOnUiThread(MainActivity.this::nStopNow); }
        @JavascriptInterface public void nPause(final boolean p) { runOnUiThread(() -> { if (nplayer != null) nplayer.setPlayWhenReady(!p); }); }
        /** bumped by hand whenever this native part changes; the page offers the update to TVs below android/NATIVE_VERSION */
        @JavascriptInterface public int nativeVer() { return 6; }
        /** voice search: Android's own "speak now" window (it holds the microphone, not this app) */
        @JavascriptInterface public void voice() { runOnUiThread(() -> {
            Intent i = new Intent(android.speech.RecognizerIntent.ACTION_RECOGNIZE_SPEECH).putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE_MODEL, android.speech.RecognizerIntent.LANGUAGE_MODEL_WEB_SEARCH).putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE, "he-IL");
            try { startActivityForResult(i, VOICE); } catch (Exception e) { js("window.tvVoice && window.tvVoice('')"); }
        }); }
        @JavascriptInterface public String pkg() { return getPackageName(); }
        /** the earlier Hila TV (other package name) still on this device: offer to remove it, Android asks to confirm */
        @JavascriptInterface public boolean hasOld() { if (OLD.equals(getPackageName())) return false; try { getPackageManager().getPackageInfo(OLD, 0); return true; } catch (Exception e) { return false; } }
        @JavascriptInterface public void removeOld() { runOnUiThread(() -> { try { startActivity(new Intent(Intent.ACTION_DELETE, android.net.Uri.parse("package:" + OLD))); } catch (Exception e) { log("remove old error " + e); } }); }
        /** favourites left by the earlier app on the clipboard: read once and wiped; anything else there is not touched */
        @JavascriptInterface public String takeClip() {
            final String[] out = { "" };
            final boolean[] late = { false };                    // the page gave up waiting (busy start): leave the clipboard for the next try
            final java.util.concurrent.CountDownLatch l = new java.util.concurrent.CountDownLatch(1);
            runOnUiThread(() -> { synchronized (late) {
                if (late[0]) return;
                try {
                    android.content.ClipboardManager cm = (android.content.ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                    android.content.ClipData d = cm.getPrimaryClip();
                    CharSequence t = d != null && d.getItemCount() > 0 ? d.getItemAt(0).getText() : null;
                    android.util.Log.i("HILATV", "clip focus=" + hasWindowFocus() + " clip=" + (d != null) + " ours=" + (t != null && t.toString().startsWith("HILATV1:")) + " length=" + (t == null ? 0 : t.length()));
                    if (t != null && t.toString().startsWith("HILATV1:")) { out[0] = t.toString(); cm.setPrimaryClip(android.content.ClipData.newPlainText("", "")); }
                } catch (Exception ignored) {}
                l.countDown();
            } });
            try { l.await(1500, java.util.concurrent.TimeUnit.MILLISECONDS); } catch (InterruptedException ignored) {}
            synchronized (late) { late[0] = true; return out[0]; }
        }
        @JavascriptInterface public int apkVersion() { try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionCode; } catch (Exception e) { return 0; } }
        /** a newer app: downloaded and handed to Android's installer (asks the viewer to confirm) */
        @JavascriptInterface public void installApk(final String url) { new Thread(() -> Updater.install(MainActivity.this, url)).start(); }
        @JavascriptInterface
        public void setLandscape(final boolean on) {
            if (getPackageManager().hasSystemFeature(PackageManager.FEATURE_LEANBACK)) return; // TVs are always landscape
            runOnUiThread(() -> setRequestedOrientation(on
                    ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                    : ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED));
        }
    }

    void apkFailed() { js("window.tvApkFailed && window.tvApkFailed()"); }
    private void js(String code) { web.evaluateJavascript(code, null); }

    // ---------- floating window (picture-in-picture) ----------
    private boolean pipOk() { return !isTv && Build.VERSION.SDK_INT >= 26 && getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE); }
    private PictureInPictureParams pipParams() {
        PictureInPictureParams.Builder b = new PictureInPictureParams.Builder().setAspectRatio(new Rational(16, 9));
        if (Build.VERSION.SDK_INT >= 31) b.setAutoEnterEnabled(playing).setSeamlessResizeEnabled(true);
        return b.build();
    }
    private void updatePip() { if (pipOk()) try { setPictureInPictureParams(pipParams()); } catch (Exception ignored) {} }
    private void goPip() { if (pipOk()) try { log("enter pip ok=" + enterPictureInPictureMode(pipParams())); } catch (Exception e) { log("pip error " + e); } }
    @Override protected void onUserLeaveHint() { super.onUserLeaveHint(); log("leave playing=" + playing + " pipOk=" + pipOk()); if (playing && Build.VERSION.SDK_INT < 31) goPip(); }
    @Override public void onPictureInPictureModeChanged(boolean pip, Configuration c) {
        super.onPictureInPictureModeChanged(pip, c);
        inPip = pip;
        log("pip=" + pip + " resumed=" + resumed);
        js("window.tvPip && window.tvPip(" + pip + ")");
        if (!pip && !resumed) pipLeftAt = System.currentTimeMillis();   // closed, or opened back to full screen (onResume tells)
    }

    // ---------- sound in the background (screen off / other apps): a foreground service keeps it alive ----------
    private void syncService() {
        if (isTv) return;
        Intent i = new Intent(this, PlaybackService.class).putExtra("name", playingName);
        try {
            if (playing) { if (Build.VERSION.SDK_INT >= 26) startForegroundService(i); else startService(i); }
            else stopService(i);
        } catch (Exception e) { log("service error " + e); }
    }
    void stopFromNotification() {
        runOnUiThread(() -> { js("window.tvStopBg && window.tvStopBg()"); playing = false; web.keepAlive = false; updatePip(); stopService(new Intent(this, PlaybackService.class)); });
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        int code = e.getKeyCode();
        boolean down = e.getAction() == KeyEvent.ACTION_DOWN;

        if (code == KeyEvent.KEYCODE_BACK || code == KeyEvent.KEYCODE_ESCAPE) {
            if (!down) {
                web.evaluateJavascript("window.tvBack ? window.tvBack() : false", result -> {
                    if (!"true".equals(result)) finish();
                });
            }
            return true;
        }

        int forward = 0;
        switch (code) {
            case KeyEvent.KEYCODE_CHANNEL_UP:   forward = 427; break;
            case KeyEvent.KEYCODE_CHANNEL_DOWN: forward = 428; break;
            case KeyEvent.KEYCODE_PROG_YELLOW:  forward = 405; break;
            case KeyEvent.KEYCODE_PROG_GREEN:   forward = 404; break;
            case KeyEvent.KEYCODE_PROG_RED:     forward = 403; break;
            case KeyEvent.KEYCODE_PROG_BLUE:    forward = 406; break;
            case KeyEvent.KEYCODE_MEDIA_REWIND: forward = 412; break;
            case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD: forward = 417; break;
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
            case KeyEvent.KEYCODE_MEDIA_PLAY:
            case KeyEvent.KEYCODE_MEDIA_PAUSE:  forward = 10252; break;
            case KeyEvent.KEYCODE_INFO:
            case KeyEvent.KEYCODE_MENU:         forward = 13; break;
        }
        if (forward != 0) {
            if (down && e.getRepeatCount() == 0) {
                if (forward == 13) js("window.tvKey && window.tvKey(70)");   // menu/info = favorite toggle
                else js("window.tvKey && window.tvKey(" + forward + ")");
            }
            return true;
        }
        return super.dispatchKeyEvent(e);
    }

    // screen off / app in the background while playing: the stream moves to the native player in the service (sound),
    // and back to the page when the app is on screen again
    void logPublic(String m) { log(m); }
    private void log(String m) { try { js("window.tvLog && window.tvLog(" + org.json.JSONObject.quote("android: " + m) + ")"); } catch (Exception ignored) {} }
    @Override protected void onStop() {
        super.onStop();
        boolean screenOn = true;
        try { screenOn = ((android.os.PowerManager) getSystemService(POWER_SERVICE)).isInteractive(); } catch (Exception ignored) {}
        log("onStop playing=" + playing + " pip=" + inPip + " screenOn=" + screenOn + " url=" + !playingUrl.isEmpty());
        if (isTv || !playing) return;
        if (inPip && screenOn) return;                          // the floating window is showing: the page keeps playing in it
        if (System.currentTimeMillis() - pipLeftAt < 1500) { stopFromNotification(); return; }   // the floating window was closed
        if (playingUrl.isEmpty()) return;
        js("window.tvBgHandoff && window.tvBgHandoff()");
        Intent i = new Intent(this, PlaybackService.class).setAction(PlaybackService.NATIVE).putExtra("url", playingUrl).putExtra("name", playingName);
        try { if (Build.VERSION.SDK_INT >= 26) startForegroundService(i); else startService(i); } catch (Exception ignored) {}
    }
    @Override protected void onStart() {
        super.onStart();
        if (PlaybackService.nativeOn) {
            try { startService(new Intent(this, PlaybackService.class).setAction(PlaybackService.HALT)); } catch (Exception ignored) {}
            PlaybackService.nativeOn = false;
            js("window.tvBgReturn && window.tvBgReturn()");
        }
    }
    @Override protected void onResume() { super.onResume(); resumed = true; hideSystemUi(); web.onResume(); js("window.tvResume && window.tvResume()"); }
    // on a phone that is playing, the page keeps running (floating window / sound); TVs pause as before
    @Override protected void onPause() { resumed = false; log("onPause playing=" + playing); if (isTv) { web.onPause(); if (nplayer != null && !nUrl.isEmpty()) { nStopNow(); js("window.tvNative && window.tvNative('stopped')"); } } super.onPause(); }
    @Override protected void onDestroy() { stopService(new Intent(this, PlaybackService.class)); instance = null; if (nplayer != null) nplayer.release(); if (web != null) web.destroy(); super.onDestroy(); }
}
