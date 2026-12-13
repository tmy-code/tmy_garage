package com.tmycode.tmy_garage;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // In-app updater (ADR 0012): a plugin of our own, so it is registered by hand, before the bridge starts.
        registerPlugin(com.tmycode.updater.AppUpdaterPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
