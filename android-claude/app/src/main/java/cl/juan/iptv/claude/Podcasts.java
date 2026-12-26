package cl.juan.iptv.claude;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Podcasts del nucleo. podcasts.json trae el indice con sus filas ya ordenadas y se baja solo si cambio su revision;
 * los capitulos de cada uno (podcasts/&lt;i&gt;.json) se piden al abrirlo. Lo escuchado vive solo en este equipo.
 */
final class Podcasts {
    static final class Fila { String titulo; boolean puesto, noche; final List<Datos.Canal> items = new ArrayList<>(); }

    static final class Cap {
        int i, seg; String t, u, x; long d;
        static Cap de(JSONObject o) {
            Cap c = new Cap(); c.i = o.optInt("i"); c.t = o.optString("t"); c.u = o.optString("u"); c.x = o.optString("x"); c.seg = o.optInt("s"); c.d = o.optLong("d") * 60_000L; return c;
        }
        JSONObject json() throws org.json.JSONException { return new JSONObject().put("i", i).put("t", t).put("u", u).put("x", x).put("s", seg).put("d", d / 60_000L); }
    }

    interface Al { void con(List<Cap> l, boolean error); }

    static volatile List<Datos.Canal> todos = new ArrayList<>();
    static volatile List<Fila> filas = new ArrayList<>();
    private static volatile Map<Integer, Datos.Canal> por = new HashMap<>();
    private static final ExecutorService hilo = Executors.newFixedThreadPool(2);
    private static final Handler ui = new Handler(Looper.getMainLooper());

    static Datos.Canal porId(int i) { return por.get(i); }

    // ---- indice ----
    /** Lo guardado en el equipo. */
    static synchronized void cargar(Context c) {
        if (!todos.isEmpty()) return;
        try { analizar(leer(new File(c.getFilesDir(), "podcasts.json"))); } catch (Exception ignored) { }
    }

    /** Fuera de la pantalla: baja el indice si el nucleo trae otra revision. Devuelve true si cambio. */
    static synchronized boolean sincronizar(Context c, JSONObject nucleo) {
        JSONObject p = nucleo == null ? null : nucleo.optJSONObject("podcasts"); if (p == null) return false;
        SharedPreferences sp = c.getSharedPreferences("podcasts", Context.MODE_PRIVATE); String rev = p.optString("rev");
        if (!todos.isEmpty() && rev.equals(sp.getString("rev", ""))) return false;
        try {
            byte[] b = Datos.bajar(Datos.BASE + "podcasts.json", 15000);
            analizar(new String(b, "UTF-8")); guardar(new File(c.getFilesDir(), "podcasts.json"), b);
            sp.edit().putString("rev", rev).apply();
            return true;
        } catch (Exception e) { return false; }
    }

    private static void analizar(String txt) throws Exception {
        JSONObject o = new JSONObject(txt); JSONArray a = o.getJSONArray("items"), g = o.getJSONArray("temas"), fs = o.getJSONArray("filas");
        List<Datos.Canal> l = new ArrayList<>(); Map<Integer, Datos.Canal> m = new HashMap<>(); List<Fila> r = new ArrayList<>();
        for (int k = 0; k < a.length(); k++) { Datos.Canal c = canal(a.getJSONObject(k)); if (c.tema == null) c.tema = g.optString(a.getJSONObject(k).optInt("g", -1), ""); l.add(c); m.put(c.i, c); }
        for (int k = 0; k < fs.length(); k++) {
            JSONObject f = fs.getJSONObject(k); JSONArray is = f.getJSONArray("i"); Fila n = new Fila(); n.titulo = f.getString("t"); n.puesto = "puesto".equals(f.optString("k")); n.noche = f.optInt("n") == 1;
            for (int q = 0; q < is.length(); q++) { int x = is.getInt(q); if (x >= 0 && x < l.size()) n.items.add(l.get(x)); }
            if (!n.items.isEmpty()) r.add(n);
        }
        if (l.isEmpty()) throw new IOException("sin podcasts");
        todos = l; por = m; filas = r;
    }

    private static Datos.Canal canal(JSONObject o) {
        Datos.Canal c = new Datos.Canal(); c.tp = "c"; c.k = -1; c.i = o.optInt("i"); c.t = o.optString("t"); c.p = o.optString("a"); c.l = o.optString("l"); c.x = o.optString("x");
        c.ultimo = o.optLong("d") * 60_000L; c.explicito = o.optInt("e") == 1; c.z = o.optString("z"); c.tema = o.has("tema") ? o.optString("tema") : null; return c;
    }

    // ---- para dormir ----
    /** Desde las 21:00 y hasta las 6:00 lo de dormir sube a Inicio. */
    static boolean esNoche() { int h = Calendar.getInstance().get(Calendar.HOUR_OF_DAY); return h >= 21 || h < 6; }
    /** Una muestra de cada fila de noche, alternadas: sonido, musica, historia, meditacion. */
    static List<Datos.Canal> deNoche() {
        List<Datos.Canal> r = new ArrayList<>(); List<Fila> fs = new ArrayList<>(); int m = 0;
        for (Fila f : filas) if (f.noche) { fs.add(f); m = Math.max(m, f.items.size()); }
        for (int k = 0; k < m; k++) for (Fila f : fs) if (k < f.items.size()) r.add(f.items.get(k));
        return r;
    }

    // ---- capitulos ----
    /** Entrega primero lo guardado (si hay) y despues lo nuevo. */
    static void caps(Context cx, final Datos.Canal p, final Al al) {
        final File dir = new File(cx.getApplicationContext().getFilesDir(), "pod"), f = new File(dir, p.i + ".json");
        hilo.execute(() -> {
            List<Cap> l = new ArrayList<>();
            try { l = lista(leer(f)); final List<Cap> g = l; ui.post(() -> al.con(g, false)); } catch (Exception ignored) { }
            if (!l.isEmpty() && !p.suelto() && l.get(0).d >= p.ultimo) return;
            try {
                byte[] b = Datos.bajar(Datos.BASE + "podcasts/" + p.i + ".json", 15000); final List<Cap> n = lista(new String(b, "UTF-8"));
                dir.mkdirs(); guardar(f, b); ui.post(() -> al.con(n, false));
            } catch (Exception e) { if (l.isEmpty()) ui.post(() -> al.con(new ArrayList<Cap>(), true)); }
        });
    }

    private static List<Cap> lista(String txt) throws Exception {
        JSONArray a = new JSONObject(txt).getJSONArray("caps"); List<Cap> l = new ArrayList<>();
        for (int k = 0; k < a.length(); k++) l.add(Cap.de(a.getJSONObject(k)));
        if (l.isEmpty()) throw new IOException("sin capítulos");
        return l;
    }

    private static String leer(File f) throws IOException {
        try (InputStream in = new FileInputStream(f); ByteArrayOutputStream o = new ByteArrayOutputStream()) { byte[] b = new byte[16384]; int n; while ((n = in.read(b)) > 0) o.write(b, 0, n); return o.toString("UTF-8"); }
    }
    private static void guardar(File f, byte[] b) throws IOException {
        File t = new File(f.getPath() + ".tmp"); try (FileOutputStream o = new FileOutputStream(t)) { o.write(b); }
        if (!t.renameTo(f)) { f.delete(); t.renameTo(f); }
    }

    // ---- lo que se dice de un capitulo ----
    static String fecha(long d) {
        if (d <= 0) return "";
        Calendar h = Calendar.getInstance(), c = Calendar.getInstance(); c.setTimeInMillis(d);
        if (h.get(Calendar.YEAR) == c.get(Calendar.YEAR) && h.get(Calendar.DAY_OF_YEAR) == c.get(Calendar.DAY_OF_YEAR)) return "Hoy";
        h.add(Calendar.DAY_OF_YEAR, -1); if (h.get(Calendar.YEAR) == c.get(Calendar.YEAR) && h.get(Calendar.DAY_OF_YEAR) == c.get(Calendar.DAY_OF_YEAR)) return "Ayer";
        return new java.text.SimpleDateFormat(Calendar.getInstance().get(Calendar.YEAR) == c.get(Calendar.YEAR) ? "d 'de' MMMM" : "d 'de' MMMM 'de' yyyy", new java.util.Locale("es")).format(new java.util.Date(d));
    }
    static String minutos(long seg) { long m = Math.max(1, Math.round(seg / 60f)); return m < 60 ? m + " min" : m / 60 + " h" + (m % 60 > 0 ? " " + m % 60 + " min" : ""); }
    static String reloj(long ms) { long s = Math.max(0, ms / 1000), m = s / 60; return (m >= 60 ? m / 60 + ":" + dos(m % 60) : String.valueOf(m)) + ":" + dos(s % 60); }
    private static String dos(long n) { return n < 10 ? "0" + n : String.valueOf(n); }

    // ---- memoria de lo escuchado ----
    static final class Reciente { Datos.Canal pod; Cap cap; }

    static final class Memoria {
        private final SharedPreferences sp;
        Memoria(Context c) { sp = c.getApplicationContext().getSharedPreferences("podcasts", Context.MODE_PRIVATE); }
        long pos(int cap) { return sp.getLong("p" + cap, 0); }
        float avance(int cap) { long d = sp.getLong("d" + cap, 0), p = pos(cap); return d > 0 && p > 5000 ? Math.min(1f, p / (float) d) : 0f; }
        void guardar(int cap, long p, long d) { if (d > 0) sp.edit().putLong("p" + cap, p).putLong("d" + cap, d).apply(); }
        boolean oido(int cap) { return sp.getBoolean("v" + cap, false); }
        void marcar(int cap, boolean si) { SharedPreferences.Editor e = sp.edit().remove("p" + cap).remove("d" + cap); if (si) e.putBoolean("v" + cap, true); else e.remove("v" + cap); e.apply(); }
        String falta(Cap c) { long d = sp.getLong("d" + c.i, 0); return d > 0 ? "Quedan " + minutos((d - pos(c.i)) / 1000) : c.seg > 0 ? minutos(c.seg) : ""; }
        float velocidad() { return sp.getFloat("vel", 1f); }
        void velocidad(float v) { sp.edit().putFloat("vel", v).apply(); }
        boolean silencios() { return sp.getBoolean("sil", false); }
        void silencios(boolean b) { sp.edit().putBoolean("sil", b).apply(); }

        /** Un podcast por tarjeta, el ultimo escuchado primero. Guarda lo justo para seguir sin esperar el indice. */
        void reciente(Datos.Canal p, Cap c) {
            try {
                JSONArray a = new JSONArray().put(new JSONObject().put("c", new JSONObject().put("i", p.i).put("t", p.t).put("a", p.p).put("l", p.l).put("x", p.x).put("z", p.z).put("tema", p.tema == null ? "" : p.tema).put("d", p.ultimo / 60_000L)).put("e", c.json())), v = new JSONArray(sp.getString("rec", "[]"));
                for (int k = 0; k < v.length() && a.length() < 20; k++) if (v.getJSONObject(k).getJSONObject("c").optInt("i") != p.i) a.put(v.getJSONObject(k));
                sp.edit().putString("rec", a.toString()).apply();
            } catch (Exception ignored) { }
        }
        List<Reciente> recientes() {
            List<Reciente> l = new ArrayList<>();
            try {
                JSONArray a = new JSONArray(sp.getString("rec", "[]"));
                for (int k = 0; k < a.length(); k++) { Reciente r = new Reciente(); r.pod = canal(a.getJSONObject(k).getJSONObject("c")); Datos.Canal n = porId(r.pod.i); if (n != null) r.pod = n; r.cap = Cap.de(a.getJSONObject(k).getJSONObject("e")); l.add(r); }
            } catch (Exception ignored) { }
            return l;
        }
        Reciente recienteDe(int pod) { for (Reciente r : recientes()) if (r.pod.i == pod) return r; return null; }
        String firma() { StringBuilder s = new StringBuilder(); for (Reciente r : recientes()) s.append(r.cap.i).append(oido(r.cap.i)).append(','); List<Reciente> l = recientes(); return s + (l.isEmpty() ? "" : String.valueOf(pos(l.get(0).cap.i))); }

        /** Que sigue despues de l[k]: el mas nuevo siguiente sin escuchar (historias en orden) o, si no hay, uno anterior sin escuchar. -1 = nada. */
        int sigue(List<Cap> l, int k) {
            for (int j = k - 1; j >= 0; j--) if (!oido(l.get(j).i)) return j;
            for (int j = k + 1; j < l.size(); j++) if (!oido(l.get(j).i)) return j;
            return -1;
        }
    }
}
