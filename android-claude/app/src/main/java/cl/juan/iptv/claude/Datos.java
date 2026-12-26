package cl.juan.iptv.claude;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.List;

/** Núcleo, catálogo corto y respaldos: baja solo lo que cambió, guarda en el equipo y abre al instante. */
final class Datos {
    static final String BASE = "https://jmbozo.github.io/iptv-lista/";

    static final class Canal {
        int i, k;
        int n;    // posicion en el catalogo del servidor: cambia entre rondas, solo sirve para pedir los respaldos
        String t, u, l, f, p, mp;
        boolean sinIdr;
        int sy; // año de estreno de la serie (para ordenar)
        String tp; // p = pelicula, s = capitulo de serie, null = en vivo (lo decide el servidor)
        String serie; // nombre de la serie si el titulo es 'Nombre - T1 E2'
        int temp, ep, y;
        int nota; // calificacion de TMDB en decimas (78 = 7,8); 0 = sin nota
        boolean muyVotada;
        boolean subtitulada; // no tiene audio en español
        boolean copia;       // otra copia de una pelicula que ya tiene tarjeta
        String x, tema; long ultimo; boolean explicito; // solo podcasts (tp = c): de que trata, tema y fecha del ultimo capitulo
        String z = ""; // para dormir: s = sonido que se repite sin fin, m = musica suave, h = podcast de historias o meditacion
        boolean podcast() { return "c".equals(tp); }
        boolean sinFin() { return "s".equals(z); }
        boolean suelto() { return "s".equals(z) || "m".equals(z); } // no tiene capitulos: no se anota por donde iba
        String nov; // por que esta en Novedades ("Estreno", "3 capítulos nuevos"); null = no esta
        boolean sumo; // la serie ya estaba y sumo capitulos
        String b; // imagen horizontal sin texto (TMDB), para portadas grandes
        boolean vod() { return serie != null || "p".equals(tp) || "s".equals(tp); }
        String nombre() { return serie != null ? serie : t; }
        int estreno() { return serie != null && sy > 0 ? sy : y; }
        String fondo() { return b == null ? null : "https://image.tmdb.org/t/p/w1280" + b; }
        String estrellas() { return nota > 0 ? "★ " + nota / 10 + "," + nota % 10 : ""; }
    }

    private java.util.Map<Integer, Canal> porIdMapa = new java.util.HashMap<>();

    static int clave(String u) {
        java.util.zip.CRC32 h = new java.util.zip.CRC32();
        h.update(u.getBytes(java.nio.charset.StandardCharsets.UTF_8));
        return Math.max(1, (int) (h.getValue() & 0x7fffffffL));
    }

    /** Sin tildes ni mayusculas, para comparar y buscar. */
    static String simple(String s) { return java.text.Normalizer.normalize(s, java.text.Normalizer.Form.NFD).replaceAll("\\p{M}+", "").toLowerCase(java.util.Locale.ROOT); }

    String categoria(Canal c) { return c.k >= 0 && c.k < cats.size() ? cats.get(c.k) : ""; }

    /** Genero de cine; si la categoria no es un genero (Estrenos, Años 2010...), solo dice que es. */
    String genero(Canal c) {
        String g = categoria(c);
        return g.isEmpty() || g.equals("Estrenos") || g.equals("Más películas") || g.equals("Clásicos") || g.startsWith("Años ") ? (c.serie != null ? "Serie" : "Película") : g;
    }

    Canal porId(int i) { return porIdMapa.get(i); }

    private static final java.util.regex.Pattern SERIE = java.util.regex.Pattern.compile("^(.+?)\\s*[-\u2013]\\s*T(\\d+)\\s*E(\\d+)\\s*$", java.util.regex.Pattern.CASE_INSENSITIVE);
    private java.util.Map<String, List<Canal>> series = new java.util.HashMap<>();
    volatile List<Canal> novedades = new ArrayList<>();

    /** Capitulos de una serie en orden de temporada y episodio. */
    List<Canal> episodios(String serie) {
        List<Canal> l = series.get(serie);
        return l == null ? new ArrayList<Canal>() : l;
    }

    List<Canal> canales = new ArrayList<>(); // lo que se lista
    List<Canal> todos = new ArrayList<>();   // con las otras copias de cada pelicula: para lo que ya se veia o estaba en Mi lista
    List<String> cats = new ArrayList<>();
    JSONObject nucleo;
    String rev = "";
    private JSONObject respaldos;
    private final Context ctx;

    Datos(Context c) { ctx = c.getApplicationContext(); }

    // ---- red ----
    static byte[] bajar(String u, int ms) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(u).openConnection();
        c.setConnectTimeout(ms); c.setReadTimeout(ms * 3);
        c.setRequestProperty("User-Agent", "IPTV-Claude/0.1");
        if (c.getResponseCode() != 200) throw new IOException("HTTP " + c.getResponseCode());
        try (InputStream in = c.getInputStream(); ByteArrayOutputStream o = new ByteArrayOutputStream(1 << 20)) {
            byte[] b = new byte[16384]; int n;
            while ((n = in.read(b)) > 0) o.write(b, 0, n);
            return o.toByteArray();
        } finally { c.disconnect(); }
    }

    static int enviar(String u, String json) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(u).openConnection();
        c.setConnectTimeout(8000); c.setReadTimeout(15000);
        c.setRequestMethod("POST"); c.setDoOutput(true);
        c.setRequestProperty("Content-Type", "application/json");
        try (OutputStream o = c.getOutputStream()) { o.write(json.getBytes("UTF-8")); }
        int code = c.getResponseCode();
        c.disconnect();
        return code;
    }

    // ---- disco ----
    private File arch(String n) { return new File(ctx.getFilesDir(), n); }

    private byte[] leer(String n) {
        try (InputStream in = new java.io.FileInputStream(arch(n)); ByteArrayOutputStream o = new ByteArrayOutputStream()) {
            byte[] b = new byte[16384]; int x;
            while ((x = in.read(b)) > 0) o.write(b, 0, x);
            return o.toByteArray();
        } catch (IOException e) { return null; }
    }

    private void guardar(String n, byte[] d) throws IOException {
        File t = arch(n + ".tmp");
        try (FileOutputStream o = new FileOutputStream(t)) { o.write(d); }
        if (!t.renameTo(arch(n))) { arch(n).delete(); t.renameTo(arch(n)); }
    }

    /** Lo guardado en el equipo. Devuelve false si todavía no hay nada. */
    boolean cargarLocal() {
        byte[] n = leer("nucleo.json"), c = leer("catalogo-corto.json");
        try { if (n != null) nucleo = new JSONObject(new String(n, "UTF-8")); } catch (Exception ignored) { }
        if (c == null) return false;
        try { analizar(new String(c, "UTF-8")); } catch (Exception e) { return false; }
        return !canales.isEmpty();
    }

    private void analizar(String texto) throws Exception {
        JSONObject o = new JSONObject(texto);
        List<String> cs = new ArrayList<>();
        JSONArray ca = o.getJSONArray("cats");
        for (int i = 0; i < ca.length(); i++) cs.add(ca.getString(i));
        JSONArray it = o.getJSONArray("items");
        List<Canal> lista = new ArrayList<>(it.length());
        for (int j = 0; j < it.length(); j++) {
            JSONObject x = it.getJSONObject(j);
            Canal c = new Canal();
            c.n = x.optInt("i", j); c.t = x.optString("t"); c.u = x.optString("u"); c.k = x.optInt("k", -1);
            c.l = x.optString("l", null); c.f = x.optString("f", null); c.p = x.optString("p", null);
            c.y = x.optInt("y", 0); c.sy = x.optInt("sy", 0); c.nota = x.optInt("ca", 0); c.muyVotada = x.optInt("cq", 0) == 1; c.b = x.optString("b", null);
            c.mp = x.optString("mp", null); c.sinIdr = x.optInt("d", 0) == 1;
            c.tp = x.optString("tp", null); c.subtitulada = x.optInt("su", 0) == 1; c.copia = x.optInt("du", 0) == 1;
            String sn = x.optString("sn", "");
            if (sn.length() > 0) { c.serie = sn; c.temp = x.optInt("st", 1); c.ep = x.optInt("se", 0); }
            if (c.t.length() > 0 && c.u.length() > 0) lista.add(c);
        }
        java.util.Map<String, List<Canal>> ss = new java.util.HashMap<>();
        for (Canal c : lista) if (c.serie != null) { List<Canal> l = ss.get(c.serie); if (l == null) { l = new ArrayList<>(); ss.put(c.serie, l); } l.add(c); }
        for (List<Canal> l : ss.values()) java.util.Collections.sort(l, (a, b) -> a.temp != b.temp ? a.temp - b.temp : a.ep - b.ep);
        series = ss;
        List<Canal> nv = new ArrayList<>(); JSONArray na = o.optJSONArray("nov"); // novedades de series, ya ordenadas por el nucleo
        for (int j = 0; na != null && j < na.length(); j++) {
            JSONObject x = na.optJSONObject(j); List<Canal> l = x == null ? null : ss.get(x.optString("s")); if (l == null) continue;
            Canal c = l.get(0); String e = x.optString("e"); int k = x.optInt("n", 0); c.sumo = k > 0;
            c.nov = e.equals("e") ? "Estreno" : e.equals("c") ? k == 1 ? "1 capítulo nuevo" : k > 99 ? "+" + k + " capítulos" : k + " capítulos nuevos" : "Recién agregada"; nv.add(c);
        }
        novedades = nv;
        java.util.Map<Integer, Canal> pi = new java.util.HashMap<>();
        // Numero propio de cada titulo, sacado de su enlace: no cambia aunque el catalogo se reordene (favoritos y avance dependen de el).
        for (Canal c : lista) { int k = clave(c.u); while (pi.containsKey(k)) k = k == Integer.MAX_VALUE ? 1 : k + 1; c.i = k; pi.put(k, c); }
        porIdMapa = pi;
        List<Canal> vis = new ArrayList<>(lista.size()); for (Canal c : lista) if (!c.copia) vis.add(c);
        cats = cs; todos = lista; canales = vis;
        rev = nucleo != null ? nucleo.optJSONObject("catalogo") != null ? nucleo.getJSONObject("catalogo").optString("rev", "") : "" : "";
    }

    /** Pregunta al núcleo si hay catálogo nuevo y lo baja solo si cambió. Devuelve true si hubo cambio. */
    boolean sincronizar() {
        try {
            byte[] nb = bajar(BASE + "nucleo.json", 15000);
            JSONObject n = new JSONObject(new String(nb, "UTF-8"));
            String nueva = n.getJSONObject("catalogo").optString("rev", "");
            String actual = nucleo != null && nucleo.optJSONObject("catalogo") != null ? nucleo.getJSONObject("catalogo").optString("rev", "") : "";
            boolean hayCatalogo = arch("catalogo-corto.json").exists();
            guardar("nucleo.json", nb);
            nucleo = n;
            if (hayCatalogo && nueva.equals(actual)) return false;
            byte[] cb = bajar(BASE + "catalogo-corto.json", 30000);
            String txt = new String(cb, "UTF-8");
            analizar(txt);
            guardar("catalogo-corto.json", cb);
            respaldos = null;
            arch("catalogo-respaldos.json").delete();
            return true;
        } catch (Exception e) { return false; }
    }

    int cadaMin() {
        try { return Math.max(10, nucleo.getJSONObject("sync").optInt("revisarCadaMin", 12)); } catch (Exception e) { return 12; }
    }

    JSONObject reproduccion() {
        try { return nucleo.getJSONObject("reproduccion"); } catch (Exception e) { return new JSONObject(); }
    }

    /** Búsqueda urgente: el núcleo prueba en el momento otras copias de una película que no carga. Vacía si no hay o no contesta. Fuera del hilo principal. */
    List<String> otraCopia(String u) {
        List<String> r = new ArrayList<>(); String url = urlReportes(); if (url == null || !url.endsWith("/reporte")) return r;
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(url.substring(0, url.length() - 8) + "/otra").openConnection();
            c.setConnectTimeout(8000); c.setReadTimeout(30000); c.setRequestMethod("POST"); c.setDoOutput(true); c.setRequestProperty("Content-Type", "application/json");
            try (OutputStream o = c.getOutputStream()) { o.write(new JSONObject().put("u", u).toString().getBytes("UTF-8")); }
            if (c.getResponseCode() != 200) return r;
            java.io.ByteArrayOutputStream b = new java.io.ByteArrayOutputStream(); byte[] q = new byte[4096]; int n;
            try (java.io.InputStream e = c.getInputStream()) { while ((n = e.read(q)) > 0 && b.size() < 65536) b.write(q, 0, n); }
            JSONArray l = new JSONObject(b.toString("UTF-8")).optJSONArray("urls");
            for (int i = 0; l != null && i < l.length() && r.size() < 5; i++) { String x = l.optString(i, ""); if (x.startsWith("http://") || x.startsWith("https://")) r.add(x); }
        } catch (Exception e) { /* sin PC no hay búsqueda urgente: sigue con lo que hay */ } finally { if (c != null) c.disconnect(); }
        return r;
    }

    String urlReportes() {
        try {
            String u = nucleo.getJSONObject("reportes").optString("url", "");
            return u.startsWith("https://") ? u : null;
        } catch (Exception e) { return null; }
    }

    /** Segundas fuentes del canal (se bajan la primera vez que hacen falta). */
    synchronized List<String> respaldosDe(int id) {
        List<String> r = new ArrayList<>();
        Canal de = porId(id);
        if (de == null) return r;
        final int i = de.n;
        try {
            if (respaldos == null) {
                byte[] b = leer("catalogo-respaldos.json");
                if (b == null) { b = bajar(BASE + "catalogo-respaldos.json", 30000); guardar("catalogo-respaldos.json", b); }
                respaldos = new JSONObject(new String(b, "UTF-8"));
            }
            JSONArray a = respaldos.optJSONArray(String.valueOf(i));
            if (a != null) for (int j = 0; j < a.length(); j++) r.add(a.getString(j));
        } catch (Exception ignored) { }
        return r;
    }
}
