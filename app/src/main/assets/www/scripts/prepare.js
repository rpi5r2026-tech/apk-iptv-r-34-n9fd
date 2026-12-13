// يجهّز مجلد www: ملفات الواجهة + المكتبات محلياً (تعمل بدون إنترنت) + خط Tajawal
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const www = path.join(root, 'www');

fs.rmSync(www, { recursive: true, force: true });
fs.mkdirSync(www, { recursive: true });
for (const f of ['index.html', 'manifest.json', 'sw.js']) fs.copyFileSync(path.join(root, f), path.join(www, f));
for (const d of ['css', 'js', 'assets']) fs.cpSync(path.join(root, d), path.join(www, d), { recursive: true });

const vendor = path.join(www, 'js', 'vendor');
fs.mkdirSync(vendor, { recursive: true });
const nm = path.join(root, 'node_modules');
const libs = [
  ['hls.js/dist/hls.min.js', 'hls.min.js'],
  ['dashjs/dist/dash.all.min.js', 'dash.all.min.js'],
  ['mpegts.js/dist/mpegts.js', 'mpegts.js']
];
for (const [src, dest] of libs) {
  const p = path.join(nm, src);
  if (fs.existsSync(p)) fs.copyFileSync(p, path.join(vendor, dest));
  else console.warn('⚠ مكتبة غير موجودة (ستُحمَّل من الإنترنت عند الحاجة):', src);
}

// الخط محلياً
const fontDir = path.join(nm, '@fontsource', 'tajawal', 'files');
if (fs.existsSync(fontDir)) {
  const out = path.join(www, 'fonts');
  fs.mkdirSync(out, { recursive: true });
  let css = '';
  for (const w of [500, 700, 800, 900]) {
    for (const sub of ['arabic', 'latin']) {
      const name = `tajawal-${sub}-${w}-normal.woff2`;
      if (!fs.existsSync(path.join(fontDir, name))) continue;
      fs.copyFileSync(path.join(fontDir, name), path.join(out, name));
      const range = sub === 'arabic'
        ? 'U+0600-06FF,U+200C-200E,U+2010-2011,U+204F,U+2E41,U+FB50-FDFF,U+FE80-FEFC'
        : 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
      css += `@font-face{font-family:'Tajawal';font-weight:${w};font-display:swap;src:url(../fonts/${name}) format('woff2');unicode-range:${range};}\n`;
    }
  }
  fs.writeFileSync(path.join(www, 'css', 'fonts.css'), css);
}
console.log('✔ www جاهز');
