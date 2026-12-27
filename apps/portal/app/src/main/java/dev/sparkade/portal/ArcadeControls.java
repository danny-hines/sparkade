package dev.sparkade.portal;

import android.app.Activity;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.Message;
import android.os.Messenger;
import android.os.RemoteException;

/**
 * Gets arcade controls from the Portal Arcade menu (dev.portalarcade), a retro-game
 * launcher that may be installed beside Sparkade. Android lets one app use a USB
 * device at a time, so the menu holds the encoder and passes its reports on.
 * Use from the main thread.
 *
 * Reports are {"buttons":[...],"axes":[x,y]} with raw, unmapped buttons, or null when no
 * controls are connected. When Start+Select is held, the activity goes to the background
 * and the menu returns.
 */
final class ArcadeControls implements Controls {
    private static final String MENU = "dev.portalarcade";
    private static final int ATTACH = 1, DETACH = 2, INPUT = 1, LEAVE = 2;

    private final Activity activity;
    private final Listener listener;
    private Messenger menu;
    private boolean bound;
    private String status = "Not connected to the arcade menu";

    private final Messenger inbox = new Messenger(new Handler(Looper.getMainLooper()) {
        @Override public void handleMessage(Message m) {
            if (!bound) return;
            if (m.what == LEAVE) { listener.onReport(null); activity.moveTaskToBack(true); return; }
            if (m.what != INPUT) return;
            Bundle b = m.getData();
            boolean connected = b.getBoolean("connected");
            status = connected ? "Using the arcade menu's controls" : "No arcade controls connected";
            listener.onReport(connected ? json(b) : null);
        }
    });

    private final ServiceConnection connection = new ServiceConnection() {
        @Override public void onServiceConnected(ComponentName name, IBinder binder) {
            menu = new Messenger(binder);
            send(ATTACH);
        }
        @Override public void onServiceDisconnected(ComponentName name) {
            // Android restarts the menu's service and calls onServiceConnected again.
            menu = null;
            status = "Reconnecting to the arcade menu";
            listener.onReport(null);
        }
    };

    ArcadeControls(Activity activity, Listener listener) { this.activity = activity; this.listener = listener; }

    /** False on a Portal without the arcade menu; read the USB encoder directly instead. */
    static boolean available(Context context) {
        return context.getPackageManager().resolveService(service(), 0) != null;
    }

    private static Intent service() { return new Intent("dev.portalarcade.CONTROLS").setPackage(MENU); }

    public void resume() {
        if (bound) return;
        bound = true; // unbindService is required even when bindService returns false
        activity.bindService(service(), connection, Context.BIND_AUTO_CREATE | Context.BIND_IMPORTANT);
    }

    public void pause() {
        if (!bound) return;
        bound = false;
        send(DETACH);
        activity.unbindService(connection);
        menu = null;
        listener.onReport(null);
    }

    public void destroy() { pause(); }
    public void retry() { pause(); resume(); }
    public String status() { return status; }

    private void send(int what) {
        if (menu == null) return;
        Message m = Message.obtain(null, what);
        m.replyTo = inbox;
        try { menu.send(m); } catch (RemoteException gone) { menu = null; }
    }

    private static String json(Bundle b) {
        int buttons = b.getInt("buttons"), count = b.getInt("count");
        StringBuilder s = new StringBuilder("{\"buttons\":[");
        for (int i = 0; i < count; i++) s.append(i > 0 ? "," : "").append((buttons & (1 << i)) != 0);
        return s.append("],\"axes\":[").append(b.getInt("x")).append(',').append(b.getInt("y")).append("]}").toString();
    }
}
