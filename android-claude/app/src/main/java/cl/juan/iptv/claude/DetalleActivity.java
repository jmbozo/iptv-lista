package cl.juan.iptv.claude;

import android.app.Activity;
import android.content.Intent;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.view.Gravity;
import android.view.ViewGroup;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.util.List;

/** Ficha de una película o serie: portada, datos, Ver o Continuar, favorito y, en series, la lista de capítulos con su avance. */
public class DetalleActivity extends Activity {
    private Datos datos;
    private Local local;
    private int id;

    private int dp(float v) { return Ui.dp(this, v); }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        datos = new Datos(this); datos.cargarLocal();
        local = new Local(this);
        id = getIntent().getIntExtra("i", -1);
        armar();
    }

    @Override protected void onResume() { super.onResume(); armar(); }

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
        final boolean ang = getResources().getConfiguration().screenWidthDp < 600; // celular: ficha en una sola columna
        ScrollView sv = new ScrollView(this);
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
        cab.addView(im, ang ? new LinearLayout.LayoutParams(dp(cartel ? 150 : 240), dp(cartel ? 225 : 150)) : new LinearLayout.LayoutParams(dp(cartel ? 130 : 170), dp(cartel ? 195 : 170)));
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
        datosCol.addView(tit); datosCol.addView(meta);
        LinearLayout acciones = new LinearLayout(this);
        acciones.setOrientation(ang ? LinearLayout.VERTICAL : LinearLayout.HORIZONTAL);
        LinearLayout.LayoutParams ap = new LinearLayout.LayoutParams(ang ? ViewGroup.LayoutParams.MATCH_PARENT : ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT); ap.topMargin = dp(18);

        final Datos.Canal objetivo = c.serie != null ? siguienteCapitulo(c.serie) : c;
        long pos = local.posicion(objetivo.i);
        String etq = pos > 10_000 ? "▶  Continuar  " + tiempo(pos) : "▶  Ver";
        TextView ver = boton(etq, true);
        ver.setOnClickListener(x -> reproducir(objetivo));
        acciones.addView(ver, new LinearLayout.LayoutParams(ang ? ViewGroup.LayoutParams.MATCH_PARENT : ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        final TextView fav = boton(local.esFavorito(c.i) ? "★ En favoritos" : "☆ Favorito", false);
        LinearLayout.LayoutParams fp = new LinearLayout.LayoutParams(ang ? ViewGroup.LayoutParams.MATCH_PARENT : ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT); if (ang) fp.topMargin = dp(10); else fp.leftMargin = dp(12);
        fav.setOnClickListener(x -> { boolean f = local.alternarFavorito(c.i); fav.setText(f ? "★ En favoritos" : "☆ Favorito"); Toast.makeText(this, f ? "Agregado a favoritos" : "Quitado de favoritos", Toast.LENGTH_SHORT).show(); });
        acciones.addView(fav, fp);
        datosCol.addView(acciones, ap);
        cab.addView(datosCol, ang ? new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT) : new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        col.addView(cab);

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
        sv.addView(col);
        setContentView(sv);
        ver.requestFocus();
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
        local.verReciente(c.serie != null ? c.i : c.i);
        Intent i = new Intent(this, PlayerActivity.class);
        i.putExtra("i", c.i).putExtra("t", c.t).putExtra("u", c.u).putExtra("f", c.f).putExtra("d", c.sinIdr).putExtra("mp", c.mp).putExtra("vod", true);
        if (c.serie != null) i.putExtra("serie", c.serie);
        startActivity(i);
    }
}
