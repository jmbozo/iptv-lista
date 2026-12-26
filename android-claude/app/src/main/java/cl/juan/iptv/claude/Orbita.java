package cl.juan.iptv.claude;

import android.app.ActivityManager;
import android.app.Application;
import android.app.ApplicationExitInfo;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.util.List;

/**
 * Si la app se cierra por un error, deja escrito cuál fue; Reporte lo manda la próxima vez que se abra.
 * Va la clase del error y en qué línea de la app ocurrió, sin el mensaje (podría llevar direcciones).
 */
public final class Orbita extends Application {
    static File archivo(File dir) { return new File(dir, "caida.json"); }

    static String version(Context c) {
        try { return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionName; } catch (Exception e) { return "0.0"; }
    }

    @Override public void onCreate() {
        super.onCreate();
        final Thread.UncaughtExceptionHandler antes = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((h, e) -> {
            try { anotar(describir(e), System.currentTimeMillis()); } catch (Throwable ignored) { }
            if (antes != null) antes.uncaughtException(h, e); // Android la cierra como siempre
        });
        try { revisarSalida(); } catch (Throwable ignored) { }
    }

    static String describir(Throwable e) {
        Throwable t = e; int n = 0; while (t.getCause() != null && t.getCause() != t && n++ < 5) t = t.getCause();
        StringBuilder s = new StringBuilder(t.getClass().getSimpleName()); int k = 0;
        for (StackTraceElement x : t.getStackTrace()) {
            boolean mia = x.getClassName().startsWith("cl.juan.iptv.claude");
            if (k == 0 || mia) { s.append(k == 0 ? " en " : " < ").append(x.getClassName().replaceAll("^.*\\.", "")).append('.').append(x.getMethodName()).append(':').append(x.getLineNumber()); if (++k > 4) break; }
        }
        return s.length() > 300 ? s.substring(0, 300) : s.toString();
    }

    private void anotar(String que, long t) throws Exception {
        JSONObject o = new JSONObject(); o.put("e", "caida"); o.put("a", "android"); o.put("v", version(this)); o.put("t", t); o.put("x", que);
        try (FileOutputStream f = new FileOutputStream(archivo(getFilesDir()))) { f.write((o + "\n").getBytes("UTF-8")); }
    }

    /** Lo que el aviso anterior no alcanza a ver: que se congelara o que cayera el reproductor (Android 11 en adelante). */
    private void revisarSalida() throws Exception {
        if (Build.VERSION.SDK_INT < 30) return;
        List<ApplicationExitInfo> l = ((ActivityManager) getSystemService(ACTIVITY_SERVICE)).getHistoricalProcessExitReasons(null, 0, 1);
        if (l.isEmpty()) return;
        ApplicationExitInfo s = l.get(0); SharedPreferences p = getSharedPreferences("caidas", MODE_PRIVATE);
        if (s.getTimestamp() <= p.getLong("vista", 0)) return;
        p.edit().putLong("vista", s.getTimestamp()).apply();
        int r = s.getReason();
        if (r == ApplicationExitInfo.REASON_ANR) anotar("Se congelo", s.getTimestamp());
        else if (r == ApplicationExitInfo.REASON_CRASH_NATIVE) anotar("Cayo una pieza nativa", s.getTimestamp());
    }
}
