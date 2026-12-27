package it.irontrack.app;

import android.content.Intent;
import android.content.res.Configuration;
import android.os.Bundle;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginHandle;

import ee.forgr.capacitor.social.login.GoogleProvider;
import ee.forgr.capacitor.social.login.ModifiedMainActivityForSocialLoginPlugin;
import ee.forgr.capacitor.social.login.SocialLoginPlugin;

import it.irontrack.app.calendar.FerroCalendarPlugin;
import it.irontrack.app.crash.CrashLog;
import it.irontrack.app.crash.FerroCrashPlugin;
import it.irontrack.app.dnd.FerroDndPlugin;
import it.irontrack.app.haptics.FerroHapticsPlugin;
import it.irontrack.app.look.FerroLookPlugin;
import it.irontrack.app.look.StartScreen;
import it.irontrack.app.update.FerroUpdatePlugin;
import it.irontrack.app.widgets.FerroWidgetsPlugin;
import it.irontrack.app.widgets.WidgetData;
import it.irontrack.app.workout.FerroWorkoutPlugin;

/**
 * Attività principale di Ferro. Sostituisce quella generata da "npx cap add android"
 * (la copia scripts/patch-android.mjs):
 * - registra i plugin dei widget, della notifica dell'allenamento, del calendario (modulo «Nuovo evento»)
 *   dell'aggiornamento dell'APK del sito, del Non disturbare durante l'allenamento e dell'ultimo arresto anomalo (segnalazioni di errore anonime);
 * - registra le vibrazioni graduate (haptics) e tiene la schermata di avvio finché la pagina è pronta (look);
 * - ricorda quale sezione aprire quando l'app parte da un widget;
 * - passa al plugin di accesso Google la risposta della richiesta dei permessi
 *   (senza questo l'accesso con permessi extra, come Google Sheets, viene rifiutato).
 */
public class MainActivity extends BridgeActivity implements ModifiedMainActivityForSocialLoginPlugin {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // per primo: così si annota anche un arresto durante l'avvio
        CrashLog.install(this);
        registerPlugin(FerroWidgetsPlugin.class);
        registerPlugin(FerroWorkoutPlugin.class);
        registerPlugin(FerroCalendarPlugin.class);
        registerPlugin(FerroUpdatePlugin.class);
        registerPlugin(FerroCrashPlugin.class);
        registerPlugin(FerroDndPlugin.class);
        registerPlugin(FerroHapticsPlugin.class);
        registerPlugin(FerroLookPlugin.class);
        super.onCreate(savedInstanceState);
        if (getBridge() != null) StartScreen.hold(this, getBridge().getWebView());
        WidgetData.rememberLaunch(this, getIntent());
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        // Capacitor rimette il fondo e le icone delle barre del telefono: devono restare quelli del tema di Ferro
        if (getBridge() == null) return;
        getWindow().getDecorView().post(() -> StartScreen.applySaved(this, getBridge().getWebView()));
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        WidgetData.rememberLaunch(this, intent);
    }

    @Override
    public void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode < GoogleProvider.REQUEST_AUTHORIZE_GOOGLE_MIN || requestCode >= GoogleProvider.REQUEST_AUTHORIZE_GOOGLE_MAX) return;
        if (getBridge() == null) return;
        PluginHandle handle = getBridge().getPlugin("SocialLogin");
        if (handle == null) return;
        Plugin plugin = handle.getInstance();
        if (plugin instanceof SocialLoginPlugin) ((SocialLoginPlugin) plugin).handleGoogleLoginIntent(requestCode, data);
    }

    @Override
    public void IHaveModifiedTheMainActivityForTheUseWithSocialLoginPlugin() {}
}
