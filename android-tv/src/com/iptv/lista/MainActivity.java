package com.iptv.lista;

import android.app.Activity;
import android.graphics.Color;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

/** Envuelve la web del proyecto en una app: pantalla completa, modo TV y boton Atras conectado a la pagina. */
public class MainActivity extends Activity {
    private static final String URL = "https://jmbozo.github.io/iptv-lista/?tv=1";
    private WebView web;
    private FrameLayout raiz;
    private View vistaCompleta;
    private WebChromeClient.CustomViewCallback cbCompleta;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        raiz = new FrameLayout(this);
        raiz.setBackgroundColor(Color.parseColor("#060a1c"));
        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#060a1c"));
        raiz.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(raiz);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        s.setUserAgentString(s.getUserAgentString() + " AndroidTV");
        s.setCacheMode(WebSettings.LOAD_DEFAULT);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame()) {
                    v.loadData("<body style='background:#060a1c;color:#f1f4ff;font:28px sans-serif;padding:60px'>"
                        + "<h1>Sin conexión</h1><p>No se pudo abrir la lista. Revisa el internet de la TV y vuelve a abrir la app.</p></body>",
                        "text/html; charset=utf-8", "UTF-8");
                }
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onShowCustomView(View v, CustomViewCallback cb) {
                if (vistaCompleta != null) { cb.onCustomViewHidden(); return; }
                vistaCompleta = v; cbCompleta = cb;
                raiz.addView(v, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                web.setVisibility(View.GONE);
            }
            @Override
            public void onHideCustomView() {
                if (vistaCompleta == null) return;
                raiz.removeView(vistaCompleta);
                vistaCompleta = null;
                if (cbCompleta != null) cbCompleta.onCustomViewHidden();
                web.setVisibility(View.VISIBLE);
                web.requestFocus();
            }
            @Override
            public boolean onConsoleMessage(ConsoleMessage m) { return true; }
        });
        web.loadUrl(URL);
        web.requestFocus();
    }

    /** Atras: primero lo resuelve la pagina (cierra reproductor, sale de una serie); si no hay nada que cerrar, sale de la app. */
    @Override
    public void onBackPressed() {
        if (vistaCompleta != null) { web.getWebChromeClient().onHideCustomView(); return; }
        web.evaluateJavascript("(function(){try{return !!(window.iptvAtras&&window.iptvAtras())}catch(e){return false}})()", v -> {
            if (!"true".equals(v)) finish();
        });
    }

    @Override
    public boolean onKeyDown(int code, KeyEvent e) {
        if (code == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE || code == KeyEvent.KEYCODE_MEDIA_PLAY || code == KeyEvent.KEYCODE_MEDIA_PAUSE) {
            web.evaluateJavascript("(function(){var v=document.getElementById('video');if(v){v.paused?v.play():v.pause()}})()", null);
            return true;
        }
        return super.onKeyDown(code, e);
    }

    @Override protected void onPause() { super.onPause(); web.onPause(); }
    @Override protected void onResume() { super.onResume(); web.onResume(); }
    @Override protected void onDestroy() { web.destroy(); super.onDestroy(); }
}
