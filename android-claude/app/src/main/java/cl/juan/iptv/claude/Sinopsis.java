package cl.juan.iptv.claude;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.text.Normalizer;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Locale;
import java.util.Set;

/**
 * Sinopsis desde Wikipedia en español (API abierta, sin clave). Se consulta al abrir la ficha y se guarda en el equipo.
 * Solo acepta una pagina cuyo titulo coincide con el del catalogo y que habla de una pelicula o serie; si no, no muestra nada.
 */
final class Sinopsis {
    private static final Set<String> FALLOS = new HashSet<>(); // en esta sesion no se repiten las que no aparecieron

    private static final java.util.regex.Pattern TRAMA = java.util.regex.Pattern.compile("cuenta la|narra|relata|sigue a |sigue la |sigue las |trata de (?!una? (?:adaptaci|serie|pel|remake|secuela|precuela|versi))|trata sobre|gira en torno|ambientad[ao] en|la trama|la historia (?:sigue|gira|se )", java.util.regex.Pattern.CASE_INSENSITIVE);

    /** Limpia notas y parentesis, pone la trama antes que los creditos y corta en una oracion completa. */
    static String limpiar(String s) {
        for (int i = 0; i < 3; i++) s = s.replaceAll("\\s*\\([^()]*\\)", "").replaceAll("\\s*\\[[^\\[\\]]*\\]", "");
        s = s.replaceAll("[\u200B\u200C\u200D\uFEFF]", "");
        s = s.replaceAll("\\s+([,.;:])", "$1").replaceAll("\\s+", " ").trim();
        StringBuilder trama = new StringBuilder(), resto = new StringBuilder();
        for (String o : s.split("(?<=[\\p{L}\\d»\"]{2}\\.) (?=[\\p{Lu}¿¡«\"])")) (TRAMA.matcher(o).find() ? trama : resto).append(o).append(' ');
        s = (trama.toString() + resto).trim();
        if (s.length() <= 600) return s;
        int f = s.lastIndexOf(". ", 600);
        return f > 200 ? s.substring(0, f + 1) : s.substring(0, s.lastIndexOf(' ', 600)) + "…";
    }

    /** Texto guardado o null. */
    static String guardada(Context c, String nombre) {
        SharedPreferences sp = c.getApplicationContext().getSharedPreferences("sinopsis", Context.MODE_PRIVATE);
        return sp.getString(clave(nombre), null);
    }

    /** Busca en Wikipedia (hilo de fondo). Devuelve el texto o null. */
    static String buscar(Context c, String nombre, boolean serie, int anio) {
        final String k = clave(nombre);
        String g = guardada(c, nombre);
        if (g != null) return g;
        synchronized (FALLOS) { if (FALLOS.contains(k)) return null; }
        String limpio = nombre.replaceAll("\\s*\\([^)]*\\)\\s*", " ").replaceAll("\\[[^\\]]*\\]", " ").replaceAll("\\s+", " ").trim();
        if (limpio.length() < 2) return null;
        String r = null;
        try {
            String q = "\"" + limpio + "\" " + (serie ? "serie de televisión" : "película") + (anio > 0 ? " " + anio : "");
            String url = "https://es.wikipedia.org/w/api.php?action=query&format=json&generator=search&gsrlimit=4&prop=extracts&exintro=1&explaintext=1&exsentences=4&redirects=1&gsrsearch=" + URLEncoder.encode(q, "UTF-8");
            JSONObject pages = new JSONObject(leer(url)).getJSONObject("query").getJSONObject("pages");
            String mejor = null; int mejorIdx = 99;
            for (Iterator<String> it = pages.keys(); it.hasNext(); ) {
                JSONObject p = pages.getJSONObject(it.next());
                String titulo = p.optString("title"), ext = p.optString("extract").trim();
                int idx = p.optInt("index", 50);
                if (ext.length() < 60 || idx >= mejorIdx) continue;
                if (ext.contains("puede referirse a") || !habla(ext, serie)) continue; // paginas de desambiguacion fuera
                // Vale si el titulo de la pagina coincide, o si la pagina nombra nuestro titulo al comienzo (titulo local distinto del original).
                String nn = norm(limpio), ini = norm(ext.substring(0, Math.min(250, ext.length())));
                if (!coincide(titulo, limpio) && !(nn.length() >= 5 && ini.contains(nn))) continue;
                mejor = ext; mejorIdx = idx;
            }
            r = mejor;
        } catch (Exception ignored) { }
        if (r == null) { synchronized (FALLOS) { FALLOS.add(k); } return null; }
        c.getApplicationContext().getSharedPreferences("sinopsis", Context.MODE_PRIVATE).edit().putString(k, r).apply();
        return r;
    }

    private static boolean habla(String ext, boolean serie) {
        String e = ext.toLowerCase(Locale.ROOT);
        return serie ? (e.contains("serie") || e.contains("telenovela") || e.contains("programa") || e.contains("miniserie") || e.contains("anime"))
                     : (e.contains("película") || e.contains("film") || e.contains("largometraje") || e.contains("cinta"));
    }

    /** El titulo de la pagina (sin parentesis) debe ser el del catalogo o contenerlo. */
    private static boolean coincide(String pagina, String nuestro) {
        String a = norm(pagina.replaceAll("\\s*\\([^)]*\\)\\s*", " ")), b = norm(nuestro);
        return a.length() > 1 && b.length() > 1 && (a.equals(b) || a.contains(b) || b.contains(a)) && Math.abs(a.length() - b.length()) <= Math.max(8, b.length() / 2);
    }

    private static String norm(String s) {
        return Normalizer.normalize(s, Normalizer.Form.NFD).replaceAll("\\p{M}", "").toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", " ").trim();
    }

    private static String clave(String nombre) { return "w|" + norm(nombre); }

    private static String leer(String url) throws Exception {
        HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
        h.setConnectTimeout(8000); h.setReadTimeout(8000); h.setRequestProperty("User-Agent", "IPTV-Claude/0.9 (uso personal)");
        try (BufferedReader br = new BufferedReader(new InputStreamReader(h.getInputStream(), "UTF-8"))) {
            StringBuilder sb = new StringBuilder(); String l;
            while ((l = br.readLine()) != null) sb.append(l);
            return sb.toString();
        } finally { h.disconnect(); }
    }
}
