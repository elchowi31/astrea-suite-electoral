package co.proyectosconenergia.astrea;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AstreaMotionPlugin.class);
        registerPlugin(AstreaFilesPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
