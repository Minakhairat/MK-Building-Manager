# MK Building Manager — نموذج عرض تفاعلي (MK-teck)

> **DEMO / NON-PRODUCTION:** نموذج واجهة تفاعلي باللغة العربية (`RTL`) يعمل ببيانات تجريبية داخل ذاكرة المتصفح فقط (دون Firebase أو خوادم خلفية أو مصادقة حقيقية).

## النشر المباشر على الإنترنت عبر GitHub Pages

المشروع مجهز بالكامل للنشر التلقائي عبر **GitHub Actions** من خلال الملف `.github/workflows/deploy-pages.yml` ومسار الأصول النسبي في `vite.config.ts` (يعمل مع أي اسم مستودع بدون تعديل).

### خطوات النشر:
1. أنشئ مستودعاً (Repository) جديداً على GitHub (مثلاً `mk-building-manager-demo`) واجعله **Public** (للاستضافة المجانية على GitHub Pages).
2. ارفع ملفات المشروع إلى فرع `main` (أو استخدم خيار **Export / Push to GitHub** من AI Studio مباشرة).
3. داخل المستودع على GitHub افتح:
   **Settings → Pages → Build and deployment → Source**
   واختر **GitHub Actions**.
4. افتح تبويب **Actions** وانتظر اكتمال تشغيل Workflow باسم **Deploy MK Building Manager Demo to GitHub Pages** (يستغرق نحو دقيقة، ويمكنك تشغيله يدوياً من زر **Run workflow**).
5. سيظهر رابط الموقع المباشر بصيغة:
   `https://<github-username>.github.io/<repo-name>/`

## التشغيل المحلي (اختياري)

```bash
npm install
npm run dev
```

للبناء الإنتاجي الثابت:

```bash
npm run build
npm run preview
```
