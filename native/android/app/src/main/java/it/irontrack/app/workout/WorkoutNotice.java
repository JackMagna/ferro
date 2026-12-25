package it.irontrack.app.workout;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import org.json.JSONObject;

import it.irontrack.app.MainActivity;
import it.irontrack.app.R;

/**
 * Notifica dell'allenamento in corso (barra delle notifiche e schermata di blocco) e avviso di fine recupero.
 *
 * - "Allenamento in corso": silenziosa e fissa, con esercizio, serie, carico e il conto alla rovescia
 *   del recupero disegnato dal sistema (non serve che l'app sia attiva), e i pulsanti per segnare la serie
 *   o cambiare il recupero (WorkoutActionReceiver).
 * - "Fine recupero": suono e vibrazione all'ora di fine, programmata con AlarmManager così arriva anche
 *   a schermo bloccato. Se l'app è in primo piano suona già lei e l'avviso non viene mostrato.
 *
 * Quello che mostra è il modello salvato in WorkoutStore, che arriva dalla pagina web.
 */
public final class WorkoutNotice {
    static final String CHANNEL_ONGOING = "ferro_workout";
    static final String CHANNEL_END = "ferro_rest_end";
    static final int ID_ONGOING = 4101;
    static final int ID_END = 4102;

    /** true mentre l'app è in primo piano (aggiornato dal plugin). */
    static volatile boolean appVisible = false;

    private WorkoutNotice() {}

    static void channels(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null) return;
        NotificationChannel ongoing = new NotificationChannel(CHANNEL_ONGOING, "Allenamento in corso", NotificationManager.IMPORTANCE_LOW);
        ongoing.setDescription("Esercizio, serie e recupero mentre ti alleni, anche sulla schermata di blocco.");
        ongoing.setShowBadge(false);
        ongoing.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(ongoing);
        NotificationChannel end = new NotificationChannel(CHANNEL_END, "Fine recupero", NotificationManager.IMPORTANCE_HIGH);
        end.setDescription("Suona e vibra quando il recupero è finito, anche a schermo bloccato.");
        end.enableVibration(true);
        end.setVibrationPattern(new long[] { 0, 300, 150, 300 });
        end.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(end);
    }

    private static PendingIntent openApp(Context c) {
        Intent i = new Intent(c, MainActivity.class);
        i.setAction("it.irontrack.app.OPEN_workout");
        i.putExtra("ferro_tab", "workout");
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(c, 4100, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent alarmIntent(Context c) {
        Intent i = new Intent(c, RestAlarmReceiver.class);
        return PendingIntent.getBroadcast(c, 4103, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static boolean canExact(Context c) {
        if (Build.VERSION.SDK_INT < 31) return true;
        AlarmManager am = c.getSystemService(AlarmManager.class);
        return am != null && am.canScheduleExactAlarms();
    }

    /** Ridisegna la notifica fissa e programma (o toglie) l'avviso di fine recupero. Prima della prima serie non c'è notifica. */
    static void render(Context c, JSONObject m) {
        if (m.optLong("started") == 0 || m.optLong("finishAt") > 0) {
            cancel(c);
            return;
        }
        NotificationManagerCompat.from(c).cancel(ID_END);
        AlarmManager am = c.getSystemService(AlarmManager.class);
        if (am != null) am.cancel(alarmIntent(c));
        long endAt = m.optLong("endAt");
        boolean resting = endAt > System.currentTimeMillis();
        // anche senza avviso: a fine recupero cambiano testo e pulsanti della notifica
        if (resting && am != null) {
            if (canExact(c)) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, endAt, alarmIntent(c));
            else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, endAt, alarmIntent(c));
        }
        post(c, m, resting);
    }

    /** Notifica fissa con i dati dell'allenamento. resting: mostra il conto alla rovescia fino a endAt. */
    private static void post(Context c, JSONObject m, boolean resting) {
        if (!NotificationManagerCompat.from(c).areNotificationsEnabled()) return;
        channels(c);
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, CHANNEL_ONGOING)
            .setSmallIcon(R.drawable.ferro_notify)
            .setContentTitle(WorkoutModel.title(m))
            .setContentText(resting ? WorkoutModel.restText(m) : WorkoutModel.text(m))
            .setSubText(WorkoutModel.sub(m))
            .setContentIntent(openApp(c))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setPriority(NotificationCompat.PRIORITY_LOW);
        int[] sets = WorkoutModel.count(m.optJSONArray("ex"));
        if (sets[1] > 0) b.setProgress(sets[1], sets[0], false);
        if (resting) {
            action(c, b, m, WorkoutActionReceiver.MORE, "more");
            action(c, b, m, WorkoutActionReceiver.SKIP, "skip");
            b.setUsesChronometer(true).setChronometerCountDown(true).setWhen(m.optLong("endAt")).setShowWhen(true);
        } else {
            doneAction(c, b, m);
            b.setShowWhen(false);
        }
        try {
            NotificationManagerCompat.from(c).notify(ID_ONGOING, b.build());
        } catch (SecurityException e) {
            // permesso delle notifiche revocato nel frattempo
        }
    }

    /** «Serie fatta» («Fatto» per cardio e blocchi), solo se c'è una serie da segnare. */
    private static void doneAction(Context c, NotificationCompat.Builder b, JSONObject m) {
        JSONObject ex = WorkoutModel.exercise(m);
        JSONObject set = WorkoutModel.set(m);
        if (ex == null || set == null || set.optBoolean("c")) return;
        action(c, b, m, WorkoutActionReceiver.DONE, "other".equals(ex.optString("kind")) ? "check" : "done");
    }

    private static void action(Context c, NotificationCompat.Builder b, JSONObject m, String action, String label) {
        b.addAction(R.drawable.ferro_notify, WorkoutModel.label(m, label), WorkoutActionReceiver.intent(c, action, m));
    }

    /** Avviso di fine recupero: suona e vibra (canale "Fine recupero"). */
    static void restOver(Context c) {
        JSONObject m = WorkoutStore.state(c);
        if (m.optLong("started") == 0 || m.optLong("finishAt") > 0) return;
        post(c, m, false);
        if (appVisible || !m.optBoolean("alert", true) || !NotificationManagerCompat.from(c).areNotificationsEnabled()) return;
        channels(c);
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, CHANNEL_END)
            .setSmallIcon(R.drawable.ferro_notify)
            .setContentTitle(WorkoutModel.label(m, "endTitle"))
            .setContentText(WorkoutModel.endText(m))
            .setContentIntent(openApp(c))
            .setAutoCancel(true)
            .setTimeoutAfter(120_000)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setDefaults(NotificationCompat.DEFAULT_SOUND)
            .setVibrate(new long[] { 0, 300, 150, 300 });
        doneAction(c, b, m);
        try {
            NotificationManagerCompat.from(c).notify(ID_END, b.build());
        } catch (SecurityException e) {
            // permesso delle notifiche revocato nel frattempo
        }
    }

    /** Allenamento concluso o annullato: toglie tutto. */
    static void cancel(Context c) {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        if (am != null) am.cancel(alarmIntent(c));
        NotificationManagerCompat nm = NotificationManagerCompat.from(c);
        nm.cancel(ID_ONGOING);
        nm.cancel(ID_END);
    }
}
