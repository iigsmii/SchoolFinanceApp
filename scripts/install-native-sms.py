#!/usr/bin/env python3
"""Install the native direct-SMS Capacitor bridge after cap sync."""
from pathlib import Path

root = Path("android/app/src/main")
nl = chr(10)
manifest = root / "AndroidManifest.xml"
content = manifest.read_text()
if "android.permission.SEND_SMS" not in content:
    content = content.replace("<application", '    <uses-permission android:name="android.permission.SEND_SMS" />' + nl + '    <application', 1)
manifest.write_text(content)

java = root / "java/com/iigsmii/schoolfinance/NativeSmsPlugin.java"
java.parent.mkdir(parents=True, exist_ok=True)
java.write_text("""package com.iigsmii.schoolfinance;
import android.Manifest;
import android.app.Activity;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.telephony.SmsManager;
import com.getcapacitor.*;
import com.getcapacitor.annotation.*;
import java.util.ArrayList;
import java.util.UUID;

@CapacitorPlugin(name = "NativeSms", permissions = {
 @Permission(alias = "sms", strings = { Manifest.permission.SEND_SMS })
})
public class NativeSmsPlugin extends Plugin {
 @PluginMethod public void requestPermission(PluginCall call) {
  requestPermissionForAlias("sms", call, "permissionResult");
 }
 @PermissionCallback private void permissionResult(PluginCall call) {
  JSObject result = new JSObject();
  result.put("granted", getPermissionState("sms") == PermissionState.GRANTED);
  call.resolve(result);
 }
 @PluginMethod public void send(PluginCall call) {
  String phone = call.getString("phone", "");
  String message = call.getString("message", "");
  if (getContext().checkSelfPermission(Manifest.permission.SEND_SMS) != PackageManager.PERMISSION_GRANTED) {
   call.reject("مجوز ارسال پیامک صادر نشده است."); return;
  }
  if (phone.isEmpty() || message.isEmpty()) { call.reject("شماره یا متن پیام خالی است."); return; }

  Context context = getContext();
  BroadcastReceiver receiver = null;
  boolean receiverRegistered = false;
  try {
   SmsManager manager;
   if (android.os.Build.VERSION.SDK_INT >= 31) manager = context.getSystemService(SmsManager.class);
   else manager = SmsManager.getDefault();
   if (manager == null) { call.reject("سرویس پیامک اندروید در دسترس نیست."); return; }

   ArrayList<String> parts = manager.divideMessage(message);
   final int[] remaining = { Math.max(1, parts.size()) };
   final boolean[] completed = { false };
   String action = context.getPackageName() + ".NATIVE_SMS_SENT." + UUID.randomUUID().toString();
   IntentFilter filter = new IntentFilter(action);
   receiver = new BroadcastReceiver() {
    @Override public void onReceive(Context receiverContext, Intent intent) {
     if (completed[0]) return;
     int resultCode = getResultCode();
     if (resultCode != Activity.RESULT_OK) {
      completed[0] = true;
      try { receiverContext.unregisterReceiver(this); } catch (Exception ignored) { }
      call.setKeepAlive(false);
      call.reject("ارسال پیامک توسط شبکه تأیید نشد (کد " + resultCode + ").");
      return;
     }
     remaining[0]--;
     if (remaining[0] == 0) {
      completed[0] = true;
      try { receiverContext.unregisterReceiver(this); } catch (Exception ignored) { }
      call.setKeepAlive(false);
      JSObject result = new JSObject();
      result.put("accepted", true);
      result.put("status", "sent");
      call.resolve(result);
     }
    }
   };
   if (android.os.Build.VERSION.SDK_INT >= 33) context.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED);
   else context.registerReceiver(receiver, filter);
   receiverRegistered = true;
   call.setKeepAlive(true);

   ArrayList<PendingIntent> sentIntents = new ArrayList<>();
   int requestBase = (int) (System.nanoTime() & 0x7fffffff);
   for (int i = 0; i < remaining[0]; i++) {
    Intent sent = new Intent(action).setPackage(context.getPackageName()).putExtra("part", i);
    sentIntents.add(PendingIntent.getBroadcast(context, requestBase + i, sent,
      PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
   }
   if (parts.size() > 1) manager.sendMultipartTextMessage(phone, null, parts, sentIntents, null);
   else manager.sendTextMessage(phone, null, message, sentIntents.get(0), null);
  } catch (Exception e) {
   if (receiverRegistered && receiver != null) {
    try { context.unregisterReceiver(receiver); } catch (Exception ignored) { }
   }
   call.setKeepAlive(false);
   call.reject("ارسال توسط سیستم اندروید انجام نشد: " + e.getMessage(), e);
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
print("Native SMS plugin and SEND_SMS permission installed (sentIntent result awaited).")
