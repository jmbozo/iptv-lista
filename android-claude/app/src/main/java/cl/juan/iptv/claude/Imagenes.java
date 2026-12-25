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
    private static final LruCache<String, Bitmap> cache = new LruCache<String, Bitmap>(24 * 1024 * 1024) {
        @Override protected int sizeOf(String k, Bitmap b) { return b.getByteCount(); }
    };
    private static final ExecutorService pool = Executors.newFixedThreadPool(4);
    private static final Handler ui = new Handler(Looper.getMainLooper());

    static void cargar(final ImageView v, final String url) {
        v.setTag(url);
        v.setImageDrawable(null);
        if (url == null || url.length() < 8) return;
        Bitmap b = cache.get(url);
        if (b != null) { v.setImageBitmap(b); return; }
        pool.execute(() -> {
            try {
                byte[] d = Datos.bajar(url, 8000);
                if (d.length > 3_000_000) return;
                BitmapFactory.Options o = new BitmapFactory.Options();
                o.inJustDecodeBounds = true;
                BitmapFactory.decodeByteArray(d, 0, d.length, o);
                int s = 1;
                while (o.outWidth / (s * 2) >= 160 && o.outHeight / (s * 2) >= 160) s *= 2;
                o = new BitmapFactory.Options();
                o.inSampleSize = s;
                final Bitmap x = BitmapFactory.decodeByteArray(d, 0, d.length, o);
                if (x == null) return;
                cache.put(url, x);
                ui.post(() -> { if (url.equals(v.getTag())) v.setImageBitmap(x); });
            } catch (Exception ignored) { }
        });
    }
}
