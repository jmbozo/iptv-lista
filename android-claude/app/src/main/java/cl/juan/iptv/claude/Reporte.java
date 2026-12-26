package cl.juan.iptv.claude;

import android.content.Context;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.FileReader;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Retroalimentación al núcleo: guarda lo que vio la app (ok, falla, estanca, decodifica) y lo envía por lotes al receptor.
 * Solo viajan la dirección del canal, el tipo de evento, la hora, el mecanismo y la versión de la app; si se cerró por un error, también cuál fue. Nada personal.
 */
final class Reporte {
    private static Reporte yo;
    private final File arch;
    private final Datos datos;
    private final String version;
    private final ExecutorService hilo = Executors.newSingleThreadExecutor();

    private Reporte(Context c, Datos d) { arch = new File(c.getApplicationContext().getFilesDir(), "reportes.jsonl"); datos = d; version = Orbita.version(c); hilo.execute(this::sumarCaida); }

    static synchronized Reporte de(Context c, Datos d) {
        if (yo == null) yo = new Reporte(c, d);
        return yo;
    }

    /** e = ok | falla | estanca | decodifica ; m = media3 */
    void add(final String url, final String e, final String m) { add(url, e, m, 0); }

    /** ms = tiempo hasta el primer cuadro (solo en eventos ok; 0 = sin dato). */
    void add(final String url, final String e, final String m, final long ms) {
        hilo.execute(() -> {
            try {
                JSONObject o = new JSONObject();
                o.put("u", url); o.put("e", e); o.put("t", System.currentTimeMillis()); o.put("m", m); o.put("a", "android"); o.put("v", version); if (ms > 0 && ("ok".equals(e) || "abre".equals(e))) o.put("ms", ms);
                synchronized (Reporte.this) {
                    List<String> l = leer();
                    l.add(o.toString());
                    if (l.size() > 3000) l = new ArrayList<>(l.subList(l.size() - 3000, l.size()));
                    escribir(l);
                }
            } catch (Exception ignored) { }
            enviarLote();
        });
    }

    /** Si la vez anterior la app se cerró por un error, lo suma a la cola. */
    private void sumarCaida() {
        File f = Orbita.archivo(arch.getParentFile()); if (!f.exists()) return;
        try (BufferedReader r = new BufferedReader(new FileReader(f))) {
            String s = r.readLine();
            if (s != null && s.length() > 2) synchronized (this) { List<String> l = leer(); l.add(s); escribir(l); }
        } catch (Exception ignored) { }
        f.delete();
    }

    void enviarAhora() { hilo.execute(this::enviarLote); }

    private List<String> leer() {
        List<String> l = new ArrayList<>();
        try (BufferedReader r = new BufferedReader(new FileReader(arch))) {
            String s; while ((s = r.readLine()) != null) if (s.length() > 2) l.add(s);
        } catch (Exception ignored) { }
        return l;
    }

    private void escribir(List<String> l) throws Exception {
        try (FileOutputStream o = new FileOutputStream(arch)) {
            for (String s : l) o.write((s + "\n").getBytes("UTF-8"));
        }
    }

    private void enviarLote() {
        try {
            String url = datos.urlReportes();
            if (url == null) return;
            List<String> l;
            synchronized (this) { l = leer(); }
            if (l.isEmpty()) return;
            int n = Math.min(200, l.size());
            StringBuilder sb = new StringBuilder("[");
            for (int i = 0; i < n; i++) { if (i > 0) sb.append(','); sb.append(l.get(i)); }
            sb.append(']');
            int code = Datos.enviar(url, sb.toString());
            if (code == 200) {
                synchronized (this) {
                    List<String> ahora = leer();
                    int k = Math.min(n, ahora.size());
                    escribir(new ArrayList<>(ahora.subList(k, ahora.size())));
                }
            }
        } catch (Exception e) {
            // Sin conexión con el PC o el túnel cambió de dirección: se queda en cola y se relee nucleo.json en la próxima sincronización.
        }
    }
}
