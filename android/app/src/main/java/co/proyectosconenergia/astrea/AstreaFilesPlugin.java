package co.proyectosconenergia.astrea;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.io.OutputStream;
import java.util.Locale;
import java.util.UUID;

/** El usuario elige el documento en Android. El puente solo recibe bloques y un identificador temporal. */
@CapacitorPlugin(name = "AstreaFiles")
public class AstreaFilesPlugin extends Plugin {
    private static final int BLOCK_BYTES = 192 * 1024;
    // Capacitor serializa los métodos del plugin en su hilo de trabajo.
    private PluginCall pending;
    private String id;
    private Uri destination;
    private OutputStream output;
    private long expected;
    private long written;

    private static boolean supported(String name, String mime) {
        String file = name.toLowerCase(Locale.ROOT);
        return (file.endsWith(".docx") && mime.equals("application/vnd.openxmlformats-officedocument.wordprocessingml.document"))
            || (file.endsWith(".xlsx") && mime.equals("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))
            || (file.endsWith(".csv") && mime.equals("text/csv"))
            || (file.endsWith(".json") && mime.equals("application/json"))
            || (file.endsWith(".kml") && mime.equals("application/vnd.google-earth.kml+xml"));
    }

    @PluginMethod public void begin(PluginCall call) {
        if (pending != null || output != null) {
            call.reject("Ya se está guardando otro archivo.", "BUSY");
            return;
        }
        String name = call.getString("name", "").trim().replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_");
        String mime = call.getString("mime", "").split(";", 2)[0].trim().toLowerCase(Locale.ROOT);
        long size = call.getData().optLong("size", -1);
        if (!supported(name, mime) || size <= 0) {
            call.reject("El formato o el tamaño del archivo es incorrecto.", "INVALID_FILE");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(mime)
            .putExtra(Intent.EXTRA_TITLE, name);
        pending = call;
        expected = size;
        bridge.executeOnMainThread(() -> {
            try {
                startActivityForResult(call, intent, "onDestination");
            } catch (RuntimeException failure) {
                execute(() -> {
                    pending = null;
                    call.reject("Android no pudo abrir el selector de archivos.", "PICKER_UNAVAILABLE");
                });
            }
        });
    }

    @ActivityCallback private void onDestination(PluginCall call, ActivityResult result) {
        // Volver al mismo hilo de trabajo antes de abrir el proveedor de documentos.
        execute(() -> {
            if (pending == null) return;
            PluginCall request = pending;
            pending = null;
            if (call != request || result.getResultCode() != Activity.RESULT_OK) {
                request.reject("Se canceló el guardado.", "CANCELED");
                return;
            }
            Uri uri = result.getData() == null ? null : result.getData().getData();
            if (uri == null || !ContentResolver.SCHEME_CONTENT.equals(uri.getScheme())) {
                request.reject("Android no devolvió un destino válido.", "INVALID_DESTINATION");
                return;
            }
            try {
                output = getContext().getContentResolver().openOutputStream(uri, "w");
                if (output == null) throw new IOException();
                destination = uri;
                written = 0;
                id = UUID.randomUUID().toString();
                JSObject reply = new JSObject();
                reply.put("id", id);
                request.resolve(reply);
            } catch (IOException | RuntimeException failure) {
                discard();
                request.reject("No se pudo abrir el destino elegido.", "OPEN_FAILED");
            }
        });
    }

    private boolean matches(PluginCall call) {
        if (id != null && id.equals(call.getString("id"))) return true;
        call.reject("El guardado ya no está activo.", "INVALID_TRANSFER");
        return false;
    }

    @PluginMethod public void append(PluginCall call) {
        if (!matches(call)) return;
        String encoded = call.getString("base64", "");
        try {
            if (encoded.isEmpty() || encoded.length() > BLOCK_BYTES * 4 / 3
                    || !encoded.matches("[A-Za-z0-9+/]+={0,2}")) throw new IOException();
            byte[] bytes = Base64.decode(encoded, Base64.NO_WRAP);
            if (bytes.length == 0 || bytes.length > expected - written) throw new IOException();
            output.write(bytes);
            written += bytes.length;
            call.resolve();
        } catch (IOException | RuntimeException failure) {
            discard();
            call.reject("No se pudo escribir el archivo. Revise el espacio disponible.", "WRITE_FAILED");
        }
    }

    @PluginMethod public void finish(PluginCall call) {
        if (!matches(call)) return;
        try {
            if (written != expected) throw new IOException();
            output.flush();
            output.close();
            clear();
            call.resolve();
        } catch (IOException | RuntimeException failure) {
            discard();
            call.reject("El archivo no se guardó completo.", "FINISH_FAILED");
        }
    }

    @PluginMethod public void cancel(PluginCall call) {
        if (id != null && id.equals(call.getString("id"))) discard();
        call.resolve();
    }

    private void clear() {
        output = null;
        id = null;
        destination = null;
        written = expected = 0;
    }

    private void discard() {
        if (output != null) {
            try { output.close(); } catch (IOException | RuntimeException ignored) {}
        }
        // Algunos proveedores remotos no permiten eliminar un documento incompleto.
        if (destination != null) {
            try { DocumentsContract.deleteDocument(getContext().getContentResolver(), destination); }
            catch (IOException | RuntimeException ignored) {}
        }
        clear();
    }

    @Override protected void handleOnDestroy() {
        execute(() -> {
            pending = null;
            discard();
        });
    }
}
