package com.inziva.notif;

import android.content.Context;
import android.content.Intent;
import android.os.Build;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

@CapacitorPlugin(
    name = "InzivaNotification",
    permissions = {
        @Permission(
            alias = "notifications",
            strings = { "android.permission.POST_NOTIFICATIONS" }
        )
    }
)
public class InzivaNotificationPlugin extends Plugin {

    @PluginMethod
    public void requestPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33) {
            JSObject res = new JSObject();
            res.put("granted", true);
            call.resolve(res);
            return;
        }
        if (getPermissionState("notifications") == PermissionState.GRANTED) {
            JSObject res = new JSObject();
            res.put("granted", true);
            call.resolve(res);
        } else {
            requestPermissionForAlias("notifications", call, "notifPermCallback");
        }
    }

    @PermissionCallback
    private void notifPermCallback(PluginCall call) {
        JSObject res = new JSObject();
        res.put("granted", getPermissionState("notifications") == PermissionState.GRANTED);
        call.resolve(res);
    }

    @PluginMethod
    public void updateTimer(PluginCall call) {
        Context context = getContext();
        boolean active = Boolean.TRUE.equals(call.getBoolean("active", false));
        String theme = call.getString("theme", "caravan");

        if (!active || "off".equalsIgnoreCase(theme)) {
            context.stopService(new Intent(context, InzivaTimerService.class));
            call.resolve();
            return;
        }

        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            call.resolve();
            return;
        }

        boolean paused = Boolean.TRUE.equals(call.getBoolean("paused", false));
        String mode = call.getString("mode", "focus");
        String label = call.getString("label", "Odak");

        Double endTsObj = call.getDouble("endTimestamp", 0.0);
        Double totalMsObj = call.getDouble("totalMs", 1500000.0);
        Double remMsObj = call.getDouble("remainingMs", 1500000.0);

        long endTimestamp = endTsObj != null ? endTsObj.longValue() : 0L;
        long totalMs = totalMsObj != null && totalMsObj > 0 ? totalMsObj.longValue() : 1500000L;
        long remainingMs = remMsObj != null ? remMsObj.longValue() : totalMs;

        Intent intent = new Intent(context, InzivaTimerService.class);
        intent.putExtra("paused", paused);
        intent.putExtra("mode", mode);
        intent.putExtra("theme", theme);
        intent.putExtra("label", label);
        intent.putExtra("endTimestamp", endTimestamp);
        intent.putExtra("totalMs", totalMs);
        intent.putExtra("remainingMs", remainingMs);

        ContextCompat.startForegroundService(context, intent);
        call.resolve();
    }

    @PluginMethod
    public void stopTimer(PluginCall call) {
        Context context = getContext();
        context.stopService(new Intent(context, InzivaTimerService.class));
        call.resolve();
    }
}
