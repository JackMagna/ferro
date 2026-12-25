package it.irontrack.app.dnd;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.Log;

/** Spegne il Non disturbare di Ferro all'ora massima, o al riavvio del telefono (gli allarmi si perdono). */
public class DndOffReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        try {
            WorkoutDnd.stop(context);
        } catch (RuntimeException e) {
            Log.w("Ferro", "Non disturbare non spento", e);
        }
    }
}
