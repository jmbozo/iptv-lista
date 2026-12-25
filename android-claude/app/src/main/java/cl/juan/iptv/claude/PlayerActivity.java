package cl.juan.iptv.claude;

import android.app.Activity;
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

import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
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
public class PlayerActivity extends Activity {
    private static final String MECANISMO = "media3";
    private ExoPlayer jugador;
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
        raiz.addView(vista, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        aviso = new TextView(this);
        aviso.setTextColor(Color.WHITE); aviso.setTextSize(16); aviso.setBackgroundColor(0x99000000);
        aviso.setPadding(24, 12, 24, 12);
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP | Gravity.START);
        lp.setMargins(24, 24, 24, 24);
        raiz.addView(aviso, lp);
        setContentView(raiz);
        mostrar(titulo, 4000);

        jugador = new ExoPlayer.Builder(this).build();
        vista.setPlayer(jugador);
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
    private final Runnable guardar = new Runnable() {
        @Override public void run() {
            if (jugador != null && vod) {
                long d = jugador.getDuration(), p = jugador.getCurrentPosition();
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
    @Override protected void onStart() { super.onStart(); if (jugador != null) jugador.play(); }
    @Override protected void onDestroy() {
        ui.removeCallbacksAndMessages(null);
        if (jugador != null) { jugador.release(); jugador = null; }
        reporte.enviarAhora();
        super.onDestroy();
    }
}
