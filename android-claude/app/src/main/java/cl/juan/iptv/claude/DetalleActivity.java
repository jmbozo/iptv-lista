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
    private ImageView btnFav;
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
    private final Runnable marcarOk = () -> { if (actual != null && idx < fuentes.size()) reporte.add(fuentes.get(idx), "ok", "media3", primerCuadroMs); };
    private final Runnable marcarEstancado = () -> { if (idx < fuentes.size()) reporte.add(fuentes.get(idx), "estanca", "media3"); siguienteFuente(); };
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
        reporte = Reporte.de(this, datos);
        raizI = new LinearLayout(this); raizI.setBackgroundColor(Ui.FONDO);
        izq = new LinearLayout(this); izq.setOrientation(LinearLayout.VERTICAL);
        marco = new FrameLayout(this); marco.setBackgroundColor(Color.BLACK);
        vista = new PlayerView(this); vista.setKeepScreenOn(true);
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
                ui.removeCallbacks(marcarEstancado);
                if (estado == Player.STATE_BUFFERING) ui.postDelayed(marcarEstancado, 12_000);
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

    private ImageView icono(int res, View.OnClickListener al) {
        ImageView v = new ImageView(this);
        v.setImageResource(res); v.setColorFilter(Ui.TEXTO); v.setPadding(dp(11), dp(11), dp(11), dp(11));
        v.setBackground(Ui.fondo(this, false, 12)); v.setFocusable(true); v.setClickable(true); v.setOnClickListener(al);
        return v;
    }

    // ---- panel junto al video ----
    private void armarPanel() {
        final int M = ViewGroup.LayoutParams.MATCH_PARENT, W = ViewGroup.LayoutParams.WRAP_CONTENT;
        panel = new LinearLayout(this); panel.setOrientation(LinearLayout.VERTICAL);
        buscar = new android.widget.EditText(this);
        buscar.setHint("Buscar canal, película o serie"); buscar.setHintTextColor(Ui.SUAVE); buscar.setTextColor(Ui.TEXTO); buscar.setTextSize(15);
        buscar.setSingleLine(true); buscar.setPadding(dp(14), dp(9), dp(14), dp(9));
        GradientDrawable fb = new GradientDrawable(); fb.setColor(Ui.PANEL); fb.setCornerRadius(dp(12)); buscar.setBackground(fb);
        // En horizontal el teclado no debe tapar todo con su propia pantalla.
        buscar.setImeOptions(android.view.inputmethod.EditorInfo.IME_ACTION_SEARCH | android.view.inputmethod.EditorInfo.IME_FLAG_NO_EXTRACT_UI | android.view.inputmethod.EditorInfo.IME_FLAG_NO_FULLSCREEN);
        buscar.setOnEditorActionListener((v, a, e) -> { cerrarTeclado(); return true; });
        buscar.addTextChangedListener(new android.text.TextWatcher() {
            public void beforeTextChanged(CharSequence s, int a, int c, int d) { }
            public void onTextChanged(CharSequence s, int a, int c, int d) { }
            public void afterTextChanged(android.text.Editable e) { mostrarPanel(); }
        });
        LinearLayout.LayoutParams bp = new LinearLayout.LayoutParams(M, W); bp.setMargins(dp(12), dp(6), dp(12), 0);
        panel.addView(buscar, bp);
        android.widget.HorizontalScrollView hs = new android.widget.HorizontalScrollView(this); hs.setHorizontalScrollBarEnabled(false);
        pestanas = new LinearLayout(this); pestanas.setPadding(dp(12), 0, dp(4), 0); hs.addView(pestanas);
        panel.addView(hs, new LinearLayout.LayoutParams(M, W));
        catsScroll = new android.widget.HorizontalScrollView(this); catsScroll.setHorizontalScrollBarEnabled(false);
        cats = new LinearLayout(this); cats.setPadding(dp(12), 0, dp(4), 0); catsScroll.addView(cats);
        panel.addView(catsScroll, new LinearLayout.LayoutParams(M, W));
        FrameLayout caja = new FrameLayout(this);
        caja.addView(svI, new FrameLayout.LayoutParams(M, M));
        grilla = new RecyclerView(this); grilla.setLayoutManager(new androidx.recyclerview.widget.GridLayoutManager(this, 3));
        grilla.setPadding(dp(8), 0, dp(8), dp(8)); grilla.setClipToPadding(false);
        caja.addView(grilla, new FrameLayout.LayoutParams(M, M));
        vacio = new TextView(this); vacio.setTextColor(Ui.SUAVE); vacio.setTextSize(15); vacio.setGravity(Gravity.CENTER); vacio.setPadding(dp(16), dp(24), dp(16), 0);
        caja.addView(vacio, new FrameLayout.LayoutParams(M, W));
        panel.addView(caja, new LinearLayout.LayoutParams(M, 0, 1));
        mostrarPanel();
    }

    private void cerrarTeclado() {
        ((android.view.inputmethod.InputMethodManager) getSystemService(INPUT_METHOD_SERVICE)).hideSoftInputFromWindow(buscar.getWindowToken(), 0);
        buscar.clearFocus();
    }

    private static boolean esVod(Datos.Canal c) { return c.serie != null || "p".equals(c.tp) || "s".equals(c.tp); }

    private static String simple(String s) { return java.text.Normalizer.normalize(s, java.text.Normalizer.Form.NFD).replaceAll("\\p{M}+", "").toLowerCase(java.util.Locale.ROOT); }

    // ---- canales en vivo ----
    private LinearLayout cats, cajaAhora;
    private android.widget.HorizontalScrollView catsScroll;
    private String catVivo = "Chile";
    private boolean panelLista = false; // solo canales: se ven en lista
    private int vueltas = 0;            // veces que se repasaron todas las fuentes de un canal caido
    private final Runnable reintento = () -> { if (jugador != null && actual != null) cargarFuente(); };
    private final Runnable minuto = new Runnable() { @Override public void run() { pintarAhora(); ui.postDelayed(this, 60_000); } };

    private String categoria(Datos.Canal c) { return c.k >= 0 && c.k < datos.cats.size() ? datos.cats.get(c.k) : ""; }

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
        Set<Integer> fs = cat.equals("Favoritos") ? local.favoritos() : null;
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
        if (hayFav) l.add("Favoritos");
        for (String n : MainActivity.ORDEN_FILAS) if (con.contains(datos.cats.indexOf(n))) l.add(n);
        for (int k = 0; k < datos.cats.size(); k++) if (con.contains(k) && !l.contains(datos.cats.get(k))) l.add(datos.cats.get(k));
        if (!l.contains(catVivo) && !l.isEmpty()) catVivo = l.get(0);
        cats.removeAllViews();
        for (final String n : l) {
            TextView t = new TextView(this); boolean sel = n.equals(catVivo);
            t.setText(n); t.setTextSize(14); t.setTextColor(sel ? Ui.ACENTO : Ui.SUAVE); if (sel) t.setTypeface(null, android.graphics.Typeface.BOLD);
            t.setPadding(dp(2), dp(4), dp(16), dp(10)); t.setClickable(true); t.setFocusable(true);
            t.setOnClickListener(v -> { catVivo = n; mostrarPanel(); });
            cats.addView(t);
            if (sel) cats.post(() -> catsScroll.smoothScrollTo(Math.max(0, t.getLeft() - dp(40)), 0));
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
        col.setPadding(dp(12), dp(8), dp(12), dp(24));
        cajaAhora = new LinearLayout(this); cajaAhora.setOrientation(LinearLayout.VERTICAL); cajaAhora.setPadding(dp(4), 0, dp(4), 0);
        col.addView(cajaAhora);
        pintarAhora();
        final String cat = catVivo.equals("Favoritos") && local.esFavorito(c.i) ? catVivo : categoria(c);
        LinearLayout cab = new LinearLayout(this); cab.setGravity(Gravity.CENTER_VERTICAL); cab.setPadding(dp(4), dp(18), 0, dp(4));
        TextView h = new TextView(this); h.setText(cat); h.setTextColor(Ui.TEXTO); h.setTextSize(18); h.setTypeface(null, android.graphics.Typeface.BOLD);
        cab.addView(h, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        TextView v = new TextView(this); v.setText("Ver todos"); v.setTextColor(Ui.ACENTO); v.setTextSize(14); v.setPadding(dp(12), dp(8), dp(6), dp(8)); v.setClickable(true); v.setFocusable(true);
        v.setOnClickListener(x -> { catVivo = cat; irA(VIVO); });
        cab.addView(v); col.addView(cab);
        List<Datos.Canal> l = canalesDe(cat);
        int p = l.indexOf(c), desde = Math.max(0, Math.min(p, l.size() - 12)); // desde el que se esta viendo, para seguir con los de abajo
        for (final Datos.Canal x : l.subList(desde, Math.min(l.size(), desde + 12))) {
            Ui.FilaCanal f = Ui.filaCanal(this);
            Ui.llenarFila(f, x, local.esFavorito(x.i), x.i == c.i, x.p);
            f.raiz.setOnClickListener(y -> { if (x.i != id) ponerTitulo(x); });
            col.addView(f.raiz, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        }
    }

    private void pintarAhora() {
        final Datos.Canal c = datos.porId(id);
        if (cajaAhora == null || c == null || esVod(c)) return;
        cajaAhora.removeAllViews();
        Guia.Programa g = Guia.ahora(c);
        if (g != null) {
            TextView t = new TextView(this); t.setText(g.titulo); t.setTextColor(Ui.TEXTO); t.setTextSize(21); t.setTypeface(null, android.graphics.Typeface.BOLD); t.setMaxLines(2); t.setEllipsize(android.text.TextUtils.TruncateAt.END);
            cajaAhora.addView(t);
            TextView q = new TextView(this); q.setTextColor(Ui.SUAVE); q.setTextSize(14); q.setPadding(0, dp(3), 0, dp(8));
            q.setText(Guia.hora(g.ini) + " a " + Guia.hora(g.fin) + ", " + (g.quedan() == 1 ? "queda 1 minuto" : "quedan " + g.quedan() + " minutos"));
            cajaAhora.addView(q);
            View b = new View(this); b.setBackground(Ui.avance(g.avance())); cajaAhora.addView(b, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(4)));
        }
        List<Guia.Programa> l = Guia.despues(c, 3);
        for (int k = 0; k < l.size(); k++) {
            LinearLayout r = new LinearLayout(this); r.setPadding(0, dp(k == 0 ? 14 : 6), 0, 0);
            TextView h = new TextView(this); h.setText(Guia.hora(l.get(k).ini)); h.setTextColor(Ui.ACENTO); h.setTextSize(14); r.addView(h, new LinearLayout.LayoutParams(dp(56), ViewGroup.LayoutParams.WRAP_CONTENT));
            TextView t = new TextView(this); t.setText(l.get(k).titulo); t.setTextColor(0xFFC5D0E0); t.setTextSize(14); t.setSingleLine(true); t.setEllipsize(android.text.TextUtils.TruncateAt.END); r.addView(t, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
            cajaAhora.addView(r);
        }
    }

    private void pintarPestanas() {
        final boolean busca = buscar.length() > 0;
        pestanas.removeAllViews();
        final Datos.Canal de = datos.porId(id);
        for (int k = 0; k < PESTANAS.length; k++) {
            final int n = k; boolean sel = !busca && modo == k;
            TextView t = new TextView(this); t.setText(k == FICHA && de != null && !esVod(de) ? "Canal" : PESTANAS[k]); t.setTextSize(14); t.setTextColor(sel ? 0xFF06231F : Ui.TEXTO);
            t.setPadding(dp(14), dp(8), dp(14), dp(8)); t.setClickable(true); t.setFocusable(true);
            GradientDrawable g = new GradientDrawable(); g.setColor(sel ? Ui.ACENTO : Ui.PANEL); g.setCornerRadius(dp(18)); t.setBackground(g);
            t.setOnClickListener(x -> irA(n));
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT); lp.setMargins(0, dp(8), dp(8), dp(8));
            pestanas.addView(t, lp);
        }
    }

    /** Lo escrito en el buscador manda; sin texto se ve la pestaña elegida. */
    private void mostrarPanel() {
        pintarPestanas();
        final String q = simple(buscar.getText().toString().trim());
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
                if (busca) { if (!simple(x.serie != null ? x.serie : x.t).contains(q)) continue; }
                else if (modo == SERIES ? x.serie == null : modo == PELIS ? !"p".equals(x.tp) || x.serie != null : esVod(x)) continue;
                if (x.serie != null && !vistas.add(x.serie)) continue;
                (Ui.conPortada(x.l) ? con : sin).add(x);
            }
            if (!busca && modo != VIVO) java.util.Collections.sort(con, (a, b) -> (b.sy > 0 ? b.sy : b.y) - (a.sy > 0 ? a.sy : a.y)); // lo mas nuevo primero
            resultados.addAll(con); resultados.addAll(sin);
        }
        panelPoster = false;
        for (Datos.Canal x : resultados) if (esVod(x)) { panelPoster = true; break; }
        panelLista = !panelPoster && !resultados.isEmpty();
        ((androidx.recyclerview.widget.GridLayoutManager) grilla.getLayoutManager()).setSpanCount(panelLista ? 1 : 3);
        vacio.setVisibility(!ficha && resultados.isEmpty() ? View.VISIBLE : View.GONE);
        vacio.setText(busca && q.length() < 2 ? "Escribe al menos 2 letras" : "Sin resultados");
        if (grilla.getAdapter() != null) grilla.getAdapter().notifyDataSetChanged();
        int p = !busca && modo == VIVO ? resultados.indexOf(datos.porId(id)) : 0; // la lista de canales se abre en el que se esta viendo
        grilla.scrollToPosition(Math.max(0, p - 1));
    }

    private void irA(int n) {
        modo = n; cerrarTeclado();
        if (buscar.length() > 0) buscar.setText(""); else mostrarPanel(); // vaciar el texto ya redibuja
    }

    /** Pone otro titulo en el mismo reproductor. Pelicula o serie: muestra su ficha. Canal en vivo: deja el catalogo a mano. */
    private void ponerTitulo(Datos.Canal x) {
        guardarAhora();
        id = x.i;
        reproducirAqui(x.serie != null ? siguienteCapitulo(x.serie) : x);
        pintarFavorito(local.esFavorito(id));
        armar(); svI.scrollTo(0, 0);
        if (esVod(x)) irA(FICHA);
        else { cerrarTeclado(); pintarPestanas(); if (grilla.getAdapter() != null) grilla.getAdapter().notifyDataSetChanged(); } // sigue en la lista, con el canal nuevo marcado
    }

    @Override public void onBackPressed() {
        if (inline && buscar != null && (modo != FICHA || buscar.length() > 0)) irA(FICHA); else super.onBackPressed();
    }

    private class Tarjetas extends RecyclerView.Adapter<RecyclerView.ViewHolder> {
        @Override public int getItemCount() { return resultados.size(); }
        @Override public int getItemViewType(int p) { return panelLista ? 2 : panelPoster ? 1 : 0; }
        @Override public RecyclerView.ViewHolder onCreateViewHolder(ViewGroup p, int t) {
            if (t == 2) return new RecyclerView.ViewHolder(Ui.filaCanal(DetalleActivity.this).raiz) { };
            Ui.Tarjeta tj = Ui.tarjeta(DetalleActivity.this, t == 1, 0);
            ((RecyclerView.LayoutParams) tj.raiz.getLayoutParams()).setMargins(dp(4), dp(4), dp(4), dp(4)); tj.raiz.setTag(tj);
            return new RecyclerView.ViewHolder(tj.raiz) { };
        }
        @Override public void onBindViewHolder(RecyclerView.ViewHolder h, int p) {
            final Datos.Canal x = resultados.get(p);
            if (h.itemView.getTag() instanceof Ui.FilaCanal) { Ui.llenarFila((Ui.FilaCanal) h.itemView.getTag(), x, local.esFavorito(x.i), x.i == id, x.p); h.itemView.setOnClickListener(v -> { if (x.i != id) ponerTitulo(x); }); return; }
            Ui.Tarjeta tj = (Ui.Tarjeta) h.itemView.getTag();
            Ui.nota(tj, x); tj.nombre.setText((local.esFavorito(x.i) ? "★ " : "") + (x.serie != null ? x.serie : x.t));
            Ui.imagen(tj, x.l, esVod(x), x.serie != null ? x.serie : x.t); Ui.progreso(tj, esVod(x) ? local.progreso(x.i) : 0);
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

    private void rotular() { barraTit.setText(actual.serie != null ? actual.serie + "  ·  T" + actual.temp + " E" + actual.ep : actual.t); int v = esVod(actual) ? View.GONE : View.VISIBLE; btnAnt.setVisibility(v); btnSig.setVisibility(v); estadoFuente(); }
    private ImageView btnAnt, btnSig; // canal anterior y siguiente (solo en vivo)

    private void pintarFavorito(boolean f) { btnFav.setImageResource(f ? R.drawable.ic_estrella_llena : R.drawable.ic_estrella); btnFav.setColorFilter(f ? Ui.ACENTO : Ui.TEXTO); }

    /** Barra bajo el video: titulo a todo el ancho y, debajo, las acciones repartidas por igual. */
    private View barra(final Datos.Canal c) {
        LinearLayout b = new LinearLayout(this); b.setGravity(Gravity.CENTER_VERTICAL); b.setPadding(dp(14), dp(6), dp(8), dp(2));
        LinearLayout t = new LinearLayout(this); t.setOrientation(LinearLayout.VERTICAL);
        barraTit = new TextView(this); barraTit.setTextColor(Ui.TEXTO); barraTit.setTextSize(17); barraTit.setTypeface(null, android.graphics.Typeface.BOLD);
        barraTit.setSingleLine(true); barraTit.setEllipsize(android.text.TextUtils.TruncateAt.END);
        barraEst = new TextView(this); barraEst.setTextColor(Ui.ACENTO); barraEst.setTextSize(13); barraEst.setSingleLine(true); barraEst.setEllipsize(android.text.TextUtils.TruncateAt.END);
        t.addView(barraTit); t.addView(barraEst);
        b.addView(t, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        btnFav = icono(R.drawable.ic_estrella, x -> { boolean f = local.alternarFavorito(id); pintarFavorito(f); Toast.makeText(this, f ? "Agregado a favoritos" : "Quitado de favoritos", Toast.LENGTH_SHORT).show(); });
        pintarFavorito(local.esFavorito(c.i));
        View transmitir = null;
        if (cast != null) try {
            androidx.mediarouter.app.MediaRouteButton m = new androidx.mediarouter.app.MediaRouteButton(this);
            com.google.android.gms.cast.framework.CastButtonFactory.setUpMediaRouteButton(getApplicationContext(), m);
            transmitir = m;
        } catch (Throwable t2) { transmitir = null; }
        btnAnt = icono(R.drawable.ic_anterior, x -> cambiarCanal(-1)); btnAnt.setContentDescription("Canal anterior");
        btnSig = icono(R.drawable.ic_siguiente, x -> cambiarCanal(1)); btnSig.setContentDescription("Canal siguiente");
        b.addView(icono(R.drawable.ic_cerrar, x -> finish()), new LinearLayout.LayoutParams(dp(40), dp(40)));
        LinearLayout ac = new LinearLayout(this); ac.setPadding(dp(8), dp(4), dp(8), dp(2));
        if (transmitir != null) transmitir.setBackground(Ui.fondo(this, false, 12));
        View[] bs = {btnAnt, btnSig, btnFav, icono(R.drawable.ic_ampliar, x -> pantallaCompleta()),
                icono(R.drawable.ic_mas, x -> Pistas.menu(this, jugador, local, haySiguiente() ? () -> siguienteCapitulo() : null)), transmitir};
        for (View v : bs) { if (v == null) continue; LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, dp(40), 1); p.setMargins(dp(4), 0, dp(4), 0); ac.addView(v, p); }
        LinearLayout todo = new LinearLayout(this); todo.setOrientation(LinearLayout.VERTICAL); todo.addView(b); todo.addView(ac);
        return todo;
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
        barraEst.setText((actual != null && !esVod(actual) ? "En vivo  ·  " : "") + (remoto ? "En el Chromecast" : alto > 0 ? alto + "p" : "Cargando…") + "  ·  Fuente " + (idx + 1) + " de " + Math.max(1, fuentes.size()));
    }

    private void reproducirAqui(final Datos.Canal c) {
        if (jugador == null || c == null) return;
        ui.removeCallbacks(marcarOk); ui.removeCallbacks(marcarEstancado); ui.removeCallbacks(guardar); ui.postDelayed(guardar, 10_000);
        actual = c; local.verReciente(c); vueltas = 0; ui.removeCallbacks(reintento);
        fuentes.clear(); fuentes.add(c.u); idx = 0; retomado = false; pistasListas = false;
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
        } else ms = new DefaultMediaSourceFactory(this).createMediaSource(item);
        inicioMs = android.os.SystemClock.elapsedRealtime(); primerCuadroMs = 0;
        jugador.setMediaSource(ms); jugador.prepare(); jugador.setPlayWhenReady(true);
    }

    private void siguienteFuente() {
        ui.removeCallbacks(marcarOk); ui.removeCallbacks(marcarEstancado);
        if (jugador == null) return;
        if (idx + 1 < fuentes.size()) { idx++; estadoFuente(); Toast.makeText(this, "Probando otra fuente…", Toast.LENGTH_SHORT).show(); retomado = false; cargarFuente(); }
        else if (!remoto && actual != null && !esVod(actual) && vueltas < 5) { // canal caido: vuelve a empezar por la primera fuente, cada vez con mas espera
            final int seg = new int[]{4, 8, 15, 30, 60}[vueltas++];
            idx = 0; jugador.stop(); barraEst.setText("Sin señal. Reintento en " + seg + " s");
            ui.removeCallbacks(reintento); ui.postDelayed(reintento, seg * 1000L);
        }
        else { jugador.stop(); if (barraEst != null && !remoto) barraEst.setText("Sin señal"); Toast.makeText(this, remoto ? "El Chromecast no pudo reproducir este título" : "Este título no responde ahora. Prueba otro.", Toast.LENGTH_LONG).show(); }
    }

    /** Al terminar un capitulo pasa solo al siguiente, aqui mismo. */
    private void siguienteCapitulo() {
        if (actual == null || actual.serie == null) return;
        List<Datos.Canal> eps = datos.episodios(actual.serie);
        for (int k = 0; k < eps.size(); k++) if (eps.get(k).i == actual.i && k + 1 < eps.size()) { Toast.makeText(this, "Siguiente: " + eps.get(k + 1).t, Toast.LENGTH_SHORT).show(); reproducirAqui(eps.get(k + 1)); armar(); return; }
    }

    private void pantallaCompleta() {
        if (jugador == null || actual == null) return;
        if (remoto) { Toast.makeText(this, "Se está viendo en el Chromecast", Toast.LENGTH_SHORT).show(); return; }
        guardarAhora();
        jugador.pause(); volviendo = true;
        Datos.Canal c = actual;
        Intent i = new Intent(this, PlayerActivity.class);
        i.putExtra("i", c.i).putExtra("t", c.t).putExtra("u", c.u).putExtra("f", c.f).putExtra("d", c.sinIdr).putExtra("mp", c.mp).putExtra("vod", esVod(c)).putExtra("full", true);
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
        if (inline && !esVod(c)) { armarCanal(col, c); sv.addView(col); return; }

        LinearLayout cab = new LinearLayout(this);
        cab.setOrientation(ang ? LinearLayout.VERTICAL : LinearLayout.HORIZONTAL);
        cab.setGravity(ang ? Gravity.CENTER_HORIZONTAL : Gravity.CENTER_VERTICAL);
        ImageView im = new ImageView(this); im.setScaleType(ImageView.ScaleType.FIT_CENTER); im.setBackground(Ui.fondo(this, false, 12));
        im.setPadding(dp(8), dp(8), dp(8), dp(8));
        if (Ui.conPortada(c.l)) Imagenes.cargar(im, c.l); else im.setImageDrawable(new Cartel(this, c.serie != null ? c.serie : c.t));
        boolean cartel = Ui.esCartel(c.l);
        if (!inline) cab.addView(im, ang ? new LinearLayout.LayoutParams(dp(cartel ? 150 : 240), dp(cartel ? 225 : 150)) : new LinearLayout.LayoutParams(dp(cartel ? 130 : 170), dp(cartel ? 195 : 170)));
        LinearLayout datosCol = new LinearLayout(this); datosCol.setOrientation(LinearLayout.VERTICAL);
        datosCol.setPadding(ang ? 0 : dp(22), ang ? dp(16) : 0, 0, 0);
        if (ang) datosCol.setGravity(Gravity.CENTER_HORIZONTAL);
        TextView tit = new TextView(this); tit.setText(c.serie != null ? c.serie : c.t); tit.setTextColor(Ui.TEXTO); tit.setTextSize(28); tit.setTypeface(null, android.graphics.Typeface.BOLD);
        TextView meta = new TextView(this); meta.setTextColor(Ui.SUAVE); meta.setTextSize(14); meta.setPadding(0, dp(6), 0, 0);
        StringBuilder m = new StringBuilder(c.serie != null ? "Serie" : esVod(c) ? "Película" : "Canal en vivo");
        if (c.y > 0) m.append("  ·  ").append(c.y);
        if (c.p != null && c.p.length() > 0) m.append("  ·  ").append(c.p);
        if (c.k >= 0 && c.k < datos.cats.size()) m.append("  ·  ").append(datos.cats.get(c.k));
        if (c.serie != null) m.append("  ·  ").append(datos.episodios(c.serie).size()).append(" capítulos");
        if (c.nota > 0) { // la nota va primero y en dorado
            String e = c.estrellas() + "/10"; android.text.SpannableString sp = new android.text.SpannableString(e + "  ·  " + m);
            sp.setSpan(new android.text.style.ForegroundColorSpan(Ui.DORADO), 0, e.length(), 0); sp.setSpan(new android.text.style.StyleSpan(android.graphics.Typeface.BOLD), 0, e.length(), 0);
            meta.setText(sp);
        } else meta.setText(m.toString());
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
        if (esVod(c)) agregarSinopsis(col, c);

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
        if (esVod(c)) agregarSimilares(col, c);
        if (c.nota > 0 || c.l != null && c.l.contains("tmdb.org/t/p/")) {
            TextView cr = new TextView(this); cr.setTextColor(Ui.SUAVE); cr.setTextSize(11); cr.setPadding(0, dp(16), 0, 0);
            cr.setText("Cartel y calificación: TMDB. Este producto usa la API de TMDB, pero no está avalado ni certificado por TMDB."); col.addView(cr);
        }
        sv.addView(col);
        if (!inline) { setContentView(sv); ver.requestFocus(); }
    }

    private void titulo(LinearLayout col, String t) {
        TextView h = new TextView(this); h.setText(t); h.setTextColor(Ui.TEXTO); h.setTextSize(18); h.setTypeface(null, android.graphics.Typeface.BOLD);
        h.setPadding(0, dp(22), 0, dp(8)); col.addView(h);
    }

    private int sinopsisAbierta = -1; // titulo con la sinopsis desplegada (se mantiene al redibujar la ficha)

    /** Tres lineas y "Ver más"; el boton solo aparece si de verdad falta texto. */
    private TextView verMas(final TextView tx, final int titulo) {
        final TextView mas = new TextView(this);
        mas.setTextColor(Ui.ACENTO); mas.setTextSize(14); mas.setTypeface(null, android.graphics.Typeface.BOLD);
        mas.setPadding(0, dp(8), dp(16), dp(8)); mas.setFocusable(true); mas.setClickable(true); Ui.conFoco(mas, 1.06f);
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
        titulo(caja, "Sinopsis");
        final TextView tx = new TextView(this); tx.setTextColor(0xFFC5D0E0); tx.setTextSize(15); tx.setLineSpacing(0, 1.2f);
        caja.addView(tx);
        final TextView mas = verMas(tx, c.i); caja.addView(mas, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        TextView fu = new TextView(this); fu.setText("Fuente: Wikipedia"); fu.setTextColor(Ui.SUAVE); fu.setTextSize(11); fu.setPadding(0, dp(6), 0, 0);
        caja.addView(fu);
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
        titulo(col, c.serie != null ? "Series similares" : "Películas similares");
        RecyclerView r = new RecyclerView(this);
        r.setLayoutManager(new LinearLayoutManager(this, LinearLayoutManager.HORIZONTAL, false));
        r.setClipChildren(false); r.setClipToPadding(false); r.setPadding(dp(2), dp(4), dp(2), dp(8));
        r.setNestedScrollingEnabled(false);
        r.setAdapter(new RecyclerView.Adapter<RecyclerView.ViewHolder>() {
            @Override public int getItemCount() { return sim.size(); }
            @Override public RecyclerView.ViewHolder onCreateViewHolder(ViewGroup p, int t) {
                Ui.Tarjeta tj = Ui.tarjeta(DetalleActivity.this, true, Ui.ANCHO_CARTEL);
                ((RecyclerView.LayoutParams) tj.raiz.getLayoutParams()).setMargins(0, 0, dp(8), 0); tj.raiz.setTag(tj);
                return new RecyclerView.ViewHolder(tj.raiz) { };
            }
            @Override public void onBindViewHolder(RecyclerView.ViewHolder h, int pos) {
                Ui.Tarjeta tj = (Ui.Tarjeta) h.itemView.getTag();
                final Datos.Canal x = sim.get(pos);
                Ui.nota(tj, x); tj.nombre.setText(x.serie != null ? x.serie : x.t);
                Ui.imagen(tj, x.l, true, x.serie != null ? x.serie : x.t); Ui.progreso(tj, 0);
                tj.raiz.setOnClickListener(v -> { if (inline) { ponerTitulo(x); return; } Intent i = new Intent(DetalleActivity.this, DetalleActivity.class); i.putExtra("i", x.i); startActivity(i); });
            }
        });
        col.addView(r, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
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
        if (inline) { guardarAhora(); reproducirAqui(c); return; } // celular: el capitulo elegido suena arriba, sin salir de la ficha
        local.verReciente(c);
        Intent i = new Intent(this, PlayerActivity.class);
        i.putExtra("i", c.i).putExtra("t", c.t).putExtra("u", c.u).putExtra("f", c.f).putExtra("d", c.sinIdr).putExtra("mp", c.mp).putExtra("vod", true);
        if (c.serie != null) i.putExtra("serie", c.serie);
        startActivity(i);
    }
}
