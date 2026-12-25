package cl.juan.iptv.claude;

import androidx.fragment.app.FragmentActivity;
import android.graphics.Color;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.TextView;

import androidx.media3.cast.CastPlayer;
import androidx.media3.cast.SessionAvailabilityListener;
import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.MimeTypes;
import androidx.mediarouter.app.MediaRouteButton;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.TrackSelectionOverride;
import androidx.media3.common.TrackSelectionParameters;
import androidx.media3.common.Tracks;
import android.app.AlertDialog;
import java.util.Locale;
import androidx.media3.common.Player;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.hls.HlsMediaSource;
import androidx.media3.exoplayer.hls.DefaultHlsExtractorFactory;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.exoplayer.source.MediaSource;
import androidx.media3.extractor.ts.DefaultTsPayloadReaderFactory;
import androidx.media3.ui.PlayerView;

import org.json.JSONArray;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Reproductor con Media3. Sigue las reglas de nucleo.json: reintentos con espera creciente, cambio a otra fuente si una cae,
 * tolerancia a canales sin cuadros IDR, y reporte de lo que pasa (ok tras 30 s sostenidos, falla, estanca, decodifica).
 */
public class PlayerActivity extends FragmentActivity {
    private static final String MECANISMO = "media3";
    private ExoPlayer jugador;
    private TextView btnPistas;      // "Audio y subtitulos": aparece solo si el video trae mas de un audio o subtitulos
    private boolean autoAplicado = false;
    private CastPlayer cast;          // Chromecast (null si el equipo no tiene Google Play Services)
    private boolean remoto = false;   // true mientras se transmite al Chromecast
    private PlayerView vista;
    private TextView aviso;
    private Datos datos;
    private Reporte reporte;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final ExecutorService hilo = Executors.newSingleThreadExecutor();
    private final List<String> fuentes = new ArrayList<>();
    private int idx = 0, intentos = 0;
    private int[] esperas = {6, 12, 20, 30, 45, 60};
    private int maxIntentos = 12, estancadoSeg = 10;
    private String titulo;
    private boolean sinIdr;
    private List<Datos.Canal> eps = new ArrayList<>();
    private int epIdx = -1;
    private Local local;
    private boolean vod;
    private int idActual = -1;
    private boolean retomado = false;
    private long inicio = 0, primerCuadroMs = 0;
    private final Runnable marcarOk = () -> { reporte.add(fuentes.get(idx), "ok", MECANISMO, primerCuadroMs); intentos = 0; };
    private final Runnable marcarEstancado = () -> {
        reporte.add(fuentes.get(idx), "estanca", MECANISMO);
        fallo("Sin datos, probando otra fuente…");
    };

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (getIntent().getBooleanExtra("full", false)) setRequestedOrientation(android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE); // viene del icono de ampliar de la ficha
        datos = new Datos(this); datos.cargarLocal();
        reporte = Reporte.de(this, datos);
        try {
            JSONArray e = datos.reproduccion().optJSONArray("reintentoSeg");
            if (e != null && e.length() > 0) { esperas = new int[e.length()]; for (int i = 0; i < e.length(); i++) esperas[i] = e.getInt(i); }
            maxIntentos = datos.reproduccion().optInt("intentos", 12);
            estancadoSeg = datos.reproduccion().optInt("estancadoSeg", 10);
        } catch (Exception ignored) { }

        titulo = getIntent().getStringExtra("t");
        sinIdr = getIntent().getBooleanExtra("d", false);
        fuentes.add(getIntent().getStringExtra("u"));
        final int id = getIntent().getIntExtra("i", -1);
        local = new Local(this);
        vod = getIntent().getBooleanExtra("vod", false);
        idActual = id;
        String serie = getIntent().getStringExtra("serie");
        if (serie != null) { eps = datos.episodios(serie); for (int k = 0; k < eps.size(); k++) if (eps.get(k).i == id) epIdx = k; }

        FrameLayout raiz = new FrameLayout(this);
        raiz.setBackgroundColor(Color.BLACK);
        vista = new PlayerView(this);
        vista.setKeepScreenOn(true);
        // Icono de ampliar pantalla en los controles: alterna vertical y horizontal. Tambien gira solo si el equipo tiene la rotacion automatica.
        vista.setFullscreenButtonClickListener(esFull -> setRequestedOrientation(esFull ? android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE : android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT));
        raiz.addView(vista, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        aviso = new TextView(this);
        aviso.setTextColor(Color.WHITE); aviso.setTextSize(16); aviso.setBackgroundColor(0x99000000);
        aviso.setPadding(24, 12, 24, 12);
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP | Gravity.START);
        lp.setMargins(24, 24, 24, 24);
        raiz.addView(aviso, lp);
        iniciarCast(raiz);
        btnPistas = new TextView(this);
        btnPistas.setText("Opciones"); btnPistas.setTextColor(Color.WHITE); btnPistas.setTextSize(13); btnPistas.setBackgroundColor(0x99000000);
        btnPistas.setPadding(Ui.dp(this, 12), Ui.dp(this, 8), Ui.dp(this, 12), Ui.dp(this, 8)); btnPistas.setFocusable(true); btnPistas.setClickable(true);
        btnPistas.setVisibility(View.GONE); btnPistas.setOnClickListener(x -> menuPistas());
        FrameLayout.LayoutParams bpp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP | Gravity.END);
        bpp.setMargins(0, Ui.dp(this, 18), Ui.dp(this, 70), 0);
        raiz.addView(btnPistas, bpp);
        setContentView(raiz);
        mostrar(titulo, 4000);

        jugador = new ExoPlayer.Builder(this).build();
        aplicarPreferencias();
        jugador.addListener(new Player.Listener() { @Override public void onTracksChanged(Tracks t) { pistasListas(t); } });
        vista.setPlayer(remoto && cast != null ? cast : jugador); // si ya habia una sesion de Chromecast, los controles van al Chromecast
        jugador.addListener(new Player.Listener() {
            @Override public void onPlaybackStateChanged(int estado) {
                ui.removeCallbacks(marcarEstancado);
                if (estado == Player.STATE_BUFFERING) ui.postDelayed(marcarEstancado, estancadoSeg * 1000L);
                if (estado == Player.STATE_ENDED && vod) local.terminado(idActual);
                if (estado == Player.STATE_ENDED && epIdx >= 0 && epIdx + 1 < eps.size()) { siguiente(); return; }
                if (estado == Player.STATE_READY && vod && !retomado) {
                    retomado = true;
                    long p = local.posicion(idActual), d = jugador.getDuration();
                    if (p > 10_000 && d > 0 && p < d - 30_000) jugador.seekTo(p);
                    ui.post(guardar);
                }
                if (estado == Player.STATE_READY) { if (primerCuadroMs == 0 && inicio > 0) primerCuadroMs = android.os.SystemClock.elapsedRealtime() - inicio; ui.removeCallbacks(marcarOk); ui.postDelayed(marcarOk, 30_000); }
            }
            @Override public void onPlayerError(PlaybackException e) {
                int c = e.errorCode;
                boolean deco = c == PlaybackException.ERROR_CODE_DECODING_FAILED || c == PlaybackException.ERROR_CODE_DECODER_INIT_FAILED
                        || c == PlaybackException.ERROR_CODE_DECODING_FORMAT_EXCEEDS_CAPABILITIES || c == PlaybackException.ERROR_CODE_DECODING_FORMAT_UNSUPPORTED;
                reporte.add(fuentes.get(idx), deco ? "decodifica" : "falla", MECANISMO);
                fallo(deco ? "El decodificador no pudo con esta señal" : "Se cortó la señal");
            }
        });
        // Segundas fuentes del núcleo: se suman en segundo plano; la principal arranca de inmediato.
        reproducir();
        if (id >= 0) hilo.execute(() -> {
            final List<String> r = datos.respaldosDe(id);
            ui.post(() -> { for (String u : r) if (!fuentes.contains(u)) fuentes.add(u); });
        });
    }

    // ---- Audio y subtitulos ----
    private static boolean esEs(String l) { return l != null && (l.toLowerCase(Locale.ROOT).startsWith("es") || l.toLowerCase(Locale.ROOT).startsWith("spa")); }

    /** Audio en español (latino primero) por defecto; subtitulos apagados salvo que el usuario los haya pedido antes. */
    private void aplicarPreferencias() {
        String a = local.pref("audio");
        TrackSelectionParameters.Builder p = jugador.getTrackSelectionParameters().buildUpon()
                .setPreferredTextLanguage("es")
                .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, !"on".equals(local.pref("texto")));
        if (a != null) p.setPreferredAudioLanguages(a, "es-419", "es", "spa"); else p.setPreferredAudioLanguages("es-419", "es", "spa");
        jugador.setTrackSelectionParameters(p.build());
    }

    /** Llegan las pistas del video: muestra el boton si hay que elegir y, sin eleccion previa, activa subtitulos en español cuando el audio no lo esta. */
    private void pistasListas(Tracks t) {
        int audios = 0, textos = 0, videos = 0; boolean audioEs = false, textoEs = false;
        for (Tracks.Group g : t.getGroups()) {
            for (int i = 0; i < g.length; i++) {
                String l = g.getTrackFormat(i).language;
                if (g.getType() == C.TRACK_TYPE_AUDIO) { audios++; if (esEs(l)) audioEs = true; }
                else if (g.getType() == C.TRACK_TYPE_TEXT) { textos++; if (esEs(l)) textoEs = true; }
                else if (g.getType() == C.TRACK_TYPE_VIDEO) videos++;
            }
        }
        if (btnPistas != null) btnPistas.setVisibility(!remoto && (audios > 1 || textos > 0 || videos > 1 || haySiguiente()) ? View.VISIBLE : View.GONE);
        if (!autoAplicado && (audios > 0 || textos > 0)) {
            autoAplicado = true;
            if (local.pref("texto") == null && !audioEs && textoEs) jugador.setTrackSelectionParameters(jugador.getTrackSelectionParameters().buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false).build());
        }
    }

    private String nombrePista(Format f, int n) {
        String nom = null;
        if (f.language != null && !f.language.equals("und")) nom = Locale.forLanguageTag(f.language).getDisplayName(new Locale("es"));
        if (nom == null || nom.isEmpty()) nom = f.label != null ? f.label : "Pista " + n;
        else if (f.label != null && !f.label.equalsIgnoreCase(nom)) nom += " (" + f.label + ")";
        return nom.substring(0, 1).toUpperCase(Locale.ROOT) + nom.substring(1);
    }

    private boolean haySiguiente() { return epIdx >= 0 && epIdx + 1 < eps.size(); }

    private void menuPistas() {
        final String[] op = haySiguiente() ? new String[]{"Audio", "Subtítulos", "Calidad", "Siguiente capítulo ▶"} : new String[]{"Audio", "Subtítulos", "Calidad"};
        new AlertDialog.Builder(this).setItems(op, (d, w) -> {
            if (w == 0) elegirPista(C.TRACK_TYPE_AUDIO); else if (w == 1) elegirPista(C.TRACK_TYPE_TEXT); else if (w == 2) elegirCalidad(); else siguiente();
        }).show();
    }

    /** Calidad de video: Automatica (la elige el reproductor segun la red) o una resolucion fija entre las que ofrece la señal. */
    private void elegirCalidad() {
        if (jugador == null) return;
        final java.util.TreeMap<Integer, Object[]> porAlto = new java.util.TreeMap<>(java.util.Collections.reverseOrder());
        int selAlto = -1;
        for (Tracks.Group g : jugador.getCurrentTracks().getGroups()) {
            if (g.getType() != C.TRACK_TYPE_VIDEO) continue;
            for (int i = 0; i < g.length; i++) {
                Format f = g.getTrackFormat(i);
                if (f.height <= 0) continue;
                Object[] prev = porAlto.get(f.height);
                if (prev == null || ((Format) prev[2]).bitrate < f.bitrate) porAlto.put(f.height, new Object[]{g, i, f});
                if (g.isTrackSelected(i)) selAlto = f.height;
            }
        }
        if (porAlto.size() < 2) { mostrar("Este video trae una sola calidad", 3000); return; }
        boolean manual = false;
        for (TrackSelectionOverride o : jugador.getTrackSelectionParameters().overrides.values()) if (o.getType() == C.TRACK_TYPE_VIDEO) manual = true;
        final List<Object[]> op = new ArrayList<>(porAlto.values());
        final String[] nombres = new String[op.size() + 1];
        nombres[0] = "Automática";
        int sel = 0, k = 1;
        for (Integer alto : porAlto.keySet()) { nombres[k] = alto + "p"; if (manual && alto == selAlto) sel = k; k++; }
        new AlertDialog.Builder(this).setTitle("Calidad").setSingleChoiceItems(nombres, sel, (d, w) -> {
            TrackSelectionParameters.Builder p = jugador.getTrackSelectionParameters().buildUpon();
            if (w == 0) p.clearOverridesOfType(C.TRACK_TYPE_VIDEO);
            else { Object[] o = op.get(w - 1); p.setOverrideForType(new TrackSelectionOverride(((Tracks.Group) o[0]).getMediaTrackGroup(), (Integer) o[1])); }
            jugador.setTrackSelectionParameters(p.build());
            d.dismiss();
        }).show();
    }

    private void elegirPista(final int tipo) {
        if (jugador == null) return;
        final List<Tracks.Group> grupos = new ArrayList<>(); final List<Integer> idxs = new ArrayList<>(); final List<String> nombres = new ArrayList<>();
        if (tipo == C.TRACK_TYPE_TEXT) { nombres.add("Sin subtítulos"); grupos.add(null); idxs.add(-1); }
        int n = 0, sel = tipo == C.TRACK_TYPE_TEXT ? 0 : -1;
        for (Tracks.Group g : jugador.getCurrentTracks().getGroups()) {
            if (g.getType() != tipo) continue;
            for (int i = 0; i < g.length; i++) {
                n++; grupos.add(g); idxs.add(i); nombres.add(nombrePista(g.getTrackFormat(i), n));
                if (g.isTrackSelected(i)) sel = grupos.size() - 1;
            }
        }
        if (nombres.size() <= (tipo == C.TRACK_TYPE_TEXT ? 1 : 0)) { mostrar(tipo == C.TRACK_TYPE_TEXT ? "Este video no trae subtítulos" : "Este video trae un solo audio", 3000); return; }
        new AlertDialog.Builder(this).setTitle(tipo == C.TRACK_TYPE_TEXT ? "Subtítulos" : "Audio")
            .setSingleChoiceItems(nombres.toArray(new String[0]), sel, (d, w) -> {
                TrackSelectionParameters.Builder p = jugador.getTrackSelectionParameters().buildUpon();
                if (grupos.get(w) == null) { p.clearOverridesOfType(tipo).setTrackTypeDisabled(tipo, true); local.pref("texto", "off"); }
                else {
                    p.setTrackTypeDisabled(tipo, false).setOverrideForType(new TrackSelectionOverride(grupos.get(w).getMediaTrackGroup(), idxs.get(w)));
                    String l = grupos.get(w).getTrackFormat(idxs.get(w)).language;
                    if (tipo == C.TRACK_TYPE_AUDIO) { if (l != null && !l.equals("und")) local.pref("audio", l); } else local.pref("texto", "on");
                }
                jugador.setTrackSelectionParameters(p.build());
                d.dismiss();
            }).show();
    }

    // ---- Chromecast ----
    /** Boton de Chromecast arriba a la derecha. Sin Google Play Services (algunos equipos) no aparece y la app sigue igual. */
    private void iniciarCast(FrameLayout raiz) {
        try {
            com.google.android.gms.cast.framework.CastContext cc = com.google.android.gms.cast.framework.CastContext.getSharedInstance(this);
            MediaRouteButton btn = new MediaRouteButton(this);
            com.google.android.gms.cast.framework.CastButtonFactory.setUpMediaRouteButton(getApplicationContext(), btn);
            FrameLayout.LayoutParams bp = new FrameLayout.LayoutParams(Ui.dp(this, 48), Ui.dp(this, 48), Gravity.TOP | Gravity.END);
            bp.setMargins(0, Ui.dp(this, 12), Ui.dp(this, 12), 0);
            raiz.addView(btn, bp);
            cast = new CastPlayer(cc);
            cast.setSessionAvailabilityListener(new SessionAvailabilityListener() {
                @Override public void onCastSessionAvailable() { pasarARemoto(); }
                @Override public void onCastSessionUnavailable() { volverALocal(); }
            });
            cast.addListener(new Player.Listener() {
                @Override public void onPlaybackStateChanged(int estado) {
                    if (!remoto) return;
                    if (estado == Player.STATE_ENDED && vod) local.terminado(idActual);
                    if (estado == Player.STATE_ENDED && epIdx >= 0 && epIdx + 1 < eps.size()) siguiente();
                }
                @Override public void onPlayerError(PlaybackException e) {
                    mostrar("El Chromecast no pudo reproducir este canal. Prueba «Transmitir pantalla» del sistema.", 8000);
                }
            });
            if (cast.isCastSessionAvailable()) remoto = true;
        } catch (Throwable t) { cast = null; }
    }

    private void pasarARemoto() {
        if (cast == null || jugador == null) return;
        long pos = vod ? jugador.getCurrentPosition() : C.TIME_UNSET;
        ui.removeCallbacks(marcarOk); ui.removeCallbacks(marcarEstancado);
        remoto = true;
        if (btnPistas != null) btnPistas.setVisibility(View.GONE);
        jugador.pause();
        vista.setPlayer(cast);
        enviarACast(pos);
        mostrar("Transmitiendo al Chromecast", 4000);
    }

    private void volverALocal() {
        if (!remoto || jugador == null) return;
        long pos = vod && cast != null ? cast.getCurrentPosition() : C.TIME_UNSET;
        remoto = false;
        vista.setPlayer(jugador);
        pistasListas(jugador.getCurrentTracks());
        retomado = true;
        reproducir();
        if (pos != C.TIME_UNSET && pos > 0) jugador.seekTo(pos);
        mostrar("Volviste a este equipo", 3000);
    }

    private void enviarACast(long pos) {
        if (cast == null) return;
        String u = fuentes.get(idx);
        boolean hls = u.toLowerCase().contains(".m3u8") || "hls".equals(getIntent().getStringExtra("f"));
        MediaItem ci = new MediaItem.Builder().setUri(u).setMimeType(hls ? MimeTypes.APPLICATION_M3U8 : MimeTypes.VIDEO_MP4)
                .setMediaMetadata(new MediaMetadata.Builder().setTitle(titulo).build()).build();
        if (pos != C.TIME_UNSET && pos > 0) cast.setMediaItem(ci, pos); else cast.setMediaItem(ci);
        cast.prepare();
        cast.setPlayWhenReady(true);
    }

    /** Pasa solo al capitulo siguiente de la serie. */
    private void siguiente() {
        ui.removeCallbacks(marcarOk); ui.removeCallbacks(marcarEstancado);
        epIdx++;
        Datos.Canal c = eps.get(epIdx);
        fuentes.clear(); fuentes.add(c.u); idx = 0; intentos = 0;
        titulo = c.t; sinIdr = c.sinIdr; idActual = c.i; retomado = false;
        local.verReciente(c.i);
        mostrar("Siguiente: " + c.t, 5000);
        reproducir();
        final int id = c.i;
        hilo.execute(() -> { final List<String> r = datos.respaldosDe(id); ui.post(() -> { for (String u : r) if (!fuentes.contains(u)) fuentes.add(u); }); });
    }

    /** Guarda el minuto cada 10 s para poder continuar despues. */
    private Player actual() { return remoto && cast != null ? cast : jugador; }

    private final Runnable guardar = new Runnable() {
        @Override public void run() {
            if (jugador != null && vod) {
                Player a = actual();
                long d = a.getDuration(), p = a.getCurrentPosition();
                if (d > 0) local.guardarProgreso(idActual, p, d);
                ui.postDelayed(this, 10_000);
            }
        }
    };

    private void mostrar(String t, long ms) {
        aviso.setText(t); aviso.setVisibility(View.VISIBLE);
        ui.removeCallbacks(ocultar); ui.postDelayed(ocultar, ms);
    }
    private final Runnable ocultar = () -> aviso.setVisibility(View.GONE);

    private void reproducir() {
        if (jugador == null) return;
        if (remoto) { enviarACast(C.TIME_UNSET); return; }
        autoAplicado = false;
        String u = fuentes.get(idx);
        MediaItem item = MediaItem.fromUri(u);
        MediaSource ms;
        boolean hls = u.toLowerCase().contains(".m3u8") || "hls".equals(getIntent().getStringExtra("f"));
        if (hls) {
            DefaultHttpDataSource.Factory http = new DefaultHttpDataSource.Factory()
                    .setUserAgent("IPTV-Claude/0.1").setAllowCrossProtocolRedirects(true)
                    .setConnectTimeoutMs(10000).setReadTimeoutMs(15000);
            // Canales sin cuadros IDR (TNT y otros): ExoPlayer los acepta con estas banderas; Chrome y WebCodecs no.
            int flags = DefaultTsPayloadReaderFactory.FLAG_ALLOW_NON_IDR_KEYFRAMES | DefaultTsPayloadReaderFactory.FLAG_DETECT_ACCESS_UNITS;
            ms = new HlsMediaSource.Factory(http).setExtractorFactory(new DefaultHlsExtractorFactory(flags, false)).createMediaSource(item);
        } else {
            ms = new DefaultMediaSourceFactory(this).createMediaSource(item);
        }
        inicio = android.os.SystemClock.elapsedRealtime(); primerCuadroMs = 0;
        jugador.setMediaSource(ms);
        jugador.prepare();
        jugador.setPlayWhenReady(true);
    }

    private void fallo(String msg) {
        ui.removeCallbacks(marcarOk); ui.removeCallbacks(marcarEstancado);
        if (remoto) return; // en el Chromecast no hay reintentos locales
        idx++;
        if (idx < fuentes.size()) { mostrar(msg, 3000); reproducir(); return; }
        idx = 0; intentos++;
        if (intentos > maxIntentos) { mostrar("Este canal no responde ahora. Prueba otro.", 60000); if (jugador != null) jugador.stop(); return; }
        final int seg = esperas[Math.min(intentos - 1, esperas.length - 1)];
        mostrar(msg + " Reintento en " + seg + " s", seg * 1000L);
        ui.postDelayed(this::reproducir, seg * 1000L);
    }

    @Override protected void onStop() {
        super.onStop();
        if (jugador != null) { if (vod && jugador.getDuration() > 0) local.guardarProgreso(idActual, jugador.getCurrentPosition(), jugador.getDuration()); jugador.pause(); }
    }
    @Override protected void onStart() { super.onStart(); if (jugador != null && !remoto) jugador.play(); }
    @Override protected void onDestroy() {
        ui.removeCallbacksAndMessages(null);
        if (cast != null) { cast.setSessionAvailabilityListener(null); cast.release(); cast = null; } // la sesion del Chromecast sigue sin la pantalla
        if (jugador != null) { jugador.release(); jugador = null; }
        reporte.enviarAhora();
        super.onDestroy();
    }
}
