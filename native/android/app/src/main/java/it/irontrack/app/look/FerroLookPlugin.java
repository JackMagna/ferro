package it.irontrack.app.look;

import android.graphics.Color;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Ponte tra l'app web (src/services/look.ts) e la schermata di avvio (StartScreen). */
@CapacitorPlugin(name = "FerroLook")
public class FerroLookPlugin extends Plugin {

    /** { color: "#rrggbb", dark } */
    @PluginMethod
    public void setBackground(PluginCall call) {
        int color;
        try {
            color = Color.parseColor(call.getString("color", ""));
        } catch (IllegalArgumentException e) {
            call.reject("Colore non valido");
            return;
        }
        boolean dark = call.getData().optBoolean("dark", true);
        getActivity().runOnUiThread(() -> {
            StartScreen.save(getActivity(), getBridge().getWebView(), color, dark);
            call.resolve();
        });
    }

    /** Prima schermata pronta: si toglie quella di avvio. */
    @PluginMethod
    public void ready(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            StartScreen.ready(getActivity(), getBridge().getWebView());
            call.resolve();
        });
    }
}
