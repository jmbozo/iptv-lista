package cl.juan.iptv.claude;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.RecyclerView;

import java.util.ArrayList;
import java.util.List;

/** Ficha de un podcast: de que trata y sus capitulos, con lo que falta de cada uno. */
public class PodcastActivity extends Activity {
    private static final int M = ViewGroup.LayoutParams.MATCH_PARENT, W = ViewGroup.LayoutParams.WRAP_CONTENT;
    private Datos.Canal p; private Local local; private Podcasts.Memoria mem;
    private List<Podcasts.Cap> caps = new ArrayList<>(); private boolean error, entero;
    private RecyclerView lista; private final Runnable oyente = () -> { if (lista != null) lista.getAdapter().notifyDataSetChanged(); };

    private int dp(float v) { return Ui.dp(this, v); }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b); local = new Local(this); mem = new Podcasts.Memoria(this); Podcasts.cargar(this);
        int id = getIntent().getIntExtra("i", -1); p = Podcasts.porId(id);
        if (p == null) { Podcasts.Reciente r = mem.recienteDe(id); if (r != null) p = r.pod; }
        if (p == null) { finish(); return; }
        boolean cel = Ui.celular(this);
        FrameLayout raiz = new FrameLayout(this); raiz.setBackgroundColor(Ui.FONDO);
        lista = new RecyclerView(this); lista.setLayoutManager(new LinearLayoutManager(this)); lista.setClipToPadding(false); lista.setItemAnimator(null);
        int lado = cel ? dp(8) : Math.max(dp(48), (getResources().getDisplayMetrics().widthPixels - dp(860)) / 2);
        lista.setPadding(lado, dp(cel ? 0 : 24), lado, dp(24)); lista.setAdapter(new Filas());
        final FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(M, M); if (cel) lp.topMargin = dp(48); raiz.addView(lista, lp);
        if (cel) {
            ImageView v = new ImageView(this); v.setImageDrawable(Ui.icono(this, R.drawable.ic_volver, Ui.TEXTO, 24)); v.setScaleType(ImageView.ScaleType.CENTER); v.setContentDescription("Volver"); v.setBackground(Ui.tocable(this, 0, 24)); v.setFocusable(true); v.setClickable(true); v.setOnClickListener(x -> finish());
            FrameLayout.LayoutParams vp = new FrameLayout.LayoutParams(dp(48), dp(48)); vp.leftMargin = dp(4); raiz.addView(v, vp);
            final MiniAudio[] mini = new MiniAudio[1]; mini[0] = new MiniAudio(this, () -> { lp.bottomMargin = mini[0].getVisibility() == View.VISIBLE ? dp(MiniAudio.ALTO) : 0; lista.setLayoutParams(lp); }); raiz.addView(mini[0], new FrameLayout.LayoutParams(M, dp(MiniAudio.ALTO), Gravity.BOTTOM));
        }
        setContentView(raiz);
        Podcasts.caps(this, p, (l, e) -> { if (isFinishing()) return; caps = l; error = e; oyente.run(); if (!cel) lista.post(() -> { View f = lista.getChildAt(0); if (f != null && getCurrentFocus() == null) f.requestFocus(); }); });
    }

    @Override protected void onStart() { super.onStart(); if (p != null) { AudioServicio.oir(oyente); oyente.run(); } }
    @Override protected void onStop() { AudioServicio.dejar(oyente); super.onStop(); }

    private void tocar(int k) {
        if (AudioServicio.es(caps.get(k).i) && AudioServicio.sonando() && Ui.celular(this)) { AudioServicio.pausar(); return; }
        AudioServicio.tocar(this, p, caps, k); if (!Ui.celular(this) || !p.z.isEmpty()) startActivity(new Intent(this, AudioActivity.class)); // lo de dormir abre el reproductor: ahi esta el temporizador
    }

    /** El que dejo a medias; si no hay, el mas nuevo sin escuchar. */
    private int porDonde() {
        if (p.suelto()) { for (int k = 0; k < caps.size(); k++) if (AudioServicio.es(caps.get(k).i)) return k; return 0; }
        Podcasts.Reciente r = mem.recienteDe(p.i);
        if (r != null) for (int k = 0; k < caps.size(); k++) if (caps.get(k).i == r.cap.i) { if (!mem.oido(r.cap.i)) return k; int s = mem.sigue(caps, k); return s < 0 ? k : s; }
        for (int k = 0; k < caps.size(); k++) if (!mem.oido(caps.get(k).i)) return k;
        return 0;
    }

    private final class Filas extends RecyclerView.Adapter<RecyclerView.ViewHolder> {
        @Override public int getItemCount() { return 1 + caps.size(); }
        @Override public int getItemViewType(int pos) { return pos == 0 ? 0 : 1; }
        @Override public RecyclerView.ViewHolder onCreateViewHolder(ViewGroup g, int t) { return new RecyclerView.ViewHolder(t == 0 ? cabecera() : fila()) { }; }
        @Override public void onBindViewHolder(RecyclerView.ViewHolder h, int pos) { if (pos == 0) llenarCabecera(h.itemView); else llenarFila(h.itemView, pos - 1); }
    }

    private View cabecera() {
        LinearLayout c = new LinearLayout(this); c.setOrientation(LinearLayout.VERTICAL); c.setPadding(dp(8), dp(8), dp(8), 0); c.setLayoutParams(new RecyclerView.LayoutParams(M, W)); c.setClipChildren(false);
        LinearLayout f = new LinearLayout(this); f.setGravity(Gravity.CENTER_VERTICAL);
        ImageView im = new ImageView(this); im.setScaleType(ImageView.ScaleType.CENTER_CROP); im.setBackground(Ui.forma(this, Ui.PANEL2, Ui.RADIO)); im.setClipToOutline(true); int lado = dp(Ui.celular(this) ? 124 : 180); f.addView(im, new LinearLayout.LayoutParams(lado, lado));
        LinearLayout x = new LinearLayout(this); x.setOrientation(LinearLayout.VERTICAL); LinearLayout.LayoutParams xp = new LinearLayout.LayoutParams(0, W, 1); xp.leftMargin = dp(16); f.addView(x, xp);
        TextView t = Ui.texto(this, p.t, Ui.TITULO, Ui.TEXTO, true); t.setMaxLines(3); t.setEllipsize(android.text.TextUtils.TruncateAt.END); t.setLineSpacing(0, 1.1f); x.addView(t);
        TextView a = Ui.texto(this, p.p, Ui.DATO, Ui.LECTURA, false); a.setMaxLines(2); a.setEllipsize(android.text.TextUtils.TruncateAt.END); a.setPadding(0, dp(8), 0, 0); x.addView(a);
        String d = (p.tema == null ? "" : p.tema) + (p.explicito ? (p.tema == null || p.tema.isEmpty() ? "" : ", ") + "contenido explícito" : ""); if (!d.isEmpty()) { TextView g = Ui.texto(this, d, Ui.DATO, Ui.SUAVE, false); g.setPadding(0, dp(6), 0, 0); x.addView(g); }
        c.addView(f); Imagenes.grande(im, p.l);
        LinearLayout bs = new LinearLayout(this); bs.setPadding(0, dp(16), 0, 0); bs.setClipChildren(false);
        TextView ver = Ui.boton(this, "Escuchar", R.drawable.ic_play, true), mia = Ui.boton(this, MainActivity.MI_LISTA, R.drawable.ic_agregar, false);
        boolean cel = Ui.celular(this); LinearLayout.LayoutParams p1 = cel ? new LinearLayout.LayoutParams(0, W, 1) : new LinearLayout.LayoutParams(W, W), p2 = cel ? new LinearLayout.LayoutParams(0, W, 1) : new LinearLayout.LayoutParams(W, W); p2.leftMargin = dp(8);
        if (cel) { ver.setPadding(0, 0, 0, 0); mia.setPadding(0, 0, 0, 0); Ui.alCentro(ver); Ui.alCentro(mia); } else Ui.soloIcono(mia);
        bs.addView(ver, p1); bs.addView(mia, p2); c.addView(bs);
        TextView s = Ui.texto(this, "", Ui.DATO, Ui.LECTURA, false); s.setLineSpacing(0, 1.3f); s.setPadding(0, dp(16), 0, 0); s.setEllipsize(android.text.TextUtils.TruncateAt.END); c.addView(s);
        TextView e = Ui.seccion(this, p.sinFin() ? "Grabaciones" : p.suelto() ? "Pistas" : "Capítulos"); e.setPadding(0, dp(24), 0, dp(4)); c.addView(e);
        TextView m = Ui.texto(this, "", Ui.CUERPO, Ui.SUAVE, false); m.setPadding(0, dp(16), 0, 0); m.setLineSpacing(0, 1.25f); c.addView(m);
        c.setTag(new TextView[]{ver, mia, s, m}); return c;
    }

    private void llenarCabecera(View v) {
        final TextView[] t = (TextView[]) v.getTag(); boolean hay = !caps.isEmpty(); final int k = hay ? porDonde() : -1;
        boolean suena = hay && AudioServicio.es(caps.get(k).i) && AudioServicio.sonando();
        t[0].setText(suena ? "Pausa" : hay && mem.avance(caps.get(k).i) > 0 ? "Seguir" : "Escuchar"); Ui.ponerIcono(t[0], suena ? R.drawable.ic_pausa : R.drawable.ic_play); t[0].setAlpha(hay ? 1f : 0.5f); t[0].setOnClickListener(hay ? x -> tocar(k) : null);
        Ui.ponerIcono(t[1], local.esFavorito(p.i) ? R.drawable.ic_listo : R.drawable.ic_agregar);
        t[1].setOnClickListener(x -> { boolean f = local.alternarFavorito(p.i); Ui.ponerIcono(t[1], f ? R.drawable.ic_listo : R.drawable.ic_agregar); Toast.makeText(this, f ? "Agregado a Mi lista" : "Quitado de Mi lista", Toast.LENGTH_SHORT).show(); });
        t[2].setVisibility(p.x == null || p.x.isEmpty() ? View.GONE : View.VISIBLE); t[2].setText(p.x); t[2].setMaxLines(entero || !Ui.celular(this) ? 20 : 3); t[2].setOnClickListener(x -> { entero = !entero; t[2].setMaxLines(entero ? 20 : 3); });
        t[3].setVisibility(hay ? View.GONE : View.VISIBLE); t[3].setText(error ? "No se pudieron cargar los capítulos. Revisa la conexión y vuelve a entrar." : "Cargando los capítulos…");
    }

    private View fila() {
        LinearLayout f = new LinearLayout(this); f.setGravity(Gravity.CENTER_VERTICAL); f.setPadding(dp(8), dp(14), dp(8), dp(14)); f.setFocusable(true); f.setClickable(true); f.setBackground(Ui.tocable(this, 0, Ui.RADIO)); f.setLayoutParams(new RecyclerView.LayoutParams(M, W));
        LinearLayout x = new LinearLayout(this); x.setOrientation(LinearLayout.VERTICAL); f.addView(x, new LinearLayout.LayoutParams(0, W, 1));
        TextView d = Ui.linea(Ui.texto(this, "", Ui.MINI, Ui.SUAVE, false)), t = Ui.texto(this, "", Ui.CUERPO, Ui.TEXTO, true), s = Ui.texto(this, "", Ui.DATO, Ui.SUAVE, false);
        t.setMaxLines(2); t.setEllipsize(android.text.TextUtils.TruncateAt.END); t.setPadding(0, dp(6), 0, 0); t.setLineSpacing(0, 1.1f); s.setMaxLines(2); s.setEllipsize(android.text.TextUtils.TruncateAt.END); s.setPadding(0, dp(6), 0, 0); s.setLineSpacing(0, 1.2f);
        View b = new View(this); LinearLayout.LayoutParams bp = new LinearLayout.LayoutParams(M, dp(3)); bp.topMargin = dp(10); x.addView(d); x.addView(t); x.addView(s); x.addView(b, bp);
        ImageView i = new ImageView(this); i.setScaleType(ImageView.ScaleType.CENTER); i.setBackground(Ui.forma(this, Ui.PANEL2, 20)); LinearLayout.LayoutParams ip = new LinearLayout.LayoutParams(dp(40), dp(40)); ip.leftMargin = dp(16); f.addView(i, ip);
        f.setTag(new View[]{d, t, s, b, i}); return f;
    }

    private void llenarFila(View v, final int k) {
        View[] q = (View[]) v.getTag(); final Podcasts.Cap c = caps.get(k); float a = mem.avance(c.i); final boolean oido = mem.oido(c.i), es = AudioServicio.es(c.i), suena = es && AudioServicio.sonando();
        String largo = oido ? "escuchado" : a > 0 ? "quedan " + mem.falta(c).replace("Quedan ", "") : c.seg > 0 ? Podcasts.minutos(c.seg) : "", fecha = Podcasts.fecha(c.d);
        ((TextView) q[0]).setText(fecha + (fecha.isEmpty() || largo.isEmpty() ? "" : ", ") + largo);
        ((TextView) q[1]).setText(c.t); ((TextView) q[1]).setTextColor(es ? Ui.ACENTO : oido ? Ui.SUAVE : Ui.TEXTO);
        ((TextView) q[2]).setText(c.x); q[2].setVisibility(c.x.isEmpty() ? View.GONE : View.VISIBLE);
        q[3].setVisibility(a > 0 && !oido ? View.VISIBLE : View.GONE); if (a > 0) q[3].setBackground(Ui.avance(a));
        ((ImageView) q[4]).setImageDrawable(Ui.icono(this, suena ? R.drawable.ic_pausa : oido ? R.drawable.ic_listo : R.drawable.ic_play, es ? Ui.ACENTO : oido ? Ui.SUAVE : Ui.TEXTO, 22));
        v.setContentDescription(c.t + ". " + ((TextView) q[0]).getText()); v.setOnClickListener(x -> tocar(k));
        if (p.suelto()) return;
        v.setOnLongClickListener(x -> { Hoja.abrir(this, c.t, new String[]{oido ? "Marcar como no escuchado" : "Marcar como escuchado"}, -1, n -> { mem.marcar(c.i, !oido); oyente.run(); }); return true; });
    }
}
