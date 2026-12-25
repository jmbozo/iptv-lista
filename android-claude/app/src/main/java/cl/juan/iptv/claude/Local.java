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
    void verReciente(int i) {
        List<Integer> l = recientes();
        l.remove(Integer.valueOf(i));
        l.add(0, i);
        while (l.size() > 40) l.remove(l.size() - 1);
        JSONArray a = new JSONArray();
        for (int x : l) a.put(x);
        sp.edit().putString("rec", a.toString()).apply();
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

    List<Integer> recientes() {
        List<Integer> l = new ArrayList<>();
        try {
            JSONArray a = new JSONArray(sp.getString("rec", "[]"));
            for (int k = 0; k < a.length(); k++) l.add(a.getInt(k));
        } catch (Exception ignored) { }
        return l;
    }
}
