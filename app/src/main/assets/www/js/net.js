/**
 * R-34 Net — طبقة شبكة موحدة
 * - مهلة زمنية لكل طلب (بدل الانتظار للأبد)
 * - إعادة محاولة تلقائية
 * - دعم بروكسي اختياري (للنسخة على Raspberry Pi / المتصفح) لتجاوز CORS
 *   داخل تطبيق APK يتم تجاوز CORS أصلاً من الطبقة الأصلية (MainActivity).
 */
window.R34Net = (() => {
  const isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());

  // يمكن ضبطه من الإعدادات أو من config.js: window.R34_PROXY = 'https://my-pi.example.com'
  let autoProxy = '';
  // اكتشاف تلقائي: إذا كان التطبيق يعمل من سيرفر R-34 (Raspberry Pi) فالبروكسي متاح على نفس العنوان
  if (!isNative && /^https?:/.test(location.protocol)) {
    fetch('/proxy?url=', { cache: 'no-store' }).then((r) => {
      if (r.status === 400 && r.headers.get('access-control-allow-origin') === '*') autoProxy = location.origin;
    }).catch(() => {});
  }

  function proxyBase() {
    const fromSettings = window.R34Settings && window.R34Settings.get('proxyUrl');
    return (fromSettings || window.R34_PROXY || autoProxy || '').replace(/\/+$/, '');
  }

  function viaProxy(url) {
    const base = proxyBase();
    if (!base || isNative) return url;
    if (url.startsWith(base)) return url;
    if (!/^https?:/i.test(url)) return url;
    if (url.startsWith(location.origin) && !url.startsWith(base)) return url;
    return `${base}/proxy?url=${encodeURIComponent(url)}`;
  }

  async function fetchTimeout(url, { timeout = 30000, retries = 1, ...opts } = {}) {
    let lastErr;
    for (let attempt = 0; attempt <= retries; attempt++) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeout);
      try {
        const res = await fetch(viaProxy(url), { ...opts, signal: ctrl.signal });
        clearTimeout(timer);
        return res;
      } catch (err) {
        clearTimeout(timer);
        lastErr = err;
        if (attempt < retries) await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
      }
    }
    const aborted = lastErr && lastErr.name === 'AbortError';
    throw new Error(aborted
      ? 'انتهت مهلة الاتصال بالسيرفر — تحقق من الرابط أو الإنترنت'
      : 'تعذر الاتصال بالسيرفر (قد يكون محجوباً أو يمنع CORS)');
  }

  async function getJSON(url, opts) {
    const res = await fetchTimeout(url, opts);
    if (!res.ok) throw new Error(`السيرفر رد بخطأ ${res.status}`);
    const text = await res.text();
    try { return JSON.parse(text); }
    catch (_) { throw new Error('رد السيرفر ليس JSON صالح — تحقق من الرابط وبيانات الدخول'); }
  }

  async function getText(url, opts) {
    const res = await fetchTimeout(url, opts);
    if (!res.ok) throw new Error(`السيرفر رد بخطأ ${res.status}`);
    return res.text();
  }

  // Xtream EPG عناوين مشفرة base64 (UTF-8)
  function b64utf8(str = '') {
    try {
      const bin = atob(str);
      const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
      return new TextDecoder('utf-8').decode(bytes);
    } catch (_) {
      return str;
    }
  }

  return { isNative, fetchTimeout, getJSON, getText, b64utf8, viaProxy };
})();
