/**
 * R-34 Settings — إعدادات التطبيق (محفوظة محلياً)
 */
window.R34Settings = (() => {
  const KEY = 'R34_SETTINGS_V1';
  const defaults = {
    autoNext: true,        // تشغيل الحلقة التالية تلقائياً
    resume: true,          // استئناف المشاهدة
    uiScale: 'auto',       // auto | 1 | 1.15 | 1.3
    defaultAspect: 'contain',
    hideAdult: true,       // إخفاء الأقسام غير المناسبة
    pin: '',               // رمز قفل اختياري (4 أرقام)
    proxyUrl: '',          // بروكسي للمتصفح فقط
    liveFormat: 'm3u8',    // m3u8 | ts (لبعض سيرفرات Xtream)
    reopenLast: false      // فتح آخر قناة عند التشغيل
  };

  let data = { ...defaults };
  try { data = { ...defaults, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch (_) {}

  const listeners = [];
  function get(k) { return data[k]; }
  function set(k, v) {
    data[k] = v;
    try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (_) {}
    listeners.forEach((fn) => fn(k, v));
    if (k === 'uiScale') applyScale();
  }
  function onChange(fn) { listeners.push(fn); }

  function applyScale() {
    const v = data.uiScale;
    let scale = 1;
    if (v === 'auto') {
      // الشاشات الكبيرة (التلفاز) تحتاج واجهة أكبر
      const w = Math.max(screen.width, screen.height);
      scale = w >= 1900 && !matchMedia('(pointer:fine)').matches ? 1.25 : 1;
    } else {
      scale = Number(v) || 1;
    }
    document.documentElement.style.fontSize = `${16 * scale}px`;
    document.documentElement.style.setProperty('--ui-scale', String(scale));
  }

  function bindModal() {
    const modal = document.getElementById('settingsModal');
    if (!modal) return;
    const bindings = modal.querySelectorAll('[data-setting]');
    bindings.forEach((input) => {
      const key = input.dataset.setting;
      if (input.type === 'checkbox') input.checked = !!data[key];
      else input.value = data[key] ?? '';
      input.addEventListener('change', () => {
        if (key === 'hideAdult' && !input.checked && data.pin) {
          const entered = prompt('أدخل رمز القفل لإظهار كل الأقسام:');
          if (entered !== data.pin) {
            input.checked = true;
            window.R34Toast && window.R34Toast('رمز القفل غير صحيح');
            return;
          }
        }
        if (key === 'pin') {
          const v = input.value.replace(/\D/g, '').slice(0, 4);
          input.value = v;
          set(key, v);
          window.R34Toast && window.R34Toast(v ? 'تم حفظ رمز القفل' : 'تم إلغاء رمز القفل');
          return;
        }
        set(key, input.type === 'checkbox' ? input.checked : input.value.trim());
      });
    });
  }

  function init() {
    applyScale();
    bindModal();
  }

  return { get, set, onChange, init };
})();
