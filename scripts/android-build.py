#!/usr/bin/env python3
"""Shared, deterministic preparation for every SchoolFinanceApp Android APK pipeline."""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parent.parent
PACKAGE_JSON = ROOT / "package.json"
VERSION_PATTERN = re.compile(r"^(\d+)\.(\d+)\.(\d+)$")


def android_version_code(version: str) -> int:
    match = VERSION_PATTERN.fullmatch(version)
    if not match:
        raise SystemExit(f"Android app version must be stable numeric MAJOR.MINOR.PATCH; got {version!r}")
    major, minor, patch = map(int, match.groups())
    # Shared sortable encoding: 2.17.603 -> 21700603. Fixed-width components preserve
    # SemVer order (including across major/minor boundaries) within Android's signed int.
    if major < 1 or minor > 99 or patch > 99999:
        raise SystemExit(f"Version components are outside the supported Android versionCode range: {version}")
    code = major * 10_000_000 + minor * 100_000 + patch
    if code > 2_147_483_647:
        raise SystemExit(f"Computed Android versionCode exceeds the platform limit: {code}")
    return code


def _version_tuple(version: str) -> tuple[int, int, int]:
    match = VERSION_PATTERN.fullmatch(version)
    if not match:
        raise SystemExit(f"App version must be stable numeric MAJOR.MINOR.PATCH; got {version!r}")
    return tuple(map(int, match.groups()))


def _latest_tag_version() -> tuple[int, int, int] | None:
    result = subprocess.run(["git", "tag", "--list", "v*"], cwd=ROOT, check=True, capture_output=True, text=True)
    versions = []
    for tag in result.stdout.splitlines():
        value = tag[1:] if tag.startswith("v") else tag
        if VERSION_PATTERN.fullmatch(value):
            versions.append(_version_tuple(value))
    return max(versions) if versions else None


def _next_patch(version: tuple[int, int, int]) -> tuple[int, int, int]:
    major, minor, patch = version
    if patch < 99999:
        return major, minor, patch + 1
    if minor < 99:
        return major, minor + 1, 0
    if major < 214:
        return major + 1, 0, 0
    raise SystemExit("Cannot allocate another monotonic Android version within the platform versionCode limit.")


def resolve_version(channel: str) -> None:
    package = json.loads(PACKAGE_JSON.read_text(encoding="utf-8"))
    if channel == "main":
        current = _version_tuple(str(package.get("version", "")))
        latest_tag = _latest_tag_version()
        selected = max(current, _next_patch(latest_tag)) if latest_tag else current
        version = ".".join(map(str, selected))
    else:
        ref_type = os.environ.get("GITHUB_REF_TYPE", "")
        ref_name = os.environ.get("GITHUB_REF_NAME", "")
        if ref_type == "tag" and ref_name:
            version = ref_name[1:] if ref_name.startswith("v") else ref_name
            selected = _version_tuple(version)
            latest_tag = _latest_tag_version()
            if latest_tag and selected < latest_tag:
                raise SystemExit(f"Release tag {version} is older than the latest stable tag {'.'.join(map(str, latest_tag))}.")
        else:
            version = os.environ.get("INPUT_VERSION", "").strip()
            if version.startswith("v"):
                version = version[1:]
            if not version:
                raise SystemExit("Manual Android release requires the workflow_dispatch version input (for example 2.17.604).")
            selected = _version_tuple(version)
            latest_tag = _latest_tag_version()
            if latest_tag and selected <= latest_tag:
                raise SystemExit(f"Manual release version {version} must be newer than the latest stable tag {'.'.join(map(str, latest_tag))}.")

    code = android_version_code(version)
    package["version"] = version
    PACKAGE_JSON.write_text(json.dumps(package, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    lock = ROOT / "package-lock.json"
    if lock.exists():
        lock_data = json.loads(lock.read_text(encoding="utf-8"))
        lock_data["version"] = version
        if isinstance(lock_data.get("packages"), dict) and isinstance(lock_data["packages"].get(""), dict):
            lock_data["packages"][""]["version"] = version
        lock.write_text(json.dumps(lock_data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    values = {"APP_VERSION": version, "VERSION_CODE": str(code)}
    env_file = os.environ.get("GITHUB_ENV")
    if env_file:
        with open(env_file, "a", encoding="utf-8") as output:
            for key, value in values.items():
                output.write(f"{key}={value}\n")
    output_file = os.environ.get("GITHUB_OUTPUT")
    if output_file:
        with open(output_file, "a", encoding="utf-8") as output:
            for key, value in values.items():
                output.write(f"{key.lower()}={value}\n")
    print(f"Resolved Android release version {version} with shared versionCode {code} ({channel} channel).")


def configure_release() -> None:
    path = ROOT / "capacitor.config.json"
    config = json.loads(path.read_text(encoding="utf-8"))
    server = config.setdefault("server", {})
    server["cleartext"] = False
    android = config.setdefault("android", {})
    android["allowMixedContent"] = False
    android["webContentsDebuggingEnabled"] = False
    path.write_text(json.dumps(config, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("Applied production-only Capacitor settings: cleartext, mixed content, and WebView debugging disabled.")


def install_native_plugins() -> None:
    for name in (
        "install-native-sms.py",
        "install-native-update.py",
        "install-native-alerts.py",
        "install-native-voice.py",
        "install-native-biometric.py",
        "install-native-bankbrowser.py",
    ):
        subprocess.run([sys.executable, str(ROOT / "scripts" / name)], cwd=ROOT, check=True)


def set_gradle_version() -> None:
    version = os.environ.get("APP_VERSION", "")
    code = os.environ.get("VERSION_CODE", "")
    if not version or not code or android_version_code(version) != int(code):
        raise SystemExit("APP_VERSION/VERSION_CODE are missing or inconsistent; resolve the version before Gradle configuration.")
    gradle_files = [ROOT / "android/app/build.gradle", ROOT / "android/app/build.gradle.kts"]
    path = next((item for item in gradle_files if item.is_file()), None)
    if path is None:
        raise SystemExit("Android app Gradle file is missing after Capacitor sync.")
    content = path.read_text(encoding="utf-8")
    content, code_count = re.subn(r"(?m)(\bversionCode\s*(?:=\s*|\s+))[0-9]+", lambda m: m.group(1) + code, content, count=1)
    content, name_count = re.subn(r"(?m)(\bversionName\s*(?:=\s*)?)[\"'][^\"']*[\"']", lambda m: m.group(1) + '"' + version + '"', content, count=1)
    if not code_count or not name_count:
        raise SystemExit(f"Could not set both versionCode and versionName in {path}.")
    path.write_text(content, encoding="utf-8")
    print(f"Configured {path.relative_to(ROOT)}: versionName={version}, versionCode={code}.")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    version = sub.add_parser("version", help="resolve app version and the shared Android versionCode")
    version.add_argument("--channel", choices=("main", "release"), required=True)
    sub.add_parser("release-config", help="secure the generated production Capacitor configuration")
    sub.add_parser("install-native", help="install all native plugins in the shared order")
    sub.add_parser("gradle-version", help="apply the shared version to the generated Android project")
    args = parser.parse_args()
    if args.command == "version":
        resolve_version(args.channel)
    elif args.command == "release-config":
        configure_release()
    elif args.command == "install-native":
        install_native_plugins()
    else:
        set_gradle_version()


if __name__ == "__main__":
    main()
