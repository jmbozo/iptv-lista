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

    /** Imagen que siempre conserva la misma proporcion (alto = ancho x r), sea cual sea la foto. */
    static final class Portada extends ImageView {
        private final float r;
        Portada(Context c, float r) { super(c); this.r = r; }
        @Override protected void onMeasure(int w, int h) { int a = MeasureSpec.getSize(w); setMeasuredDimension(a, Math.round(a * r)); }
    }

    /** Peliculas y series: la imagen llena la tarjeta. Canales: el logo entero, con aire alrededor. */
    static void imagen(Tarjeta t, String url, boolean vod, String titulo) {
        t.imagen.setScaleType(vod ? ImageView.ScaleType.CENTER_CROP : ImageView.ScaleType.FIT_CENTER);
        int p = vod ? 0 : dp(t.raiz.getContext(), 12);
        t.imagen.setPadding(p, p, p, p);
        // Sin cartel (o si el enlace no carga) queda la portada dibujada. Una captura del video nunca se usa como portada.
        boolean hay = conPortada(url);
        t.imagen.setBackground(vod || !hay ? new Cartel(t.raiz.getContext(), titulo) : null);
        Imagenes.cargar(t.imagen, hay ? url : null);
    }

    static final class Tarjeta { LinearLayout raiz; ImageView imagen; TextView nombre; View barraFondo; }

    static final int ANCHO_CARTEL = 112, ANCHO_CANAL = 150;

    /**
     * Tarjeta unica de toda la app: imagen de borde a borde (cartel 2:3 o canal 3:2) y titulo de dos lineas fijas, para que todas midan lo mismo.
     * w en dp; 0 = ocupa el ancho de su columna.
     */
    static Tarjeta tarjeta(Context c, boolean poster, int w) {
        Tarjeta t = new Tarjeta();
        final int M = ViewGroup.LayoutParams.MATCH_PARENT, W = ViewGroup.LayoutParams.WRAP_CONTENT;
        LinearLayout f = new LinearLayout(c);
        f.setOrientation(LinearLayout.VERTICAL); f.setFocusable(true); f.setClickable(true);
        f.setBackground(fondo(c, false, 10)); f.setClipToOutline(true);
        // La imagen tapa el fondo, asi que el foco del control se marca con un borde encima.
        GradientDrawable borde = new GradientDrawable(); borde.setColor(0); borde.setCornerRadius(dp(c, 10)); borde.setStroke(dp(c, 3), ACENTO);
        StateListDrawable foco = new StateListDrawable(); foco.addState(new int[]{android.R.attr.state_focused}, borde); foco.addState(new int[]{}, new android.graphics.drawable.ColorDrawable(0));
        f.setForeground(foco);
        android.widget.FrameLayout caja = new android.widget.FrameLayout(c);
        t.imagen = new Portada(c, poster ? 1.5f : 2f / 3f);
        caja.addView(t.imagen, new android.widget.FrameLayout.LayoutParams(M, W));
        t.barraFondo = new View(c);
        caja.addView(t.barraFondo, new android.widget.FrameLayout.LayoutParams(M, dp(c, 4), Gravity.BOTTOM));
        f.addView(caja, new LinearLayout.LayoutParams(M, W));
        t.nombre = new TextView(c);
        t.nombre.setTextColor(TEXTO); t.nombre.setTextSize(12); t.nombre.setLines(2); t.nombre.setPadding(dp(c, 7), dp(c, 5), dp(c, 7), dp(c, 6));
        t.nombre.setEllipsize(android.text.TextUtils.TruncateAt.END);
        f.addView(t.nombre, new LinearLayout.LayoutParams(M, W));
        t.raiz = f;
        f.setLayoutParams(new androidx.recyclerview.widget.RecyclerView.LayoutParams(w > 0 ? dp(c, w) : M, W));
        conFoco(f, 1.06f);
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
