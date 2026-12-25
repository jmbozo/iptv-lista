package cl.juan.iptv.claude;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.StateListDrawable;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.Editable;
import android.text.TextWatcher;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.ViewGroup;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.recyclerview.widget.GridLayoutManager;
import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.RecyclerView;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Una sola pantalla para TV y celular. Inicio con filas por categoría (continuar viendo, favoritos, estrenos, Chile…),
 * lista completa con búsqueda, series agrupadas con capítulos y paso automático al siguiente.
 */
public class MainActivity extends Activity {
    static final int FONDO = 0xFF0B1220, PANEL = 0xFF16213A, ACENTO = 0xFF2DD4BF, TEXTO = 0xFFE6EDF7, SUAVE = 0xFF8FA0BC;
    static final int INICIO = -4, TODO = -1, FAVORITOS = -2, RECIENTES = -3;
    static final String[] ORDEN_FILAS = {"Estrenos", "Chile", "Noticias", "Deportes", "Cine y series", "Infantil", "Música", "Documentales y cultura", "Novelas", "Cocina y estilo", "Religión", "Variedades", "Internacional"};

    private Datos datos;
    private Local local;
    private final ExecutorService hilo = Executors.newSingleThreadExecutor();
    private final Handler ui = new Handler(Looper.getMainLooper());
    private RecyclerView listaCats, listaCanales, listaInicio;
    private TextView estado;
    private EditText buscar;
    private CatAdapter catAdapter;
    private CanalAdapter canalAdapter;
    private FilasAdapter filasAdapter;
    private int catSel = INICIO;
    private String texto = "";
    private final List<Datos.Canal> visibles = new ArrayList<>();
    private final List<int[]> cats = new ArrayList<>(); // {indice de categoria, cantidad}
    private final List<Fila> filas = new ArrayList<>();

    static final class Fila { String titulo; List<Datos.Canal> items = new ArrayList<>(); }

    private int dp(float v) { return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()); }

    private StateListDrawable fondo(boolean sel) {
        StateListDrawable s = new StateListDrawable();
        GradientDrawable f = new GradientDrawable(); f.setColor(ACENTO); f.setCornerRadius(dp(10));
        GradientDrawable n = new GradientDrawable(); n.setColor(sel ? 0xFF1F7A70 : PANEL); n.setCornerRadius(dp(10));
        s.addState(new int[]{android.R.attr.state_focused}, f);
        s.addState(new int[]{android.R.attr.state_pressed}, f);
        s.addState(new int[]{}, n);
        return s;
    }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        datos = new Datos(this);
        local = new Local(this);
        LinearLayout raiz = new LinearLayout(this);
        raiz.setOrientation(LinearLayout.VERTICAL);
        raiz.setBackgroundColor(FONDO);
        raiz.setPadding(dp(16), dp(12), dp(16), 0);

        LinearLayout cab = new LinearLayout(this);
        cab.setGravity(Gravity.CENTER_VERTICAL);
        TextView tit = new TextView(this);
        tit.setText("IPTV"); tit.setTextColor(ACENTO); tit.setTextSize(22); tit.setTypeface(null, android.graphics.Typeface.BOLD);
        buscar = new EditText(this);
        buscar.setHint("Buscar canal, película o serie"); buscar.setHintTextColor(SUAVE); buscar.setTextColor(TEXTO);
        buscar.setSingleLine(true); buscar.setTextSize(16);
        buscar.setBackground(fondo(false)); buscar.setPadding(dp(14), dp(8), dp(14), dp(8));
        buscar.addTextChangedListener(new TextWatcher() {
            public void beforeTextChanged(CharSequence s, int a, int c, int d) { }
            public void onTextChanged(CharSequence s, int a, int c, int d) { }
            public void afterTextChanged(Editable e) { texto = e.toString().trim().toLowerCase(Locale.ROOT); refrescar(); }
        });
        cab.addView(tit);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1);
        lp.leftMargin = dp(16);
        cab.addView(buscar, lp);
        raiz.addView(cab);

        estado = new TextView(this);
        estado.setTextColor(SUAVE); estado.setTextSize(13); estado.setPadding(0, dp(6), 0, dp(2));
        raiz.addView(estado);

        listaCats = new RecyclerView(this);
        listaCats.setLayoutManager(new LinearLayoutManager(this, LinearLayoutManager.HORIZONTAL, false));
        catAdapter = new CatAdapter();
        listaCats.setAdapter(catAdapter);
        raiz.addView(listaCats, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(52)));

        int cols = Math.max(1, (int) (getResources().getDisplayMetrics().widthPixels / getResources().getDisplayMetrics().density / 320));
        listaCanales = new RecyclerView(this);
        listaCanales.setLayoutManager(new GridLayoutManager(this, cols));
        canalAdapter = new CanalAdapter();
        listaCanales.setAdapter(canalAdapter);
        listaCanales.setItemViewCacheSize(20);
        raiz.addView(listaCanales, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));

        listaInicio = new RecyclerView(this);
        listaInicio.setLayoutManager(new LinearLayoutManager(this));
        filasAdapter = new FilasAdapter();
        listaInicio.setAdapter(filasAdapter);
        raiz.addView(listaInicio, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
        setContentView(raiz);

        // Abre al instante con lo guardado; el núcleo avisa en segundo plano si hay algo nuevo.
        if (datos.cargarLocal()) { armarCats(); refrescar(); estado.setText(datos.canales.size() + " canales"); }
        else estado.setText("Descargando catálogo…");
        sincronizar();
    }

    @Override protected void onResume() { super.onResume(); if (!datos.canales.isEmpty()) refrescar(); }

    private void sincronizar() {
        hilo.execute(() -> {
            final boolean cambio = datos.sincronizar();
            Reporte.de(this, datos).enviarAhora();
            ui.post(() -> {
                if (cambio || filas.isEmpty() && visibles.isEmpty()) { armarCats(); refrescar(); }
                estado.setText(datos.canales.isEmpty() ? "Sin catálogo: revisa la conexión" : datos.canales.size() + " canales");
            });
            ui.postDelayed(this::sincronizar, datos.cadaMin() * 60_000L);
        });
    }

    private void armarCats() {
        int[] n = new int[datos.cats.size() + 1];
        for (Datos.Canal c : datos.canales) if (c.k >= 0 && c.k < datos.cats.size()) n[c.k]++;
        cats.clear();
        for (int i = 0; i < datos.cats.size(); i++) if (n[i] > 0) cats.add(new int[]{i, n[i]});
        if (catSel >= datos.cats.size()) catSel = INICIO;
        catAdapter.notifyDataSetChanged();
    }

    /** Una tarjeta por serie: se queda con el primer capítulo. */
    private List<Datos.Canal> colapsar(List<Datos.Canal> l, int max) {
        List<Datos.Canal> r = new ArrayList<>();
        Set<String> vistas = new HashSet<>();
        for (Datos.Canal c : l) {
            if (c.serie != null && !vistas.add(c.serie)) continue;
            r.add(c);
            if (r.size() >= max) break;
        }
        return r;
    }

    private void refrescar() {
        boolean inicio = catSel == INICIO && texto.length() == 0;
        listaInicio.setVisibility(inicio ? android.view.View.VISIBLE : android.view.View.GONE);
        listaCanales.setVisibility(inicio ? android.view.View.GONE : android.view.View.VISIBLE);
        if (inicio) armarFilas(); else filtrar();
    }

    private void armarFilas() {
        filas.clear();
        Map<Integer, Datos.Canal> porId = new HashMap<>();
        for (Datos.Canal c : datos.canales) porId.put(c.i, c);
        Fila rec = new Fila(); rec.titulo = "Continuar viendo";
        List<Datos.Canal> rl = new ArrayList<>();
        for (int id : local.recientes()) { Datos.Canal c = porId.get(id); if (c != null) rl.add(c); }
        rec.items = colapsar(rl, 20);
        if (!rec.items.isEmpty()) filas.add(rec);
        Fila fav = new Fila(); fav.titulo = "★ Favoritos";
        Set<Integer> fs = local.favoritos();
        List<Datos.Canal> fl = new ArrayList<>();
        for (Datos.Canal c : datos.canales) if (fs.contains(c.i)) fl.add(c);
        fav.items = colapsar(fl, 30);
        if (!fav.items.isEmpty()) filas.add(fav);
        for (String nombre : ORDEN_FILAS) {
            int k = datos.cats.indexOf(nombre);
            if (k < 0) continue;
            List<Datos.Canal> con = new ArrayList<>(), sin = new ArrayList<>();
            for (Datos.Canal c : datos.canales) if (c.k == k) (c.l != null && c.l.length() > 8 ? con : sin).add(c);
            con.addAll(sin); // primero los que tienen portada
            Fila f = new Fila(); f.titulo = nombre; f.items = colapsar(con, 24);
            if (!f.items.isEmpty()) filas.add(f);
        }
        filasAdapter.notifyDataSetChanged();
    }

    private void filtrar() {
        List<Datos.Canal> base = new ArrayList<>();
        if (catSel == RECIENTES) {
            Map<Integer, Datos.Canal> m = new HashMap<>();
            for (Datos.Canal c : datos.canales) m.put(c.i, c);
            for (int id : local.recientes()) { Datos.Canal c = m.get(id); if (c != null) base.add(c); }
        } else {
            Set<Integer> favs = catSel == FAVORITOS ? local.favoritos() : null;
            for (Datos.Canal c : datos.canales) {
                if (catSel >= 0 && c.k != catSel) continue;
                if (favs != null && !favs.contains(c.i)) continue;
                base.add(c);
            }
        }
        List<Datos.Canal> r = new ArrayList<>();
        for (Datos.Canal c : base) {
            if (texto.length() > 0 && !(c.serie != null ? c.serie : c.t).toLowerCase(Locale.ROOT).contains(texto)) continue;
            r.add(c);
        }
        visibles.clear();
        visibles.addAll(colapsar(r, 5000));
        canalAdapter.notifyDataSetChanged();
        listaCanales.scrollToPosition(0);
    }

    private void abrir(Datos.Canal c) {
        if (c.serie != null) { elegirCapitulo(c.serie); return; }
        reproducir(c);
    }

    private void reproducir(Datos.Canal c) {
        local.verReciente(c.i);
        Intent i = new Intent(this, PlayerActivity.class);
        i.putExtra("i", c.i).putExtra("t", c.t).putExtra("u", c.u).putExtra("f", c.f).putExtra("d", c.sinIdr).putExtra("mp", c.mp);
        if (c.serie != null) i.putExtra("serie", c.serie);
        startActivity(i);
    }

    private void elegirCapitulo(String serie) {
        final List<Datos.Canal> eps = datos.episodios(serie);
        if (eps.isEmpty()) return;
        String[] nombres = new String[eps.size()];
        for (int k = 0; k < eps.size(); k++) nombres[k] = "Temporada " + eps.get(k).temp + " · Capítulo " + eps.get(k).ep;
        new AlertDialog.Builder(this).setTitle(serie).setItems(nombres, (d, k) -> reproducir(eps.get(k))).show();
    }

    private void alternarFavorito(Datos.Canal c) {
        boolean fav = local.alternarFavorito(c.i);
        Toast.makeText(this, fav ? "★ Agregado a favoritos" : "Quitado de favoritos", Toast.LENGTH_SHORT).show();
        refrescar();
    }

    private String nombreDe(Datos.Canal c) { return c.serie != null ? c.serie : c.t; }

    // ---- categorías ----
    private class CatAdapter extends RecyclerView.Adapter<RecyclerView.ViewHolder> {
        @Override public int getItemCount() { return cats.size() + 4; }
        @Override public RecyclerView.ViewHolder onCreateViewHolder(ViewGroup p, int t) {
            TextView v = new TextView(MainActivity.this);
            v.setTextColor(TEXTO); v.setTextSize(15); v.setGravity(Gravity.CENTER);
            v.setPadding(dp(16), dp(8), dp(16), dp(8)); v.setFocusable(true); v.setClickable(true);
            RecyclerView.LayoutParams lp = new RecyclerView.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(40));
            lp.rightMargin = dp(8); v.setLayoutParams(lp);
            return new RecyclerView.ViewHolder(v) { };
        }
        @Override public void onBindViewHolder(RecyclerView.ViewHolder h, int pos) {
            final int k = pos == 0 ? INICIO : pos == 1 ? TODO : pos == 2 ? FAVORITOS : pos == 3 ? RECIENTES : cats.get(pos - 4)[0];
            TextView v = (TextView) h.itemView;
            v.setText(pos == 0 ? "Inicio" : pos == 1 ? "Todo" : pos == 2 ? "★ Favoritos" : pos == 3 ? "Recientes" : datos.cats.get(k) + " " + cats.get(pos - 4)[1]);
            v.setBackground(fondo(k == catSel));
            v.setOnClickListener(x -> { catSel = k; catAdapter.notifyDataSetChanged(); refrescar(); });
        }
    }

    // ---- lista completa ----
    private class CanalAdapter extends RecyclerView.Adapter<RecyclerView.ViewHolder> {
        @Override public int getItemCount() { return visibles.size(); }
        @Override public RecyclerView.ViewHolder onCreateViewHolder(ViewGroup p, int t) {
            LinearLayout f = new LinearLayout(MainActivity.this);
            f.setOrientation(LinearLayout.HORIZONTAL); f.setGravity(Gravity.CENTER_VERTICAL);
            f.setPadding(dp(10), dp(8), dp(10), dp(8)); f.setFocusable(true); f.setClickable(true);
            f.setBackground(fondo(false));
            ImageView logo = new ImageView(MainActivity.this);
            logo.setScaleType(ImageView.ScaleType.FIT_CENTER);
            f.addView(logo, new LinearLayout.LayoutParams(dp(56), dp(56)));
            TextView nombre = new TextView(MainActivity.this);
            nombre.setTextColor(TEXTO); nombre.setTextSize(15); nombre.setMaxLines(2);
            nombre.setEllipsize(android.text.TextUtils.TruncateAt.END);
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1);
            lp.leftMargin = dp(12);
            f.addView(nombre, lp);
            RecyclerView.LayoutParams rp = new RecyclerView.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(76));
            rp.setMargins(dp(4), dp(4), dp(4), dp(4));
            f.setLayoutParams(rp);
            return new RecyclerView.ViewHolder(f) { };
        }
        @Override public void onBindViewHolder(RecyclerView.ViewHolder h, int pos) {
            final Datos.Canal c = visibles.get(pos);
            LinearLayout f = (LinearLayout) h.itemView;
            String suf = c.serie != null ? "  ·  serie, " + datos.episodios(c.serie).size() + " cap." : "";
            ((TextView) f.getChildAt(1)).setText((local.esFavorito(c.i) ? "★ " : "") + nombreDe(c) + suf);
            Imagenes.cargar((ImageView) f.getChildAt(0), c.l);
            f.setOnClickListener(x -> abrir(c));
            f.setOnLongClickListener(x -> { alternarFavorito(c); return true; });
        }
    }

    // ---- inicio: filas con tarjetas ----
    private class FilasAdapter extends RecyclerView.Adapter<RecyclerView.ViewHolder> {
        @Override public int getItemCount() { return filas.size(); }
        @Override public RecyclerView.ViewHolder onCreateViewHolder(ViewGroup p, int t) {
            LinearLayout f = new LinearLayout(MainActivity.this);
            f.setOrientation(LinearLayout.VERTICAL);
            f.setLayoutParams(new RecyclerView.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
            TextView tit = new TextView(MainActivity.this);
            tit.setTextColor(TEXTO); tit.setTextSize(18); tit.setTypeface(null, android.graphics.Typeface.BOLD);
            tit.setPadding(dp(4), dp(14), 0, dp(6));
            f.addView(tit);
            RecyclerView r = new RecyclerView(MainActivity.this);
            r.setLayoutManager(new LinearLayoutManager(MainActivity.this, LinearLayoutManager.HORIZONTAL, false));
            r.setItemViewCacheSize(8);
            f.addView(r, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(178)));
            return new RecyclerView.ViewHolder(f) { };
        }
        @Override public void onBindViewHolder(RecyclerView.ViewHolder h, int pos) {
            LinearLayout f = (LinearLayout) h.itemView;
            Fila fila = filas.get(pos);
            ((TextView) f.getChildAt(0)).setText(fila.titulo);
            ((RecyclerView) f.getChildAt(1)).setAdapter(new TarjetasAdapter(fila.items));
        }
    }

    private class TarjetasAdapter extends RecyclerView.Adapter<RecyclerView.ViewHolder> {
        private final List<Datos.Canal> items;
        TarjetasAdapter(List<Datos.Canal> l) { items = l; }
        @Override public int getItemCount() { return items.size(); }
        @Override public RecyclerView.ViewHolder onCreateViewHolder(ViewGroup p, int t) {
            LinearLayout f = new LinearLayout(MainActivity.this);
            f.setOrientation(LinearLayout.VERTICAL); f.setGravity(Gravity.CENTER_HORIZONTAL);
            f.setPadding(dp(6), dp(6), dp(6), dp(6)); f.setFocusable(true); f.setClickable(true);
            f.setBackground(fondo(false));
            ImageView logo = new ImageView(MainActivity.this);
            logo.setScaleType(ImageView.ScaleType.FIT_CENTER);
            f.addView(logo, new LinearLayout.LayoutParams(dp(150), dp(100)));
            TextView nombre = new TextView(MainActivity.this);
            nombre.setTextColor(TEXTO); nombre.setTextSize(13); nombre.setMaxLines(2); nombre.setGravity(Gravity.CENTER_HORIZONTAL);
            nombre.setEllipsize(android.text.TextUtils.TruncateAt.END);
            f.addView(nombre, new LinearLayout.LayoutParams(dp(150), ViewGroup.LayoutParams.WRAP_CONTENT));
            RecyclerView.LayoutParams rp = new RecyclerView.LayoutParams(dp(162), ViewGroup.LayoutParams.WRAP_CONTENT);
            rp.setMargins(0, 0, dp(8), 0);
            f.setLayoutParams(rp);
            return new RecyclerView.ViewHolder(f) { };
        }
        @Override public void onBindViewHolder(RecyclerView.ViewHolder h, int pos) {
            final Datos.Canal c = items.get(pos);
            LinearLayout f = (LinearLayout) h.itemView;
            ((TextView) f.getChildAt(1)).setText((local.esFavorito(c.i) ? "★ " : "") + nombreDe(c));
            Imagenes.cargar((ImageView) f.getChildAt(0), c.l);
            f.setOnClickListener(x -> abrir(c));
            f.setOnLongClickListener(x -> { alternarFavorito(c); return true; });
        }
    }
}
