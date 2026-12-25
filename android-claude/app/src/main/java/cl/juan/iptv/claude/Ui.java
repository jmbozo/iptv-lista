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
    // Identidad "carta de ajuste": noche indigo, amarillo de señal, texto blanco fosforo y la tira de 7 barras de color como firma.
    static final int FONDO = 0xFF0B0E2A, LATERAL = 0xFF0F1336, PANEL = 0xFF171C4A, SELECCION = 0xFF2A3180, ACENTO = 0xFFF2C230, SOBRE = 0xFF14122B, MAGENTA = 0xFFE2467F, TEXTO = 0xFFF1EEDC, SUAVE = 0xFF9AA0C8;
    static final android.graphics.Typeface TITULO = android.graphics.Typeface.create("serif", android.graphics.Typeface.BOLD);        // titulos: serif de cine
    static final android.graphics.Typeface LECTURA = android.graphics.Typeface.create("serif", android.graphics.Typeface.NORMAL);   // sinopsis
    static final android.graphics.Typeface COND = android.graphics.Typeface.create("sans-serif-condensed", android.graphics.Typeface.NORMAL); // datos y etiquetas

    /** La firma: siete barras de color, como la carta de ajuste de la television. */
    static final class Barras extends android.graphics.drawable.Drawable {
        static final int[] COLORES = {0xFFE8E4D0, 0xFFF2C230, 0xFF3FD0E0, 0xFF43C27A, 0xFFE2467F, 0xFFE5483C, 0xFF4E5BD8};
        private final android.graphics.Paint p = new android.graphics.Paint();
        @Override public void draw(android.graphics.Canvas c) {
            android.graphics.Rect b = getBounds(); float w = b.width() / (float) COLORES.length;
            for (int i = 0; i < COLORES.length; i++) { p.setColor(COLORES[i]); c.drawRect(b.left + i * w, b.top, b.left + (i + 1) * w, b.bottom, p); }
        }
        @Override public void setAlpha(int a) { }
        @Override public void setColorFilter(android.graphics.ColorFilter f) { }
        @Override public int getOpacity() { return android.graphics.PixelFormat.OPAQUE; }
    }
    static View barras(Context c) { View v = new View(c); v.setBackground(new Barras()); return v; }

    /** Marca del boton activo de la barra inferior: una linea amarilla arriba. */
    static android.graphics.drawable.Drawable lineaSuperior(Context c) {
        GradientDrawable g = new GradientDrawable(); g.setColor(ACENTO);
        android.graphics.drawable.LayerDrawable l = new android.graphics.drawable.LayerDrawable(new android.graphics.drawable.Drawable[]{g});
        l.setLayerGravity(0, Gravity.TOP); l.setLayerHeight(0, dp(c, 3));
        return l;
    }

    static int dp(Context c, float v) { return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, c.getResources().getDisplayMetrics()); }

    static StateListDrawable fondo(Context c, boolean sel, float radio) {
        StateListDrawable s = new StateListDrawable();
        radio = Math.min(radio, 5); // esquinas casi rectas: la identidad es de pantalla, no de pastilla
        GradientDrawable f = new GradientDrawable(); f.setColor(ACENTO); f.setCornerRadius(dp(c, radio));
        GradientDrawable n = new GradientDrawable(); n.setColor(sel ? SELECCION : PANEL); n.setCornerRadius(dp(c, radio));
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
