package cl.juan.iptv.claude;

import android.content.Context;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.StateListDrawable;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

/** Piezas visuales compartidas: colores, foco con animación, tarjetas con portada y barra de progreso. */
final class Ui {
    static final int FONDO = 0xFF0B1220, LATERAL = 0xFF0E1629, PANEL = 0xFF16213A, ACENTO = 0xFF2DD4BF, TEXTO = 0xFFE6EDF7, SUAVE = 0xFF8FA0BC;

    static int dp(Context c, float v) { return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, c.getResources().getDisplayMetrics()); }

    static StateListDrawable fondo(Context c, boolean sel, float radio) {
        StateListDrawable s = new StateListDrawable();
        GradientDrawable f = new GradientDrawable(); f.setColor(ACENTO); f.setCornerRadius(dp(c, radio));
        GradientDrawable n = new GradientDrawable(); n.setColor(sel ? 0xFF1F7A70 : PANEL); n.setCornerRadius(dp(c, radio));
        s.addState(new int[]{android.R.attr.state_focused}, f);
        s.addState(new int[]{android.R.attr.state_pressed}, f);
        s.addState(new int[]{}, n);
        return s;
    }

    /** Al enfocar con el control, el elemento crece un poco y pasa al frente. */
    static void conFoco(final View v, final float escala) {
        v.setOnFocusChangeListener((x, tiene) -> {
            x.animate().scaleX(tiene ? escala : 1f).scaleY(tiene ? escala : 1f).setDuration(120).start();
            x.setTranslationZ(tiene ? 12f : 0f);
        });
    }

    /** Cartel de IMDb (vertical) o logo de la lista (cuadrado). */
    static boolean esCartel(String l) { return l != null && l.contains("media-amazon.com"); }

    /** Tiene cartel o logo de verdad (una captura del video de archive.org no cuenta). */
    static boolean conPortada(String l) { return l != null && l.length() > 8 && !l.contains("archive.org/services/img"); }

    /** Imagen de una tarjeta. En las verticales, una foto apaisada llena la tarjeta recortada en vez de quedar como una franja. */
    static void imagen(final Tarjeta t, String url) {
        t.imagen.setScaleType(ImageView.ScaleType.FIT_CENTER);
        final ViewGroup.LayoutParams p = t.imagen.getLayoutParams();
        Imagenes.cargar(t.imagen, url, b -> t.imagen.setScaleType(p.height > p.width && b.getWidth() > b.getHeight() * 0.85f ? ImageView.ScaleType.CENTER_CROP : ImageView.ScaleType.FIT_CENTER));
    }

    static final class Tarjeta { LinearLayout raiz; ImageView imagen; TextView nombre; View barra; View barraFondo; }

    /** Tarjeta de 150x100 con portada, título y barra de progreso. */
    static Tarjeta tarjeta(Context c) { return tarjeta(c, false); }

    /** poster = true: tarjeta vertical de 112x168 para peliculas y series. */
    static Tarjeta tarjeta(Context c, boolean poster) { return tarjeta(c, poster, poster ? 112 : 150); }

    /** Tarjeta de ancho w (dp): cartel 2:3 o logo 3:2. La cuadricula de 3 columnas del celular la usa para ajustarse al ancho. */
    static Tarjeta tarjeta(Context c, boolean poster, int w) {
        final int h = poster ? w * 3 / 2 : w * 2 / 3;
        Tarjeta t = new Tarjeta();
        LinearLayout f = new LinearLayout(c);
        f.setOrientation(LinearLayout.VERTICAL); f.setGravity(Gravity.CENTER_HORIZONTAL);
        f.setPadding(dp(c, 6), dp(c, 6), dp(c, 6), dp(c, 6)); f.setFocusable(true); f.setClickable(true);
        f.setBackground(fondo(c, false, 10));
        t.imagen = new ImageView(c);
        t.imagen.setScaleType(ImageView.ScaleType.FIT_CENTER);
        f.addView(t.imagen, new LinearLayout.LayoutParams(dp(c, w), dp(c, h)));
        t.barraFondo = new View(c); t.barraFondo.setBackgroundColor(0x33FFFFFF);
        LinearLayout.LayoutParams bp = new LinearLayout.LayoutParams(dp(c, w), dp(c, 3));
        bp.topMargin = dp(c, 3); f.addView(t.barraFondo, bp);
        t.nombre = new TextView(c);
        t.nombre.setTextColor(TEXTO); t.nombre.setTextSize(13); t.nombre.setMaxLines(2); t.nombre.setGravity(Gravity.CENTER_HORIZONTAL);
        t.nombre.setEllipsize(android.text.TextUtils.TruncateAt.END);
        f.addView(t.nombre, new LinearLayout.LayoutParams(dp(c, w), ViewGroup.LayoutParams.WRAP_CONTENT));
        t.raiz = f;
        conFoco(f, 1.08f);
        return t;
    }

    /** Muestra la barra de progreso (0 a 1) sobre el fondo de la barra. */
    static void progreso(Tarjeta t, float p) {
        Context c = t.raiz.getContext();
        t.barraFondo.setVisibility(p > 0 ? View.VISIBLE : View.INVISIBLE);
        t.barraFondo.setBackground(null);
        if (p > 0) {
            GradientDrawable fondo = new GradientDrawable(); fondo.setColor(0x33FFFFFF);
            android.graphics.drawable.ClipDrawable clip = new android.graphics.drawable.ClipDrawable(new android.graphics.drawable.ColorDrawable(ACENTO), Gravity.START, android.graphics.drawable.ClipDrawable.HORIZONTAL);
            clip.setLevel((int) (p * 10000));
            t.barraFondo.setBackground(new android.graphics.drawable.LayerDrawable(new android.graphics.drawable.Drawable[]{fondo, clip}));
        }
    }
}
