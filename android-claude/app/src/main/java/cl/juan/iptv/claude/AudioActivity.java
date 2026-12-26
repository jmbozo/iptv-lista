package cl.juan.iptv.claude;

import android.app.Activity;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.SeekBar;
import android.widget.TextView;

/** Reproductor de podcasts a pantalla completa. En el celular, al salir sigue sonando; en la TV, al volver atras se detiene y guarda el minuto. */
public class AudioActivity extends Activity {
    private static final int M = ViewGroup.LayoutParams.MATCH_PARENT, W = ViewGroup.LayoutParams.WRAP_CONTENT;
    private static final float[] VEL = {0.8f, 1f, 1.2f, 1.5f, 1.8f, 2f};
    private static final int[] DORMIR = {0, 15, 30, 45, 60, -1};
    private ImageView tapa, play; private TextView titulo, de, va, falta, vel, sil, dor, sig, aviso; private SeekBar barra;
    private boolean arrastra; private String puesta; private Podcasts.Memoria mem;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final Runnable oyente = this::pintar;
    private final Runnable paso = new Runnable() { @Override public void run() { reloj(); ui.postDelayed(this, 500); } };
    private final Runnable salto = () -> { AudioServicio.ir(barra.getProgress()); arrastra = false; };

    private int dp(float v) { return Ui.dp(this, v); }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b); mem = new Podcasts.Memoria(this);
        if (!AudioServicio.activo()) { finish(); return; }
        armar();
    }

    @Override public void onConfigurationChanged(Configuration n) { super.onConfigurationChanged(n); if (barra != null) { puesta = null; armar(); pintar(); } }

    private void armar() {
        boolean ancha = getResources().getConfiguration().orientation == Configuration.ORIENTATION_LANDSCAPE;
        int alto = getResources().getConfiguration().screenHeightDp, an = getResources().getConfiguration().screenWidthDp;
        FrameLayout raiz = new FrameLayout(this); raiz.setBackground(new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, new int[]{Ui.PANEL, Ui.FONDO, Ui.FONDO}));
        LinearLayout col = new LinearLayout(this); col.setOrientation(LinearLayout.VERTICAL); col.setPadding(dp(ancha ? 0 : 24), 0, dp(24), 0);

        tapa = new ImageView(this); tapa.setScaleType(ImageView.ScaleType.CENTER_CROP); tapa.setBackground(Ui.forma(this, Ui.PANEL2, 12)); tapa.setClipToOutline(true);
        titulo = Ui.texto(this, "", Ui.TITULO, Ui.TEXTO, true); titulo.setMaxLines(ancha && alto < 420 ? 1 : 2); titulo.setEllipsize(android.text.TextUtils.TruncateAt.END); titulo.setLineSpacing(0, 1.15f);
        de = Ui.linea(Ui.texto(this, "", Ui.CUERPO, Ui.SUAVE, false)); de.setPadding(0, dp(8), 0, dp(8)); de.setClickable(true); de.setFocusable(!ancha);
        de.setOnClickListener(v -> { if (AudioServicio.activo()) startActivity(new Intent(this, PodcastActivity.class).putExtra("i", AudioServicio.pod().i).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP)); });
        aviso = Ui.texto(this, "", Ui.DATO, Ui.DORADO, false); aviso.setPadding(0, dp(4), 0, dp(4));

        barra = new SeekBar(this); barra.setProgressTintList(ColorStateList.valueOf(Ui.ACENTO)); barra.setThumbTintList(ColorStateList.valueOf(Ui.ACENTO)); barra.setProgressBackgroundTintList(ColorStateList.valueOf(0x80FFFFFF)); barra.setContentDescription("Avance del capítulo");
        barra.setPadding(dp(8), dp(12), dp(8), dp(12));
        barra.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override public void onStartTrackingTouch(SeekBar s) { arrastra = true; ui.removeCallbacks(salto); }
            @Override public void onStopTrackingTouch(SeekBar s) { salto.run(); }
            @Override public void onProgressChanged(SeekBar s, int p, boolean yo) { if (!yo) return; va.setText(Podcasts.reloj(p)); if (!s.isPressed()) { arrastra = true; ui.removeCallbacks(salto); ui.postDelayed(salto, 500); } } // con el control remoto: salta al soltar
        });
        LinearLayout ts = new LinearLayout(this); ts.setPadding(dp(8), 0, dp(8), 0); va = Ui.texto(this, "", Ui.MINI, Ui.SUAVE, false); falta = Ui.texto(this, "", Ui.MINI, Ui.SUAVE, false); ts.addView(va, new LinearLayout.LayoutParams(0, W, 1)); ts.addView(falta);

        LinearLayout cs = new LinearLayout(this); cs.setGravity(Gravity.CENTER); cs.setClipChildren(false); cs.setPadding(0, dp(ancha ? 8 : 20), 0, dp(ancha ? 8 : 20));
        play = new ImageView(this); play.setScaleType(ImageView.ScaleType.CENTER); play.setBackground(Ui.tocable(this, Ui.ACENTO, 36)); play.setFocusable(true); play.setClickable(true); play.setOnClickListener(v -> AudioServicio.alternar());
        cs.addView(salto(R.drawable.ic_atras, "15", "Retroceder 15 segundos", -AudioServicio.ATRAS)); LinearLayout.LayoutParams pp = new LinearLayout.LayoutParams(dp(72), dp(72)); pp.setMargins(dp(28), 0, dp(28), 0); cs.addView(play, pp); cs.addView(salto(R.drawable.ic_adelante, "30", "Avanzar 30 segundos", AudioServicio.ADELANTE));

        LinearLayout as = new LinearLayout(this);
        vel = Ui.accion(this, R.drawable.ic_velocidad, "Velocidad"); vel.setOnClickListener(v -> elegirVel());
        sil = Ui.accion(this, R.drawable.ic_silencio, "Saltar silencios"); sil.setOnClickListener(v -> { AudioServicio.silencios(!mem.silencios()); pintar(); });
        dor = Ui.accion(this, R.drawable.ic_dormir, "Apagar en"); dor.setOnClickListener(v -> elegirDormir());
        sig = Ui.accion(this, R.drawable.ic_siguiente, "Siguiente"); sig.setOnClickListener(v -> AudioServicio.siguiente());
        for (View v : new View[]{vel, sil, dor, sig}) as.addView(v, new LinearLayout.LayoutParams(0, W, 1));

        col.addView(titulo); col.addView(de); col.addView(aviso); col.addView(barra, new LinearLayout.LayoutParams(M, W)); col.addView(ts); col.addView(cs, new LinearLayout.LayoutParams(M, W)); col.addView(as, new LinearLayout.LayoutParams(M, W));
        if (ancha) {
            int lado = dp(Math.min(alto - 120, an * 2 / 5)); LinearLayout f = new LinearLayout(this); f.setGravity(Gravity.CENTER_VERTICAL); f.setPadding(dp(48), dp(24), dp(24), dp(24)); f.setClipChildren(false);
            f.addView(tapa, new LinearLayout.LayoutParams(lado, lado)); LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, W, 1); p.leftMargin = dp(40); f.addView(col, p); raiz.addView(f, new FrameLayout.LayoutParams(M, M));
        } else {
            int lado = dp(Math.max(160, Math.min(an - 80, alto - 430))); LinearLayout f = new LinearLayout(this); f.setOrientation(LinearLayout.VERTICAL); f.setGravity(Gravity.CENTER_HORIZONTAL | Gravity.BOTTOM); f.setPadding(0, dp(56), 0, dp(24));
            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(lado, lado); p.bottomMargin = dp(28); f.addView(tapa, p); f.addView(col, new LinearLayout.LayoutParams(M, W)); raiz.addView(f, new FrameLayout.LayoutParams(M, M));
        }
        if (Ui.celular(this)) {
            ImageView v = new ImageView(this); v.setImageDrawable(Ui.icono(this, R.drawable.ic_volver, Ui.TEXTO, 24)); v.setScaleType(ImageView.ScaleType.CENTER); v.setContentDescription("Volver"); v.setBackground(Ui.tocable(this, 0, 24)); v.setClickable(true); v.setFocusable(true); v.setOnClickListener(x -> onBackPressed());
            FrameLayout.LayoutParams vp = new FrameLayout.LayoutParams(dp(48), dp(48)); vp.setMargins(dp(4), dp(4), 0, 0); raiz.addView(v, vp);
        }
        setContentView(raiz); play.requestFocus();
    }

    /** Flecha circular con los segundos adentro. */
    private View salto(int icono, String n, String que, int ms) {
        FrameLayout f = new FrameLayout(this); f.setBackground(Ui.tocable(this, 0, 28)); f.setFocusable(true); f.setClickable(true); f.setContentDescription(que); f.setOnClickListener(v -> { AudioServicio.saltar(ms); reloj(); });
        ImageView i = new ImageView(this); i.setImageDrawable(getResources().getDrawable(icono, null).mutate()); i.setColorFilter(Ui.TEXTO); f.addView(i, new FrameLayout.LayoutParams(dp(42), dp(42), Gravity.CENTER));
        TextView t = Ui.texto(this, n, 11, Ui.TEXTO, true); FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(W, W, Gravity.CENTER); p.topMargin = dp(2); f.addView(t, p);
        f.setLayoutParams(new LinearLayout.LayoutParams(dp(56), dp(56))); return f;
    }

    private static String veces(float v) { return (v == Math.round(v) ? String.valueOf(Math.round(v)) : String.valueOf(v).replace('.', ',')) + "x"; }
    private void elegirVel() {
        String[] o = new String[VEL.length]; int s = 1; for (int k = 0; k < o.length; k++) { o[k] = VEL[k] == 1f ? "Normal" : veces(VEL[k]); if (Math.abs(VEL[k] - mem.velocidad()) < 0.01f) s = k; }
        Hoja.abrir(this, "Velocidad", o, s, i -> { AudioServicio.velocidad(VEL[i]); pintar(); });
    }
    private void elegirDormir() { Hoja.abrir(this, "Apagar en", new String[]{"No apagar", "15 minutos", "30 minutos", "45 minutos", "1 hora", "Al terminar el capítulo"}, AudioServicio.dormirEn() == null ? 0 : -1, i -> AudioServicio.dormir(DORMIR[i])); }

    @Override protected void onStart() { super.onStart(); if (barra == null) return; AudioServicio.oir(oyente); pintar(); ui.post(paso); }
    @Override protected void onStop() { AudioServicio.dejar(oyente); ui.removeCallbacks(paso); super.onStop(); }
    @Override public void onBackPressed() { if (!Ui.celular(this)) AudioServicio.cerrar(); super.onBackPressed(); }

    private void pintar() {
        if (!AudioServicio.activo()) { if (!isFinishing()) finish(); return; }
        Datos.Canal p = AudioServicio.pod(); titulo.setText(AudioServicio.cap().t); de.setText(p.t);
        if (!p.l.equals(puesta)) { puesta = p.l; Imagenes.grande(tapa, p.l); }
        boolean si = AudioServicio.sonando(); play.setImageDrawable(Ui.icono(this, si ? R.drawable.ic_pausa : R.drawable.ic_play, Ui.SOBRE_ACENTO, 34)); play.setContentDescription(si ? "Pausa" : "Reproducir");
        aviso.setText(AudioServicio.aviso()); aviso.setVisibility(AudioServicio.aviso() == null ? View.GONE : View.VISIBLE);
        boolean otra = Math.abs(mem.velocidad() - 1f) > 0.01f; vel.setText(otra ? veces(mem.velocidad()) : "Velocidad"); marcar(vel, R.drawable.ic_velocidad, otra);
        marcar(sil, R.drawable.ic_silencio, mem.silencios()); String d = AudioServicio.dormirEn(); dor.setText(d == null ? "Apagar en" : d); marcar(dor, R.drawable.ic_dormir, d != null);
        boolean hay = AudioServicio.haySiguiente(); sig.setEnabled(hay); sig.setFocusable(hay); sig.setAlpha(hay ? 1f : 0.4f); reloj();
    }
    private void marcar(TextView v, int icono, boolean si) { v.setTextColor(si ? Ui.ACENTO : Ui.TEXTO); v.setSelected(si); Ui.ponerAccion(v, icono, si ? Ui.ACENTO : Ui.TEXTO); }

    private void reloj() {
        if (arrastra || !AudioServicio.activo()) return;
        long p = AudioServicio.pos(), d = AudioServicio.dur();
        barra.setMax((int) Math.max(1, d)); barra.setKeyProgressIncrement(15_000); barra.setProgress((int) p); // el maximo cambia el paso, por eso se fija despues
        va.setText(AudioServicio.cargando() ? "Cargando…" : Podcasts.reloj(p)); falta.setText(d > 0 ? "-" + Podcasts.reloj(d - p) : "");
        String s = AudioServicio.dormirEn(); if (s != null) dor.setText(s);
    }
}
