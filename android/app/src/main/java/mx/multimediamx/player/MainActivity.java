/*
 * MultimediaMX — Copyright (C) 2026 Santiago Miguel — GPL-3.0-or-later
 */
package mx.multimediamx.player;

import android.os.Bundle;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(MediaLibraryPlugin.class);
        super.onCreate(savedInstanceState);
    }

    @Override
    public void onResume() {
        super.onResume();
        // En algunos TV Box el WebView no recibe el foco al abrir la app y las flechas del control no llegan a la página
        try {
            WebView wv = getBridge() != null ? getBridge().getWebView() : null;
            if (wv != null) {
                wv.setFocusable(true);
                wv.setFocusableInTouchMode(true);
                if (!wv.hasFocus()) wv.requestFocus();
            }
        } catch (Exception ignored) { }
    }
}
