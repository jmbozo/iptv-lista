package cl.juan.iptv.claude;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.LayerDrawable;
import android.graphics.drawable.StateListDrawable;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * Sistema de diseño de la app. Todas las vistas usan estas piezas y estas medidas; ninguna define las suyas.
 *  - Color: turquesa solo para la accion principal, lo elegido y el avance; dorado solo para la calificacion.
 *  - Letra: seis tamaños (PORTADA, TITULO, SECCION, CUERPO, DATO, MINI).
 *  - Espacio: margen lateral unico (MARGEN) y separacion de 8 dp entre piezas.
 *  - Esquinas: RADIO (8 dp) en todo; las fichas de filtro son pildoras.
 */
final class Ui {
    static final int FONDO = 0xFF0B1220, PANEL = 0xFF16213A, PANEL2 = 0xFF22304D, ACENTO = 0xFF2DD4BF, SOBRE_ACENTO = 0xFF06231F,
            TEXTO = 0xFFF1F5FB, LECTURA = 0xFFC9D3E3, SUAVE = 0xFF9DACC4, DORADO = 0xFFFFC83D, NADA = 0x000B1220;
    static final float PORTADA = 28, TITULO = 20, SECCION = 18, CUERPO = 16, DATO = 14, MINI = 12;
    static final int MARGEN = 16, RADIO = 8, ANCHO_CARTEL = 112, ANCHO_CANAL = 160, ANCHO_PODCAST = 136;
    private static final int M = ViewGroup.LayoutParams.MATCH_PARENT, W = ViewGroup.LayoutParams.WRAP_CONTENT;

    static int dp(Context c, float v) { return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, c.getResources().getDisplayMetrics()); }

    // ---- formas ----
    static GradientDrawable forma(Context c, int color, float radio) { GradientDrawable g = new GradientDrawable(); g.setColor(color); g.setCornerRadius(dp(c, radio)); return g; }

    /** Fondo de todo lo que se puede tocar: al enfocar con el control aparece un borde claro, siempre el mismo. */
    static StateListDrawable tocable(Context c, int color, float radio) {
        GradientDrawable foco = forma(c, color == 0 ? PANEL : color, radio); foco.setStroke(dp(c, 3), TEXTO);
        StateListDrawable s = new StateListDrawable();
        s.addState(new int[]{android.R.attr.state_focused}, foco);
        s.addState(new int[]{android.R.attr.state_pressed}, forma(c, color == ACENTO ? 0xFF22B3A1 : PANEL2, radio));
        s.addState(new int[]{}, forma(c, color, radio));
        return s;
    }

    static GradientDrawable velo(GradientDrawable.Orientation o, int... colores) { return new GradientDrawable(o, colores); }

    /** Al enfocar con el control, el elemento crece un poco y pasa al frente. */
    static void conFoco(final View v, final float escala) {
        v.setOnFocusChangeListener((x, tiene) -> {
            x.animate().scaleX(tiene ? escala : 1f).scaleY(tiene ? escala : 1f).setDuration(120).start();
            x.setTranslationZ(tiene ? 12f : 0f);
        });
    }

    // ---- textos y botones ----
    static TextView texto(Context c, CharSequence t, float letra, int color, boolean fuerte) {
        TextView v = new TextView(c); v.setText(t); v.setTextSize(letra); v.setTextColor(color); v.setIncludeFontPadding(false);
        if (fuerte) v.setTypeface(Typeface.DEFAULT_BOLD);
        return v;
    }
    static TextView linea(TextView v) { v.setSingleLine(true); v.setEllipsize(TextUtils.TruncateAt.END); return v; }

    static Drawable icono(Context c, int res, int color, int lado) {
        Drawable d = c.getResources().getDrawable(res, null).mutate(); d.setTint(color); d.setBounds(0, 0, dp(c, lado), dp(c, lado)); return d;
    }

    /** Boton de 44 dp con icono y texto. Uno solo por vista es el principal. */
    static TextView boton(Context c, String t, int icono, boolean principal) {
        TextView v = texto(c, t, CUERPO, principal ? SOBRE_ACENTO : TEXTO, true);
        v.setGravity(Gravity.CENTER); v.setSingleLine(true); v.setMinHeight(dp(c, 44)); v.setPadding(dp(c, 18), 0, dp(c, 22), 0);
        v.setBackground(tocable(c, principal ? ACENTO : PANEL2, RADIO)); v.setFocusable(true); v.setClickable(true);
        ponerIcono(v, icono);
        conFoco(v, 1.05f);
        return v;
    }
    /** Boton que ocupa todo el ancho disponible: icono y texto van juntos al centro (un icono compuesto se iria al borde). */
    static TextView alCentro(final TextView v) {
        v.addOnLayoutChangeListener((x, a, b, c, d, e, f, g, h) -> {
            int lado = Math.max(0, (c - a - Math.round(v.getPaint().measureText(v.getText().toString())) - dp(v.getContext(), 28)) / 2);
            if (v.getPaddingLeft() != lado) v.post(() -> v.setPadding(lado, 0, 0, 0));
        });
        v.setGravity(Gravity.CENTER_VERTICAL | Gravity.START);
        return v;
    }
    /** En la TV las acciones secundarias van solo con icono: cuadradas y en la misma linea que la principal. */
    static TextView soloIcono(TextView v) {
        Context c = v.getContext(); v.setContentDescription(v.getText()); v.setText(""); v.setMinWidth(dp(c, 44)); v.setPadding(dp(c, 11), 0, dp(c, 5), 0); // 11 + 22 del icono + 6 de separacion + 5
        return v;
    }
    static void ponerIcono(TextView v, int icono) {
        v.setCompoundDrawables(icono(v.getContext(), icono, v.getCurrentTextColor(), 22), null, null, null); v.setCompoundDrawablePadding(dp(v.getContext(), 6));
    }

    /** Accion secundaria: icono y, debajo, su nombre. */
    static TextView accion(Context c, int icono, String t) {
        TextView v = linea(texto(c, t, MINI, TEXTO, false)); v.setGravity(Gravity.CENTER); v.setPadding(0, dp(c, 8), 0, dp(c, 8));
        v.setCompoundDrawablePadding(dp(c, 6)); v.setBackground(tocable(c, 0, RADIO)); v.setFocusable(true); v.setClickable(true); v.setContentDescription(t);
        ponerAccion(v, icono, TEXTO);
        return v;
    }
    static void ponerAccion(TextView v, int icono, int color) { v.setCompoundDrawables(null, icono(v.getContext(), icono, color, 24), null, null); }

    /** Ficha de filtro. La elegida va en claro, para no competir con el turquesa del boton principal. */
    static TextView ficha(Context c, String t, boolean sel) {
        TextView v = texto(c, t, DATO, sel ? FONDO : TEXTO, sel); v.setSingleLine(true); v.setGravity(Gravity.CENTER); v.setMinHeight(dp(c, 34));
        v.setPadding(dp(c, 14), 0, dp(c, 14), 0); v.setBackground(tocable(c, sel ? TEXTO : PANEL, 17)); v.setFocusable(true); v.setClickable(true); v.setSelected(sel);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(W, W); p.rightMargin = dp(c, 8); v.setLayoutParams(p);
        return v;
    }

    /** Titulo de seccion, igual en todas las vistas. */
    static TextView seccion(Context c, String t) { return linea(texto(c, t, SECCION, TEXTO, true)); }

    /** Pestaña con linea inferior cuando esta elegida. */
    static TextView pestana(Context c, String t, boolean sel) {
        TextView v = texto(c, t, DATO, sel ? TEXTO : SUAVE, true); v.setSingleLine(true); v.setPadding(0, dp(c, 12), 0, dp(c, 12)); v.setFocusable(true); v.setClickable(true); v.setSelected(sel);
        if (sel) { LayerDrawable l = new LayerDrawable(new Drawable[]{new ColorDrawable(ACENTO)}); l.setLayerHeight(0, dp(c, 3)); l.setLayerGravity(0, Gravity.BOTTOM | Gravity.FILL_HORIZONTAL); v.setBackground(l); }
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(W, W); p.rightMargin = dp(c, 24); v.setLayoutParams(p);
        return v;
    }

    /** "★ 8,1  2026, Drama": la nota en dorado y el resto en suave. */
    static CharSequence datos(Datos.Canal c, String... partes) {
        StringBuilder s = new StringBuilder();
        for (String p : partes) if (p != null && !p.isEmpty()) s.append(s.length() > 0 ? ", " : "").append(p);
        if (c.subtitulada) s.append(s.length() > 0 ? ", " : "").append("subtitulada");
        if (c.nota <= 0) return s;
        String e = c.estrellas(); android.text.SpannableString r = new android.text.SpannableString(e + (s.length() > 0 ? "   " + s : ""));
        r.setSpan(new android.text.style.ForegroundColorSpan(DORADO), 0, e.length(), 0); r.setSpan(new android.text.style.StyleSpan(Typeface.BOLD), 0, e.length(), 0);
        return r;
    }

    static android.widget.EditText buscador(Context c) {
        android.widget.EditText v = new android.widget.EditText(c);
        v.setHint("Canal, película, serie o podcast"); v.setHintTextColor(SUAVE); v.setTextColor(TEXTO); v.setTextSize(CUERPO); v.setSingleLine(true); v.setMinHeight(dp(c, 48));
        v.setPadding(dp(c, 12), 0, dp(c, 12), 0); v.setBackground(tocable(c, PANEL, RADIO)); v.setCompoundDrawables(icono(c, R.drawable.ic_buscar, SUAVE, 22), null, null, null); v.setCompoundDrawablePadding(dp(c, 8));
        // En horizontal el teclado no debe tapar todo con su propia pantalla.
        v.setImeOptions(android.view.inputmethod.EditorInfo.IME_ACTION_SEARCH | android.view.inputmethod.EditorInfo.IME_FLAG_NO_EXTRACT_UI | android.view.inputmethod.EditorInfo.IME_FLAG_NO_FULLSCREEN);
        return v;
    }

    /** Imagen grande de un titulo con el velo que deja leer encima. Ancha: a la derecha (TV). Si no hay imagen horizontal usa el cartel. */
    static final class Fondo extends FrameLayout {
        private final ImageView im; private final View velo, propio; private final boolean ancha;
        Fondo(Context c, boolean ancha) {
            super(c); this.ancha = ancha; im = new ImageView(c); velo = new View(c); propio = new View(c); addView(propio); addView(im); addView(velo);
            GradientDrawable abajo = velo(GradientDrawable.Orientation.TOP_BOTTOM, ancha ? new int[]{NADA, NADA, FONDO} : new int[]{0x990B1220, NADA, 0x4D0B1220, 0xE60B1220, FONDO});
            velo.setBackground(ancha ? new LayerDrawable(new Drawable[]{velo(GradientDrawable.Orientation.LEFT_RIGHT, FONDO, 0x660B1220, NADA), abajo}) : abajo);
        }
        void poner(Datos.Canal c) {
            boolean h = c.fondo() != null, cartel = !h && ancha;
            im.setScaleType(ImageView.ScaleType.CENTER_CROP);
            velo.setVisibility(cartel ? GONE : VISIBLE); propio.setVisibility(cartel ? VISIBLE : GONE); tag = cartel; requestLayout();
            // Sin imagen horizontal: el fondo de la app detras del cartel, con el mismo velo.
            if (cartel && propio.getBackground() == null) propio.setBackground(new LayerDrawable(new Drawable[]{getContext().getResources().getDrawable(R.drawable.fondo, null),
                    velo(GradientDrawable.Orientation.LEFT_RIGHT, FONDO, 0x660B1220, NADA), velo(GradientDrawable.Orientation.TOP_BOTTOM, NADA, NADA, FONDO)}));
            im.setBackground(cartel ? forma(getContext(), PANEL, RADIO) : null); im.setClipToOutline(cartel);
            Imagenes.grande(im, h ? c.fondo() : conPortada(c.l) ? c.l : null);
        }
        private boolean tag;
        @Override protected void onMeasure(int w, int h) {
            int a = MeasureSpec.getSize(w), b = MeasureSpec.getSize(h); setMeasuredDimension(a, b);
            int ih = tag ? b * 4 / 5 : b, iw = tag ? ih * 2 / 3 : ancha ? Math.min(a, b * 16 / 9) : a;
            propio.measure(MeasureSpec.makeMeasureSpec(Math.min(a, b * 16 / 9), MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(b, MeasureSpec.EXACTLY));
            im.measure(MeasureSpec.makeMeasureSpec(iw, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(ih, MeasureSpec.EXACTLY)); velo.measure(MeasureSpec.makeMeasureSpec(iw, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(ih, MeasureSpec.EXACTLY));
        }
        @Override protected void onLayout(boolean ch, int l, int t, int r, int b) {
            int a = r - l, y = (b - t - im.getMeasuredHeight()) / 2, x = a - im.getMeasuredWidth() - (tag ? dp(getContext(), 48) : 0);
            propio.layout(a - propio.getMeasuredWidth(), 0, a, b - t);
            im.layout(x, y, x + im.getMeasuredWidth(), y + im.getMeasuredHeight()); velo.layout(x, y, x + im.getMeasuredWidth(), y + im.getMeasuredHeight());
        }
    }

    static void vestirReproductor(androidx.media3.ui.PlayerView v) {
        View b = v.findViewById(androidx.media3.ui.R.id.exo_progress);
        if (b instanceof androidx.media3.ui.DefaultTimeBar) { androidx.media3.ui.DefaultTimeBar t = (androidx.media3.ui.DefaultTimeBar) b; t.setPlayedColor(ACENTO); t.setScrubberColor(ACENTO); t.setBufferedColor(0x80FFFFFF); t.setUnplayedColor(0x40FFFFFF); }
    }

    // ---- imagenes ----
    /** Cartel vertical de verdad (no un logo ni una captura). */
    static boolean esCartel(String l) { return l != null && (l.contains("media-amazon.com") || l.contains("tmdb.org/t/p/") || l.contains("themoviedb.org/t/p/")); }

    /** Tiene cartel o logo de verdad (una captura del video de archive.org no cuenta). */
    static boolean conPortada(String l) { return l != null && l.length() > 8 && !l.contains("archive.org/services/img"); }

    /** Imagen que siempre conserva la misma proporcion (alto = ancho x r), sea cual sea la foto. */
    static final class Portada extends ImageView {
        private final float r;
        Portada(Context c, float r) { super(c); this.r = r; }
        @Override protected void onMeasure(int w, int h) { int a = MeasureSpec.getSize(w); setMeasuredDimension(a, Math.round(a * r)); }
    }

    /** Celular en cualquier posicion. Una TV 1080p mide 960x540 dp, por eso se descarta por tipo de equipo y no solo por tamaño. */
    static boolean celular(Context c) {
        android.content.res.Configuration g = c.getResources().getConfiguration();
        boolean tv = (g.uiMode & android.content.res.Configuration.UI_MODE_TYPE_MASK) == android.content.res.Configuration.UI_MODE_TYPE_TELEVISION
                || c.getPackageManager().hasSystemFeature("android.software.leanback");
        return !tv && g.smallestScreenWidthDp < 600;
    }

    // ---- canal en una linea ----
    /** Logo, nombre, lo que dan ahora y cuanto lleva. */
    static final class FilaCanal { LinearLayout raiz; ImageView logo, guardado; TextView nombre, sub; View barra; }

    static FilaCanal filaCanal(Context c) {
        FilaCanal f = new FilaCanal();
        f.raiz = new LinearLayout(c); f.raiz.setGravity(Gravity.CENTER_VERTICAL); f.raiz.setMinimumHeight(dp(c, 68));
        f.raiz.setPadding(dp(c, 8), dp(c, 8), dp(c, 8), dp(c, 8)); f.raiz.setFocusable(true); f.raiz.setClickable(true);
        f.logo = new ImageView(c); f.logo.setScaleType(ImageView.ScaleType.FIT_CENTER); f.logo.setClipToOutline(true);
        f.raiz.addView(f.logo, new LinearLayout.LayoutParams(dp(c, 84), dp(c, 52)));
        LinearLayout t = new LinearLayout(c); t.setOrientation(LinearLayout.VERTICAL);
        f.nombre = linea(texto(c, "", CUERPO, TEXTO, true)); f.sub = linea(texto(c, "", DATO, SUAVE, false)); f.sub.setPadding(0, dp(c, 4), 0, 0);
        t.addView(f.nombre); t.addView(f.sub);
        f.barra = new View(c); LinearLayout.LayoutParams bp = new LinearLayout.LayoutParams(M, dp(c, 3)); bp.topMargin = dp(c, 6); t.addView(f.barra, bp);
        LinearLayout.LayoutParams tp = new LinearLayout.LayoutParams(0, W, 1); tp.leftMargin = dp(c, 12); f.raiz.addView(t, tp);
        f.guardado = new ImageView(c); f.guardado.setImageDrawable(icono(c, R.drawable.ic_lista, SUAVE, 18)); f.guardado.setContentDescription("En Mi lista");
        LinearLayout.LayoutParams ep = new LinearLayout.LayoutParams(dp(c, 18), dp(c, 18)); ep.leftMargin = dp(c, 12); f.raiz.addView(f.guardado, ep);
        f.raiz.setTag(f);
        androidx.recyclerview.widget.RecyclerView.LayoutParams rp = new androidx.recyclerview.widget.RecyclerView.LayoutParams(M, W); f.raiz.setLayoutParams(rp);
        return f;
    }

    /** otro: texto cuando el canal no tiene guia (pais o categoria). */
    static void llenarFila(FilaCanal f, Datos.Canal c, boolean favorito, boolean sonando, String otro) {
        f.nombre.setText(c.t); f.nombre.setTextColor(sonando ? ACENTO : TEXTO);
        f.guardado.setVisibility(favorito ? View.VISIBLE : View.GONE);
        f.raiz.setBackground(tocable(f.raiz.getContext(), sonando ? PANEL : 0, RADIO));
        logo(f.logo, c, 8);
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
        Imagenes.cargar(v, conPortada(c.l) ? c.l : null, b -> v.setBackground(forma(x, PANEL, RADIO)));
    }

    static Drawable avance(float p) {
        android.graphics.drawable.ClipDrawable clip = new android.graphics.drawable.ClipDrawable(new ColorDrawable(ACENTO), Gravity.START, android.graphics.drawable.ClipDrawable.HORIZONTAL);
        clip.setLevel((int) (p * 10000));
        return new LayerDrawable(new Drawable[]{new ColorDrawable(0x40FFFFFF), clip});
    }

    // ---- tarjeta ----
    /** SOLO: el cartel ya trae el titulo. NOMBRE: titulo y año debajo, para cuando se busca. AVANCE: lo que falta por ver. */
    static final int SOLO = 0, NOMBRE = 1, AVANCE = 2, NOVEDAD = 3; // NOVEDAD: por que es nuevo
    static final class Tarjeta { LinearLayout raiz; ImageView imagen; TextView nombre, sub, nota; View avance; boolean poster; int modo; }

    /** Tarjeta unica de toda la app: cartel 2:3 o canal 16:9, con lo escrito siempre en las mismas lineas. w en dp; 0 = ocupa el ancho de su columna. */
    static Tarjeta tarjeta(Context c, boolean poster, int w, int modo) { return tarjeta(c, poster ? 1.5f : 0.5625f, w, poster ? modo : NOMBRE); }
    static Tarjeta tarjeta(Context c, float alto, int w, int modo) {
        boolean poster = alto > 1.2f; Tarjeta t = new Tarjeta(); t.poster = poster; t.modo = modo;
        LinearLayout f = new LinearLayout(c); f.setOrientation(LinearLayout.VERTICAL); f.setFocusable(true); f.setClickable(true);
        FrameLayout caja = new FrameLayout(c); caja.setBackground(forma(c, PANEL, RADIO)); caja.setClipToOutline(true);
        GradientDrawable borde = forma(c, 0, RADIO); borde.setStroke(dp(c, 3), TEXTO);
        StateListDrawable foco = new StateListDrawable(); foco.addState(new int[]{android.R.attr.state_focused}, borde); foco.addState(new int[]{android.R.attr.state_pressed}, new ColorDrawable(0x33FFFFFF)); foco.addState(new int[]{}, new ColorDrawable(0));
        caja.setDuplicateParentStateEnabled(true); caja.setForeground(foco);
        t.imagen = new Portada(c, alto); caja.addView(t.imagen, new FrameLayout.LayoutParams(M, W));
        t.avance = new View(c); caja.addView(t.avance, new FrameLayout.LayoutParams(M, dp(c, 4), Gravity.BOTTOM));
        t.nota = texto(c, "", MINI, DORADO, true); t.nota.setSingleLine(true); t.nota.setPadding(dp(c, 6), dp(c, 3), dp(c, 6), dp(c, 3)); t.nota.setBackground(forma(c, 0xD90B1220, 6));
        FrameLayout.LayoutParams np = new FrameLayout.LayoutParams(W, W, Gravity.TOP | Gravity.END); np.setMargins(0, dp(c, 6), dp(c, 6), 0); caja.addView(t.nota, np);
        f.addView(caja, new LinearLayout.LayoutParams(M, W));
        if (t.modo == NOMBRE) { t.nombre = linea(texto(c, "", DATO, TEXTO, false)); t.nombre.setPadding(0, dp(c, 8), 0, 0); f.addView(t.nombre, new LinearLayout.LayoutParams(M, W)); }
        if (t.modo != SOLO) { t.sub = linea(texto(c, "", MINI, modo == NOVEDAD ? ACENTO : SUAVE, false)); t.sub.setPadding(0, dp(c, t.modo == NOMBRE ? 4 : 8), 0, dp(c, 2)); f.addView(t.sub, new LinearLayout.LayoutParams(M, W)); }
        t.raiz = f; f.setTag(t);
        f.setLayoutParams(new androidx.recyclerview.widget.RecyclerView.LayoutParams(w > 0 ? dp(c, w) : M, W));
        conFoco(f, 1.06f);
        return t;
    }

    /** c null = hueco de carga con la misma forma. */
    static void llenar(Tarjeta t, Datos.Canal c, Local local) {
        Context x = t.raiz.getContext(); boolean pod = c != null && c.podcast(), vod = c != null && c.vod();
        Podcasts.Memoria mem = pod && t.modo == AVANCE ? new Podcasts.Memoria(x) : null; Podcasts.Reciente rec = mem == null ? null : mem.recienteDe(c.i);
        float pr = vod ? local.progreso(c.i) : rec != null ? mem.avance(rec.cap.i) : 0;
        t.nota.setVisibility(vod && c.nota > 0 ? View.VISIBLE : View.GONE);
        t.avance.setVisibility(pr > 0 ? View.VISIBLE : View.GONE);
        if (c == null) { Imagenes.cargar(t.imagen, null); t.imagen.setBackground(null); if (t.nombre != null) t.nombre.setText(""); if (t.sub != null) t.sub.setText(""); t.raiz.setContentDescription(null); return; }
        if (pr > 0) t.avance.setBackground(avance(pr));
        if (c.nota > 0) t.nota.setText(c.estrellas());
        // En una fila de carteles puede venir un canal: su logo entra completo, sin recortar.
        t.imagen.setScaleType(vod || pod ? ImageView.ScaleType.CENTER_CROP : ImageView.ScaleType.FIT_CENTER);
        int p = vod || pod ? 0 : dp(x, 18); t.imagen.setPadding(p, p, p, p);
        t.imagen.setBackground(vod || pod || t.poster ? new Cartel(x, c.nombre()) : new Cartel(x, c.nombre()).iniciales());
        Imagenes.cargar(t.imagen, conPortada(c.l) ? c.l : null, vod || pod ? null : b -> t.imagen.setBackground(null));
        if (t.nombre != null) t.nombre.setText(c.nombre());
        if (t.sub != null) {
            Guia.Programa g = vod || pod ? null : Guia.ahora(c);
            t.sub.setText(rec != null ? mem.falta(rec.cap) : pod ? c.p : t.modo == AVANCE ? falta(c, local) : t.modo == NOVEDAD && c.nov != null ? c.nov : vod ? (c.estreno() > 0 ? String.valueOf(c.estreno()) : c.serie != null ? "Serie" : "Película") : g != null ? g.titulo : c.p == null ? "" : c.p);
        }
        t.raiz.setContentDescription(c.nombre() + (t.modo == NOVEDAD && c.nov != null ? ", " + c.nov : "") + (vod && c.nota > 0 ? ", calificación " + c.estrellas().substring(2) : "") + (vod && local.esFavorito(c.i) ? ", en Mi lista" : ""));
    }

    /** "T1 E4" en series; "Quedan 41 min" en peliculas. */
    static String falta(Datos.Canal c, Local local) {
        if (c.serie != null) return "T" + c.temp + " E" + c.ep;
        float p = local.progreso(c.i); if (p <= 0) return "Ver de nuevo";
        long min = Math.max(1, Math.round(local.posicion(c.i) * (1 - p) / p / 60_000f));
        return min == 1 ? "Queda 1 min" : "Quedan " + min + " min";
    }

    /** Numero grande del ranking, a medio tapar por su cartel. */
    static final class Puesto extends View {
        private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG); private String n = "";
        Puesto(Context c) { super(c); p.setTypeface(Typeface.DEFAULT_BOLD); p.setTextSize(dp(c, 108)); p.setStrokeWidth(dp(c, 2)); p.setStrokeJoin(Paint.Join.ROUND); p.setLetterSpacing(-0.08f); }
        void poner(int k) { n = String.valueOf(k); invalidate(); }
        /** Ancho que asoma a la izquierda del cartel. */
        int asoma() { return Math.round(p.measureText(n) * 0.82f); }
        @Override protected void onDraw(Canvas c) {
            float y = getHeight() - dp(getContext(), 6);
            p.setStyle(Paint.Style.FILL); p.setColor(FONDO); c.drawText(n, 0, y, p);
            p.setStyle(Paint.Style.STROKE); p.setColor(0xFF7E8FAD); c.drawText(n, 0, y, p);
        }
    }
}
