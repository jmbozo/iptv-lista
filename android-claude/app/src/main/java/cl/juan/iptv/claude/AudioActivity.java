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
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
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
    private static final int[] RELOJ = {15, 30, 45, 60, -1};
    private TextView cuando; private TextView[] fichas; private View negro; private String modo = ""; private boolean trago; // solo para dormir
    private final Runnable oscurecer = () -> { if (AudioServicio.activo() && negro != null) { negro.setVisibility(View.VISIBLE); negro.animate().alpha(1f).setDuration(2500).start(); } };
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
        final Datos.Canal pod = AudioServicio.pod(); modo = pod.z; final boolean noche = !modo.isEmpty(), sinFin = pod.sinFin(), suelto = pod.suelto(), bajita = ancha && alto < 420;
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
        LinearLayout.LayoutParams p0 = new LinearLayout.LayoutParams(dp(72), dp(72)); p0.setMargins(dp(28), 0, dp(28), 0);
        if (suelto) { cs.addView(new View(this), new LinearLayout.LayoutParams(dp(56), dp(56))); cs.addView(play, p0); cs.addView(AudioServicio.haySiguiente() ? otra() : new View(this), new LinearLayout.LayoutParams(dp(56), dp(56))); }
        else { cs.addView(salto(R.drawable.ic_atras, "15", "Retroceder 15 segundos", -AudioServicio.ATRAS)); cs.addView(play, p0); cs.addView(salto(R.drawable.ic_adelante, "30", "Avanzar 30 segundos", AudioServicio.ADELANTE)); }

        LinearLayout as = new LinearLayout(this);
        vel = Ui.accion(this, R.drawable.ic_velocidad, "Velocidad"); vel.setOnClickListener(v -> elegirVel());
        sil = Ui.accion(this, R.drawable.ic_silencio, "Saltar silencios"); sil.setOnClickListener(v -> { AudioServicio.silencios(!mem.silencios()); pintar(); });
        dor = Ui.accion(this, R.drawable.ic_dormir, "Apagar en"); dor.setOnClickListener(v -> elegirDormir());
        sig = Ui.accion(this, R.drawable.ic_siguiente, "Siguiente"); sig.setOnClickListener(v -> AudioServicio.siguiente());
        for (View v : noche ? new View[]{vel, sil, sig} : new View[]{vel, sil, dor, sig}) as.addView(v, new LinearLayout.LayoutParams(0, W, 1));

        col.addView(titulo); col.addView(de); col.addView(aviso); if (!sinFin) { col.addView(barra, new LinearLayout.LayoutParams(M, W)); col.addView(ts); }
        col.addView(cs, new LinearLayout.LayoutParams(M, W)); if (noche) col.addView(temporizador(!suelto), new LinearLayout.LayoutParams(M, W)); if (!suelto && !(noche && bajita)) col.addView(as, new LinearLayout.LayoutParams(M, W));
        if (ancha) {
            int lado = dp(Math.min(alto - 120, an * 2 / 5)); LinearLayout f = new LinearLayout(this); f.setGravity(Gravity.CENTER_VERTICAL); f.setPadding(dp(48), dp(24), dp(24), dp(24)); f.setClipChildren(false);
            f.addView(tapa, new LinearLayout.LayoutParams(lado, lado)); LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, W, 1); p.leftMargin = dp(40); f.addView(col, p); raiz.addView(f, new FrameLayout.LayoutParams(M, M));
        } else {
            int lado = dp(Math.max(160, Math.min(an - 80, alto - (sinFin ? 400 : noche && !suelto ? 510 : 430)))); LinearLayout f = new LinearLayout(this); f.setOrientation(LinearLayout.VERTICAL); f.setGravity(Gravity.CENTER_HORIZONTAL | Gravity.BOTTOM); f.setPadding(0, dp(56), 0, dp(24));
            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(lado, lado); p.bottomMargin = dp(28); f.addView(tapa, p); f.addView(col, new LinearLayout.LayoutParams(M, W)); raiz.addView(f, new FrameLayout.LayoutParams(M, M));
        }
        if (Ui.celular(this)) {
            ImageView v = new ImageView(this); v.setImageDrawable(Ui.icono(this, R.drawable.ic_volver, Ui.TEXTO, 24)); v.setScaleType(ImageView.ScaleType.CENTER); v.setContentDescription("Volver"); v.setBackground(Ui.tocable(this, 0, 24)); v.setClickable(true); v.setFocusable(true); v.setOnClickListener(x -> onBackPressed());
            FrameLayout.LayoutParams vp = new FrameLayout.LayoutParams(dp(48), dp(48)); vp.setMargins(dp(4), dp(4), 0, 0); raiz.addView(v, vp);
        }
        negro = null; if (noche && !Ui.celular(this)) { negro = new View(this); negro.setBackgroundColor(0xFA000000); negro.setAlpha(0f); negro.setVisibility(View.GONE); raiz.addView(negro, new FrameLayout.LayoutParams(M, M)); }
        setContentView(raiz); play.requestFocus();
    }

    private View otra() { ImageView v = new ImageView(this); v.setImageDrawable(Ui.icono(this, R.drawable.ic_siguiente, Ui.TEXTO, 30)); v.setScaleType(ImageView.ScaleType.CENTER); v.setContentDescription("Siguiente"); v.setBackground(Ui.tocable(this, 0, 28)); v.setFocusable(true); v.setClickable(true); v.setOnClickListener(x -> AudioServicio.siguiente()); return v; }

    // ---- para dormir ----
    /** Los minutos a la vista: un toque lo elige y otro lo quita. No parte solo. */
    private View temporizador(boolean alTerminar) {
        LinearLayout c = new LinearLayout(this); c.setOrientation(LinearLayout.VERTICAL); c.setClipChildren(false); c.setPadding(0, 0, 0, dp(12));
        cuando = Ui.texto(this, "", Ui.DATO, Ui.LECTURA, false); cuando.setGravity(Gravity.CENTER); cuando.setPadding(0, 0, 0, dp(10)); c.addView(cuando, new LinearLayout.LayoutParams(M, W));
        LinearLayout f = new LinearLayout(this); f.setGravity(Gravity.CENTER); f.setClipChildren(false); String[] t = {"15 min", "30 min", "45 min", "1 hora", "Al final"}; fichas = new TextView[alTerminar ? 5 : 4];
        for (int k = 0; k < fichas.length; k++) {
            final int m = RELOJ[k]; TextView v = Ui.ficha(this, t[k], false); v.setPadding(0, 0, 0, 0); v.setMinHeight(dp(44)); v.setOnClickListener(x -> AudioServicio.dormir(AudioServicio.dormirElegido() == m ? 0 : m));
            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, W, 1); p.setMargins(dp(3), 0, dp(3), 0); f.addView(v, p); fichas[k] = v;
        }
        c.addView(f, new LinearLayout.LayoutParams(M, W)); return c;
    }
    private void pintarReloj() {
        if (modo.isEmpty() || cuando == null) return;
        String s = AudioServicio.dormirEn(); int e = s == null ? 0 : AudioServicio.dormirElegido(); cuando.setText(s == null ? "Apagar en" : e < 0 ? "Se apaga al terminar" : "Se apaga en " + s);
        for (int k = 0; k < fichas.length; k++) { boolean si = e == RELOJ[k]; if (fichas[k].isSelected() == si && fichas[k].getTag() != null) continue; fichas[k].setTag(1); fichas[k].setSelected(si); fichas[k].setTextColor(si ? Ui.SOBRE_ACENTO : Ui.TEXTO); fichas[k].setBackground(Ui.tocable(this, si ? Ui.ACENTO : Ui.PANEL2, 22)); }
    }
    /** En la TV la pantalla queda casi negra a los 20 segundos sin tocar nada; cualquier boton la devuelve. */
    private void velar() { ui.removeCallbacks(oscurecer); if (negro != null) ui.postDelayed(oscurecer, 20_000); }
    private boolean aclarar() { velar(); if (negro == null || negro.getVisibility() != View.VISIBLE) return false; negro.animate().cancel(); negro.setAlpha(0f); negro.setVisibility(View.GONE); return true; }
    @Override public boolean dispatchKeyEvent(KeyEvent e) {
        boolean baja = e.getAction() == KeyEvent.ACTION_DOWN; int c = e.getKeyCode(); boolean medio = c == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE || c == KeyEvent.KEYCODE_MEDIA_PLAY || c == KeyEvent.KEYCODE_MEDIA_PAUSE || c == KeyEvent.KEYCODE_MEDIA_STOP;
        if (baja && aclarar() && !medio) { trago = true; return true; } // el primer boton solo enciende la pantalla
        if (trago) { if (!baja) trago = false; return true; }
        return super.dispatchKeyEvent(e);
    }
    @Override public boolean dispatchTouchEvent(MotionEvent e) { return e.getAction() == MotionEvent.ACTION_DOWN && aclarar() || super.dispatchTouchEvent(e); }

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

    @Override protected void onStart() { super.onStart(); if (barra == null) return; AudioServicio.oir(oyente); pintar(); ui.post(paso); velar(); }
    @Override protected void onStop() { AudioServicio.dejar(oyente); ui.removeCallbacks(paso); aclarar(); ui.removeCallbacks(oscurecer); super.onStop(); }
    @Override public void onBackPressed() { if (!Ui.celular(this)) AudioServicio.cerrar(); super.onBackPressed(); }

    private void pintar() {
        if (!AudioServicio.activo()) { if (!isFinishing()) finish(); return; }
        Datos.Canal p = AudioServicio.pod(); if (!p.z.equals(modo)) { puesta = null; armar(); }
        titulo.setText(AudioServicio.cap().t); de.setText(p.sinFin() ? "Se repite sin fin" : p.t);
        if (!p.l.equals(puesta)) { puesta = p.l; Imagenes.grande(tapa, p.l); }
        boolean si = AudioServicio.sonando(); pintarReloj();
        if (si && !modo.isEmpty() && !Ui.celular(this)) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); // que el protector no encienda la pantalla con fotos
        play.setImageDrawable(Ui.icono(this, si ? R.drawable.ic_pausa : R.drawable.ic_play, Ui.SOBRE_ACENTO, 34)); play.setContentDescription(si ? "Pausa" : "Reproducir");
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
        String s = AudioServicio.dormirEn(); if (s != null) dor.setText(s); pintarReloj();
    }
}
