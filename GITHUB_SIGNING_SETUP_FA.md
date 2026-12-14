# راهنمای ساخت و انتشار APK امضاشده

مخزن دو workflow Android دارد که از helper مشترک `scripts/android-build.py`، Capacitor و ترتیب نصب یکسان افزونه‌های بومی استفاده می‌کنند:

- `Android Release APK`: با push به `main`، یا اجرای دستی از Actions، یک APK امضاشده به‌صورت prerelease می‌سازد. کاربران از برنامه به‌طور خودکار اعلان نمی‌شوند.
- `Publish Android Release APK`: با push یک tag مانند `v2.17.604`، APK امضاشده را در GitHub Release منتشر می‌کند. اجرای دستی آن هم نسخهٔ پایدار جدید می‌خواهد.

Workflow روی runner لینوکس، Node.js 24، JDK 17، Android SDK 35 و Build Tools 35.0.0 اجرا می‌شود. APK با `zipalign` تنظیم و با `apksigner` امضا و بررسی می‌شود. build یا امضای APK روی دستگاه کاربر در این راهنما انجام نمی‌شود.

## ۱) کلید انتشار

اگر برنامه قبلاً روی کاربران نصب شده است، باید همان کلید امضای Release قبلی را به‌کار ببرید؛ کلید جدید به‌روزرسانی درجا را می‌شکند. کلید را خارج از مخزن، در محل امن و با نسخهٔ پشتیبان نگه دارید.

برای ساخت کلید جدید، فقط وقتی مطمئن هستید که با کلید قبلی سازگار نیستید/جایگزین نسخهٔ قبلی نمی‌شود:

```bash
keytool -genkeypair -v -keystore school-finance-release.jks \
  -alias schoolfinance -keyalg RSA -keysize 2048 -validity 10000
```

رمزها و فایل keystore را در Git، issue، log یا این repo commit نکنید.

## ۲) GitHub Actions Secrets

در مخزن GitHub به `Settings → Secrets and variables → Actions` بروید و چهار Repository Secret بسازید:

- `KEYSTORE_BASE64`: محتوای keystore به صورت Base64 تک‌خطی؛ Linux: `base64 -w 0 school-finance-release.jks`
- `KEYSTORE_PASSWORD`: رمز keystore
- `KEY_ALIAS`: نام alias در keystore
- `KEY_PASSWORD`: رمز همان alias

پیش از build، workflow خالی‌نبودن secretها و وجود alias در keystore را می‌سنجد. اگر secret یا کلید نامعتبر باشد، APK منتشر نمی‌شود. secretها نباید در خروجی فرمان، workflow log یا فایل‌های مخزن نوشته شوند.

## ۳) انتشار خودکار از main

Push به شاخهٔ `main` workflow `Android Release APK` را اجرا می‌کند. نسخهٔ candidate از package version و همهٔ tagهای پایدار قابل‌دسترسی محاسبه می‌شود و از جدیدترین tag جلو می‌رود؛ مثال: اگر بالاترین نسخه `v2.17.603` باشد، candidate بعدی `2.17.604` خواهد بود. `versionCode` مشترک از SemVer ساخته می‌شود تا نسخهٔ جدیدتر کد بزرگ‌تری داشته باشد.

پس از موفقیت، Artifact با نامی شبیه `SchoolFinanceApp-release-<run_number>` در بخش Actions قابل دریافت است. این release از نوع prerelease است و workflow عمداً `latest` پایدار را تغییر نمی‌دهد.

## ۴) انتشار نسخهٔ پایدار

برای انتشار پایدار، یک tag جدید و عددی بسازید و push کنید، مانند:

```bash
git tag v2.17.604
git push origin v2.17.604
```

یا workflow `Publish Android Release APK` را دستی اجرا کنید و نسخهٔ عددی `MAJOR.MINOR.PATCH` جدیدتر از آخرین tag را وارد کنید. نسخهٔ تکراری، قدیمی، prerelease یا خارج از دامنهٔ Android `versionCode` رد می‌شود. اجرای دستی نسخهٔ جدید فایل tag را خودکار به Git اضافه نمی‌کند؛ آن اجرا Artifact می‌سازد، اما انتشار Release از مسیر tag انجام می‌شود.

## موارد مهم

- پیش از انتشار، `npm ci`, `npm test`, `npm run lint` و `npm run build` را اجرا کنید؛ CI همین کنترل‌ها و آزمون نسخه‌گذاری را اجرا می‌کند.
- `npm ci` از lockfile ثبت‌شده استفاده می‌کند. workflowها lockfile را در CI بازتولید نمی‌کنند.
- مهاجرت دستی Apps Script، انتشار web app و کار روی Google Sheet زنده بخشی از ساخت APK نیستند.
- آزمایش‌های sandbox این repo اثبات نمی‌کنند APK روی گوشی واقعی نصب شده یا sync/اعلان/SMS روی دستگاه کار کرده است؛ پذیرش دستگاه و سرور زنده جداگانه لازم است.
- تا پیش از تأیید نتیجهٔ Artifact و کلید امضا، APK امضانشده یا keystore را منتشر نکنید.
