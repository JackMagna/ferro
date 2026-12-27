package it.irontrack.app.wear;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.util.AttributeSet;
import android.view.View;

/** Anello del recupero lungo il bordo dello schermo: si svuota in senso orario. */
public class RingView extends View {
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private float left = 1f;

    public RingView(Context c, AttributeSet attrs) {
        super(c, attrs);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeCap(Paint.Cap.ROUND);
    }

    /** 1 = recupero intero, 0 = finito. */
    void setLeft(float value) {
        left = Math.max(0f, Math.min(1f, value));
        invalidate();
    }

    @Override
    protected void onDraw(Canvas canvas) {
        float w = 6 * getResources().getDisplayMetrics().density;
        float d = Math.min(getWidth(), getHeight()) - 2 * w;
        float x = (getWidth() - d) / 2, y = (getHeight() - d) / 2;
        paint.setStrokeWidth(w);
        paint.setColor(getContext().getColor(R.color.track));
        canvas.drawArc(x, y, x + d, y + d, 0, 360, false, paint);
        paint.setColor(getContext().getColor(R.color.accent));
        if (left > 0) canvas.drawArc(x, y, x + d, y + d, -90, 360 * left, false, paint);
    }
}
