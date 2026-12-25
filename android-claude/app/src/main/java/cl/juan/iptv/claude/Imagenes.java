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

    /** La imagen recien bajada entra con un fundido corto, sin parpadeo. */
    private static void aparecer(ImageView v, Bitmap b) {
        android.graphics.drawable.TransitionDrawable t = new android.graphics.drawable.TransitionDrawable(new android.graphics.drawable.Drawable[]{
                new android.graphics.drawable.ColorDrawable(0), new android.graphics.drawable.BitmapDrawable(v.getResources(), b)});
        v.setImageDrawable(t); t.startTransition(180);
    }

    static void cargar(ImageView v, String url) { cargar(v, url, null); }

    /** al: se llama en pantalla cuando la imagen ya esta puesta. */
    static void cargar(ImageView v, String url, Lista al) { cargar(v, url, 260, al); }

    /** Para portadas a todo el ancho: se guarda con mas detalle. */
    static void grande(ImageView v, String url) { cargar(v, url, 700, null); }

    private static void cargar(final ImageView v, final String url, final int lado, final Lista al) {
        final String clave = lado > 260 ? url + "#g" : url;
        v.setTag(clave);
        v.setImageDrawable(null);
        if (url == null || url.length() < 8) return;
        Bitmap b = cache.get(clave);
        if (b != null) { v.setImageBitmap(b); if (al != null) al.con(b); return; }
        pool.execute(() -> {
            try {
                byte[] d = Datos.bajar(url, 8000);
                if (d.length > 3_000_000) return;
                BitmapFactory.Options o = new BitmapFactory.Options();
                o.inJustDecodeBounds = true;
                BitmapFactory.decodeByteArray(d, 0, d.length, o);
                int s = 1;
                while (o.outWidth / (s * 2) >= lado && o.outHeight / (s * 2) >= lado) s *= 2;
                o = new BitmapFactory.Options();
                o.inSampleSize = s;
                final Bitmap x = BitmapFactory.decodeByteArray(d, 0, d.length, o);
                if (x == null) return;
                cache.put(clave, x);
                ui.post(() -> { if (clave.equals(v.getTag())) { aparecer(v, x); if (al != null) al.con(x); } });
            } catch (Exception ignored) { }
        });
    }
}
