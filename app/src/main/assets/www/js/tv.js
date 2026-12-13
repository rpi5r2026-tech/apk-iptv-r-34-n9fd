/**
 * R-34 TV — تنقل بالريموت (D-pad) + إدارة زر الرجوع
 * - التنقل المكاني بالأسهم بين الأزرار والبطاقات (Android TV / Fire TV / لوحة المفاتيح)
 * - طبقات (نوافذ / مشغل) تُغلق بزر الرجوع بدل الخروج من التطبيق
 */
window.R34Nav = (() => {
  const stack = [];
  let ignore = 0;

  function push(closeFn) {
    stack.push(closeFn);
    try { history.pushState({ r34: stack.length }, ''); } catch (_) {}
  }

  // إغلاق برمجي (بزر الواجهة) — يزيل المدخل من سجل المتصفح
  function pop(closeFn) {
    const i = stack.lastIndexOf(closeFn);
    if (i < 0) return;
    const wasTop = i === stack.length - 1;
    stack.splice(i, 1);
    if (wasTop) { ignore++; try { history.back(); } catch (_) { ignore--; } }
  }

  window.addEventListener('popstate', () => {
    if (ignore > 0) { ignore--; return; }
    const fn = stack.pop();
    if (fn) fn(true);
  });

  return { push, pop, depth: () => stack.length };
})();

(() => {
  const FOCUSABLE = 'button:not([disabled]), [tabindex="0"], input:not([type=hidden]):not([disabled]), select:not([disabled]), a[href]';
  const root = document.documentElement;

  /* ───── وضع التلفاز ───── */
  const ua = navigator.userAgent || '';
  const looksTV = /(Tizen|Web0S|SmartTV|SMART-TV|AFT[A-Z]|BRAVIA|CrKey|Android.*\bTV\b|HbbTV)/i.test(ua)
    || (navigator.maxTouchPoints === 0 && /Android/i.test(ua));
  if (looksTV) root.classList.add('tv-mode');

  const markKbd = () => root.classList.add('kbd-nav');
  const unmarkKbd = () => root.classList.remove('kbd-nav');
  window.addEventListener('pointerdown', unmarkKbd, true);

  function visible(elm) {
    const r = elm.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const cs = getComputedStyle(elm);
    return cs.visibility !== 'hidden' && cs.display !== 'none';
  }

  // النطاق النشط: أعلى طبقة مفتوحة
  function activeScope() {
    const player = document.getElementById('playerModal');
    if (player && player.classList.contains('open')) {
      const panel = player.querySelector('.side-panel.open');
      if (panel) return panel;
      return document.getElementById('playerOverlay');
    }
    const modals = Array.from(document.querySelectorAll('.modal-backdrop.open'));
    if (modals.length) return modals[modals.length - 1].querySelector('.modal-card') || modals[modals.length - 1];
    const sidebar = document.getElementById('sidebar');
    if (sidebar && sidebar.classList.contains('open')) return sidebar;
    return document.querySelector('.app-shell');
  }

  function candidates(scope) {
    return Array.from(scope.querySelectorAll(FOCUSABLE)).filter(visible);
  }

  function center(r) { return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }

  function pickNext(from, list, dir) {
    const fr = from.getBoundingClientRect();
    const fc = center(fr);
    let best = null;
    let bestScore = Infinity;
    for (const c of list) {
      if (c === from) continue;
      const r = c.getBoundingClientRect();
      const cc = center(r);
      const dx = cc.x - fc.x;
      const dy = cc.y - fc.y;
      let primary;
      let ortho;
      let ok;
      if (dir === 'ArrowRight') { ok = r.left >= fr.right - fr.width * 0.5 && dx > 4; primary = Math.max(0, r.left - fr.right); ortho = Math.abs(dy); }
      else if (dir === 'ArrowLeft') { ok = r.right <= fr.left + fr.width * 0.5 && dx < -4; primary = Math.max(0, fr.left - r.right); ortho = Math.abs(dy); }
      else if (dir === 'ArrowDown') { ok = r.top >= fr.bottom - fr.height * 0.5 && dy > 4; primary = Math.max(0, r.top - fr.bottom); ortho = Math.abs(dx); }
      else { ok = r.bottom <= fr.top + fr.height * 0.5 && dy < -4; primary = Math.max(0, fr.top - r.bottom); ortho = Math.abs(dx); }
      if (!ok) continue;
      const score = primary + ortho * 2.2;
      if (score < bestScore) { bestScore = score; best = c; }
    }
    return best;
  }

  function focusEl(elm) {
    elm.focus({ preventScroll: true });
    elm.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  document.addEventListener('keydown', (e) => {
    const k = e.key;
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(k)) return;
    if (e.ctrlKey || e.altKey || e.metaKey) return;

    const active = document.activeElement;
    const tag = active ? active.tagName.toLowerCase() : '';
    // داخل حقول الكتابة: اليمين/اليسار للمؤشر، أعلى/أسفل تغادر الحقل
    if (tag === 'input' && (k === 'ArrowLeft' || k === 'ArrowRight') && active.type !== 'range') return;
    if (tag === 'select' && (k === 'ArrowUp' || k === 'ArrowDown')) {
      // القائمة المنسدلة تستخدم الأسهم لتغيير الاختيار عند فتحها — نتركها
      return;
    }
    if (tag === 'input' && active.type === 'range' && (k === 'ArrowLeft' || k === 'ArrowRight')) return;

    markKbd();
    const scope = activeScope();
    if (!scope) return;
    const list = candidates(scope);
    if (!list.length) return;

    const inScope = active && scope.contains(active) && list.includes(active);
    if (!inScope) {
      e.preventDefault();
      const first = list.find((c) => c.classList.contains('media-card')) || list.find((c) => c.classList.contains('on')) || list[0];
      focusEl(first);
      return;
    }

    const next = pickNext(active, list, k);
    e.preventDefault();
    if (next) {
      focusEl(next);
    } else if (k === 'ArrowDown' || k === 'ArrowUp') {
      // لا يوجد عنصر في الاتجاه — مرّر المحتوى
      const sc = active.closest('.content-scroll, .panel-list, .modal-body');
      if (sc) sc.scrollBy({ top: k === 'ArrowDown' ? 240 : -240 });
    }
  });

  // Enter على عناصر div القابلة للتركيز
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const a = document.activeElement;
    if (a && a.matches('[tabindex="0"]:not(input):not(button):not(select)') && !a.classList.contains('media-card')) a.click();
  });

  // Escape / Back: إغلاق أعلى نافذة (ما عدا المشغل فهو يتولى ذلك بنفسه)
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' && e.key !== 'GoBack' && e.key !== 'BrowserBack') return;
    if (document.getElementById('playerModal').classList.contains('open')) return;
    const modals = Array.from(document.querySelectorAll('.modal-backdrop.open'));
    if (modals.length) {
      e.preventDefault();
      const top = modals[modals.length - 1];
      const closeBtn = top.querySelector('.modal-head .btn');
      closeBtn && closeBtn.click();
      return;
    }
    const sb = document.getElementById('sidebar');
    if (sb && sb.classList.contains('open')) { sb.classList.remove('open'); e.preventDefault(); }
  });
})();
