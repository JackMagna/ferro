package it.irontrack.app.haptics;

import android.content.Context;
import android.media.AudioAttributes;
import android.os.Build;
import android.os.VibrationAttributes;
import android.os.VibrationEffect;
import android.os.Vibrator;

import com.getcapacitor.JSArray;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONException;

/**
 * Vibrazioni con durata e forza decise dall'app web (src/lib/haptics.ts). navigator.vibrate non può regolare la forza.
 * Gli scatti seguono l'impostazione «Vibrazione al tocco» del telefono, la fine del recupero quella delle sveglie.
 */
@CapacitorPlugin(name = "FerroHaptics")
public class FerroHapticsPlugin extends Plugin {

    /** { timings: ms[], amplitudes: 0-255[], alert } */
    @PluginMethod
    public void play(PluginCall call) {
        Vibrator v = (Vibrator) getContext().getSystemService(Context.VIBRATOR_SERVICE);
        JSArray timings = call.getArray("timings");
        JSArray amplitudes = call.getArray("amplitudes");
        if (v == null || !v.hasVibrator() || timings == null || amplitudes == null || timings.length() == 0 || timings.length() != amplitudes.length()) {
            call.resolve();
            return;
        }
        try {
            long[] ms = new long[timings.length()];
            int[] force = new int[ms.length];
            for (int i = 0; i < ms.length; i++) {
                ms[i] = Math.max(1, Math.min(1000, timings.getLong(i)));
                force[i] = Math.max(0, Math.min(255, amplitudes.getInt(i)));
            }
            boolean alert = call.getData().optBoolean("alert", false);
            // senza controllo della forza Android usa quella piena per ogni valore diverso da 0
            VibrationEffect effect = VibrationEffect.createWaveform(ms, force, -1);
            if (Build.VERSION.SDK_INT >= 33) {
                v.vibrate(effect, VibrationAttributes.createForUsage(alert ? VibrationAttributes.USAGE_ALARM : VibrationAttributes.USAGE_TOUCH));
            } else {
                v.vibrate(effect, new AudioAttributes.Builder()
                    .setUsage(alert ? AudioAttributes.USAGE_ALARM : AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build());
            }
            call.resolve();
        } catch (JSONException | RuntimeException e) {
            call.reject("Vibrazione non riuscita: " + e.getMessage());
        }
    }
}
