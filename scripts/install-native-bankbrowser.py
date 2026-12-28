#!/usr/bin/env python3
"""Install the bank statement browser after cap sync: the BankBrowser plugin and its activity.

The user logs in to the bank's read-only statement site (and types the captcha) inside this activity. When the
site's own Excel export downloads, the file is handed back to the app, which imports it like a chosen file.
"""
from pathlib import Path

root = Path("android/app/src/main")
nl = chr(10)
pkg = root / "java/com/iigsmii/schoolfinance"
pkg.mkdir(parents=True, exist_ok=True)

(pkg / "NativeBankBrowserPlugin.java").write_text(r'''package com.iigsmii.schoolfinance;

import android.app.Activity;
import android.content.Intent;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;

@CapacitorPlugin(name = "BankBrowser")
public class NativeBankBrowserPlugin extends Plugin {

    @PluginMethod
    public void open(PluginCall call) {
        String url = call.getString("url", "");
        if (!BankBrowserActivity.isBankUrl(url)) {
            call.reject("نشانی سایت بانک نامعتبر است.");
            return;
        }
        Intent intent = new Intent(getContext(), BankBrowserActivity.class);
        intent.putExtra("url", url);
        startActivityForResult(call, intent, "bankResult");
    }

    @ActivityCallback
    private void bankResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject out = new JSObject();
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null) {
            out.put("cancelled", true);
            call.resolve(out);
            return;
        }
        File file = new File(data.getStringExtra("path"));
        try (InputStream in = new FileInputStream(file)) {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            byte[] buffer = new byte[16384];
            for (int n; (n = in.read(buffer)) > 0; ) bytes.write(buffer, 0, n);
            out.put("cancelled", false);
            out.put("name", data.getStringExtra("name"));
            out.put("base64", Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP));
            call.resolve(out);
        } catch (Exception e) {
            call.reject("خواندن فایل دریافت‌شده ناموفق بود: " + e.getMessage());
        } finally {
            // A bank statement must not stay in the cache.
            file.delete();
        }
    }
}
''')

(pkg / "BankBrowserActivity.java").write_text(r'''package com.iigsmii.schoolfinance;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.text.InputType;
import android.util.Base64;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.URLUtil;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import androidx.appcompat.app.AppCompatActivity;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLDecoder;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONObject;

public class BankBrowserActivity extends AppCompatActivity {

    private static final String PREFS = "bank_browser";
    private static final String KEY_ALIAS = "sf_bank_browser";
    private static final int MAX_BYTES = 15 * 1024 * 1024;

    /** Keeps the blobs a page creates and the file name of the last download link, so an export can be read. */
    private static final String HOOK =
        "(function(){if(window.__sfHook)return;window.__sfHook=1;window.__sfBlobs={};"
        + "var make=URL.createObjectURL.bind(URL);URL.createObjectURL=function(o){var u=make(o);"
        + "if(o instanceof Blob)window.__sfBlobs[u]=o;return u;};"
        + "var note=function(a){if(a&&a.download)window.__sfName=a.download;};"
        + "var click=HTMLAnchorElement.prototype.click;"
        + "HTMLAnchorElement.prototype.click=function(){note(this);return click.apply(this,arguments);};"
        + "document.addEventListener('click',function(e){note(e.target&&e.target.closest&&e.target.closest('a'));},true);})();";

    private final Handler handler = new Handler(Looper.getMainLooper());
    private WebView web;
    private String currentHost = "";
    private boolean done;

    /** Only the bank's own https pages may load here. */
    static boolean isBankUrl(String url) {
        if (url == null) return false;
        Uri uri = Uri.parse(url);
        String host = uri.getHost();
        if (!"https".equalsIgnoreCase(uri.getScheme()) || host == null) return false;
        host = host.toLowerCase();
        return host.equals("bsi.ir") || host.endsWith(".bsi.ir");
    }

    private final Runnable autofill = new Runnable() {
        @Override
        public void run() {
            fillLogin();
            handler.postDelayed(this, 1000);
        }
    };

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setFitsSystemWindows(true);
        root.setBackgroundColor(Color.WHITE);

        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        Button close = new Button(this);
        close.setText("بستن");
        close.setOnClickListener(v -> finish());
        Button secret = new Button(this);
        secret.setText("رمز ذخیره‌شده");
        secret.setOnClickListener(v -> editLogin());
        bar.addView(close);
        bar.addView(secret);
        root.addView(bar);

        TextView hint = new TextView(this);
        hint.setText("وارد شوید، بازه‌ی تاریخ را انتخاب کنید و «خروجی اکسل» سایت را بزنید. فایل خودکار وارد برنامه می‌شود.");
        hint.setTextColor(Color.rgb(52, 22, 72));
        hint.setPadding(24, 8, 24, 16);
        hint.setTextDirection(View.TEXT_DIRECTION_RTL);
        root.addView(hint);

        web = new WebView(this);
        root.addView(web, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
        setContentView(root);

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setBuiltInZoomControls(true);
        settings.setDisplayZoomControls(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);

        web.addJavascriptInterface(new Object() {
            @JavascriptInterface
            public void file(String base64, String name, String mime) {
                try {
                    deliver(Base64.decode(base64, Base64.DEFAULT), name, mime);
                } catch (Exception e) {
                    toast("دریافت فایل ناموفق بود.");
                }
            }

            @JavascriptInterface
            public void failed() {
                toast("دریافت فایل ناموفق بود؛ دوباره خروجی بگیرید.");
            }
        }, "SfBank");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return blocked(request.getUrl().toString());
            }

            // Android 6 and older call this one instead.
            @Override
            @SuppressWarnings("deprecation")
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return blocked(url);
            }

            private boolean blocked(String url) {
                return !(isBankUrl(url) || url.startsWith("blob:") || url.startsWith("data:"));
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap icon) {
                currentHost = String.valueOf(Uri.parse(url).getHost()).toLowerCase();
                view.evaluateJavascript(HOOK, null);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                view.evaluateJavascript(HOOK, null);
            }
        });

        web.setDownloadListener((url, agent, disposition, mime, length) -> {
            String name = URLUtil.guessFileName(url, disposition, mime);
            if (url.startsWith("blob:")) readBlob(url, mime);
            else if (url.startsWith("data:")) readData(url, name, mime);
            else if (isBankUrl(url)) fetch(url, agent, name, mime);
        });

        web.loadUrl(getIntent().getStringExtra("url"));
        handler.postDelayed(autofill, 1000);
    }

    private void readBlob(String url, String mime) {
        String target = JSONObject.quote(url);
        String type = JSONObject.quote(mime == null ? "" : mime);
        web.evaluateJavascript(
            "(function(){var u=" + target + ";var b=(window.__sfBlobs||{})[u];"
            + "var p=b?Promise.resolve(b):fetch(u).then(function(r){return r.blob();});"
            + "p.then(function(x){var f=new FileReader();f.onload=function(){"
            + "SfBank.file(String(f.result).split(',')[1]||'',window.__sfName||'',x.type||" + type + ");};"
            + "f.readAsDataURL(x);}).catch(function(){SfBank.failed();});})();", null);
    }

    private void readData(String url, String name, String mime) {
        try {
            int comma = url.indexOf(',');
            String head = url.substring(0, comma);
            String body = url.substring(comma + 1);
            byte[] bytes = head.endsWith(";base64")
                ? Base64.decode(Uri.decode(body), Base64.DEFAULT)
                : URLDecoder.decode(body.replace("+", "%2B"), "UTF-8").getBytes("UTF-8");
            deliver(bytes, name, mime);
        } catch (Exception e) {
            toast("دریافت فایل ناموفق بود.");
        }
    }

    private void fetch(String url, String agent, String name, String mime) {
        String cookies = CookieManager.getInstance().getCookie(url);
        new Thread(() -> {
            try {
                HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
                connection.setInstanceFollowRedirects(false);
                connection.setConnectTimeout(30000);
                connection.setReadTimeout(60000);
                connection.setRequestProperty("User-Agent", agent);
                if (cookies != null) connection.setRequestProperty("Cookie", cookies);
                if (connection.getResponseCode() != 200) throw new Exception("HTTP " + connection.getResponseCode());
                try (InputStream in = connection.getInputStream()) {
                    ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                    byte[] buffer = new byte[16384];
                    for (int n; (n = in.read(buffer)) > 0; ) {
                        bytes.write(buffer, 0, n);
                        if (bytes.size() > MAX_BYTES) throw new Exception("too large");
                    }
                    deliver(bytes.toByteArray(), name, mime);
                }
            } catch (Exception e) {
                toast("دریافت فایل ناموفق بود: " + e.getMessage());
            }
        }).start();
    }

    /** Returns an Excel export to the app; anything else (a PDF, an error page) keeps the site open. */
    private void deliver(byte[] bytes, String name, String mime) {
        String label = name == null ? "" : name.toLowerCase();
        String type = mime == null ? "" : mime.toLowerCase();
        boolean zip = bytes.length > 4 && bytes[0] == 'P' && bytes[1] == 'K';
        boolean ole = bytes.length > 4 && (bytes[0] & 0xff) == 0xd0 && (bytes[1] & 0xff) == 0xcf;
        boolean named = label.endsWith(".xls") || label.endsWith(".xlsx") || label.endsWith(".csv")
            || type.contains("excel") || type.contains("spreadsheet") || type.contains("csv");
        boolean pdf = bytes.length > 4 && bytes[0] == '%' && bytes[1] == 'P';
        if (bytes.length == 0 || bytes.length > MAX_BYTES || pdf || !(zip || ole || named)) {
            toast("این فایل اکسل نیست؛ «خروجی اکسل» سایت را بزنید.");
            return;
        }
        runOnUiThread(() -> {
            if (done) return;
            try {
                File file = new File(getCacheDir(), "bank-statement.tmp");
                try (FileOutputStream out = new FileOutputStream(file)) {
                    out.write(bytes);
                }
                done = true;
                setResult(Activity.RESULT_OK, new Intent().putExtra("path", file.getAbsolutePath()).putExtra("name", name));
                finish();
            } catch (Exception e) {
                toast("ذخیره‌ی فایل ناموفق بود.");
            }
        });
    }

    /** Fills the saved user name and password into empty login fields. The captcha is always typed by the user. */
    private void fillLogin() {
        if (!"billing.bsi.ir".equals(currentHost)) return;
        String[] login = loadLogin();
        if (login == null) return;
        web.evaluateJavascript(
            "(function(user,pass){var p=document.querySelector('input[type=password]');if(!p||p.dataset.sf||p.value)return;"
            + "var all=Array.prototype.slice.call(document.querySelectorAll('input'));"
            + "var u=all.slice(0,all.indexOf(p)).reverse().filter(function(i){return ['text','tel','email',''].indexOf(i.getAttribute('type')||'')>=0;})[0];"
            + "var put=function(i,v){Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,v);"
            + "['input','change','blur'].forEach(function(n){i.dispatchEvent(new Event(n,{bubbles:true}));});};"
            + "p.dataset.sf='1';if(u&&!u.value)put(u,user);put(p,pass);})("
            + JSONObject.quote(login[0]) + "," + JSONObject.quote(login[1]) + ");", null);
    }

    private void editLogin() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(48, 24, 48, 0);
        EditText user = new EditText(this);
        user.setHint("نام کاربری");
        EditText pass = new EditText(this);
        pass.setHint("رمز ورود");
        pass.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        String[] saved = loadLogin();
        if (saved != null) user.setText(saved[0]);
        box.addView(user);
        box.addView(pass);
        new AlertDialog.Builder(this)
            .setTitle("ذخیره روی همین گوشی")
            .setView(box)
            .setPositiveButton("ذخیره", (d, w) -> {
                String u = user.getText().toString().trim();
                String p = pass.getText().toString();
                if (u.isEmpty() || p.isEmpty() || !saveLogin(u, p)) toast("ذخیره نشد.");
                else web.reload();
            })
            .setNeutralButton("پاک کردن", (d, w) -> getSharedPreferences(PREFS, MODE_PRIVATE).edit().clear().apply())
            .setNegativeButton("انصراف", null)
            .show();
    }

    /** AES key that never leaves the Android keystore. */
    private SecretKey key() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(KEY_ALIAS)) return (SecretKey) store.getKey(KEY_ALIAS, null);
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .build());
        return generator.generateKey();
    }

    private boolean saveLogin(String user, String pass) {
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key());
            byte[] plain = new JSONObject().put("u", user).put("p", pass).toString().getBytes("UTF-8");
            SharedPreferences.Editor editor = getSharedPreferences(PREFS, MODE_PRIVATE).edit();
            editor.putString("iv", Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP));
            editor.putString("data", Base64.encodeToString(cipher.doFinal(plain), Base64.NO_WRAP));
            editor.apply();
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private String[] loadLogin() {
        try {
            SharedPreferences prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
            String iv = prefs.getString("iv", null);
            String data = prefs.getString("data", null);
            if (iv == null || data == null) return null;
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Base64.decode(iv, Base64.NO_WRAP)));
            JSONObject json = new JSONObject(new String(cipher.doFinal(Base64.decode(data, Base64.NO_WRAP)), "UTF-8"));
            return new String[] { json.getString("u"), json.getString("p") };
        } catch (Exception e) {
            return null;
        }
    }

    private void toast(String text) {
        runOnUiThread(() -> Toast.makeText(this, text, Toast.LENGTH_LONG).show());
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacks(autofill);
        // Ends the bank session; the app itself does not use session cookies.
        CookieManager.getInstance().removeSessionCookies(null);
        if (web != null) web.destroy();
        super.onDestroy();
    }
}
''')

manifest = root / "AndroidManifest.xml"
content = manifest.read_text()
if "BankBrowserActivity" not in content:
    content = content.replace(
        "</application>",
        '    <activity android:name="com.iigsmii.schoolfinance.BankBrowserActivity" android:exported="false"' + nl
        + '            android:configChanges="orientation|screenSize|keyboardHidden" android:windowSoftInputMode="adjustResize"' + nl
        + '            android:theme="@style/Theme.AppCompat.Light.NoActionBar" />' + nl + "    </application>",
        1,
    )
    manifest.write_text(content)

activities = list(root.glob("java/**/MainActivity.java"))
if not activities:
    raise SystemExit("MainActivity.java not found; run install-native-sms.py first")
activity = activities[0]
source = activity.read_text()
if "NativeBankBrowserPlugin" not in source:
    source = source.replace(
        "import com.getcapacitor.BridgeActivity;",
        "import com.getcapacitor.BridgeActivity;" + nl + "import com.iigsmii.schoolfinance.NativeBankBrowserPlugin;",
        1,
    )
    source = source.replace(
        "super.onCreate(savedInstanceState);",
        "registerPlugin(NativeBankBrowserPlugin.class);" + nl + "        super.onCreate(savedInstanceState);",
        1,
    )
    activity.write_text(source)

print("Bank statement browser installed.")
