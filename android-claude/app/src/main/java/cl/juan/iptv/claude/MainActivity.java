package cl.juan.iptv.claude;

import android.app.Activity;
import android.content.Intent;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.Parcelable;
import android.text.Editable;
import android.text.TextWatcher;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.recyclerview.widget.GridLayoutManager;
import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.PagerSnapHelper;
import androidx.recyclerview.widget.RecyclerView;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Pantalla principal para TV y celular: portada destacada, filas de carteles, categorias en cuadricula, busqueda y Mi lista.
 * En TV el menu es un riel de iconos que se abre al enfocarlo; en celular es la barra inferior. Medidas y piezas: Ui.
 */
public class MainActivity extends Activity {
    static final int INICIO = 0, VIVO = 1, PELIS = 2, SERIES = 3, PODCASTS = 4, FAVS = 5, BUSCAR = 6;
    static final String MI_LISTA = "Mi lista", CONTINUAR = "Continuar viendo", MEJORES = "Mejor calificadas", NOVEDADES = "Novedades", ESCUCHAR = "Seguir escuchando", DORMIR = "Para dormir";
    static final String[] MENU = {"Inicio", "En vivo", "Películas", "Series", "Podcasts", MI_LISTA, "Buscar"};
    static final int[] ICONOS = {R.drawable.ic_inicio, R.drawable.ic_vivo, R.drawable.ic_pelis, R.drawable.ic_series, R.drawable.ic_podcast, R.drawable.ic_lista, R.drawable.ic_buscar};
    static final String[] ORDEN_FILAS = {"Estrenos", "Chile", "Noticias", "Deportes", "Cine y series", "Infantil", "Música", "Documentales y cultura", "Novelas", "Cocina y estilo", "Religión", "Variedades", "Internacional"};
    private static final int M = ViewGroup.LayoutParams.MATCH_PARENT, W = ViewGroup.LayoutParams.WRAP_CONTENT, CAB = 56, RIEL = 72;

    private Datos datos;
    private Local local;
    private Podcasts.Memoria mem;
    private MiniAudio mini;
    private final ExecutorService hilo = Executors.newSingleThreadExecutor();
    private final Handler ui = new Handler(Looper.getMainLooper());
    private RecyclerView lista, grilla;
    private LinearLayout menu, cab, columna, chips;
    private HorizontalScrollView chipsScroll;
    private TextView titulo, estado, vacio;
    private EditText buscar;
    private FilasAdapter filasAdapter;
    private GrillaAdapter grillaAdapter;
    private int seccion = INICIO;
    private String texto = "", vistaTodo, catVivo = "Chile", firma = "";
    private boolean ancho, grillaPoster = true;
    private final List<Fila> filas = new ArrayList<>();
    private final List<Datos.Canal> resultados = new ArrayList<>();
    private final List<Datos.Canal> destacados = new ArrayList<>(); // carrusel: hasta 6, cambian solos cada 7 s o al deslizar
    private final Map<String, Parcelable> posiciones = new HashMap<>(); // donde quedo cada fila al deslizarla
    private final RecyclerView.RecycledViewPool pozo = new RecyclerView.RecycledViewPool();
    private RecyclerView heroRv;
    private LinearLayout heroPts;
    private final Runnable girar = () -> {
        // Con el control remoto encima no se mueve: se llevaria el foco fuera de la pantalla.
        if (heroRv == null || destacados.size() < 2 || !heroRv.isShown() || heroRv.hasFocus()) { programarGiro(); return; }
        int p = (heroPos() + 1) % destacados.size();
        if (p == 0) { heroRv.scrollToPosition(0); heroRv.post(this::puntos); programarGiro(); } else heroRv.smoothScrollToPosition(p); // al quedar quieto, el oyente reprograma
    };

    static final class Fila { String titulo; boolean poster, porNota, cuadro; int modo = Ui.SOLO; List<Datos.Canal> fuente; List<Datos.Canal> items = new ArrayList<>(); }

    private int dp(float v) { return Ui.dp(this, v); }
    private boolean esPeli(Datos.Canal c) { return "p".equals(c.tp); }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        final long t0 = android.os.SystemClock.elapsedRealtime();
        datos = new Datos(this);
        local = new Local(this); mem = new Podcasts.Memoria(this);
        ancho = !Ui.celular(this) && getResources().getConfiguration().screenWidthDp >= 840;

        FrameLayout raiz = new FrameLayout(this); raiz.setBackgroundColor(Ui.FONDO);
        FrameLayout contenido = new FrameLayout(this);
        columna = new LinearLayout(this); columna.setOrientation(LinearLayout.VERTICAL);
        contenido.addView(columna, new FrameLayout.LayoutParams(M, M));
        armarCabecera(contenido);
        armarColumna();
        FrameLayout.LayoutParams cp = new FrameLayout.LayoutParams(M, M);
        if (ancho) cp.leftMargin = dp(RIEL); else cp.bottomMargin = dp(60);
        raiz.addView(contenido, cp);
        armarMenu(raiz);
        if (!ancho) { // lo que esta sonando, sobre el menu
            mini = new MiniAudio(this, () -> { cp.bottomMargin = dp(60 + (mini.getVisibility() == View.VISIBLE ? MiniAudio.ALTO : 0)); contenido.setLayoutParams(cp); });
            FrameLayout.LayoutParams mp = new FrameLayout.LayoutParams(M, dp(MiniAudio.ALTO), Gravity.BOTTOM); mp.bottomMargin = dp(61); raiz.addView(mini, mp);
        }
        setContentView(raiz);

        // Abre al instante con lo guardado; mientras no hay nada muestra la forma de la pantalla.
        boolean hay = datos.cargarLocal(); Podcasts.cargar(this);
        local.migrar(datos, hay);
        elegir(INICIO);
        if (ancho) lista.post(() -> lista.requestFocus()); // el control parte en el contenido, no en el menu
        if (!hay) armarCarga(raiz);
        // Mide la apertura (de onCreate a la primera pantalla con canales) y la reporta; es una de las 4 metricas del nucleo.
        getWindow().getDecorView().post(() -> {
            if (!datos.canales.isEmpty()) Reporte.de(this, datos).add(datos.canales.get(0).u, "abre", null, android.os.SystemClock.elapsedRealtime() - t0);
        });
        sincronizar();
    }

    // ---- armado de la pantalla ----
    /** Nombre de la app (o volver y el nombre de la vista) y la lupa. En Inicio va sobre la portada y se oscurece al bajar. */
    private void armarCabecera(FrameLayout en) {
        cab = new LinearLayout(this); cab.setGravity(Gravity.CENTER_VERTICAL); cab.setPadding(dp(Ui.MARGEN), 0, dp(4), 0);
        titulo = Ui.linea(Ui.texto(this, "Órbita", Ui.TITULO, Ui.TEXTO, true));
        titulo.setGravity(Gravity.CENTER_VERTICAL); titulo.setMinHeight(dp(44)); titulo.setCompoundDrawablePadding(dp(12));
        LinearLayout.LayoutParams tp = new LinearLayout.LayoutParams(W, W);
        cab.addView(titulo, tp);
        if (!ancho) { version = Ui.texto(this, Orbita.version(this), Ui.MINI, Ui.SUAVE, false); version.setPadding(dp(8), dp(4), 0, 0); cab.addView(version); }
        cab.addView(new View(this), new LinearLayout.LayoutParams(0, 1, 1));
        if (!ancho) for (final int s : new int[]{FAVS, BUSCAR}) {
            ImageView i = new ImageView(this); i.setImageDrawable(Ui.icono(this, ICONOS[s], Ui.TEXTO, 24)); i.setScaleType(ImageView.ScaleType.CENTER);
            i.setContentDescription(MENU[s]); i.setBackground(Ui.tocable(this, 0, 24)); i.setFocusable(true); i.setClickable(true); i.setOnClickListener(v -> elegir(s));
            cab.addView(i, new LinearLayout.LayoutParams(dp(48), dp(48)));
        }
        en.addView(cab, new FrameLayout.LayoutParams(M, dp(CAB)));
    }

    private TextView version; // celular: junto al nombre; TV: abajo en la esquina del menu

    private void armarColumna() {
        buscar = Ui.buscador(this);
        buscar.addTextChangedListener(new TextWatcher() {
            public void beforeTextChanged(CharSequence s, int a, int c, int d) { }
            public void onTextChanged(CharSequence s, int a, int c, int d) { }
            public void afterTextChanged(Editable e) { texto = Datos.simple(e.toString().trim()); if (seccion == BUSCAR) mostrarBusqueda(); }
        });
        LinearLayout.LayoutParams bp = new LinearLayout.LayoutParams(M, W); bp.setMargins(dp(Ui.MARGEN), 0, dp(Ui.MARGEN), dp(8));
        columna.addView(buscar, bp);
        chipsScroll = new HorizontalScrollView(this); chipsScroll.setHorizontalScrollBarEnabled(false);
        chips = new LinearLayout(this); chips.setPadding(dp(Ui.MARGEN), dp(4), dp(8), dp(8)); chipsScroll.addView(chips);
        columna.addView(chipsScroll, new LinearLayout.LayoutParams(M, W));
        estado = Ui.texto(this, "", Ui.DATO, Ui.SUAVE, false); estado.setPadding(dp(Ui.MARGEN), dp(4), dp(Ui.MARGEN), dp(8)); estado.setVisibility(View.GONE);
        columna.addView(estado);

        FrameLayout caja = new FrameLayout(this);
        lista = new RecyclerView(this); lista.setLayoutManager(new LinearLayoutManager(this)); lista.setClipToPadding(false); lista.setPadding(0, 0, 0, dp(24));
        filasAdapter = new FilasAdapter(); lista.setAdapter(filasAdapter);
        lista.addOnScrollListener(new RecyclerView.OnScrollListener() { @Override public void onScrolled(RecyclerView r, int dx, int dy) { pintarCabecera(); } });
        caja.addView(lista, new FrameLayout.LayoutParams(M, M));
        grilla = new RecyclerView(this); grilla.setLayoutManager(new GridLayoutManager(this, 3)); grilla.setClipToPadding(false);
        grillaAdapter = new GrillaAdapter(); grilla.setAdapter(grillaAdapter);
        caja.addView(grilla, new FrameLayout.LayoutParams(M, M));
        vacio = Ui.texto(this, "", Ui.CUERPO, Ui.SUAVE, false); vacio.setGravity(Gravity.CENTER); vacio.setLineSpacing(0, 1.25f); vacio.setPadding(dp(40), 0, dp(40), dp(80)); vacio.setTextColor(Ui.LECTURA);
        android.graphics.drawable.Drawable marca = getResources().getDrawable(R.drawable.logo, null); marca.setBounds(0, 0, dp(96), dp(64)); vacio.setCompoundDrawables(null, marca, null, null); vacio.setCompoundDrawablePadding(dp(16));
        caja.addView(vacio, new FrameLayout.LayoutParams(M, M)); vacio.setVisibility(View.GONE);
        columna.addView(caja, new LinearLayout.LayoutParams(M, 0, 1));
    }

    private void armarMenu(FrameLayout raiz) {
        menu = new LinearLayout(this);
        int[] orden = ancho ? new int[]{BUSCAR, INICIO, VIVO, PELIS, SERIES, PODCASTS, FAVS} : new int[]{INICIO, VIVO, PELIS, SERIES, PODCASTS};
        for (final int s : orden) {
            TextView t = Ui.linea(Ui.texto(this, ancho ? "" : MENU[s], ancho ? Ui.CUERPO : Ui.MINI, Ui.SUAVE, false));
            t.setTag(s); t.setContentDescription(MENU[s]); t.setFocusable(true); t.setClickable(true); t.setOnClickListener(v -> elegir(s));
            if (ancho) {
                t.setGravity(Gravity.CENTER_VERTICAL); t.setPadding(dp(12), 0, dp(12), 0); t.setCompoundDrawablePadding(dp(16)); t.setBackground(Ui.tocable(this, 0, Ui.RADIO));
                t.setOnFocusChangeListener((v, tiene) -> menu.post(this::abrirRiel));
                LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(M, dp(48)); lp.bottomMargin = dp(8); menu.addView(t, lp);
            } else { t.setGravity(Gravity.CENTER); t.setPadding(0, dp(8), 0, 0); t.setCompoundDrawablePadding(dp(4)); menu.addView(t, new LinearLayout.LayoutParams(0, M, 1)); }
        }
        if (ancho) { menu.setOrientation(LinearLayout.VERTICAL); menu.setGravity(Gravity.CENTER_VERTICAL); menu.setPadding(dp(12), 0, dp(12), 0); raiz.addView(menu, new FrameLayout.LayoutParams(dp(RIEL), M));
            version = Ui.texto(this, Orbita.version(this), Ui.MINI, Ui.SUAVE, false); version.setGravity(Gravity.CENTER); FrameLayout.LayoutParams vp = new FrameLayout.LayoutParams(dp(RIEL), W, Gravity.BOTTOM | Gravity.START); vp.bottomMargin = dp(16); raiz.addView(version, vp); return; }
        menu.setBackgroundColor(Ui.FONDO); raiz.addView(menu, new FrameLayout.LayoutParams(M, dp(60), Gravity.BOTTOM));
        View l = new View(this); l.setBackgroundColor(Ui.PANEL); FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(M, dp(1), Gravity.BOTTOM); lp.bottomMargin = dp(60); raiz.addView(l, lp);
    }

    /** TV: el riel muestra los nombres solo mientras se navega en el. */
    private void abrirRiel() {
        boolean abre = menu.hasFocus(); int a = dp(abre ? 208 : RIEL);
        if (menu.getLayoutParams().width == a) return;
        for (int i = 0; i < menu.getChildCount(); i++) { TextView t = (TextView) menu.getChildAt(i); t.setText(abre ? MENU[(Integer) t.getTag()] : ""); }
        menu.setBackgroundColor(abre ? 0xF20B1220 : 0);
        menu.getLayoutParams().width = a; menu.requestLayout();
    }

    private void pintarMenu() {
        for (int i = 0; i < menu.getChildCount(); i++) {
            TextView t = (TextView) menu.getChildAt(i); int s = (Integer) t.getTag(), color = s == seccion ? Ui.ACENTO : Ui.SUAVE;
            t.setTextColor(color); t.setSelected(s == seccion);
            android.graphics.drawable.Drawable d = Ui.icono(this, ICONOS[s], color, 24);
            if (ancho) t.setCompoundDrawables(d, null, null, null); else t.setCompoundDrawables(null, d, null, null);
        }
    }

    /** La portada de Inicio sube hasta el borde y la cabecera queda encima; en el resto la columna empieza debajo. */
    private boolean conPortada() { return seccion == INICIO && vistaTodo == null && !destacados.isEmpty(); }

    private void pintarCabecera() {
        boolean raiz = vistaTodo == null && seccion <= PODCASTS || vivoEnLista(), ver = !ancho || !raiz;
        cab.setVisibility(ver ? View.VISIBLE : View.GONE);
        columna.setPadding(0, ver && !conPortada() ? dp(CAB) : 0, 0, 0);
        boolean volver = !raiz && (!ancho || seccion != FAVS);
        String t = raiz ? "Órbita" : vistaTodo != null && (ancho || seccion == INICIO) ? vistaTodo : MENU[seccion]; // con las fichas a la vista, ellas dicen la categoria
        if (!t.contentEquals(titulo.getText())) titulo.setText(t);
        Integer marca = raiz ? R.drawable.logo : volver ? R.drawable.ic_volver : 0;
        if (!marca.equals(titulo.getTag())) {
            android.graphics.drawable.Drawable d = null;
            if (volver) d = Ui.icono(this, R.drawable.ic_volver, Ui.TEXTO, 24);
            else if (raiz) { d = getResources().getDrawable(R.drawable.logo, null); d.setBounds(0, 0, dp(42), dp(28)); }
            titulo.setTag(marca); titulo.setCompoundDrawablePadding(dp(raiz ? 8 : 12)); titulo.setCompoundDrawables(d, null, null, null);
        }
        if (!ancho && version != null) version.setVisibility(raiz ? View.VISIBLE : View.GONE);
        titulo.setOnClickListener(volver ? v -> onBackPressed() : null); titulo.setClickable(volver); titulo.setFocusable(volver);
        titulo.setBackground(volver && ancho ? Ui.tocable(this, 0, Ui.RADIO) : null);
        int alfa = conPortada() ? Math.min(255, lista.computeVerticalScrollOffset() * 255 / dp(240)) : 255;
        cab.setBackgroundColor(alfa << 24 | Ui.FONDO & 0xFFFFFF);
    }

    private void avisar(String t) { estado.setText(t); estado.setVisibility(t == null ? View.GONE : View.VISIBLE); }

    // ---- ciclo de vida ----
    @Override protected void onResume() {
        super.onResume();
        if (!datos.canales.isEmpty() && !firma.equals(firmar())) refrescar(); // solo si cambio lo visto o Mi lista: asi no se pierde el lugar
        programarGiro();
        Guia.cargar(this, () -> { if (seccion == VIVO || enLista()) { grillaAdapter.notifyDataSetChanged(); filasAdapter.notifyDataSetChanged(); } });
    }

    private String firmar() {
        List<Integer> v = local.vistos();
        return v + "|" + local.favoritos() + "|" + (v.isEmpty() ? 0 : local.posicion(v.get(0))) + "|" + mem.firma() + Podcasts.esNoche();
    }

    @Override protected void onPause() { super.onPause(); ui.removeCallbacks(girar); }

    @Override public void onConfigurationChanged(android.content.res.Configuration n) {
        super.onConfigurationChanged(n);
        if (grilla != null) { ajustarColumnas(); filasAdapter.notifyDataSetChanged(); }
    }

    @Override public void onBackPressed() {
        if (vistaTodo != null && !vivoEnLista()) mostrarLista();
        else if (seccion != INICIO) elegir(INICIO);
        else super.onBackPressed();
    }

    private void sincronizar() {
        hilo.execute(() -> {
            final boolean cambio = datos.sincronizar() | Podcasts.sincronizar(this, datos.nucleo);
            Reporte.de(this, datos).enviarAhora();
            ui.post(() -> {
                if (datos.canales.isEmpty()) { if (cargaTexto != null) cargaTexto.setText("No hay catálogo todavía. Revisa la conexión a internet."); return; }
                quitarCarga(); Actualizar.avisar(this, datos.nucleo);
                if (cambio || filas.isEmpty() && resultados.isEmpty()) { avisar(null); refrescar(); }
            });
            ui.postDelayed(this::sincronizar, datos.cadaMin() * 60_000L);
        });
    }

    private FrameLayout carga; private TextView cargaTexto;

    /** Primera apertura, sin nada guardado: el fondo de Órbita, el nombre y lo que esta pasando. Tapa todo hasta que llega el catalogo. */
    private void armarCarga(FrameLayout raiz) {
        android.util.DisplayMetrics m = getResources().getDisplayMetrics(); boolean alta = m.heightPixels > m.widthPixels;
        carga = new FrameLayout(this); carga.setBackgroundColor(Ui.FONDO); carga.setClickable(true);
        ImageView f = new ImageView(this); f.setImageResource(R.drawable.fondo); f.setScaleType(ImageView.ScaleType.CENTER_CROP); carga.addView(f, new FrameLayout.LayoutParams(M, M));
        LinearLayout t = new LinearLayout(this); t.setOrientation(LinearLayout.VERTICAL);
        ImageView l = new ImageView(this); l.setImageResource(R.drawable.logo); t.addView(l, new LinearLayout.LayoutParams(dp(96), dp(64)));
        TextView n = Ui.texto(this, "Órbita", Ui.PORTADA, Ui.TEXTO, true); n.setPadding(0, dp(12), 0, dp(4)); t.addView(n);
        cargaTexto = Ui.texto(this, "Descargando el catálogo…", Ui.CUERPO, Ui.LECTURA, false); t.addView(cargaTexto);
        FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(dp(260), W, Gravity.START | (alta ? Gravity.TOP : Gravity.CENTER_VERTICAL));
        p.leftMargin = dp(ancho ? 48 : 24); if (alta) p.topMargin = m.heightPixels / 6;
        carga.addView(t, p); raiz.addView(carga, new FrameLayout.LayoutParams(M, M));
    }

    private void quitarCarga() {
        if (carga == null) return;
        final FrameLayout v = carga; carga = null; cargaTexto = null;
        v.animate().alpha(0).setDuration(250).withEndAction(() -> ((ViewGroup) v.getParent()).removeView(v));
    }

    // ---- navegacion ----
    private boolean vivoEnLista() { return seccion == VIVO && !ancho && Ui.celular(this); }

    /** Celular con solo canales a la vista: se muestran en lista con lo que dan ahora, no en tarjetas. */
    private boolean enLista() { return !ancho && Ui.celular(this) && !resultados.isEmpty() && !hayVod(resultados) && !hayPod(resultados); }

    /** Tres columnas en el celular; en pantallas anchas, las que quepan. */
    private void ajustarColumnas() {
        int sw = getResources().getConfiguration().screenWidthDp - (ancho ? RIEL : 0) - 2 * Ui.MARGEN;
        ((GridLayoutManager) grilla.getLayoutManager()).setSpanCount(enLista() ? 1 : Math.max(grillaPoster ? 3 : 2, sw / (grillaPoster ? 128 : 176)));
        int l = dp(Ui.MARGEN - (enLista() ? 8 : 4)); grilla.setPadding(l, dp(4), l, dp(24));
    }

    /** Redibuja sin sacar al usuario de donde esta. */
    private void refrescar() { if (grilla.getVisibility() == View.VISIBLE && seccion != FAVS && !resultados.isEmpty()) grillaAdapter.notifyDataSetChanged(); else llenarSeccion(false); }

    private void elegir(int s) {
        boolean misma = s == seccion && vistaTodo == null; seccion = s; vistaTodo = null;
        buscar.setVisibility(s == BUSCAR ? View.VISIBLE : View.GONE);
        pintarMenu(); llenarSeccion(!misma || s != INICIO);
        if (misma) lista.smoothScrollToPosition(0); // tocar la seccion abierta sube al principio
        android.view.inputmethod.InputMethodManager im = (android.view.inputmethod.InputMethodManager) getSystemService(INPUT_METHOD_SERVICE);
        if (s == BUSCAR) { buscar.requestFocus(); if (!ancho) buscar.post(() -> im.showSoftInput(buscar, 0)); } else im.hideSoftInputFromWindow(buscar.getWindowToken(), 0);
    }

    private void llenarSeccion(boolean arriba) {
        boolean usaGrilla = seccion == FAVS || seccion == BUSCAR;
        ver(usaGrilla);
        if (!datos.canales.isEmpty()) {
            firma = firmar(); avisar(null);
            if (seccion == FAVS) mostrarMiLista(); else if (seccion == BUSCAR) mostrarBusqueda(); else armarFilas(seccion, arriba);
        }
        pintarCabecera();
    }

    private void ver(boolean enGrilla) {
        lista.setVisibility(enGrilla ? View.GONE : View.VISIBLE); grilla.setVisibility(enGrilla ? View.VISIBLE : View.GONE); vacio.setVisibility(View.GONE);
        chipsScroll.setVisibility(!ancho && seccion != INICIO && seccion <= PODCASTS ? View.VISIBLE : View.GONE);
    }

    private void pintarGrilla(String siVacia) {
        grillaPoster = hayVod(resultados) || hayPod(resultados); ajustarColumnas();
        vacio.setText(siVacia); vacio.setVisibility(resultados.isEmpty() ? View.VISIBLE : View.GONE);
        grillaAdapter.notifyDataSetChanged(); grilla.scrollToPosition(0);
    }

    /** Vuelve de la cuadricula de una categoria a las filas, en el mismo lugar. */
    private void mostrarLista() {
        vistaTodo = null; avisar(null); ver(false);
        if (!firma.equals(firmar())) llenarSeccion(false); // mientras tanto se vio o se guardo algo
        construirChips(); pintarCabecera();
        if (ancho) lista.post(() -> lista.requestFocus());
    }

    /** "Ver todo": toda la categoria en cuadricula. */
    private void verTodo(Fila f) {
        if (f == null || f.fuente == null) return;
        vistaTodo = f.titulo;
        resultados.clear(); resultados.addAll(f.porNota || f.cuadro || f.modo == Ui.NOVEDAD ? f.fuente : colapsar(f.fuente, 3000));
        if (vivoEnLista()) { // primero los que tienen logo y programacion
            catVivo = f.titulo;
            List<Datos.Canal> con = new ArrayList<>(), sin = new ArrayList<>();
            for (Datos.Canal c : resultados) (Ui.conPortada(c.l) && Guia.ahora(c) != null ? con : sin).add(c);
            resultados.clear(); resultados.addAll(con); resultados.addAll(sin);
        }
        ver(true); pintarGrilla("No hay nada en esta categoría por ahora."); construirChips(); pintarCabecera();
        if (ancho) grilla.post(() -> grilla.requestFocus());
    }

    /** Fichas de filtro: Todas y las categorias de la seccion; tocar una abre su cuadricula. */
    private void construirChips() {
        chips.removeAllViews();
        if (chipsScroll.getVisibility() != View.VISIBLE) return;
        if (!vivoEnLista()) agregarFicha("Todas", vistaTodo == null, null);
        for (final Fila f : filas) if (f.fuente != null && chips.getChildCount() < 18) agregarFicha(f.titulo, f.titulo.equals(vistaTodo), f);
    }

    private void agregarFicha(String t, boolean sel, final Fila f) {
        final TextView c = Ui.ficha(this, t, sel);
        c.setOnClickListener(x -> { if (f == null) mostrarLista(); else verTodo(f); });
        chips.addView(c);
        if (sel) chips.post(() -> chipsScroll.scrollTo(Math.max(0, c.getLeft() - dp(64)), 0));
    }

    // ---- contenido ----
    private boolean hayVod(List<Datos.Canal> l) { for (Datos.Canal c : l) if (c.vod()) return true; return false; }

    private boolean hayPod(List<Datos.Canal> l) { for (Datos.Canal c : l) if (c.podcast()) return true; return false; }

    /** Podcasts: lo que se dejo a medias, lo guardado y las filas que arma el nucleo. */
    private void filasPodcasts() {
        Fila r = new Fila(); r.titulo = ESCUCHAR; r.cuadro = true; r.modo = Ui.AVANCE;
        for (Podcasts.Reciente x : mem.recientes()) if (!mem.oido(x.cap.i)) r.items.add(x.pod);
        if (!r.items.isEmpty()) filas.add(r);
        Fila g = new Fila(); g.titulo = MI_LISTA; g.cuadro = true; g.fuente = misPodcasts(); g.items = g.fuente; if (!g.items.isEmpty()) filas.add(g);
        List<Podcasts.Fila> orden = new ArrayList<>(Podcasts.filas); final boolean noche = Podcasts.esNoche(); Collections.sort(orden, (a, b) -> noche ? (b.noche ? 1 : 0) - (a.noche ? 1 : 0) : 0);
        for (Podcasts.Fila p : orden) { Fila f = new Fila(); f.titulo = p.titulo; f.cuadro = true; f.porNota = p.puesto; f.fuente = p.items; f.items = p.items.subList(0, Math.min(p.puesto ? 10 : 20, p.items.size())); filas.add(f); }
        if (Podcasts.filas.isEmpty()) avisar("Descargando los podcasts…");
    }

    private List<Datos.Canal> misPodcasts() { Set<Integer> fs = local.favoritos(); List<Datos.Canal> l = new ArrayList<>(); for (Datos.Canal c : Podcasts.todos) if (fs.contains(c.i)) l.add(c); return l; }

    /** Una tarjeta por serie; peliculas y series, de la mas nueva a la mas vieja (los sin año, al final). */
    private List<Datos.Canal> colapsar(List<Datos.Canal> l, int max) {
        List<Datos.Canal> r = new ArrayList<>();
        Set<String> vistas = new HashSet<>();
        for (Datos.Canal c : l) {
            if (c.serie != null && !vistas.add(c.serie)) continue;
            r.add(c);
            if (r.size() >= max) break;
        }
        if (!r.isEmpty() && r.get(0).vod()) Collections.sort(r, (a, b) -> b.estreno() - a.estreno());
        return r;
    }

    /** s = -1: todo lo de la categoria. Primero lo que tiene portada. */
    private List<Datos.Canal> deCategoria(String nombre, int s) {
        int k = datos.cats.indexOf(nombre);
        List<Datos.Canal> con = new ArrayList<>(), sin = new ArrayList<>();
        if (k < 0) return con;
        for (Datos.Canal c : datos.canales) {
            if (c.k != k || s == VIVO && c.vod() || s == PELIS && !esPeli(c) || s == SERIES && c.serie == null) continue;
            (Ui.conPortada(c.l) ? con : sin).add(c);
        }
        con.addAll(sin);
        return con;
    }

    /** Peliculas o series con nota 7 o mas y muchos votos, de mayor a menor y sin repetir titulo. */
    private List<Datos.Canal> mejores(int s) {
        List<Datos.Canal> l = new ArrayList<>(), r = new ArrayList<>(); Set<String> ya = new HashSet<>();
        for (Datos.Canal c : datos.canales) if (c.nota >= 70 && c.muyVotada && (s == PELIS ? esPeli(c) : c.serie != null)) l.add(c);
        // a igual nota, primero la copia que trae cartel
        Collections.sort(l, (a, b) -> b.nota != a.nota ? b.nota - a.nota : (Ui.conPortada(b.l) ? 1 : 0) - (Ui.conPortada(a.l) ? 1 : 0));
        for (Datos.Canal c : l) if (ya.add(Datos.simple(c.nombre())) && r.size() < 200) r.add(c);
        return r;
    }

    /** Primero las que sigues (vistas o en Mi lista) que sumaron capitulos; el resto en el orden del nucleo. */
    private List<Datos.Canal> novedades() {
        Set<String> mias = new HashSet<>(); for (int id : local.vistos()) { Datos.Canal c = datos.porId(id); if (c != null && c.serie != null) mias.add(c.serie); }
        for (Datos.Canal c : miLista(false)) if (c.serie != null) mias.add(c.serie);
        List<Datos.Canal> a = new ArrayList<>(), b = new ArrayList<>(); for (Datos.Canal c : datos.novedades) (c.sumo && mias.contains(c.serie) ? a : b).add(c);
        a.addAll(b); return a;
    }

    private List<Datos.Canal> miLista(boolean soloCanales) {
        Set<Integer> fs = local.favoritos(); List<Datos.Canal> l = new ArrayList<>();
        for (Datos.Canal c : datos.todos) if (fs.contains(c.i) && !(soloCanales && c.vod())) l.add(c);
        return l;
    }

    private void armarFilas(int s, boolean arriba) {
        filas.clear();
        if (s == PODCASTS) { filasPodcasts(); destacados.clear(); filasAdapter.notifyDataSetChanged(); if (arriba) lista.scrollToPosition(0); construirChips(); return; }
        if (s == INICIO) {
            Fila rec = new Fila(); rec.titulo = CONTINUAR; rec.poster = true; rec.modo = Ui.AVANCE;
            Set<String> ya = new HashSet<>(); // solo peliculas y series, una tarjeta por serie, lo ultimo visto primero
            for (int id : local.vistos()) { Datos.Canal c = datos.porId(id); if (c != null && c.vod() && (c.serie == null || ya.add(c.serie)) && rec.items.size() < 20) rec.items.add(c); }
            if (!rec.items.isEmpty()) filas.add(rec);
            Fila fav = new Fila(); fav.titulo = MI_LISTA; fav.fuente = miLista(false); fav.items = colapsar(fav.fuente, 30); fav.poster = hayVod(fav.items);
            if (!fav.items.isEmpty()) filas.add(fav);
            if (Podcasts.esNoche()) { Fila d = new Fila(); d.titulo = DORMIR; d.cuadro = true; d.fuente = Podcasts.deNoche(); d.items = d.fuente.subList(0, Math.min(20, d.fuente.size())); if (!d.items.isEmpty()) filas.add(d); }
        }
        List<String> nombres = new ArrayList<>();
        if (s == PELIS || s == SERIES) nombres.addAll(datos.cats);
        else { nombres.addAll(Arrays.asList(ORDEN_FILAS)); if (s == VIVO) for (String n : datos.cats) if (!nombres.contains(n)) nombres.add(n); }
        for (String nombre : nombres) {
            Fila f = new Fila(); f.titulo = nombre; f.fuente = deCategoria(nombre, s == INICIO ? -1 : s); f.items = colapsar(f.fuente, 24); f.poster = hayVod(f.items);
            if (!f.items.isEmpty()) filas.add(f);
        }
        if (s == PELIS || s == SERIES) {
            Collections.sort(filas, (a, b) -> a.titulo.equals(b.titulo) ? 0 : a.titulo.equals("Estrenos") ? -1 : b.titulo.equals("Estrenos") ? 1 : b.items.size() - a.items.size());
            Fila m = new Fila(); m.titulo = MEJORES; m.porNota = true; m.poster = true; m.fuente = mejores(s);
            m.items = new ArrayList<>(m.fuente.subList(0, Math.min(10, m.fuente.size())));
            if (m.items.size() >= 4) filas.add(!filas.isEmpty() && filas.get(0).titulo.equals("Estrenos") ? 1 : 0, m); // despues de Estrenos
            if (s == SERIES) { Fila v = new Fila(); v.titulo = NOVEDADES; v.poster = true; v.modo = Ui.NOVEDAD; v.fuente = novedades(); v.items = new ArrayList<>(v.fuente.subList(0, Math.min(20, v.fuente.size()))); if (v.items.size() >= 3) filas.add(0, v); }
        }
        if (vivoEnLista()) { // En vivo en el celular: directo a la lista de canales de una categoria
            destacados.clear();
            Fila fav = new Fila(); fav.titulo = MI_LISTA; fav.fuente = miLista(true);
            if (!fav.fuente.isEmpty()) filas.add(0, fav);
            for (Fila f : filas) if (f.titulo.equals(catVivo)) { verTodo(f); return; }
            if (!filas.isEmpty()) { verTodo(filas.get(0)); return; }
        }
        elegirDestacados(ancho ? s != VIVO : s == INICIO);
        filasAdapter.notifyDataSetChanged();
        if (arriba) lista.scrollToPosition(0);
        construirChips();
    }

    /** Hasta 6 peliculas o series con cartel real (maximo 2 por fila, para variar). Las que traen imagen horizontal van primero. */
    private void elegirDestacados(boolean lleva) {
        destacados.clear();
        if (!lleva) return;
        Set<String> vistos = new HashSet<>();
        for (int vuelta = 0; vuelta < 2; vuelta++) for (Fila f : filas) {
            if (f.titulo.equals(CONTINUAR) || f.titulo.equals(MI_LISTA)) continue;
            int deFila = 0;
            for (Datos.Canal c : f.items) if (c != null && c.vod() && Ui.esCartel(c.l) && (vuelta == 1 || c.b != null) && deFila < 2 && destacados.size() < 6 && vistos.add(c.nombre())) { destacados.add(c); deFila++; }
        }
    }

    private void mostrarMiLista() {
        resultados.clear(); resultados.addAll(colapsar(miLista(false), 5000)); resultados.addAll(misPodcasts());
        pintarGrilla("Aquí va lo que guardes.\nAbre un título y toca Mi lista, o mantén pulsada su portada.");
    }

    private void mostrarBusqueda() {
        resultados.clear();
        if (texto.length() < 2) { resultados.addAll(mejores(PELIS)); if (resultados.size() > 30) resultados.subList(30, resultados.size()).clear(); avisar(resultados.isEmpty() ? null : "Mejor calificadas"); }
        else {
            List<Datos.Canal> empieza = new ArrayList<>(), tiene = new ArrayList<>();
            for (Datos.Canal c : datos.canales) { String n = Datos.simple(c.nombre()); if (n.startsWith(texto)) empieza.add(c); else if (n.contains(texto)) tiene.add(c); }
            resultados.addAll(colapsar(empieza, 300)); resultados.addAll(colapsar(tiene, 300)); avisar(null);
            for (Datos.Canal c : Podcasts.todos) if (Datos.simple(c.t + " " + c.p).contains(texto)) resultados.add(c);
        }
        pintarGrilla("No encontramos «" + buscar.getText().toString().trim() + "».\nPrueba con otra palabra del título.");
    }

    private void abrir(Datos.Canal c) {
        if (c == null) return;
        if (c.podcast()) { startActivity(new Intent(this, PodcastActivity.class).putExtra("i", c.i)); return; }
        if (c.vod() || Ui.celular(this)) { startActivity(new Intent(this, DetalleActivity.class).putExtra("i", c.i)); return; }
        local.verReciente(c);
        startActivity(PlayerActivity.abrir(this, c));
    }

    /** "Ver" de la portada: en TV va directo al video; en celular el video suena arriba de su ficha. */
    private void reproducir(Datos.Canal c) {
        if (Ui.celular(this)) { abrir(c); return; }
        Datos.Canal v = c.serie != null ? local.sigue(datos.episodios(c.serie)) : c;
        local.verReciente(v); startActivity(PlayerActivity.abrir(this, v));
    }

    /** "Seguir escuchando": suena de inmediato, con el resto de los capitulos en cola apenas llegan. */
    private void seguirEscuchando(Datos.Canal p) {
        final Podcasts.Reciente r = mem.recienteDe(p.i); if (r == null) { abrir(p); return; }
        AudioServicio.tocar(this, r.pod, Collections.singletonList(r.cap), 0); startActivity(new Intent(this, AudioActivity.class));
        Podcasts.caps(this, r.pod, (l, e) -> AudioServicio.cola(r.pod.i, l));
    }

    private void alternarFavorito(Datos.Canal c) {
        boolean fav = local.alternarFavorito(c.i);
        Toast.makeText(this, fav ? "Agregado a Mi lista" : "Quitado de Mi lista", Toast.LENGTH_SHORT).show();
        refrescar();
    }

    private void llenar(Ui.Tarjeta t, final Datos.Canal c) {
        Ui.llenar(t, c, local);
        t.raiz.setOnClickListener(c == null ? null : x -> abrir(c));
        t.raiz.setOnLongClickListener(c == null ? null : x -> { alternarFavorito(c); return true; });
    }

    // ---- portada destacada ----
    private int heroPos() {
        if (heroRv == null || !(heroRv.getLayoutManager() instanceof LinearLayoutManager)) return 0;
        return Math.max(0, ((LinearLayoutManager) heroRv.getLayoutManager()).findFirstCompletelyVisibleItemPosition());
    }

    private void puntos() {
        if (heroPts == null) return;
        int n = destacados.size() < 2 ? 0 : destacados.size(), p = heroPos();
        if (heroPts.getChildCount() != n) { heroPts.removeAllViews(); for (int i = 0; i < n; i++) heroPts.addView(new View(this)); }
        for (int i = 0; i < n; i++) {
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(i == p ? 18 : 6), dp(6)); lp.setMargins(dp(3), 0, dp(3), 0);
            heroPts.getChildAt(i).setLayoutParams(lp); heroPts.getChildAt(i).setBackground(Ui.forma(this, i == p ? Ui.ACENTO : 0xFF3A4A68, 3));
        }
    }
    private void programarGiro() { ui.removeCallbacks(girar); if (destacados.size() > 1) ui.postDelayed(girar, 7000); }

    private int altoHero() { int h = getResources().getConfiguration().screenHeightDp; return dp(ancho ? 300 : Math.max(260, Math.min(440, h * 0.55f))); }

    private class HeroAdapter extends RecyclerView.Adapter<RecyclerView.ViewHolder> {
        @Override public int getItemCount() { return destacados.size(); }
        @Override public RecyclerView.ViewHolder onCreateViewHolder(ViewGroup p, int t) {
            FrameLayout h = new FrameLayout(MainActivity.this); h.setLayoutParams(new RecyclerView.LayoutParams(M, M));
            Ui.Fondo fondo = new Ui.Fondo(MainActivity.this, ancho); h.addView(fondo, new FrameLayout.LayoutParams(M, M));
            LinearLayout col = new LinearLayout(MainActivity.this); col.setOrientation(LinearLayout.VERTICAL);
            TextView tit = Ui.texto(MainActivity.this, "", Ui.PORTADA, Ui.TEXTO, true); tit.setMaxLines(2); tit.setEllipsize(android.text.TextUtils.TruncateAt.END);
            TextView dat = Ui.linea(Ui.texto(MainActivity.this, "", Ui.DATO, Ui.LECTURA, false)); dat.setPadding(0, dp(8), 0, 0);
            LinearLayout bs = new LinearLayout(MainActivity.this); bs.setPadding(0, dp(16), 0, 0); bs.setClipChildren(false); bs.setClipToPadding(false);
            TextView ver = Ui.boton(MainActivity.this, "Ver", R.drawable.ic_play, true), mia = Ui.boton(MainActivity.this, MI_LISTA, R.drawable.ic_agregar, false);
            LinearLayout.LayoutParams a = ancho ? new LinearLayout.LayoutParams(W, W) : new LinearLayout.LayoutParams(0, W, 1), b = ancho ? new LinearLayout.LayoutParams(W, W) : new LinearLayout.LayoutParams(0, W, 1); b.leftMargin = dp(8);
            if (!ancho) { ver.setPadding(0, 0, 0, 0); mia.setPadding(0, 0, 0, 0); ver = Ui.alCentro(ver); mia = Ui.alCentro(mia); } else Ui.soloIcono(mia);
            bs.addView(ver, a); bs.addView(mia, b);
            col.addView(tit, new LinearLayout.LayoutParams(M, W)); col.addView(dat, new LinearLayout.LayoutParams(M, W)); col.addView(bs, new LinearLayout.LayoutParams(M, W));
            FrameLayout.LayoutParams cp = new FrameLayout.LayoutParams(ancho ? dp(430) : M, W, ancho ? Gravity.START | Gravity.CENTER_VERTICAL : Gravity.BOTTOM);
            cp.setMargins(dp(Ui.MARGEN), 0, dp(Ui.MARGEN), ancho ? 0 : dp(8)); h.addView(col, cp); col.setClipChildren(false);
            if (!ancho) { tit.setGravity(Gravity.CENTER); dat.setGravity(Gravity.CENTER); }
            h.setTag(new View[]{fondo, tit, dat, ver, mia});
            return new RecyclerView.ViewHolder(h) { };
        }
        @Override public void onBindViewHolder(RecyclerView.ViewHolder h, int pos) {
            final Datos.Canal c = destacados.get(pos); View[] v = (View[]) h.itemView.getTag();
            ((Ui.Fondo) v[0]).poner(c);
            ((TextView) v[1]).setText(c.nombre());
            ((TextView) v[2]).setText(Ui.datos(c, c.estreno() > 0 ? String.valueOf(c.estreno()) : null, datos.genero(c)));
            v[3].setOnClickListener(x -> reproducir(c));
            if (!ancho) h.itemView.setOnClickListener(x -> abrir(c));
            final TextView mia = (TextView) v[4]; Ui.ponerIcono(mia, local.esFavorito(c.i) ? R.drawable.ic_listo : R.drawable.ic_agregar);
            mia.setOnClickListener(x -> { boolean f = local.alternarFavorito(c.i); Ui.ponerIcono(mia, f ? R.drawable.ic_listo : R.drawable.ic_agregar); Toast.makeText(MainActivity.this, f ? "Agregado a Mi lista" : "Quitado de Mi lista", Toast.LENGTH_SHORT).show(); });
        }
    }

    // ---- filas ----
    private class FilasAdapter extends RecyclerView.Adapter<RecyclerView.ViewHolder> {
        private int extra() { return destacados.isEmpty() ? 0 : 1; }
        @Override public int getItemCount() { return filas.size() + extra(); }
        @Override public int getItemViewType(int pos) { return pos < extra() ? 0 : 1; }
        @Override public RecyclerView.ViewHolder onCreateViewHolder(ViewGroup p, int tipo) {
            LinearLayout f = new LinearLayout(MainActivity.this); f.setOrientation(LinearLayout.VERTICAL); f.setClipChildren(false); f.setClipToPadding(false);
            f.setLayoutParams(new RecyclerView.LayoutParams(M, W));
            RecyclerView r = new RecyclerView(MainActivity.this); r.setLayoutManager(new LinearLayoutManager(MainActivity.this, LinearLayoutManager.HORIZONTAL, false));
            if (tipo == 0) {
                new PagerSnapHelper().attachToRecyclerView(r);
                r.addOnScrollListener(new RecyclerView.OnScrollListener() {
                    @Override public void onScrollStateChanged(RecyclerView rv, int st) {
                        if (st == RecyclerView.SCROLL_STATE_DRAGGING) ui.removeCallbacks(girar);
                        else if (st == RecyclerView.SCROLL_STATE_IDLE) { puntos(); programarGiro(); }
                    }
                });
                f.addView(r, new LinearLayout.LayoutParams(M, altoHero()));
                LinearLayout pts = new LinearLayout(MainActivity.this); pts.setGravity(ancho ? Gravity.START : Gravity.CENTER); pts.setPadding(dp(ancho ? Ui.MARGEN - 3 : 0), dp(ancho ? 0 : 8), 0, 0);
                f.addView(pts, new LinearLayout.LayoutParams(M, dp(ancho ? 6 : 14)));
                return new RecyclerView.ViewHolder(f) { };
            }
            LinearLayout cabF = new LinearLayout(MainActivity.this); cabF.setGravity(Gravity.CENTER_VERTICAL); cabF.setPadding(dp(Ui.MARGEN), dp(16), dp(8), dp(4));
            cabF.addView(Ui.seccion(MainActivity.this, ""), new LinearLayout.LayoutParams(0, W, 1));
            TextView vt = Ui.texto(MainActivity.this, "Ver todo", Ui.DATO, Ui.SUAVE, false); vt.setPadding(dp(8), dp(8), dp(8), dp(8)); vt.setFocusable(true); vt.setClickable(true); vt.setBackground(Ui.tocable(MainActivity.this, 0, Ui.RADIO));
            cabF.addView(vt); f.addView(cabF);
            r.setClipChildren(false); r.setClipToPadding(false); r.setPadding(dp(Ui.MARGEN), dp(ancho ? 8 : 0), dp(8), dp(ancho ? 8 : 0)); r.setItemViewCacheSize(4); r.setRecycledViewPool(pozo);
            r.addOnScrollListener(new RecyclerView.OnScrollListener() {
                @Override public void onScrollStateChanged(RecyclerView rv, int st) { if (st == RecyclerView.SCROLL_STATE_IDLE && rv.getTag() != null && rv.getLayoutManager() != null) posiciones.put((String) rv.getTag(), rv.getLayoutManager().onSaveInstanceState()); }
            });
            f.addView(r, new LinearLayout.LayoutParams(M, W));
            return new RecyclerView.ViewHolder(f) { };
        }
        @Override public void onBindViewHolder(RecyclerView.ViewHolder h, int pos) {
            LinearLayout f = (LinearLayout) h.itemView;
            if (pos < extra()) {
                heroRv = (RecyclerView) f.getChildAt(0); heroPts = (LinearLayout) f.getChildAt(1);
                heroRv.getLayoutParams().height = altoHero(); heroRv.requestLayout();
                int antes = heroPos();
                if (heroRv.getAdapter() == null) heroRv.setAdapter(new HeroAdapter()); else heroRv.getAdapter().notifyDataSetChanged();
                heroRv.scrollToPosition(Math.min(antes, destacados.size() - 1)); heroRv.post(MainActivity.this::puntos); programarGiro();
                return;
            }
            final Fila fila = filas.get(pos - extra());
            LinearLayout cabF = (LinearLayout) f.getChildAt(0);
            ((TextView) cabF.getChildAt(0)).setText(fila.titulo);
            View vt = cabF.getChildAt(1);
            vt.setVisibility(fila.fuente != null && fila.fuente.size() > 3 ? View.VISIBLE : View.INVISIBLE);
            vt.setContentDescription("Ver todo, " + fila.titulo); vt.setOnClickListener(x -> verTodo(fila));
            RecyclerView r = (RecyclerView) f.getChildAt(1);
            r.setTag(null); r.setAdapter(new TarjetasAdapter(fila));
            String clave = seccion + fila.titulo; Parcelable donde = fila.titulo.equals(CONTINUAR) ? null : posiciones.get(clave);
            if (donde != null) r.getLayoutManager().onRestoreInstanceState(donde); else r.scrollToPosition(0);
            r.setTag(clave);
        }
    }

    private class TarjetasAdapter extends RecyclerView.Adapter<RecyclerView.ViewHolder> {
        private final Fila fila;
        TarjetasAdapter(Fila f) { fila = f; }
        @Override public int getItemCount() { return fila.items.size(); }
        @Override public int getItemViewType(int pos) { return fila.cuadro ? fila.porNota ? 5 : fila.modo == Ui.AVANCE ? 6 : 4 : fila.porNota ? 3 : !fila.poster ? 0 : fila.modo == Ui.NOVEDAD ? 7 : fila.modo == Ui.AVANCE ? 2 : 1; }
        @Override public RecyclerView.ViewHolder onCreateViewHolder(ViewGroup p, int t) {
            boolean cuadro = t >= 4 && t < 7; int an = cuadro ? Ui.ANCHO_PODCAST : t != 0 ? Ui.ANCHO_CARTEL : Ui.ANCHO_CANAL;
            Ui.Tarjeta tj = cuadro ? Ui.tarjeta(MainActivity.this, 1f, an, t == 6 ? Ui.AVANCE : t == 5 ? Ui.SOLO : Ui.NOMBRE) : Ui.tarjeta(MainActivity.this, t != 0, an, t == 2 ? Ui.AVANCE : t == 7 ? Ui.NOVEDAD : Ui.SOLO);
            if (t != 3 && t != 5) { ((RecyclerView.LayoutParams) tj.raiz.getLayoutParams()).setMargins(0, 0, dp(8), 0); return new RecyclerView.ViewHolder(tj.raiz) { }; }
            // Ranking: el numero asoma por la izquierda del cartel.
            FrameLayout c = new FrameLayout(MainActivity.this); c.setClipChildren(false); RecyclerView.LayoutParams lp = new RecyclerView.LayoutParams(W, W); lp.rightMargin = dp(8); c.setLayoutParams(lp);
            int alto = Math.round(dp(an) * (cuadro ? 1f : 1.5f));
            c.addView(new Ui.Puesto(MainActivity.this), new FrameLayout.LayoutParams(0, alto)); c.addView(tj.raiz, new FrameLayout.LayoutParams(dp(an), W));
            return new RecyclerView.ViewHolder(c) { };
        }
        @Override public void onBindViewHolder(RecyclerView.ViewHolder h, int pos) {
            final Datos.Canal it = fila.items.get(pos); int vt = h.getItemViewType();
            if (vt != 3 && vt != 5) { llenar((Ui.Tarjeta) h.itemView.getTag(), it); if (vt == 6) h.itemView.setOnClickListener(x -> seguirEscuchando(it)); return; }
            FrameLayout c = (FrameLayout) h.itemView; Ui.Puesto n = (Ui.Puesto) c.getChildAt(0); View tj = c.getChildAt(1);
            n.poner(pos + 1); n.getLayoutParams().width = n.asoma() + dp(40); ((FrameLayout.LayoutParams) tj.getLayoutParams()).leftMargin = n.asoma(); c.requestLayout();
            llenar((Ui.Tarjeta) tj.getTag(), fila.items.get(pos));
        }
    }

    // ---- cuadricula: categoria completa, Mi lista y busqueda ----
    private class GrillaAdapter extends RecyclerView.Adapter<RecyclerView.ViewHolder> {
        @Override public int getItemCount() { return resultados.size(); }
        @Override public int getItemViewType(int pos) { return resultados.get(pos).podcast() ? 3 : enLista() ? 2 : grillaPoster ? 1 : 0; }
        @Override public RecyclerView.ViewHolder onCreateViewHolder(ViewGroup p, int t) {
            if (t == 2) return new RecyclerView.ViewHolder(Ui.filaCanal(MainActivity.this).raiz) { };
            Ui.Tarjeta tj = t == 3 ? Ui.tarjeta(MainActivity.this, 1f, 0, Ui.NOMBRE) : Ui.tarjeta(MainActivity.this, t == 1, 0, Ui.NOMBRE);
            ((RecyclerView.LayoutParams) tj.raiz.getLayoutParams()).setMargins(dp(4), dp(4), dp(4), dp(12));
            return new RecyclerView.ViewHolder(tj.raiz) { };
        }
        @Override public void onBindViewHolder(RecyclerView.ViewHolder h, int pos) {
            final Datos.Canal c = resultados.get(pos);
            if (!(h.itemView.getTag() instanceof Ui.FilaCanal)) { llenar((Ui.Tarjeta) h.itemView.getTag(), c); return; }
            Ui.llenarFila((Ui.FilaCanal) h.itemView.getTag(), c, local.esFavorito(c.i), false, c.p);
            h.itemView.setOnClickListener(x -> abrir(c));
            h.itemView.setOnLongClickListener(x -> { alternarFavorito(c); return true; });
        }
    }
}
