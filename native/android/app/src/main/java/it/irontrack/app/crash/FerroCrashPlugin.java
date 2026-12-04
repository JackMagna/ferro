package it.irontrack.app.crash;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

/** Passa alla parte web l'ultimo arresto anomalo del codice nativo (vedi CrashLog). */
@CapacitorPlugin(name = "FerroCrash")
public class FerroCrashPlugin extends Plugin {

    @PluginMethod
    public void take(PluginCall call) {
        JSObject res = new JSObject();
        JSONObject crash = CrashLog.take(getContext());
        try {
            res.put("crash", crash == null ? JSONObject.NULL : JSObject.fromJSONObject(crash));
        } catch (Exception e) {
            res.put("crash", JSONObject.NULL);
        }
        call.resolve(res);
    }
}
