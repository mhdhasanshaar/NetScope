# دليل تشغيل NetScope من هاتف Android فقط (D-Link)

يوضح هذا الدليل كيفية تشغيل NetScope للوصول إلى **بيانات حقيقية من راوتر D-Link** باستخدام هاتف Android فقط، مع التمييز الواضح بين ما يعمل بدون محرك، وما يحتاج محركاً محلياً على الهاتف (Termux) أو تطبيقاً أصلياً (Capacitor).

---

## 1. مقارنة الصلاحيات والوظائف

| الميزة | متصفح الهاتف / PWA فقط | الهاتف + Termux (بدون كمبيوتر) | تطبيق Android عبر Capacitor + Native Plugins |
| :--- | :---: | :---: | :---: |
| عرض الواجهة / الوضع التجريبي / الإعدادات | متاح | متاح | متاح |
| اختبار سرعة الإنترنت | متاح (مقابل الخادم) | متاح | متاح |
| اكتشاف راوتر D-Link وتحديث الموديل و Firmware | لا (يُمنع Mixed Content و CORS) | متاح (عبر HNAP مباشرة) | متاح (عبر HttpClient أصلي) |
| قراءة الأجهزة المتصلة (IP / MAC / الاسم) | لا | متاح من راوتر D-Link | متاح من الراوتر + NSD/mDNS |
| حظر الأجهزة / إعادة تشغيل الراوتر | لا | متاح حسب دعم الموديل | متاح حسب دعم الموديل |
| قراءة جدول ARP / Ping الخام | لا | مقيد بدون Root في Android 10+ | مقيد بدون Root في Android 10+ |
| مراقبة مستمرة في الخلفية | لا | ممكن مع `termux-wake-lock` | الأفضل (Foreground Service) |

---

## 2. التشغيل السريع عبر Termux (بدون كمبيوتر أو Raspberry Pi)

1. ثبّت تطبيق **Termux** من **F-Droid** (نسخة متجر Google Play قديمة).
2. انقل مجلد المشروع إلى Termux (أو استنسخه عبر `git clone`) ثم نفّذ:
   ```bash
   bash scripts/termux-setup.sh
   ```
3. لتشغيل المحرك المحلي ومنع نومه:
   ```bash
   termux-wake-lock
   NODE_ENV=production npm run start
   ```
   > **ملاحظة:** لا تحتاج إدخال أي Environment Variables يدوياً. يتم توليد مفاتيح التشفير (`./data/.engine-key` و `./data/.engine-token`) تلقائياً بصلاحيات `0600`.
4. افتح Chrome على نفس الهاتف وادخل إلى:
   ```
   http://localhost:3000
   ```
5. من شاشة **الراوتر**:
   - اضغط **اكتشاف تلقائي** للبحث عن بوابة الشبكة (`192.168.0.1` أو `192.168.1.1`).
   - أنشئ رمز مرور مسؤول محلي (يُحفظ مشفّراً بخوارزمية `scrypt` لحماية أوامر الراوتر).
   - أدخل اسم المستخدم (`admin`) وكلمة مرور الراوتر ثم اضغط **حفظ واختبار الاتصال**.
   - بعد نجاح الاتصال، اضغط **مزامنة الأجهزة الآن** لقراءة الأجهزة المتصلة مباشرة من راوتر D-Link.

---

## 3. خيار تحويل التطبيق إلى Android APK عبر Capacitor

يوفر المشروع ملف `capacitor.config.ts` جاهزاً لتغليف الواجهة في تطبيق Android أصلي:

```bash
npm install @capacitor/core @capacitor/cli @capacitor/android
npm run build
npx cap add android
npx cap sync android
npx cap open android
```

### إضافات Native موصى بها لاحقاً لتجاوز قيود المتصفح:
- **`@capacitor/network` / Android `WifiManager`**: قراءة اسم الشبكة الحالية (SSID) وعنوان البوابة بدقة.
- **Android `NsdManager` (mDNS/Bonjour)**: اكتشاف الأجهزة والطابعات والتلفازات الذكية على الشبكة المحلية.
- **Foreground Service Plugin**: استمرار الفحص والتنبيهات في الخلفية عند إغلاق الشاشة.
- **Capacitor HTTP Native Plugin**: إرسال طلبات `HNAP` مباشرة إلى `http://192.168.0.1/HNAP1/` دون قيود CORS أو HTTPS.
- **حماية الشبكة**: احصر `network_security_config.xml` في Android ليسمح بـ HTTP غير المشفر فقط نحو نطاقات الشبكة الخاصة (`192.168.0.0/16`، `10.0.0.0/8`).
