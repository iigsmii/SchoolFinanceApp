# راه‌اندازی همگام‌سازی Google Apps Script با GitHub

این پوشه برای **کپی واقعی پروژهٔ زندهٔ Apps Script** است. فایل
**SchoolFinanceApp_GoogleAppsScript_FINAL.gs** در ریشهٔ مخزن فعلاً فقط یک
نسخهٔ موجود در GitHub است؛ تا وقتی با پروژهٔ آنلاین مقایسه نشده، نباید آن را
به Google Apps Script ارسال کرد.

## ۱) شناسهٔ درست پروژه را بردارید

1. پروژهٔ Apps Script واقعی را در [script.google.com](https://script.google.com) باز کنید.
2. از چرخ‌دندهٔ **Project Settings / تنظیمات پروژه** وارد شوید.
3. در قسمت **IDs** مقدار **Script ID** را کپی کنید.

Script ID با شناسهٔ Google Sheet، شناسهٔ Deployment و آدرس وب‌اپی که به /exec
ختم می‌شود فرق دارد. فعلاً فقط Script ID لازم است؛ آن را در فایل عمومی یا چت
قرار ندهید.

## ۲) دسترسی API و OAuth را بررسی کنید

- فعال‌بودن Apps Script API در Google Cloud به‌تنهایی به معنی اجازهٔ مدیریت
  پروژه‌های اسکریپت نیست. در [تنظیمات کاربر Apps Script](https://script.google.com/home/usersettings)
  گزینهٔ دسترسی Google Apps Script API را نیز بررسی کنید.
- در Google Cloud Console همان پروژه‌ای که برای ابزار اتصال می‌سازید،
  **Apps Script API** را فعال کنید.
- برای احراز هویت، یک OAuth Client از نوع **Desktop application** بسازید.
  فایل JSON دانلودشده را با نامی مانند oauth-client.json در همین پوشه قرار دهید.
  این فایل محرمانه است و با .gitignore از Git حذف شده است.

## ۳) اجرا در Google Cloud Shell

برای جلوگیری از وابستگی به نسخهٔ قدیمی ویندوز، می‌توانید از
[Google Cloud Shell](https://shell.cloud.google.com) در مرورگر استفاده کنید.
نسخهٔ جاری clasp به Node.js 20 یا بالاتر نیاز دارد.

~~~bash
git clone https://github.com/iigsmii/SchoolFinanceApp.git
cd SchoolFinanceApp
git checkout setup/apps-script-clasp-sync
cd integrations/apps-script

node --version
npm install --global @google/clasp

# فایل OAuth Desktop Client را در همین پوشه قرار دهید.
clasp login --no-localhost --creds oauth-client.json

# به‌جای مقدار نمونه، Script ID واقعی پروژه را وارد کنید.
clasp clone-script "YOUR_SCRIPT_ID"
~~~

در ورود OAuth، حساب گوگلی را انتخاب کنید که مالک یا ویرایشگر پروژهٔ
SchoolFinanceApp است و دسترسی‌های درخواستی را خودتان در صفحهٔ رسمی گوگل بررسی کنید.

## ۴) قبل از Push چه چیزهایی باید بررسی شود؟

پس از Clone، فایل‌های واقعی پروژه شامل همهٔ فایل‌های .gs، .html و
manifest به این پوشه اضافه می‌شوند. سپس:

~~~bash
clasp show-file-status
git status --short
~~~

مطمئن شوید فایل‌های کد و appsscript.json در فهرست هستند و فایل‌های زیر
در Git قرار نگرفته‌اند:

- .clasp.json
- .clasprc.json
- oauth-client.json یا هر فایل حاوی OAuth Client Secret
- هر فایل token، credential، key یا .env

سپس فقط فایل‌های پروژه را به شاخهٔ فعلی اضافه و ارسال کنید:

~~~bash
git add integrations/apps-script
git status --short
git commit -m "Add live Apps Script source"
git push origin setup/apps-script-clasp-sync
~~~

## ۵) قانون ایمنی استقرار

- در این مرحله **clasp push اجرا نکنید**؛ Clone فقط نسخهٔ فعلی را دریافت می‌کند.
- ابتدا نسخهٔ Cloneشده با فایل قدیمی ریشهٔ مخزن مقایسه و پشتیبان‌گیری می‌شود.
- تغییرات کد پس از بازبینی و تأیید، جداگانه به Apps Script فرستاده می‌شوند.
- تغییر کد HEAD لزوماً نسخهٔ مستقرشدهٔ Web App را به‌روزرسانی نمی‌کند؛ Deployment
  جداگانه بررسی می‌شود.
- داده‌های مالی Google Sheets نباید برای همگام‌سازی کد به GitHub منتقل شوند.

## وضعیت فعلی

- پوشهٔ اتصال آماده شده است.
- کد زنده هنوز Clone نشده است.
- هیچ تغییری در پروژهٔ Apps Script یا داده‌های Google Sheets انجام نشده است.
