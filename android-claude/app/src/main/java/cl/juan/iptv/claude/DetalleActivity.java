package cl.juan.iptv.claude;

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
public class DetalleActivity extends androidx.fragment.app.FragmentActivity {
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
    private TextView btnFav, barraDat;
    private LinearLayout filaPestanas;
    private ImageView lupa;
    private int tempVista = -1; // temporada elegida en la ficha; -1 = la del capitulo que sigue
    private boolean pistasListas = false;
    // Panel junto al video: ficha del titulo, o catalogo y busqueda sin dejar de ver.
    private static final int FICHA = 0, PELIS = 1, SERIES = 2, VIVO = 3;
    private static final String[] PESTANAS = {"Ficha", "Películas", "Series", "En vivo"};
    private LinearLayout panel, pestanas;
    private android.widget.EditText buscar;
    private RecyclerView grilla;
    private TextView vacio;
    private int modo = FICHA;
    private boolean panelPoster = true; // toda la cuadricula con la misma medida
    private final List<Datos.Canal> resultados = new ArrayList<>();
    private androidx.media3.cast.CastPlayer cast; // null si el equipo no tiene Google Play Services
    private boolean remoto = false;               // true mientras se ve en el Chromecast
    private Reporte reporte;
    private Datos.Canal actual;
    private final List<String> fuentes = new ArrayList<>();
    private int idx = 0;
    private boolean retomado = false, volviendo = false;
    private long inicioMs = 0, primerCuadroMs = 0;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final ExecutorService hilo = Executors.newSingleThreadExecutor();
    private final Runnable marcarOk = () -> { if (actual != null && idx < fuentes.size()) { reporte.add(fuentes.get(idx), "ok", "media3", primerCuadroMs); if (esVod(actual)) local.sirvio(actual.u, fuentes.get(idx)); } };
    private final Espera espera = new Espera();
    private final Runnable avisarLento = () -> { if (barraEst != null && jugador != null && jugador.getPlaybackState() == Player.STATE_BUFFERING) { if (!remoto && this.vueltas == 0 && idx + 1 < fuentes.size()) { siguienteFuente(); return; } barraEst.setText(Espera.LENTO); pedirOtra(); } };
    private final java.util.Set<String> pedidas = new java.util.HashSet<>();
    /** Pide otra copia al núcleo; si al llegar sigue sin cargar, cambia sola. */
    private void pedirOtra() {
        if (remoto || actual == null || idx >= fuentes.size()) return; final String u = fuentes.get(idx); final Datos.Canal cual = actual; if (!pedidas.add(u)) return;
        hilo.execute(() -> { final List<String> l = datos.otraCopia(u); ui.post(() -> {
            if (actual != cual || jugador == null || l.isEmpty()) return;
            int k = idx + 1; for (String x : l) if (!fuentes.contains(x)) fuentes.add(Math.min(k++, fuentes.size()), x);
            if (k > idx + 1 && !remoto && idx < fuentes.size() && u.equals(fuentes.get(idx)) && jugador.getPlaybackState() == Player.STATE_BUFFERING) siguienteFuente();
        }); });
    }
    private void vigilar() { ui.removeCallbacks(this.marcarEstancado); ui.postDelayed(this.marcarEstancado, actual != null && esVod(actual) ? Espera.limite(idx + 1 < fuentes.size()) : 12_000); }
    private final Runnable marcarEstancado = () -> { if (actual != null && esVod(actual) && espera.avanza(jugador)) { vigilar(); return; } if (idx < fuentes.size()) reporte.add(fuentes.get(idx), "estanca", "media3"); siguienteFuente(); };
    private final Runnable guardar = new Runnable() { @Override public void run() {
        if (jugador != null && actual != null) { guardarAhora(); ui.postDelayed(this, 10_000); }
    } };

    private int dp(float v) { return Ui.dp(this, v); }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        datos = new Datos(this); datos.cargarLocal();
        local = new Local(this);
        id = getIntent().getIntExtra("i", -1);
        inline = Ui.celular(this);
        Datos.Canal ini = datos.porId(id);
        if (ini != null && !esVod(ini)) catVivo = categoria(ini);
        if (inline) montarInline();
        armar();
        if (inline) { Guia.cargar(this, this::guiaNueva); ui.postDelayed(minuto, 60_000); }
    }

    @Override protected void onResume() {
        super.onResume(); armar();
        if (inline && volviendo && jugador != null) { // vuelve de pantalla completa: sigue donde quedo (o en el capitulo al que paso)
            volviendo = false;
            tomarCast();
            remoto = cast != null && cast.isCastSessionAvailable();
            vista.setPlayer(remoto ? cast : jugador);
            List<Integer> rec = local.recientes();
            Datos.Canal n = !rec.isEmpty() ? datos.porId(rec.get(0)) : null;
            Datos.Canal sigue = n != null && actual != null && n.serie != null && n.serie.equals(actual.serie) ? n : actual;
            if (remoto && cast.getMediaItemCount() > 0) { actual = sigue; rotular(); } // ya se ve en la TV: solo retoma los controles
            else reproducirAqui(sigue);
        } else if (inline && jugador != null && actual != null) {
            tomarCast();
            boolean disp = cast != null && cast.isCastSessionAvailable();
            if (disp && !remoto) pasarARemoto(); else if (!disp && remoto) volverALocal(); else if (!remoto) { retomarVivo(); jugador.play(); }
        }
    }

    @Override protected void onStop() {
        super.onStop(); parado = true;
        if (jugador != null) { if (!volviendo) guardarAhora(); ui.removeCallbacks(marcarOk); ui.removeCallbacks(marcarEstancado); ui.removeCallbacks(reintento); jugador.pause(); }
    }

    @Override protected void onDestroy() {
        ui.removeCallbacksAndMessages(null);
        Emision.soltar(this); // la TV sigue reproduciendo
        if (jugador != null) { jugador.release(); jugador = null; }
        if (reporte != null) reporte.enviarAhora();
        super.onDestroy();
    }

    // ---- reproductor integrado (celular) ----
    private void montarInline() {
        final Datos.Canal c = datos.porId(id);
        if (c == null) { finish(); return; }
        AudioServicio.pausar(); // un video calla al podcast
        reporte = Reporte.de(this, datos);
        raizI = new LinearLayout(this); raizI.setBackgroundColor(Ui.FONDO);
        izq = new LinearLayout(this); izq.setOrientation(LinearLayout.VERTICAL);
        marco = new FrameLayout(this); marco.setBackgroundColor(Color.BLACK);
        vista = new PlayerView(this); vista.setKeepScreenOn(true); Ui.vestirReproductor(vista);
        vista.setFullscreenButtonClickListener(esFull -> pantallaCompleta());
        marco.addView(vista, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        izq.addView(marco);
        svI = new ScrollView(this);
        try { cast = Emision.jugador(this); remoto = cast.isCastSessionAvailable(); } catch (Throwable t) { cast = null; remoto = false; }
        izq.addView(barra(c));
        armarPanel();
        raizI.addView(izq); raizI.addView(panel);
        raizI.setFocusableInTouchMode(true); // que el buscador no abra el teclado solo
        acomodar();
        setContentView(raizI);
        jugador = new ExoPlayer.Builder(this).build();
        Pistas.aplicarPreferencias(jugador, local);
        vista.setPlayer(remoto ? cast : jugador);
        jugador.addListener(new Player.Listener() {
            @Override public void onTracksChanged(androidx.media3.common.Tracks t) { if (!pistasListas && !t.getGroups().isEmpty()) { pistasListas = true; Pistas.auto(jugador, local, t); } }
            @Override public void onVideoSizeChanged(androidx.media3.common.VideoSize v) { estadoFuente(); }
            @Override public void onPlaybackStateChanged(int estado) {
                ui.removeCallbacks(marcarEstancado); ui.removeCallbacks(avisarLento);
                if (estado == Player.STATE_BUFFERING) { espera.parte(jugador); vigilar(); if (actual != null && esVod(actual)) ui.postDelayed(avisarLento, Espera.AVISO_MS); }
                if (estado == Player.STATE_ENDED && actual != null && !esVod(actual)) { siguienteFuente(); return; } // un canal en vivo no termina: se corto
                if (estado == Player.STATE_ENDED && actual != null) { local.terminado(actual.i); siguienteCapitulo(); return; }
                if (estado == Player.STATE_READY) {
                    if (!retomado) {
                        retomado = true;
                        long p = local.posicion(actual.i), dur = jugador.getDuration();
                        if (esVod(actual) && p > 10_000 && dur > 0 && p < dur - 30_000) jugador.seekTo(p);
                        ui.removeCallbacks(guardar); ui.post(guardar);
                    }
                    if (primerCuadroMs == 0 && inicioMs > 0) primerCuadroMs = android.os.SystemClock.elapsedRealtime() - inicioMs;
                    vueltas = 0; ui.removeCallbacks(marcarOk); ui.postDelayed(marcarOk, 30_000);
                    estadoFuente();
                }
            }
            @Override public void onPlayerError(PlaybackException e) {
                if (idx < fuentes.size()) reporte.add(fuentes.get(idx), "falla", "media3");
                siguienteFuente();
            }
        });
        reproducirAqui(c.serie != null ? local.sigue(datos.episodios(c.serie)) : c);
    }

    /** Vertical: video arriba y ficha abajo. Horizontal: video con su barra a la izquierda y ficha a la derecha. */
    private void acomodar() {
        final int M = ViewGroup.LayoutParams.MATCH_PARENT, W = ViewGroup.LayoutParams.WRAP_CONTENT;
        boolean horiz = getResources().getConfiguration().orientation == android.content.res.Configuration.ORIENTATION_LANDSCAPE;
        raizI.setOrientation(horiz ? LinearLayout.HORIZONTAL : LinearLayout.VERTICAL);
        if (horiz) {
            izq.setLayoutParams(new LinearLayout.LayoutParams(0, M, 11));
            marco.setLayoutParams(new LinearLayout.LayoutParams(M, 0, 1));
            panel.setLayoutParams(new LinearLayout.LayoutParams(0, M, 9));
        } else {
            izq.setLayoutParams(new LinearLayout.LayoutParams(M, W));
            marco.setLayoutParams(new LinearLayout.LayoutParams(M, getResources().getDisplayMetrics().widthPixels * 9 / 16));
            panel.setLayoutParams(new LinearLayout.LayoutParams(M, 0, 1));
        }
        if (grilla.getAdapter() == null) grilla.setAdapter(new Tarjetas()); // las tarjetas se ajustan solas a su columna
    }

    @Override public void onConfigurationChanged(android.content.res.Configuration nueva) {
        super.onConfigurationChanged(nueva);
        if (inline && raizI != null) acomodar(); // gira sin cortar el video
    }

    private ImageView icono(int res, String que, View.OnClickListener al) {
        ImageView v = new ImageView(this);
        v.setImageDrawable(Ui.icono(this, res, Ui.TEXTO, 24)); v.setScaleType(ImageView.ScaleType.CENTER); v.setContentDescription(que);
        v.setBackground(Ui.tocable(this, 0, 22)); v.setFocusable(true); v.setClickable(true); v.setOnClickListener(al);
        return v;
    }

    // ---- panel junto al video ----
    private void armarPanel() {
        final int M = ViewGroup.LayoutParams.MATCH_PARENT, W = ViewGroup.LayoutParams.WRAP_CONTENT;
        panel = new LinearLayout(this); panel.setOrientation(LinearLayout.VERTICAL);
        buscar = Ui.buscador(this);
        buscar.setOnEditorActionListener((v, a, e) -> { cerrarTeclado(); return true; });
        buscar.addTextChangedListener(new android.text.TextWatcher() {
            public void beforeTextChanged(CharSequence s, int a, int c, int d) { }
            public void onTextChanged(CharSequence s, int a, int c, int d) { }
            public void afterTextChanged(android.text.Editable e) { mostrarPanel(); }
        });
        // Pestañas y, al final, la lupa: el buscador se abre solo cuando se pide.
        filaPestanas = new LinearLayout(this); filaPestanas.setGravity(Gravity.CENTER_VERTICAL); filaPestanas.setPadding(dp(Ui.MARGEN), 0, dp(4), 0);
        android.widget.HorizontalScrollView hs = new android.widget.HorizontalScrollView(this); hs.setHorizontalScrollBarEnabled(false);
        pestanas = new LinearLayout(this); hs.addView(pestanas);
        filaPestanas.addView(hs, new LinearLayout.LayoutParams(0, W, 1));
        lupa = icono(R.drawable.ic_buscar, "Buscar", v -> abrirBuscador(buscar.getVisibility() != View.VISIBLE));
        filaPestanas.addView(lupa, new LinearLayout.LayoutParams(dp(44), dp(44)));
        panel.addView(filaPestanas, new LinearLayout.LayoutParams(M, W));
        View linea = new View(this); linea.setBackgroundColor(Ui.PANEL); panel.addView(linea, new LinearLayout.LayoutParams(M, dp(1)));
        LinearLayout.LayoutParams bp = new LinearLayout.LayoutParams(M, W); bp.setMargins(dp(Ui.MARGEN), dp(12), dp(Ui.MARGEN), dp(4));
        buscar.setVisibility(View.GONE); panel.addView(buscar, bp);
        catsScroll = new android.widget.HorizontalScrollView(this); catsScroll.setHorizontalScrollBarEnabled(false);
        cats = new LinearLayout(this); cats.setPadding(dp(Ui.MARGEN), dp(12), dp(8), dp(4)); catsScroll.addView(cats);
        panel.addView(catsScroll, new LinearLayout.LayoutParams(M, W));
        FrameLayout caja = new FrameLayout(this);
        caja.addView(svI, new FrameLayout.LayoutParams(M, M));
        grilla = new RecyclerView(this); grilla.setLayoutManager(new androidx.recyclerview.widget.GridLayoutManager(this, 3));
        grilla.setClipToPadding(false);
        caja.addView(grilla, new FrameLayout.LayoutParams(M, M));
        vacio = Ui.texto(this, "", Ui.CUERPO, Ui.SUAVE, false); vacio.setGravity(Gravity.CENTER); vacio.setPadding(dp(40), dp(40), dp(40), 0);
        caja.addView(vacio, new FrameLayout.LayoutParams(M, W));
        panel.addView(caja, new LinearLayout.LayoutParams(M, 0, 1));
        mostrarPanel();
    }

    private void abrirBuscador(boolean abre) {
        buscar.setVisibility(abre ? View.VISIBLE : View.GONE);
        lupa.setImageDrawable(Ui.icono(this, abre ? R.drawable.ic_cerrar : R.drawable.ic_buscar, Ui.TEXTO, 24)); lupa.setContentDescription(abre ? "Cerrar la búsqueda" : "Buscar");
        if (!abre) { cerrarTeclado(); if (buscar.length() > 0) buscar.setText(""); return; }
        buscar.requestFocus(); buscar.post(() -> ((android.view.inputmethod.InputMethodManager) getSystemService(INPUT_METHOD_SERVICE)).showSoftInput(buscar, 0));
    }

    private void cerrarTeclado() {
        ((android.view.inputmethod.InputMethodManager) getSystemService(INPUT_METHOD_SERVICE)).hideSoftInputFromWindow(buscar.getWindowToken(), 0);
        buscar.clearFocus();
    }

    private static boolean esVod(Datos.Canal c) { return c.vod(); }



    // ---- canales en vivo ----
    private LinearLayout cats, cajaAhora;
    private android.widget.HorizontalScrollView catsScroll;
    private String catVivo = "Chile";
    private boolean panelLista = false; // solo canales: se ven en lista
    private int vueltas = 0;            // veces que se repasaron todas las fuentes de un canal caido
    private final Runnable reintento = () -> { if (jugador != null && actual != null) cargarFuente(); };
    private final Runnable minuto = new Runnable() { @Override public void run() { pintarAhora(); ui.postDelayed(this, 60_000); } };

    private String categoria(Datos.Canal c) { return datos.categoria(c); }

    private void guiaNueva() {
        if (isFinishing() || jugador == null) return;
        if (actual != null && !esVod(actual)) armar();
        if (panelLista && grilla.getAdapter() != null) grilla.getAdapter().notifyDataSetChanged();
    }

    /** Tras una pausa larga el punto donde quedo ya no existe: vuelve al presente. */
    private boolean parado = false;
    private void retomarVivo() { if (parado && actual != null && !esVod(actual) && !remoto) { jugador.seekToDefaultPosition(); if (jugador.getPlaybackState() == Player.STATE_IDLE) jugador.prepare(); } parado = false; }

    /** Canales de una categoria: primero los que tienen logo y guia, luego los que tienen logo, luego el resto. */
    private List<Datos.Canal> canalesDe(String cat) {
        List<Datos.Canal> a = new ArrayList<>(), b = new ArrayList<>(), c = new ArrayList<>();
        Set<Integer> fs = cat.equals(MainActivity.MI_LISTA) ? local.favoritos() : null;
        int k = datos.cats.indexOf(cat);
        for (Datos.Canal x : datos.canales) {
            if (esVod(x) || (fs != null ? !fs.contains(x.i) : x.k != k)) continue;
            if (!Ui.conPortada(x.l)) c.add(x); else if (Guia.ahora(x) != null) a.add(x); else b.add(x);
        }
        a.addAll(b); a.addAll(c);
        return a;
    }

    private void pintarCategorias(boolean ver) {
        catsScroll.setVisibility(ver ? View.VISIBLE : View.GONE);
        if (!ver) return;
        Set<Integer> con = new HashSet<>(), fs = local.favoritos(); boolean hayFav = false;
        for (Datos.Canal x : datos.canales) if (!esVod(x)) { con.add(x.k); if (fs.contains(x.i)) hayFav = true; }
        List<String> l = new ArrayList<>();
        if (hayFav) l.add(MainActivity.MI_LISTA);
        for (String n : MainActivity.ORDEN_FILAS) if (con.contains(datos.cats.indexOf(n))) l.add(n);
        for (int k = 0; k < datos.cats.size(); k++) if (con.contains(k) && !l.contains(datos.cats.get(k))) l.add(datos.cats.get(k));
        if (!l.contains(catVivo) && !l.isEmpty()) catVivo = l.get(0);
        cats.removeAllViews();
        for (final String n : l) {
            final boolean sel = n.equals(catVivo); final TextView t = Ui.ficha(this, n, sel);
            t.setOnClickListener(v -> { catVivo = n; mostrarPanel(); });
            cats.addView(t);
            if (sel) cats.post(() -> catsScroll.smoothScrollTo(Math.max(0, t.getLeft() - dp(64)), 0));
        }
    }

    private void cambiarCanal(int paso) {
        if (actual == null || esVod(actual)) return;
        List<Datos.Canal> l = canalesDe(catVivo);
        int p = l.indexOf(actual);
        if (p < 0) { l = canalesDe(categoria(actual)); p = l.indexOf(actual); }
        if (p >= 0 && l.size() > 1) ponerTitulo(l.get((p + paso + l.size()) % l.size()));
    }

    /** Ficha de un canal: que dan ahora, que viene despues y otros canales de la misma categoria. */
    private void armarCanal(LinearLayout col, Datos.Canal c) {
        col.setPadding(0, dp(16), 0, dp(24));
        cajaAhora = new LinearLayout(this); cajaAhora.setOrientation(LinearLayout.VERTICAL); cajaAhora.setPadding(dp(Ui.MARGEN), 0, dp(Ui.MARGEN), 0);
        col.addView(cajaAhora);
        pintarAhora();
        final String cat = catVivo.equals(MainActivity.MI_LISTA) && local.esFavorito(c.i) ? catVivo : categoria(c);
        titulo(col, cat, x -> { catVivo = cat; irA(VIVO); });
        List<Datos.Canal> l = canalesDe(cat);
        int p = l.indexOf(c), desde = Math.max(0, Math.min(p, l.size() - 12)); // desde el que se esta viendo, para seguir con los de abajo
        for (final Datos.Canal x : l.subList(desde, Math.min(l.size(), desde + 12))) {
            Ui.FilaCanal f = Ui.filaCanal(this);
            Ui.llenarFila(f, x, local.esFavorito(x.i), x.i == c.i, x.p);
            f.raiz.setOnClickListener(y -> { if (x.i != id) ponerTitulo(x); });
            LinearLayout.LayoutParams fp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT); fp.setMargins(dp(Ui.MARGEN - 8), 0, dp(Ui.MARGEN - 8), 0);
            col.addView(f.raiz, fp);
        }
    }

    private void pintarAhora() {
        final Datos.Canal c = datos.porId(id);
        if (cajaAhora == null || c == null || esVod(c)) return;
        cajaAhora.removeAllViews();
        Guia.Programa g = Guia.ahora(c);
        if (g != null) {
            TextView t = Ui.texto(this, g.titulo, Ui.SECCION, Ui.TEXTO, true); t.setMaxLines(2); t.setEllipsize(android.text.TextUtils.TruncateAt.END); cajaAhora.addView(t);
            TextView q = Ui.texto(this, Guia.hora(g.ini) + " a " + Guia.hora(g.fin) + ", " + (g.quedan() == 1 ? "queda 1 minuto" : "quedan " + g.quedan() + " minutos"), Ui.DATO, Ui.SUAVE, false); q.setPadding(0, dp(8), 0, dp(12)); cajaAhora.addView(q);
            View b = new View(this); b.setBackground(Ui.avance(g.avance())); cajaAhora.addView(b, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(3)));
        }
        List<Guia.Programa> l = Guia.despues(c, 3);
        for (int k = 0; k < l.size(); k++) {
            LinearLayout r = new LinearLayout(this); r.setPadding(0, dp(k == 0 ? 16 : 8), 0, 0);
            r.addView(Ui.texto(this, Guia.hora(l.get(k).ini), Ui.DATO, Ui.SUAVE, false), new LinearLayout.LayoutParams(dp(56), ViewGroup.LayoutParams.WRAP_CONTENT));
            r.addView(Ui.linea(Ui.texto(this, l.get(k).titulo, Ui.DATO, Ui.LECTURA, false)), new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
            cajaAhora.addView(r);
        }
    }

    private void pintarPestanas() {
        final boolean busca = buscar.length() > 0;
        pestanas.removeAllViews();
        final Datos.Canal de = datos.porId(id);
        for (int k = 0; k < PESTANAS.length; k++) {
            final int n = k; boolean sel = !busca && modo == k;
            TextView t = Ui.pestana(this, k == FICHA && de != null && !esVod(de) ? "Canal" : PESTANAS[k], sel);
            t.setOnClickListener(x -> irA(n)); pestanas.addView(t);
        }
    }

    /** Lo escrito en el buscador manda; sin texto se ve la pestaña elegida. */
    private void mostrarPanel() {
        pintarPestanas();
        final String q = Datos.simple(buscar.getText().toString().trim());
        final boolean busca = q.length() > 0;
        pintarCategorias(!busca && modo == VIVO);
        boolean ficha = !busca && modo == FICHA;
        svI.setVisibility(ficha ? View.VISIBLE : View.GONE);
        grilla.setVisibility(ficha ? View.GONE : View.VISIBLE);
        resultados.clear();
        if (!busca && modo == VIVO) resultados.addAll(canalesDe(catVivo));
        else if (!ficha) {
            List<Datos.Canal> con = new ArrayList<>(), sin = new ArrayList<>();
            Set<String> vistas = new HashSet<>();
            if (!busca || q.length() >= 2) for (Datos.Canal x : datos.canales) {
                if (busca) { if (!Datos.simple(x.nombre()).contains(q)) continue; }
                else if (modo == SERIES ? x.serie == null : modo == PELIS ? !"p".equals(x.tp) || x.serie != null : esVod(x)) continue;
                if (x.serie != null && !vistas.add(x.serie)) continue;
                (Ui.conPortada(x.l) ? con : sin).add(x);
            }
            if (!busca && modo != VIVO) java.util.Collections.sort(con, (a, b) -> b.estreno() - a.estreno()); // lo mas nuevo primero
            resultados.addAll(con); resultados.addAll(sin);
        }
        panelPoster = false;
        for (Datos.Canal x : resultados) if (esVod(x)) { panelPoster = true; break; }
        panelLista = !panelPoster && !resultados.isEmpty();
        ((androidx.recyclerview.widget.GridLayoutManager) grilla.getLayoutManager()).setSpanCount(panelLista ? 1 : panelPoster ? 3 : 2);
        int lado = dp(Ui.MARGEN - (panelLista ? 8 : 4)); grilla.setPadding(lado, dp(8), lado, dp(16));
        vacio.setVisibility(!ficha && resultados.isEmpty() ? View.VISIBLE : View.GONE);
        vacio.setText(busca && q.length() < 2 ? "Escribe al menos 2 letras." : busca ? "No encontramos «" + buscar.getText().toString().trim() + "»." : "No hay nada aquí por ahora.");
        if (grilla.getAdapter() != null) grilla.getAdapter().notifyDataSetChanged();
        int p = !busca && modo == VIVO ? resultados.indexOf(datos.porId(id)) : 0; // la lista de canales se abre en el que se esta viendo
        grilla.scrollToPosition(Math.max(0, p - 1));
    }

    private void irA(int n) {
        modo = n;
        boolean habia = buscar.length() > 0;
        abrirBuscador(false); // vaciar el texto ya redibuja
        if (!habia) mostrarPanel();
    }

    /** Pone otro titulo en el mismo reproductor. Pelicula o serie: muestra su ficha. Canal en vivo: deja el catalogo a mano. */
    private void ponerTitulo(Datos.Canal x) {
        guardarAhora();
        id = x.i; tempVista = -1;
        reproducirAqui(x.serie != null ? local.sigue(datos.episodios(x.serie)) : x);
        pintarFavorito(local.esFavorito(id));
        armar(); svI.scrollTo(0, 0);
        if (esVod(x)) irA(FICHA);
        else { cerrarTeclado(); pintarPestanas(); if (grilla.getAdapter() != null) grilla.getAdapter().notifyDataSetChanged(); } // sigue en la lista, con el canal nuevo marcado
    }

    @Override public void onBackPressed() {
        if (inline && buscar != null && (modo != FICHA || buscar.getVisibility() == View.VISIBLE)) irA(FICHA); else super.onBackPressed();
    }

    private class Tarjetas extends RecyclerView.Adapter<RecyclerView.ViewHolder> {
        @Override public int getItemCount() { return resultados.size(); }
        @Override public int getItemViewType(int p) { return panelLista ? 2 : panelPoster ? 1 : 0; }
        @Override public RecyclerView.ViewHolder onCreateViewHolder(ViewGroup p, int t) {
            if (t == 2) return new RecyclerView.ViewHolder(Ui.filaCanal(DetalleActivity.this).raiz) { };
            Ui.Tarjeta tj = Ui.tarjeta(DetalleActivity.this, t == 1, 0, Ui.NOMBRE);
            ((RecyclerView.LayoutParams) tj.raiz.getLayoutParams()).setMargins(dp(4), dp(4), dp(4), dp(12));
            return new RecyclerView.ViewHolder(tj.raiz) { };
        }
        @Override public void onBindViewHolder(RecyclerView.ViewHolder h, int p) {
            final Datos.Canal x = resultados.get(p);
            if (h.itemView.getTag() instanceof Ui.FilaCanal) { Ui.llenarFila((Ui.FilaCanal) h.itemView.getTag(), x, local.esFavorito(x.i), x.i == id, x.p); h.itemView.setOnClickListener(v -> { if (x.i != id) ponerTitulo(x); }); return; }
            Ui.Tarjeta tj = (Ui.Tarjeta) h.itemView.getTag();
            Ui.llenar(tj, x, local);
            tj.raiz.setOnClickListener(v -> ponerTitulo(x));
        }
    }

    // ---- Chromecast ----
    private void tomarCast() {
        if (cast == null) return;
        Emision.tomar(this, new androidx.media3.cast.SessionAvailabilityListener() {
            @Override public void onCastSessionAvailable() { pasarARemoto(); }
            @Override public void onCastSessionUnavailable() { volverALocal(); }
        }, new Player.Listener() {
            @Override public void onPlaybackStateChanged(int e) {
                if (remoto && e == Player.STATE_ENDED && actual != null) { if (esVod(actual)) local.terminado(actual.i); siguienteCapitulo(); }
            }
            @Override public void onPlayerError(PlaybackException e) { if (remoto) siguienteFuente(); }
        });
    }

    private void pasarARemoto() {
        if (cast == null || jugador == null || actual == null || remoto) return;
        guardarAhora();
        ui.removeCallbacks(marcarOk); ui.removeCallbacks(marcarEstancado);
        remoto = true; jugador.stop(); vista.setPlayer(cast);
        cargarFuente(); estadoFuente();
        Toast.makeText(this, "Transmitiendo al Chromecast", Toast.LENGTH_SHORT).show();
    }

    private void volverALocal() {
        if (!remoto || jugador == null || actual == null) return;
        guardarAhora();
        remoto = false; retomado = false; vista.setPlayer(jugador);
        cargarFuente(); estadoFuente();
    }

    private void guardarAhora() {
        Player a = remoto && cast != null ? cast : jugador;
        if (a == null || actual == null || !esVod(actual) || a.getPlaybackState() == Player.STATE_ENDED || a.getPlaybackState() == Player.STATE_IDLE) return;
        long dur = a.getDuration(), p = a.getCurrentPosition();
        if (dur > 0 && p > 0) local.guardarProgreso(actual.i, p, dur);
    }

    private void rotular() {
        barraTit.setText(actual.nombre());
        barraDat.setText(esVod(actual) ? Ui.datos(actual, actual.serie != null ? "Temporada " + actual.temp : actual.y > 0 ? String.valueOf(actual.y) : null, actual.serie != null ? "capítulo " + actual.ep : datos.genero(actual)) : actual.p != null && !actual.p.isEmpty() ? "En vivo, " + actual.p : "En vivo");
        int v = esVod(actual) ? View.GONE : View.VISIBLE; btnAnt.setVisibility(v); btnSig.setVisibility(v); estadoFuente();
    }
    private ImageView btnAnt, btnSig; // canal anterior y siguiente (solo en vivo)

    private void pintarFavorito(boolean f) { Ui.ponerAccion(btnFav, f ? R.drawable.ic_listo : R.drawable.ic_agregar, f ? Ui.ACENTO : Ui.TEXTO); btnFav.setContentDescription(f ? "Quitar de Mi lista" : "Agregar a Mi lista"); }

    private void alternarFavorito(int de) { boolean f = local.alternarFavorito(de); Toast.makeText(this, f ? "Agregado a Mi lista" : "Quitado de Mi lista", Toast.LENGTH_SHORT).show(); }

    /** Bajo el video: titulo y datos; debajo, cuatro acciones con su nombre, iguales para peliculas, series y canales. */
    private View barra(final Datos.Canal c) {
        final int M = ViewGroup.LayoutParams.MATCH_PARENT, W = ViewGroup.LayoutParams.WRAP_CONTENT;
        LinearLayout b = new LinearLayout(this); b.setGravity(Gravity.CENTER_VERTICAL); b.setPadding(dp(Ui.MARGEN), dp(12), dp(4), 0);
        LinearLayout t = new LinearLayout(this); t.setOrientation(LinearLayout.VERTICAL);
        barraTit = Ui.linea(Ui.texto(this, "", Ui.TITULO, Ui.TEXTO, true));
        barraDat = Ui.linea(Ui.texto(this, "", Ui.DATO, Ui.LECTURA, false)); barraDat.setPadding(0, dp(6), 0, 0);
        barraEst = Ui.linea(Ui.texto(this, "", Ui.MINI, Ui.SUAVE, false)); barraEst.setPadding(0, dp(6), 0, 0);
        t.addView(barraTit); t.addView(barraDat); t.addView(barraEst);
        b.addView(t, new LinearLayout.LayoutParams(0, W, 1));
        btnAnt = icono(R.drawable.ic_anterior, "Canal anterior", x -> cambiarCanal(-1));
        btnSig = icono(R.drawable.ic_siguiente, "Canal siguiente", x -> cambiarCanal(1));
        for (View v : new View[]{btnAnt, btnSig, icono(R.drawable.ic_cerrar, "Cerrar", x -> finish())}) b.addView(v, new LinearLayout.LayoutParams(dp(44), dp(44)));

        LinearLayout ac = new LinearLayout(this); ac.setPadding(dp(8), dp(8), dp(8), 0);
        btnFav = Ui.accion(this, R.drawable.ic_agregar, MainActivity.MI_LISTA); btnFav.setOnClickListener(x -> { alternarFavorito(id); pintarFavorito(local.esFavorito(id)); });
        pintarFavorito(local.esFavorito(c.i));
        TextView full = Ui.accion(this, R.drawable.ic_ampliar, "Pantalla"); full.setContentDescription("Pantalla completa"); full.setOnClickListener(x -> pantallaCompleta());
        TextView op = Ui.accion(this, R.drawable.ic_opciones, "Opciones"); op.setContentDescription("Audio, subtítulos y calidad"); op.setOnClickListener(x -> Pistas.menu(this, jugador, local, haySiguiente() ? () -> siguienteCapitulo() : null));
        for (View v : new View[]{btnFav, full, op, transmitir()}) if (v != null) ac.addView(v, new LinearLayout.LayoutParams(0, W, 1));
        LinearLayout todo = new LinearLayout(this); todo.setOrientation(LinearLayout.VERTICAL); todo.addView(b); todo.addView(ac);
        return todo;
    }

    /** Boton de Chromecast con el mismo aspecto que las otras acciones; null si el equipo no lo admite. */
    private View transmitir() {
        if (cast == null) return null;
        try {
            final androidx.mediarouter.app.MediaRouteButton m = new androidx.mediarouter.app.MediaRouteButton(this);
            com.google.android.gms.cast.framework.CastButtonFactory.setUpMediaRouteButton(getApplicationContext(), m);
            LinearLayout l = new LinearLayout(this); l.setOrientation(LinearLayout.VERTICAL); l.setGravity(Gravity.CENTER_HORIZONTAL); l.setBackground(Ui.tocable(this, 0, Ui.RADIO)); l.setClickable(true); l.setOnClickListener(x -> m.performClick());
            l.addView(m, new LinearLayout.LayoutParams(dp(48), dp(40)));
            TextView t = Ui.linea(Ui.texto(this, "Transmitir", Ui.MINI, Ui.TEXTO, false)); LinearLayout.LayoutParams tp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT); tp.topMargin = -dp(2); tp.bottomMargin = dp(8); l.addView(t, tp);
            return l;
        } catch (Throwable e) { return null; }
    }

    private boolean haySiguiente() {
        if (actual == null || actual.serie == null) return false;
        List<Datos.Canal> eps = datos.episodios(actual.serie);
        return !eps.isEmpty() && eps.get(eps.size() - 1).i != actual.i;
    }

    /** "720p, fuente 1 de 2" */
    private void estadoFuente() {
        if (barraEst == null || jugador == null) return;
        int alto = jugador.getVideoSize().height;
        barraEst.setText((remoto ? "En el Chromecast" : alto > 0 ? alto + "p" : "Cargando") + (fuentes.size() > 1 ? ", fuente " + (idx + 1) + " de " + fuentes.size() : ""));
    }

    private void reproducirAqui(final Datos.Canal c) {
        if (jugador == null || c == null) return;
        ui.removeCallbacks(marcarOk); ui.removeCallbacks(marcarEstancado); ui.removeCallbacks(guardar); ui.postDelayed(guardar, 10_000);
        actual = c; local.verReciente(c); vueltas = 0; ui.removeCallbacks(reintento);
        fuentes.clear(); String ya = esVod(c) ? local.copia(c.u) : null; if (ya != null) fuentes.add(ya); if (!fuentes.contains(c.u)) fuentes.add(c.u); idx = 0; retomado = false; pistasListas = false;
        rotular();
        hilo.execute(() -> { final List<String> r = datos.respaldosDe(c.i); ui.post(() -> { if (actual == c) for (String u : r) if (!fuentes.contains(u)) fuentes.add(u); if (actual == c) estadoFuente(); }); });
        cargarFuente();
    }

    private void cargarFuente() {
        String u = fuentes.get(idx);
        if (remoto && cast != null) {
            boolean hls = u.toLowerCase().contains(".m3u8") || "hls".equals(actual.f);
            MediaItem ci = new MediaItem.Builder().setUri(u).setMimeType(hls ? "application/x-mpegURL" : "video/mp4")
                    .setMediaMetadata(new androidx.media3.common.MediaMetadata.Builder().setTitle(actual.serie != null ? actual.serie : actual.t).build()).build();
            long p = esVod(actual) ? local.posicion(actual.i) : 0;
            jugador.stop();
            if (p > 10_000 && local.progreso(actual.i) < 0.97f) cast.setMediaItem(ci, p); else cast.setMediaItem(ci);
            cast.prepare(); cast.setPlayWhenReady(true);
            return;
        }
        MediaItem item = MediaItem.fromUri(u);
        MediaSource ms;
        if (u.toLowerCase().contains(".m3u8") || "hls".equals(actual.f)) {
            DefaultHttpDataSource.Factory http = new DefaultHttpDataSource.Factory().setUserAgent("IPTV-Claude/1.5").setAllowCrossProtocolRedirects(true).setConnectTimeoutMs(10000).setReadTimeoutMs(15000);
            int flags = DefaultTsPayloadReaderFactory.FLAG_ALLOW_NON_IDR_KEYFRAMES | DefaultTsPayloadReaderFactory.FLAG_DETECT_ACCESS_UNITS;
            ms = new HlsMediaSource.Factory(http).setExtractorFactory(new DefaultHlsExtractorFactory(flags, false)).createMediaSource(item);
        } else ms = Espera.fuente(this).createMediaSource(item);
        inicioMs = android.os.SystemClock.elapsedRealtime(); primerCuadroMs = 0;
        jugador.setMediaSource(ms); jugador.prepare(); jugador.setPlayWhenReady(true);
    }

    private void siguienteFuente() {
        ui.removeCallbacks(marcarOk); ui.removeCallbacks(marcarEstancado);
        if (jugador == null) return;
        if (!remoto && actual != null && idx < fuentes.size()) local.fallo(actual.u, fuentes.get(idx));
        if (idx + 1 < fuentes.size()) { idx++; estadoFuente(); Toast.makeText(this, "Probando otra fuente…", Toast.LENGTH_SHORT).show(); retomado = false; cargarFuente(); }
        else if (!remoto && actual != null && !esVod(actual) && vueltas < 5) { // canal caido: vuelve a empezar por la primera fuente, cada vez con mas espera
            final int seg = new int[]{4, 8, 15, 30, 60}[vueltas++];
            idx = 0; jugador.stop(); barraEst.setText("Sin señal. Reintento en " + seg + " s");
            ui.removeCallbacks(reintento); ui.postDelayed(reintento, seg * 1000L);
        }
        else if (!remoto && actual != null && esVod(actual) && vueltas < Espera.VUELTAS) { // se corto la carga: vuelve donde iba
            vueltas++; idx = 0; retomado = false; jugador.stop(); barraEst.setText("Se cortó la carga. Lo intento de nuevo…");
            ui.removeCallbacks(reintento); ui.postDelayed(reintento, 3000);
        }
        else { jugador.stop(); if (barraEst != null && !remoto) barraEst.setText("Sin señal"); Toast.makeText(this, remoto ? "El Chromecast no pudo reproducir este título" : "Este título no responde ahora. Prueba otro.", Toast.LENGTH_LONG).show(); }
    }

    /** Al terminar un capitulo pasa solo al siguiente, aqui mismo. */
    private void siguienteCapitulo() {
        if (actual == null || actual.serie == null) return;
        List<Datos.Canal> eps = datos.episodios(actual.serie);
        for (int k = 0; k < eps.size(); k++) if (eps.get(k).i == actual.i && k + 1 < eps.size()) { Toast.makeText(this, "Siguiente: " + eps.get(k + 1).t, Toast.LENGTH_SHORT).show(); tempVista = -1; reproducirAqui(eps.get(k + 1)); armar(); return; }
    }

    private void pantallaCompleta() {
        if (jugador == null || actual == null) return;
        if (remoto) { Toast.makeText(this, "Se está viendo en el Chromecast", Toast.LENGTH_SHORT).show(); return; }
        guardarAhora();
        jugador.pause(); volviendo = true;
        Datos.Canal c = actual;
        startActivity(PlayerActivity.abrir(this, c).putExtra("full", true));
    }

    private void armar() {
        final Datos.Canal c = datos.porId(id);
        if (c == null) { finish(); return; }
        final int M = ViewGroup.LayoutParams.MATCH_PARENT, W = ViewGroup.LayoutParams.WRAP_CONTENT;
        ScrollView sv = inline ? svI : new ScrollView(this);
        sv.removeAllViews(); sv.setBackgroundColor(Ui.FONDO); sv.setClipToPadding(false);
        LinearLayout col = new LinearLayout(this); col.setOrientation(LinearLayout.VERTICAL); col.setClipChildren(false);
        if (inline && !esVod(c)) { armarCanal(col, c); sv.addView(col); return; }
        col.setPadding(0, 0, 0, dp(32));
        TextView ver = null;
        if (inline) agregarSinopsis(col, c); else ver = portada(col, c);
        if (c.serie != null) agregarCapitulos(col, c);
        if (esVod(c)) agregarSimilares(col, c);
        if (c.nota > 0 || c.l != null && c.l.contains("tmdb.org/t/p/")) {
            TextView cr = Ui.texto(this, "Cartel y calificación: TMDB. Este producto usa la API de TMDB, pero no está avalado ni certificado por TMDB.", Ui.MINI, Ui.SUAVE, false);
            cr.setLineSpacing(0, 1.25f); cr.setPadding(margen(), dp(24), margen(), 0); col.addView(cr, new LinearLayout.LayoutParams(M, W));
        }
        sv.addView(col);
        if (!inline) { setContentView(sv); ver.requestFocus(); }
    }

    /** Margen lateral de la ficha: en TV, el borde que nunca corta el televisor. */
    private int margen() { return dp(inline ? Ui.MARGEN : 48); }

    /** TV: imagen a la derecha y, a la izquierda, titulo, datos, sinopsis y botones. Devuelve el boton principal. */
    private TextView portada(LinearLayout col, final Datos.Canal c) {
        final int M = ViewGroup.LayoutParams.MATCH_PARENT, W = ViewGroup.LayoutParams.WRAP_CONTENT;
        FrameLayout h = new FrameLayout(this); Ui.Fondo f = new Ui.Fondo(this, true); f.poner(c); h.addView(f, new FrameLayout.LayoutParams(M, dp(360)));
        LinearLayout t = new LinearLayout(this); t.setOrientation(LinearLayout.VERTICAL); t.setClipChildren(false); t.setClipToPadding(false);
        TextView tit = Ui.texto(this, c.nombre(), Ui.PORTADA, Ui.TEXTO, true); tit.setMaxLines(2); tit.setEllipsize(android.text.TextUtils.TruncateAt.END); t.addView(tit);
        int n = c.serie != null ? datos.episodios(c.serie).size() : 0;
        TextView meta = Ui.linea(Ui.texto(this, Ui.datos(c, c.estreno() > 0 ? String.valueOf(c.estreno()) : null, datos.genero(c), n > 0 ? n + (n == 1 ? " capítulo" : " capítulos") : null), Ui.DATO, Ui.LECTURA, false)); meta.setPadding(0, dp(8), 0, 0); t.addView(meta);
        if (esVod(c)) agregarSinopsis(t, c);
        LinearLayout bs = new LinearLayout(this); bs.setPadding(0, dp(20), 0, 0); bs.setClipChildren(false); bs.setClipToPadding(false);
        final Datos.Canal objetivo = c.serie != null ? local.sigue(datos.episodios(c.serie)) : c;
        boolean sigue = local.posicion(objetivo.i) > 10_000;
        TextView ver = Ui.boton(this, c.serie != null ? (sigue ? "Continuar T" : "Ver T") + objetivo.temp + " E" + objetivo.ep : sigue ? "Continuar" : "Ver", R.drawable.ic_play, true);
        ver.setOnClickListener(x -> reproducir(objetivo)); bs.addView(ver);
        final TextView fav = Ui.boton(this, MainActivity.MI_LISTA, local.esFavorito(c.i) ? R.drawable.ic_listo : R.drawable.ic_agregar, false);
        fav.setOnClickListener(x -> { alternarFavorito(c.i); Ui.ponerIcono(fav, local.esFavorito(c.i) ? R.drawable.ic_listo : R.drawable.ic_agregar); });
        LinearLayout.LayoutParams fp = new LinearLayout.LayoutParams(W, W); fp.leftMargin = dp(12); bs.addView(Ui.soloIcono(fav), fp); // esta cabecera es la de la TV
        t.addView(bs);
        FrameLayout.LayoutParams tp = new FrameLayout.LayoutParams(dp(Math.min(440, getResources().getConfiguration().screenWidthDp - 96)), W, Gravity.CENTER_VERTICAL | Gravity.START); tp.leftMargin = margen();
        h.addView(t, tp); h.setClipChildren(false); h.setMinimumHeight(dp(360)); col.addView(h, new LinearLayout.LayoutParams(M, W));
        return ver;
    }

    /** Capitulos de una temporada; si hay varias, se elige arriba con fichas. */
    private void agregarCapitulos(LinearLayout col, final Datos.Canal c) {
        final List<Datos.Canal> eps = datos.episodios(c.serie); final List<Integer> temps = new ArrayList<>();
        for (Datos.Canal e : eps) if (!temps.contains(e.temp)) temps.add(e.temp);
        titulo(col, "Capítulos", null);
        final LinearLayout caja = new LinearLayout(this); caja.setOrientation(LinearLayout.VERTICAL); caja.setClipChildren(false);
        if (tempVista < 0 || !temps.contains(tempVista)) tempVista = (inline && actual != null && c.serie.equals(actual.serie) ? actual : local.sigue(eps)).temp;
        if (temps.size() > 1) {
            android.widget.HorizontalScrollView hs = new android.widget.HorizontalScrollView(this); hs.setHorizontalScrollBarEnabled(false);
            final LinearLayout fs = new LinearLayout(this); fs.setPadding(margen(), dp(4), dp(8), dp(8)); hs.addView(fs); col.addView(hs);
            pintarTemporadas(fs, caja, temps, eps);
        }
        pintarCapitulos(caja, eps);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(inline ? ViewGroup.LayoutParams.MATCH_PARENT : dp(560), ViewGroup.LayoutParams.WRAP_CONTENT); p.setMargins(margen() - dp(8), 0, inline ? margen() - dp(8) : 0, 0);
        col.addView(caja, p);
    }

    private void pintarTemporadas(final LinearLayout fs, final LinearLayout caja, final List<Integer> temps, final List<Datos.Canal> eps) {
        fs.removeAllViews();
        for (final int n : temps) {
            TextView t = Ui.ficha(this, "Temporada " + n, n == tempVista);
            t.setOnClickListener(x -> { tempVista = n; pintarTemporadas(fs, caja, temps, eps); pintarCapitulos(caja, eps); fs.getChildAt(temps.indexOf(n)).requestFocus(); });
            fs.addView(t);
        }
    }

    private void pintarCapitulos(LinearLayout caja, List<Datos.Canal> eps) {
        final int M = ViewGroup.LayoutParams.MATCH_PARENT, W = ViewGroup.LayoutParams.WRAP_CONTENT;
        caja.removeAllViews();
        for (final Datos.Canal e : eps) {
            if (e.temp != tempVista) continue;
            final float pr = local.progreso(e.i); final boolean suena = inline && actual != null && actual.i == e.i, visto = pr >= 0.95f;
            LinearLayout f = new LinearLayout(this); f.setGravity(Gravity.CENTER_VERTICAL); f.setMinimumHeight(dp(56)); f.setPadding(dp(8), dp(8), dp(8), dp(8)); f.setFocusable(true); f.setClickable(true); f.setBackground(Ui.tocable(this, suena ? Ui.PANEL : 0, Ui.RADIO));
            ImageView ic = new ImageView(this); ic.setScaleType(ImageView.ScaleType.CENTER); ic.setBackground(Ui.forma(this, Ui.PANEL2, 20)); ic.setImageDrawable(Ui.icono(this, visto ? R.drawable.ic_listo : R.drawable.ic_play, suena ? Ui.ACENTO : visto ? Ui.SUAVE : Ui.TEXTO, 22));
            f.addView(ic, new LinearLayout.LayoutParams(dp(40), dp(40)));
            LinearLayout t = new LinearLayout(this); t.setOrientation(LinearLayout.VERTICAL);
            t.addView(Ui.texto(this, "Capítulo " + e.ep, Ui.CUERPO, suena ? Ui.ACENTO : visto ? Ui.SUAVE : Ui.TEXTO, true));
            String s = suena ? "Viendo ahora" : visto ? "Visto" : null;
            if (s == null && pr > 0) { long min = Math.max(1, Math.round(local.posicion(e.i) * (1 - pr) / pr / 60_000f)); s = min == 1 ? "Queda 1 min" : "Quedan " + min + " min"; }
            if (s != null) { TextView st = Ui.texto(this, s, Ui.DATO, Ui.SUAVE, false); st.setPadding(0, dp(4), 0, 0); t.addView(st); }
            if (pr > 0 && !visto) { View b = new View(this); b.setBackground(Ui.avance(pr)); LinearLayout.LayoutParams bp = new LinearLayout.LayoutParams(M, dp(3)); bp.topMargin = dp(6); t.addView(b, bp); }
            LinearLayout.LayoutParams tp = new LinearLayout.LayoutParams(0, W, 1); tp.leftMargin = dp(12); f.addView(t, tp);
            f.setOnClickListener(x -> { reproducir(e); if (inline) pintarCapitulos(caja, eps); });
            caja.addView(f, new LinearLayout.LayoutParams(M, W));
        }
    }

    /** Titulo de seccion alineado al margen, con "Ver todo" si lleva a una lista completa. */
    private void titulo(LinearLayout col, String t, View.OnClickListener todo) {
        LinearLayout c = new LinearLayout(this); c.setGravity(Gravity.CENTER_VERTICAL); c.setPadding(margen(), dp(todo == null ? 24 : 16), dp(8), dp(todo == null ? 12 : 4));
        c.addView(Ui.seccion(this, t), new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        if (todo != null) { TextView v = Ui.texto(this, "Ver todo", Ui.DATO, Ui.SUAVE, false); v.setPadding(dp(8), dp(8), dp(8), dp(8)); v.setFocusable(true); v.setClickable(true); v.setBackground(Ui.tocable(this, 0, Ui.RADIO)); v.setOnClickListener(todo); c.addView(v); }
        col.addView(c, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
    }

    private int sinopsisAbierta = -1; // titulo con la sinopsis desplegada (se mantiene al redibujar la ficha)

    /** Tres lineas y "Ver más"; el boton solo aparece si de verdad falta texto. */
    private TextView verMas(final TextView tx, final int titulo) {
        final TextView mas = new TextView(this);
        mas.setTextColor(Ui.TEXTO); mas.setTextSize(Ui.DATO); mas.setTypeface(null, android.graphics.Typeface.BOLD);
        mas.setPadding(0, dp(8), dp(16), dp(8)); mas.setFocusable(true); mas.setClickable(true);
        if (!inline) mas.setOnFocusChangeListener((v, f) -> mas.setTextColor(f ? Ui.ACENTO : Ui.TEXTO));
        tx.setEllipsize(android.text.TextUtils.TruncateAt.END);
        final Runnable pintar = () -> { boolean ab = sinopsisAbierta == titulo; tx.setMaxLines(ab ? Integer.MAX_VALUE : 3); mas.setText(ab ? "Ver menos" : "Ver más"); };
        View.OnClickListener al = v -> { sinopsisAbierta = sinopsisAbierta == titulo ? -1 : titulo; pintar.run(); };
        mas.setOnClickListener(al);
        tx.setOnClickListener(v -> { if (mas.getVisibility() == View.VISIBLE) al.onClick(v); }); tx.setFocusable(false);
        tx.addOnLayoutChangeListener((v, a, b, c, d, e, f, g, h) -> {
            android.text.Layout l = tx.getLayout();
            if (l == null || l.getLineCount() == 0) return;
            final boolean hace = sinopsisAbierta == titulo || l.getEllipsisCount(l.getLineCount() - 1) > 0;
            tx.post(() -> mas.setVisibility(hace ? View.VISIBLE : View.GONE));
        });
        pintar.run();
        return mas;
    }

    /** Sinopsis de Wikipedia: aparece sola cuando llega (guardada en el equipo para la proxima vez). */
    private void agregarSinopsis(LinearLayout col, final Datos.Canal c) {
        final LinearLayout caja = new LinearLayout(this); caja.setOrientation(LinearLayout.VERTICAL); caja.setVisibility(View.GONE);
        caja.setPadding(inline ? margen() : 0, dp(16), inline ? margen() : 0, 0);
        final TextView tx = Ui.texto(this, "", Ui.DATO, Ui.LECTURA, false); tx.setLineSpacing(0, 1.35f);
        caja.addView(tx);
        final TextView mas = verMas(tx, c.i); caja.addView(mas, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        caja.addView(Ui.texto(this, "Fuente: Wikipedia", Ui.MINI, Ui.SUAVE, false));
        col.addView(caja);
        final String nombre = c.serie != null ? c.serie : c.t;
        String g = Sinopsis.guardada(this, nombre);
        if (g != null) { tx.setText(Sinopsis.limpiar(g)); caja.setVisibility(View.VISIBLE); return; }
        final boolean serie = c.serie != null; final int anio = serie ? (c.sy > 0 ? c.sy : c.y) : c.y;
        new Thread(() -> {
            final String r = Sinopsis.buscar(this, nombre, serie, anio);
            if (r != null) runOnUiThread(() -> { if (!isFinishing()) { tx.setText(Sinopsis.limpiar(r)); caja.setVisibility(View.VISIBLE); } });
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
        titulo(col, c.serie != null ? "Series similares" : "Películas similares", null);
        RecyclerView r = new RecyclerView(this);
        r.setLayoutManager(new LinearLayoutManager(this, LinearLayoutManager.HORIZONTAL, false));
        r.setClipChildren(false); r.setClipToPadding(false); r.setPadding(margen(), dp(inline ? 0 : 8), dp(8), dp(8));
        r.setNestedScrollingEnabled(false);
        r.setAdapter(new RecyclerView.Adapter<RecyclerView.ViewHolder>() {
            @Override public int getItemCount() { return sim.size(); }
            @Override public RecyclerView.ViewHolder onCreateViewHolder(ViewGroup p, int t) {
                Ui.Tarjeta tj = Ui.tarjeta(DetalleActivity.this, true, Ui.ANCHO_CARTEL, Ui.SOLO);
                ((RecyclerView.LayoutParams) tj.raiz.getLayoutParams()).setMargins(0, 0, dp(8), 0);
                return new RecyclerView.ViewHolder(tj.raiz) { };
            }
            @Override public void onBindViewHolder(RecyclerView.ViewHolder h, int pos) {
                Ui.Tarjeta tj = (Ui.Tarjeta) h.itemView.getTag();
                final Datos.Canal x = sim.get(pos);
                Ui.llenar(tj, x, local);
                tj.raiz.setOnClickListener(v -> { if (inline) { ponerTitulo(x); return; } Intent i = new Intent(DetalleActivity.this, DetalleActivity.class); i.putExtra("i", x.i); startActivity(i); finish(); }); // Volver lleva a donde se empezo, no por cada similar
            }
        });
        col.addView(r, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
    }

    private void reproducir(Datos.Canal c) {
        if (inline) { guardarAhora(); reproducirAqui(c); return; } // celular: el capitulo elegido suena arriba, sin salir de la ficha
        local.verReciente(c);
        startActivity(PlayerActivity.abrir(this, c));
    }
}
