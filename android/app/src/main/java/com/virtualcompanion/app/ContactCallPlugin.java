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

    // ---- Name matching that works for Hindi (Devanagari) and English spellings ----

    private static String devanagariToSkeleton(char c) {
        switch (c) {
            case '\u0915': case '\u0916': case '\u0958': return "k";
            case '\u0917': case '\u0918': case '\u095A': return "g";
            case '\u091A': case '\u091B': return "k";
            case '\u091C': case '\u091D': case '\u095B': return "j";
            case '\u091F': case '\u0920': case '\u0924': case '\u0925': return "t";
            case '\u0921': case '\u0922': case '\u0926': case '\u0927': case '\u095C': case '\u095D': return "d";
            case '\u0923': case '\u0928': return "n";
            case '\u092A': case '\u092B': case '\u095E': return "p";
            case '\u092C': case '\u092D': return "b";
            case '\u092E': return "m";
            case '\u0930': return "r";
            case '\u0932': case '\u0933': return "l";
            case '\u0935': return "v";
            case '\u0936': case '\u0937': case '\u0938': return "s";
            default: return "";
        }
    }

    // Consonant skeleton: "Dhruvin" and "ध्रुविन" both become "drvn"
    static String skeleton(String input) {
        if (input == null) return "";
        String s = input.toLowerCase().replace("ph", "p").replace("sh", "s").replace("ch", "k")
            .replace("kh", "k").replace("gh", "g").replace("th", "t").replace("dh", "d")
            .replace("bh", "b").replace("jh", "j");
        StringBuilder out = new StringBuilder();
        char last = 0;
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            String m;
            if (c >= '\u0900' && c <= '\u097F') {
                m = devanagariToSkeleton(c);
            } else if (c >= 'a' && c <= 'z') {
                switch (c) {
                    case 'a': case 'e': case 'i': case 'o': case 'u': case 'y': case 'h': m = ""; break;
                    case 'c': case 'q': m = "k"; break;
                    case 'w': m = "v"; break;
                    case 'z': m = "j"; break;
                    case 'f': m = "p"; break;
                    case 'x': m = "ks"; break;
                    default: m = String.valueOf(c);
                }
            } else if (c >= '0' && c <= '9') {
                m = String.valueOf(c);
            } else {
                m = "";
            }
            for (int j = 0; j < m.length(); j++) {
                char mc = m.charAt(j);
                if (mc != last) out.append(mc);
                last = mc;
            }
        }
        return out.toString();
    }

    private static int distance(String a, String b) {
        int[] prev = new int[b.length() + 1];
        int[] cur = new int[b.length() + 1];
        for (int j = 0; j <= b.length(); j++) prev[j] = j;
        for (int i = 1; i <= a.length(); i++) {
            cur[0] = i;
            for (int j = 1; j <= b.length(); j++) {
                int cost = a.charAt(i - 1) == b.charAt(j - 1) ? 0 : 1;
                cur[j] = Math.min(Math.min(cur[j - 1] + 1, prev[j] + 1), prev[j - 1] + cost);
            }
            int[] t = prev; prev = cur; cur = t;
        }
        return prev[b.length()];
    }

    private static int score(String contactName, String query) {
        String cn = contactName == null ? "" : contactName.trim().toLowerCase();
        String q = query.trim().toLowerCase();
        if (cn.isEmpty() || q.isEmpty()) return 0;
        if (cn.equals(q)) return 120;
        if (cn.contains(q)) return 100;
        String qs = skeleton(q);
        String cs = skeleton(cn);
        if (qs.length() < 2 || cs.isEmpty()) return 0;
        if (cs.equals(qs)) return 95;
        int best = 0;
        for (String word : cn.split("[\\s._-]+")) {
            String ws = skeleton(word);
            if (ws.isEmpty()) continue;
            if (ws.equals(qs)) best = Math.max(best, 90);
            else if (ws.startsWith(qs) || qs.startsWith(ws)) {
                if (Math.min(ws.length(), qs.length()) >= 3) best = Math.max(best, 72);
            } else if (qs.length() >= 3 && distance(ws, qs) <= 1) best = Math.max(best, 65);
        }
        if (cs.contains(qs) && qs.length() >= 3) best = Math.max(best, 70);
        return best;
    }

    private String bestMatch(Uri uri, String nameCol, String valueCol, String query) {
        Cursor c = null;
        String bestValue = null;
        int bestScore = 0;
        try {
            c = getContext().getContentResolver().query(uri, new String[] { nameCol, valueCol }, null, null, null);
            if (c != null) {
                while (c.moveToNext()) {
                    int sc = score(c.getString(0), query);
                    if (sc > bestScore) {
                        bestScore = sc;
                        bestValue = c.getString(1);
                    }
                }
            }
        } catch (Exception ignored) {
        } finally {
            if (c != null) c.close();
        }
        return bestScore >= 60 ? bestValue : null;
    }

    private String findNumber(String query) {
        return bestMatch(
            ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
            ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
            ContactsContract.CommonDataKinds.Phone.NUMBER,
            query);
    }

    private String findEmail(String query) {
        return bestMatch(
            ContactsContract.CommonDataKinds.Email.CONTENT_URI,
            ContactsContract.CommonDataKinds.Email.DISPLAY_NAME,
            ContactsContract.CommonDataKinds.Email.ADDRESS,
            query);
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
    public void lookupEmail(PluginCall call) {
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
        String email = findEmail(name);
        JSObject ret = new JSObject();
        ret.put("found", email != null);
        if (email != null) ret.put("email", email);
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
