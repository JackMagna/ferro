package it.irontrack.app.dnd;

import android.app.AlarmManager;
import android.app.AutomaticZenRule;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.service.notification.Condition;
import android.service.notification.ZenPolicy;

import androidx.annotation.RequiresApi;

import org.json.JSONObject;

import java.util.Map;

import it.irontrack.app.MainActivity;

/**
 * Non disturbare durante l'allenamento (Ferro Plus, Android 10+).
 *
 * Ferro non tocca il Non disturbare generale: crea una propria modalità per ogni profilo (pesi, cardio, lezioni)
 * e la accende e spegne. È l'unico modo permesso da Android 15, e le modalità si vedono e si possono
 * modificare nelle impostazioni del telefono (lì si aggiungono, per esempio, le singole app che possono passare).
 *
 * Lo spegnimento automatico (AlarmManager, e DndOffReceiver al riavvio) evita di lasciare muto il telefono
 * se la seduta resta aperta.
 */
public final class WorkoutDnd {
    private static final String PREFS = "ferro_dnd";
    private static final String KEY_ACTIVE = "active";
    private static final int REQUEST_OFF = 4201;

    private WorkoutDnd() {}

    static boolean supported() {
        return Build.VERSION.SDK_INT >= 29;
    }

    private static NotificationManager manager(Context c) {
        return c.getSystemService(NotificationManager.class);
    }

    static boolean granted(Context c) {
        NotificationManager nm = manager(c);
        return nm != null && nm.isNotificationPolicyAccessGranted();
    }

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static Uri conditionId(Context c, String profile) {
        return new Uri.Builder().scheme(Condition.SCHEME).authority(c.getPackageName()).appendPath(profile).build();
    }

    private static PendingIntent offIntent(Context c) {
        return PendingIntent.getBroadcast(c, REQUEST_OFF, new Intent(c, DndOffReceiver.class), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    @RequiresApi(29)
    private static int people(String who) {
        switch (who) {
            case "preferiti": return ZenPolicy.PEOPLE_TYPE_STARRED;
            case "contatti": return ZenPolicy.PEOPLE_TYPE_CONTACTS;
            case "tutti": return ZenPolicy.PEOPLE_TYPE_ANYONE;
            default: return ZenPolicy.PEOPLE_TYPE_NONE;
        }
    }

    @RequiresApi(29)
    private static ZenPolicy policy(JSONObject o) {
        ZenPolicy.Builder b = new ZenPolicy.Builder()
            // sempre: l'avviso di fine recupero è una notifica di tipo sveglia
            .allowAlarms(true)
            // senza nessuna eccezione tra suoneria e notifiche Android azzera anche il volume delle notifiche,
            // e l'avviso di fine recupero non si sentirebbe
            .allowSystem(true)
            .allowMedia(o.optBoolean("media", true))
            .allowReminders(o.optBoolean("reminders", false))
            .allowEvents(o.optBoolean("reminders", false))
            .allowRepeatCallers(o.optBoolean("repeatCallers", true))
            .allowCalls(people(o.optString("calls", "preferiti")))
            .allowMessages(people(o.optString("messages", "nessuno")));
        // le conversazioni in evidenza passerebbero anche con i messaggi su «Nessuno»
        if (Build.VERSION.SDK_INT >= 30) {
            boolean none = "nessuno".equals(o.optString("messages", "nessuno"));
            b.allowConversations(none ? ZenPolicy.CONVERSATION_SENDERS_NONE : ZenPolicy.CONVERSATION_SENDERS_IMPORTANT);
        }
        return b.build();
    }

    /** Accende la modalità del profilo (creandola la prima volta) fino a `until`; spegne quella di un altro profilo. */
    @RequiresApi(29)
    static synchronized void start(Context c, JSONObject o) {
        NotificationManager nm = manager(c);
        String profile = o.optString("profile", "pesi");
        long until = o.optLong("until", 0);
        if (until <= System.currentTimeMillis()) {
            stop(c);
            return;
        }
        Uri condition = conditionId(c, profile);
        AutomaticZenRule rule = new AutomaticZenRule(
            o.optString("name", "Ferro"),
            null,
            new ComponentName(c, MainActivity.class),
            condition,
            policy(o),
            NotificationManager.INTERRUPTION_FILTER_PRIORITY,
            true
        );
        // le modalità già create si ritrovano dalla condizione: l'utente può averle cancellate o rinominate
        String id = null;
        for (Map.Entry<String, AutomaticZenRule> e : nm.getAutomaticZenRules().entrySet()) {
            if (condition.equals(e.getValue().getConditionId())) id = e.getKey();
            else nm.setAutomaticZenRuleState(e.getKey(), new Condition(e.getValue().getConditionId(), "", Condition.STATE_FALSE));
        }
        // spenta a mano nelle impostazioni del telefono: resta spenta
        if (id != null && !nm.getAutomaticZenRules().get(id).isEnabled()) return;
        if (id == null) id = nm.addAutomaticZenRule(rule);
        else nm.updateAutomaticZenRule(id, rule);

        // prima lo spegnimento, poi l'accensione: se qualcosa va storto il telefono non resta muto
        prefs(c).edit().putBoolean(KEY_ACTIVE, true).commit();
        AlarmManager am = c.getSystemService(AlarmManager.class);
        if (am != null) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, until, offIntent(c));
        nm.setAutomaticZenRuleState(id, new Condition(condition, o.optString("name", "Ferro"), Condition.STATE_TRUE));
    }

    /** Spegne tutte le modalità di Ferro. Se non ne ha mai accesa una non fa niente. */
    public static synchronized void stop(Context c) {
        if (!supported() || !prefs(c).getBoolean(KEY_ACTIVE, false)) return;
        AlarmManager am = c.getSystemService(AlarmManager.class);
        if (am != null) am.cancel(offIntent(c));
        // tolto l'accesso, Android ha già cancellato le modalità dell'app
        if (granted(c)) {
            NotificationManager nm = manager(c);
            for (Map.Entry<String, AutomaticZenRule> e : nm.getAutomaticZenRules().entrySet()) {
                nm.setAutomaticZenRuleState(e.getKey(), new Condition(e.getValue().getConditionId(), "", Condition.STATE_FALSE));
            }
        }
        prefs(c).edit().putBoolean(KEY_ACTIVE, false).apply();
    }
}
