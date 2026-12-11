package id.sinyallock.rfmanager;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(RadioMonitorPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
