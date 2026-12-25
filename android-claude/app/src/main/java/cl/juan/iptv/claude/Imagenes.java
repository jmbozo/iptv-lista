package cl.juan.iptv.claude;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Handler;
import android.os.Looper;
import android.util.LruCache;
import android.widget.ImageView;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Logos y portadas: descarga en segundo plano, reduce el tamaño y guarda en memoria. Sin librerías externas. */
final class Imagenes {
    private static final LruCache<String, Bitmap> cache = new LruCache<String, Bitmap>((int) Math.min(48L * 1024 * 1024, Runtime.getRuntime().maxMemory() / 6)) {
        @Override protected int sizeOf(String k, Bitmap b) { return b.getByteCount(); }
    };
    private static final ExecutorService pool = Executors.newFixedThreadPool(4);
    private static final Handler ui = new Handler(Looper.getMainLooper());

    interface Lista { void con(Bitmap b); }
    private static final java.util.Map<String, Integer> fondos = new java.util.HashMap<>();

    /** Color de fondo que hace contraste con esa portada (se calcula una vez). */
    static int fondo(String url, Bitmap b) {
        Integer g = fondos.get(url);
        if (g != null) return g;
        int w = 24, h = Math.max(8, Math.min(48, 24 * b.getHeight() / Math.max(1, b.getWidth())));
        int[] px = new int[w * h];
        Bitmap.createScaledBitmap(b, w, h, true).getPixels(px, 0, w, 0, 0, w, h);
        int c = Paleta.fondo(px, w, h);
        fondos.put(url, c);
        return c;
    }

    static void cargar(ImageView v, String url) { cargar(v, url, null); }

    /** al: se llama en pantalla cuando la imagen ya esta puesta. */
    static void cargar(final ImageView v, final String url, final Lista al) {
        v.setTag(url);
        v.setImageDrawable(null);
        if (url == null || url.length() < 8) return;
        Bitmap b = cache.get(url);
        if (b != null) { v.setImageBitmap(b); if (al != null) al.con(b); return; }
        pool.execute(() -> {
            try {
                byte[] d = Datos.bajar(url, 8000);
                if (d.length > 3_000_000) return;
                BitmapFactory.Options o = new BitmapFactory.Options();
                o.inJustDecodeBounds = true;
                BitmapFactory.decodeByteArray(d, 0, d.length, o);
                int s = 1;
                while (o.outWidth / (s * 2) >= 260 && o.outHeight / (s * 2) >= 260) s *= 2;
                o = new BitmapFactory.Options();
                o.inSampleSize = s;
                final Bitmap x = BitmapFactory.decodeByteArray(d, 0, d.length, o);
                if (x == null) return;
                cache.put(url, x);
                ui.post(() -> { if (url.equals(v.getTag())) { v.setImageBitmap(x); if (al != null) al.con(x); } });
            } catch (Exception ignored) { }
        });
    }
}
