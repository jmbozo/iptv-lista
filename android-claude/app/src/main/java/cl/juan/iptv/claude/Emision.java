package cl.juan.iptv.claude;

import android.content.Context;

import androidx.media3.cast.CastPlayer;
import androidx.media3.cast.SessionAvailabilityListener;
import androidx.media3.common.Player;

/** Un solo control de Chromecast para toda la app: la ficha y la pantalla completa se lo pasan sin cortar la transmision. */
final class Emision {
    private static CastPlayer cast;
    private static Object duenio;
    private static Player.Listener oyente;

    /** null si el equipo no tiene Google Play Services. */
    static CastPlayer jugador(Context c) {
        if (cast == null) cast = new CastPlayer(com.google.android.gms.cast.framework.CastContext.getSharedInstance(c.getApplicationContext()));
        return cast;
    }

    /** La pantalla visible toma el control; la anterior deja de recibir avisos. */
    static void tomar(Object quien, SessionAvailabilityListener sesion, Player.Listener o) {
        if (cast == null) return;
        if (oyente != null) cast.removeListener(oyente);
        duenio = quien; oyente = o;
        cast.setSessionAvailabilityListener(sesion); cast.addListener(o);
    }

    /** Solo suelta quien lo tiene: si otra pantalla ya lo tomo, no se toca. La transmision sigue en la TV. */
    static void soltar(Object quien) {
        if (cast == null || duenio != quien) return;
        cast.setSessionAvailabilityListener(null);
        if (oyente != null) cast.removeListener(oyente);
        duenio = null; oyente = null;
    }
}
