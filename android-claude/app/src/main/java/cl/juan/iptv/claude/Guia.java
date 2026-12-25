package cl.juan.iptv.claude;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

/** Que dan ahora y despues en cada canal (guia.json del servidor). Se guarda en el equipo y se renueva cada 2 horas. */
final class Guia {
    static final class Programa {
        final long ini, fin; final String titulo;
        Programa(long i, long f, String t) { ini = i; fin = f; titulo = t; }
        float avance() { return Math.max(0f, Math.min(1f, (System.currentTimeMillis() - ini) / (float) Math.max(1, fin - ini))); }
        int quedan() { return (int) Math.max(1, (fin - System.currentTimeMillis() + 59_999) / 60_000); }
    }

    private static final long VIGENCIA = 2 * 3600_000L;
    private static final ExecutorService hilo = Executors.newSingleThreadExecutor();
    private static final Handler ui = new Handler(Looper.getMainLooper());
    private static volatile Map<String, List<Programa>> porEnlace = new HashMap<>();
    private static long intento = 0;
    private static boolean leida = false;

    /** Lee lo guardado y, si esta viejo, baja la guia nueva. listo se llama en pantalla cada vez que hay datos nuevos. */
    static void cargar(Context c, final Runnable listo) {
        final File f = new File(c.getApplicationContext().getFilesDir(), "guia.json");
        hilo.execute(() -> {
            if (!leida) { leida = true; try { analizar(leer(f)); ui.post(listo); } catch (Exception ignored) { } }
            long ahora = System.currentTimeMillis();
            if (ahora - f.lastModified() < VIGENCIA || ahora - intento < 10 * 60_000L) return;
            intento = ahora;
            try {
                byte[] b = Datos.bajar(Datos.BASE + "guia.json", 15000);
                analizar(new String(b, "UTF-8"));
                File t = new File(f.getPath() + ".tmp");
                try (FileOutputStream o = new FileOutputStream(t)) { o.write(b); }
                if (!t.renameTo(f)) { f.delete(); t.renameTo(f); }
                ui.post(listo);
            } catch (Exception ignored) { }
        });
    }

    private static String leer(File f) throws Exception {
        try (InputStream in = new FileInputStream(f); ByteArrayOutputStream o = new ByteArrayOutputStream()) {
            byte[] b = new byte[16384]; int n;
            while ((n = in.read(b)) > 0) o.write(b, 0, n);
            return o.toString("UTF-8");
        }
    }

    private static void analizar(String s) throws Exception {
        JSONObject o = new JSONObject(s), p = o.getJSONObject("p"), c = o.getJSONObject("c");
        Map<String, List<Programa>> porId = new HashMap<>(), m = new HashMap<>();
        for (Iterator<String> it = p.keys(); it.hasNext(); ) {
            String k = it.next(); JSONArray a = p.getJSONArray(k); List<Programa> l = new ArrayList<>();
            for (int i = 0; i < a.length(); i++) { JSONArray x = a.getJSONArray(i); l.add(new Programa(x.getLong(0) * 60_000L, x.getLong(1) * 60_000L, x.getString(2))); }
            porId.put(k, l);
        }
        for (Iterator<String> it = c.keys(); it.hasNext(); ) { String u = it.next(); List<Programa> l = porId.get(c.getString(u)); if (l != null) m.put(u, l); }
        porEnlace = m;
    }

    /** Lo que esta al aire en este momento, o null. */
    static Programa ahora(Datos.Canal c) {
        List<Programa> l = porEnlace.get(c.u); long t = System.currentTimeMillis();
        if (l != null) for (Programa p : l) if (p.ini <= t && p.fin > t) return p;
        return null;
    }

    static List<Programa> despues(Datos.Canal c, int max) {
        List<Programa> r = new ArrayList<>(), l = porEnlace.get(c.u); long t = System.currentTimeMillis();
        if (l != null) for (Programa p : l) if (p.ini > t && r.size() < max) r.add(p);
        return r;
    }

    static String hora(long ms) { return new SimpleDateFormat("HH:mm", Locale.ROOT).format(new Date(ms)); }
}
