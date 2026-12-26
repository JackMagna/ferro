package it.irontrack.app.wear;

import com.google.android.gms.wearable.DataEvent;
import com.google.android.gms.wearable.DataEventBuffer;
import com.google.android.gms.wearable.WearableListenerService;

import org.json.JSONObject;

/** Riceve dal telefono l'allenamento in corso, anche con l'app dell'orologio chiusa. */
public class PhoneListener extends WearableListenerService {
    @Override
    public void onDataChanged(DataEventBuffer events) {
        for (DataEvent e : events) {
            if (!WatchStore.PATH_STATE.equals(e.getDataItem().getUri().getPath())) continue;
            byte[] data = e.getDataItem().getData();
            boolean deleted = e.getType() == DataEvent.TYPE_DELETED || data == null;
            WatchStore.fromPhone(getApplicationContext(), deleted ? new JSONObject() : WatchStore.parse(data));
        }
        SessionService.restoreBridging(this);
    }
}
