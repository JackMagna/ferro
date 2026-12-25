package it.irontrack.app.workout;

import android.content.Context;
import android.net.Uri;
import android.util.Log;

import com.google.android.gms.wearable.CapabilityClient;
import com.google.android.gms.wearable.PutDataRequest;
import com.google.android.gms.wearable.Wearable;

import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.util.function.Consumer;

/**
 * Collegamento con l'app sull'orologio (native/android/wear) attraverso il Data Layer di Google Play Services:
 * i dati passano dal Bluetooth tra telefono e orologio, senza server di Ferro.
 * Sui telefoni senza Google Play Services, o senza orologio, non succede niente.
 */
final class WatchLink {
    static final String PATH_STATE = "/ferro/state";
    static final String PATH_COMMANDS = "/ferro/cmds";
    static final String PATH_HR = "/ferro/hr";
    /** Dichiarata dall'app dell'orologio in res/values/wear.xml. */
    private static final String CAPABILITY = "ferro_watch";
    private static final String TAG = "FerroWatch";

    private WatchLink() {}

    static void send(Context c, JSONObject state) {
        try {
            PutDataRequest req = PutDataRequest.create(PATH_STATE).setUrgent();
            req.setData(state.toString().getBytes(StandardCharsets.UTF_8));
            Wearable.getDataClient(c).putDataItem(req).addOnFailureListener(e -> Log.d(TAG, "Stato non inviato: " + e.getMessage()));
        } catch (RuntimeException e) {
            Log.d(TAG, "Orologio non disponibile: " + e.getMessage());
        }
    }

    static void clear(Context c) {
        try {
            Wearable.getDataClient(c).deleteDataItems(new Uri.Builder().scheme(PutDataRequest.WEAR_URI_SCHEME).path(PATH_STATE).build());
        } catch (RuntimeException e) {
            Log.d(TAG, "Orologio non disponibile: " + e.getMessage());
        }
    }

    /** Un orologio associato ha l'app di Ferro? Conta anche se in questo momento è lontano. */
    static void installed(Context c, Consumer<Boolean> result) {
        try {
            Wearable.getCapabilityClient(c).getCapability(CAPABILITY, CapabilityClient.FILTER_ALL)
                .addOnSuccessListener(info -> result.accept(!info.getNodes().isEmpty()))
                .addOnFailureListener(e -> result.accept(false));
        } catch (RuntimeException e) {
            result.accept(false);
        }
    }
}
