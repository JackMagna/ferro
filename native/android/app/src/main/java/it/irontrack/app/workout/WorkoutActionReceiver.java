package it.irontrack.app.workout;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.List;

/**
 * Pulsanti della notifica: «Serie fatta», «+30 s», «Salta». Ogni pulsante porta con sé allenamento, esercizio e serie:
 * un secondo tocco su una notifica non ancora ridisegnata non segna la serie dopo.
 */
public class WorkoutActionReceiver extends BroadcastReceiver {
    static final String DONE = "done";
    static final String MORE = "more";
    static final String SKIP = "skip";

    static PendingIntent intent(Context c, String action, JSONObject m) {
        Intent i = new Intent(c, WorkoutActionReceiver.class);
        // i dati (non gli extra) distinguono un PendingIntent dall'altro
        i.setData(new Uri.Builder().scheme("ferro").authority("workout")
            .appendPath(action).appendPath(m.optString("run")).appendPath(position(m)).build());
        return PendingIntent.getBroadcast(c, 4104, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static String position(JSONObject m) {
        return m.optInt("ei") + "-" + m.optInt("si");
    }

    @Override
    public void onReceive(Context c, Intent intent) {
        Uri uri = intent.getData();
        List<String> path = uri == null ? null : uri.getPathSegments();
        if (path == null || path.size() != 3) return;
        JSONObject m = WorkoutStore.state(c);
        if (!path.get(1).equals(m.optString("run")) || !path.get(2).equals(position(m))) return;
        long now = System.currentTimeMillis();
        JSONObject command = null;
        switch (path.get(0)) {
            case DONE: command = WorkoutModel.done(m, now); break;
            case MORE: command = WorkoutModel.more(m, now); break;
            case SKIP: command = WorkoutModel.skip(m, now); break;
            default: break;
        }
        if (command != null) WorkoutStore.enqueue(c, new JSONArray().put(command));
    }
}
