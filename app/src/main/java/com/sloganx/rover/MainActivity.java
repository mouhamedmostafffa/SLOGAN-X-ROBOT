package com.sloganx.rover;

import android.Manifest;
import android.app.Activity;
import android.bluetooth.*;
import android.content.Intent;
import android.os.*;
import android.view.View;
import android.webkit.*;
import java.io.OutputStream;
import java.util.UUID;
import java.util.concurrent.*;
import org.json.*;

public class MainActivity extends Activity {
    private static final UUID SPP = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private WebView web;
    private BluetoothAdapter bt;
    private volatile BluetoothSocket socket;
    private volatile OutputStream out;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().addFlags(128);
        bt = BluetoothAdapter.getDefaultAdapter();
        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.addJavascriptInterface(new Bridge(), "Android");
        setContentView(web);
        web.loadUrl("file:///android_asset/index.html");
    }
    @Override public void onWindowFocusChanged(boolean f) {
        super.onWindowFocusChanged(f);
        if (f) getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN
            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
    }
    private void js(final String code) { runOnUiThread(() -> web.evaluateJavascript(code, null)); }
    private boolean allowed() {
        return Build.VERSION.SDK_INT < 31 || checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == 0;
    }
    @Override public void onRequestPermissionsResult(int c, String[] p, int[] r) {
        js("window.onPermission(" + allowed() + ")");
    }
    @Override protected void onActivityResult(int c, int r, Intent d) {
        js("window.onBluetoothState(" + (r == RESULT_OK) + ")");
    }
    private void close() {
        try { if (socket != null) socket.close(); } catch (Exception ignored) {}
        socket = null; out = null;
    }
    private void write(String s) {
        if (out == null) return;
        try { out.write(s.getBytes("US-ASCII")); }
        catch (Exception e) { close(); js("window.onDisconnected()"); }
    }
    @Override protected void onPause() { super.onPause(); io.execute(() -> write("Sv")); }
    @Override protected void onDestroy() { close(); super.onDestroy(); }
    @Override public void onBackPressed() {
        web.evaluateJavascript("window.handleBack()", v -> { if (!"true".equals(v)) finish(); });
    }

    class Bridge {
        @JavascriptInterface public boolean hasBluetooth() { return bt != null; }
        @JavascriptInterface public boolean hasPermission() { return allowed(); }
        @JavascriptInterface public void requestPermission() {
            if (Build.VERSION.SDK_INT >= 31) requestPermissions(new String[]{Manifest.permission.BLUETOOTH_CONNECT}, 1);
        }
        @JavascriptInterface public boolean isEnabled() { return bt.isEnabled(); }
        @JavascriptInterface public void enableBluetooth() {
            startActivityForResult(new Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE), 2);
        }
        @JavascriptInterface public String getDevices() {
            JSONArray a = new JSONArray();
            try {
                for (BluetoothDevice d : bt.getBondedDevices())
                    a.put(new JSONObject().put("name", String.valueOf(d.getName())).put("address", d.getAddress()));
            } catch (Exception ignored) {}
            return a.toString();
        }
        @JavascriptInterface public void connect(String address) {
            io.execute(() -> {
                close();
                try {
                    BluetoothDevice d = bt.getRemoteDevice(address);
                    socket = d.createRfcommSocketToServiceRecord(SPP);
                    socket.connect();
                    out = socket.getOutputStream();
                    js("window.onConnected(" + JSONObject.quote(String.valueOf(d.getName())) + ")");
                } catch (Exception e) { close(); js("window.onConnectFailed()"); }
            });
        }
        @JavascriptInterface public void disconnect() { io.execute(() -> close()); }
        @JavascriptInterface public void send(String s) { io.execute(() -> write(s)); }
        @JavascriptInterface public boolean isConnected() { return out != null; }
        @JavascriptInterface public void haptic(int ms) {
            ((Vibrator) getSystemService(VIBRATOR_SERVICE)).vibrate(VibrationEffect.createOneShot(ms, -1));
        }
        @JavascriptInterface public void exitApp() { finish(); }
    }
}
