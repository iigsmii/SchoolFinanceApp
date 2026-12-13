#!/usr/bin/env python3
"""Ensure RECORD_AUDIO and MODIFY_AUDIO_SETTINGS permissions exist for Android APK voice entry."""
from pathlib import Path

root = Path("android/app/src/main")
nl = chr(10)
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

manifest.write_text(content)
print("Android voice permissions (RECORD_AUDIO, MODIFY_AUDIO_SETTINGS) installed.")
