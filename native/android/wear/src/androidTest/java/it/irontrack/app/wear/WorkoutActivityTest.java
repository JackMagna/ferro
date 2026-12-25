package it.irontrack.app.wear;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.os.Handler;
import android.os.Looper;
import android.view.PixelCopy;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.io.File;
import java.io.FileOutputStream;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import it.irontrack.app.workout.WorkoutModel;

/**
 * La schermata dell'orologio con un allenamento mandato «dal telefono» (WatchStore.fromPhone), senza telefono vero.
 * Le schermate finiscono negli artifact del workflow «Test orologio».
 */
@RunWith(AndroidJUnit4.class)
public class WorkoutActivityTest {
    private final Instrumentation in = InstrumentationRegistry.getInstrumentation();
    private final Context c = in.getTargetContext();
    private Activity activity;

    /** Due esercizi da due serie; recupero 90 s. Testi come li manda workoutModel.ts. */
    private static JSONObject model() throws Exception {
        String labels = "{exDone:'{name} · fatto',next:'Passa al prossimo esercizio',rest:'Recupero',restThen:'Recupero · poi {next}',"
            + "sub:'{day} · {done} di {total} serie',done:'Serie fatta',check:'Fatto',more:'+30 s',skip:'Salta',then:'Poi {next}',load:'Carico',"
            + "reps:'Ripetizioni',secs:'Secondi',bpm:'battiti al minuto',sets:'{done} di {total} serie',exercises:'Esercizi',finish:'Termina',"
            + "finishAsk:'Salvare l’allenamento?',save:'Salva',back:'Continua',allDone:'Allenamento completato',saved:'Allenamento inviato al telefono',"
            + "savedHint:'Se non lo vedi tra i progressi, apri Allenamento in Ferro sul telefono.'}";
        return new JSONObject("{v:1,run:'prova',started:0,day:'Spinta A',ei:0,si:0,endAt:0,restSec:0,alert:true,hr:false,finishAt:0,ack:[],ex:["
            + "{id:'a',name:'Panca piana con bilanciere',rx:'2X8',rest:90,kind:'load',step:2.5,sets:[" + set(102.5, 1) + "," + set(102.5, 2) + "]},"
            + "{id:'b',name:'Croci ai cavi',rx:'2X12',rest:90,kind:'load',step:1,sets:[" + set(15, 1) + "," + set(15, 2) + "]}],labels:" + labels + "}");
    }

    private static String set(double w, int n) {
        return "{w:" + w + ",r:8,s:0,c:false,n:" + (n - 1) + ",l:'serie " + n + " di 2'}";
    }

    @Before
    public void open() throws Exception {
        WatchStore.fromPhone(c, new JSONObject());
        activity = in.startActivitySync(new Intent(c, WorkoutActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
    }

    @After
    public void close() {
        WatchStore.fromPhone(c, new JSONObject());
        activity.finish();
        in.waitForIdleSync();
    }

    private void waitFor(int page) throws Exception {
        for (int i = 0; i < 50; i++) {
            if (activity.findViewById(page).getVisibility() == View.VISIBLE) return;
            Thread.sleep(100);
        }
        throw new AssertionError("pagina non mostrata: " + activity.getResources().getResourceEntryName(page));
    }

    private void tap(int id) {
        in.runOnMainSync(() -> assertTrue(activity.findViewById(id).performClick()));
        in.waitForIdleSync();
    }

    private String text(int id) {
        return ((TextView) activity.findViewById(id)).getText().toString();
    }

    /** Il testo si vede tutto: niente puntini, dentro lo schermo. */
    private void readable(int... ids) {
        for (int id : ids) {
            TextView v = activity.findViewById(id);
            String name = activity.getResources().getResourceEntryName(id);
            assertTrue(name + " non visibile", v.isShown() && v.getHeight() > 0);
            for (int i = 0; i < v.getLineCount(); i++) assertEquals(name + " tagliato", 0, v.getLayout().getEllipsisCount(i));
            int[] at = new int[2];
            v.getLocationOnScreen(at);
            assertTrue(name + " fuori dallo schermo", at[1] >= 0 && at[1] + v.getHeight() <= activity.getWindow().getDecorView().getHeight());
        }
    }

    /** Copia la finestra di Ferro e non lo schermo: sull'emulatore appena acceso il sistema può ancora coprirla. */
    private void shot(String name) throws Exception {
        Thread.sleep(300);
        View root = activity.getWindow().getDecorView();
        Bitmap b = Bitmap.createBitmap(root.getWidth(), root.getHeight(), Bitmap.Config.ARGB_8888);
        CountDownLatch copied = new CountDownLatch(1);
        PixelCopy.request(activity.getWindow(), b, result -> copied.countDown(), new Handler(Looper.getMainLooper()));
        assertTrue("schermata " + name, copied.await(5, TimeUnit.SECONDS));
        try (FileOutputStream out = new FileOutputStream(new File(c.getExternalFilesDir(null), name + ".png"))) {
            b.compress(Bitmap.CompressFormat.PNG, 100, out);
        }
    }

    private JSONObject last() {
        JSONArray outbox = WatchStore.outbox(c);
        return outbox.optJSONObject(outbox.length() - 1);
    }

    @Test
    public void allenamentoDallaPrimaSerieAllaFine() throws Exception {
        waitFor(R.id.page_idle);
        shot("1-attesa");

        WatchStore.fromPhone(c, model());
        waitFor(R.id.page_set);
        assertEquals("Panca piana con bilanciere", text(R.id.set_name));
        assertEquals("Serie 1 di 2", text(R.id.set_number));
        assertEquals("102,5 kg", text(R.id.set_weight));
        readable(R.id.set_weight, R.id.set_reps, R.id.set_done, R.id.set_number);
        shot("2-serie");

        // carico corretto: un passo da 2,5 kg, vale anche per la serie dopo
        tap(R.id.set_weight);
        waitFor(R.id.page_edit);
        tap(R.id.edit_plus);
        assertEquals("105 kg", text(R.id.edit_value));
        readable(R.id.edit_label, R.id.edit_value, R.id.edit_save);
        shot("3-carico");
        tap(R.id.edit_save);
        waitFor(R.id.page_set);
        assertEquals("edit", last().optString("t"));

        tap(R.id.set_done);
        waitFor(R.id.page_rest);
        assertTrue(text(R.id.rest_time).startsWith("1:"));
        assertEquals("Poi 105 kg × 8", text(R.id.rest_next));
        readable(R.id.rest_title, R.id.rest_time, R.id.rest_next, R.id.rest_more, R.id.rest_skip);
        shot("4-recupero");
        tap(R.id.rest_more);
        waitUntil(() -> text(R.id.rest_time).startsWith("2:") || text(R.id.rest_time).startsWith("1:5"), "+30 s");

        // il telefono risponde con un modello che non comprende ancora i comandi: non si torna indietro
        WatchStore.fromPhone(c, model());
        in.waitForIdleSync();
        waitFor(R.id.page_rest);
        assertEquals(3, WatchStore.outbox(c).length());
        tap(R.id.rest_skip);
        waitFor(R.id.page_set);
        assertEquals("Serie 2 di 2", text(R.id.set_number));

        tap(R.id.set_menu);
        waitFor(R.id.page_overview);
        assertEquals("1 di 4 serie", text(R.id.over_sets));
        shot("5-riepilogo");
        LinearLayout list = activity.findViewById(R.id.over_list);
        assertEquals(2, list.getChildCount());
        in.runOnMainSync(() -> list.getChildAt(1).performClick());
        waitFor(R.id.page_set);
        waitUntil(() -> "Croci ai cavi".equals(text(R.id.set_name)), "cambio esercizio");

        tap(R.id.set_menu);
        waitFor(R.id.page_overview);
        tap(R.id.over_finish);
        waitFor(R.id.page_confirm);
        readable(R.id.confirm_title, R.id.confirm_save, R.id.confirm_back);
        shot("6-conferma");
        tap(R.id.confirm_save);
        waitFor(R.id.page_saved);
        readable(R.id.saved_title, R.id.saved_hint);
        shot("7-salvato");
        assertEquals("finish", last().optString("t"));

        // il telefono passa all'allenamento dopo: la coda si svuota
        JSONObject next = model();
        WorkoutModel.put(next, "run", "dopo");
        WatchStore.fromPhone(c, next);
        assertEquals(0, WatchStore.outbox(c).length());
    }

    @Test
    public void recuperoFinitoTornaLaSerieEIlServizioSiFerma() throws Exception {
        JSONObject m = model();
        WorkoutModel.put(m, "started", System.currentTimeMillis() - 60_000);
        WorkoutModel.put(m, "endAt", System.currentTimeMillis() + 3_000);
        WorkoutModel.put(m, "restSec", 90);
        WatchStore.fromPhone(c, m);
        waitFor(R.id.page_rest);
        waitUntil(this::serviceRunning, "servizio in primo piano");
        waitFor(R.id.page_set);

        WatchStore.fromPhone(c, new JSONObject());
        waitFor(R.id.page_idle);
        waitUntil(() -> !serviceRunning(), "servizio fermo");
    }

    private interface Check { boolean ok(); }

    private void waitUntil(Check check, String what) throws Exception {
        for (int i = 0; i < 60; i++) {
            if (check.ok()) return;
            Thread.sleep(100);
        }
        throw new AssertionError("non è successo: " + what);
    }

    private boolean serviceRunning() {
        for (android.service.notification.StatusBarNotification n : c.getSystemService(android.app.NotificationManager.class).getActiveNotifications()) {
            if (n.getId() == 1) return true;
        }
        return false;
    }
}
