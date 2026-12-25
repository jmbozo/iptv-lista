package cl.juan.iptv.claude;

import android.app.Activity;
import android.content.Intent;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.Editable;
import android.text.TextWatcher;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.recyclerview.widget.GridLayoutManager;
import androidx.recyclerview.widget.PagerSnapHelper;
import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.RecyclerView;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Pantalla principal para TV y celular: menú lateral (barra inferior en pantallas angostas), destacado, filas con portadas,
 * búsqueda y favoritos. Todo sale del catálogo corto que publica el núcleo.
 */
public class MainActivity extends Activity {
    static final int INICIO = 0, VIVO = 1, PELIS = 2, SERIES = 3, FAVS = 4, BUSCAR = 5;
    static final String[] MENU_CORTO = {"Inicio", "Vivo", "Pelis", "Series", "Favs", "Buscar"}; // barra inferior de celular: una palabra corta por boton
    static final String[] MENU_BARRA = {"Inicio", "En vivo", "Películas", "Series", "Mi lista"}; // barra inferior del celular (la busqueda va arriba)
    static final int[] ICONOS = {R.drawable.ic_inicio, R.drawable.ic_vivo, R.drawable.ic_pelis, R.drawable.ic_series, R.drawable.ic_lista};
    static final String[] MENU = {"Inicio", "En vivo", "Películas", "Series", "★ Favoritos", "Buscar"};
    static final String[] ORDEN_FILAS = {"Estrenos", "Chile", "Noticias", "Deportes", "Cine y series", "Infantil", "Música", "Documentales y cultura", "Novelas", "Cocina y estilo", "Religión", "Variedades", "Internacional"};
    static final Set<String> PELI_CATS = new HashSet<>(Arrays.asList("Estrenos", "Más películas", "Comedia", "Drama", "Romance", "Terror", "Acción y aventura", "Ciencia ficción y fantasía", "Suspenso y policial", "Animación e infantil", "Años 2000", "Años 2010", "Años 2020", "Clásicos"));

    private Datos datos;
    private Local local;
    private final ExecutorService hilo = Executors.newSingleThreadExecutor();
    private final Handler ui = new Handler(Looper.getMainLooper());
    private RecyclerView lista, grilla;
    private TextView estado;
    private EditText buscar;
    private LinearLayout menu;
    private FilasAdapter filasAdapter;
    private GrillaAdapter grillaAdapter;
    private int seccion = INICIO;
    private String texto = "";
    private boolean ancho;
    private final List<Fila> filas = new ArrayList<>();
    private final List<Datos.Canal> resultados = new ArrayList<>();
    private Datos.Canal destacado;
    private final List<Datos.Canal> destacados = new ArrayList<>(); // carrusel: hasta 6, cambian solos cada 6 s o al deslizar
    private RecyclerView heroRv;
    private TextView heroPts;
    private final Runnable girar = () -> {
        if (heroRv == null || destacados.size() < 2 || !heroRv.isShown()) { programarGiro(); return; }
        int p = (heroPos() + 1) % destacados.size();
        if (p == 0) { heroRv.scrollToPosition(0); puntos(); programarGiro(); } else heroRv.smoothScrollToPosition(p); // al quedar quieto, el oyente de scroll reprograma
    };
    private String vistaTodo;            // titulo de la categoria abierta en cuadricula ("Ver todo"); null = filas
    private LinearLayout chips;
    private android.widget.HorizontalScrollView chipsScroll;
    private boolean grillaPoster = true; // toda la cuadricula con la misma medida

    static final class Fila { String titulo; boolean poster, porNota; List<Datos.Canal> fuente; List<Datos.Canal> items = new ArrayList<>(); }

    private int dp(float v) { return Ui.dp(this, v); }

    // ---- clasificación (la misma lógica de categorías del servidor) ----
    private boolean esPeli(Datos.Canal c) {
        return "p".equals(c.tp);
    }
    private boolean esVod(Datos.Canal c) { return c.serie != null || "p".equals(c.tp) || "s".equals(c.tp); }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        final long t0 = android.os.SystemClock.elapsedRealtime();
        datos = new Datos(this);
        local = new Local(this);
        ancho = getResources().getConfiguration().screenWidthDp >= 840;

        LinearLayout raiz = new LinearLayout(this);
        raiz.setOrientation(ancho ? LinearLayout.HORIZONTAL : LinearLayout.VERTICAL);
        raiz.setBackgroundColor(Ui.FONDO);

        menu = new LinearLayout(this);
        menu.setOrientation(ancho ? LinearLayout.VERTICAL : LinearLayout.HORIZONTAL);
        menu.setBackgroundColor(Ui.LATERAL);
        menu.setPadding(dp(10), dp(ancho ? 18 : 2), dp(10), dp(ancho ? 18 : 2));
        if (ancho) {
            TextView logo = new TextView(this);
            logo.setText("IPTV"); logo.setTextColor(Ui.ACENTO); logo.setTextSize(24); logo.setTypeface(null, android.graphics.Typeface.BOLD);
            logo.setPadding(dp(10), 0, 0, dp(14));
            menu.addView(logo);
        }
        for (int i = 0; i < MENU.length; i++) {
            if (!ancho && i == BUSCAR) continue; // en celular la busqueda es la lupa de arriba
            final int s = i;
            TextView t = new TextView(this);
            t.setText(ancho ? MENU[i] : MENU_BARRA[i]); t.setTextColor(Ui.TEXTO); t.setTextSize(ancho ? 17 : 11); t.setGravity(ancho ? Gravity.CENTER_VERTICAL : Gravity.CENTER);
            t.setSingleLine(true); t.setPadding(dp(ancho ? 14 : 2), dp(ancho ? 10 : 4), dp(ancho ? 14 : 2), dp(ancho ? 10 : 4)); t.setFocusable(true); t.setClickable(true);
            if (!ancho) { t.setCompoundDrawablesWithIntrinsicBounds(0, ICONOS[i], 0, 0); t.setCompoundDrawablePadding(dp(2)); }
            t.setTag(i);
            t.setOnClickListener(v -> elegir(s));
            LinearLayout.LayoutParams lp = ancho ? new LinearLayout.LayoutParams(dp(170), dp(46)) : new LinearLayout.LayoutParams(0, dp(52), 1);
            lp.setMargins(0, dp(2), 0, dp(2));
            menu.addView(t, lp);
        }

        LinearLayout contenido = new LinearLayout(this);
        contenido.setOrientation(LinearLayout.VERTICAL);
        contenido.setPadding(dp(ancho ? 16 : 12), dp(10), dp(ancho ? 8 : 12), 0);
        if (!ancho) {
            // Cabecera del celular: nombre y lupa de busqueda.
            LinearLayout cab = new LinearLayout(this); cab.setGravity(Gravity.CENTER_VERTICAL);
            TextView marca = new TextView(this); marca.setText("◉  IPTV"); marca.setTextColor(Ui.ACENTO); marca.setTextSize(20); marca.setTypeface(null, android.graphics.Typeface.BOLD);
            cab.addView(marca, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
            ImageView lupa = new ImageView(this); lupa.setImageResource(R.drawable.ic_buscar); lupa.setColorFilter(Ui.TEXTO); lupa.setPadding(dp(10), dp(10), dp(10), dp(10));
            lupa.setFocusable(true); lupa.setClickable(true); lupa.setOnClickListener(v -> { elegir(BUSCAR); buscar.requestFocus(); });
            cab.addView(lupa, new LinearLayout.LayoutParams(dp(44), dp(44)));
            contenido.addView(cab);
        }
        chipsScroll = new android.widget.HorizontalScrollView(this); chipsScroll.setHorizontalScrollBarEnabled(false); chipsScroll.setVisibility(View.GONE);
        chips = new LinearLayout(this); chipsScroll.addView(chips);
        contenido.addView(chipsScroll, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        buscar = new EditText(this);
        buscar.setHint("Buscar canal, película o serie"); buscar.setHintTextColor(Ui.SUAVE); buscar.setTextColor(Ui.TEXTO);
        buscar.setSingleLine(true); buscar.setTextSize(16);
        buscar.setBackground(Ui.fondo(this, false, 10)); buscar.setPadding(dp(14), dp(8), dp(14), dp(8));
        buscar.setVisibility(View.GONE);
        buscar.addTextChangedListener(new TextWatcher() {
            public void beforeTextChanged(CharSequence s, int a, int c, int d) { }
            public void onTextChanged(CharSequence s, int a, int c, int d) { }
            public void afterTextChanged(Editable e) { texto = e.toString().trim().toLowerCase(Locale.ROOT); if (seccion == BUSCAR) mostrarBusqueda(); }
        });
        contenido.addView(buscar);
        estado = new TextView(this);
        estado.setTextColor(Ui.SUAVE); estado.setTextSize(12); estado.setPadding(0, dp(4), 0, dp(2));
        contenido.addView(estado);

        lista = new RecyclerView(this);
        lista.setLayoutManager(new LinearLayoutManager(this));
        lista.setClipChildren(false); lista.setClipToPadding(false);
        filasAdapter = new FilasAdapter();
        lista.setAdapter(filasAdapter);
        contenido.addView(lista, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));

        final int sw = getResources().getConfiguration().screenWidthDp;
        int cols = columnas(sw);
        grilla = new RecyclerView(this);
        grilla.setLayoutManager(new GridLayoutManager(this, cols));
        grilla.setClipChildren(false); grilla.setClipToPadding(false);
        grillaAdapter = new GrillaAdapter();
        grillaAdapter.registerAdapterDataObserver(new RecyclerView.AdapterDataObserver() { @Override public void onChanged() { grillaPoster = hayVod(resultados); ajustarColumnas(); } });
        grilla.setAdapter(grillaAdapter);
        contenido.addView(grilla, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));

        if (ancho) { raiz.addView(menu, new LinearLayout.LayoutParams(dp(190), ViewGroup.LayoutParams.MATCH_PARENT)); raiz.addView(contenido, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1)); }
        else { raiz.addView(contenido, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1)); raiz.addView(menu, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(60))); }
        setContentView(raiz);

        // Abre al instante con lo guardado; mientras no hay nada muestra la forma de la pantalla (esqueleto).
        boolean hay = datos.cargarLocal();
        local.migrar(datos, hay);
        if (hay) { estado.setText(datos.canales.size() + " canales"); }
        else { estado.setText("Descargando catálogo…"); esqueleto(); }
        elegir(INICIO);
        // Mide la apertura (de onCreate a la primera pantalla con canales) y la reporta; es una de las 4 metricas del nucleo.
        getWindow().getDecorView().post(() -> {
            if (!datos.canales.isEmpty()) Reporte.de(this, datos).add(datos.canales.get(0).u, "abre", null, android.os.SystemClock.elapsedRealtime() - t0);
        });
        sincronizar();
    }

    @Override protected void onResume() { super.onResume(); if (!datos.canales.isEmpty()) refrescar(); programarGiro(); Guia.cargar(this, () -> { if (enLista()) grillaAdapter.notifyDataSetChanged(); }); }

    private String catVivo = "Chile"; // categoria de En vivo que se estaba mirando

    /** Celular con solo canales a la vista: se muestran en lista con lo que dan ahora, no en tarjetas. */
    private boolean enLista() { return !ancho && Ui.celular(this) && !resultados.isEmpty() && !hayVod(resultados); }

    private void ajustarColumnas() { ((GridLayoutManager) grilla.getLayoutManager()).setSpanCount(enLista() ? 1 : columnas(getResources().getConfiguration().screenWidthDp)); }
    @Override protected void onPause() { super.onPause(); ui.removeCallbacks(girar); }

    /** Tres columnas en el celular; en pantallas anchas, las que quepan de unos 132 dp. */
    private int columnas(int sw) { return Math.max(3, (sw - (ancho ? 190 : 0) - 24) / 132); }

    @Override public void onConfigurationChanged(android.content.res.Configuration n) {
        super.onConfigurationChanged(n);
        if (grilla != null) ajustarColumnas();
    }

    private int heroPos() {
        if (heroRv == null || !(heroRv.getLayoutManager() instanceof LinearLayoutManager)) return 0;
        int p = ((LinearLayoutManager) heroRv.getLayoutManager()).findFirstCompletelyVisibleItemPosition();
        return p < 0 ? 0 : p;
    }
    private void puntos() {
        if (heroPts == null) return;
        int n = destacados.size();
        if (n < 2) { heroPts.setText(""); return; }
        StringBuilder sb = new StringBuilder(); int p = heroPos();
        for (int i = 0; i < n; i++) sb.append(i == p ? "●  " : "○  ");
        heroPts.setText(sb.toString().trim());
    }
    private void programarGiro() { ui.removeCallbacks(girar); if (destacados.size() > 1) ui.postDelayed(girar, 6000); }

    /** Redibuja sin sacar al usuario de la categoria abierta en cuadricula. */
    private void refrescar() { if (vistaTodo != null) grillaAdapter.notifyDataSetChanged(); else elegir(seccion); }

    private boolean vivoEnLista() { return seccion == VIVO && !ancho && Ui.celular(this); }

    @Override public void onBackPressed() { if (vistaTodo != null && vivoEnLista()) elegir(INICIO); else if (vistaTodo != null) mostrarLista(); else super.onBackPressed(); }

    private void sincronizar() {
        hilo.execute(() -> {
            final boolean cambio = datos.sincronizar();
            Reporte.de(this, datos).enviarAhora();
            ui.post(() -> {
                if (cambio || filas.isEmpty() && resultados.isEmpty()) refrescar();
                if (vistaTodo == null) estado.setText(datos.canales.isEmpty() ? "Sin catálogo: revisa la conexión" : datos.canales.size() + " canales");
            });
            ui.postDelayed(this::sincronizar, datos.cadaMin() * 60_000L);
        });
    }

    private void esqueleto() {
        filas.clear();
        for (int r = 0; r < 3; r++) { Fila f = new Fila(); f.titulo = ""; for (int k = 0; k < 8; k++) f.items.add(null); filas.add(f); }
        destacado = null;
        filasAdapter.notifyDataSetChanged();
    }

    private void elegir(int s) {
        seccion = s;
        vistaTodo = null; restaurarEstado();
        chipsScroll.setVisibility(!ancho && s <= SERIES ? View.VISIBLE : View.GONE);
        for (int i = 0; i < menu.getChildCount(); i++) {
            View v = menu.getChildAt(i);
            if (v.getTag() == null) continue;
            boolean sel = ((Integer) v.getTag()) == s;
            if (ancho) v.setBackground(Ui.fondo(this, sel, 10));
            else { TextView tv = (TextView) v; tv.setTextColor(sel ? Ui.ACENTO : Ui.SUAVE); android.graphics.drawable.Drawable ic = tv.getCompoundDrawables()[1]; if (ic != null) ic.mutate().setTint(sel ? Ui.ACENTO : Ui.SUAVE); }
        }
        buscar.setVisibility(s == BUSCAR ? View.VISIBLE : View.GONE);
        boolean usaGrilla = s == FAVS || s == BUSCAR;
        lista.setVisibility(usaGrilla ? View.GONE : View.VISIBLE);
        grilla.setVisibility(usaGrilla ? View.VISIBLE : View.GONE);
        if (datos.canales.isEmpty()) return;
        if (s == FAVS) mostrarFavoritos();
        else if (s == BUSCAR) mostrarBusqueda();
        else armarFilas(s);
    }

    private void restaurarEstado() {
        estado.setTextColor(Ui.SUAVE); estado.setTextSize(12); estado.setOnClickListener(null); estado.setClickable(false);
        estado.setText(datos.canales.isEmpty() ? "" : datos.canales.size() + " canales");
    }

    /** Vuelve de la cuadricula de una categoria a las filas. */
    private void mostrarLista() {
        vistaTodo = null; restaurarEstado();
        lista.setVisibility(View.VISIBLE); grilla.setVisibility(View.GONE);
        construirChips();
    }

    /** "Ver todo": toda la categoria en cuadricula, con el titulo como boton para volver. */
    private void verTodo(Fila f) {
        if (f == null || f.fuente == null) return;
        vistaTodo = f.titulo;
        resultados.clear(); resultados.addAll(f.porNota ? f.fuente : colapsar(f.fuente, 3000));
        if (vivoEnLista()) { // primero los que tienen logo y programacion
            List<Datos.Canal> con = new ArrayList<>(), sin = new ArrayList<>();
            for (Datos.Canal c : resultados) (Ui.conPortada(c.l) && Guia.ahora(c) != null ? con : sin).add(c);
            resultados.clear(); resultados.addAll(con); resultados.addAll(sin);
        }
        lista.setVisibility(View.GONE); grilla.setVisibility(View.VISIBLE);
        if (vivoEnLista()) { catVivo = f.titulo; estado.setText(resultados.size() + " canales"); } // las categorias ya estan en las fichas de arriba
        else {
        estado.setText("‹   " + f.titulo + "  ·  " + resultados.size()); estado.setTextColor(Ui.ACENTO); estado.setTextSize(17);
        estado.setClickable(true); estado.setFocusable(true); estado.setOnClickListener(x -> mostrarLista());
        }
        grillaAdapter.notifyDataSetChanged(); grilla.scrollToPosition(0);
        construirChips();
    }

    /** Fichas de filtro: Todos y las categorias de la seccion; tocar una abre su cuadricula. */
    private void construirChips() {
        chips.removeAllViews();
        if (!vivoEnLista()) addChip("Todos", vistaTodo == null, null);
        int n = 0;
        for (final Fila f : filas) {
            if (f.fuente == null || f.titulo.isEmpty() || f.titulo.startsWith("Continuar") || f.titulo.startsWith("★")) continue;
            if (++n > 16) break;
            addChip(f.titulo, f.titulo.equals(vistaTodo), f);
        }
    }

    private void addChip(String texto, boolean sel, final Fila f) {
        TextView c = new TextView(this);
        c.setText(texto); c.setTextSize(14); c.setSingleLine(true); c.setTextColor(sel ? 0xFF06231F : Ui.TEXTO);
        c.setPadding(dp(14), dp(8), dp(14), dp(8)); c.setFocusable(true); c.setClickable(true);
        GradientDrawable g = new GradientDrawable(); g.setColor(sel ? Ui.ACENTO : Ui.PANEL); g.setCornerRadius(dp(18)); c.setBackground(g);
        c.setOnClickListener(x -> { if (f == null) mostrarLista(); else verTodo(f); });
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.setMargins(0, dp(8), dp(8), dp(4));
        chips.addView(c, lp);
    }

    /** Una tarjeta por serie: se queda con el primer capítulo. */
    /** Una fila alta (carteles) si tiene alguna pelicula o serie; los canales de esa fila se ven con su tarjeta horizontal. */
    private boolean hayVod(List<Datos.Canal> l) { for (Datos.Canal c : l) if (esVod(c)) return true; return false; }

    private List<Datos.Canal> colapsar(List<Datos.Canal> l, int max) {
        List<Datos.Canal> r = new ArrayList<>();
        Set<String> vistas = new HashSet<>();
        for (Datos.Canal c : l) {
            if (c.serie != null && !vistas.add(c.serie)) continue;
            r.add(c);
            if (r.size() >= max) break;
        }
        // Peliculas y series por fecha de estreno, de la mas nueva a la mas vieja (los sin año quedan al final; el orden previo se mantiene entre iguales).
        if (!r.isEmpty() && esVod(r.get(0))) java.util.Collections.sort(r, (a, b) -> (b.sy > 0 ? b.sy : b.y) - (a.sy > 0 ? a.sy : a.y));
        return r;
    }

    private List<Datos.Canal> deCategoria(String nombre, int s) {
        int k = datos.cats.indexOf(nombre);
        List<Datos.Canal> con = new ArrayList<>(), sin = new ArrayList<>();
        if (k < 0) return con;
        for (Datos.Canal c : datos.canales) {
            if (c.k != k) continue;
            if (s == VIVO && esVod(c)) continue;
            if (s == PELIS && !esPeli(c)) continue;
            if (s == SERIES && c.serie == null) continue;
            (Ui.conPortada(c.l) ? con : sin).add(c);
        }
        con.addAll(sin); // primero los que tienen portada
        return con;
    }

    /** Peliculas o series con nota 7 o mas y muchos votos, de mayor a menor y sin repetir titulo. */
    private List<Datos.Canal> mejores(int s) {
        List<Datos.Canal> l = new ArrayList<>(), r = new ArrayList<>(); Set<String> ya = new HashSet<>();
        for (Datos.Canal c : datos.canales) if (c.nota >= 70 && c.muyVotada && (s == PELIS ? esPeli(c) : c.serie != null)) l.add(c);
        // a igual nota, primero la copia que trae cartel
        java.util.Collections.sort(l, (a, b) -> b.nota != a.nota ? b.nota - a.nota : (Ui.conPortada(b.l) ? 1 : 0) - (Ui.conPortada(a.l) ? 1 : 0));
        for (Datos.Canal c : l) if (ya.add(nombreDe(c).toLowerCase(Locale.ROOT)) && r.size() < 200) r.add(c);
        return r;
    }

    private void armarFilas(int s) {
        filas.clear();
        destacado = null;
        if (s == INICIO) {
            Fila rec = new Fila(); rec.titulo = "Continuar viendo";
            Set<String> ya = new HashSet<>(); // solo peliculas y series, una tarjeta por serie, lo ultimo visto primero
            for (int id : local.vistos()) { Datos.Canal c = datos.porId(id); if (c != null && esVod(c) && (c.serie == null || ya.add(c.serie)) && rec.items.size() < 20) rec.items.add(c); }
            rec.poster = true;
            if (!rec.items.isEmpty()) filas.add(rec);
            Fila fav = new Fila(); fav.titulo = "★ Favoritos";
            Set<Integer> fs = local.favoritos();
            List<Datos.Canal> fl = new ArrayList<>();
            for (Datos.Canal c : datos.canales) if (fs.contains(c.i)) fl.add(c);
            fav.items = colapsar(fl, 30); fav.poster = hayVod(fav.items); fav.fuente = fl;
            if (!fav.items.isEmpty()) filas.add(fav);
        }
        List<String> nombres = new ArrayList<>();
        if (s == PELIS || s == SERIES) nombres.addAll(datos.cats);
        else { nombres.addAll(Arrays.asList(ORDEN_FILAS)); if (s == VIVO) for (String n : datos.cats) if (!nombres.contains(n)) nombres.add(n); }
        for (String nombre : nombres) {
            int modo = s == INICIO ? -1 : s;
            List<Datos.Canal> l = modo == -1 ? deCategoriaTodo(nombre) : deCategoria(nombre, modo);
            Fila f = new Fila(); f.titulo = nombre; f.items = colapsar(l, 24); f.poster = hayVod(f.items); f.fuente = l;
            if (!f.items.isEmpty()) filas.add(f);
        }
        if (s == PELIS || s == SERIES) java.util.Collections.sort(filas, (a, b) -> a.titulo.equals(b.titulo) ? 0 : a.titulo.equals("Estrenos") ? -1 : b.titulo.equals("Estrenos") ? 1 : b.items.size() - a.items.size());
        if (s == PELIS || s == SERIES) { // despues de Estrenos
            Fila m = new Fila(); m.titulo = "Mejor calificadas"; m.porNota = true; m.poster = true; m.fuente = mejores(s);
            m.items = new ArrayList<>(m.fuente.subList(0, Math.min(24, m.fuente.size())));
            if (m.items.size() >= 4) filas.add(!filas.isEmpty() && filas.get(0).titulo.equals("Estrenos") ? 1 : 0, m);
        }
        if (vivoEnLista()) { // En vivo en el celular: directo a la lista de canales de una categoria
            Set<Integer> fs = local.favoritos(); Fila fav = new Fila(); fav.titulo = "Favoritos"; fav.fuente = new ArrayList<>();
            for (Datos.Canal c : datos.canales) if (fs.contains(c.i) && !esVod(c)) fav.fuente.add(c);
            if (!fav.fuente.isEmpty()) filas.add(0, fav);
            for (Fila f : filas) if (f.titulo.equals(catVivo)) { verTodo(f); return; }
            if (!filas.isEmpty()) { verTodo(filas.get(0)); return; }
        }
        destacado = elegirDestacado();
        filasAdapter.notifyDataSetChanged();
        lista.scrollToPosition(0);
        construirChips();
    }

    /** Carrusel: hasta 6 peliculas o series con cartel real (maximo 2 por fila, para variar); si no hay, un canal con logo. Devuelve el primero. */
    private Datos.Canal elegirDestacado() {
        destacados.clear();
        Datos.Canal logo = null;
        Set<String> vistos = new HashSet<>();
        for (Fila f : filas) {
            if (f.titulo.startsWith("Continuar")) continue;
            int deFila = 0;
            for (Datos.Canal c : f.items) {
                if (c == null) continue;
                if (esVod(c) && Ui.esCartel(c.l)) {
                    if (deFila < 2 && destacados.size() < 6 && vistos.add(nombreDe(c))) { destacados.add(c); deFila++; }
                } else if (logo == null && c.l != null && c.l.length() > 8) logo = c;
            }
            if (destacados.size() >= 6) break;
        }
        if (destacados.isEmpty() && logo != null) destacados.add(logo);
        return destacados.isEmpty() ? null : destacados.get(0);
    }

    private List<Datos.Canal> deCategoriaTodo(String nombre) {
        int k = datos.cats.indexOf(nombre);
        List<Datos.Canal> con = new ArrayList<>(), sin = new ArrayList<>();
        if (k < 0) return con;
        for (Datos.Canal c : datos.canales) if (c.k == k) (Ui.conPortada(c.l) ? con : sin).add(c);
        con.addAll(sin);
        return con;
    }

    private void mostrarFavoritos() {
        Set<Integer> fs = local.favoritos();
        List<Datos.Canal> fl = new ArrayList<>();
        for (Datos.Canal c : datos.canales) if (fs.contains(c.i)) fl.add(c);
        resultados.clear(); resultados.addAll(colapsar(fl, 5000));
        estado.setText(resultados.isEmpty() ? "Aún no tienes favoritos: mantén pulsado un canal para agregarlo" : resultados.size() + " favoritos");
        grillaAdapter.notifyDataSetChanged();
    }

    private void mostrarBusqueda() {
        List<Datos.Canal> r = new ArrayList<>();
        if (texto.length() >= 2) for (Datos.Canal c : datos.canales) if ((c.serie != null ? c.serie : c.t).toLowerCase(Locale.ROOT).contains(texto)) r.add(c);
        resultados.clear(); resultados.addAll(colapsar(r, 300));
        estado.setText(texto.length() < 2 ? "Escribe al menos 2 letras" : resultados.size() + " resultados");
        grillaAdapter.notifyDataSetChanged();
    }

    private void abrir(Datos.Canal c) {
        if (c == null) return;
        if (esVod(c) || Ui.celular(this)) { Intent i = new Intent(this, DetalleActivity.class); i.putExtra("i", c.i); startActivity(i); return; }
        local.verReciente(c);
        Intent i = new Intent(this, PlayerActivity.class);
        i.putExtra("i", c.i).putExtra("t", c.t).putExtra("u", c.u).putExtra("f", c.f).putExtra("d", c.sinIdr).putExtra("mp", c.mp);
        startActivity(i);
    }

    private void alternarFavorito(Datos.Canal c) {
        boolean fav = local.alternarFavorito(c.i);
        Toast.makeText(this, fav ? "★ Agregado a favoritos" : "Quitado de favoritos", Toast.LENGTH_SHORT).show();
        refrescar();
    }

    private String nombreDe(Datos.Canal c) { return c.serie != null ? c.serie : c.t; }

    private void llenar(Ui.Tarjeta t, final Datos.Canal c) {
        Ui.nota(t, c);
        if (c == null) { t.nombre.setText(""); t.imagen.setImageDrawable(null); t.imagen.setBackground(null); Ui.progreso(t, 0); t.raiz.setOnClickListener(null); t.raiz.setOnLongClickListener(null); return; }
        t.nombre.setText((local.esFavorito(c.i) ? "★ " : "") + nombreDe(c));
        Ui.imagen(t, c.l, esVod(c), nombreDe(c));
        Ui.progreso(t, esVod(c) ? local.progreso(c.i) : 0);
        t.raiz.setOnClickListener(x -> abrir(c));
        t.raiz.setOnLongClickListener(x -> { alternarFavorito(c); return true; });
    }

    // ---- filas (con destacado arriba) ----
    private class FilasAdapter extends RecyclerView.Adapter<RecyclerView.ViewHolder> {
        @Override public int getItemCount() { return filas.size() + (destacado != null ? 1 : 0); }
        @Override public int getItemViewType(int pos) {
            if (destacado != null && pos == 0) return 0;
            return filas.get(pos - (destacado != null ? 1 : 0)).poster ? 2 : 1;
        }
        @Override public RecyclerView.ViewHolder onCreateViewHolder(ViewGroup p, int tipo) {
            if (tipo == 0) {
                FrameLayout cont = new FrameLayout(MainActivity.this);
                cont.setLayoutParams(new RecyclerView.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(getResources().getConfiguration().screenWidthDp < 600 ? 180 : 230)));
                RecyclerView hr = new RecyclerView(MainActivity.this);
                hr.setLayoutManager(new LinearLayoutManager(MainActivity.this, LinearLayoutManager.HORIZONTAL, false));
                new PagerSnapHelper().attachToRecyclerView(hr);
                hr.addOnScrollListener(new RecyclerView.OnScrollListener() {
                    @Override public void onScrollStateChanged(RecyclerView rv, int st) {
                        if (st == RecyclerView.SCROLL_STATE_DRAGGING) ui.removeCallbacks(girar);
                        else if (st == RecyclerView.SCROLL_STATE_IDLE) { puntos(); programarGiro(); }
                    }
                });
                cont.addView(hr, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                TextView pts = new TextView(MainActivity.this); pts.setTextColor(Ui.ACENTO); pts.setTextSize(10); pts.setGravity(Gravity.CENTER);
                FrameLayout.LayoutParams pp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL); pp.bottomMargin = dp(6);
                cont.addView(pts, pp);
                return new RecyclerView.ViewHolder(cont) { };
            }
            LinearLayout f = new LinearLayout(MainActivity.this);
            f.setOrientation(LinearLayout.VERTICAL); f.setClipChildren(false); f.setClipToPadding(false);
            f.setLayoutParams(new RecyclerView.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
            TextView tit = new TextView(MainActivity.this);
            tit.setTextColor(Ui.TEXTO); tit.setTextSize(18); tit.setTypeface(null, android.graphics.Typeface.BOLD);
            tit.setPadding(dp(4), 0, 0, 0);
            LinearLayout cabF = new LinearLayout(MainActivity.this); cabF.setGravity(Gravity.CENTER_VERTICAL); cabF.setPadding(0, dp(ancho ? 12 : 6), 0, 0);
            cabF.addView(tit, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
            TextView vt = new TextView(MainActivity.this); vt.setText("Ver todo  ›"); vt.setTextColor(Ui.ACENTO); vt.setTextSize(14);
            vt.setPadding(dp(10), dp(6), dp(10), dp(6)); vt.setFocusable(true); vt.setClickable(true); Ui.conFoco(vt, 1.1f);
            cabF.addView(vt);
            f.addView(cabF);
            RecyclerView r = new RecyclerView(MainActivity.this);
            r.setLayoutManager(new LinearLayoutManager(MainActivity.this, LinearLayoutManager.HORIZONTAL, false));
            r.setClipChildren(false); r.setClipToPadding(false); r.setPadding(dp(4), dp(ancho ? 10 : 4), dp(4), dp(ancho ? 14 : 6));
            r.setItemViewCacheSize(8);
            f.addView(r, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
            return new RecyclerView.ViewHolder(f) { };
        }
        @Override public void onBindViewHolder(RecyclerView.ViewHolder h, int pos) {
            if (getItemViewType(pos) == 0) {
                FrameLayout cont = (FrameLayout) h.itemView;
                heroRv = (RecyclerView) cont.getChildAt(0); heroPts = (TextView) cont.getChildAt(1);
                if (heroRv.getAdapter() == null) heroRv.setAdapter(new HeroAdapter()); else heroRv.getAdapter().notifyDataSetChanged();
                heroRv.scrollToPosition(0); puntos(); programarGiro();
                return;
            }
            Fila fila = filas.get(pos - (destacado != null ? 1 : 0));
            LinearLayout f = (LinearLayout) h.itemView;
            LinearLayout cabF = (LinearLayout) f.getChildAt(0);
            ((TextView) cabF.getChildAt(0)).setText(fila.titulo);
            View vt = cabF.getChildAt(1);
            vt.setVisibility(fila.fuente != null ? View.VISIBLE : View.GONE);
            vt.setOnClickListener(x -> verTodo(fila));
            ((RecyclerView) f.getChildAt(1)).setAdapter(new TarjetasAdapter(fila.items, fila.poster));
        }
    }

    /** Una pagina del carrusel de destacados (la misma ficha de antes: cartel, titulo y Ver). */
    private GradientDrawable fondoHero(int color) {
        GradientDrawable g = new GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT, new int[]{Paleta.oscuro(color, 0.6), color, color});
        g.setCornerRadius(dp(14));
        return g;
    }

    private class HeroAdapter extends RecyclerView.Adapter<RecyclerView.ViewHolder> {
        @Override public int getItemCount() { return destacados.size(); }
        @Override public RecyclerView.ViewHolder onCreateViewHolder(ViewGroup p, int t) {
            FrameLayout h = new FrameLayout(MainActivity.this);
            h.setLayoutParams(new RecyclerView.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            ImageView im = new ImageView(MainActivity.this); im.setScaleType(ImageView.ScaleType.FIT_CENTER);
            FrameLayout.LayoutParams ip = new FrameLayout.LayoutParams(dp(220), dp(190), Gravity.END | Gravity.CENTER_VERTICAL); ip.rightMargin = dp(24);
            h.addView(im, ip);
            LinearLayout col = new LinearLayout(MainActivity.this); col.setOrientation(LinearLayout.VERTICAL); col.setGravity(Gravity.CENTER_VERTICAL);
            col.setPadding(dp(24), 0, dp(260), 0);
            TextView sub = new TextView(MainActivity.this); sub.setTextColor(Ui.TEXTO); sub.setTextSize(13);
            TextView tit = new TextView(MainActivity.this); tit.setTextColor(Ui.TEXTO); tit.setTextSize(28); tit.setTypeface(null, android.graphics.Typeface.BOLD); tit.setMaxLines(2);
            tit.setEllipsize(android.text.TextUtils.TruncateAt.END);
            TextView ver = new TextView(MainActivity.this); ver.setText("▶  Ver ahora"); ver.setTextColor(0xFF06231F); ver.setTextSize(16); ver.setTypeface(null, android.graphics.Typeface.BOLD);
            ver.setPadding(dp(22), dp(10), dp(22), dp(10)); ver.setFocusable(true); ver.setClickable(true);
            GradientDrawable vb = new GradientDrawable(); vb.setColor(Ui.ACENTO); vb.setCornerRadius(dp(10)); ver.setBackground(vb);
            Ui.conFoco(ver, 1.1f);
            col.addView(sub); col.addView(tit);
            LinearLayout.LayoutParams vp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT); vp.topMargin = dp(14);
            col.addView(ver, vp);
            h.addView(col, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            return new RecyclerView.ViewHolder(h) { };
        }
        @Override public void onBindViewHolder(RecyclerView.ViewHolder h, int pos) {
            final Datos.Canal c = destacados.get(pos);
            final FrameLayout fl = (FrameLayout) h.itemView;
            ImageView hi = (ImageView) fl.getChildAt(0);
            fl.setBackground(fondoHero(0xFF1B3B55));
            Imagenes.cargar(hi, c.l, b -> fl.setBackground(fondoHero(Imagenes.fondo(c.l, b)))); // el color sale de la portada
            FrameLayout.LayoutParams hp = (FrameLayout.LayoutParams) hi.getLayoutParams();
            final boolean ang = getResources().getConfiguration().screenWidthDp < 600, cartel = Ui.esCartel(c.l);
            final int iw = ang ? (cartel ? 92 : 120) : (cartel ? 130 : 220), ih = ang ? (cartel ? 138 : 90) : (cartel ? 195 : 170);
            hp.width = dp(iw); hp.height = dp(ih); hp.rightMargin = dp(ang ? 14 : 24); hi.setLayoutParams(hp);
            LinearLayout col = (LinearLayout) fl.getChildAt(1);
            col.setPadding(dp(ang ? 16 : 24), 0, dp(iw + (ang ? 28 : 44)), 0);
            ((TextView) col.getChildAt(1)).setTextSize(ang ? 20 : 28);
            ((TextView) col.getChildAt(2)).setText(ang ? "▶  Ver" : "▶  Ver ahora"); ((TextView) col.getChildAt(2)).setPadding(dp(ang ? 16 : 22), dp(ang ? 8 : 10), dp(ang ? 16 : 22), dp(ang ? 8 : 10));
            ((TextView) col.getChildAt(0)).setText(esVod(c) ? (c.serie != null ? "Serie destacada" : "Película destacada") : "En vivo ahora");
            ((TextView) col.getChildAt(1)).setText(nombreDe(c));
            col.getChildAt(2).setOnClickListener(x -> abrir(c));
        }
    }

    private class TarjetasAdapter extends RecyclerView.Adapter<RecyclerView.ViewHolder> {
        private final List<Datos.Canal> items;
        private final boolean poster; // toda la fila con la misma medida
        TarjetasAdapter(List<Datos.Canal> l, boolean p) { items = l; poster = p; }
        @Override public int getItemCount() { return items.size(); }
        @Override public int getItemViewType(int pos) { return poster ? 1 : 0; }
        @Override public RecyclerView.ViewHolder onCreateViewHolder(ViewGroup p, int t) {
            Ui.Tarjeta tj = Ui.tarjeta(MainActivity.this, poster, poster ? Ui.ANCHO_CARTEL : Ui.ANCHO_CANAL);
            ((RecyclerView.LayoutParams) tj.raiz.getLayoutParams()).setMargins(0, 0, dp(8), 0);
            tj.raiz.setTag(tj);
            return new RecyclerView.ViewHolder(tj.raiz) { };
        }
        @Override public void onBindViewHolder(RecyclerView.ViewHolder h, int pos) { llenar((Ui.Tarjeta) h.itemView.getTag(), items.get(pos)); }
    }

    // ---- cuadrícula (favoritos y búsqueda) ----
    private class GrillaAdapter extends RecyclerView.Adapter<RecyclerView.ViewHolder> {
        @Override public int getItemCount() { return resultados.size(); }
        @Override public int getItemViewType(int pos) { return enLista() ? 2 : grillaPoster ? 1 : 0; }
        @Override public RecyclerView.ViewHolder onCreateViewHolder(ViewGroup p, int t) {
            if (t == 2) return new RecyclerView.ViewHolder(Ui.filaCanal(MainActivity.this).raiz) { };
            Ui.Tarjeta tj = Ui.tarjeta(MainActivity.this, t == 1, 0);
            ((RecyclerView.LayoutParams) tj.raiz.getLayoutParams()).setMargins(dp(4), dp(4), dp(4), dp(4));
            tj.raiz.setTag(tj);
            return new RecyclerView.ViewHolder(tj.raiz) { };
        }
        @Override public void onBindViewHolder(RecyclerView.ViewHolder h, int pos) {
            if (!(h.itemView.getTag() instanceof Ui.FilaCanal)) { llenar((Ui.Tarjeta) h.itemView.getTag(), resultados.get(pos)); return; }
            final Datos.Canal c = resultados.get(pos);
            Ui.llenarFila((Ui.FilaCanal) h.itemView.getTag(), c, local.esFavorito(c.i), false, c.p);
            h.itemView.setOnClickListener(x -> abrir(c));
            h.itemView.setOnLongClickListener(x -> { alternarFavorito(c); return true; });
        }
    }
}
