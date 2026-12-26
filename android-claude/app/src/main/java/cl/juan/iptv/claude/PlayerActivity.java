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
    private String principal;
    private boolean retomado = false;
    private void vigilar() { ui.removeCallbacks(this.marcarEstancado); ui.postDelayed(this.marcarEstancado, vod ? Espera.limite(idx + 1 < fuentes.size()) : estancadoSeg * 1000L); }
    private long inicio = 0, primerCuadroMs = 0;
    private final Runnable marcarOk = () -> { reporte.add(fuentes.get(idx), "ok", MECANISMO, primerCuadroMs); intentos = 0; if (this.vod) this.local.sirvio(this.principal, fuentes.get(idx)); };
    private final Espera espera = new Espera();
    private final Runnable avisarLento = () -> { if (vod && jugador != null && jugador.getPlaybackState() == Player.STATE_BUFFERING) { if (!remoto && intentos == 0 && idx + 1 < fuentes.size()) { fallo("Va lento. Cambio a otra copia…"); return; } mostrar(Espera.LENTO, 60_000); pedirOtra(); } };
    private final java.util.Set<String> pedidas = new java.util.HashSet<>();
    /** Pide otra copia al núcleo; si al llegar sigue sin cargar, cambia sola. */
    private void pedirOtra() {
        if (remoto || idx >= fuentes.size()) return; final String u = fuentes.get(idx); final int cual = idActual; if (!pedidas.add(u)) return;
        hilo.execute(() -> { final List<String> l = datos.otraCopia(u); ui.post(() -> {
            if (idActual != cual || jugador == null || l.isEmpty()) return;
            int k = idx + 1; for (String x : l) if (!fuentes.contains(x)) fuentes.add(Math.min(k++, fuentes.size()), x);
            if (k > idx + 1 && !remoto && idx < fuentes.size() && u.equals(fuentes.get(idx)) && jugador.getPlaybackState() == Player.STATE_BUFFERING) fallo("Encontré otra copia. Cambio ahora…");
        }); });
    }
    private final Runnable marcarEstancado = () -> {
        if (vod && espera.avanza(jugador)) { vigilar(); return; } // sigue bajando: no se abandona
        reporte.add(fuentes.get(idx), "estanca", MECANISMO);
        fallo("Sin datos, probando otra fuente…");
    };

    /** Lo que necesita el reproductor para abrir un titulo a pantalla completa. */
    static android.content.Intent abrir(android.content.Context x, Datos.Canal c) {
        android.content.Intent i = new android.content.Intent(x, PlayerActivity.class);
        i.putExtra("i", c.i).putExtra("t", c.t).putExtra("u", c.u).putExtra("f", c.f).putExtra("d", c.sinIdr).putExtra("mp", c.mp).putExtra("vod", c.vod());
        if (c.serie != null) i.putExtra("serie", c.serie);
        return i;
    }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        AudioServicio.pausar(); // un video calla al podcast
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
        principal = getIntent().getStringExtra("u");
        final int id = getIntent().getIntExtra("i", -1);
        local = new Local(this);
        vod = getIntent().getBooleanExtra("vod", false);
        ponerCopias();
        idActual = id;
        String serie = getIntent().getStringExtra("serie");
        if (serie != null) { eps = datos.episodios(serie); for (int k = 0; k < eps.size(); k++) if (eps.get(k).i == id) epIdx = k; }

        FrameLayout raiz = new FrameLayout(this);
        raiz.setBackgroundColor(Color.BLACK);
        vista = new PlayerView(this);
        vista.setKeepScreenOn(true); Ui.vestirReproductor(vista);
        // Icono de ampliar pantalla en los controles: alterna vertical y horizontal. Tambien gira solo si el equipo tiene la rotacion automatica.
        vista.setFullscreenButtonClickListener(esFull -> setRequestedOrientation(esFull ? android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE : android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT));
        raiz.addView(vista, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        aviso = Ui.texto(this, "", Ui.CUERPO, Ui.TEXTO, true); aviso.setBackground(Ui.forma(this, 0xD90B1220, Ui.RADIO)); aviso.setPadding(dp(16), dp(12), dp(16), dp(12)); aviso.setMaxWidth(dp(420));
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP | Gravity.START);
        lp.setMargins(dp(Ui.MARGEN), dp(Ui.MARGEN), dp(200), 0);
        raiz.addView(aviso, lp);
        iniciarCast(raiz);
        btnPistas = Ui.texto(this, "Opciones", Ui.DATO, Ui.TEXTO, true); btnPistas.setGravity(Gravity.CENTER); btnPistas.setMinHeight(dp(44)); btnPistas.setPadding(dp(14), 0, dp(16), 0);
        btnPistas.setBackground(Ui.tocable(this, 0xD90B1220, Ui.RADIO)); btnPistas.setFocusable(true); btnPistas.setClickable(true); Ui.ponerIcono(btnPistas, R.drawable.ic_opciones);
                btnPistas.setVisibility(View.GONE); btnPistas.setOnClickListener(x -> Pistas.menu(this, jugador, local, haySiguiente() ? this::siguiente : null));
        FrameLayout.LayoutParams bpp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP | Gravity.END);
        bpp.setMargins(0, dp(Ui.MARGEN), dp(72), 0);
        raiz.addView(btnPistas, bpp);
        setContentView(raiz);
        mostrar(titulo, 4000);

        jugador = new ExoPlayer.Builder(this).build();
        aplicarPreferencias();
        jugador.addListener(new Player.Listener() { @Override public void onTracksChanged(Tracks t) { pistasListas(t); } });
        vista.setPlayer(remoto && cast != null ? cast : jugador); // si ya habia una sesion de Chromecast, los controles van al Chromecast
        jugador.addListener(new Player.Listener() {
            @Override public void onPlaybackStateChanged(int estado) {
                ui.removeCallbacks(marcarEstancado); ui.removeCallbacks(avisarLento);
                if (estado == Player.STATE_BUFFERING) { espera.parte(jugador); vigilar(); if (vod) ui.postDelayed(avisarLento, Espera.AVISO_MS); }
                else if (estado == Player.STATE_READY && vod && Espera.LENTO.contentEquals(aviso.getText())) ui.post(ocultar);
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

    private boolean haySiguiente() { return epIdx >= 0 && epIdx + 1 < eps.size(); }

    private int dp(float v) { return Ui.dp(this, v); }

    // ---- Chromecast ----
    /** Boton de Chromecast arriba a la derecha. Sin Google Play Services (algunos equipos) no aparece y la app sigue igual. */
    private void iniciarCast(FrameLayout raiz) {
        try {
            MediaRouteButton btn = new MediaRouteButton(this);
            com.google.android.gms.cast.framework.CastButtonFactory.setUpMediaRouteButton(getApplicationContext(), btn);
            FrameLayout.LayoutParams bp = new FrameLayout.LayoutParams(Ui.dp(this, 48), Ui.dp(this, 48), Gravity.TOP | Gravity.END);
            bp.setMargins(0, Ui.dp(this, 12), Ui.dp(this, 12), 0);
            raiz.addView(btn, bp);
            cast = Emision.jugador(this);
            Emision.tomar(this, new SessionAvailabilityListener() {
                @Override public void onCastSessionAvailable() { pasarARemoto(); }
                @Override public void onCastSessionUnavailable() { volverALocal(); }
            }, new Player.Listener() {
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

    /** Primero la copia que ya funciono aqui; despues la principal. */
    private void ponerCopias() {
        fuentes.clear(); idx = 0; String ya = vod && principal != null ? local.copia(principal) : null;
        if (ya != null) fuentes.add(ya);
        if (!fuentes.contains(principal)) fuentes.add(principal);
    }

    /** Pasa solo al capitulo siguiente de la serie. */
    private void siguiente() {
        ui.removeCallbacks(marcarOk); ui.removeCallbacks(marcarEstancado);
        epIdx++;
        Datos.Canal c = eps.get(epIdx);
        principal = c.u; ponerCopias(); intentos = 0;
        titulo = c.t; sinIdr = c.sinIdr; idActual = c.i; retomado = false;
        local.verReciente(c);
        mostrar("Siguiente: temporada " + c.temp + ", capítulo " + c.ep, 5000);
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
            ms = Espera.fuente(this).createMediaSource(item);
        }
        inicio = android.os.SystemClock.elapsedRealtime(); primerCuadroMs = 0;
        jugador.setMediaSource(ms);
        jugador.prepare();
        jugador.setPlayWhenReady(true);
    }

    private void fallo(String msg) {
        ui.removeCallbacks(marcarOk); ui.removeCallbacks(marcarEstancado);
        if (remoto) return; // en el Chromecast no hay reintentos locales
        if (vod) retomado = false; // al reintentar sigue donde iba, no desde el principio
        if (idx < fuentes.size()) local.fallo(principal, fuentes.get(idx));
        idx++;
        if (idx < fuentes.size()) { mostrar(msg, 3000); reproducir(); return; }
        idx = 0; intentos++;
        if (intentos > (vod ? Espera.VUELTAS : maxIntentos)) { mostrar(vod ? "Este título no responde ahora. Vuelve atrás y prueba otro." : "Este canal no responde ahora. Prueba otro.", 60000); if (jugador != null) jugador.stop(); return; }
        final int seg = esperas[Math.min(intentos - 1, esperas.length - 1)];
        mostrar(msg + " Reintento en " + seg + " s", seg * 1000L);
        ui.postDelayed(this::reproducir, seg * 1000L);
    }

    @Override protected void onStop() {
        super.onStop();
        if (jugador != null) { Player a = actual(); if (vod && a.getDuration() > 0) local.guardarProgreso(idActual, a.getCurrentPosition(), a.getDuration()); jugador.pause(); }
    }
    @Override protected void onStart() { super.onStart(); if (jugador != null && !remoto) jugador.play(); }
    @Override protected void onDestroy() {
        ui.removeCallbacksAndMessages(null);
        if (cast != null) { Emision.soltar(this); cast = null; } // la sesion del Chromecast sigue sin la pantalla
        if (jugador != null) { jugador.release(); jugador = null; }
        reporte.enviarAhora();
        super.onDestroy();
    }
}
