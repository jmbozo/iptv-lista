package cl.juan.iptv.claude;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.StateListDrawable;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.Editable;
import android.text.TextWatcher;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.recyclerview.widget.GridLayoutManager;
import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.RecyclerView;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Una sola pantalla para TV y celular: categorías arriba, canales abajo. Todo sale del catálogo corto del núcleo. */
public class MainActivity extends Activity {
    static final int FONDO = 0xFF0B1220, PANEL = 0xFF16213A, ACENTO = 0xFF2DD4BF, TEXTO = 0xFFE6EDF7, SUAVE = 0xFF8FA0BC;

    private Datos datos;
    private final ExecutorService hilo = Executors.newSingleThreadExecutor();
    private final Handler ui = new Handler(Looper.getMainLooper());
    private RecyclerView listaCats, listaCanales;
    private TextView estado;
    private EditText buscar;
    private CatAdapter catAdapter;
    private CanalAdapter canalAdapter;
    private int catSel = -1; // -1 = todo, -2 = favoritos, -3 = recientes
    private Local local;
    private String texto = "";
    private final List<Datos.Canal> visibles = new ArrayList<>();
    private final List<int[]> cats = new ArrayList<>(); // {indice de categoria, cantidad}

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
        buscar.setHint("Buscar canal o película"); buscar.setHintTextColor(SUAVE); buscar.setTextColor(TEXTO);
        buscar.setSingleLine(true); buscar.setTextSize(16);
        buscar.setBackground(fondo(false)); buscar.setPadding(dp(14), dp(8), dp(14), dp(8));
        buscar.addTextChangedListener(new TextWatcher() {
            public void beforeTextChanged(CharSequence s, int a, int c, int d) { }
            public void onTextChanged(CharSequence s, int a, int c, int d) { }
            public void afterTextChanged(Editable e) { texto = e.toString().trim().toLowerCase(Locale.ROOT); filtrar(); }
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
        listaCats.setClipToPadding(false);
        raiz.addView(listaCats, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(52)));

        int cols = Math.max(1, (int) (getResources().getDisplayMetrics().widthPixels / getResources().getDisplayMetrics().density / 320));
        listaCanales = new RecyclerView(this);
        listaCanales.setLayoutManager(new GridLayoutManager(this, cols));
        canalAdapter = new CanalAdapter();
        listaCanales.setAdapter(canalAdapter);
        listaCanales.setItemViewCacheSize(20);
        raiz.addView(listaCanales, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
        setContentView(raiz);

        // Abre al instante con lo guardado; el núcleo avisa en segundo plano si hay algo nuevo.
        if (datos.cargarLocal()) { armarCats(); filtrar(); estado.setText(datos.canales.size() + " canales"); }
        else estado.setText("Descargando catálogo…");
        sincronizar();
    }

    private void sincronizar() {
        hilo.execute(() -> {
            final boolean cambio = datos.sincronizar();
            Reporte.de(this, datos).enviarAhora();
            ui.post(() -> {
                if (cambio || visibles.isEmpty()) { armarCats(); filtrar(); }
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
        if (catSel >= datos.cats.size()) catSel = -1;
        catAdapter.notifyDataSetChanged();
    }

    private void filtrar() {
        visibles.clear();
        if (catSel == -3) {
            java.util.Map<Integer, Datos.Canal> m = new java.util.HashMap<>();
            for (Datos.Canal c : datos.canales) m.put(c.i, c);
            for (int id : local.recientes()) { Datos.Canal c = m.get(id); if (c != null && (texto.length() == 0 || c.t.toLowerCase(Locale.ROOT).contains(texto))) visibles.add(c); }
            canalAdapter.notifyDataSetChanged(); listaCanales.scrollToPosition(0); return;
        }
        java.util.Set<Integer> favs = catSel == -2 ? local.favoritos() : null;
        for (Datos.Canal c : datos.canales) {
            if (catSel >= 0 && c.k != catSel) continue;
            if (favs != null && !favs.contains(c.i)) continue;
            if (texto.length() > 0 && !c.t.toLowerCase(Locale.ROOT).contains(texto)) continue;
            visibles.add(c);
        }
        canalAdapter.notifyDataSetChanged();
        listaCanales.scrollToPosition(0);
    }

    private void abrir(Datos.Canal c) {
        local.verReciente(c.i);
        Intent i = new Intent(this, PlayerActivity.class);
        i.putExtra("i", c.i).putExtra("t", c.t).putExtra("u", c.u).putExtra("f", c.f).putExtra("d", c.sinIdr).putExtra("mp", c.mp);
        startActivity(i);
    }

    // ---- categorías ----
    private class CatAdapter extends RecyclerView.Adapter<RecyclerView.ViewHolder> {
        @Override public int getItemCount() { return cats.size() + 3; }
        @Override public RecyclerView.ViewHolder onCreateViewHolder(ViewGroup p, int t) {
            TextView v = new TextView(MainActivity.this);
            v.setTextColor(TEXTO); v.setTextSize(15); v.setGravity(Gravity.CENTER);
            v.setPadding(dp(16), dp(8), dp(16), dp(8)); v.setFocusable(true); v.setClickable(true);
            RecyclerView.LayoutParams lp = new RecyclerView.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(40));
            lp.rightMargin = dp(8); v.setLayoutParams(lp);
            return new RecyclerView.ViewHolder(v) { };
        }
        @Override public void onBindViewHolder(RecyclerView.ViewHolder h, int pos) {
            final int k = pos == 0 ? -1 : pos == 1 ? -2 : pos == 2 ? -3 : cats.get(pos - 3)[0];
            TextView v = (TextView) h.itemView;
            v.setText(pos == 0 ? "Todo" : pos == 1 ? "★ Favoritos" : pos == 2 ? "Recientes" : datos.cats.get(k) + " " + cats.get(pos - 3)[1]);
            v.setBackground(fondo(k == catSel));
            v.setOnClickListener(x -> { catSel = k; catAdapter.notifyDataSetChanged(); filtrar(); });
        }
    }

    // ---- canales ----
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
            ((TextView) f.getChildAt(1)).setText((local.esFavorito(c.i) ? "★ " : "") + c.t);
            Imagenes.cargar((ImageView) f.getChildAt(0), c.l);
            f.setOnClickListener(x -> abrir(c));
            f.setOnLongClickListener(x -> {
                boolean fav = local.alternarFavorito(c.i);
                android.widget.Toast.makeText(MainActivity.this, fav ? "★ Agregado a favoritos" : "Quitado de favoritos", android.widget.Toast.LENGTH_SHORT).show();
                if (catSel == -2) filtrar();
                return true;
            });
        }
    }
}
