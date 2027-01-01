package com.StudyDesk.app;

// v1.9 (Item 8) — the JS → widget bridge.
//
// The web layer owns the data and the "what's next" logic; the widgets only
// draw. This is the one seam between them: JS hands over a finished snapshot,
// this stores it and tells the launcher to redraw. No business logic lives on
// the native side, so Next Up cannot drift into meaning two different things in
// two places.
//
// Modelled on SuiteSsoPlugin, the repo's existing local Capacitor plugin.

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "WidgetBridge")
public class WidgetBridgePlugin extends Plugin {

    /** Intent extra carrying the web layer's view id for a widget tap. */
    static final String EXTRA_VIEW = "sd_widget_view";

    /** Live plugin instance, or null before the bridge has built one. */
    private static WidgetBridgePlugin instance;

    /** A tap that arrived with no JS listening yet. Collected on mount. */
    private static String pendingView;

    @Override
    public void load() {
        instance = this;
    }

    /**
     * Take the target view off a launch intent, if it carries one.
     *
     * Two arrival paths, and they need different handling:
     *
     * - Cold start. MainActivity calls this *before* super.onCreate(), so the
     *   bridge does not exist and neither does any JS listener. The view is
     *   queued in pendingView for consumeLaunchView() to collect once the web
     *   layer mounts. Emitting an event here would fire into an empty room.
     * - Warm start. The activity is singleTask, so a tap on a widget while
     *   StudyDesk is already running arrives at onNewIntent with JS live and
     *   listening. Deliver it as an event; nothing will call consume() again.
     *
     * Exactly one of the two paths handles any given tap, which is why the
     * event path clears pendingView rather than also queueing: a queued value
     * nobody collects would resurface on the next mount and navigate the user
     * somewhere they did not ask to go.
     */
    static void stashLaunchView(Intent intent) {
        if (intent == null) return;
        String view = intent.getStringExtra(EXTRA_VIEW);
        if (view == null) return;

        // Consume it off the intent. getIntent() keeps returning the launch
        // intent for the life of the activity, so leaving the extra in place
        // would re-navigate on every configuration change.
        intent.removeExtra(EXTRA_VIEW);

        if (instance != null) {
            pendingView = null;
            JSObject payload = new JSObject();
            payload.put("view", view);
            instance.notifyListeners("widgetNavigate", payload);
        } else {
            pendingView = view;
        }
    }

    /**
     * Collect a queued cold-start tap, if there was one.
     *
     * Returns {view: null} on a normal launch — the common case by far, since
     * most launches are from the app icon.
     */
    @PluginMethod
    public void consumeLaunchView(PluginCall call) {
        JSObject result = new JSObject();
        result.put("view", pendingView);
        pendingView = null;
        call.resolve(result);
    }

    /**
     * Store a snapshot and redraw any placed widgets.
     *
     * Takes the already-serialised JSON string rather than a structured object:
     * the shape is the web layer's to define, and passing it through opaquely
     * means adding a field never needs a matching change here.
     */
    @PluginMethod
    public void setSnapshot(PluginCall call) {
        String json = call.getString("json");
        if (json == null) {
            call.reject("json is required");
            return;
        }
        Context context = getContext();
        store(context, json);

        NextUpWidget.refreshAll(context);
        UpcomingWidget.refreshAll(context);

        call.resolve();
    }

    private static void store(Context context, String json) {
        SharedPreferences prefs =
            context.getSharedPreferences(WidgetSnapshot.PREFS, Context.MODE_PRIVATE);
        // commit(), not apply(): the very next thing the callers do is ask the
        // launcher to draw, and that read happens in another process. apply()
        // is asynchronous, so the widget could read the previous snapshot and
        // show stale data until something else happened to trigger an update.
        prefs.edit().putString(WidgetSnapshot.KEY_JSON, json).commit();
    }

    /** Whether the launcher can add a widget from inside an app (Android 8+). */
    private static boolean canPin(Context context) {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            && AppWidgetManager.getInstance(context).isRequestPinAppWidgetSupported();
    }

    /**
     * StudyDesk#597: open Android's own dialog for adding the Next Up widget.
     *
     * The snapshot is stored first, so the widget's first onUpdate() already
     * has something to draw. Resolves {asked: false} when the launcher will not
     * show the dialog; what the user answers in it is not reported back.
     */
    @PluginMethod
    public void pinNextUp(PluginCall call) {
        String json = call.getString("json");
        if (json == null) {
            call.reject("json is required");
            return;
        }
        Context context = getContext();
        boolean asked = false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && canPin(context)) {
            store(context, json);
            try {
                asked = AppWidgetManager.getInstance(context).requestPinAppWidget(
                    new ComponentName(context, NextUpWidget.class), null, null);
            } catch (IllegalStateException e) {
                // The app went to the background before the call arrived.
                asked = false;
            }
        }
        JSObject result = new JSObject();
        result.put("asked", asked);
        call.resolve(result);
    }

    /**
     * Whether any widget is actually on a home screen.
     *
     * Lets the web layer skip building a snapshot nobody will look at. Building
     * one is cheap, but it runs on every data mutation, and most users never
     * place a widget at all. `canPin` says whether one can be added from here.
     */
    @PluginMethod
    public void hasWidgets(PluginCall call) {
        Context context = getContext();
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int next = manager.getAppWidgetIds(
            new ComponentName(context, NextUpWidget.class)).length;
        int upcoming = manager.getAppWidgetIds(
            new ComponentName(context, UpcomingWidget.class)).length;

        JSObject result = new JSObject();
        result.put("placed", next + upcoming > 0);
        result.put("canPin", canPin(context));
        call.resolve(result);
    }
}
