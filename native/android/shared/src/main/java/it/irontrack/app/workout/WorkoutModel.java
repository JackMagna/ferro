package it.irontrack.app.workout;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.math.BigDecimal;
import java.math.RoundingMode;

/**
 * Allenamento in corso, condiviso dall'app del telefono (notifica) e da quella dell'orologio.
 * Il modello arriva dalla pagina web (src/lib/workoutModel.ts, che ne descrive i campi). Qui si applicano i comandi
 * quando la pagina è sospesa: il risultato deve essere identico a quello di applyCommands in TypeScript,
 * e lo controllano gli stessi casi (shared/src/test/resources/workout-cases.json).
 */
public final class WorkoutModel {
    private WorkoutModel() {}

    /* ---------- comandi ---------- */

    /** Comando nuovo sulla serie da fare. */
    public static JSONObject command(JSONObject m, String type, long now) {
        JSONObject c = new JSONObject();
        put(c, "id", Long.toString(now, 36) + "-" + Integer.toString((int) (Math.random() * 1_000_000), 36));
        put(c, "run", m.optString("run"));
        put(c, "t", type);
        put(c, "at", now);
        return c;
    }

    /** «Serie fatta» sulla serie corrente, con i valori mostrati. null se non c'è niente da segnare. */
    public static JSONObject done(JSONObject m, long now) {
        JSONObject ex = exercise(m);
        JSONObject set = set(m);
        if (ex == null || set == null || set.optBoolean("c")) return null;
        JSONObject c = command(m, "done", now);
        put(c, "ex", ex.optString("id"));
        put(c, "set", m.optInt("si"));
        return c;
    }

    /** +30 s: dalla fine prevista, o da adesso se il recupero è già finito. */
    public static JSONObject more(JSONObject m, long now) {
        JSONObject c = command(m, "rest", now);
        put(c, "end", Math.max(now, m.optLong("endAt")) + 30_000L);
        put(c, "sec", m.optInt("restSec") + 30);
        return c;
    }

    public static JSONObject skip(JSONObject m, long now) {
        JSONObject c = command(m, "rest", now);
        put(c, "end", 0);
        put(c, "sec", 0);
        return c;
    }

    /** Applica un comando al modello. Un comando di un altro allenamento, o già compreso, non fa niente. */
    public static void apply(JSONObject m, JSONObject c) {
        String id = c.optString("id");
        if (!sameRun(m, c) || acked(m, id)) return;
        if (m.optLong("finishAt") == 0) applyOne(m, c);
        JSONArray ack = m.optJSONArray("ack");
        if (ack == null) put(m, "ack", ack = new JSONArray());
        ack.put(id);
    }

    public static boolean sameRun(JSONObject m, JSONObject c) {
        return !m.optString("run").isEmpty() && m.optString("run").equals(c.optString("run"));
    }

    public static boolean acked(JSONObject m, String id) {
        JSONArray ack = m.optJSONArray("ack");
        for (int i = 0; ack != null && i < ack.length(); i++) if (id.equals(ack.optString(i))) return true;
        return false;
    }

    private static void applyOne(JSONObject m, JSONObject c) {
        String t = c.optString("t");
        if ("rest".equals(t)) {
            put(m, "endAt", c.optLong("end"));
            put(m, "restSec", c.optInt("sec"));
            return;
        }
        if ("finish".equals(t)) {
            if (m.optLong("started") == 0) return;
            put(m, "finishAt", c.optLong("at"));
            put(m, "endAt", 0);
            put(m, "restSec", 0);
            return;
        }
        int ei = indexOf(m, c.optString("ex"));
        JSONArray all = m.optJSONArray("ex");
        if (ei < 0 || all == null) return;
        JSONObject ex = all.optJSONObject(ei);
        JSONArray sets = ex.optJSONArray("sets");
        if (sets == null || sets.length() == 0) return;
        if ("go".equals(t)) {
            put(m, "ei", ei);
            put(m, "si", firstOpen(sets));
            return;
        }
        int i = c.optInt("set", -1);
        JSONObject set = i < 0 ? null : sets.optJSONObject(i);
        if (set == null || set.optBoolean("c")) return;
        if (c.has("w") && c.optDouble("w") != set.optDouble("w")) {
            put(set, "w", c.opt("w"));
            for (int j = i + 1; j < sets.length(); j++) if (!sets.optJSONObject(j).optBoolean("c")) put(sets.optJSONObject(j), "w", c.opt("w"));
        }
        if (c.has("r")) put(set, "r", c.optInt("r"));
        if (c.optInt("s") > 0) put(set, "s", c.optInt("s"));
        if (!"done".equals(t)) return;

        put(set, "c", true);
        long at = c.optLong("at");
        if (m.optLong("started") == 0) put(m, "started", at);
        int next = -1;
        boolean complete = true;
        for (int j = 0; j < sets.length(); j++) {
            if (sets.optJSONObject(j).optBoolean("c")) continue;
            complete = false;
            if (j > i && next < 0) next = j;
        }
        if (complete && ei < all.length() - 1) {
            put(m, "ei", ei + 1);
            put(m, "si", firstOpen(all.optJSONObject(ei + 1).optJSONArray("sets")));
        } else {
            put(m, "ei", ei);
            put(m, "si", next < 0 ? i : next);
        }
        int rest = ex.optInt("rest");
        if (!"other".equals(ex.optString("kind")) && rest > 0) {
            put(m, "endAt", at + rest * 1000L);
            put(m, "restSec", rest);
        }
    }

    /* ---------- lettura ---------- */

    public static JSONObject exercise(JSONObject m) {
        JSONArray all = m.optJSONArray("ex");
        return all == null ? null : all.optJSONObject(m.optInt("ei"));
    }

    public static JSONObject set(JSONObject m) {
        JSONObject ex = exercise(m);
        JSONArray sets = ex == null ? null : ex.optJSONArray("sets");
        return sets == null ? null : sets.optJSONObject(m.optInt("si"));
    }

    public static boolean allDone(JSONObject ex) {
        JSONArray sets = ex == null ? null : ex.optJSONArray("sets");
        if (sets == null || sets.length() == 0) return false;
        for (int i = 0; i < sets.length(); i++) if (!sets.optJSONObject(i).optBoolean("c")) return false;
        return true;
    }

    /** { fatte, totali } di un esercizio: per lato una serie è fatta quando sono fatti entrambi i lati. */
    public static int[] count(JSONObject ex) {
        JSONArray sets = ex.optJSONArray("sets");
        int total = 0, done = 0, n = -1;
        boolean open = false;
        for (int i = 0; sets != null && i < sets.length(); i++) {
            JSONObject s = sets.optJSONObject(i);
            if (s.optInt("n") != n) {
                if (n >= 0 && !open) done++;
                n = s.optInt("n");
                total++;
                open = false;
            }
            if (!s.optBoolean("c")) open = true;
        }
        if (n >= 0 && !open) done++;
        return new int[] { done, total };
    }

    /** { fatte, totali } di tutto l'allenamento. */
    public static int[] count(JSONArray all) {
        int[] sum = { 0, 0 };
        for (int i = 0; all != null && i < all.length(); i++) {
            int[] n = count(all.optJSONObject(i));
            sum[0] += n[0];
            sum[1] += n[1];
        }
        return sum;
    }

    /* ---------- testi ---------- */

    /** Testo tradotto dalla pagina web: label(m, "sub", "day", "Spinta", "done", 3). */
    public static String label(JSONObject m, String key, Object... vars) {
        JSONObject labels = m.optJSONObject("labels");
        String s = labels == null ? "" : labels.optString(key);
        for (int i = 0; i + 1 < vars.length; i += 2) s = s.replace("{" + vars[i] + "}", String.valueOf(vars[i + 1]));
        return s;
    }

    /** 62.5 diventa «62,5», come nel resto di Ferro. */
    public static String number(double n) {
        return new BigDecimal(String.valueOf(n)).setScale(3, RoundingMode.HALF_UP).stripTrailingZeros().toPlainString().replace('.', ',');
    }

    /** «62,5 kg × 8», «45"» per le tenute, la prescrizione del coach per il resto. */
    public static String amount(JSONObject ex, JSONObject set) {
        if (ex == null || set == null) return "";
        String kind = ex.optString("kind");
        double w = set.optDouble("w", 0);
        if ("load".equals(kind)) return number(w) + " kg × " + set.optInt("r");
        if ("hold".equals(kind)) return (w > 0 ? number(w) + " kg · " : "") + set.optInt("s") + "\"";
        return ex.optString("rx");
    }

    /** Titolo della notifica: «Panca piana · serie 2 di 4». */
    public static String title(JSONObject m) {
        JSONObject ex = exercise(m);
        if (ex == null) return m.optString("day");
        JSONObject set = set(m);
        if (allDone(ex)) return label(m, "exDone", "name", ex.optString("name"));
        return ex.optString("name") + (set == null ? "" : " · " + set.optString("l"));
    }

    /** Quello che viene dopo: la serie da fare o l'invito a cambiare esercizio. */
    public static String next(JSONObject m) {
        JSONObject ex = exercise(m);
        return allDone(ex) ? label(m, "next") : amount(ex, set(m));
    }

    public static String text(JSONObject m) {
        JSONObject ex = exercise(m);
        String next = next(m);
        String rx = ex == null || "other".equals(ex.optString("kind")) ? "" : ex.optString("rx");
        return next.isEmpty() || rx.isEmpty() ? next + rx : next + " · " + rx;
    }

    public static String restText(JSONObject m) {
        String next = next(m);
        return next.isEmpty() ? label(m, "rest") : label(m, "restThen", "next", next);
    }

    public static String sub(JSONObject m) {
        int[] n = count(m.optJSONArray("ex"));
        return label(m, "sub", "day", m.optString("day"), "done", n[0], "total", n[1]);
    }

    public static String endText(JSONObject m) {
        JSONObject ex = exercise(m);
        if (ex == null) return "";
        if (allDone(ex)) return label(m, "endDone", "name", ex.optString("name"));
        JSONObject set = set(m);
        return ex.optString("name") + (set == null ? "" : ", " + set.optString("l") + ": " + amount(ex, set));
    }

    /* ---------- interni ---------- */

    private static int indexOf(JSONObject m, String id) {
        JSONArray all = m.optJSONArray("ex");
        for (int i = 0; all != null && i < all.length(); i++) if (id.equals(all.optJSONObject(i).optString("id"))) return i;
        return -1;
    }

    private static int firstOpen(JSONArray sets) {
        for (int i = 0; sets != null && i < sets.length(); i++) if (!sets.optJSONObject(i).optBoolean("c")) return i;
        return 0;
    }

    /** put senza eccezione: può fallire solo con numeri non finiti, che qui non esistono. */
    public static void put(JSONObject o, String key, Object value) {
        try {
            o.put(key, value);
        } catch (JSONException e) {
            throw new IllegalArgumentException(e);
        }
    }

    public static JSONObject parse(String json) {
        try {
            return new JSONObject(json);
        } catch (JSONException e) {
            return new JSONObject();
        }
    }

    public static JSONArray parseArray(String json) {
        try {
            return new JSONArray(json);
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    /** Aggiunge alla coda i comandi nuovi. true se ce n'erano. */
    public static boolean addNew(JSONArray queue, JSONArray commands, JSONObject m) {
        boolean added = false;
        for (int i = 0; i < commands.length(); i++) {
            JSONObject c = commands.optJSONObject(i);
            if (c == null || !sameRun(m, c) || acked(m, c.optString("id"))) continue;
            queue.put(c);
            apply(m, c);
            added = true;
        }
        return added;
    }

    /** Modello nuovo dalla pagina (o dal telefono): dalla coda escono i comandi che comprende già, gli altri si riapplicano. */
    public static JSONArray rebase(JSONArray queue, JSONObject m) {
        JSONArray left = new JSONArray();
        for (int i = 0; i < queue.length(); i++) {
            JSONObject c = queue.optJSONObject(i);
            if (c == null || !sameRun(m, c) || acked(m, c.optString("id"))) continue;
            left.put(c);
            apply(m, c);
        }
        return left;
    }
}
