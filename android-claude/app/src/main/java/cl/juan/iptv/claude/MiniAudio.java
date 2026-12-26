package cl.juan.iptv.claude;

import android.content.Context;
import android.content.Intent;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

/** Barra de lo que esta sonando, sobre el menu del celular: tocarla abre el reproductor. Aparece y se va sola. */
final class MiniAudio extends LinearLayout {
    static final int ALTO = 64;
    private final ImageView tapa, boton; private final TextView t, s; private final View barra;
    private final Runnable cambio; private String puesta;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final Runnable paso = new Runnable() { @Override public void run() { avance(); ui.postDelayed(this, 1000); } };

    /** cambio: se llama cuando aparece o desaparece. */
    MiniAudio(Context c, Runnable cambio) {
        super(c); this.cambio = cambio; setOrientation(VERTICAL); setBackgroundColor(Ui.PANEL); setVisibility(GONE); setClickable(true); setOnClickListener(v -> c.startActivity(new Intent(c, AudioActivity.class)));
        barra = new View(c); addView(barra, new LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(c, 2)));
        LinearLayout f = new LinearLayout(c); f.setGravity(Gravity.CENTER_VERTICAL); f.setPadding(Ui.dp(c, 8), 0, Ui.dp(c, 4), 0);
        tapa = new ImageView(c); tapa.setScaleType(ImageView.ScaleType.CENTER_CROP); tapa.setBackground(Ui.forma(c, Ui.PANEL2, 6)); tapa.setClipToOutline(true); f.addView(tapa, new LayoutParams(Ui.dp(c, 46), Ui.dp(c, 46)));
        LinearLayout x = new LinearLayout(c); x.setOrientation(VERTICAL); t = Ui.linea(Ui.texto(c, "", Ui.DATO, Ui.TEXTO, true)); s = Ui.linea(Ui.texto(c, "", Ui.MINI, Ui.SUAVE, false)); s.setPadding(0, Ui.dp(c, 4), 0, 0); x.addView(t); x.addView(s);
        LayoutParams xp = new LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1); xp.leftMargin = Ui.dp(c, 12); f.addView(x, xp);
        boton = redondo(c, R.drawable.ic_pausa, "Pausa"); boton.setOnClickListener(v -> AudioServicio.alternar()); f.addView(boton, new LayoutParams(Ui.dp(c, 48), Ui.dp(c, 48)));
        ImageView q = redondo(c, R.drawable.ic_cerrar, "Cerrar el reproductor"); q.setOnClickListener(v -> AudioServicio.cerrar()); f.addView(q, new LayoutParams(Ui.dp(c, 48), Ui.dp(c, 48)));
        addView(f, new LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
    }

    private static ImageView redondo(Context c, int icono, String que) {
        ImageView v = new ImageView(c); v.setImageDrawable(Ui.icono(c, icono, Ui.TEXTO, 24)); v.setScaleType(ImageView.ScaleType.CENTER); v.setContentDescription(que); v.setBackground(Ui.tocable(c, 0, 24)); v.setFocusable(true); v.setClickable(true); return v;
    }

    private final Runnable oyente = this::pintar;
    @Override protected void onAttachedToWindow() { super.onAttachedToWindow(); AudioServicio.oir(oyente); post(oyente); ui.post(paso); }
    @Override protected void onDetachedFromWindow() { AudioServicio.dejar(oyente); ui.removeCallbacks(paso); super.onDetachedFromWindow(); }

    private void avance() { if (getVisibility() == VISIBLE && AudioServicio.dur() > 0) barra.setBackground(Ui.avance(Math.min(1f, AudioServicio.pos() / (float) AudioServicio.dur()))); }

    private void pintar() {
        boolean ver = AudioServicio.activo(), antes = getVisibility() == VISIBLE;
        setVisibility(ver ? VISIBLE : GONE); if (ver != antes && cambio != null) cambio.run();
        if (!ver) return;
        Datos.Canal p = AudioServicio.pod(); t.setText(AudioServicio.cap().t); s.setText(AudioServicio.aviso() != null ? "No se puede escuchar ahora" : p.t);
        if (!p.l.equals(puesta)) { puesta = p.l; Imagenes.cargar(tapa, p.l); }
        boolean si = AudioServicio.sonando(); boton.setImageDrawable(Ui.icono(getContext(), si ? R.drawable.ic_pausa : R.drawable.ic_play, Ui.TEXTO, 24)); boton.setContentDescription(si ? "Pausa" : "Seguir"); avance();
    }
}
