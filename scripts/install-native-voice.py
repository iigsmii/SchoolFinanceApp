#!/usr/bin/env python3
"""Install native Android voice permissions, SafeVoiceWebChromeClient (fixes
Capacitor 6 BridgeWebChromeClient IllegalStateException on PermissionRequest),
and NativeVoicePlugin after cap sync.

Run after scripts/install-native-sms.py, install-native-update.py, and install-native-alerts.py."""
from pathlib import Path

root = Path("android/app/src/main")
nl = chr(10)

# 1. AndroidManifest.xml permissions + speech recognition query
manifest = root / "AndroidManifest.xml"
content = manifest.read_text()

for perm in (
    "android.permission.RECORD_AUDIO",
    "android.permission.MODIFY_AUDIO_SETTINGS",
):
    if perm not in content:
        content = content.replace(
            "<application",
            f'    <uses-permission android:name="{perm}" />' + nl + "    <application",
            1,
        )

if "android.speech.action.RECOGNIZE_SPEECH" not in content:
    speech_query = (
        "    <queries>"
        + nl
        + "        <intent>"
        + nl
        + '            <action android:name="android.speech.action.RECOGNIZE_SPEECH" />'
        + nl
        + "        </intent>"
        + nl
        + "    </queries>"
    )
    if "<queries>" in content:
        content = content.replace(
            "<queries>",
            "<queries>"
            + nl
            + "        <intent>"
            + nl
            + '            <action android:name="android.speech.action.RECOGNIZE_SPEECH" />'
            + nl
            + "        </intent>",
            1,
        )
    else:
        content = content.replace("<application", speech_query + nl + "    <application", 1)

manifest.write_text(content)

pkg = root / "java/com/iigsmii/schoolfinance"
pkg.mkdir(parents=True, exist_ok=True)

# 2. SafeVoiceWebChromeClient: prevents "Either grant() or deny() has been already called."
(pkg / "SafeVoiceWebChromeClient.java").write_text("""package com.iigsmii.schoolfinance;

import android.Manifest;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.webkit.PermissionRequest;
import androidx.core.content.ContextCompat;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebChromeClient;
import java.util.concurrent.atomic.AtomicBoolean;

public class SafeVoiceWebChromeClient extends BridgeWebChromeClient {
    private final Bridge bridge;

    public SafeVoiceWebChromeClient(Bridge bridge) {
        super(bridge);
        this.bridge = bridge;
    }

    @Override
    public void onPermissionRequest(final PermissionRequest request) {
        if (request == null) return;
        final String[] resources = request.getResources();
        boolean needsAudio = false;
        boolean needsVideo = false;
        if (resources != null) {
            for (String res : resources) {
                if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)) needsAudio = true;
                if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(res)) needsVideo = true;
            }
        }

        boolean hasAudio = !needsAudio || ContextCompat.checkSelfPermission(
            bridge.getContext(), Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED;
        boolean hasCamera = !needsVideo || ContextCompat.checkSelfPermission(
            bridge.getContext(), Manifest.permission.CAMERA
        ) == PackageManager.PERMISSION_GRANTED;

        // If runtime permissions are already granted, grant synchronously without launching Capacitor's async activity-result race.
        if ((needsAudio || needsVideo) && hasAudio && hasCamera && resources != null) {
            try {
                request.grant(resources);
            } catch (IllegalStateException ignored) {
                // Request was already settled by WebView.
            }
            return;
        }

        // Guard against double grant()/deny() calls from Chromium or Capacitor permission callback.
        final AtomicBoolean settled = new AtomicBoolean(false);
        PermissionRequest guardedRequest = new PermissionRequest() {
            @Override
            public Uri getOrigin() {
                return request.getOrigin();
            }

            @Override
            public String[] getResources() {
                return request.getResources();
            }

            @Override
            public void grant(String[] grantedResources) {
                if (settled.compareAndSet(false, true)) {
                    try {
                        request.grant(grantedResources);
                    } catch (IllegalStateException ignored) {
                    }
                }
            }

            @Override
            public void deny() {
                if (settled.compareAndSet(false, true)) {
                    try {
                        request.deny();
                    } catch (IllegalStateException ignored) {
                    }
                }
            }
        };

        super.onPermissionRequest(guardedRequest);
    }
}
""")

# 3. NativeVoicePlugin: clean runtime RECORD_AUDIO permission prompt + Android RecognizerIntent fa-IR
(pkg / "NativeVoicePlugin.java").write_text("""package com.iigsmii.schoolfinance;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.speech.RecognizerIntent;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;

@CapacitorPlugin(
    name = "NativeVoice",
    permissions = {
        @Permission(alias = "audio", strings = { Manifest.permission.RECORD_AUDIO })
    }
)
public class NativeVoicePlugin extends Plugin {

    @PluginMethod
    public void requestPermission(PluginCall call) {
        if (getPermissionState("audio") == PermissionState.GRANTED) {
            JSObject result = new JSObject();
            result.put("granted", true);
            call.resolve(result);
            return;
        }
        requestPermissionForAlias("audio", call, "audioPermissionResult");
    }

    @PermissionCallback
    private void audioPermissionResult(PluginCall call) {
        if (call == null) return;
        JSObject result = new JSObject();
        result.put("granted", getPermissionState("audio") == PermissionState.GRANTED);
        call.resolve(result);
    }

    @PluginMethod
    public void listenPersian(PluginCall call) {
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "fa-IR");
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, "fa-IR");
        intent.putExtra(RecognizerIntent.EXTRA_PROMPT, "مبلغ، نام، تاریخ و کد پیگیری را بیان کنید...");
        intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 5000L);
        intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 4500L);
        intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS, 15000L);
        try {
            startActivityForResult(call, intent, "speechResult");
        } catch (ActivityNotFoundException e) {
            call.reject("سرویس تشخیص گفتار فارسی روی این گوشی در دسترس نیست.", "SPEECH_UNAVAILABLE");
        } catch (Exception e) {
            call.reject("خطا در اجرای میکروفون اندروید: " + e.getMessage(), e);
        }
    }

    @ActivityCallback
    private void speechResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() == Activity.RESULT_CANCELED) {
            JSObject res = new JSObject();
            res.put("cancelled", true);
            res.put("text", "");
            call.resolve(res);
            return;
        }
        if (result.getResultCode() == Activity.RESULT_OK && result.getData() != null) {
            ArrayList<String> matches = result.getData().getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
            String spoken = (matches != null && !matches.isEmpty()) ? matches.get(0) : "";
            JSObject res = new JSObject();
            res.put("cancelled", false);
            res.put("text", spoken != null ? spoken : "");
            call.resolve(res);
            return;
        }
        call.reject("صدایی دریافت نشد یا تشخیص گفتار ناموفق بود.");
    }
}
""")

# 4. Patch MainActivity.java to register NativeVoicePlugin and install SafeVoiceWebChromeClient
activities = list(root.glob("java/**/MainActivity.java"))
if not activities:
    raise SystemExit("MainActivity.java not found; run install-native-sms.py first")
activity = activities[0]
source = activity.read_text()

if "NativeVoicePlugin" not in source:
    source = source.replace(
        "import com.getcapacitor.BridgeActivity;",
        "import com.getcapacitor.BridgeActivity;"
        + nl
        + "import com.iigsmii.schoolfinance.NativeVoicePlugin;"
        + nl
        + "import com.iigsmii.schoolfinance.SafeVoiceWebChromeClient;",
        1,
    )
    if "super.onCreate(savedInstanceState);" not in source:
        raise SystemExit("MainActivity.onCreate not found; run install-native-sms.py first")
    source = source.replace(
        "super.onCreate(savedInstanceState);",
        "registerPlugin(NativeVoicePlugin.class);"
        + nl
        + "        super.onCreate(savedInstanceState);"
        + nl
        + "        installSafeVoiceChromeClient();",
        1,
    )

if "private void installSafeVoiceChromeClient()" not in source:
    helper_methods = (
        nl
        + "    private boolean safeVoiceChromeClientInstalled = false;"
        + nl
        + nl
        + "    @Override"
        + nl
        + "    public void onStart() {"
        + nl
        + "        super.onStart();"
        + nl
        + "        installSafeVoiceChromeClient();"
        + nl
        + "    }"
        + nl
        + nl
        + "    private void installSafeVoiceChromeClient() {"
        + nl
        + "        if (safeVoiceChromeClientInstalled) return;"
        + nl
        + "        if (getBridge() != null && getBridge().getWebView() != null) {"
        + nl
        + "            getBridge().getWebView().setWebChromeClient(new SafeVoiceWebChromeClient(getBridge()));"
        + nl
        + "            safeVoiceChromeClientInstalled = true;"
        + nl
        + "        }"
        + nl
        + "    }"
        + nl
    )
    last_brace = source.rfind("}")
    if last_brace == -1:
        raise SystemExit("Unexpected MainActivity.java structure")
    source = source[:last_brace] + helper_methods + "}" + nl

activity.write_text(source)
print("Native voice plugin, SafeVoiceWebChromeClient, and Android audio permissions installed.")
