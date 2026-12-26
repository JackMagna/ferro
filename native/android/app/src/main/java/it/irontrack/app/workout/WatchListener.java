package it.irontrack.app.workout;

import com.google.android.gms.wearable.DataEvent;
import com.google.android.gms.wearable.DataEventBuffer;
import com.google.android.gms.wearable.MessageEvent;
import com.google.android.gms.wearable.WearableListenerService;

import java.nio.charset.StandardCharsets;

/** Riceve dall'orologio i comandi e il battito, anche con Ferro chiuso sul telefono (lo avvia Google Play Services). */
public class WatchListener extends WearableListenerService {
    @Override
    public void onDataChanged(DataEventBuffer events) {
        for (DataEvent e : events) {
            if (e.getType() != DataEvent.TYPE_CHANGED || !WatchLink.PATH_COMMANDS.equals(e.getDataItem().getUri().getPath())) continue;
            byte[] data = e.getDataItem().getData();
            if (data != null) WorkoutStore.enqueue(this, WorkoutModel.parseArray(new String(data, StandardCharsets.UTF_8)));
        }
    }

    @Override
    public void onMessageReceived(MessageEvent e) {
        if (WatchLink.PATH_HR.equals(e.getPath())) WorkoutStore.setHr(this, WorkoutModel.parse(new String(e.getData(), StandardCharsets.UTF_8)));
    }
}
