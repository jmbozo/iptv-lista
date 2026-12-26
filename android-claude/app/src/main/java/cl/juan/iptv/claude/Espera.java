package cl.juan.iptv.claude;

import android.content.Context;

import androidx.media3.common.Player;
import androidx.media3.datasource.DefaultDataSource;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;

/**
 * Paciencia con películas y series: un archivo de varios GB o un servidor lento tarda más que un canal en vivo.
 * Se abandona solo si deja de bajar datos.
 */
final class Espera {
    static final int VUELTAS = 2;
    static final long AVISO_MS = 8_000;
    static final String LENTO = "Está tardando: el archivo es pesado o el servidor va lento. Sigue cargando…";
    private long bajado;

    /** Cuánto se espera sin avance: menos si queda otra fuente que probar. */
    static long limite(boolean hayOtra) { return hayOtra ? 30_000 : 60_000; }

    void parte(Player j) { bajado = j == null ? 0 : j.getBufferedPosition(); }

    /** true si desde la última mirada bajó más video. */
    boolean avanza(Player j) {
        long b = j == null ? 0 : j.getBufferedPosition(); boolean si = b > bajado; bajado = b; return si;
    }

    static DefaultMediaSourceFactory fuente(Context c) {
        return new DefaultMediaSourceFactory(new DefaultDataSource.Factory(c, new DefaultHttpDataSource.Factory()
                .setUserAgent("IPTV-Claude/1.5").setAllowCrossProtocolRedirects(true).setConnectTimeoutMs(15_000).setReadTimeoutMs(30_000)));
    }
}
