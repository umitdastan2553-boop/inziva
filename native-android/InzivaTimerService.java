package com.inziva.notif;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RadialGradient;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import androidx.core.app.NotificationCompat;

public class InzivaTimerService extends Service {
    private static final String CHANNEL_ID = "inziva_live_timer_channel";
    private static final int NOTIF_ID = 4077;

    public static final String ACTION_TOGGLE_PAUSE = "com.inziva.notif.ACTION_TOGGLE_PAUSE";
    public static final String ACTION_TOGGLE_HIDE_TIME = "com.inziva.notif.ACTION_TOGGLE_HIDE_TIME";
    public static final String ACTION_STOP = "com.inziva.notif.ACTION_STOP";
    public static final String BROADCAST_TIMER_ACTION = "com.inziva.notif.TIMER_CONTROL";

    private final Handler handler = new Handler(Looper.getMainLooper());
    private NotificationManager notifManager;

    private boolean paused = false;
    private boolean hideTime = false;
    private String mode = "focus";
    private String theme = "caravan";
    private String label = "Odak";
    private long endTimestamp = 0L;
    private long totalMs = 1500000L;
    private long pausedRemainingMs = 1500000L;
    private int tick = 0;

    private final Runnable ticker = new Runnable() {
        @Override
        public void run() {
            tick++;
            long rem = computeRemainingMs();
            updateNotification(rem);
            if (!paused && rem > 0) {
                handler.postDelayed(this, 1000L);
            } else if (!paused && rem <= 0) {
                handler.postDelayed(InzivaTimerService.this::stopSelfClean, 3000L);
            }
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        notifManager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        createChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null) {
            String action = intent.getAction();
            if (ACTION_STOP.equals(action)) {
                sendControlBroadcast("stop", true, 0L);
                stopSelfClean();
                return START_NOT_STICKY;
            }
            if (ACTION_TOGGLE_HIDE_TIME.equals(action)) {
                hideTime = !hideTime;
                updateNotification(computeRemainingMs());
                return START_NOT_STICKY;
            }
            if (ACTION_TOGGLE_PAUSE.equals(action)) {
                if (!paused) {
                    pausedRemainingMs = computeRemainingMs();
                    paused = true;
                    endTimestamp = 0L;
                    handler.removeCallbacks(ticker);
                } else {
                    paused = false;
                    endTimestamp = System.currentTimeMillis() + pausedRemainingMs;
                    handler.removeCallbacks(ticker);
                    if (pausedRemainingMs > 0) {
                        handler.postDelayed(ticker, 1000L);
                    }
                }
                long rem = computeRemainingMs();
                updateNotification(rem);
                sendControlBroadcast(paused ? "pause" : "resume", paused, rem);
                return START_NOT_STICKY;
            }

            paused = intent.getBooleanExtra("paused", false);
            String m = intent.getStringExtra("mode");
            String t = intent.getStringExtra("theme");
            String l = intent.getStringExtra("label");
            if (m != null) mode = m;
            if (t != null) theme = t;
            if (l != null) label = l;
            long incomingEnd = intent.getLongExtra("endTimestamp", 0L);
            totalMs = Math.max(1000L, intent.getLongExtra("totalMs", 1500000L));
            pausedRemainingMs = Math.max(0L, intent.getLongExtra("remainingMs", totalMs));

            if (!paused) {
                if (incomingEnd > System.currentTimeMillis()) {
                    endTimestamp = incomingEnd;
                } else {
                    endTimestamp = System.currentTimeMillis() + pausedRemainingMs;
                }
            } else {
                endTimestamp = 0L;
            }
        }

        long rem = computeRemainingMs();
        Notification notif = buildNotification(rem);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        } else {
            startForeground(NOTIF_ID, notif);
        }

        handler.removeCallbacks(ticker);
        if (!paused && rem > 0) {
            handler.postDelayed(ticker, 1000L);
        }
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacks(ticker);
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void sendControlBroadcast(String control, boolean isPaused, long remainingMs) {
        Intent bc = new Intent(BROADCAST_TIMER_ACTION);
        bc.setPackage(getPackageName());
        bc.putExtra("control", control);
        bc.putExtra("paused", isPaused);
        bc.putExtra("remainingMs", remainingMs);
        sendBroadcast(bc);
    }

    private void stopSelfClean() {
        handler.removeCallbacks(ticker);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } else {
            stopForeground(true);
        }
        stopSelf();
    }

    private long computeRemainingMs() {
        if (paused) return pausedRemainingMs;
        if (endTimestamp <= 0L) return pausedRemainingMs;
        return Math.max(0L, endTimestamp - System.currentTimeMillis());
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && notifManager != null) {
            NotificationChannel ch = new NotificationChannel(
                CHANNEL_ID,
                "İnziva Canlı Sayaç",
                NotificationManager.IMPORTANCE_LOW
            );
            ch.setDescription("Arka planda çalışan İnziva odak sayacı görünümü");
            ch.setShowBadge(false);
            ch.enableVibration(false);
            ch.setSound(null, null);
            notifManager.createNotificationChannel(ch);
        }
    }

    private void updateNotification(long remMs) {
        if (notifManager != null) {
            notifManager.notify(NOTIF_ID, buildNotification(remMs));
        }
    }

    private String formatTime(long ms) {
        long totalSec = (ms + 999L) / 1000L;
        long min = totalSec / 60L;
        long sec = totalSec % 60L;
        return String.format("%02d:%02d", min, sec);
    }

    private Notification buildNotification(long remMs) {
        float progress = 1f - ((float) remMs / (float) Math.max(1L, totalMs));
        if (progress < 0f) progress = 0f;
        if (progress > 1f) progress = 1f;

        String timeStr = formatTime(remMs);
        String displayTime = hideTime ? "" : timeStr;
        boolean isRest = paused || "break".equalsIgnoreCase(mode);
        boolean isCandle = "candle".equalsIgnoreCase(theme);

        String title = hideTime
            ? ("İnziva · " + label)
            : ("İnziva · " + label + " — " + timeStr);

        String subtitle;
        if (isCandle) {
            if (isRest) {
                subtitle = "Mum dinlenmede";
            } else {
                subtitle = hideTime ? "Sükûnet vakti" : ("Sükûnet vakti · %" + Math.round(progress * 100f));
            }
        } else {
            if (isRest) {
                subtitle = "Kervan vahada istirahatte";
            } else {
                subtitle = hideTime ? "Kervan menzile ilerliyor" : ("Kervan menzile ilerliyor · %" + Math.round(progress * 100f));
            }
        }

        Bitmap banner = isCandle
            ? renderCandleBitmap(progress, displayTime, isRest, tick)
            : renderCaravanBitmap(progress, displayTime, isRest, tick);

        Intent launchIntent = getPackageManager().getLaunchIntentForPackage(getPackageName());
        PendingIntent pi = null;
        if (launchIntent != null) {
            launchIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            pi = PendingIntent.getActivity(
                this,
                0,
                launchIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );
        }

        Intent toggleIntent = new Intent(this, InzivaTimerService.class);
        toggleIntent.setAction(ACTION_TOGGLE_PAUSE);
        PendingIntent togglePi = PendingIntent.getService(
            this,
            101,
            toggleIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Intent hideIntent = new Intent(this, InzivaTimerService.class);
        hideIntent.setAction(ACTION_TOGGLE_HIDE_TIME);
        PendingIntent hidePi = PendingIntent.getService(
            this,
            103,
            hideIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Intent stopIntent = new Intent(this, InzivaTimerService.class);
        stopIntent.setAction(ACTION_STOP);
        PendingIntent stopPi = PendingIntent.getService(
            this,
            102,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(getApplicationInfo().icon)
            .setContentTitle(title)
            .setContentText(subtitle)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .addAction(
                paused ? android.R.drawable.ic_media_play : android.R.drawable.ic_media_pause,
                paused ? "Devam Et" : "Duraklat",
                togglePi
            )
            .addAction(
                android.R.drawable.ic_menu_view,
                hideTime ? "Göster" : "Gizle",
                hidePi
            )
            .addAction(
                android.R.drawable.ic_menu_close_clear_cancel,
                "Bitir",
                stopPi
            )
            .setStyle(new NotificationCompat.BigPictureStyle()
                .bigPicture(banner)
                .bigLargeIcon((Bitmap) null));

        if (pi != null) {
            builder.setContentIntent(pi);
        }
        return builder.build();
    }

    private Bitmap renderCaravanBitmap(float progress, String timeStr, boolean isRest, int frame) {
        int w = 720;
        int h = 288;
        Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(bmp);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);

        p.setShader(new LinearGradient(
            0f, 0f, 0f, h * 0.78f,
            new int[]{ Color.parseColor("#120E0A"), Color.parseColor("#2A1D13"), Color.parseColor("#6E4624") },
            new float[]{ 0f, 0.55f, 1f },
            Shader.TileMode.CLAMP
        ));
        c.drawRect(0f, 0f, w, h, p);
        p.setShader(null);

        float[][] stars = {
            {70f, 34f}, {150f, 52f}, {245f, 28f}, {330f, 44f},
            {420f, 26f}, {510f, 48f}, {600f, 30f}, {660f, 58f}
        };
        for (int i = 0; i < stars.length; i++) {
            int alpha = 120 + (int) (80f * Math.abs((float) Math.sin((frame + i * 3) * 0.45f)));
            p.setColor(Color.argb(alpha, 245, 223, 169));
            c.drawCircle(stars[i][0], stars[i][1], (i % 2 == 0) ? 1.8f : 1.2f, p);
        }

        p.setColor(Color.parseColor("#F5DFA9"));
        c.drawCircle(78f, 58f, 14f, p);
        p.setColor(Color.parseColor("#18120C"));
        c.drawCircle(84f, 54f, 12.5f, p);

        p.setShader(new RadialGradient(
            w - 68f, h * 0.68f, 95f,
            Color.argb(115, 245, 223, 169),
            Color.TRANSPARENT,
            Shader.TileMode.CLAMP
        ));
        c.drawCircle(w - 68f, h * 0.68f, 95f, p);
        p.setShader(null);

        Path backDune = new Path();
        backDune.moveTo(0f, h * 0.72f);
        backDune.cubicTo(w * 0.25f, h * 0.56f, w * 0.52f, h * 0.76f, w, h * 0.62f);
        backDune.lineTo(w, h);
        backDune.lineTo(0f, h);
        backDune.close();
        p.setColor(Color.parseColor("#2E2015"));
        c.drawPath(backDune, p);

        drawPalm(c, w - 58f, h * 0.67f, 1.0f);
        drawPalm(c, w - 32f, h * 0.69f, 0.78f);

        Path frontDune = new Path();
        frontDune.moveTo(0f, h * 0.78f);
        frontDune.cubicTo(w * 0.30f, h * 0.72f, w * 0.68f, h * 0.80f, w, h * 0.74f);
        frontDune.lineTo(w, h);
        frontDune.lineTo(0f, h);
        frontDune.close();
        p.setColor(Color.parseColor("#140F0B"));
        c.drawPath(frontDune, p);

        p.setColor(Color.argb(75, 201, 164, 92));
        p.setStrokeWidth(2f);
        float trailY = h * 0.86f;
        c.drawLine(40f, trailY, w - 40f, trailY, p);
        p.setColor(Color.parseColor("#C9A45C"));
        p.setStrokeWidth(3f);
        c.drawLine(40f, trailY, 40f + (w - 80f) * progress, trailY, p);

        float caravanX = 115f + (w - 255f) * progress;
        float groundY = h * 0.77f;

        if (isRest) {
            drawCampFire(c, caravanX + 8f, groundY + 4f, frame);
            drawCrouchedCamel(c, caravanX - 64f, groundY + 3f, 0.92f);
            drawCrouchedCamel(c, caravanX + 68f, groundY + 4f, 0.86f);
            drawSeatedPerson(c, caravanX - 18f, groundY + 4f, true, frame);
            drawSeatedPerson(c, caravanX + 30f, groundY + 4f, false, frame);
        } else {
            boolean briefWaterPause = (frame % 18) >= 15;
            if (briefWaterPause) {
                drawWalkingCamel(c, caravanX - 58f, groundY, 0.82f, 0, true);
                drawWalkingCamel(c, caravanX, groundY + 1f, 0.96f, 0, true);
                drawStandingTraveler(c, caravanX + 46f, groundY + 2f, true, frame);
                drawMountingTraveler(c, caravanX - 24f, groundY + 2f);
            } else {
                p.setColor(Color.argb(145, 201, 164, 92));
                p.setStrokeWidth(1.6f);
                c.drawLine(caravanX - 42f, groundY - 26f, caravanX - 18f, groundY - 22f, p);
                c.drawLine(caravanX + 20f, groundY - 28f, caravanX + 48f, groundY - 20f, p);

                drawWalkingCamel(c, caravanX - 60f, groundY, 0.82f, frame, false);
                drawWalkingCamel(c, caravanX, groundY + 1f, 0.96f, frame + 2, true);
                drawWalkingGuide(c, caravanX + 52f, groundY + 2f, frame);
            }
        }

        if (timeStr != null && !timeStr.isEmpty()) {
            p.setColor(Color.parseColor("#F5DFA9"));
            p.setTypeface(Typeface.SERIF);
            p.setTextAlign(Paint.Align.RIGHT);
            p.setTextSize(34f);
            c.drawText(timeStr, w - 28f, 48f, p);
        }

        p.setColor(Color.argb(190, 247, 239, 224));
        p.setTypeface(Typeface.SANS_SERIF);
        p.setTextAlign(Paint.Align.RIGHT);
        p.setTextSize(15f);
        String caption = isRest ? "Vahada istirahat" : "Menzile yolculuk";
        c.drawText(caption, w - 28f, (timeStr != null && !timeStr.isEmpty()) ? 70f : 44f, p);

        return bmp;
    }

    private void drawPalm(Canvas c, float x, float baseY, float s) {
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setColor(Color.parseColor("#1A120C"));
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(4.5f * s);
        Path trunk = new Path();
        trunk.moveTo(x, baseY);
        trunk.quadTo(x - 4f * s, baseY - 24f * s, x + 3f * s, baseY - 46f * s);
        c.drawPath(trunk, p);

        float topX = x + 3f * s;
        float topY = baseY - 46f * s;
        p.setStrokeWidth(2.6f * s);
        float[][] leaves = {
            {-22f, -8f}, {-16f, -18f}, {0f, -20f}, {18f, -15f}, {22f, -4f}
        };
        for (float[] lf : leaves) {
            Path leaf = new Path();
            leaf.moveTo(topX, topY);
            leaf.quadTo(topX + lf[0] * 0.55f * s, topY + lf[1] * 1.15f * s, topX + lf[0] * s, topY + (lf[1] + 9f) * s);
            c.drawPath(leaf, p);
        }
    }

    private void drawWalkingCamel(Canvas c, float cx, float gy, float s, int step, boolean hasRider) {
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setColor(Color.parseColor("#0D0906"));
        float bob = (float) Math.sin(step * 1.1f) * 1.8f * s;
        float swingA = (float) Math.sin(step * 1.1f) * 7f * s;
        float swingB = -swingA;

        Path body = new Path();
        body.moveTo(cx - 22f * s, gy - 26f * s + bob);
        body.cubicTo(cx - 12f * s, gy - 44f * s + bob, cx + 8f * s, gy - 44f * s + bob, cx + 18f * s, gy - 26f * s + bob);
        body.lineTo(cx + 15f * s, gy - 18f * s + bob);
        body.lineTo(cx - 19f * s, gy - 18f * s + bob);
        body.close();
        c.drawPath(body, p);

        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(5.5f * s);
        p.setStrokeCap(Paint.Cap.ROUND);
        Path neck = new Path();
        neck.moveTo(cx + 14f * s, gy - 24f * s + bob);
        neck.quadTo(cx + 22f * s, gy - 18f * s + bob, cx + 26f * s, gy - 34f * s + bob);
        c.drawPath(neck, p);
        p.setStyle(Paint.Style.FILL);
        c.drawOval(new RectF(cx + 23f * s, gy - 39f * s + bob, cx + 34f * s, gy - 32f * s + bob), p);

        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(3.2f * s);
        c.drawLine(cx + 11f * s, gy - 19f * s + bob, cx + 12f * s + swingA, gy, p);
        c.drawLine(cx + 6f * s, gy - 19f * s + bob, cx + 6f * s + swingB, gy, p);
        c.drawLine(cx - 13f * s, gy - 19f * s + bob, cx - 13f * s + swingB, gy, p);
        c.drawLine(cx - 18f * s, gy - 19f * s + bob, cx - 18f * s + swingA, gy, p);

        if (hasRider) {
            p.setStyle(Paint.Style.FILL);
            p.setColor(Color.parseColor("#17100B"));
            c.drawCircle(cx - 1f * s, gy - 52f * s + bob, 4.2f * s, p);
            Path cloak = new Path();
            cloak.moveTo(cx - 8f * s, gy - 36f * s + bob);
            cloak.lineTo(cx - 2f * s, gy - 48f * s + bob);
            cloak.lineTo(cx + 6f * s, gy - 36f * s + bob);
            cloak.close();
            c.drawPath(cloak, p);
        }
    }

    private void drawWalkingGuide(Canvas c, float x, float gy, int step) {
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        float leg = (float) Math.sin(step * 1.1f) * 5.5f;
        p.setColor(Color.parseColor("#0D0906"));
        c.drawCircle(x, gy - 31f, 3.8f, p);
        Path robe = new Path();
        robe.moveTo(x - 5f, gy - 11f);
        robe.lineTo(x - 2f, gy - 27f);
        robe.lineTo(x + 3f, gy - 27f);
        robe.lineTo(x + 6f, gy - 11f);
        robe.close();
        c.drawPath(robe, p);

        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(2.4f);
        p.setStrokeCap(Paint.Cap.ROUND);
        c.drawLine(x - 1f, gy - 12f, x - 1f + leg, gy, p);
        c.drawLine(x + 2f, gy - 12f, x + 2f - leg, gy, p);
        c.drawLine(x + 2f, gy - 23f, x + 11f, gy - 19f, p);

        p.setStyle(Paint.Style.FILL);
        p.setShader(new RadialGradient(
            x + 12f, gy - 15f, 16f,
            Color.argb(180, 245, 223, 169),
            Color.TRANSPARENT,
            Shader.TileMode.CLAMP
        ));
        c.drawCircle(x + 12f, gy - 15f, 16f, p);
        p.setShader(null);
        p.setColor(Color.parseColor("#F5DFA9"));
        c.drawCircle(x + 12f, gy - 15f, 2.3f, p);
    }

    private void drawStandingTraveler(Canvas c, float x, float gy, boolean drinking, int frame) {
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setColor(Color.parseColor("#0D0906"));
        c.drawCircle(x, gy - 31f, 3.8f, p);
        c.drawRoundRect(new RectF(x - 4.5f, gy - 27f, x + 4.5f, gy - 9f), 3f, 3f, p);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(2.4f);
        c.drawLine(x - 2f, gy - 10f, x - 2f, gy, p);
        c.drawLine(x + 2f, gy - 10f, x + 2f, gy, p);
        if (drinking) {
            float lift = (float) Math.sin(frame * 1.4f) * 1.5f;
            c.drawLine(x + 2f, gy - 22f, x + 7f, gy - 29f + lift, p);
            p.setStyle(Paint.Style.FILL);
            p.setColor(Color.parseColor("#C9A45C"));
            c.drawCircle(x + 8f, gy - 30f + lift, 2.2f, p);
        }
    }

    private void drawMountingTraveler(Canvas c, float x, float gy) {
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setColor(Color.parseColor("#0D0906"));
        c.drawCircle(x, gy - 34f, 3.6f, p);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(3f);
        c.drawLine(x, gy - 30f, x + 2f, gy - 17f, p);
        c.drawLine(x + 2f, gy - 17f, x - 3f, gy - 2f, p);
        c.drawLine(x + 2f, gy - 17f, x + 10f, gy - 14f, p);
        c.drawLine(x + 1f, gy - 27f, x + 11f, gy - 30f, p);
    }

    private void drawCrouchedCamel(Canvas c, float cx, float gy, float s) {
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setColor(Color.parseColor("#0D0906"));
        Path body = new Path();
        body.moveTo(cx - 24f * s, gy);
        body.cubicTo(cx - 14f * s, gy - 28f * s, cx + 10f * s, gy - 28f * s, cx + 20f * s, gy);
        body.close();
        c.drawPath(body, p);

        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(5f * s);
        p.setStrokeCap(Paint.Cap.ROUND);
        Path neck = new Path();
        neck.moveTo(cx + 15f * s, gy - 7f * s);
        neck.quadTo(cx + 22f * s, gy - 6f * s, cx + 26f * s, gy - 20f * s);
        c.drawPath(neck, p);
        p.setStyle(Paint.Style.FILL);
        c.drawOval(new RectF(cx + 23f * s, gy - 24f * s, cx + 33f * s, gy - 18f * s), p);
    }

    private void drawSeatedPerson(Canvas c, float x, float gy, boolean drinking, int frame) {
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setColor(Color.parseColor("#0D0906"));
        c.drawCircle(x, gy - 21f, 3.8f, p);
        Path body = new Path();
        body.moveTo(x - 9f, gy);
        body.quadTo(x - 7f, gy - 16f, x, gy - 17f);
        body.quadTo(x + 7f, gy - 16f, x + 9f, gy);
        body.close();
        c.drawPath(body, p);

        if (drinking) {
            float lift = (float) Math.sin(frame * 0.9f) * 1.4f;
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeWidth(2.2f);
            c.drawLine(x + 3f, gy - 12f, x + 8f, gy - 19f + lift, p);
            p.setStyle(Paint.Style.FILL);
            p.setColor(Color.parseColor("#C9A45C"));
            c.drawCircle(x + 8.5f, gy - 20f + lift, 2.2f, p);
        }
    }

    private void drawCampFire(Canvas c, float x, float gy, int frame) {
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        float flicker = (float) Math.sin(frame * 1.7f) * 2.2f;
        p.setShader(new RadialGradient(
            x, gy - 6f, 44f + flicker,
            Color.argb(150, 245, 190, 95),
            Color.TRANSPARENT,
            Shader.TileMode.CLAMP
        ));
        c.drawCircle(x, gy - 6f, 44f + flicker, p);
        p.setShader(null);

        p.setColor(Color.parseColor("#D9822B"));
        Path flame = new Path();
        flame.moveTo(x - 7f, gy);
        flame.quadTo(x - 4f, gy - 14f - flicker, x, gy - 18f - flicker);
        flame.quadTo(x + 4f, gy - 14f - flicker, x + 7f, gy);
        flame.close();
        c.drawPath(flame, p);

        p.setColor(Color.parseColor("#F5DFA9"));
        c.drawCircle(x, gy - 5f, 3.2f, p);
    }

    private Bitmap renderCandleBitmap(float progress, String timeStr, boolean isRest, int frame) {
        int w = 720;
        int h = 288;
        Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(bmp);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);

        p.setShader(new LinearGradient(
            0f, 0f, w, h,
            Color.parseColor("#120E0A"),
            Color.parseColor("#0B130F"),
            Shader.TileMode.CLAMP
        ));
        c.drawRect(0f, 0f, w, h, p);
        p.setShader(null);

        float cx = w * 0.34f;
        float baseY = h - 42f;
        float maxH = 148f;
        float minH = 26f;
        float candleH = maxH - (maxH - minH) * progress;
        float topY = baseY - candleH;

        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(3f);
        p.setColor(Color.argb(65, 139, 129, 117));
        Path arch = new Path();
        arch.moveTo(cx - 72f, baseY + 8f);
        arch.lineTo(cx - 72f, 112f);
        arch.quadTo(cx - 72f, 42f, cx, 22f);
        arch.quadTo(cx + 72f, 42f, cx + 72f, 112f);
        arch.lineTo(cx + 72f, baseY + 8f);
        c.drawPath(arch, p);
        p.setStyle(Paint.Style.FILL);

        if (!isRest) {
            float pulse = (float) Math.sin(frame * 1.5f) * 6f;
            p.setShader(new RadialGradient(
                cx, topY - 26f, 135f + pulse,
                Color.argb(120, 245, 223, 169),
                Color.TRANSPARENT,
                Shader.TileMode.CLAMP
            ));
            c.drawCircle(cx, topY - 26f, 135f + pulse, p);
            p.setShader(null);
        }

        p.setColor(Color.parseColor("#C9A45C"));
        c.drawRoundRect(new RectF(cx - 46f, baseY, cx + 46f, baseY + 9f), 5f, 5f, p);

        p.setShader(new LinearGradient(
            cx - 24f, topY, cx + 24f, baseY,
            Color.parseColor("#F7EFE0"),
            Color.parseColor("#C7B598"),
            Shader.TileMode.CLAMP
        ));
        c.drawRoundRect(new RectF(cx - 22f, topY, cx + 22f, baseY), 6f, 6f, p);
        p.setShader(null);

        p.setColor(Color.parseColor("#EFE3CE"));
        c.drawRoundRect(new RectF(cx + 11f, topY + 2f, cx + 17f, Math.min(baseY - 4f, topY + 22f)), 3f, 3f, p);

        p.setColor(Color.parseColor("#2A1D13"));
        p.setStrokeWidth(2.6f);
        c.drawLine(cx, topY, cx, topY - 10f, p);

        if (isRest) {
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeWidth(2.2f);
            p.setColor(Color.argb(110, 200, 195, 185));
            float sway = (float) Math.sin(frame * 0.8f) * 6f;
            Path smoke = new Path();
            smoke.moveTo(cx, topY - 12f);
            smoke.cubicTo(cx - 10f + sway, topY - 30f, cx + 10f - sway, topY - 48f, cx + sway, topY - 68f);
            c.drawPath(smoke, p);
            p.setStyle(Paint.Style.FILL);
        } else {
            float sway = (float) Math.sin(frame * 1.6f) * 2.5f;
            float fh = 30f + (float) Math.cos(frame * 1.9f) * 2.5f;

            p.setColor(Color.parseColor("#D9822B"));
            Path outer = new Path();
            outer.moveTo(cx, topY - 9f);
            outer.cubicTo(cx - 12f, topY - 15f, cx - 6f + sway, topY - 9f - fh * 0.7f, cx + sway, topY - 9f - fh);
            outer.cubicTo(cx + 6f + sway, topY - 9f - fh * 0.7f, cx + 12f, topY - 15f, cx, topY - 9f);
            c.drawPath(outer, p);

            p.setColor(Color.parseColor("#FFF4D2"));
            Path inner = new Path();
            inner.moveTo(cx, topY - 11f);
            inner.cubicTo(cx - 6f, topY - 16f, cx - 3f + sway * 0.5f, topY - 24f, cx + sway * 0.5f, topY - 28f);
            inner.cubicTo(cx + 3f + sway * 0.5f, topY - 24f, cx + 6f, topY - 16f, cx, topY - 11f);
            c.drawPath(inner, p);
        }

        float textX = w * 0.68f;
        boolean hasTime = timeStr != null && !timeStr.isEmpty();
        if (hasTime) {
            p.setColor(Color.parseColor("#F5DFA9"));
            p.setTypeface(Typeface.SERIF);
            p.setTextAlign(Paint.Align.CENTER);
            p.setTextSize(54f);
            c.drawText(timeStr, textX, h * 0.48f, p);
        }

        p.setColor(Color.argb(200, 247, 239, 224));
        p.setTypeface(Typeface.SANS_SERIF);
        p.setTextAlign(Paint.Align.CENTER);
        p.setTextSize(hasTime ? 17f : 22f);
        c.drawText(isRest ? "Sükûnet Molası" : "Tefekkür ve Odak", textX, hasTime ? (h * 0.62f) : (h * 0.52f), p);

        p.setColor(Color.argb(70, 201, 164, 92));
        c.drawRoundRect(new RectF(textX - 90f, h * 0.72f, textX + 90f, h * 0.72f + 4f), 2f, 2f, p);
        p.setColor(Color.parseColor("#C9A45C"));
        c.drawRoundRect(new RectF(textX - 90f, h * 0.72f, textX - 90f + 180f * progress, h * 0.72f + 4f), 2f, 2f, p);

        return bmp;
    }
}
