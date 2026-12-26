package cl.juan.iptv.claude;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.drawable.Icon;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.SystemClock;
import android.view.KeyEvent;

import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;

import java.util.ArrayList;
import java.util.List;

/**
 * Audio de los podcasts: sigue sonando con la pantalla apagada o en otra app, con controles en la pantalla de bloqueo y en los audifonos.
 * Las pantallas lo manejan con los metodos estaticos y se enteran de los cambios con oyentes. Todo ocurre en el hilo de la pantalla.
 */
public class AudioServicio extends Service {
    static final int ATRAS = 15_000, ADELANTE = 30_000;
    private static final int BAJADA = 60_000, UNION = 3_000; // el ultimo minuto baja el volumen; al repetirse un sonido, el final y el comienzo se funden
    private static final String CANAL = "audio", TOCAR = "tocar", ALTERNAR = "alternar", RETRO = "atras", AVANZA = "adelante", CERRAR = "cerrar";
    private static final int[] REINTENTOS = {2, 5, 10, 20, 30};

    private static AudioServicio yo;
    private static Datos.Canal pod;
    private static List<Podcasts.Cap> caps = new ArrayList<>();
    private static int k = -1;
    private static String aviso;
    private static final List<Runnable> oyentes = new ArrayList<>();

    // ---- lo que usan las pantallas ----
    static void tocar(Context c, Datos.Canal p, List<Podcasts.Cap> l, int n) {
        if (n < 0 || n >= l.size()) return;
        if (yo != null && activo() && cap().i == l.get(n).i) { caps = new ArrayList<>(l); k = n; yo.alternar(true); return; }
        if (yo != null) yo.guardar(); // antes de cambiar de capitulo, para anotar el minuto en el que corresponde
        pod = p; caps = new ArrayList<>(l); k = n; aviso = null;
        Intent i = new Intent(c, AudioServicio.class).setAction(TOCAR);
        if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i);
        avisar();
    }
    /** Pone el resto de los capitulos detras del que ya suena. */
    static void cola(int p, List<Podcasts.Cap> l) { if (!activo() || pod.i != p) return; int i = cap().i; for (int n = 0; n < l.size(); n++) if (l.get(n).i == i) { caps = new ArrayList<>(l); k = n; avisar(); return; } }
    static boolean activo() { return pod != null && k >= 0 && k < caps.size(); }
    static Datos.Canal pod() { return pod; }
    static Podcasts.Cap cap() { return activo() ? caps.get(k) : null; }
    static boolean es(int cap) { return activo() && cap().i == cap; }
    static boolean sonando() { return yo != null && yo.j.getPlayWhenReady() && yo.j.getPlaybackState() != Player.STATE_ENDED && aviso == null; }
    static boolean cargando() { return yo != null && sonando() && yo.j.getPlaybackState() != Player.STATE_READY; }
    static String aviso() { return aviso; }
    static long pos() { return yo == null ? 0 : yo.donde(); }
    static long dur() { if (yo != null && yo.j.getDuration() > 0) return yo.j.getDuration(); return activo() ? cap().seg * 1000L : 0; }
    static void alternar() { if (yo != null) yo.alternar(!sonando()); }
    static void pausar() { if (yo != null) yo.alternar(false); }
    static void saltar(int ms) { if (yo != null) ir(pos() + ms); }
    static void ir(long ms) { if (yo != null) { yo.j.seekTo(Math.max(0, dur() > 0 ? Math.min(ms, dur() - 500) : ms)); yo.guardar(); yo.volumen.run(); yo.publicar(); } }
    static boolean haySiguiente() { return yo != null && activo() && (pod.suelto() ? caps.size() > 1 : yo.mem.sigue(caps, k) >= 0); }
    static void siguiente() { if (yo != null) yo.pasar(); }
    static void velocidad(float v) { if (yo != null) { yo.mem.velocidad(v); yo.j.setPlaybackSpeed(v); yo.publicar(); } }
    static void silencios(boolean b) { if (yo != null) { yo.mem.silencios(b); yo.j.setSkipSilenceEnabled(b); yo.publicar(); } }
    /** min > 0: apagar en esos minutos. -1: al terminar el capitulo. 0: no apagar. */
    static void dormir(int min) { if (yo != null) { yo.ui.removeCallbacks(yo.apagar); yo.alFinal = min < 0; yo.elegido = min; yo.apagaA = min > 0 ? SystemClock.elapsedRealtime() + min * 60_000L : 0; if (min > 0) yo.ui.postDelayed(yo.apagar, min * 60_000L); yo.volumen.run(); avisar(); } }
    /** Lo que se eligio en el temporizador: minutos, -1 al terminar, 0 nada. */
    static int dormirElegido() { return yo == null ? 0 : yo.elegido; }
    static String dormirEn() { return yo == null ? null : yo.alFinal ? "Al terminar" : yo.apagaA > 0 ? Math.max(1, (yo.apagaA - SystemClock.elapsedRealtime() + 59_999) / 60_000) + " min" : null; }
    static void cerrar() { if (yo != null) yo.stopSelf(); else { pod = null; k = -1; avisar(); } }
    static void oir(Runnable r) { if (!oyentes.contains(r)) oyentes.add(r); }
    static void dejar(Runnable r) { oyentes.remove(r); }
    private static void avisar() { for (Runnable r : new ArrayList<>(oyentes)) r.run(); }

    // ---- servicio ----
    private ExoPlayer j; private MediaSession sesion; private Podcasts.Memoria mem;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private int puesto, fallos, saltos, elegido; private boolean alFinal; private long apagaA; private Bitmap tapa; private String tapaDe;
    private final Runnable apagar = () -> { apagaA = 0; elegido = 0; alternar(false); };
    private final Runnable soltar = this::stopSelf; // en pausa largo rato: se cierra solo y deja guardado el minuto
    private final Runnable reintento = () -> { if (j.getPlayWhenReady()) j.prepare(); };
    /** Pone el volumen que toca ahora y se vuelve a llamar solo cuando va a cambiar. */
    private final Runnable volumen = new Runnable() { @Override public void run() {
        ui.removeCallbacks(this); if (!j.getPlayWhenReady() || !activo()) return; // en pausa no se toca: subirlo ahi se alcanzaria a oir
        long d = j.getDuration(), p = j.getCurrentPosition(), queda = Long.MAX_VALUE, borde = Long.MAX_VALUE; float v = 1f;
        if (apagaA > 0) queda = apagaA - SystemClock.elapsedRealtime(); else if (alFinal && d > 0) queda = (long) ((d - p) / j.getPlaybackParameters().speed);
        if (queda < BAJADA) v = Math.max(0f, queda / (float) BAJADA);
        if (pod.sinFin() && d > 10 * UNION) { v *= Math.max(0f, Math.min(1f, Math.min((p + 200) / (float) UNION, (d - p) / (float) UNION))); borde = p < UNION ? 0 : d - p - UNION; }
        j.setVolume(v); long espera = Math.min(queda - BAJADA, borde); ui.postDelayed(this, espera < 200 ? 200 : Math.min(espera, 20_000));
    } };
    private final Runnable latido = new Runnable() { @Override public void run() { guardar(); ui.postDelayed(this, 10_000); } };

    @Override public IBinder onBind(Intent i) { return null; }

    @Override public void onCreate() {
        super.onCreate(); yo = this; mem = new Podcasts.Memoria(this);
        if (Build.VERSION.SDK_INT >= 26) { NotificationChannel c = new NotificationChannel(CANAL, "Podcasts", NotificationManager.IMPORTANCE_LOW); c.setShowBadge(false); getSystemService(NotificationManager.class).createNotificationChannel(c); }
        // Los audios pasan por varias redirecciones, algunas de https a http. Diez minutos adelantados: aguanta un tunel o el metro.
        DefaultHttpDataSource.Factory red = new DefaultHttpDataSource.Factory().setAllowCrossProtocolRedirects(true).setConnectTimeoutMs(15_000).setReadTimeoutMs(15_000).setUserAgent("Orbita");
        j = new ExoPlayer.Builder(this).setMediaSourceFactory(new DefaultMediaSourceFactory(red))
                .setLoadControl(new DefaultLoadControl.Builder().setBufferDurationsMs(60_000, 600_000, 1500, 3000).build())
                .setAudioAttributes(new AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_SPEECH).build(), true)
                .setHandleAudioBecomingNoisy(true).setWakeMode(C.WAKE_MODE_NETWORK).build();
        j.setTrackSelectionParameters(j.getTrackSelectionParameters().buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_VIDEO, true).build());
        j.addListener(new Player.Listener() {
            @Override public void onPlaybackStateChanged(int e) { if (e == Player.STATE_READY) { fallos = 0; saltos = 0; aviso = null; volumen.run(); } if (e == Player.STATE_ENDED) termino(); else publicar(); }
            @Override public void onPlayWhenReadyChanged(boolean si, int por) { guardar(); espera(); volumen.run(); publicar(); }
            @Override public void onPlayerError(PlaybackException e) { fallo(); }
        });
        sesion = new MediaSession(this, "Orbita");
        sesion.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { alternar(true); }
            @Override public void onPause() { alternar(false); }
            @Override public void onStop() { stopSelf(); }
            @Override public void onSeekTo(long p) { ir(p); }
            @Override public void onFastForward() { saltar(ADELANTE); }
            @Override public void onRewind() { saltar(-ATRAS); }
            @Override public void onCustomAction(String a, Bundle x) { saltar(RETRO.equals(a) ? -ATRAS : ADELANTE); }
            @Override public boolean onMediaButtonEvent(Intent i) { // en los audifonos, siguiente y anterior saltan dentro del capitulo
                KeyEvent t = i.getParcelableExtra(Intent.EXTRA_KEY_EVENT); int c = t == null ? 0 : t.getKeyCode();
                if (c != KeyEvent.KEYCODE_MEDIA_NEXT && c != KeyEvent.KEYCODE_MEDIA_PREVIOUS) return super.onMediaButtonEvent(i);
                if (t.getAction() == KeyEvent.ACTION_DOWN) saltar(c == KeyEvent.KEYCODE_MEDIA_NEXT ? ADELANTE : -ATRAS);
                return true;
            }
        });
        sesion.setSessionActivity(abrir()); sesion.setActive(true);
        ui.postDelayed(latido, 10_000);
    }

    @Override public int onStartCommand(Intent i, int marcas, int id) {
        String a = i == null ? null : i.getAction();
        if (TOCAR.equals(a)) { alFrente(); if (activo()) cargar(); else stopSelf(); }
        else if (!activo() || CERRAR.equals(a) || a == null) stopSelf();
        else if (ALTERNAR.equals(a)) alternar(!sonando());
        else saltar(RETRO.equals(a) ? -ATRAS : ADELANTE);
        return START_NOT_STICKY;
    }

    private long donde() { return activo() && puesto == cap().i ? j.getCurrentPosition() : activo() ? mem.pos(cap().i) : 0; }

    private void cargar() {
        final Podcasts.Cap c = cap(); puesto = c.i; fallos = 0; aviso = null; ui.removeCallbacks(reintento);
        final boolean suelto = pod.suelto(); if (!suelto) mem.reciente(pod, c);
        long p = !suelto && mem.avance(c.i) < 0.97f ? mem.pos(c.i) : 0;
        j.setRepeatMode(pod.sinFin() ? Player.REPEAT_MODE_ONE : Player.REPEAT_MODE_OFF);
        j.setMediaItem(MediaItem.fromUri(c.u), Math.max(0, p - 3000)); // tres segundos antes, para retomar el hilo
        j.setPlaybackSpeed(suelto ? 1f : mem.velocidad()); j.setSkipSilenceEnabled(!suelto && mem.silencios());
        j.prepare(); j.setPlayWhenReady(true); buscarTapa(); publicar();
    }

    private void alternar(boolean si) {
        if (!activo()) return;
        if (si && (aviso != null || puesto != cap().i || j.getPlaybackState() == Player.STATE_IDLE || j.getPlaybackState() == Player.STATE_ENDED)) { cargar(); return; }
        j.setPlayWhenReady(si);
    }

    private void espera() { ui.removeCallbacks(soltar); if (!j.getPlayWhenReady()) ui.postDelayed(soltar, 15 * 60_000L); }

    private void guardar() {
        if (!activo() || pod.suelto() || puesto != cap().i || j.getDuration() <= 0 || j.getPlaybackState() == Player.STATE_ENDED) return;
        mem.guardar(puesto, j.getCurrentPosition(), j.getDuration());
    }

    private void termino() {
        if (!pod.suelto()) mem.marcar(cap().i, true);
        if (alFinal) { alFinal = false; elegido = 0; j.setPlayWhenReady(false); publicar(); return; }
        pasar();
    }

    private void pasar() {
        guardar(); int n = pod.suelto() ? (k + 1) % caps.size() : mem.sigue(caps, k); // la musica da la vuelta y empieza de nuevo
        if (n < 0) { j.setPlayWhenReady(false); publicar(); return; }
        k = n; cargar();
    }

    /** Se corto: espera un poco mas cada vez, sin perder el minuto. Si insiste, lo dice. */
    private void fallo() {
        if (pod != null && pod.suelto() && j.getPlayWhenReady() && fallos >= 2 && saltos < caps.size() - 1) { saltos++; k = (k + 1) % caps.size(); cargar(); return; } // para dormir no se espera: pasa a la siguiente
        if (fallos < REINTENTOS.length) { ui.postDelayed(reintento, REINTENTOS[fallos++] * 1000L); publicar(); return; }
        aviso = "Este capítulo no se puede escuchar ahora. Revisa la conexión o prueba otro."; j.setPlayWhenReady(false); publicar();
    }

    private void buscarTapa() {
        final String u = pod.l; if (u == null || u.equals(tapaDe)) return;
        tapa = null; tapaDe = u;
        new Thread(() -> { try { byte[] b = Datos.bajar(u, 8000); final Bitmap x = BitmapFactory.decodeByteArray(b, 0, b.length); ui.post(() -> { if (yo == this && u.equals(tapaDe)) { tapa = x; publicar(); } }); } catch (Exception ignored) { } }).start();
    }

    // ---- pantalla de bloqueo y aviso ----
    private PendingIntent abrir() { return PendingIntent.getActivity(this, 1, new Intent(this, AudioActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE); }
    private PendingIntent orden(String a) { return PendingIntent.getService(this, a.hashCode(), new Intent(this, AudioServicio.class).setAction(a), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE); }
    private Notification.Action accion(int icono, String t, String a) { return new Notification.Action.Builder(Icon.createWithResource(this, icono), t, orden(a)).build(); }

    private Notification nota() {
        Podcasts.Cap c = cap(); boolean si = sonando();
        Notification.Builder n = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CANAL) : new Notification.Builder(this);
        return n.setSmallIcon(R.drawable.ic_podcast).setContentTitle(c == null ? "Órbita" : c.t).setContentText(pod == null ? "" : pod.t).setLargeIcon(tapa).setContentIntent(abrir()).setDeleteIntent(orden(CERRAR))
                .setVisibility(Notification.VISIBILITY_PUBLIC).setShowWhen(false).setOngoing(si).setCategory(Notification.CATEGORY_TRANSPORT)
                .addAction(accion(R.drawable.ic_atras, "Retroceder 15 segundos", RETRO)).addAction(accion(si ? R.drawable.ic_pausa : R.drawable.ic_play, si ? "Pausa" : "Seguir", ALTERNAR)).addAction(accion(R.drawable.ic_adelante, "Avanzar 30 segundos", AVANZA))
                .setStyle(new Notification.MediaStyle().setMediaSession(sesion.getSessionToken()).setShowActionsInCompactView(0, 1, 2)).build();
    }

    private void alFrente() { if (Build.VERSION.SDK_INT >= 29) startForeground(7, nota(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK); else startForeground(7, nota()); }

    private void publicar() {
        if (yo != this || !activo()) return;
        Podcasts.Cap c = cap(); long d = dur();
        MediaMetadata.Builder m = new MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE, c.t).putString(MediaMetadata.METADATA_KEY_ARTIST, pod.t).putString(MediaMetadata.METADATA_KEY_ALBUM, pod.t).putLong(MediaMetadata.METADATA_KEY_DURATION, d);
        if (tapa != null) m.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, tapa);
        sesion.setMetadata(m.build());
        sesion.setPlaybackState(new PlaybackState.Builder().setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_SEEK_TO | PlaybackState.ACTION_STOP | PlaybackState.ACTION_FAST_FORWARD | PlaybackState.ACTION_REWIND)
                .setState(cargando() ? PlaybackState.STATE_BUFFERING : sonando() ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED, donde(), sonando() && !cargando() ? j.getPlaybackParameters().speed : 0)
                .addCustomAction(RETRO, "Retroceder 15 segundos", R.drawable.ic_atras).addCustomAction(AVANZA, "Avanzar 30 segundos", R.drawable.ic_adelante).build());
        getSystemService(NotificationManager.class).notify(7, nota());
        avisar();
    }

    @Override public void onTaskRemoved(Intent i) { if (!sonando()) stopSelf(); }

    @Override public void onDestroy() {
        guardar(); ui.removeCallbacksAndMessages(null); yo = null; pod = null; k = -1; aviso = null;
        sesion.setActive(false); sesion.release(); j.release();
        if (Build.VERSION.SDK_INT >= 24) stopForeground(STOP_FOREGROUND_REMOVE); else stopForeground(true);
        avisar(); super.onDestroy();
    }
}
