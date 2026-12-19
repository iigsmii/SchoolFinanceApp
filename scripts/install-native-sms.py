#!/usr/bin/env python3
"""Install the native SMS-composer Capacitor bridge after cap sync.

The app no longer sends SMS itself (no SEND_SMS permission): it opens the phone's own messaging app with the
recipients and text filled in, and the person presses send there. This keeps the APK free of the SMS-sending
permission that Google Play Protect treats as high risk."""
from pathlib import Path

root = Path("android/app/src/main")
nl = chr(10)
manifest = root / "AndroidManifest.xml"
content = manifest.read_text()
# Never request SEND_SMS: remove it if a previous project state still declares it.
content = "".join(line for line in content.splitlines(True) if "android.permission.SEND_SMS" not in line)
manifest.write_text(content)

java = root / "java/com/iigsmii/schoolfinance/NativeSmsPlugin.java"
java.parent.mkdir(parents=True, exist_ok=True)
java.write_text("""package com.iigsmii.schoolfinance;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import com.getcapacitor.*;
import com.getcapacitor.annotation.*;
import java.util.ArrayList;

@CapacitorPlugin(name = "NativeSms")
public class NativeSmsPlugin extends Plugin {
 // No permission is needed any more; kept so older web code that asks for it keeps working.
 @PluginMethod public void requestPermission(PluginCall call) {
  JSObject result = new JSObject();
  result.put("granted", true);
  call.resolve(result);
 }

 /** Opens the phone's messaging app with every recipient (one group message) and the text prefilled. */
 @PluginMethod public void compose(PluginCall call) {
  String message = call.getString("message", "");
  JSArray raw = call.getArray("phones");
  ArrayList<String> phones = new ArrayList<>();
  try {
   for (int i = 0; raw != null && i < raw.length(); i++) {
    String digits = raw.getString(i).replaceAll("[^0-9+]", "");
    if (!digits.isEmpty() && !phones.contains(digits)) phones.add(digits);
   }
  } catch (Exception e) { call.reject("فهرست شماره‌ها نامعتبر است."); return; }
  if (phones.isEmpty()) { call.reject("شماره‌ای برای ارسال انتخاب نشده است."); return; }
  if (message.trim().isEmpty()) { call.reject("متن پیام خالی است."); return; }

  Intent intent = new Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + android.text.TextUtils.join(";", phones)));
  intent.putExtra("sms_body", message);
  intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
  try {
   getContext().startActivity(intent);
   JSObject result = new JSObject();
   result.put("opened", true);
   result.put("recipients", phones.size());
   call.resolve(result);
  } catch (ActivityNotFoundException e) {
   call.reject("برنامه پیامک روی این گوشی پیدا نشد.");
  } catch (Exception e) {
   call.reject("باز کردن برنامه پیامک انجام نشد: " + e.getMessage(), e);
  }
 }
}
""")

activities = list(root.glob("java/**/MainActivity.java"))
if not activities:
    raise SystemExit("MainActivity.java not found after Capacitor sync")
activity = activities[0]
source = activity.read_text()
if "NativeSmsPlugin" not in source:
    source = source.replace(
        "import com.getcapacitor.BridgeActivity;",
        "import com.getcapacitor.BridgeActivity;" + nl + "import com.iigsmii.schoolfinance.NativeSmsPlugin;",
    )
    class_line = "public class MainActivity extends BridgeActivity {"
    registration = class_line + nl + "    @Override" + nl + "    public void onCreate(android.os.Bundle savedInstanceState) {" + nl + "        registerPlugin(NativeSmsPlugin.class);" + nl + "        super.onCreate(savedInstanceState);" + nl + "    }"
    if class_line not in source:
        raise SystemExit("Could not find MainActivity class declaration")
    source = source.replace(class_line, registration, 1)
activity.write_text(source)
print("Native SMS composer plugin installed (no SEND_SMS permission).")
