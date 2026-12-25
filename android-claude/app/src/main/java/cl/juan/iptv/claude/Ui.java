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
    static boolean esCartel(String l) { return l != null && (l.contains("media-amazon.com") || l.contains("tmdb.org/t/p/") || l.contains("themoviedb.org/t/p/")); }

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
        t.imagen.setBackground(new Cartel(t.raiz.getContext(), titulo));
        // El logo de un canal suele ser transparente: al cargar se quita la portada dibujada de atras.
        Imagenes.cargar(t.imagen, hay ? url : null, vod ? null : b -> t.imagen.setBackground(null));
    }

    /** Celular en cualquier posicion. Una TV 1080p mide 960x540 dp, por eso se descarta por tipo de equipo y no solo por tamaño. */
    static boolean celular(Context c) {
        android.content.res.Configuration g = c.getResources().getConfiguration();
        boolean tv = (g.uiMode & android.content.res.Configuration.UI_MODE_TYPE_MASK) == android.content.res.Configuration.UI_MODE_TYPE_TELEVISION
                || c.getPackageManager().hasSystemFeature("android.software.leanback");
        return !tv && g.smallestScreenWidthDp < 600;
    }

    /** Canal en una linea: logo, nombre, lo que dan ahora y cuanto lleva. */
    static final class FilaCanal { LinearLayout raiz; ImageView logo, estrella; TextView nombre, sub; View barra; }

    static FilaCanal filaCanal(Context c) {
        final int M = ViewGroup.LayoutParams.MATCH_PARENT, W = ViewGroup.LayoutParams.WRAP_CONTENT;
        FilaCanal f = new FilaCanal();
        f.raiz = new LinearLayout(c); f.raiz.setGravity(Gravity.CENTER_VERTICAL); f.raiz.setMinimumHeight(dp(c, 64));
        f.raiz.setPadding(dp(c, 6), dp(c, 6), dp(c, 10), dp(c, 6)); f.raiz.setFocusable(true); f.raiz.setClickable(true);
        f.logo = new ImageView(c); f.logo.setScaleType(ImageView.ScaleType.FIT_CENTER); f.logo.setClipToOutline(true);
        f.raiz.addView(f.logo, new LinearLayout.LayoutParams(dp(c, 78), dp(c, 52)));
        LinearLayout t = new LinearLayout(c); t.setOrientation(LinearLayout.VERTICAL);
        f.nombre = new TextView(c); f.nombre.setTextSize(15); f.nombre.setTypeface(null, android.graphics.Typeface.BOLD);
        f.sub = new TextView(c); f.sub.setTextSize(13); f.sub.setTextColor(SUAVE);
        for (TextView x : new TextView[]{f.nombre, f.sub}) { x.setSingleLine(true); x.setEllipsize(android.text.TextUtils.TruncateAt.END); t.addView(x); }
        f.barra = new View(c);
        LinearLayout.LayoutParams bp = new LinearLayout.LayoutParams(M, dp(c, 3)); bp.topMargin = dp(c, 5); t.addView(f.barra, bp);
        LinearLayout.LayoutParams tp = new LinearLayout.LayoutParams(0, W, 1); tp.leftMargin = dp(c, 12); f.raiz.addView(t, tp);
        f.estrella = new ImageView(c); f.estrella.setImageResource(R.drawable.ic_estrella_llena); f.estrella.setColorFilter(ACENTO);
        LinearLayout.LayoutParams ep = new LinearLayout.LayoutParams(dp(c, 18), dp(c, 18)); ep.leftMargin = dp(c, 10); f.raiz.addView(f.estrella, ep);
        f.raiz.setTag(f);
        f.raiz.setLayoutParams(new androidx.recyclerview.widget.RecyclerView.LayoutParams(M, W));
        return f;
    }

    /** otro: texto cuando el canal no tiene guia (pais o categoria). */
    static void llenarFila(FilaCanal f, Datos.Canal c, boolean favorito, boolean sonando, String otro) {
        Context x = f.raiz.getContext();
        f.nombre.setText(c.t); f.nombre.setTextColor(sonando ? ACENTO : TEXTO);
        f.estrella.setVisibility(favorito ? View.VISIBLE : View.GONE);
        StateListDrawable s = new StateListDrawable();
        GradientDrawable p = new GradientDrawable(); p.setColor(0xFF24344F); p.setCornerRadius(dp(x, 12));
        GradientDrawable n = new GradientDrawable(); n.setColor(sonando ? PANEL : 0); n.setCornerRadius(dp(x, 12));
        s.addState(new int[]{android.R.attr.state_pressed}, p); s.addState(new int[]{android.R.attr.state_focused}, p); s.addState(new int[]{}, n);
        f.raiz.setBackground(s);
        logo(f.logo, c, 6);
        Guia.Programa g = Guia.ahora(c);
        f.sub.setText(g != null ? g.titulo : otro);
        f.sub.setVisibility(g == null && (otro == null || otro.isEmpty()) ? View.GONE : View.VISIBLE);
        f.barra.setVisibility(g != null ? View.VISIBLE : View.GONE);
        if (g != null) f.barra.setBackground(avance(g.avance()));
    }

    /** Logo entero sobre un recuadro; mientras no carga (o si no hay) se ven las iniciales del canal. */
    static void logo(final ImageView v, Datos.Canal c, int aire) {
        final Context x = v.getContext(); int p = dp(x, aire); v.setPadding(p, p, p, p);
        v.setBackground(new Cartel(x, c.t).iniciales());
        Imagenes.cargar(v, conPortada(c.l) ? c.l : null, b -> { GradientDrawable g = new GradientDrawable(); g.setColor(PANEL); g.setCornerRadius(dp(x, 8)); v.setBackground(g); });
    }

    static android.graphics.drawable.Drawable avance(float p) {
        android.graphics.drawable.ClipDrawable clip = new android.graphics.drawable.ClipDrawable(new android.graphics.drawable.ColorDrawable(ACENTO), Gravity.START, android.graphics.drawable.ClipDrawable.HORIZONTAL);
        clip.setLevel((int) (p * 10000));
        return new android.graphics.drawable.LayerDrawable(new android.graphics.drawable.Drawable[]{new android.graphics.drawable.ColorDrawable(0x33FFFFFF), clip});
    }

    static final class Tarjeta { LinearLayout raiz; ImageView imagen; TextView nombre, nota; View barraFondo; }

    static final int DORADO = 0xFFFFC83D;

    /** Insignia con la calificacion en la esquina del cartel; sin nota no ocupa lugar. */
    static void nota(Tarjeta t, Datos.Canal c) {
        boolean hay = c != null && c.nota > 0;
        t.nota.setVisibility(hay ? View.VISIBLE : View.GONE);
        if (hay) { t.nota.setText(c.estrellas()); t.nota.setContentDescription("Calificación " + c.nota / 10 + "," + c.nota % 10 + " de 10"); }
    }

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
        t.nota = new TextView(c);
        t.nota.setTextColor(DORADO); t.nota.setTextSize(11); t.nota.setTypeface(null, android.graphics.Typeface.BOLD); t.nota.setSingleLine(true);
        t.nota.setPadding(dp(c, 6), dp(c, 2), dp(c, 6), dp(c, 2)); t.nota.setVisibility(View.GONE);
        GradientDrawable nf = new GradientDrawable(); nf.setColor(0xD90B1220); nf.setCornerRadius(dp(c, 8)); t.nota.setBackground(nf);
        android.widget.FrameLayout.LayoutParams np = new android.widget.FrameLayout.LayoutParams(W, W, Gravity.TOP | Gravity.END); np.setMargins(0, dp(c, 6), dp(c, 6), 0);
        caja.addView(t.nota, np);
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
