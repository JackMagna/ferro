package it.irontrack.app.crash;

import android.content.Context;

import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;

/**
 * Ricorda l'ultimo arresto anomalo del codice nativo (per esempio un permesso mancante all'avvio, come in v2.6.0):
 * tipo, messaggio e prime righe dello stack, in un file privato dell'app. Al riavvio il plugin FerroCrash lo passa
 * alla parte web, che lo ripulisce e lo invia come le altre segnalazioni anonime (src/services/errorReports.ts).
 * Nessun dato personale: non si leggono dati dell'utente, solo l'eccezione. Poi l'arresto prosegue come sempre.
 */
public final class CrashLog {
    private static final String FILE = "ferro-last-crash.json";
    private static final int MAX_FRAMES = 12;

    private CrashLog() {}

    public static void install(Context context) {
        final Context app = context.getApplicationContext();
        final Thread.UncaughtExceptionHandler previous = Thread.getDefaultUncaughtExceptionHandler();
        if (previous instanceof Handler) return;
        Thread.setDefaultUncaughtExceptionHandler(new Handler(app, previous));
    }

    private static final class Handler implements Thread.UncaughtExceptionHandler {
        private final Context app;
        private final Thread.UncaughtExceptionHandler previous;

        Handler(Context app, Thread.UncaughtExceptionHandler previous) {
            this.app = app;
            this.previous = previous;
        }

        @Override
        public void uncaughtException(Thread t, Throwable e) {
            try {
                save(app, e);
            } catch (Throwable ignored) {
                // mai bloccare l'arresto
            }
            if (previous != null) previous.uncaughtException(t, e);
        }
    }

    static void save(Context app, Throwable e) throws Exception {
        Throwable root = e;
        while (root.getCause() != null && root.getCause() != root) root = root.getCause();
        StringBuilder stack = new StringBuilder();
        StackTraceElement[] frames = root.getStackTrace();
        for (int i = 0; i < Math.min(frames.length, MAX_FRAMES); i++) stack.append("at ").append(frames[i]).append('\n');
        JSONObject o = new JSONObject();
        o.put("name", root.getClass().getName());
        String msg = root.getMessage();
        o.put("message", msg == null ? "" : (msg.length() > 300 ? msg.substring(0, 300) : msg));
        o.put("stack", stack.toString());
        try (FileOutputStream out = new FileOutputStream(new File(app.getFilesDir(), FILE))) {
            out.write(o.toString().getBytes(StandardCharsets.UTF_8));
        }
    }

    /** Legge e cancella l'ultimo arresto; null se non ce n'è. */
    static JSONObject take(Context app) {
        File f = new File(app.getFilesDir(), FILE);
        if (!f.exists()) return null;
        try (FileInputStream in = new FileInputStream(f)) {
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            byte[] b = new byte[4096];
            int n;
            while ((n = in.read(b)) > 0) buf.write(b, 0, n);
            return new JSONObject(new String(buf.toByteArray(), StandardCharsets.UTF_8));
        } catch (Exception ex) {
            return null;
        } finally {
            //noinspection ResultOfMethodCallIgnored
            f.delete();
        }
    }
}
