package cl.juan.iptv.claude;

import android.app.Activity;
import android.app.Dialog;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageInstaller;
import android.graphics.drawable.ColorDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.view.Window;
import android.widget.TextView;

import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;

/**
 * Version nueva de Órbita. El nucleo dice cual es la ultima (nucleo.json, campo app.android); aqui se avisa, se baja y se entrega a Android,
 * que siempre pide confirmar y solo acepta un APK con la misma firma. Solo se baja de las versiones publicadas del proyecto y con su huella SHA-256.
 */
final class Actualizar {
    private static final String ORIGEN = "https://github.com/jmbozo/iptv-lista/releases/download/", ACCION = "cl.juan.iptv.claude.INSTALAR";
    private static final long ESPERA = 24 * 3600_000L; // "Mas tarde" = no volver a preguntar en un dia
    private static boolean mostrado, enCurso;

    static void avisar(final Activity a, JSONObject nucleo) {
        if (mostrado || enCurso || nucleo == null || a.isFinishing() || !a.hasWindowFocus()) return;
        JSONObject app = nucleo.optJSONObject("app"); final JSONObject v = app == null ? null : app.optJSONObject("android");
        if (v == null || !v.optString("url").startsWith(ORIGEN) || v.optString("sha256").length() != 64 || v.optInt("codigo") <= instalada(a)) return;
        final SharedPreferences p = a.getSharedPreferences("actualizar", Context.MODE_PRIVATE);
        if (System.currentTimeMillis() - p.getLong("tarde", 0) < ESPERA) return;
        mostrado = true;
        Hoja.abrir(a, "Órbita " + v.optString("nombre") + " está lista", new String[]{"Actualizar ahora", "Más tarde"}, -1, i -> {
            if (i == 0) bajar(a, v); else p.edit().putLong("tarde", System.currentTimeMillis()).apply();
        });
    }

    private static int instalada(Context c) {
        try { return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionCode; } catch (Exception e) { return Integer.MAX_VALUE; }
    }

    private static void bajar(final Activity a, final JSONObject v) {
        enCurso = true;
        final Handler ui = new Handler(Looper.getMainLooper());
        final TextView t = Ui.texto(a, "Descargando la actualización…", Ui.CUERPO, Ui.TEXTO, false);
        int m = Ui.dp(a, 24); t.setPadding(m, m, m, m); t.setBackground(Ui.forma(a, Ui.PANEL, 16));
        final Dialog d = new Dialog(a); d.requestWindowFeature(Window.FEATURE_NO_TITLE); d.setContentView(t); d.setCancelable(false);
        if (d.getWindow() != null) d.getWindow().setBackgroundDrawable(new ColorDrawable(0));
        d.show();
        new Thread(() -> {
            String error = null;
            File f = new File(a.getCacheDir(), "orbita.apk");
            try {
                descargar(v, f, x -> ui.post(() -> t.setText("Descargando la actualización… " + x + " %")));
                instalar(a.getApplicationContext(), f);
            } catch (Exception e) { error = "No se pudo actualizar. Revisa la conexión e inténtalo más tarde."; }
            f.delete();
            final String fin = error;
            ui.post(() -> { enCurso = false; if (!a.isFinishing() && !a.isDestroyed()) d.dismiss(); if (fin != null) decir(a, fin); });
        }).start();
    }

    private interface Avance { void va(int por); }

    private static void descargar(JSONObject v, File f, Avance av) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(v.getString("url")).openConnection();
        c.setConnectTimeout(15000); c.setReadTimeout(30000);
        try {
            if (c.getResponseCode() != 200) throw new IOException("HTTP " + c.getResponseCode());
            MessageDigest h = MessageDigest.getInstance("SHA-256");
            long total = Math.max(1, v.optLong("bytes", c.getContentLength())), va = 0; int dicho = -1;
            try (InputStream in = c.getInputStream(); OutputStream o = new FileOutputStream(f)) {
                byte[] b = new byte[65536]; int n;
                while ((n = in.read(b)) > 0) {
                    o.write(b, 0, n); h.update(b, 0, n); va += n;
                    int por = (int) Math.min(100, va * 100 / total); if (por != dicho) { dicho = por; av.va(por); }
                }
            }
            StringBuilder s = new StringBuilder(); for (byte x : h.digest()) s.append(String.format("%02x", x & 255));
            if (!s.toString().equalsIgnoreCase(v.getString("sha256"))) throw new IOException("huella distinta");
        } finally { c.disconnect(); }
    }

    private static void instalar(Context c, File f) throws IOException {
        PackageInstaller pi = c.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams p = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        p.setAppPackageName(c.getPackageName());
        int id = pi.createSession(p);
        try (PackageInstaller.Session s = pi.openSession(id)) {
            try (InputStream in = new FileInputStream(f); OutputStream o = s.openWrite("orbita", 0, f.length())) {
                byte[] b = new byte[65536]; int n; while ((n = in.read(b)) > 0) o.write(b, 0, n);
                s.fsync(o);
            }
            BroadcastReceiver r = new BroadcastReceiver() {
                @Override public void onReceive(Context x, Intent i) {
                    int e = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
                    if (e == PackageInstaller.STATUS_PENDING_USER_ACTION) { // Android muestra su propia pantalla de confirmacion
                        Intent q = i.getParcelableExtra(Intent.EXTRA_INTENT);
                        try { if (q != null) { x.startActivity(q.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); return; } } catch (Exception ignored) { }
                    }
                    try { x.unregisterReceiver(this); } catch (Exception ignored) { }
                    if (e != PackageInstaller.STATUS_SUCCESS && e != PackageInstaller.STATUS_FAILURE_ABORTED) decir(x, "Android no pudo instalar la actualización.");
                }
            };
            if (Build.VERSION.SDK_INT >= 33) c.registerReceiver(r, new IntentFilter(ACCION), Context.RECEIVER_NOT_EXPORTED); else c.registerReceiver(r, new IntentFilter(ACCION));
            // Android escribe el resultado dentro del aviso, por eso debe poder modificarlo.
            int marca = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
            s.commit(PendingIntent.getBroadcast(c, id, new Intent(ACCION).setPackage(c.getPackageName()), marca).getIntentSender());
        } catch (IOException | RuntimeException e) { try { pi.abandonSession(id); } catch (Exception ignored) { } throw e; }
    }

    private static void decir(Context c, String t) { android.widget.Toast.makeText(c, t, android.widget.Toast.LENGTH_LONG).show(); }
}
