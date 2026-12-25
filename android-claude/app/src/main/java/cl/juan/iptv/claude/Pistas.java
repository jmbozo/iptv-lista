package cl.juan.iptv.claude;

import android.app.Activity;
import android.app.AlertDialog;
import android.widget.Toast;

import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.TrackSelectionOverride;
import androidx.media3.common.TrackSelectionParameters;
import androidx.media3.common.Tracks;
import androidx.media3.exoplayer.ExoPlayer;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.TreeMap;

/** Audio, subtitulos y calidad para el reproductor de la ficha (las mismas reglas que PlayerActivity). */
final class Pistas {
    private static boolean esEs(String l) { return l != null && (l.toLowerCase(Locale.ROOT).startsWith("es") || l.toLowerCase(Locale.ROOT).startsWith("spa")); }

    static void aplicarPreferencias(ExoPlayer j, Local local) {
        String a = local.pref("audio");
        TrackSelectionParameters.Builder p = j.getTrackSelectionParameters().buildUpon()
                .setPreferredTextLanguage("es").setTrackTypeDisabled(C.TRACK_TYPE_TEXT, !"on".equals(local.pref("texto")));
        if (a != null) p.setPreferredAudioLanguages(a, "es-419", "es", "spa"); else p.setPreferredAudioLanguages("es-419", "es", "spa");
        j.setTrackSelectionParameters(p.build());
    }

    /** Sin eleccion previa: si el audio no viene en español y hay subtitulos en español, los activa. */
    static void auto(ExoPlayer j, Local local, Tracks t) {
        if (local.pref("texto") != null) return;
        boolean audioEs = false, textoEs = false;
        for (Tracks.Group g : t.getGroups()) for (int i = 0; i < g.length; i++) {
            if (!esEs(g.getTrackFormat(i).language)) continue;
            if (g.getType() == C.TRACK_TYPE_AUDIO) audioEs = true; else if (g.getType() == C.TRACK_TYPE_TEXT) textoEs = true;
        }
        if (!audioEs && textoEs) j.setTrackSelectionParameters(j.getTrackSelectionParameters().buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false).build());
    }

    static void menu(final Activity a, final ExoPlayer j, final Local local, final Runnable siguiente) {
        if (j == null) return;
        String[] op = siguiente != null ? new String[]{"Audio", "Subtítulos", "Calidad", "Siguiente capítulo ▶"} : new String[]{"Audio", "Subtítulos", "Calidad"};
        new AlertDialog.Builder(a).setItems(op, (d, w) -> {
            if (w == 0) pista(a, j, local, C.TRACK_TYPE_AUDIO); else if (w == 1) pista(a, j, local, C.TRACK_TYPE_TEXT); else if (w == 2) calidad(a, j); else if (siguiente != null) siguiente.run();
        }).show();
    }

    private static String nombre(Format f, int n) {
        String s = f.language != null && !f.language.equals("und") ? Locale.forLanguageTag(f.language).getDisplayName(new Locale("es")) : null;
        if (s == null || s.isEmpty()) s = f.label != null && !f.label.isEmpty() ? f.label : "Pista " + n;
        return s.substring(0, 1).toUpperCase(Locale.ROOT) + s.substring(1);
    }

    private static void pista(Activity a, final ExoPlayer j, final Local local, final int tipo) {
        final boolean texto = tipo == C.TRACK_TYPE_TEXT;
        final List<Tracks.Group> gs = new ArrayList<>(); final List<Integer> is = new ArrayList<>(); final List<String> ns = new ArrayList<>();
        if (texto) { ns.add("Sin subtítulos"); gs.add(null); is.add(-1); }
        int n = 0, sel = texto ? 0 : -1;
        for (Tracks.Group g : j.getCurrentTracks().getGroups()) {
            if (g.getType() != tipo) continue;
            for (int i = 0; i < g.length; i++) { n++; gs.add(g); is.add(i); ns.add(nombre(g.getTrackFormat(i), n)); if (g.isTrackSelected(i)) sel = gs.size() - 1; }
        }
        if (n < (texto ? 1 : 2)) { Toast.makeText(a, texto ? "Este video no trae subtítulos" : "Este video trae un solo audio", Toast.LENGTH_SHORT).show(); return; }
        new AlertDialog.Builder(a).setTitle(texto ? "Subtítulos" : "Audio").setSingleChoiceItems(ns.toArray(new String[0]), sel, (d, w) -> {
            TrackSelectionParameters.Builder p = j.getTrackSelectionParameters().buildUpon();
            if (gs.get(w) == null) { p.clearOverridesOfType(tipo).setTrackTypeDisabled(tipo, true); local.pref("texto", "off"); }
            else {
                p.setTrackTypeDisabled(tipo, false).setOverrideForType(new TrackSelectionOverride(gs.get(w).getMediaTrackGroup(), is.get(w)));
                String l = gs.get(w).getTrackFormat(is.get(w)).language;
                if (texto) local.pref("texto", "on"); else if (l != null && !l.equals("und")) local.pref("audio", l);
            }
            j.setTrackSelectionParameters(p.build()); d.dismiss();
        }).show();
    }

    private static void calidad(Activity a, final ExoPlayer j) {
        final TreeMap<Integer, Object[]> porAlto = new TreeMap<>(Collections.reverseOrder());
        int selAlto = -1;
        for (Tracks.Group g : j.getCurrentTracks().getGroups()) {
            if (g.getType() != C.TRACK_TYPE_VIDEO) continue;
            for (int i = 0; i < g.length; i++) {
                Format f = g.getTrackFormat(i);
                if (f.height <= 0) continue;
                Object[] prev = porAlto.get(f.height);
                if (prev == null || ((Format) prev[2]).bitrate < f.bitrate) porAlto.put(f.height, new Object[]{g, i, f});
                if (g.isTrackSelected(i)) selAlto = f.height;
            }
        }
        if (porAlto.size() < 2) { Toast.makeText(a, "Este video trae una sola calidad", Toast.LENGTH_SHORT).show(); return; }
        boolean manual = false;
        for (TrackSelectionOverride o : j.getTrackSelectionParameters().overrides.values()) if (o.getType() == C.TRACK_TYPE_VIDEO) manual = true;
        final List<Object[]> op = new ArrayList<>(porAlto.values());
        String[] ns = new String[op.size() + 1]; ns[0] = "Automática";
        int sel = 0, k = 1;
        for (Integer alto : porAlto.keySet()) { ns[k] = alto + "p"; if (manual && alto == selAlto) sel = k; k++; }
        new AlertDialog.Builder(a).setTitle("Calidad").setSingleChoiceItems(ns, sel, (d, w) -> {
            TrackSelectionParameters.Builder p = j.getTrackSelectionParameters().buildUpon();
            if (w == 0) p.clearOverridesOfType(C.TRACK_TYPE_VIDEO);
            else { Object[] o = op.get(w - 1); p.setOverrideForType(new TrackSelectionOverride(((Tracks.Group) o[0]).getMediaTrackGroup(), (Integer) o[1])); }
            j.setTrackSelectionParameters(p.build()); d.dismiss();
        }).show();
    }
}
