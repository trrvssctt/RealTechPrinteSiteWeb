package com.realtech.patron;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Informations sur l'application native, lues par le site (/patron).
 * pushReady : Firebase est configuré (google-services.json présent à la compilation).
 * Sans lui, l'enregistrement des notifications ferait planter l'application.
 */
@CapacitorPlugin(name = "PatronConfig")
public class PatronConfigPlugin extends Plugin {
    @PluginMethod
    public void info(PluginCall call) {
        int id = getContext().getResources().getIdentifier("google_app_id", "string", getContext().getPackageName());
        JSObject ret = new JSObject();
        ret.put("pushReady", id != 0);
        call.resolve(ret);
    }
}
