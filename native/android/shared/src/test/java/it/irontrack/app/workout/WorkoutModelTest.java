package it.irontrack.app.workout;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Scanner;

/** Gli stessi casi li prova src/lib/__tests__/workoutModel.test.ts sulla versione TypeScript. */
public class WorkoutModelTest {
    private static JSONArray cases() {
        InputStream in = WorkoutModelTest.class.getResourceAsStream("/workout-cases.json");
        try (Scanner s = new Scanner(in, StandardCharsets.UTF_8.name()).useDelimiter("\\A")) {
            return WorkoutModel.parseArray(s.next());
        }
    }

    private static JSONObject caseModel(int i) {
        return cases().optJSONObject(i).optJSONObject("model");
    }

    @Test
    public void stessiRisultatiDellaPagina() throws Exception {
        JSONArray all = cases();
        assertTrue(all.length() > 10);
        for (int i = 0; i < all.length(); i++) {
            JSONObject c = all.getJSONObject(i);
            String name = c.getString("name");
            JSONObject m = c.getJSONObject("model"), e = c.getJSONObject("expect");
            JSONArray commands = c.getJSONArray("commands");
            for (int j = 0; j < commands.length(); j++) WorkoutModel.apply(m, commands.getJSONObject(j));
            for (String k : new String[] { "ei", "si", "started", "endAt", "restSec", "finishAt" }) assertEquals(name + ": " + k, e.getLong(k), m.getLong(k));
            assertEquals(name + ": ack", e.getJSONArray("ack").toString(), m.getJSONArray("ack").toString());
            for (int x = 0; x < m.getJSONArray("ex").length(); x++) {
                JSONObject ex = m.getJSONArray("ex").getJSONObject(x);
                JSONArray sets = ex.getJSONArray("sets");
                JSONArray want = e.has("sets") ? e.getJSONObject("sets").optJSONArray(ex.getString("id")) : null;
                for (int s = 0; want != null && s < want.length(); s++) {
                    assertEquals(name + ": carico", want.getJSONArray(s).getDouble(0), sets.getJSONObject(s).getDouble("w"), 0);
                    assertEquals(name + ": ripetizioni", want.getJSONArray(s).getInt(1), sets.getJSONObject(s).getInt("r"));
                    assertEquals(name + ": fatta", want.getJSONArray(s).getInt(2) == 1, sets.getJSONObject(s).getBoolean("c"));
                }
                JSONArray secs = e.has("secs") ? e.getJSONObject("secs").optJSONArray(ex.getString("id")) : null;
                for (int s = 0; secs != null && s < secs.length(); s++) assertEquals(name + ": secondi", secs.getInt(s), sets.getJSONObject(s).getInt("s"));
            }
        }
    }

    @Test
    public void laCodaRestaFinchéLaPaginaNonConferma() {
        JSONArray queue = new JSONArray();
        JSONObject m = caseModel(0);
        JSONObject done = WorkoutModel.done(m, 1000);
        assertTrue(WorkoutModel.addNew(queue, new JSONArray().put(done), m));
        assertFalse("secondo arrivo dello stesso comando", WorkoutModel.addNew(queue, new JSONArray().put(done), m));
        assertEquals(1, queue.length());

        // la pagina manda ancora il modello vecchio: il comando resta in coda e si riapplica
        JSONObject old = caseModel(0);
        queue = WorkoutModel.rebase(queue, old);
        assertEquals(1, queue.length());
        assertEquals(1, old.optInt("si"));

        // la pagina conferma: esce dalla coda e non si applica due volte
        JSONObject confirmed = caseModel(0);
        WorkoutModel.put(confirmed, "ack", new JSONArray().put(done.optString("id")));
        assertEquals(0, WorkoutModel.rebase(queue, confirmed).length());
        assertEquals(0, confirmed.optInt("si"));

        // allenamento nuovo: i comandi di quello vecchio si buttano
        JSONObject other = caseModel(0);
        WorkoutModel.put(other, "run", "w2");
        assertEquals(0, WorkoutModel.rebase(queue, other).length());
    }

    @Test
    public void testiDellaNotifica() {
        JSONObject m = caseModel(0);
        WorkoutModel.put(m, "day", "Giorno A");
        JSONObject labels = new JSONObject();
        WorkoutModel.put(labels, "sub", "{day} · {done} di {total} serie");
        WorkoutModel.put(labels, "restThen", "Recupero · poi {next}");
        WorkoutModel.put(labels, "exDone", "{name} · fatto");
        WorkoutModel.put(labels, "next", "Passa al prossimo esercizio");
        WorkoutModel.put(m, "labels", labels);
        WorkoutModel.put(WorkoutModel.set(m), "w", 82.5);
        assertEquals("Panca piana · serie 1 di 3", WorkoutModel.title(m));
        assertEquals("82,5 kg × 8 · 3X8", WorkoutModel.text(m));
        assertEquals("Recupero · poi 82,5 kg × 8", WorkoutModel.restText(m));
        assertEquals("Giorno A · 0 di 6 serie", WorkoutModel.sub(m));
        assertEquals("Panca piana, serie 1 di 3: 82,5 kg × 8", WorkoutModel.endText(m));

        WorkoutModel.put(m, "ei", 1);
        assertEquals("45\" · 2x45''", WorkoutModel.text(m));
        WorkoutModel.put(m, "ei", 2);
        assertEquals("20'", WorkoutModel.text(m));
        WorkoutModel.apply(m, WorkoutModel.done(m, 1000));
        assertEquals("Corsa · fatto", WorkoutModel.title(m));
        assertEquals("Giorno A · 1 di 6 serie", WorkoutModel.sub(m));
        assertNull("serie già fatta: niente da segnare", WorkoutModel.done(m, 2000));
    }

    @Test
    public void numeriEPiùTrentaSecondi() {
        assertEquals("80", WorkoutModel.number(80));
        assertEquals("1,125", WorkoutModel.number(1.125));
        assertEquals("100", WorkoutModel.number(100.0));
        JSONObject m = caseModel(0);
        WorkoutModel.put(m, "endAt", 9000L);
        assertEquals(39_000, WorkoutModel.more(m, 5000).optLong("end"));
        assertEquals("recupero già finito: da adesso", 50_000, WorkoutModel.more(m, 20_000).optLong("end"));
    }

    @Test
    public void perLatoUnaSerieÈFattaConEntrambiILati() throws Exception {
        JSONObject ex = new JSONObject("{\"sets\":[{\"n\":0,\"c\":true},{\"n\":0,\"c\":false},{\"n\":1,\"c\":true},{\"n\":1,\"c\":true}]}");
        assertEquals(1, WorkoutModel.count(ex)[0]);
        assertEquals(2, WorkoutModel.count(ex)[1]);
    }
}
