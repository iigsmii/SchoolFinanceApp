import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("android_build", ROOT / "scripts" / "android-build.py")
android_build = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(android_build)


class AndroidReleaseTests(unittest.TestCase):
    def test_alerts_worker_template_imports_android_permission_types(self):
        with tempfile.TemporaryDirectory() as directory:
            temp_root = Path(directory)
            main = temp_root / "android" / "app" / "src" / "main"
            main.mkdir(parents=True)
            (main / "AndroidManifest.xml").write_text('<manifest><application android:label="test"></application></manifest>', encoding="utf-8")
            (temp_root / "android" / "app" / "build.gradle").write_text("dependencies {\n}\n", encoding="utf-8")
            java = main / "java" / "com" / "iigsmii" / "schoolfinance"
            java.mkdir(parents=True)
            (java / "MainActivity.java").write_text(
                "package com.iigsmii.schoolfinance;\nimport com.getcapacitor.BridgeActivity;\n"
                "public class MainActivity extends BridgeActivity {\n"
                "    @Override public void onCreate(android.os.Bundle savedInstanceState) {\n"
                "        super.onCreate(savedInstanceState);\n    }\n}\n",
                encoding="utf-8",
            )
            subprocess.run([sys.executable, str(ROOT / "scripts" / "install-native-alerts.py")], cwd=temp_root, check=True, capture_output=True, text=True)
            worker = (main / "java" / "com" / "iigsmii" / "schoolfinance" / "AlertsWorker.java").read_text(encoding="utf-8")
            plugin = (main / "java" / "com" / "iigsmii" / "schoolfinance" / "BackgroundAlertsPlugin.java").read_text(encoding="utf-8")
            self.assertIn("import android.Manifest;", worker)
            self.assertIn("import android.content.pm.PackageManager;", worker)
            self.assertIn("Manifest.permission.POST_NOTIFICATIONS", worker)
            self.assertIn("PackageManager.PERMISSION_GRANTED", worker)
            self.assertIn("import androidx.core.app.NotificationManagerCompat;", plugin)

    def test_version_code_preserves_semver_order_and_bounds(self):
        self.assertEqual(android_build.android_version_code("2.17.603"), 21_700_603)
        self.assertLess(android_build.android_version_code("2.99.99999"), android_build.android_version_code("3.0.0"))
        with self.assertRaises(SystemExit):
            android_build.android_version_code("2.100.0")
        with self.assertRaises(SystemExit):
            android_build.android_version_code("2.17.100000")

    def _resolve_in_temp(self, channel, version, latest_tag, ref_type="branch", ref_name="main"):
        with tempfile.TemporaryDirectory() as directory:
            temp_root = Path(directory)
            package_path = temp_root / "package.json"
            lock_path = temp_root / "package-lock.json"
            package_path.write_text(json.dumps({"version": version}), encoding="utf-8")
            lock_path.write_text(json.dumps({"version": version, "packages": {"": {"version": version}}}), encoding="utf-8")
            with patch.object(android_build, "ROOT", temp_root), patch.object(android_build, "PACKAGE_JSON", package_path), \
                 patch.object(android_build, "_latest_tag_version", return_value=latest_tag), \
                 patch.dict(os.environ, {"GITHUB_REF_TYPE": ref_type, "GITHUB_REF_NAME": ref_name, "INPUT_VERSION": "", "GITHUB_ENV": "", "GITHUB_OUTPUT": ""}):
                android_build.resolve_version(channel)
            return json.loads(package_path.read_text(encoding="utf-8")), json.loads(lock_path.read_text(encoding="utf-8"))

    def test_main_channel_advances_after_existing_release_tags(self):
        package, lock = self._resolve_in_temp("main", "2.17.0", (2, 17, 603))
        self.assertEqual(package["version"], "2.17.604")
        self.assertEqual(lock["packages"][""]["version"], "2.17.604")

    def test_main_channel_respects_newer_package_major(self):
        package, _ = self._resolve_in_temp("main", "3.0.0", (2, 17, 603))
        self.assertEqual(package["version"], "3.0.0")

    def test_old_or_duplicate_manual_release_is_rejected(self):
        with patch.object(android_build, "ROOT", ROOT), patch.object(android_build, "PACKAGE_JSON", ROOT / "package.json"), \
             patch.object(android_build, "_latest_tag_version", return_value=(2, 17, 603)), \
             patch.dict(os.environ, {"GITHUB_REF_TYPE": "branch", "GITHUB_REF_NAME": "main", "INPUT_VERSION": "2.17.603", "GITHUB_ENV": "", "GITHUB_OUTPUT": ""}):
            with self.assertRaises(SystemExit):
                android_build.resolve_version("release")

    def test_older_release_tag_is_rejected(self):
        with patch.object(android_build, "ROOT", ROOT), patch.object(android_build, "PACKAGE_JSON", ROOT / "package.json"), \
             patch.object(android_build, "_latest_tag_version", return_value=(2, 17, 603)), \
             patch.dict(os.environ, {"GITHUB_REF_TYPE": "tag", "GITHUB_REF_NAME": "v2.17.602", "INPUT_VERSION": "", "GITHUB_ENV": "", "GITHUB_OUTPUT": ""}):
            with self.assertRaises(SystemExit):
                android_build.resolve_version("release")


if __name__ == "__main__":
    unittest.main()
