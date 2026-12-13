// يعدّل مشروع أندرويد المُولَّد من Capacitor: دعم أندرويد TV، ملء الشاشة، تجاوز CORS، الأيقونات
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const app = path.join(root, 'android', 'app', 'src', 'main');
const res = path.join(app, 'res');
const resources = path.join(root, 'resources', 'android');

if (!fs.existsSync(app)) { console.error('مشروع android غير موجود. شغّل: npx cap add android'); process.exit(1); }

/* 1) AndroidManifest */
const mfPath = path.join(app, 'AndroidManifest.xml');
let mf = fs.readFileSync(mfPath, 'utf8');
if (!mf.includes('LEANBACK_LAUNCHER')) {
  mf = mf.replace('<category android:name="android.intent.category.LAUNCHER" />',
    '<category android:name="android.intent.category.LAUNCHER" />\n                <category android:name="android.intent.category.LEANBACK_LAUNCHER" />');
}
if (!mf.includes('android.software.leanback')) {
  mf = mf.replace('<application', `<uses-feature android:name="android.software.leanback" android:required="false" />
    <uses-feature android:name="android.hardware.touchscreen" android:required="false" />
    <uses-feature android:name="android.hardware.faketouch" android:required="false" />
    <application`);
}
if (!mf.includes('android:banner=')) mf = mf.replace('<application', '<application android:banner="@drawable/banner"');
if (!mf.includes('usesCleartextTraffic')) mf = mf.replace('<application', '<application android:usesCleartextTraffic="true"');
if (!mf.includes('windowSoftInputMode')) mf = mf.replace('android:name=".MainActivity"', 'android:name=".MainActivity" android:windowSoftInputMode="adjustResize"');
fs.writeFileSync(mfPath, mf);

/* 2) MainActivity.java */
const javaDir = path.join(app, 'java', 'com', 'r34', 'iptv');
fs.mkdirSync(javaDir, { recursive: true });
fs.copyFileSync(path.join(__dirname, 'MainActivity.java.txt'), path.join(javaDir, 'MainActivity.java'));

/* 3) الأيقونات والبانر والسبلاش */
let PImage;
const copy = (src, dest) => { fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.copyFileSync(src, dest); };
copy(path.join(resources, 'banner.png'), path.join(res, 'drawable', 'banner.png'));

// أيقونات بأحجام مختلفة مولدة مسبقاً (resources/android/mipmap-*)
const mm = path.join(resources, 'mipmap');
if (fs.existsSync(mm)) {
  for (const d of fs.readdirSync(mm)) {
    for (const f of fs.readdirSync(path.join(mm, d))) copy(path.join(mm, d, f), path.join(res, d, f));
  }
}
// خلفية الأيقونة المتكيفة داكنة
const bgXml = path.join(res, 'values', 'ic_launcher_background.xml');
if (fs.existsSync(bgXml)) fs.writeFileSync(bgXml, '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#070B14</color>\n</resources>\n');

// السبلاش: استبدال كل splash.png بصورة داكنة بسيطة
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name === 'splash.png') fs.copyFileSync(path.join(resources, 'splash.png'), p);
  }
})(res);

console.log('✔ تم تعديل مشروع أندرويد (TV + ملء الشاشة + CORS + أيقونات)');
