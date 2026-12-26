package com.hila.livetv;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/** Downloads a newer app (from the app's own release address only) and opens Android's installer for it. */
final class Updater {
    static void install(Activity a, String url) {
        try {
            if (!url.startsWith("https://hilajamal.github.io/") && !url.startsWith("https://github.com/hilajamal/")) return;
            File dir = new File(a.getCacheDir(), "apk"); dir.mkdirs();
            File f = new File(dir, "update.apk"), part = new File(dir, "part" + System.nanoTime());
            HttpURLConnection c = null; URL u = new URL(url);
            for (int i = 0; i < 6; i++) {                                // follow GitHub's redirects to the file
                c = (HttpURLConnection) u.openConnection(); c.setInstanceFollowRedirects(false);
                c.setConnectTimeout(15000); c.setReadTimeout(30000);
                int code = c.getResponseCode();
                if (code >= 300 && code < 400) { u = new URL(u, c.getHeaderField("Location")); c.disconnect(); continue; }
                break;
            }
            if (c.getResponseCode() != 200) throw new java.io.IOException("http " + c.getResponseCode());
            long want = c.getContentLength(), got = 0;
            try (InputStream in = c.getInputStream(); FileOutputStream out = new FileOutputStream(part)) {
                byte[] b = new byte[65536]; int n; while ((n = in.read(b)) > 0) { out.write(b, 0, n); got += n; }
            }
            // only a whole, readable package reaches Android's installer
            if (want > 0 && got != want || a.getPackageManager().getPackageArchiveInfo(part.getPath(), 0) == null) { part.delete(); throw new java.io.IOException("damaged file " + got + "/" + want); }
            f.delete(); if (!part.renameTo(f)) throw new java.io.IOException("rename");
            Uri uri = Build.VERSION.SDK_INT >= 24 ? androidx.core.content.FileProvider.getUriForFile(a, a.getPackageName() + ".files", f) : Uri.fromFile(f);
            Intent i = new Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            a.runOnUiThread(() -> { try { a.startActivity(i); } catch (Exception e) { ((MainActivity) a).logPublic("install error " + e); } });
        } catch (Exception e) { a.runOnUiThread(() -> { ((MainActivity) a).logPublic("update download error " + e); ((MainActivity) a).apkFailed(); }); }
    }
}
