package it.irontrack.app.wear;

import android.Manifest;
import android.app.Activity;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.GestureDetector;
import android.view.InputDevice;
import android.view.MotionEvent;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

import it.irontrack.app.workout.WorkoutModel;

/**
 * L'unica schermata dell'app. Le pagine stanno nello stesso layout e se ne vede una alla volta:
 * serie o recupero (lo decide l'allenamento), con sopra modifica dei valori, riepilogo o conferma di fine (le apre l'utente).
 * Tutti i testi dell'allenamento arrivano già tradotti dal telefono.
 */
public class WorkoutActivity extends Activity {
    private static final int[] PAGES = { R.id.page_idle, R.id.page_set, R.id.page_rest, R.id.page_edit, R.id.page_overview, R.id.page_confirm, R.id.page_saved };

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable render = this::render;
    private final Runnable tick = this::tick;
    private GestureDetector gestures;

    private JSONObject m = new JSONObject();
    /** Pagina aperta dall'utente sopra quella dell'allenamento; 0 = nessuna. */
    private int overlay = 0;
    /** Pagina mostrata adesso. */
    private int shown = 0;
    /** Testi del saluto: quando compare, sul telefono può già esserci l'allenamento dopo. */
    private JSONObject saved = null;

    /** Campo in modifica: w, r o s; e la serie a cui si riferisce. */
    private String field = "";
    private double value = 0;
    private String editing = "";
    private float rotary = 0;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        setContentView(R.layout.workout);
        gestures = new GestureDetector(this, new GestureDetector.SimpleOnGestureListener() {
            @Override
            public boolean onFling(MotionEvent a, MotionEvent b, float vx, float vy) {
                if (a == null) return false;
                float dx = b.getX() - a.getX(), dy = b.getY() - a.getY();
                float far = getWindow().getDecorView().getWidth() / 4f;
                if (dx > far && dx > Math.abs(dy) * 1.5f) {
                    onBackPressed();
                    return true;
                }
                if (-dy > far && -dy > Math.abs(dx) * 1.5f && (shown == R.id.page_set || shown == R.id.page_rest)) {
                    open(R.id.page_overview);
                    return true;
                }
                return false;
            }
        });

        click(R.id.set_weight, () -> edit("w"));
        click(R.id.set_reps, () -> edit("hold".equals(kind()) ? "s" : "r"));
        click(R.id.set_done, this::done);
        click(R.id.set_menu, () -> open(R.id.page_overview));
        click(R.id.rest_menu, () -> open(R.id.page_overview));
        click(R.id.rest_more, () -> WatchStore.dispatch(this, WorkoutModel.more(m, now())));
        click(R.id.rest_skip, () -> WatchStore.dispatch(this, WorkoutModel.skip(m, now())));
        click(R.id.edit_less, () -> step(-1));
        click(R.id.edit_plus, () -> step(1));
        click(R.id.edit_save, this::saveEdit);
        click(R.id.over_finish, () -> open(R.id.page_confirm));
        click(R.id.confirm_save, this::finishWorkout);
        click(R.id.confirm_back, () -> open(0));
        click(R.id.page_saved, this::finish);
    }

    @Override
    protected void onResume() {
        super.onResume();
        WatchStore.listen(render);
        WatchStore.fetch(getApplicationContext());
        render();
    }

    @Override
    protected void onPause() {
        WatchStore.unlisten(render);
        handler.removeCallbacksAndMessages(null);
        super.onPause();
    }

    private static long now() {
        return System.currentTimeMillis();
    }

    private void click(int id, Runnable r) {
        findViewById(id).setOnClickListener(v -> r.run());
    }

    private void text(int id, String s) {
        ((TextView) findViewById(id)).setText(s);
    }

    private void visible(int id, boolean on) {
        findViewById(id).setVisibility(on ? View.VISIBLE : View.GONE);
    }

    private String label(String key, Object... vars) {
        return WorkoutModel.label(m, key, vars);
    }

    private String kind() {
        JSONObject ex = WorkoutModel.exercise(m);
        return ex == null ? "" : ex.optString("kind");
    }

    private void open(int page) {
        overlay = page;
        render();
        if (page == R.id.page_overview) findViewById(R.id.page_overview).scrollTo(0, 0);
    }

    @Override
    public void onBackPressed() {
        if (overlay == R.id.page_confirm) open(R.id.page_overview);
        else if (overlay != 0) open(0);
        else finish();
    }

    /* ---------- azioni ---------- */

    private void done() {
        JSONObject command = WorkoutModel.done(m, now());
        if (command != null) {
            WatchStore.dispatch(this, command);
            return;
        }
        // questo esercizio è finito: si chiude l'allenamento o si sceglie quello che manca
        int[] sets = WorkoutModel.count(m.optJSONArray("ex"));
        open(sets[0] == sets[1] ? R.id.page_confirm : R.id.page_overview);
    }

    private void finishWorkout() {
        saved = m.optJSONObject("labels");
        overlay = 0;
        WatchStore.dispatch(this, WatchStore.finish(this, now()));
    }

    private String position() {
        return m.optString("run") + "/" + m.optInt("ei") + "/" + m.optInt("si");
    }

    private void edit(String name) {
        JSONObject set = WorkoutModel.set(m);
        if (set == null || set.optBoolean("c") || "other".equals(kind())) return;
        field = name;
        value = set.optDouble(name, 0);
        editing = position();
        rotary = 0;
        open(R.id.page_edit);
    }

    private void step(int n) {
        JSONObject ex = WorkoutModel.exercise(m);
        double by = "w".equals(field) ? (ex == null ? 2.5 : ex.optDouble("step", 2.5)) : "s".equals(field) ? 5 : 1;
        // i carichi hanno al massimo tre decimali: si toglie l'errore della somma
        value = Math.max("w".equals(field) ? 0 : 1, Math.round((value + n * by) * 1000) / 1000.0);
        renderEdit();
    }

    private void saveEdit() {
        JSONObject command = WorkoutModel.command(m, "edit", now());
        JSONObject ex = WorkoutModel.exercise(m);
        overlay = 0;
        if (ex == null) return;
        WorkoutModel.put(command, "ex", ex.optString("id"));
        WorkoutModel.put(command, "set", m.optInt("si"));
        if ("w".equals(field)) WorkoutModel.put(command, "w", value);
        else WorkoutModel.put(command, field, (int) value);
        WatchStore.dispatch(this, command);
    }

    /* ---------- disegno ---------- */

    private void render() {
        m = WatchStore.state(this);
        boolean ready = WorkoutModel.exercise(m) != null && m.optLong("finishAt") == 0;
        // se nel frattempo la serie è cambiata dal telefono, il valore in modifica non è più il suo
        if (overlay == R.id.page_edit && !editing.equals(position())) overlay = 0;
        if (!ready) overlay = 0;
        SessionService.start(this);
        if (ready) askPermissions();
        draw(ready);
        schedule();
    }

    private void draw(boolean ready) {
        long left = m.optLong("endAt") - now();
        int page = saved != null ? R.id.page_saved : !ready ? R.id.page_idle : overlay != 0 ? overlay : left > 0 ? R.id.page_rest : R.id.page_set;
        shown = page;
        for (int id : PAGES) findViewById(id).setVisibility(id == page ? View.VISIBLE : View.INVISIBLE);
        if (page == R.id.page_set) renderSet();
        else if (page == R.id.page_rest) renderRest(left);
        else if (page == R.id.page_edit) renderEdit();
        else if (page == R.id.page_overview) renderOverview();
        else if (page == R.id.page_confirm) {
            text(R.id.confirm_title, label("finishAsk"));
            text(R.id.confirm_save, label("save"));
            text(R.id.confirm_back, label("back"));
        } else if (page == R.id.page_saved) {
            text(R.id.saved_title, saved.optString("saved"));
            text(R.id.saved_hint, saved.optString("savedHint"));
        }
    }

    /** Solo quello che cambia con il tempo: conto alla rovescia, durata e battito. */
    private void tick() {
        long left = m.optLong("endAt") - now();
        if (shown == R.id.page_rest && left > 0) renderRest(left);
        else if (shown == R.id.page_rest) draw(true);
        else if (shown == R.id.page_overview) renderOverviewHead();
        schedule();
    }

    private void schedule() {
        handler.removeCallbacks(tick);
        if (shown == R.id.page_rest) handler.postDelayed(tick, 200);
        else if (shown == R.id.page_overview) handler.postDelayed(tick, 1000);
    }

    private void renderSet() {
        JSONObject ex = WorkoutModel.exercise(m);
        JSONObject set = WorkoutModel.set(m);
        String kind = kind();
        boolean open = set != null && !set.optBoolean("c");
        boolean load = "load".equals(kind), hold = "hold".equals(kind);
        double w = set == null ? 0 : set.optDouble("w", 0);
        TextView name = findViewById(R.id.set_name);
        // un nome lungo scorre una volta; riscriverlo uguale farebbe ripartire lo scorrimento
        if (!ex.optString("name").contentEquals(name.getText())) name.setText(ex.optString("name"));
        name.setSelected(true);
        text(R.id.set_number, set == null ? "" : capital(set.optString("l")));
        visible(R.id.set_weight, open && (load || (hold && w > 0)));
        text(R.id.set_weight, WorkoutModel.number(w) + " kg");
        visible(R.id.set_reps, open && (load || hold));
        text(R.id.set_reps, hold ? set.optInt("s") + "\"" : set == null ? "" : "× " + set.optInt("r") + " " + label("reps").toLowerCase());
        visible(R.id.set_plain, !open || !(load || hold));
        int[] sets = WorkoutModel.count(m.optJSONArray("ex"));
        boolean all = sets[0] == sets[1];
        text(R.id.set_plain, open ? ex.optString("rx") : all ? label("allDone") : label("exDone", "name", ex.optString("name")));
        text(R.id.set_done, open ? label(load || hold ? "done" : "check") : label(all ? "finish" : "exercises"));
    }

    private void renderRest(long left) {
        long s = (left + 999) / 1000;
        text(R.id.rest_title, label("rest"));
        text(R.id.rest_time, s / 60 + ":" + (s % 60 < 10 ? "0" : "") + s % 60);
        text(R.id.rest_next, label("then", "next", nextLine()));
        text(R.id.rest_more, label("more"));
        text(R.id.rest_skip, label("skip"));
        ((RingView) findViewById(R.id.rest_ring)).setLeft(left / (Math.max(1, m.optInt("restSec")) * 1000f));
    }

    /** Prima serie di un esercizio nuovo: serve sapere quale, non solo quanto. */
    private String nextLine() {
        JSONObject ex = WorkoutModel.exercise(m);
        return m.optInt("si") == 0 ? ex.optString("name") : WorkoutModel.next(m);
    }

    private void renderEdit() {
        boolean weight = "w".equals(field);
        text(R.id.edit_label, label(weight ? "load" : "s".equals(field) ? "secs" : "reps"));
        text(R.id.edit_value, WorkoutModel.number(value) + (weight ? " kg" : "s".equals(field) ? "\"" : ""));
        text(R.id.edit_save, label("save"));
    }

    private void renderOverviewHead() {
        JSONObject hr = WatchStore.hr(this);
        boolean beating = m.optBoolean("hr") && hr.optInt("bpm") > 0;
        long started = m.optLong("started");
        text(R.id.over_day, m.optString("day") + (started > 0 ? " · " + Math.max(0, (now() - started) / 60_000) + " min" : ""));
        visible(R.id.over_bpm, beating);
        visible(R.id.over_bpm_label, beating);
        text(R.id.over_bpm, String.valueOf(hr.optInt("bpm")));
        text(R.id.over_bpm_label, label("bpm"));
    }

    private void renderOverview() {
        renderOverviewHead();
        JSONArray all = m.optJSONArray("ex");
        int[] sets = WorkoutModel.count(all);
        text(R.id.over_sets, label("sets", "done", sets[0], "total", sets[1]));
        visible(R.id.over_finish, m.optLong("started") > 0);
        text(R.id.over_finish, label("finish"));
        text(R.id.over_title, label("exercises"));
        LinearLayout list = findViewById(R.id.over_list);
        while (list.getChildCount() > all.length()) list.removeViewAt(list.getChildCount() - 1);
        for (int i = 0; i < all.length(); i++) {
            if (i >= list.getChildCount()) getLayoutInflater().inflate(R.layout.exercise_row, list);
            JSONObject ex = all.optJSONObject(i);
            int[] n = WorkoutModel.count(ex);
            TextView row = (TextView) list.getChildAt(i);
            row.setText(ex.optString("name") + " · " + n[0] + "/" + n[1]);
            row.setSelected(i == m.optInt("ei"));
            row.setAlpha(n[1] > 0 && n[0] == n[1] ? 0.6f : 1f);
            row.setOnClickListener(v -> go(ex.optString("id")));
        }
    }

    private void go(String id) {
        JSONObject command = WorkoutModel.command(m, "go", now());
        WorkoutModel.put(command, "ex", id);
        overlay = 0;
        WatchStore.dispatch(this, command);
    }

    private static String capital(String s) {
        return s.isEmpty() ? s : s.substring(0, 1).toUpperCase() + s.substring(1);
    }

    /* ---------- gesti, corona e ghiera ---------- */

    @Override
    public boolean dispatchTouchEvent(MotionEvent e) {
        if (!gestures.onTouchEvent(e)) return super.dispatchTouchEvent(e);
        // il gesto è già servito: la vista toccata non deve prenderlo per un tocco
        MotionEvent cancel = MotionEvent.obtain(e);
        cancel.setAction(MotionEvent.ACTION_CANCEL);
        super.dispatchTouchEvent(cancel);
        cancel.recycle();
        return true;
    }

    @Override
    public boolean dispatchGenericMotionEvent(MotionEvent e) {
        if (e.getAction() != MotionEvent.ACTION_SCROLL || !e.isFromSource(InputDevice.SOURCE_ROTARY_ENCODER)) return super.dispatchGenericMotionEvent(e);
        float turn = -e.getAxisValue(MotionEvent.AXIS_SCROLL);
        if (shown == R.id.page_overview) {
            ((ScrollView) findViewById(R.id.page_overview)).scrollBy(0, Math.round(turn * 64 * getResources().getDisplayMetrics().density));
        } else if (shown == R.id.page_edit) {
            turn(turn);
        } else if (shown == R.id.page_set && !"other".equals(kind())) {
            // dalla serie la corona apre il valore principale: il carico, o i secondi di una tenuta
            edit("hold".equals(kind()) ? "s" : "w");
            if (shown == R.id.page_edit) turn(turn);
        }
        return true;
    }

    /** La ghiera dà scatti interi, la corona frazioni: si somma fino a uno scatto. */
    private void turn(float by) {
        rotary += by;
        while (Math.abs(rotary) >= 1) {
            int n = rotary > 0 ? 1 : -1;
            rotary -= n;
            step(n);
            findViewById(R.id.edit_value).performHapticFeedback(android.view.HapticFeedbackConstants.CLOCK_TICK);
        }
    }

    /* ---------- permessi ---------- */

    /** Notifiche (Ferro sul quadrante) e battito, solo se scelto sul telefono. Ognuno si chiede una volta. */
    private void askPermissions() {
        List<String> ask = new ArrayList<>();
        if (Build.VERSION.SDK_INT >= 33) ask.add(Manifest.permission.POST_NOTIFICATIONS);
        if (m.optBoolean("hr")) ask.add(SessionService.heartRatePermission());
        android.content.SharedPreferences asked = getSharedPreferences("ferro_permissions", MODE_PRIVATE);
        ask.removeIf(p -> checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED || asked.getBoolean(p, false));
        if (ask.isEmpty()) return;
        for (String p : ask) asked.edit().putBoolean(p, true).apply();
        requestPermissions(ask.toArray(new String[0]), 1);
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        WatchStore.changed();
    }
}
