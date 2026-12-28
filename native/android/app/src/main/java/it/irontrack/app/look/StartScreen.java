package it.irontrack.app.look;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.LayerDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewTreeObserver;
import android.view.Window;
import android.webkit.WebView;

import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import it.irontrack.app.R;

/**
 * Avvio senza lampi: la schermata di avvio del sistema resta finché la pagina è pronta (o per MAX_WAIT),
 * e la finestra e la WebView hanno già il colore di fondo del tema scelto in Ferro, non il bianco predefinito.
 * La schermata del sistema segue però la modalità del telefono: se Ferro ha un altro fondo (telefono chiaro, Ferro scuro)
 * la si lascia andare subito e al suo posto se ne disegna una uguale con il colore di Ferro.
 */
public final class StartScreen {
    private static final String PREFS = "ferro_look";
    private static final long MAX_WAIT = 3000;
    private static final long MAX_DRAW_WAIT = 250;

    private static final Handler main = new Handler(Looper.getMainLooper());
    private static boolean ready;
    private static Runnable onShown;
    private static Runnable removeCover;

    private StartScreen() {}

    /** Da chiamare in onCreate, dopo che la WebView esiste. */
    public static void hold(Activity activity, WebView web) {
        // niente scurimento automatico del telefono: Ferro ha già i suoi temi chiaro e scuro
        if (Build.VERSION.SDK_INT >= 29) {
            activity.getWindow().getDecorView().setForceDarkAllowed(false);
            if (web != null) web.setForceDarkAllowed(false);
        }
        applySaved(activity, web);
        // Capacitor (SystemBars) mette in coda il fondo e le icone delle barre secondo il telefono: subito dopo si rimettono i nostri
        main.post(() -> applySaved(activity, web));
        ready = false;
        onShown = null;
        removeCover = null;
        View content = activity.findViewById(android.R.id.content);
        main.postDelayed(() -> release(content), MAX_WAIT);
        SharedPreferences p = prefs(activity);
        int system = ContextCompat.getColor(activity, R.color.ferro_splash_background);
        if (p.getInt("color", system) != system) {
            cover(activity, p.getInt("color", system));
            return;
        }
        content.getViewTreeObserver().addOnPreDrawListener(new ViewTreeObserver.OnPreDrawListener() {
            @Override
            public boolean onPreDraw() {
                if (!ready) return false;
                // l'osservatore può essere cambiato quando la vista è stata agganciata alla finestra
                content.getViewTreeObserver().removeOnPreDrawListener(this);
                return true;
            }
        });
    }

    /** Logo su fondo di Ferro sopra tutta la finestra, barre comprese, finché la pagina è pronta. */
    private static void cover(Activity activity, int color) {
        Drawable logo = ContextCompat.getDrawable(activity, R.drawable.ferro_splash_logo);
        if (logo == null) return;
        ViewGroup decor = (ViewGroup) activity.getWindow().getDecorView();
        LayerDrawable cover = new LayerDrawable(new Drawable[] { new ColorDrawable(color), logo });
        int size = Math.round(96 * activity.getResources().getDisplayMetrics().density);
        cover.setLayerSize(1, size, size);
        cover.setLayerGravity(1, Gravity.CENTER);
        centerLogo(decor, cover);
        cover.setBounds(0, 0, decor.getWidth(), decor.getHeight());
        View.OnLayoutChangeListener fit = (v, l, t, r, b, ol, ot, or, ob) -> {
            centerLogo(decor, cover);
            cover.setBounds(0, 0, r - l, b - t);
        };
        decor.addOnLayoutChangeListener(fit);
        decor.getOverlay().add(cover);
        removeCover = () -> {
            decor.removeOnLayoutChangeListener(fit);
            decor.getOverlay().remove(cover);
        };
    }

    /** Fino ad Android 11 il sistema centra il logo tra le due barre, non su tutto lo schermo: senza questo il logo salterebbe. */
    private static void centerLogo(View decor, LayerDrawable cover) {
        if (Build.VERSION.SDK_INT >= 31) return;
        WindowInsetsCompat insets = ViewCompat.getRootWindowInsets(decor);
        if (insets == null) return;
        Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars());
        cover.setLayerInsetTop(1, bars.top);
        cover.setLayerInsetBottom(1, bars.bottom);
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
        if (removeCover != null) removeCover.run();
        removeCover = null;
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
        // Da Android 15 le barre sono trasparenti e si vede il fondo della finestra; prima hanno un colore loro
        if (Build.VERSION.SDK_INT < 35) {
            window.setStatusBarColor(color);
            window.setNavigationBarColor(color);
        }
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(window, window.getDecorView());
        bars.setAppearanceLightStatusBars(!dark);
        bars.setAppearanceLightNavigationBars(!dark);
    }

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}
