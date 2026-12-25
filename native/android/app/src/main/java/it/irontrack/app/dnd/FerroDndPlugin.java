package it.irontrack.app.dnd;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.provider.Settings;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Ponte tra l'app web (src/services/dnd.ts) e il Non disturbare dell'allenamento (WorkoutDnd). */
@CapacitorPlugin(name = "FerroDnd")
public class FerroDndPlugin extends Plugin {

    @PluginMethod
    public void status(PluginCall call) {
        JSObject r = new JSObject();
        r.put("supported", WorkoutDnd.supported());
        r.put("granted", WorkoutDnd.granted(getContext()));
        call.resolve(r);
    }

    /** Apre l'elenco di Android «Accesso a Non disturbare», dove l'utente accende Ferro. */
    @PluginMethod
    public void openAccessSettings(PluginCall call) {
        Intent i = new Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(i);
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("Impostazione non disponibile su questo telefono");
        }
    }

    /** { profile, name, until (ms), calls, messages, repeatCallers, reminders, media } */
    @PluginMethod
    public void start(PluginCall call) {
        if (!WorkoutDnd.supported() || !WorkoutDnd.granted(getContext())) {
            call.reject("Accesso al Non disturbare non concesso", "PERMISSION");
            return;
        }
        try {
            WorkoutDnd.start(getContext(), call.getData());
            call.resolve();
        } catch (RuntimeException e) {
            call.reject("Non disturbare non acceso: " + e.getMessage());
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        try {
            WorkoutDnd.stop(getContext());
            call.resolve();
        } catch (RuntimeException e) {
            call.reject("Non disturbare non spento: " + e.getMessage());
        }
    }
}
