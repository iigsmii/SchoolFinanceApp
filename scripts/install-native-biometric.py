#!/usr/bin/env python3
"""Install the native Android BiometricPrompt Capacitor bridge after cap sync.

Adds USE_BIOMETRIC permission, androidx.biometric dependency, NativeBiometricPlugin.java,
and registers NativeBiometricPlugin inside MainActivity.java.
"""
from pathlib import Path

root = Path("android/app/src/main")
nl = chr(10)

# 1. AndroidManifest.xml permission
manifest = root / "AndroidManifest.xml"
content = manifest.read_text()
for perm in (
    "android.permission.USE_BIOMETRIC",
    "android.permission.USE_FINGERPRINT",
):
    if perm not in content:
        content = content.replace(
            "<application",
            f'    <uses-permission android:name="{perm}" />' + nl + "    <application",
            1,
        )
manifest.write_text(content)

# 2. androidx.biometric dependency
gradle = Path("android/app/build.gradle")
if not gradle.exists():
    raise SystemExit("android/app/build.gradle not found")
g = gradle.read_text()
if "androidx.biometric:biometric" not in g:
    if "dependencies {" not in g:
        raise SystemExit("dependencies block not found in android/app/build.gradle")
    g = g.replace("dependencies {", "dependencies {" + nl + '    implementation "androidx.biometric:biometric:1.1.0"', 1)
    gradle.write_text(g)

# 3. NativeBiometricPlugin.java
pkg = root / "java/com/iigsmii/schoolfinance"
pkg.mkdir(parents=True, exist_ok=True)

(pkg / "NativeBiometricPlugin.java").write_text("""package com.iigsmii.schoolfinance;

import androidx.annotation.NonNull;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.concurrent.Executor;

@CapacitorPlugin(name = "NativeBiometric")
public class NativeBiometricPlugin extends Plugin {

    private static final int ALLOWED =
        BiometricManager.Authenticators.BIOMETRIC_STRONG |
        BiometricManager.Authenticators.BIOMETRIC_WEAK;

    @PluginMethod
    public void isAvailable(PluginCall call) {
        BiometricManager manager = BiometricManager.from(getContext());
        int status = manager.canAuthenticate(ALLOWED);
        JSObject res = new JSObject();
        res.put("available", status == BiometricManager.BIOMETRIC_SUCCESS);
        res.put("status", status);
        call.resolve(res);
    }

    @PluginMethod
    public void authenticate(PluginCall call) {
        final String title = call.getString("title", "ورود با اثر انگشت");
        final String subtitle = call.getString("subtitle", "");
        final String description = call.getString("description", "");
        final String negative = call.getString("negativeButtonText", "انصراف");

        getActivity().runOnUiThread(() -> {
            BiometricManager manager = BiometricManager.from(getContext());
            if (manager.canAuthenticate(ALLOWED) != BiometricManager.BIOMETRIC_SUCCESS) {
                call.reject("سنسور اثر انگشت روی این دستگاه فعال یا تنظیم نشده است.");
                return;
            }
            Executor executor = ContextCompat.getMainExecutor(getContext());
            BiometricPrompt prompt = new BiometricPrompt(
                getActivity(),
                executor,
                new BiometricPrompt.AuthenticationCallback() {
                    @Override
                    public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult result) {
                        JSObject out = new JSObject();
                        out.put("authenticated", true);
                        call.resolve(out);
                    }

                    @Override
                    public void onAuthenticationError(int errorCode, @NonNull CharSequence errString) {
                        call.reject(errString != null ? errString.toString() : "تأیید اثر انگشت لغو شد.");
                    }

                    @Override
                    public void onAuthenticationFailed() {
                        // BiometricPrompt lets user retry automatically until locked or cancelled.
                    }
                }
            );

            BiometricPrompt.PromptInfo.Builder info = new BiometricPrompt.PromptInfo.Builder()
                .setTitle(title)
                .setNegativeButtonText(negative)
                .setAllowedAuthenticators(ALLOWED);
            if (subtitle != null && !subtitle.isEmpty()) info.setSubtitle(subtitle);
            if (description != null && !description.isEmpty()) info.setDescription(description);

            prompt.authenticate(info.build());
        });
    }
}
""")

# 4. Register plugin in MainActivity.java
activities = list(root.glob("java/**/MainActivity.java"))
if not activities:
    raise SystemExit("MainActivity.java not found; run install-native-sms.py first")
activity = activities[0]
source = activity.read_text()
if "NativeBiometricPlugin" not in source:
    source = source.replace(
        "import com.getcapacitor.BridgeActivity;",
        "import com.getcapacitor.BridgeActivity;" + nl + "import com.iigsmii.schoolfinance.NativeBiometricPlugin;",
        1,
    )
    source = source.replace(
        "super.onCreate(savedInstanceState);",
        "registerPlugin(NativeBiometricPlugin.class);" + nl + "        super.onCreate(savedInstanceState);",
        1,
    )
    activity.write_text(source)

print("Native biometric plugin and Android permissions installed.")
