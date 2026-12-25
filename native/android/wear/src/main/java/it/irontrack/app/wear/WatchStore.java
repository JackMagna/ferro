package it.irontrack.app.wear;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import com.google.android.gms.wearable.DataItem;
import com.google.android.gms.wearable.Node;
import com.google.android.gms.wearable.PutDataRequest;
import com.google.android.gms.wearable.Wearable;

import org.json.JSONArray;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.util.Set;
import java.util.concurrent.CopyOnWriteArraySet;

import it.irontrack.app.workout.WorkoutModel;

/**
 * L'allenamento visto dall'orologio: il modello ricevuto dal telefono con sopra i comandi non ancora confermati.
 * I comandi restano in un DataItem finché il telefono non li conferma (ack), quindi si può segnare una serie anche
 * con il telefono fuori portata: Google Play Services li consegna quando i due si ritrovano.
 */
final class WatchStore {
    static final String PATH_STATE = "/ferro/state";
    private static final String PATH_COMMANDS = "/ferro/cmds";
    private static final String PATH_HR = "/ferro/hr";
    private static final String TAG = "FerroWatch";

    private static final Set<Runnable> listeners = new CopyOnWriteArraySet<>();
    private static final Handler main = new Handler(Looper.getMainLooper());

    private WatchStore() {}

    static void listen(Runnable r) {
        listeners.add(r);
    }

    static void unlisten(Runnable r) {
        listeners.remove(r);
    }

    static void changed() {
        main.post(() -> {
            for (Runnable r : listeners) r.run();
        });
    }

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("ferro_watch", Context.MODE_PRIVATE);
    }

    static synchronized JSONObject state(Context c) {
        return WorkoutModel.parse(prefs(c).getString("state", "{}"));
    }

    static synchronized JSONArray outbox(Context c) {
        return WorkoutModel.parseArray(prefs(c).getString("outbox", "[]"));
    }

    /** Allenamento cominciato e non ancora terminato. */
    static boolean active(JSONObject m) {
        return !m.optString("run").isEmpty() && m.optLong("started") > 0 && m.optLong("finishAt") == 0;
    }

    /** Modello nuovo dal telefono; vuoto quando non c'è più un allenamento. */
    static void fromPhone(Context c, JSONObject m) {
        synchronized (WatchStore.class) {
            JSONArray before = outbox(c);
            JSONArray left = WorkoutModel.rebase(before, m);
            save(c, m, left);
            if (left.length() != before.length()) sendOutbox(c, left);
        }
        changed();
    }

    static void dispatch(Context c, JSONObject command) {
        if (command == null) return;
        synchronized (WatchStore.class) {
            JSONObject m = state(c);
            JSONArray outbox = outbox(c);
            if (!WorkoutModel.addNew(outbox, new JSONArray().put(command), m)) return;
            save(c, m, outbox);
            sendOutbox(c, outbox);
        }
        changed();
    }

    private static void save(Context c, JSONObject m, JSONArray outbox) {
        prefs(c).edit().putString("state", m.toString()).putString("outbox", outbox.toString()).apply();
    }

    private static void sendOutbox(Context c, JSONArray outbox) {
        try {
            PutDataRequest req = PutDataRequest.create(PATH_COMMANDS).setUrgent();
            req.setData(outbox.toString().getBytes(StandardCharsets.UTF_8));
            Wearable.getDataClient(c).putDataItem(req).addOnFailureListener(e -> Log.w(TAG, "Comandi non inviati", e));
        } catch (RuntimeException e) {
            Log.w(TAG, "Comandi non inviati", e);
        }
    }

    /** All'apertura: l'ultimo modello mandato dal telefono, se è arrivato mentre l'app non c'era. */
    static void fetch(Context c) {
        try {
            Uri uri = new Uri.Builder().scheme(PutDataRequest.WEAR_URI_SCHEME).authority("*").path(PATH_STATE).build();
            Wearable.getDataClient(c).getDataItems(uri).addOnSuccessListener(items -> {
                for (DataItem item : items) if (item.getData() != null) fromPhone(c, parse(item.getData()));
                items.release();
            });
        } catch (RuntimeException e) {
            Log.w(TAG, "Telefono non disponibile", e);
        }
    }

    static JSONObject parse(byte[] data) {
        return WorkoutModel.parse(new String(data, StandardCharsets.UTF_8));
    }

    /* ---------- battito ---------- */

    /** Totali del battito di questo allenamento { run, bpm, sum, count, max }: restano se il sistema chiude l'app. */
    static synchronized JSONObject hr(Context c) {
        JSONObject hr = WorkoutModel.parse(prefs(c).getString("hr", "{}"));
        String run = state(c).optString("run");
        if (run.equals(hr.optString("run"))) return hr;
        hr = new JSONObject();
        WorkoutModel.put(hr, "run", run);
        return hr;
    }

    static synchronized void addBeat(Context c, int bpm) {
        JSONObject hr = hr(c);
        WorkoutModel.put(hr, "bpm", bpm);
        WorkoutModel.put(hr, "sum", hr.optLong("sum") + bpm);
        WorkoutModel.put(hr, "count", hr.optInt("count") + 1);
        WorkoutModel.put(hr, "max", Math.max(hr.optInt("max"), bpm));
        prefs(c).edit().putString("hr", hr.toString()).apply();
    }

    /** Messaggio e non DataItem: se si perde, il prossimo ha di nuovo i totali. */
    static void sendHr(Context c) {
        byte[] data = hr(c).toString().getBytes(StandardCharsets.UTF_8);
        try {
            Wearable.getNodeClient(c).getConnectedNodes().addOnSuccessListener(nodes -> {
                for (Node n : nodes) Wearable.getMessageClient(c).sendMessage(n.getId(), PATH_HR, data);
            });
        } catch (RuntimeException e) {
            Log.w(TAG, "Battito non inviato", e);
        }
    }

    /** «Termina», con il battito di tutto l'allenamento. */
    static JSONObject finish(Context c, long now) {
        JSONObject command = WorkoutModel.command(state(c), "finish", now);
        JSONObject hr = hr(c);
        if (hr.optInt("count") > 0) {
            JSONObject totals = new JSONObject();
            WorkoutModel.put(totals, "sum", hr.optLong("sum"));
            WorkoutModel.put(totals, "count", hr.optInt("count"));
            WorkoutModel.put(totals, "max", hr.optInt("max"));
            WorkoutModel.put(command, "hr", totals);
        }
        return command;
    }
}
