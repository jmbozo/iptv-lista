package cl.juan.iptv.claude;

import android.app.Activity;
import android.content.Intent;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.RecyclerView;

import android.graphics.Color;
import android.os.Handler;
import android.os.Looper;
import android.widget.FrameLayout;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.hls.DefaultHlsExtractorFactory;
import androidx.media3.exoplayer.hls.HlsMediaSource;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.exoplayer.source.MediaSource;
import androidx.media3.extractor.ts.DefaultTsPayloadReaderFactory;
import androidx.media3.ui.PlayerView;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.List;

/** Ficha de una película o serie: portada, datos, Ver o Continuar, favorito y, en series, la lista de capítulos con su avance. */
public class DetalleActivity extends Activity {
    private Datos datos;
    private Local local;
    private int id;
    // Celular: el video se reproduce aqui mismo, arriba de la ficha (en TV y tablet se abre el reproductor a pantalla completa).
    private boolean inline;
    private ScrollView svI;
    private PlayerView vista;
    private ExoPlayer jugador;
    private LinearLayout raizI, izq;
    private FrameLayout marco;
    private TextView barraTit, barraEst;
    private ImageView btnFav;
    private boolean pistasListas = false;
    private Reporte reporte;
    private Datos.Canal actual;
    private final List<String> fuentes = new ArrayList<>();
    private int idx = 0;
    private boolean retomado = false, volviendo = false;
    private long inicioMs = 0, primerCuadroMs = 0;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final ExecutorService hilo = Executors.newSingleThreadExecutor();
    private final Runnable marcarOk = () -> { if (actual != null && idx < fuentes.size()) reporte.add(fuentes.get(idx), "ok", "media3", primerCuadroMs); };
    private final Runnable marcarEstancado = () -> { if (idx < fuentes.size()) reporte.add(fuentes.get(idx), "estanca", "media3"); siguienteFuente(); };
    private final Runnable guardar = new Runnable() { @Override public void run() {
        if (jugador != null && actual != null) { long dur = jugador.getDuration(), p = jugador.getCurrentPosition(); if (dur > 0) local.guardarProgreso(actual.i, p, dur); ui.postDelayed(this, 10_000); }
    } };

    private int dp(float v) { return Ui.dp(this, v); }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        datos = new Datos(this); datos.cargarLocal();
        local = new Local(this);
        id = getIntent().getIntExtra("i", -1);
        // Celular en cualquier posicion. Una TV 1080p mide 960x540 dp, por eso se descarta por tipo de equipo y no solo por tamaño.
        boolean esTv = (getResources().getConfiguration().uiMode & android.content.res.Configuration.UI_MODE_TYPE_MASK) == android.content.res.Configuration.UI_MODE_TYPE_TELEVISION
                || getPackageManager().hasSystemFeature("android.software.leanback");
        inline = !esTv && getResources().getConfiguration().smallestScreenWidthDp < 600;
        if (inline) montarInline();
        armar();
    }

    @Override protected void onResume() {
        super.onResume(); armar();
        if (inline && volviendo && jugador != null) { // vuelve de pantalla completa: sigue donde quedo (o en el capitulo al que paso)
            volviendo = false;
            List<Integer> rec = local.recientes();
            Datos.Canal n = !rec.isEmpty() ? datos.porId(rec.get(0)) : null;
            reproducirAqui(n != null && actual != null && n.serie != null && n.serie.equals(actual.serie) ? n : actual);
        } else if (inline && jugador != null && actual != null) jugador.play();
    }

    @Override protected void onStop() {
        super.onStop();
        if (jugador != null) { if (actual != null && jugador.getDuration() > 0) local.guardarProgreso(actual.i, jugador.getCurrentPosition(), jugador.getDuration()); jugador.pause(); }
    }

    @Override protected void onDestroy() {
        ui.removeCallbacksAndMessages(null);
        if (jugador != null) { jugador.release(); jugador = null; }
        if (reporte != null) reporte.enviarAhora();
        super.onDestroy();
    }

    // ---- reproductor integrado (celular) ----
    private void montarInline() {
        final Datos.Canal c = datos.porId(id);
        if (c == null) { finish(); return; }
        reporte = Reporte.de(this, datos);
        raizI = new LinearLayout(this); raizI.setBackgroundColor(Ui.FONDO);
        izq = new LinearLayout(this); izq.setOrientation(LinearLayout.VERTICAL);
        marco = new FrameLayout(this); marco.setBackgroundColor(Color.BLACK);
        vista = new PlayerView(this); vista.setKeepScreenOn(true);
        vista.setFullscreenButtonClickListener(esFull -> pantallaCompleta());
        marco.addView(vista, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        izq.addView(marco);
        izq.addView(barra(c));
        svI = new ScrollView(this);
        raizI.addView(izq); raizI.addView(svI);
        acomodar();
        setContentView(raizI);
        jugador = new ExoPlayer.Builder(this).build();
        Pistas.aplicarPreferencias(jugador, local);
        vista.setPlayer(jugador);
        jugador.addListener(new Player.Listener() {
            @Override public void onTracksChanged(androidx.media3.common.Tracks t) { if (!pistasListas && !t.getGroups().isEmpty()) { pistasListas = true; Pistas.auto(jugador, local, t); } }
            @Override public void onVideoSizeChanged(androidx.media3.common.VideoSize v) { estadoFuente(); }
            @Override public void onPlaybackStateChanged(int estado) {
                ui.removeCallbacks(marcarEstancado);
                if (estado == Player.STATE_BUFFERING) ui.postDelayed(marcarEstancado, 12_000);
                if (estado == Player.STATE_ENDED && actual != null) { local.terminado(actual.i); siguienteCapitulo(); return; }
                if (estado == Player.STATE_READY) {
                    if (!retomado) {
                        retomado = true;
                        long p = local.posicion(actual.i), dur = jugador.getDuration();
                        if (p > 10_000 && dur > 0 && p < dur - 30_000) jugador.seekTo(p);
                        ui.removeCallbacks(guardar); ui.post(guardar);
                    }
                    if (primerCuadroMs == 0 && inicioMs > 0) primerCuadroMs = android.os.SystemClock.elapsedRealtime() - inicioMs;
                    ui.removeCallbacks(marcarOk); ui.postDelayed(marcarOk, 30_000);
                    estadoFuente();
                }
            }
            @Override public void onPlayerError(PlaybackException e) {
                if (idx < fuentes.size()) reporte.add(fuentes.get(idx), "falla", "media3");
                siguienteFuente();
            }
        });
        reproducirAqui(c.serie != null ? siguienteCapitulo(c.serie) : c);
    }

    /** Vertical: video arriba y ficha abajo. Horizontal: video con su barra a la izquierda y ficha a la derecha. */
    private void acomodar() {
        final int M = ViewGroup.LayoutParams.MATCH_PARENT, W = ViewGroup.LayoutParams.WRAP_CONTENT;
        boolean horiz = getResources().getConfiguration().orientation == android.content.res.Configuration.ORIENTATION_LANDSCAPE;
        raizI.setOrientation(horiz ? LinearLayout.HORIZONTAL : LinearLayout.VERTICAL);
        if (horiz) {
            izq.setLayoutParams(new LinearLayout.LayoutParams(0, M, 11));
            marco.setLayoutParams(new LinearLayout.LayoutParams(M, 0, 1));
            svI.setLayoutParams(new LinearLayout.LayoutParams(0, M, 9));
        } else {
            izq.setLayoutParams(new LinearLayout.LayoutParams(M, W));
            marco.setLayoutParams(new LinearLayout.LayoutParams(M, getResources().getDisplayMetrics().widthPixels * 9 / 16));
            svI.setLayoutParams(new LinearLayout.LayoutParams(M, 0, 1));
        }
    }

    @Override public void onConfigurationChanged(android.content.res.Configuration nueva) {
        super.onConfigurationChanged(nueva);
        if (inline && raizI != null) acomodar(); // gira sin cortar el video
    }

    private ImageView icono(int res, View.OnClickListener al) {
        ImageView v = new ImageView(this);
        v.setImageResource(res); v.setColorFilter(Ui.TEXTO); v.setPadding(dp(11), dp(11), dp(11), dp(11));
        v.setBackground(Ui.fondo(this, false, 12)); v.setFocusable(true); v.setClickable(true); v.setOnClickListener(al);
        return v;
    }

    private void pintarFavorito(boolean f) { btnFav.setImageResource(f ? R.drawable.ic_estrella_llena : R.drawable.ic_estrella); btnFav.setColorFilter(f ? Ui.ACENTO : Ui.TEXTO); }

    /** Barra bajo el video: titulo, estado de la fuente y acciones (favorito, ampliar, opciones, cerrar). */
    private View barra(final Datos.Canal c) {
        LinearLayout b = new LinearLayout(this); b.setGravity(Gravity.CENTER_VERTICAL); b.setPadding(dp(14), dp(8), dp(8), dp(8));
        LinearLayout t = new LinearLayout(this); t.setOrientation(LinearLayout.VERTICAL);
        barraTit = new TextView(this); barraTit.setTextColor(Ui.TEXTO); barraTit.setTextSize(17); barraTit.setTypeface(null, android.graphics.Typeface.BOLD);
        barraTit.setSingleLine(true); barraTit.setEllipsize(android.text.TextUtils.TruncateAt.END);
        barraEst = new TextView(this); barraEst.setTextColor(Ui.ACENTO); barraEst.setTextSize(13); barraEst.setSingleLine(true); barraEst.setEllipsize(android.text.TextUtils.TruncateAt.END);
        t.addView(barraTit); t.addView(barraEst);
        b.addView(t, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        btnFav = icono(R.drawable.ic_estrella, x -> { boolean f = local.alternarFavorito(c.i); pintarFavorito(f); Toast.makeText(this, f ? "Agregado a favoritos" : "Quitado de favoritos", Toast.LENGTH_SHORT).show(); });
        pintarFavorito(local.esFavorito(c.i));
        ImageView[] bs = {btnFav, icono(R.drawable.ic_ampliar, x -> pantallaCompleta()),
                icono(R.drawable.ic_mas, x -> Pistas.menu(this, jugador, local, haySiguiente() ? () -> siguienteCapitulo() : null)), icono(R.drawable.ic_cerrar, x -> finish())};
        for (ImageView v : bs) { LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(dp(44), dp(44)); p.leftMargin = dp(6); b.addView(v, p); }
        return b;
    }

    private boolean haySiguiente() {
        if (actual == null || actual.serie == null) return false;
        List<Datos.Canal> eps = datos.episodios(actual.serie);
        return !eps.isEmpty() && eps.get(eps.size() - 1).i != actual.i;
    }

    /** "720p · Fuente 1 de 2" */
    private void estadoFuente() {
        if (barraEst == null || jugador == null) return;
        int alto = jugador.getVideoSize().height;
        barraEst.setText((alto > 0 ? alto + "p" : "Cargando…") + "  ·  Fuente " + (idx + 1) + " de " + Math.max(1, fuentes.size()));
    }

    private void reproducirAqui(final Datos.Canal c) {
        if (jugador == null || c == null) return;
        actual = c; local.verReciente(c.i);
        fuentes.clear(); fuentes.add(c.u); idx = 0; retomado = false; pistasListas = false;
        barraTit.setText(c.serie != null ? c.serie + "  ·  T" + c.temp + " E" + c.ep : c.t); estadoFuente();
        hilo.execute(() -> { final List<String> r = datos.respaldosDe(c.i); ui.post(() -> { if (actual == c) for (String u : r) if (!fuentes.contains(u)) fuentes.add(u); if (actual == c) estadoFuente(); }); });
        cargarFuente();
    }

    private void cargarFuente() {
        String u = fuentes.get(idx);
        MediaItem item = MediaItem.fromUri(u);
        MediaSource ms;
        if (u.toLowerCase().contains(".m3u8") || "hls".equals(actual.f)) {
            DefaultHttpDataSource.Factory http = new DefaultHttpDataSource.Factory().setUserAgent("IPTV-Claude/1.5").setAllowCrossProtocolRedirects(true).setConnectTimeoutMs(10000).setReadTimeoutMs(15000);
            int flags = DefaultTsPayloadReaderFactory.FLAG_ALLOW_NON_IDR_KEYFRAMES | DefaultTsPayloadReaderFactory.FLAG_DETECT_ACCESS_UNITS;
            ms = new HlsMediaSource.Factory(http).setExtractorFactory(new DefaultHlsExtractorFactory(flags, false)).createMediaSource(item);
        } else ms = new DefaultMediaSourceFactory(this).createMediaSource(item);
        inicioMs = android.os.SystemClock.elapsedRealtime(); primerCuadroMs = 0;
        jugador.setMediaSource(ms); jugador.prepare(); jugador.setPlayWhenReady(true);
    }

    private void siguienteFuente() {
        ui.removeCallbacks(marcarOk); ui.removeCallbacks(marcarEstancado);
        if (jugador == null) return;
        if (idx + 1 < fuentes.size()) { idx++; estadoFuente(); Toast.makeText(this, "Probando otra fuente…", Toast.LENGTH_SHORT).show(); retomado = false; cargarFuente(); }
        else { jugador.stop(); Toast.makeText(this, "Este título no responde ahora. Prueba otro.", Toast.LENGTH_LONG).show(); }
    }

    /** Al terminar un capitulo pasa solo al siguiente, aqui mismo. */
    private void siguienteCapitulo() {
        if (actual == null || actual.serie == null) return;
        List<Datos.Canal> eps = datos.episodios(actual.serie);
        for (int k = 0; k < eps.size(); k++) if (eps.get(k).i == actual.i && k + 1 < eps.size()) { Toast.makeText(this, "Siguiente: " + eps.get(k + 1).t, Toast.LENGTH_SHORT).show(); reproducirAqui(eps.get(k + 1)); armar(); return; }
    }

    private void pantallaCompleta() {
        if (jugador == null || actual == null) return;
        if (jugador.getDuration() > 0) local.guardarProgreso(actual.i, jugador.getCurrentPosition(), jugador.getDuration());
        jugador.pause(); volviendo = true;
        Datos.Canal c = actual;
        Intent i = new Intent(this, PlayerActivity.class);
        i.putExtra("i", c.i).putExtra("t", c.t).putExtra("u", c.u).putExtra("f", c.f).putExtra("d", c.sinIdr).putExtra("mp", c.mp).putExtra("vod", true).putExtra("full", true);
        if (c.serie != null) i.putExtra("serie", c.serie);
        startActivity(i);
    }

    private TextView boton(String texto, boolean principal) {
        TextView t = new TextView(this);
        t.setText(texto); t.setTextSize(16); t.setTypeface(null, android.graphics.Typeface.BOLD); t.setFocusable(true); t.setClickable(true);
        t.setPadding(dp(22), dp(10), dp(22), dp(10)); t.setGravity(Gravity.CENTER);
        if (principal) { GradientDrawable g = new GradientDrawable(); g.setColor(Ui.ACENTO); g.setCornerRadius(dp(10)); t.setBackground(g); t.setTextColor(0xFF06231F); }
        else { t.setBackground(Ui.fondo(this, false, 10)); t.setTextColor(Ui.TEXTO); }
        Ui.conFoco(t, 1.08f);
        return t;
    }

    private void armar() {
        final Datos.Canal c = datos.porId(id);
        if (c == null) { finish(); return; }
        final boolean ang = inline || getResources().getConfiguration().screenWidthDp < 600; // celular: ficha en una sola columna
        ScrollView sv = inline ? svI : new ScrollView(this);
        sv.removeAllViews();
        sv.setBackgroundColor(Ui.FONDO);
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(dp(ang ? 16 : 28), dp(24), dp(ang ? 16 : 28), dp(24));
        col.setClipChildren(false);

        LinearLayout cab = new LinearLayout(this);
        cab.setOrientation(ang ? LinearLayout.VERTICAL : LinearLayout.HORIZONTAL);
        cab.setGravity(ang ? Gravity.CENTER_HORIZONTAL : Gravity.CENTER_VERTICAL);
        ImageView im = new ImageView(this); im.setScaleType(ImageView.ScaleType.FIT_CENTER); im.setBackground(Ui.fondo(this, false, 12));
        im.setPadding(dp(8), dp(8), dp(8), dp(8));
        Imagenes.cargar(im, c.l);
        boolean cartel = Ui.esCartel(c.l);
        if (!inline) cab.addView(im, ang ? new LinearLayout.LayoutParams(dp(cartel ? 150 : 240), dp(cartel ? 225 : 150)) : new LinearLayout.LayoutParams(dp(cartel ? 130 : 170), dp(cartel ? 195 : 170)));
        LinearLayout datosCol = new LinearLayout(this); datosCol.setOrientation(LinearLayout.VERTICAL);
        datosCol.setPadding(ang ? 0 : dp(22), ang ? dp(16) : 0, 0, 0);
        if (ang) datosCol.setGravity(Gravity.CENTER_HORIZONTAL);
        TextView tit = new TextView(this); tit.setText(c.serie != null ? c.serie : c.t); tit.setTextColor(Ui.TEXTO); tit.setTextSize(28); tit.setTypeface(null, android.graphics.Typeface.BOLD);
        TextView meta = new TextView(this); meta.setTextColor(Ui.SUAVE); meta.setTextSize(14); meta.setPadding(0, dp(6), 0, 0);
        StringBuilder m = new StringBuilder(c.serie != null ? "Serie" : "Película");
        if (c.y > 0) m.append("  ·  ").append(c.y);
        if (c.p != null && c.p.length() > 0) m.append("  ·  ").append(c.p);
        if (c.k >= 0 && c.k < datos.cats.size()) m.append("  ·  ").append(datos.cats.get(c.k));
        if (c.serie != null) m.append("  ·  ").append(datos.episodios(c.serie).size()).append(" capítulos");
        meta.setText(m.toString());
        if (ang) { tit.setGravity(Gravity.CENTER); tit.setTextSize(24); meta.setGravity(Gravity.CENTER); }
        if (!inline) datosCol.addView(tit); // en celular el titulo va en la barra bajo el video
        datosCol.addView(meta);
        LinearLayout acciones = new LinearLayout(this);
        acciones.setOrientation(ang ? LinearLayout.VERTICAL : LinearLayout.HORIZONTAL);
        LinearLayout.LayoutParams ap = new LinearLayout.LayoutParams(ang ? ViewGroup.LayoutParams.MATCH_PARENT : ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT); ap.topMargin = dp(18);

        final Datos.Canal objetivo = c.serie != null ? siguienteCapitulo(c.serie) : c;
        long pos = local.posicion(objetivo.i);
        String etq = pos > 10_000 ? "▶  Continuar  " + tiempo(pos) : "▶  Ver";
        TextView ver = boton(etq, true);
        ver.setOnClickListener(x -> reproducir(objetivo));
        if (!inline) acciones.addView(ver, new LinearLayout.LayoutParams(ang ? ViewGroup.LayoutParams.MATCH_PARENT : ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        final TextView fav = boton(local.esFavorito(c.i) ? "★ En favoritos" : "☆ Favorito", false);
        LinearLayout.LayoutParams fp = new LinearLayout.LayoutParams(ang ? ViewGroup.LayoutParams.MATCH_PARENT : ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT); if (ang) fp.topMargin = dp(10); else fp.leftMargin = dp(12);
        fav.setOnClickListener(x -> { boolean f = local.alternarFavorito(c.i); fav.setText(f ? "★ En favoritos" : "☆ Favorito"); Toast.makeText(this, f ? "Agregado a favoritos" : "Quitado de favoritos", Toast.LENGTH_SHORT).show(); });
        acciones.addView(fav, fp);
        if (!inline) datosCol.addView(acciones, ap); // en celular Favorito esta en la barra
        cab.addView(datosCol, ang ? new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT) : new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        col.addView(cab);
        agregarSinopsis(col, c);

        if (c.serie != null) {
            TextView h = new TextView(this); h.setText("Capítulos"); h.setTextColor(Ui.TEXTO); h.setTextSize(18); h.setTypeface(null, android.graphics.Typeface.BOLD);
            h.setPadding(0, dp(24), 0, dp(8));
            col.addView(h);
            int temp = -1;
            for (final Datos.Canal e : datos.episodios(c.serie)) {
                if (e.temp != temp) {
                    temp = e.temp;
                    TextView th = new TextView(this); th.setText("Temporada " + temp); th.setTextColor(Ui.ACENTO); th.setTextSize(14); th.setPadding(0, dp(10), 0, dp(4));
                    col.addView(th);
                }
                float pr = local.progreso(e.i);
                TextView t = new TextView(this);
                t.setText("Capítulo " + e.ep + (pr >= 0.95f ? "   ✓ visto" : pr > 0 ? "   " + Math.round(pr * 100) + " %" : ""));
                t.setTextColor(Ui.TEXTO); t.setTextSize(16); t.setFocusable(true); t.setClickable(true);
                t.setPadding(dp(16), dp(10), dp(16), dp(10)); t.setBackground(Ui.fondo(this, false, 8));
                Ui.conFoco(t, 1.02f);
                t.setOnClickListener(x -> reproducir(e));
                LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT); lp.bottomMargin = dp(4);
                col.addView(t, lp);
            }
        }
        agregarSimilares(col, c);
        sv.addView(col);
        if (!inline) { setContentView(sv); ver.requestFocus(); }
    }

    private void titulo(LinearLayout col, String t) {
        TextView h = new TextView(this); h.setText(t); h.setTextColor(Ui.TEXTO); h.setTextSize(18); h.setTypeface(null, android.graphics.Typeface.BOLD);
        h.setPadding(0, dp(22), 0, dp(8)); col.addView(h);
    }

    /** Sinopsis de Wikipedia: aparece sola cuando llega (guardada en el equipo para la proxima vez). */
    private void agregarSinopsis(LinearLayout col, final Datos.Canal c) {
        final LinearLayout caja = new LinearLayout(this); caja.setOrientation(LinearLayout.VERTICAL); caja.setVisibility(View.GONE);
        titulo(caja, "Sinopsis");
        final TextView tx = new TextView(this); tx.setTextColor(0xFFC5D0E0); tx.setTextSize(15); tx.setLineSpacing(0, 1.2f);
        caja.addView(tx);
        TextView fu = new TextView(this); fu.setText("Fuente: Wikipedia"); fu.setTextColor(Ui.SUAVE); fu.setTextSize(11); fu.setPadding(0, dp(6), 0, 0);
        caja.addView(fu);
        col.addView(caja);
        final String nombre = c.serie != null ? c.serie : c.t;
        String g = Sinopsis.guardada(this, nombre);
        if (g != null) { tx.setText(g); caja.setVisibility(View.VISIBLE); return; }
        final boolean serie = c.serie != null; final int anio = serie ? (c.sy > 0 ? c.sy : c.y) : c.y;
        new Thread(() -> {
            final String r = Sinopsis.buscar(this, nombre, serie, anio);
            if (r != null) runOnUiThread(() -> { if (!isFinishing()) { tx.setText(r); caja.setVisibility(View.VISIBLE); } });
        }).start();
    }

    /** "Similares": mismo tipo y categoria, estreno cercano y con portada; se calcula con el catalogo del equipo. */
    private List<Datos.Canal> similares(Datos.Canal c) {
        final boolean esSerie = c.serie != null;
        final int base = esSerie ? (c.sy > 0 ? c.sy : c.y) : c.y;
        final Map<Datos.Canal, Integer> pt = new HashMap<>();
        List<Datos.Canal> cand = new ArrayList<>();
        Set<String> vistas = new HashSet<>();
        for (Datos.Canal x : datos.canales) {
            if (x.i == c.i) continue;
            if (esSerie) { if (x.serie == null || x.serie.equals(c.serie) || !vistas.add(x.serie)) continue; }
            else if (!"p".equals(x.tp) || x.serie != null) continue;
            int p = x.k == c.k ? 3 : 0;
            int yx = esSerie ? (x.sy > 0 ? x.sy : x.y) : x.y;
            if (base > 0 && yx > 0) { int d = Math.abs(base - yx); p += d <= 2 ? 2 : d <= 5 ? 1 : 0; }
            if (p < 2) continue;
            p += Ui.esCartel(x.l) ? 2 : (x.l != null && x.l.length() > 8 ? 1 : 0);
            cand.add(x); pt.put(x, p);
        }
        java.util.Collections.sort(cand, (a, b) -> { int d = pt.get(b) - pt.get(a); return d != 0 ? d : (b.y - a.y); });
        return cand.size() > 20 ? new ArrayList<>(cand.subList(0, 20)) : cand;
    }

    private void agregarSimilares(LinearLayout col, Datos.Canal c) {
        final List<Datos.Canal> sim = similares(c);
        if (sim.isEmpty()) return;
        titulo(col, c.serie != null ? "Series similares" : "Películas similares");
        RecyclerView r = new RecyclerView(this);
        r.setLayoutManager(new LinearLayoutManager(this, LinearLayoutManager.HORIZONTAL, false));
        r.setClipChildren(false); r.setClipToPadding(false); r.setPadding(dp(2), dp(4), dp(2), dp(8));
        r.setNestedScrollingEnabled(false);
        r.setAdapter(new RecyclerView.Adapter<RecyclerView.ViewHolder>() {
            @Override public int getItemCount() { return sim.size(); }
            @Override public RecyclerView.ViewHolder onCreateViewHolder(ViewGroup p, int t) {
                Ui.Tarjeta tj = Ui.tarjeta(DetalleActivity.this, true);
                RecyclerView.LayoutParams rp = new RecyclerView.LayoutParams(dp(124), ViewGroup.LayoutParams.WRAP_CONTENT); rp.setMargins(0, 0, dp(8), 0);
                tj.raiz.setLayoutParams(rp); tj.raiz.setTag(tj);
                return new RecyclerView.ViewHolder(tj.raiz) { };
            }
            @Override public void onBindViewHolder(RecyclerView.ViewHolder h, int pos) {
                Ui.Tarjeta tj = (Ui.Tarjeta) h.itemView.getTag();
                final Datos.Canal x = sim.get(pos);
                tj.nombre.setText(x.serie != null ? x.serie : x.t);
                Imagenes.cargar(tj.imagen, x.l); Ui.progreso(tj, 0);
                tj.raiz.setOnClickListener(v -> { Intent i = new Intent(DetalleActivity.this, DetalleActivity.class); i.putExtra("i", x.i); startActivity(i); });
            }
        });
        col.addView(r, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(236)));
    }

    /** El capítulo que sigue: el primero con avance sin terminar, o el primero que no se ha visto. */
    private Datos.Canal siguienteCapitulo(String serie) {
        List<Datos.Canal> eps = datos.episodios(serie);
        for (Datos.Canal e : eps) { float p = local.progreso(e.i); if (p > 0 && p < 0.95f) return e; }
        Datos.Canal ultimo = null;
        for (Datos.Canal e : eps) { if (local.progreso(e.i) >= 0.95f) ultimo = e; else if (ultimo != null) return e; }
        return eps.get(0);
    }

    private String tiempo(long ms) {
        long s = ms / 1000;
        return s >= 3600 ? String.format("%d:%02d:%02d", s / 3600, (s % 3600) / 60, s % 60) : String.format("%d:%02d", s / 60, s % 60);
    }

    private void reproducir(Datos.Canal c) {
        if (inline) { reproducirAqui(c); return; } // celular: el capitulo elegido suena arriba, sin salir de la ficha
        local.verReciente(c.serie != null ? c.i : c.i);
        Intent i = new Intent(this, PlayerActivity.class);
        i.putExtra("i", c.i).putExtra("t", c.t).putExtra("u", c.u).putExtra("f", c.f).putExtra("d", c.sinIdr).putExtra("mp", c.mp).putExtra("vod", true);
        if (c.serie != null) i.putExtra("serie", c.serie);
        startActivity(i);
    }
}
