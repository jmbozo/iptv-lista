package cl.juan.iptv.claude;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorFilter;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.text.Layout;
import android.text.StaticLayout;
import android.text.TextPaint;
import android.text.TextUtils;

/** Portada dibujada con el titulo, para lo que no tiene cartel. Cada titulo conserva siempre su color. */
final class Cartel extends Drawable {
    private String titulo;
    private boolean corto = false;
    private final int color;
    private final float densidad;
    private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final TextPaint tp = new TextPaint(Paint.ANTI_ALIAS_FLAG);

    Cartel(Context c, String t) {
        titulo = t == null ? "" : t.trim();
        densidad = c.getResources().getDisplayMetrics().density;
        color = Color.HSVToColor(new float[]{((titulo.hashCode() & 0x7fffffff) % 24) * 15f, 0.55f, 0.42f});
        tp.setColor(Ui.TEXTO); tp.setTypeface(Typeface.create("sans-serif-condensed", Typeface.BOLD));
    }

    /** Version chica para listas: solo las iniciales, centradas. */
    Cartel iniciales() {
        StringBuilder s = new StringBuilder();
        for (String x : titulo.split("[^\\p{L}\\p{N}]+")) if (!x.isEmpty() && s.length() < 3) s.append(Character.toUpperCase(x.charAt(0)));
        titulo = s.toString(); corto = true;
        return this;
    }

    @Override public void draw(Canvas c) {
        Rect b = getBounds(); int w = b.width(), h = b.height();
        if (w <= 0 || h <= 0) return;
        c.save(); c.clipRect(b); c.translate(b.left, b.top);
        p.setShader(new LinearGradient(0, 0, 0, h, color, Paleta.oscuro(color, 0.35), Shader.TileMode.CLAMP));
        c.drawRect(0, 0, w, h, p);
        if (corto) {
            p.setShader(null); tp.setTextSize(Math.min(h * 0.42f, w * 0.3f));
            c.drawText(titulo, (w - tp.measureText(titulo)) / 2f, h / 2f - (tp.ascent() + tp.descent()) / 2f, tp);
            c.restore(); return;
        }
        int m = Math.round(w * 0.1f), ancho = w - 2 * m, alto = h - 2 * m;
        p.setShader(null); p.setColor(Ui.ACENTO); c.drawRect(m, m, m + w * 0.18f, m + 3 * densidad, p);
        if (!titulo.isEmpty() && ancho > 0) {
            // La letra mas grande con la que cabe entero y sin partir palabras.
            StaticLayout l = null;
            for (float s = w * 0.19f; s >= w * 0.09f; s -= w * 0.01f) {
                tp.setTextSize(s);
                float larga = 0; for (String x : titulo.split("\\s+")) larga = Math.max(larga, tp.measureText(x));
                l = armar(ancho, 20);
                if (larga <= ancho && l.getHeight() <= alto * 0.8f) break;
            }
            if (l.getHeight() > alto * 0.8f) l = armar(ancho, Math.max(1, (int) (alto * 0.8f / (l.getHeight() / (float) l.getLineCount()))));
            c.translate(m, h - m - l.getHeight()); l.draw(c);
        }
        c.restore();
    }

    private StaticLayout armar(int ancho, int lineas) {
        return StaticLayout.Builder.obtain(titulo, 0, titulo.length(), tp, ancho).setAlignment(Layout.Alignment.ALIGN_NORMAL).setIncludePad(false).setMaxLines(lineas).setEllipsize(TextUtils.TruncateAt.END).build();
    }

    @Override public void getOutline(android.graphics.Outline o) { if (corto) o.setRoundRect(getBounds(), 8 * densidad); else o.setRect(getBounds()); }
    @Override public void setAlpha(int a) { }
    @Override public void setColorFilter(ColorFilter f) { }
    @Override public int getOpacity() { return PixelFormat.OPAQUE; }
}
