package app.asena.music;

import android.content.Context;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/** Your own room: the PC app's room server, running inside the app on Node.js for Android (nodejs-mobile).
 *  Node can only start once per process, so it runs until the app is closed. */
final class NodeRunner {
    static native int start(String[] args);
    static boolean started;

    static synchronized void ensure(final Context app) {
        if (started) return;
        started = true;
        final File files = app.getFilesDir(), dir = new File(files, "node"), data = new File(files, "room");
        data.mkdirs();
        new File(data, "host-url.txt").delete(); new File(data, "errors.txt").delete();
        new Thread(null, new Runnable() { public void run() {
            try {
                // unpack the server from the APK after every install or update
                String ver = String.valueOf(app.getPackageManager().getPackageInfo(app.getPackageName(), 0).lastUpdateTime);
                File mark = new File(dir, ".installed");
                if (!ver.equals(read(mark))) { wipe(dir); unzip(app.getAssets().open("node.zip"), dir); write(mark, ver); }
                System.loadLibrary("node");
                System.loadLibrary("asenanode");
                start(new String[] { "node", new File(dir, "main.js").getAbsolutePath(), data.getAbsolutePath() });
                write(new File(data, "host-url.txt"), "ERR stopped. " + read(new File(data, "errors.txt")));
            } catch (Throwable e) { write(new File(data, "host-url.txt"), "ERR " + e); }
        } }, "node", 32L << 20).start(); // V8 wants a big stack
    }

    /** your room's address once it's running, "ERR ..." if it couldn't start, "" while starting */
    static String hostUrl(Context app) { return read(new File(app.getFilesDir(), "room/host-url.txt")).trim(); }

    static void unzip(InputStream in, File dir) throws Exception {
        String root = dir.getCanonicalPath() + File.separator;
        ZipInputStream z = new ZipInputStream(in);
        byte[] buf = new byte[65536];
        for (ZipEntry e; (e = z.getNextEntry()) != null; ) {
            File f = new File(dir, e.getName());
            if (!f.getCanonicalPath().startsWith(root)) continue;
            if (e.isDirectory()) { f.mkdirs(); continue; }
            f.getParentFile().mkdirs();
            OutputStream o = new FileOutputStream(f);
            for (int n; (n = z.read(buf)) > 0; ) o.write(buf, 0, n);
            o.close();
        }
        z.close();
    }
    static void wipe(File f) { File[] l = f.listFiles(); if (l != null) for (File x : l) wipe(x); f.delete(); }
    static String read(File f) {
        try { InputStream in = new FileInputStream(f); byte[] b = new byte[(int) f.length()]; int n = in.read(b); in.close(); return new String(b, 0, Math.max(n, 0), "UTF-8"); }
        catch (Exception e) { return ""; }
    }
    static void write(File f, String s) { try { OutputStream o = new FileOutputStream(f); o.write(s.getBytes("UTF-8")); o.close(); } catch (Exception e) {} }
}
