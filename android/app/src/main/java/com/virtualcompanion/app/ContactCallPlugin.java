package com.virtualcompanion.app;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.provider.ContactsContract;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "ContactCall")
public class ContactCallPlugin extends Plugin {

    private boolean has(String permission) {
        return ContextCompat.checkSelfPermission(getContext(), permission) == PackageManager.PERMISSION_GRANTED;
    }

    private void askFor(String... permissions) {
        if (getActivity() != null) {
            ActivityCompat.requestPermissions(getActivity(), permissions, 7101);
        }
    }

    private String findNumber(String query) {
        Cursor c = null;
        try {
            c = getContext().getContentResolver().query(
                ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                new String[] { ContactsContract.CommonDataKinds.Phone.NUMBER },
                ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " LIKE ?",
                new String[] { "%" + query.trim() + "%" },
                ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " ASC"
            );
            if (c != null && c.moveToFirst()) {
                return c.getString(0);
            }
        } catch (Exception ignored) {
        } finally {
            if (c != null) c.close();
        }
        return null;
    }

    @PluginMethod
    public void lookupContact(PluginCall call) {
        String name = call.getString("name", "").trim();
        if (name.isEmpty()) {
            call.reject("Naam batayein");
            return;
        }
        if (!has(Manifest.permission.READ_CONTACTS)) {
            askFor(Manifest.permission.READ_CONTACTS);
            call.reject("Contacts permission ka popup aaya hai. Allow dabakar dobara bolein.");
            return;
        }
        String number = findNumber(name);
        JSObject ret = new JSObject();
        ret.put("found", number != null);
        if (number != null) ret.put("number", number);
        call.resolve(ret);
    }

    @PluginMethod
    public void callContact(PluginCall call) {
        String name = call.getString("name", "").trim();
        String number = call.getString("number", "").trim();

        boolean needContacts = number.isEmpty();
        boolean missingCall = !has(Manifest.permission.CALL_PHONE);
        boolean missingContacts = needContacts && !has(Manifest.permission.READ_CONTACTS);
        if (missingCall || missingContacts) {
            if (missingCall && missingContacts) {
                askFor(Manifest.permission.CALL_PHONE, Manifest.permission.READ_CONTACTS);
            } else if (missingCall) {
                askFor(Manifest.permission.CALL_PHONE);
            } else {
                askFor(Manifest.permission.READ_CONTACTS);
            }
            call.reject("Call/Contacts permission ka popup aaya hai. Allow dabakar dobara bolein.");
            return;
        }

        String target = number;
        if (target.isEmpty()) {
            target = findNumber(name);
            if (target == null) {
                call.reject("Contact '" + name + "' nahi mila. Naam dobara bolein ya number batayein.");
                return;
            }
        }

        try {
            Intent intent = new Intent(Intent.ACTION_CALL, Uri.parse("tel:" + Uri.encode(target)));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            JSObject ret = new JSObject();
            ret.put("success", true);
            ret.put("name", name);
            ret.put("number", target);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Call nahi lag saka: " + e.getMessage());
        }
    }
}
