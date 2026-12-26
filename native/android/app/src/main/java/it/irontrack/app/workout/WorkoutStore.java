package it.irontrack.app.workout;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

import it.irontrack.app.dnd.WorkoutDnd;

/**
 * L'allenamento in corso sul telefono. A decidere è la pagina web (setFromWeb); i comandi dalla notifica e
 * dall'orologio (enqueue) si applicano subito al modello salvato e restano in coda finché la pagina non li conferma
 * nel campo ack: funziona anche con la pagina sospesa o l'app chiusa.
 */
final class WorkoutStore {
    private static final String KEY_STATE = "state";
    private static final String KEY_QUEUE = "queue";
    private static final String KEY_HR = "hr";

    /** Avvisa la pagina, se c'è (FerroWorkoutPlugin). */
    static volatile Runnable listener = null;

    private WorkoutStore() {}

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("ferro_workout", Context.MODE_PRIVATE);
    }

    static synchronized JSONObject state(Context c) {
        return WorkoutModel.parse(prefs(c).getString(KEY_STATE, "{}"));
    }

    static synchronized JSONArray queue(Context c) {
        return WorkoutModel.parseArray(prefs(c).getString(KEY_QUEUE, "[]"));
    }

    /** Ultimo battito dell'orologio; null se non è di questo allenamento. */
    static synchronized JSONObject hr(Context c) {
        JSONObject hr = WorkoutModel.parse(prefs(c).getString(KEY_HR, "{}"));
        return WorkoutModel.sameRun(state(c), hr) ? hr : null;
    }

    static synchronized void setFromWeb(Context c, JSONObject state) {
        JSONArray left = WorkoutModel.rebase(queue(c), state);
        save(c, state, left);
        WorkoutNotice.render(c, state);
        WatchLink.send(c, state);
    }

    static void enqueue(Context c, JSONArray commands) {
        synchronized (WorkoutStore.class) {
            JSONObject state = state(c);
            JSONArray queue = queue(c);
            if (!WorkoutModel.addNew(queue, commands, state)) return;
            save(c, state, queue);
            WorkoutNotice.render(c, state);
            WatchLink.send(c, state);
            // «Termina» dall'orologio con la pagina chiusa: a spegnere il Non disturbare non c'è nessun altro
            if (state.optLong("finishAt") > 0) WorkoutDnd.stop(c);
        }
        notifyPage();
    }

    static void setHr(Context c, JSONObject hr) {
        synchronized (WorkoutStore.class) {
            if (!WorkoutModel.sameRun(state(c), hr)) return;
            prefs(c).edit().putString(KEY_HR, hr.toString()).apply();
        }
        notifyPage();
    }

    static synchronized void clear(Context c) {
        prefs(c).edit().clear().apply();
        WorkoutNotice.cancel(c);
        WatchLink.clear(c);
    }

    private static void save(Context c, JSONObject state, JSONArray queue) {
        prefs(c).edit().putString(KEY_STATE, state.toString()).putString(KEY_QUEUE, queue.toString()).apply();
    }

    private static void notifyPage() {
        Runnable r = listener;
        if (r != null) r.run();
    }
}
