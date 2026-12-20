#!/usr/bin/env python3
"""Install the native APK installer Capacitor bridge (in-app update) after cap sync.

Run after scripts/install-native-sms.py (which creates/patches MainActivity)."""
from pathlib import Path
import re

root = Path("android/app/src/main")
nl = chr(10)

manifest = root / "AndroidManifest.xml"
content = manifest.read_text()
if "android.permission.REQUEST_INSTALL_PACKAGES" not in content:
    content = content.replace(
        "<application",
        '    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />' + nl + "    <application",
        1,
    )
if "fileprovider" not in content.lower():
    raise SystemExit("Capacitor FileProvider declaration not found in AndroidManifest.xml")
manifest.write_text(content)

# The APK is downloaded to the app cache dir; make sure the FileProvider can serve it.
paths = root / "res/xml/file_paths.xml"
if paths.exists():
    xml = paths.read_text()
    if "<cache-path" not in xml:
        xml = xml.replace("</paths>", '    <cache-path name="app_update_cache" path="." />' + nl + "</paths>")
        paths.write_text(xml)
else:
    raise SystemExit("res/xml/file_paths.xml not found")

java = root / "java/com/iigsmii/schoolfinance/ApkInstallerPlugin.java"
java.parent.mkdir(parents=True, exist_ok=True)
java.write_text("""package com.iigsmii.schoolfinance;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;

@CapacitorPlugin(name = "ApkInstaller")
public class ApkInstallerPlugin extends Plugin {
 @PluginMethod public void canInstall(PluginCall call) {
  boolean allowed = Build.VERSION.SDK_INT < 26 || getContext().getPackageManager().canRequestPackageInstalls();
  JSObject result = new JSObject();
  result.put("allowed", allowed);
  call.resolve(result);
 }

 @PluginMethod public void openInstallSettings(PluginCall call) {
  try {
   Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName()));
   intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
   getContext().startActivity(intent);
   call.resolve();
  } catch (Exception e) {
   call.reject("باز کردن تنظیمات اجازه‌ی نصب انجام نشد: " + e.getMessage(), e);
  }
 }

 @PluginMethod public void install(PluginCall call) {
  String path = call.getString("path", "");
  if (path == null || path.isEmpty()) { call.reject("مسیر فایل برنامه خالی است."); return; }
  File file = new File(path);
  if (!file.exists() || file.length() < 1024) { call.reject("فایل نصب پیدا نشد؛ دوباره دانلود کنید."); return; }
  try {
   Context context = getContext();
   Uri uri = FileProvider.getUriForFile(context, context.getPackageName() + ".fileprovider", file);
   Intent intent = new Intent(Intent.ACTION_VIEW);
   intent.setDataAndType(uri, "application/vnd.android.package-archive");
   intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
   context.startActivity(intent);
   call.resolve();
  } catch (Exception e) {
   call.reject("شروع نصب انجام نشد: " + e.getMessage(), e);
  }
 }
}
""")

delta_java = root / "java/com/iigsmii/schoolfinance/WebDeltaUpdaterPlugin.java"
delta_java.parent.mkdir(parents=True, exist_ok=True)
delta_java.write_text("""package com.iigsmii.schoolfinance;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import com.getcapacitor.Bridge;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;
import org.json.JSONObject;

@CapacitorPlugin(name = "WebDeltaUpdater")
public class WebDeltaUpdaterPlugin extends Plugin {
 private static final String PREFS = "school_finance_ota";
 private static final String CAP_PREFS = "CapWebViewSettings";
 private static final String KEY_VERSION = "ota_version";
 private static final String KEY_APK_CODE = "ota_apk_version_code";
 private static final String KEY_BOOT_PENDING = "ota_boot_pending";
 private static final String VERIFIED_MARKER = ".verified";
 private static final String MANIFEST_FILE = "delta-manifest.json";
 private static final Pattern SAFE_PATH = Pattern.compile("^[A-Za-z0-9._\\\\-/]+$");
 private static final Pattern SHA256_HEX = Pattern.compile("^[a-f0-9]{64}$");
 private static final Pattern SAFE_VERSION = Pattern.compile("^[0-9A-Za-z.+-]{1,64}$");
 private static final int CONNECT_TIMEOUT_MS = 15000;
 private static final int READ_TIMEOUT_MS = 30000;
 private static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor();

 private static File getOtaRoot(Context ctx) {
  return new File(ctx.getFilesDir(), "ota");
 }

 private static File getActiveDir(Context ctx) {
  return new File(getOtaRoot(ctx), "active");
 }

 private static long getApkVersionCode(Context ctx) {
  try {
   PackageInfo info = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
   return Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : (long) info.versionCode;
  } catch (Exception e) {
   return 0L;
  }
 }

 private static String getApkVersionName(Context ctx) {
  try {
   PackageInfo info = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
   return info.versionName != null ? info.versionName : "0.0.0";
  } catch (Exception e) {
   return "0.0.0";
  }
 }

 private static void clearCapServerPath(Context ctx) {
  ctx.getSharedPreferences(CAP_PREFS, Context.MODE_PRIVATE).edit().remove("serverBasePath").apply();
 }

 private static boolean isSafeRelativePath(String raw) {
  if (raw == null) return false;
  String p = raw.trim();
  if (p.isEmpty() || p.length() > 256) return false;
  if (p.startsWith("/") || p.startsWith("\\\\") || p.contains("\\\\")) return false;
  if (p.contains("\\0") || p.contains("..") || p.contains(":") || p.contains("//")) return false;
  return SAFE_PATH.matcher(p).matches();
 }

 private static void deleteRecursive(File target) {
  if (target == null || !target.exists()) return;
  if (target.isDirectory()) {
   File[] children = target.listFiles();
   if (children != null) {
    for (File child : children) deleteRecursive(child);
   }
  }
  //noinspection ResultOfMethodCallIgnored
  target.delete();
 }

 private static void clearOtaState(Context ctx) {
  deleteRecursive(getOtaRoot(ctx));
  ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().clear().apply();
  clearCapServerPath(ctx);
 }

 /** Runs in MainActivity.onCreate before super.onCreate to guard APK upgrades and auto-rollback failed boots. */
 public static void prepareStartup(Context ctx) {
  try {
   SharedPreferences prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
   long savedApkCode = prefs.getLong(KEY_APK_CODE, -1L);
   long currentApkCode = getApkVersionCode(ctx);
   if (savedApkCode >= 0L && savedApkCode != currentApkCode) {
    clearOtaState(ctx);
    return;
   }
   boolean bootPending = prefs.getBoolean(KEY_BOOT_PENDING, false);
   if (bootPending) {
    // Previous OTA boot never called markHealthy(): automatically roll back to bundled APK assets.
    clearOtaState(ctx);
    return;
   }
   File active = getActiveDir(ctx);
   if (!new File(active, VERIFIED_MARKER).isFile() || !new File(active, "index.html").isFile()) {
    clearCapServerPath(ctx);
   }
  } catch (Exception ignored) {
   clearCapServerPath(ctx);
  }
 }

 /** Points Capacitor Bridge to the verified OTA bundle after super.onCreate if one is active. */
 public static void applyStartupPath(Context ctx, Bridge bridge) {
  if (bridge == null) return;
  try {
   SharedPreferences prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
   String version = prefs.getString(KEY_VERSION, "");
   if (version == null || version.isEmpty()) return;
   File active = getActiveDir(ctx);
   if (!new File(active, VERIFIED_MARKER).isFile() || !new File(active, "index.html").isFile()) {
    clearOtaState(ctx);
    return;
   }
   prefs.edit().putBoolean(KEY_BOOT_PENDING, true).apply();
   bridge.setServerBasePath(active.getAbsolutePath());
  } catch (Exception ignored) {
   clearOtaState(ctx);
  }
 }

 private static String readTextFile(File file) {
  if (file == null || !file.isFile()) return "";
  try (FileInputStream fis = new FileInputStream(file); ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
   byte[] buf = new byte[8192];
   int n;
   while ((n = fis.read(buf)) > 0) bos.write(buf, 0, n);
   return bos.toString(StandardCharsets.UTF_8.name());
  } catch (Exception e) {
   return "";
  }
 }

 private static String readAssetText(Context ctx, String assetPath) {
  try (InputStream in = ctx.getAssets().open(assetPath); ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
   byte[] buf = new byte[8192];
   int n;
   while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
   return bos.toString(StandardCharsets.UTF_8.name());
  } catch (Exception e) {
   return "";
  }
 }

 private static String sha256File(File file) {
  try (FileInputStream fis = new FileInputStream(file)) {
   return sha256Stream(fis);
  } catch (Exception e) {
   return "";
  }
 }

 private static String sha256Asset(Context ctx, String assetPath) {
  try (InputStream in = ctx.getAssets().open(assetPath)) {
   return sha256Stream(in);
  } catch (Exception e) {
   return "";
  }
 }

 private static String sha256Stream(InputStream in) throws Exception {
  MessageDigest md = MessageDigest.getInstance("SHA-256");
  byte[] buf = new byte[16384];
  int n;
  while ((n = in.read(buf)) > 0) md.update(buf, 0, n);
  byte[] digest = md.digest();
  StringBuilder sb = new StringBuilder(digest.length * 2);
  for (byte b : digest) sb.append(String.format(Locale.US, "%02x", b));
  return sb.toString();
 }

 private static void copyFile(File src, File dst) throws Exception {
  File parent = dst.getParentFile();
  if (parent != null && !parent.exists() && !parent.mkdirs()) {
   throw new Exception("ساخت پوشه مقصد ممکن نشد.");
  }
  try (FileInputStream in = new FileInputStream(src); FileOutputStream out = new FileOutputStream(dst)) {
   byte[] buf = new byte[16384];
   int n;
   while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
  }
 }

 private static void copyAsset(Context ctx, String assetPath, File dst) throws Exception {
  File parent = dst.getParentFile();
  if (parent != null && !parent.exists() && !parent.mkdirs()) {
   throw new Exception("ساخت پوشه مقصد ممکن نشد.");
  }
  try (InputStream in = ctx.getAssets().open(assetPath); FileOutputStream out = new FileOutputStream(dst)) {
   byte[] buf = new byte[16384];
   int n;
   while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
  }
 }

 private static class FileEntry {
  final String path;
  final String sha256;
  final long size;
  FileEntry(String path, String sha256, long size) {
   this.path = path;
   this.sha256 = sha256;
   this.size = size;
  }
 }

 @PluginMethod public void getState(PluginCall call) {
  Context ctx = getContext();
  SharedPreferences prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
  String apkVersion = getApkVersionName(ctx);
  File active = getActiveDir(ctx);
  boolean hasActive = new File(active, VERIFIED_MARKER).isFile() && new File(active, "index.html").isFile();
  String activeVersion = hasActive ? prefs.getString(KEY_VERSION, apkVersion) : apkVersion;
  String manifestJson = hasActive ? readTextFile(new File(active, MANIFEST_FILE)) : "";
  if (manifestJson.isEmpty()) manifestJson = readAssetText(ctx, "public/" + MANIFEST_FILE);
  JSObject out = new JSObject();
  out.put("activeVersion", activeVersion != null && !activeVersion.isEmpty() ? activeVersion : apkVersion);
  out.put("apkVersion", apkVersion);
  out.put("manifestJson", manifestJson);
  call.resolve(out);
 }

 @PluginMethod public void markHealthy(PluginCall call) {
  getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(KEY_BOOT_PENDING, false).apply();
  call.resolve();
 }

 @PluginMethod public void resetToBundled(PluginCall call) {
  clearOtaState(getContext());
  if (getActivity() != null) {
   getActivity().runOnUiThread(() -> getActivity().recreate());
  }
  call.resolve();
 }

 @PluginMethod public void applyDelta(PluginCall call) {
  final String version = String.valueOf(call.getString("version", "")).trim();
  final String rawBaseUrl = String.valueOf(call.getString("baseUrl", "")).trim();
  final String manifestJson = String.valueOf(call.getString("manifestJson", "")).trim();
  if (!SAFE_VERSION.matcher(version).matches()) {
   call.reject("شماره نسخه نامعتبر است.");
   return;
  }
  if (!rawBaseUrl.toLowerCase(Locale.US).startsWith("https://")) {
   call.reject("نشانی دریافت فایل‌ها باید امن (HTTPS) باشد.");
   return;
  }
  final String baseUrl = rawBaseUrl.replaceAll("/+$", "");
  if (manifestJson.isEmpty()) {
   call.reject("فهرست فایل‌های بروزرسانی خالی است.");
   return;
  }

  EXECUTOR.execute(() -> {
   Context ctx = getContext();
   File otaRoot = getOtaRoot(ctx);
   File activeDir = getActiveDir(ctx);
   File stagingDir = new File(otaRoot, "staging");
   File backupDir = new File(otaRoot, "backup");
   try {
    JSONObject rootObj = new JSONObject(manifestJson);
    if (rootObj.optInt("schema", 0) != 1) throw new Exception("فرمت فهرست بروزرسانی پشتیبانی نمی‌شود.");
    JSONObject filesObj = rootObj.optJSONObject("files");
    if (filesObj == null || !filesObj.has("index.html")) throw new Exception("فایل اصلی برنامه در فهرست نیست.");

    deleteRecursive(stagingDir);
    if (!stagingDir.mkdirs()) throw new Exception("فضای موقت برای بروزرسانی ساخته نشد.");

    List<FileEntry> toDownload = new ArrayList<>();
    long totalDownloadBytes = 0L;
    int reusedFiles = 0;

    Iterator<String> keys = filesObj.keys();
    while (keys.hasNext()) {
     String relPath = keys.next();
     if (!isSafeRelativePath(relPath)) throw new Exception("مسیر فایل نامعتبر است: " + relPath);
     JSONObject info = filesObj.optJSONObject(relPath);
     if (info == null) throw new Exception("مشخصات فایل ناقص است.");
     String expectedHash = info.optString("sha256", "").trim().toLowerCase(Locale.US);
     long expectedSize = info.optLong("size", 0L);
     if (!SHA256_HEX.matcher(expectedHash).matches() || expectedSize < 0L || expectedSize > 104857600L) {
      throw new Exception("امضای فایل نامعتبر است: " + relPath);
     }
     File dst = new File(stagingDir, relPath);
     File localActive = new File(activeDir, relPath);
     if (localActive.isFile() && sha256File(localActive).equals(expectedHash)) {
      copyFile(localActive, dst);
      reusedFiles++;
      continue;
     }
     String assetPath = "public/" + relPath;
     if (sha256Asset(ctx, assetPath).equals(expectedHash)) {
      copyAsset(ctx, assetPath, dst);
      reusedFiles++;
      continue;
     }
     toDownload.add(new FileEntry(relPath, expectedHash, expectedSize));
     totalDownloadBytes += expectedSize;
    }

    long downloadedBytes = 0L;
    int doneFiles = 0;
    int totalFiles = toDownload.size();
    emitProgress("", 0, totalFiles, 0L, totalDownloadBytes);

    for (FileEntry entry : toDownload) {
     File dst = new File(stagingDir, entry.path);
     File parent = dst.getParentFile();
     if (parent != null && !parent.exists() && !parent.mkdirs()) {
      throw new Exception("ساخت پوشه فایل انجام نشد.");
     }
     long fileBytes = downloadAndVerify(baseUrl + "/" + entry.path, dst, entry.sha256, entry.path, doneFiles, totalFiles, downloadedBytes, totalDownloadBytes);
     downloadedBytes += fileBytes;
     doneFiles++;
     emitProgress(entry.path, doneFiles, totalFiles, downloadedBytes, totalDownloadBytes);
    }

    try (FileOutputStream out = new FileOutputStream(new File(stagingDir, MANIFEST_FILE))) {
     out.write(manifestJson.getBytes(StandardCharsets.UTF_8));
    }
    try (FileOutputStream out = new FileOutputStream(new File(stagingDir, VERIFIED_MARKER))) {
     out.write(version.getBytes(StandardCharsets.UTF_8));
    }

    deleteRecursive(backupDir);
    boolean hadActive = activeDir.exists();
    if (hadActive && !activeDir.renameTo(backupDir)) {
     throw new Exception("آماده‌سازی جابجایی فایل‌ها ناموفق بود.");
    }
    if (!stagingDir.renameTo(activeDir)) {
     if (hadActive) backupDir.renameTo(activeDir);
     throw new Exception("اعمال نسخه جدید ناموفق بود.");
    }
    deleteRecursive(backupDir);

    ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
     .edit()
     .putString(KEY_VERSION, version)
     .putLong(KEY_APK_CODE, getApkVersionCode(ctx))
     .putBoolean(KEY_BOOT_PENDING, true)
     .apply();

    JSObject res = new JSObject();
    res.put("applied", true);
    res.put("downloadedFiles", doneFiles);
    res.put("downloadedBytes", downloadedBytes);
    res.put("reusedFiles", reusedFiles);
    call.resolve(res);

    final String nextPath = activeDir.getAbsolutePath();
    final Bridge bridge = getBridge();
    if (bridge != null && bridge.getActivity() != null) {
     new Handler(Looper.getMainLooper()).postDelayed(() -> {
      try {
       bridge.setServerBasePath(nextPath);
      } catch (Exception ignored) {
       bridge.getActivity().recreate();
      }
     }, 250);
    }
   } catch (Exception e) {
    deleteRecursive(stagingDir);
    call.reject("اعمال آپدیت سریع انجام نشد: " + (e.getMessage() != null ? e.getMessage() : "خطای نامشخص"), e);
   }
  });
 }

 private long downloadAndVerify(
  String urlStr,
  File dst,
  String expectedSha256,
  String relPath,
  int doneFiles,
  int totalFiles,
  long bytesBefore,
  long totalBytes
 ) throws Exception {
  URL current = new URL(urlStr);
  HttpURLConnection conn = null;
  for (int redirects = 0; redirects < 5; redirects++) {
   if (!"https".equalsIgnoreCase(current.getProtocol())) {
    throw new Exception("انتقال غیرامن مسدود شد.");
   }
   conn = (HttpURLConnection) current.openConnection();
   conn.setInstanceFollowRedirects(false);
   conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
   conn.setReadTimeout(READ_TIMEOUT_MS);
   conn.setRequestProperty("Cache-Control", "no-cache");
   int code = conn.getResponseCode();
   if (code == HttpURLConnection.HTTP_MOVED_PERM || code == HttpURLConnection.HTTP_MOVED_TEMP || code == 307 || code == 308) {
    String loc = conn.getHeaderField("Location");
    conn.disconnect();
    if (loc == null || loc.isEmpty()) throw new Exception("نشانی جایگزین نامعتبر است.");
    current = new URL(current, loc);
    continue;
   }
   if (code < 200 || code >= 300) {
    conn.disconnect();
    throw new Exception("خطای دریافت فایل (" + code + "): " + relPath);
   }
   break;
  }
  if (conn == null) throw new Exception("اتصال به سرور دانلود برقرار نشد.");
  File tmp = new File(dst.getParentFile(), dst.getName() + ".part");
  MessageDigest md = MessageDigest.getInstance("SHA-256");
  long fileBytes = 0L;
  long lastEmit = 0L;
  try (InputStream in = conn.getInputStream(); FileOutputStream out = new FileOutputStream(tmp)) {
   byte[] buf = new byte[16384];
   int n;
   while ((n = in.read(buf)) > 0) {
    out.write(buf, 0, n);
    md.update(buf, 0, n);
    fileBytes += n;
    long now = System.currentTimeMillis();
    if (now - lastEmit >= 120) {
     lastEmit = now;
     emitProgress(relPath, doneFiles, totalFiles, bytesBefore + fileBytes, totalBytes);
    }
   }
  } finally {
   conn.disconnect();
  }
  byte[] digest = md.digest();
  StringBuilder sb = new StringBuilder(digest.length * 2);
  for (byte b : digest) sb.append(String.format(Locale.US, "%02x", b));
  if (!expectedSha256.equals(sb.toString())) {
   //noinspection ResultOfMethodCallIgnored
   tmp.delete();
   throw new Exception("بررسی صحت فایل ناموفق بود: " + relPath);
  }
  if (dst.exists()) //noinspection ResultOfMethodCallIgnored
   dst.delete();
  if (!tmp.renameTo(dst)) {
   //noinspection ResultOfMethodCallIgnored
   tmp.delete();
   throw new Exception("ذخیره فایل ناموفق بود: " + relPath);
  }
  return fileBytes;
 }

 private void emitProgress(String currentFile, int doneFiles, int totalFiles, long downloadedBytes, long totalBytes) {
  JSObject ev = new JSObject();
  ev.put("currentFile", currentFile);
  ev.put("doneFiles", doneFiles);
  ev.put("totalFiles", totalFiles);
  ev.put("downloadedBytes", downloadedBytes);
  ev.put("totalBytes", totalBytes);
  notifyListeners("deltaProgress", ev);
 }
}
""", encoding="utf-8")

activities = list(root.glob("java/**/MainActivity.java"))
if not activities:
    raise SystemExit("MainActivity.java not found; run install-native-sms.py first")
activity = activities[0]
source = activity.read_text()
if "super.onCreate(savedInstanceState);" not in source:
    raise SystemExit("MainActivity.onCreate not found; run install-native-sms.py first")
if "ApkInstallerPlugin" not in source:
    source = source.replace(
        "import com.getcapacitor.BridgeActivity;",
        "import com.getcapacitor.BridgeActivity;" + nl + "import com.iigsmii.schoolfinance.ApkInstallerPlugin;",
        1,
    )
    source = source.replace(
        "super.onCreate(savedInstanceState);",
        "registerPlugin(ApkInstallerPlugin.class);" + nl + "        super.onCreate(savedInstanceState);",
        1,
    )
if "WebDeltaUpdaterPlugin" not in source:
    source = source.replace(
        "import com.getcapacitor.BridgeActivity;",
        "import com.getcapacitor.BridgeActivity;" + nl + "import com.iigsmii.schoolfinance.WebDeltaUpdaterPlugin;",
        1,
    )
    source = source.replace(
        "super.onCreate(savedInstanceState);",
        "registerPlugin(WebDeltaUpdaterPlugin.class);" + nl
        + "        WebDeltaUpdaterPlugin.prepareStartup(this);" + nl
        + "        super.onCreate(savedInstanceState);" + nl
        + "        WebDeltaUpdaterPlugin.applyStartupPath(this, getBridge());",
        1,
    )
activity.write_text(source)
print("Native APK installer and WebDeltaUpdater plugins installed.")
