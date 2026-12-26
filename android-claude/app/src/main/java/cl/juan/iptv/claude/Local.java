package cl.juan.iptv.claude;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/** Favoritos y recientes: viven solo en este equipo. No se envían a ningún servidor. */
final class Local {
    private final SharedPreferences sp;

    Local(Context c) { sp = c.getApplicationContext().getSharedPreferences("local", Context.MODE_PRIVATE); }

    /** Preferencias simples (idioma de audio, subtitulos). */
    String pref(String k) { return sp.getString("pref_" + k, null); }
    void pref(String k, String v) { sp.edit().putString("pref_" + k, v).apply(); }

    /** Copia que si funciono cuando la principal no: se abre directo por un dia. Va por el enlace principal: si el nucleo pone una mejor, esa manda. */
    private static final long DIA = 86_400_000L;
    private JSONObject copias() { try { return new JSONObject(sp.getString("copias", "{}")); } catch (Exception e) { return new JSONObject(); } }
    String copia(String principal) {
        JSONObject o = copias().optJSONObject(principal);
        return o == null || Math.abs(System.currentTimeMillis() - o.optLong("t")) > DIA ? null : o.optString("u", null);
    }
    void sirvio(String principal, String u) {
        if (principal == null || u == null) return;
        JSONObject m = copias(), o = m.optJSONObject(principal);
        if (u.equals(principal) ? o == null : o != null && u.equals(o.optString("u")) && copia(principal) != null) return; // nada nuevo; el plazo corre desde la primera vez
        m.remove(principal);
        try { if (!u.equals(principal)) m.put(principal, new JSONObject().put("u", u).put("t", System.currentTimeMillis())); } catch (Exception ignored) { }
        while (m.length() > 100) m.remove(m.keys().next());
        sp.edit().putString("copias", m.toString()).apply();
    }
    void fallo(String principal, String u) {
        JSONObject m = copias(), o = principal == null ? null : m.optJSONObject(principal);
        if (o != null && u.equals(o.optString("u"))) { m.remove(principal); sp.edit().putString("copias", m.toString()).apply(); }
    }

    boolean esFavorito(int i) { return sp.getStringSet("fav", new HashSet<String>()).contains(String.valueOf(i)); }

    /** Devuelve true si quedó como favorito. */
    boolean alternarFavorito(int i) {
        Set<String> s = new HashSet<>(sp.getStringSet("fav", new HashSet<String>()));
        boolean ahora = !s.remove(String.valueOf(i));
        if (ahora) s.add(String.valueOf(i));
        sp.edit().putStringSet("fav", s).apply();
        return ahora;
    }

    Set<Integer> favoritos() {
        Set<Integer> r = new HashSet<>();
        for (String x : sp.getStringSet("fav", new HashSet<String>())) { try { r.add(Integer.parseInt(x)); } catch (Exception ignored) { } }
        return r;
    }

    /** Pone el canal primero en recientes (máximo 40). */
    void verReciente(int i) { anotar("rec", i); }

    /** Peliculas y series vistas, en su propia lista: cambiar de canal muchas veces no las borra. */
    void verReciente(Datos.Canal c) { anotar("rec", c.i); if (c.serie != null || c.tp != null) anotar("recv", c.i); }

    private void anotar(String lista, int i) {
        List<Integer> l = leer(lista);
        l.remove(Integer.valueOf(i));
        l.add(0, i);
        while (l.size() > 40) l.remove(l.size() - 1);
        JSONArray a = new JSONArray();
        for (int x : l) a.put(x);
        sp.edit().putString(lista, a.toString()).apply();
    }

    /** Una sola vez: lo guardado por posicion (version 2.4 y anteriores) pasa al numero propio de cada titulo. */
    void migrar(Datos datos, boolean hayCatalogo) {
        if (sp.getInt("claves", 1) >= 2) return;
        SharedPreferences.Editor e = sp.edit().putInt("claves", 2);
        java.util.Map<Integer, Datos.Canal> por = new java.util.HashMap<>();
        if (hayCatalogo) for (Datos.Canal c : datos.todos) por.put(c.n, c);
        Set<String> fav = new HashSet<>();
        for (int i : favoritos()) { Datos.Canal c = por.get(i); if (c != null) fav.add(String.valueOf(c.i)); }
        JSONArray rec = new JSONArray(), vod = new JSONArray();
        for (int i : recientes()) { Datos.Canal c = por.get(i); if (c == null) continue; rec.put(c.i); if (c.serie != null || c.tp != null) vod.put(c.i); }
        java.util.Map<String, Long> nuevos = new java.util.HashMap<>();
        for (java.util.Map.Entry<String, ?> x : sp.getAll().entrySet()) {
            if (!x.getKey().matches("[pd]\\d{1,9}") || !(x.getValue() instanceof Long)) continue;
            e.remove(x.getKey());
            Datos.Canal c = por.get(Integer.parseInt(x.getKey().substring(1)));
            if (c != null) nuevos.put(x.getKey().charAt(0) + String.valueOf(c.i), (Long) x.getValue());
        }
        // Se escribe en dos pasos: en un mismo cambio, borrar y poner la misma clave no tiene orden garantizado.
        e.putStringSet("fav", fav).putString("rec", rec.toString()).putString("recv", vod.toString()).commit();
        SharedPreferences.Editor e2 = sp.edit();
        for (java.util.Map.Entry<String, Long> x : nuevos.entrySet()) e2.putLong(x.getKey(), x.getValue());
        e2.apply();
    }

    /** Progreso de reproduccion (peliculas y capitulos): minuto donde quedo y duracion. */
    void guardarProgreso(int i, long pos, long dur) {
        if (dur <= 0) return;
        sp.edit().putLong("p" + i, pos).putLong("d" + i, dur).apply();
    }

    void terminado(int i) { sp.edit().remove("p" + i).remove("d" + i).apply(); }

    long posicion(int i) { return sp.getLong("p" + i, 0); }

    /** 0 a 1; 0 si no hay progreso. */
    float progreso(int i) {
        long d = sp.getLong("d" + i, 0), p = sp.getLong("p" + i, 0);
        return d > 0 && p > 5000 ? Math.min(1f, (float) p / d) : 0f;
    }

    /** El capítulo que sigue: el primero con avance sin terminar, o el primero que no se ha visto. */
    Datos.Canal sigue(List<Datos.Canal> eps) {
        for (Datos.Canal e : eps) { float p = progreso(e.i); if (p > 0 && p < 0.95f) return e; }
        Datos.Canal ultimo = null;
        for (Datos.Canal e : eps) { if (progreso(e.i) >= 0.95f) ultimo = e; else if (ultimo != null) return e; }
        return eps.get(0);
    }

    List<Integer> recientes() { return leer("rec"); }
    List<Integer> vistos() { return leer("recv"); }

    private List<Integer> leer(String lista) {
        List<Integer> l = new ArrayList<>();
        try {
            JSONArray a = new JSONArray(sp.getString(lista, "[]"));
            for (int k = 0; k < a.length(); k++) l.add(a.getInt(k));
        } catch (Exception ignored) { }
        return l;
    }
}
