package cl.juan.iptv.claude;

/** Color de fondo para una portada: toma su tono principal y elige la claridad que mas la separa del fondo, sin perder la lectura del texto claro. */
final class Paleta {
    // Luminancia del fondo: el maximo deja el texto claro en 5:1 y el boton turquesa en 3:1.
    static final double MIN = 0.022, MAX = 0.12;

    /** px: pixeles ARGB de una miniatura de w x h. */
    static int fondo(int[] px, int w, int h) {
        double[] peso = new double[12], sx = new double[12], sy = new double[12];
        double borde = 0, bx = 0, by = 0; int nb = 0, opacos = 0;
        for (int p : px) if ((p >>> 24) > 128) opacos++;
        boolean logo = opacos < px.length * 0.9; // con transparencia manda todo el dibujo, no solo el borde
        for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) {
            int p = px[y * w + x];
            if ((p >>> 24) <= 128) continue;
            int r = (p >> 16) & 255, g = (p >> 8) & 255, b = p & 255;
            int mx = Math.max(r, Math.max(g, b)), mn = Math.min(r, Math.min(g, b));
            double sat = mx == 0 ? 0 : (mx - mn) / (double) mx, t = tono(r, g, b), rad = Math.toRadians(t), fuerza = sat * mx / 255.0;
            int k = (int) (t / 30) % 12;
            if (fuerza > 0.12) { peso[k] += fuerza; sx[k] += Math.cos(rad) * fuerza; sy[k] += Math.sin(rad) * fuerza; }
            if (logo || x < 2 || y < 2 || x >= w - 2 || y >= h - 2) { borde += luz(p); nb++; bx += Math.cos(rad) * fuerza; by += Math.sin(rad) * fuerza; }
        }
        int m = 0; double total = 0;
        for (int k = 0; k < 12; k++) { total += peso[k]; if (peso[k] > peso[m]) m = k; }
        double t = 218, sat = 0.55; // portada en blanco y negro: el azul de la app
        if (total > px.length * 0.02) t = (Math.toDegrees(Math.atan2(sy[m], sx[m])) + 360) % 360; else sat = 0.35;
        double lb = nb == 0 ? 0.5 : borde / nb;
        double alto = contraste(MAX, lb), bajo = contraste(MIN, lb), lum = alto > bajo ? MAX : MIN;
        // Borde de claridad media: la luz sola no alcanza, se separa tambien por color (tono opuesto al del borde).
        if (Math.max(alto, bajo) < 1.9 && nb > 0 && Math.hypot(bx, by) / nb > 0.1) t = (Math.toDegrees(Math.atan2(by, bx)) + 540) % 360;
        return conLuz(t, sat, lum);
    }

    private static double tono(int r, int g, int b) {
        int mx = Math.max(r, Math.max(g, b)), mn = Math.min(r, Math.min(g, b)); double d = mx - mn;
        if (d == 0) return 0;
        double t = mx == r ? (g - b) / d : mx == g ? 2 + (b - r) / d : 4 + (r - g) / d;
        return (t * 60 + 360) % 360;
    }

    /** Luminancia relativa (WCAG). */
    static double luz(int p) { return 0.2126 * lin((p >> 16) & 255) + 0.7152 * lin((p >> 8) & 255) + 0.0722 * lin(p & 255); }
    private static double lin(int v) { double c = v / 255.0; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
    static double contraste(double a, double b) { return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); }

    private static int conLuz(double t, double s, double lum) {
        double a = 0, b = 1;
        for (int i = 0; i < 18; i++) { double m = (a + b) / 2; if (luz(hsl(t, s, m)) < lum) a = m; else b = m; }
        return hsl(t, s, a);
    }

    private static int hsl(double t, double s, double l) {
        double c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((t / 60) % 2 - 1)), m = l - c / 2, r = 0, g = 0, b = 0;
        if (t < 60) { r = c; g = x; } else if (t < 120) { r = x; g = c; } else if (t < 180) { g = c; b = x; }
        else if (t < 240) { g = x; b = c; } else if (t < 300) { r = x; b = c; } else { r = c; b = x; }
        return 0xFF000000 | ((int) Math.round((r + m) * 255) << 16) | ((int) Math.round((g + m) * 255) << 8) | (int) Math.round((b + m) * 255);
    }

    /** Mezcla con negro: el lado del texto, un poco mas oscuro. */
    static int oscuro(int c, double q) { return 0xFF000000 | ((int) (((c >> 16) & 255) * q) << 16) | ((int) (((c >> 8) & 255) * q) << 8) | (int) ((c & 255) * q); }
}
