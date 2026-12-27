package it.irontrack.app.look;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.drawable.ColorDrawable;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.ViewTreeObserver;
import android.view.Window;
import android.webkit.WebView;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

/**
 * Avvio senza lampi: la schermata di avvio del sistema resta finché la pagina è pronta (o per MAX_WAIT),
 * e la finestra e la WebView hanno già il colore di fondo del tema scelto in Ferro, non il bianco predefinito.
 */
public final class StartScreen {
    private static final String PREFS = "ferro_look";
    private static final long MAX_WAIT = 3000;
    private static final long MAX_DRAW_WAIT = 250;

    private static final Handler main = new Handler(Looper.getMainLooper());
    private static boolean ready;
    private static Runnable onShown;

    private StartScreen() {}

    /** Da chiamare in onCreate, dopo che la WebView esiste. */
    public static void hold(Activity activity, WebView web) {
        applySaved(activity, web);
        ready = false;
        onShown = null;
        View content = activity.findViewById(android.R.id.content);
        content.getViewTreeObserver().addOnPreDrawListener(new ViewTreeObserver.OnPreDrawListener() {
            @Override
            public boolean onPreDraw() {
                if (!ready) return false;
                // l'osservatore può essere cambiato quando la vista è stata agganciata alla finestra
                content.getViewTreeObserver().removeOnPreDrawListener(this);
                return true;
            }
        });
        main.postDelayed(() -> release(content), MAX_WAIT);
    }

    /** La pagina è pronta: si aspetta solo che la WebView abbia qualcosa da disegnare. */
    static void ready(Activity activity, WebView web, Runnable shown) {
        View content = activity.findViewById(android.R.id.content);
        if (ready || content == null) {
            shown.run();
            return;
        }
        onShown = shown;
        web.postVisualStateCallback(1, new WebView.VisualStateCallback() {
            @Override
            public void onComplete(long id) { release(content); }
        });
        main.postDelayed(() -> release(content), MAX_DRAW_WAIT);
    }

    private static void release(View content) {
        if (ready) return;
        ready = true;
        content.invalidate();
        if (onShown != null) onShown.run();
        onShown = null;
    }

    /** Colore di fondo e icone delle barre di sistema del tema di Ferro, ricordati per il prossimo avvio. */
    static void save(Activity activity, WebView web, int color, boolean dark) {
        prefs(activity).edit().putInt("color", color).putBoolean("dark", dark).apply();
        applySaved(activity, web);
    }

    public static void applySaved(Activity activity, WebView web) {
        SharedPreferences p = prefs(activity);
        if (!p.contains("color")) return; // primo avvio: vale il fondo di values/ e values-night/
        int color = p.getInt("color", 0);
        boolean dark = p.getBoolean("dark", true);
        Window window = activity.getWindow();
        window.setBackgroundDrawable(new ColorDrawable(color));
        if (web != null) web.setBackgroundColor(color);
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(window, window.getDecorView());
        bars.setAppearanceLightStatusBars(!dark);
        bars.setAppearanceLightNavigationBars(!dark);
    }

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}
