package cl.juan.iptv.claude;

import android.app.Activity;
import android.app.Dialog;
import android.graphics.drawable.ColorDrawable;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/** Hoja inferior para elegir una opcion (audio, subtitulos, calidad): el mismo aspecto en toda la app. */
final class Hoja {
    interface Elegir { void opcion(int i); }

    /** sel: opcion marcada, o -1 si es un menu. */
    static void abrir(Activity a, String titulo, String[] op, int sel, final Elegir al) {
        final Dialog d = new Dialog(a); d.requestWindowFeature(Window.FEATURE_NO_TITLE);
        LinearLayout col = new LinearLayout(a); col.setOrientation(LinearLayout.VERTICAL); col.setBackground(Ui.forma(a, Ui.PANEL, 16));
        int m = Ui.dp(a, 12); col.setPadding(m, Ui.dp(a, 20), m, m);
        TextView t = Ui.seccion(a, titulo); t.setPadding(Ui.dp(a, 12), 0, 0, Ui.dp(a, 12)); col.addView(t);
        View primera = null;
        for (int k = 0; k < op.length; k++) {
            final int n = k; TextView v = Ui.linea(Ui.texto(a, op[k], Ui.CUERPO, k == sel ? Ui.ACENTO : Ui.TEXTO, k == sel));
            v.setGravity(Gravity.CENTER_VERTICAL); v.setMinHeight(Ui.dp(a, 48)); v.setPadding(Ui.dp(a, 12), 0, Ui.dp(a, 12), 0);
            v.setBackground(Ui.tocable(a, 0, Ui.RADIO)); v.setFocusable(true); v.setClickable(true);
            if (k == sel) v.setCompoundDrawables(null, null, Ui.icono(a, R.drawable.ic_listo, Ui.ACENTO, 22), null);
            v.setOnClickListener(x -> { d.dismiss(); al.opcion(n); });
            col.addView(v, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
            if (primera == null || k == sel) primera = v;
        }
        ScrollView s = new ScrollView(a); s.addView(col); d.setContentView(s);
        Window w = d.getWindow();
        if (w != null) {
            w.setBackgroundDrawable(new ColorDrawable(0)); w.setGravity(Gravity.BOTTOM); w.setWindowAnimations(android.R.style.Animation_InputMethod); w.setDimAmount(0.6f);
            android.util.DisplayMetrics dm = a.getResources().getDisplayMetrics();
            w.setLayout(Math.min(dm.widthPixels, Ui.dp(a, 420)), ViewGroup.LayoutParams.WRAP_CONTENT);
        }
        d.show();
        if (primera != null) primera.requestFocus();
    }
}
