package it.irontrack.app.wear;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.media.AudioAttributes;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.util.Log;

import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.wear.ongoing.OngoingActivity;
import androidx.wear.ongoing.Status;
import androidx.wear.phone.interactions.notifications.BridgingConfig;
import androidx.wear.phone.interactions.notifications.BridgingManager;

import org.json.JSONObject;

import it.irontrack.app.workout.WorkoutModel;

/**
 * Tiene vivo l'allenamento a polso abbassato: vibra a fine recupero, legge il battito (solo se scelto sul telefono)
 * e mostra Ferro sul quadrante come attività in corso. Parte dalla schermata e si ferma da sé a fine allenamento.
 */
public class SessionService extends Service implements SensorEventListener {
    private static final String TAG = "FerroWatch";
    private static final String CHANNEL = "ferro_session";
    private static final int ID = 1;
    private static final long IDLE_MS = 4 * 60 * 60_000L;
    private static final long BEAT_MS = 1_000L;
    private static final long SEND_MS = 5_000L;
    /** Vibrazioni dell'avviso: le stesse dell'app sul telefono. */
    private static final long[] BUZZ = { 0, 300, 150, 300 };

    private static volatile boolean running = false;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable refresh = this::refresh;
    private final Runnable restOver = this::restOver;
    private final Runnable idle = this::stopSelf;
    private PowerManager.WakeLock wake;
    private SensorManager sensors;
    private boolean reading = false;
    private long lastBeat = 0;
    private long lastSent = 0;
    /** Recupero già annunciato, per non vibrare due volte. */
    private long announced = 0;

    /** Il permesso del battito: ha cambiato nome con Wear OS 6. */
    static String heartRatePermission() {
        return Build.VERSION.SDK_INT >= 36 ? "android.permission.health.READ_HEART_RATE" : android.Manifest.permission.BODY_SENSORS;
    }

    static boolean canReadHeartRate(Context c) {
        return c.checkSelfPermission(heartRatePermission()) == PackageManager.PERMISSION_GRANTED;
    }

    /** Da chiamare con la schermata aperta: Android non fa partire il servizio dallo sfondo. */
    static void start(Context c) {
        if (running || !WatchStore.active(WatchStore.state(c))) return;
        c.startForegroundService(new Intent(c, SessionService.class));
    }

    /** Se il sistema ha chiuso il servizio senza avvisare, l'avviso del telefono deve tornare ad arrivare sull'orologio. */
    static void restoreBridging(Context c) {
        if (!running) bridging(c, true);
    }

    private static void bridging(Context c, boolean on) {
        try {
            BridgingManager.fromContext(c.getApplicationContext()).setConfig(new BridgingConfig.Builder(c.getApplicationContext(), on).build());
        } catch (RuntimeException e) {
            Log.w(TAG, "Notifiche del telefono non regolate", e);
        }
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        running = true;
        NotificationChannel channel = new NotificationChannel(CHANNEL, getString(R.string.channel), NotificationManager.IMPORTANCE_LOW);
        channel.setShowBadge(false);
        getSystemService(NotificationManager.class).createNotificationChannel(channel);
        wake = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "ferro:recupero");
        wake.setReferenceCounted(false);
        sensors = getSystemService(SensorManager.class);
        // mentre vibra l'orologio, la notifica di fine recupero del telefono sarebbe un doppione
        bridging(this, false);
        WatchStore.listen(refresh);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        try {
            int type = Build.VERSION.SDK_INT >= 34 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_HEALTH : 0;
            ServiceCompat.startForeground(this, ID, notification(WatchStore.state(this)), type);
        } catch (RuntimeException e) {
            Log.w(TAG, "Servizio non avviato", e);
            stopSelf();
            return START_NOT_STICKY;
        }
        refresh();
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        running = false;
        WatchStore.unlisten(refresh);
        handler.removeCallbacksAndMessages(null);
        if (wake.isHeld()) wake.release();
        read(false);
        bridging(this, true);
        super.onDestroy();
    }

    private void refresh() {
        JSONObject m = WatchStore.state(this);
        if (!WatchStore.active(m)) {
            running = false;
            stopSelf();
            return;
        }
        handler.removeCallbacks(restOver);
        handler.removeCallbacks(idle);
        handler.postDelayed(idle, IDLE_MS);
        long left = m.optLong("endAt") - System.currentTimeMillis();
        if (left > 0) {
            // senza wake lock l'orologio si addormenta e la vibrazione arriva in ritardo
            wake.acquire(left + 5_000);
            handler.postDelayed(restOver, left);
        } else if (wake.isHeld()) {
            wake.release();
        }
        read(m.optBoolean("hr") && canReadHeartRate(this));
        getSystemService(NotificationManager.class).notify(ID, notification(m));
    }

    private void restOver() {
        JSONObject m = WatchStore.state(this);
        long endAt = m.optLong("endAt");
        long late = System.currentTimeMillis() - endAt;
        if (endAt > 0 && endAt != announced && late >= 0 && late < 3_000 && m.optBoolean("alert", true)) {
            announced = endAt;
            Vibrator v = getSystemService(Vibrator.class);
            AudioAttributes alarm = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build();
            if (v != null) v.vibrate(VibrationEffect.createWaveform(BUZZ, -1), alarm);
        }
        // il lock scade da sé: serve ancora un attimo per finire di vibrare
        getSystemService(NotificationManager.class).notify(ID, notification(m));
    }

    private Notification notification(JSONObject m) {
        Intent open = new Intent(this, WorkoutActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent touch = PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        long left = m.optLong("endAt") - System.currentTimeMillis();
        NotificationCompat.Builder b = new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ferro_notify)
            .setContentTitle(WorkoutModel.title(m))
            .setContentText(left > 0 ? WorkoutModel.restText(m) : WorkoutModel.text(m))
            .setContentIntent(touch)
            .setCategory(NotificationCompat.CATEGORY_WORKOUT)
            // senza, Android aspetta fino a 10 secondi prima di mostrarla
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setOngoing(true)
            .setSilent(true);
        // sul quadrante: il conto alla rovescia del recupero, poi la serie da fare
        Status.Builder status = new Status.Builder();
        if (left > 0) status.addTemplate("#time#").addPart("time", new Status.TimerPart(SystemClock.elapsedRealtime() + left));
        else status.addTemplate("#set#").addPart("set", new Status.TextPart(WorkoutModel.next(m)));
        new OngoingActivity.Builder(this, ID, b)
            .setStaticIcon(R.drawable.ferro_notify)
            .setTouchIntent(touch)
            .setStatus(status.build())
            .build()
            .apply(this);
        return b.build();
    }

    /* ---------- battito ---------- */

    private void read(boolean on) {
        if (on == reading || sensors == null) return;
        Sensor s = sensors.getDefaultSensor(Sensor.TYPE_HEART_RATE);
        if (on && s != null) reading = sensors.registerListener(this, s, SensorManager.SENSOR_DELAY_NORMAL);
        if (!on) {
            sensors.unregisterListener(this);
            reading = false;
        }
    }

    @Override
    public void onSensorChanged(SensorEvent e) {
        int bpm = Math.round(e.values[0]);
        long now = SystemClock.elapsedRealtime();
        boolean poor = e.accuracy == SensorManager.SENSOR_STATUS_NO_CONTACT || e.accuracy == SensorManager.SENSOR_STATUS_UNRELIABLE;
        if (poor || bpm < 30 || bpm > 240 || now - lastBeat < BEAT_MS) return;
        lastBeat = now;
        WatchStore.addBeat(this, bpm);
        if (now - lastSent < SEND_MS) return;
        lastSent = now;
        WatchStore.sendHr(this);
    }

    @Override
    public void onAccuracyChanged(Sensor sensor, int accuracy) {}
}
