/**
 * R-34 IPTV — Main App Controller (v2)
 * - يحفظ آخر اشتراك ويفتحه فوراً من الذاكرة (ثم يحدّث بالخلفية)
 * - عرض تدريجي للقوائم الضخمة (بدون تجميد)
 * - متابعة المشاهدة، مواسم الحلقات، زر الرجوع، التنقل بالريموت
 */
(() => {
  const $ = (id) => document.getElementById(id);
  const V = () => window.R34Vault;
  const ADULT_RE = /(xxx|adult|porn|18\s*\+|\+\s*18|\bsex|للكبار|اباحي|إباحي|عاري)/i;
  const CACHE_MAX_AGE = 6 * 3600 * 1000;

  const state = {
    view: 'home',
    allItems: [],
    catalog: [],
    activeSubName: 'الباقة التجريبية 4K',
    activeCategory: 'الكل',
    activeFavFolder: 'الكل',
    only4KFilter: false,
    searchTypeFilter: 'all',
    pool: null,
    returnFocus: null
  };

  /* ───────── أدوات ───────── */
  function toast(msg) {
    const stack = $('toastStack');
    while (stack.children.length >= 3) stack.firstChild.remove();
    const div = document.createElement('div');
    div.className = 'toast';
    div.textContent = msg;
    stack.appendChild(div);
    setTimeout(() => div.remove(), 3600);
  }
  window.R34Toast = toast;

  function escapeHtml(str = '') {
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function showLoading(msg) { $('loadingMsg').textContent = msg; $('loadingCard').classList.add('show'); }
  function hideLoading() { $('loadingCard').classList.remove('show'); }

  const modalClosers = {};
  function openModal(id) {
    const m = $(id);
    if (m.classList.contains('open')) return;
    m.classList.add('open');
    const closer = (fromNav) => {
      m.classList.remove('open');
      if (fromNav !== true) window.R34Nav.pop(closer);
    };
    modalClosers[id] = closer;
    window.R34Nav.push(closer);
    setTimeout(() => {
      const f = m.querySelector('input:not([type=checkbox]), button, select');
      f && document.documentElement.classList.contains('kbd-nav') && f.focus();
    }, 60);
  }
  function closeModal(id) { modalClosers[id] && modalClosers[id](); }

  /* ───────── الكتالوج ───────── */
  function applyFilters() {
    const hide = window.R34Settings.get('hideAdult');
    state.catalog = hide ? state.allItems.filter((i) => !ADULT_RE.test(i.category || '')) : state.allItems;
    state.pool = null;
  }

  function setCatalog(items, subName) {
    state.allItems = items;
    if (subName) state.activeSubName = subName;
    state.activeCategory = 'الكل';
    applyFilters();
    updateSidebarBadges();
    renderView();
  }

  const cacheKey = (id) => 'R34_CATALOG_' + id;
  async function saveCache(subId, items) { await V().kvSet(cacheKey(subId), { ts: Date.now(), items }); }

  function updateSidebarBadges() {
    const c = { live: 0, movie: 0, series: 0 };
    state.catalog.forEach((i) => { if (c[i.type] !== undefined) c[i.type]++; });
    $('badgeLive').textContent = c.live;
    $('badgeMovies').textContent = c.movie;
    $('badgeSeries').textContent = c.series;
    $('badgeFav').textContent = V().getFavorites().length;
    $('activeSubName').textContent = state.activeSubName;
    $('activeSubMeta').textContent = `${state.catalog.length} قناة ومحتوى`;
  }

  /* ───────── البطاقات ───────── */
  function progressPct(item) {
    if (!item.url || item.type === 'live') return 0;
    const p = V().getProgress(item.url);
    return p && p.duration ? Math.round((p.currentTime / p.duration) * 100) : 0;
  }

  function renderCard(item, opts = {}) {
    const saved = V().isFavorite(item);
    const isPoster = item.type === 'movie' || item.type === 'series';
    const q = (item.quality || 'HD').toUpperCase();
    const qClass = (q === '4K' || q === 'UHD') ? 'uhd' : (q === 'FHD' ? 'fhd' : '');
    const initials = (item.name || 'R34').slice(0, 6);
    const pct = progressPct(item);

    const card = document.createElement('div');
    card.className = 'media-card';
    card.tabIndex = 0;
    card.innerHTML = `
      <div class="card-thumb ${isPoster ? 'poster' : ''}">
        ${item.logo
          ? `<img src="${escapeHtml(item.logo)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">`
          : `<div class="thumb-fallback">${escapeHtml(initials)}</div>`}
        <span class="quality-tag ${qClass}">${escapeHtml(q)}</span>
        <button class="fav-heart-btn ${saved ? 'saved' : ''}" aria-label="مفضلة">${saved ? '❤' : '♡'}</button>
        ${pct > 2 && pct < 97 ? `<div class="card-progress"><i style="width:${pct}%"></i></div>` : ''}
      </div>
      <div class="card-body">
        <div class="card-title">${escapeHtml(item.name)}</div>
        <div class="card-sub">${escapeHtml(item.category || 'عام')} ${item.type === 'series' ? '• مسلسل' : item.type === 'movie' ? '• فيلم' : '• مباشر'}</div>
        ${opts.fav ? `
          <span class="relink-badge ${item.relinked ? 'ok' : 'cached'}">${item.relinked ? '✓' : '★'} ${escapeHtml(item.relinkLabel || '')}</span>
          <select class="ctrl-select fav-folder-sel" style="margin-top:6px;padding:4px 8px;font-size:11px">
            ${V().getFolders().map((fl) => `<option value="${escapeHtml(fl)}" ${(item.folder || 'الكل') === fl ? 'selected' : ''}>📁 ${escapeHtml(fl)}</option>`).join('')}
          </select>` : ''}
      </div>`;

    const folderSel = card.querySelector('.fav-folder-sel');
    if (folderSel) {
      folderSel.addEventListener('click', (e) => e.stopPropagation());
      folderSel.addEventListener('keydown', (e) => e.stopPropagation());
      folderSel.addEventListener('change', (e) => {
        e.stopPropagation();
        V().updateFavoriteFolder(item.id, folderSel.value);
        toast(`تم نقل "${item.name}" إلى "${folderSel.value}"`);
        renderView();
      });
    }

    const heart = card.querySelector('.fav-heart-btn');
    heart.addEventListener('click', (e) => {
      e.stopPropagation();
      const res = V().toggleFavorite(item);
      heart.classList.toggle('saved', res.saved);
      heart.textContent = res.saved ? '❤' : '♡';
      toast(res.saved ? `تم حفظ "${item.name}" في المفضلة` : `تمت إزالة "${item.name}"`);
      updateSidebarBadges();
      if (state.view === 'favorites' && !res.saved) renderView();
    });

    card.addEventListener('click', () => { state.returnFocus = card; handleItemClick(item, opts.list); });
    card.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); card.click(); } });
    return card;
  }

  function buildCtx(item, list) {
    if (item.type === 'live') {
      const l = (list && list.length ? list : [item]).filter((x) => x.type === 'live');
      let idx = l.findIndex((x) => x.id === item.id);
      if (idx < 0) { l.unshift(item); idx = 0; }
      return { list: l, index: idx, kind: 'channels' };
    }
    return { list: [item], index: 0, kind: 'single' };
  }

  function handleItemClick(item, list) {
    if (item.type === 'series' && !item.url) openSeriesModal(item);
    else window.R34Player.open(item, buildCtx(item, list));
  }

  /* ───────── المسلسلات ───────── */
  async function openSeriesModal(series) {
    const titleEl = $('seriesModalTitle');
    const bodyEl = $('seriesModalBody');
    titleEl.textContent = series.name;
    bodyEl.innerHTML = '<p style="color:var(--text-muted)">جاري تحميل الحلقات...</p>';
    openModal('seriesModal');

    try {
      const episodes = await window.R34Parser.fetchXtreamSeriesEpisodes(series);
      if (!episodes.length) {
        if (series.url) { closeModal('seriesModal'); window.R34Player.open(series, buildCtx(series)); return; }
        bodyEl.innerHTML = '<p>لا توجد حلقات متاحة لهذا المسلسل حالياً.</p>';
        return;
      }
      const epItems = episodes.map((ep) => ({
        id: `${series.id}_${ep.season}_${ep.episodeNum}`,
        name: `${series.name} — ${ep.title}`,
        url: ep.url, type: 'series', logo: series.logo, category: series.category,
        quality: series.quality, num: ep.episodeNum, season: ep.season
      }));
      const seasons = Array.from(new Set(episodes.map((e) => e.season)));
      let activeSeason = seasons[0];

      const draw = () => {
        bodyEl.innerHTML = `
          ${series.plot ? `<p style="color:var(--text-muted);line-height:1.7;margin-bottom:10px">${escapeHtml(series.plot)}</p>` : ''}
          ${seasons.length > 1 ? `<div class="category-strip" id="seasonStrip"></div>` : ''}
          <div style="display:flex;flex-direction:column;gap:8px" id="epListWrap"></div>`;
        const strip = bodyEl.querySelector('#seasonStrip');
        if (strip) {
          seasons.forEach((s) => {
            const b = document.createElement('button');
            b.className = `cat-pill ${s === activeSeason ? 'active' : ''}`;
            b.textContent = `الموسم ${s}`;
            b.addEventListener('click', () => { activeSeason = s; draw(); });
            strip.appendChild(b);
          });
        }
        const wrap = bodyEl.querySelector('#epListWrap');
        epItems.forEach((it, idx) => {
          if (it.season !== activeSeason) return;
          const pct = progressPct(it);
          const btn = document.createElement('button');
          btn.className = 'btn';
          btn.style.justifyContent = 'space-between';
          btn.innerHTML = `<span>${pct >= 95 ? '✓' : '▶'} ${escapeHtml(episodes[idx].title)}</span><span style="color:var(--accent)">${pct > 2 && pct < 95 ? pct + '%' : (episodes[idx].duration || '')}</span>`;
          btn.addEventListener('click', () => {
            closeModal('seriesModal');
            window.R34Player.open(it, { list: epItems, index: idx, kind: 'episodes' });
          });
          wrap.appendChild(btn);
        });
      };
      draw();
    } catch (err) {
      bodyEl.innerHTML = `<p style="color:var(--danger)">تعذر جلب الحلقات: ${escapeHtml(err.message)}</p>`;
    }
  }

  /* ───────── العرض ───────── */
  function renderGrid(area, items, opts = {}) {
    const grid = document.createElement('div');
    grid.className = 'media-grid';
    const sentinel = document.createElement('div');
    sentinel.className = 'load-sentinel';
    grid.appendChild(sentinel);
    area.appendChild(grid);
    const STEP = matchMedia('(max-width: 900px)').matches ? 36 : 60;
    let shown = 0;
    const cardOpts = { ...opts, list: items };
    let io = null;

    const more = () => {
      const end = Math.min(items.length, shown + STEP);
      const frag = document.createDocumentFragment();
      for (let i = shown; i < end; i++) frag.appendChild(renderCard(items[i], cardOpts));
      grid.insertBefore(frag, sentinel);
      shown = end;
      if (shown >= items.length) { io && io.disconnect(); sentinel.remove(); }
      else if (io) { io.unobserve(sentinel); io.observe(sentinel); }
    };
    if ('IntersectionObserver' in window) {
      io = new IntersectionObserver((en) => { if (en[0].isIntersecting) more(); }, { root: $('contentArea'), rootMargin: '700px' });
      more();
      if (io && shown < items.length) io.observe(sentinel);
    } else {
      items.slice(0, 300).forEach((it) => grid.insertBefore(renderCard(it, cardOpts), sentinel));
    }
    return grid;
  }

  function renderCategoryBar(items, container) {
    const counts = new Map();
    items.forEach((i) => { const c = i.category || 'عام'; counts.set(c, (counts.get(c) || 0) + 1); });
    const cats = ['الكل', ...Array.from(counts.keys()).slice(0, 400)];
    if (!cats.includes(state.activeCategory)) state.activeCategory = 'الكل';
    const strip = document.createElement('div');
    strip.className = 'category-strip';
    cats.forEach((c) => {
      const btn = document.createElement('button');
      btn.className = `cat-pill ${state.activeCategory === c ? 'active' : ''}`;
      btn.textContent = c === 'الكل' ? c : `${c} (${counts.get(c)})`;
      btn.addEventListener('click', () => { state.activeCategory = c; renderView(); });
      strip.appendChild(btn);
    });
    container.appendChild(strip);
    const act = strip.querySelector('.active');
    act && act.scrollIntoView({ inline: 'center', block: 'nearest' });
  }

  function setView(view) {
    state.view = view;
    state.activeCategory = 'الكل';
    $('sidebar').classList.remove('open');
    renderView();
  }

  function renderView() {
    const area = $('contentArea');
    area.innerHTML = '';
    document.querySelectorAll('.nav-btn, .bottom-nav button').forEach((b) => b.classList.toggle('active', b.dataset.view === state.view));

    if (state.view === 'home') return renderHome(area);
    if (state.view === 'favorites') return renderFavorites(area);
    if (state.view === 'history') return renderHistory(area);

    const typeMap = { live: 'live', movies: 'movie', series: 'series' };
    const titleMap = { live: '📡 البث المباشر', movies: '🎬 الأفلام', series: '📺 المسلسلات' };
    let items = state.catalog.filter((i) => i.type === typeMap[state.view]);
    if (state.only4KFilter) items = items.filter((i) => ['4K', 'UHD'].includes((i.quality || '').toUpperCase()));

    const head = document.createElement('div');
    head.className = 'section-head';
    head.innerHTML = `
      <div class="section-title">${titleMap[state.view]} <span style="font-size:14px;color:var(--text-muted)">(${items.length})</span></div>
      <button class="btn ${state.only4KFilter ? 'btn-primary' : ''}" id="toggle4KBtn">🔥 4K فقط</button>`;
    area.appendChild(head);
    head.querySelector('#toggle4KBtn').addEventListener('click', () => { state.only4KFilter = !state.only4KFilter; renderView(); });

    renderCategoryBar(items, area);
    const filtered = state.activeCategory === 'الكل' ? items : items.filter((i) => (i.category || 'عام') === state.activeCategory);

    if (!filtered.length) {
      area.insertAdjacentHTML('beforeend', `
        <div class="empty-state">
          <h3>لا يوجد محتوى في هذا القسم</h3>
          <p>أضف اشتراك Xtream أو ملف M3U من زر الاشتراكات.</p>
          <button class="btn btn-primary" id="emptyAddSub">➕ إضافة اشتراك</button>
        </div>`);
      $('emptyAddSub').addEventListener('click', openSubModal);
      return;
    }
    renderGrid(area, filtered);
  }

  function continueItems() {
    const seen = new Set();
    const out = [];
    for (const it of V().getHistory()) {
      if (it.type === 'live' || !it.url || seen.has(it.url)) continue;
      seen.add(it.url);
      const pct = progressPct(it);
      if (pct > 2 && pct < 95) out.push(it);
      if (out.length >= 12) break;
    }
    return out;
  }

  function fillContinueRow() {
    const box = $('continueRow');
    if (!box) return;
    const items = continueItems();
    box.innerHTML = '';
    if (!items.length) return;
    box.insertAdjacentHTML('beforeend', '<div class="section-head"><div class="section-title">▶️ تابع المشاهدة</div></div>');
    const grid = document.createElement('div');
    grid.className = 'media-grid';
    grid.style.marginBottom = '26px';
    items.forEach((it) => grid.appendChild(renderCard(it, { list: items })));
    box.appendChild(grid);
  }

  function renderHome(area) {
    const resolvedFavs = V().resolveFavoritesAgainstCatalog(state.catalog);
    const uhd = state.catalog.filter((i) => ['4K', 'UHD'].includes((i.quality || '').toUpperCase()));

    const hero = document.createElement('div');
    hero.className = 'hero-banner';
    hero.innerHTML = `
      <div>
        <h2>أهلاً بك في <span style="color:var(--accent)">R-34 IPTV</span></h2>
        <p>بث مباشر وأفلام ومسلسلات بأقصى جودة، مع بحث ذكي ومفضلة دائمة لا تضيع عند تجديد الاشتراك.</p>
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        <button class="btn btn-primary" id="heroAddSub">➕ ربط اشتراك</button>
        <button class="btn btn-success" id="heroBackup">💾 نسخ احتياطي للمفضلة</button>
      </div>`;
    area.appendChild(hero);
    hero.querySelector('#heroAddSub').addEventListener('click', openSubModal);
    hero.querySelector('#heroBackup').addEventListener('click', () => { V().exportBackup(); toast('تم تنزيل النسخة الاحتياطية'); });

    const stats = document.createElement('div');
    stats.className = 'stats-grid';
    stats.innerHTML = `
      <div class="stat-card"><div class="stat-label">القنوات والمحتوى</div><div class="stat-val">${state.catalog.length}</div></div>
      <div class="stat-card"><div class="stat-label">محتوى 4K</div><div class="stat-val" style="color:var(--accent)">${uhd.length}</div></div>
      <div class="stat-card"><div class="stat-label">مفضلتك</div><div class="stat-val" style="color:var(--success)">${resolvedFavs.length}</div></div>
      <div class="stat-card"><div class="stat-label">الاشتراك</div><div class="stat-val" style="font-size:15px;margin-top:8px">${escapeHtml(state.activeSubName)}</div></div>`;
    area.appendChild(stats);

    const cont = document.createElement('div');
    cont.id = 'continueRow';
    area.appendChild(cont);
    fillContinueRow();

    if (resolvedFavs.length) {
      area.insertAdjacentHTML('beforeend', '<div class="section-head"><div class="section-title">❤️ مفضلتك</div></div>');
      const g = document.createElement('div');
      g.className = 'media-grid';
      g.style.marginBottom = '26px';
      const favs = resolvedFavs.slice(0, 8);
      favs.forEach((it) => g.appendChild(renderCard(it, { fav: true, list: resolvedFavs })));
      area.appendChild(g);
    }

    area.insertAdjacentHTML('beforeend', '<div class="section-head"><div class="section-title">🔥 مختارات</div></div>');
    const picks = (uhd.length >= 6 ? uhd : state.catalog).slice(0, 12);
    const g2 = document.createElement('div');
    g2.className = 'media-grid';
    picks.forEach((it) => g2.appendChild(renderCard(it, { list: picks })));
    area.appendChild(g2);
  }

  function renderFavorites(area) {
    const resolved = V().resolveFavoritesAgainstCatalog(state.catalog);
    const folders = V().getFolders();

    const head = document.createElement('div');
    head.className = 'section-head';
    head.innerHTML = `
      <div>
        <div class="section-title">🔒 المفضلة الدائمة (${resolved.length})</div>
        <p style="font-size:13px;color:var(--text-muted);margin-top:4px">محفوظة داخل التطبيق مستقلة عن الاشتراك، وتُعاد قنواتك تلقائياً عند تغيير السيرفر.</p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn btn-success" id="favExportBtn">⬇ تصدير</button>
        <button class="btn" id="favImportBtn">⬆ استيراد</button>
        <input type="file" id="favImportInput" accept=".json" style="display:none">
      </div>`;
    area.appendChild(head);
    head.querySelector('#favExportBtn').addEventListener('click', () => { V().exportBackup(); toast('تم تصدير النسخة الاحتياطية'); });
    const importInput = head.querySelector('#favImportInput');
    head.querySelector('#favImportBtn').addEventListener('click', () => importInput.click());
    importInput.addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      try {
        const res = V().importBackup(await f.text());
        toast(`تم استيراد ${res.added} عنصر جديد (الإجمالي: ${res.total})`);
        updateSidebarBadges();
        renderView();
      } catch (err) { toast(err.message); }
    });

    const strip = document.createElement('div');
    strip.className = 'category-strip';
    folders.forEach((f) => {
      const b = document.createElement('button');
      b.className = `cat-pill ${state.activeFavFolder === f ? 'active' : ''}`;
      b.textContent = f;
      b.addEventListener('click', () => { state.activeFavFolder = f; renderView(); });
      strip.appendChild(b);
    });
    const add = document.createElement('button');
    add.className = 'cat-pill';
    add.style.borderStyle = 'dashed';
    add.textContent = '➕ مجلد جديد';
    add.addEventListener('click', () => {
      const name = prompt('اسم مجلد المفضلة الجديد:');
      if (name && name.trim()) {
        V().addFolder(name.trim());
        state.activeFavFolder = name.trim();
        renderView();
      }
    });
    strip.appendChild(add);
    area.appendChild(strip);

    const list = state.activeFavFolder === 'الكل' ? resolved : resolved.filter((x) => (x.folder || 'الكل') === state.activeFavFolder);
    if (!list.length) {
      area.insertAdjacentHTML('beforeend', '<div class="empty-state"><h3>لا توجد عناصر هنا</h3><p>اضغط ♡ على أي قناة أو فيلم أو مسلسل لحفظه.</p></div>');
      return;
    }
    renderGrid(area, list, { fav: true });
  }

  function renderHistory(area) {
    const hist = V().getHistory();
    area.insertAdjacentHTML('beforeend', `<div class="section-head"><div class="section-title">🕒 آخر ما شاهدته (${hist.length})</div></div>`);
    if (!hist.length) {
      area.insertAdjacentHTML('beforeend', '<div class="empty-state"><h3>لم تشاهد شيئاً بعد</h3><p>ستظهر هنا آخر القنوات والأفلام.</p></div>');
      return;
    }
    renderGrid(area, hist);
  }

  /* ───────── البحث ───────── */
  function getPool() {
    if (!state.pool) {
      const favs = V().resolveFavoritesAgainstCatalog(state.catalog).filter((f) => !f.relinked);
      state.pool = favs.length ? [...state.catalog, ...favs] : state.catalog;
    }
    return state.pool;
  }

  function initSmartSearch() {
    const input = $('smartSearchInput');
    const dropdown = $('searchDropdown');
    const clearBtn = $('clearSearchBtn');
    const voiceBtn = $('voiceSearchBtn');
    let timer = null;

    function renderDropdown() {
      const q = input.value.trim();
      const recents = window.R34Search.getRecentSearches();
      const chip = (sf, label) => `<span class="chip ${state.searchTypeFilter === sf ? 'active' : ''}" data-sf="${sf}" tabindex="0">${label}</span>`;
      let html = `<div class="search-chips">${chip('all', 'الكل')}${chip('live', '📡 مباشر')}${chip('movie', '🎬 أفلام')}${chip('series', '📺 مسلسلات')}
        <span class="chip" data-quick="4K" tabindex="0">🔥 4K</span><span class="chip" data-quick="رياضة" tabindex="0">⚽ رياضة</span></div>`;
      let results = [];
      if (!q) {
        if (recents.length) {
          html += '<div style="font-size:12px;color:var(--text-muted);margin:6px 0">آخر عمليات البحث:</div><div class="search-chips">';
          recents.forEach((r) => { html += `<span class="chip" data-quick="${escapeHtml(r)}" tabindex="0">🕒 ${escapeHtml(r)}</span>`; });
          html += '</div>';
        } else {
          html += '<div style="font-size:13px;color:var(--text-muted);padding:8px">اكتب اسم قناة أو فيلم أو مسلسل...</div>';
        }
      } else {
        results = window.R34Search.search(q, getPool(), { type: state.searchTypeFilter, limit: 25 });
        if (!results.length) html += `<div style="padding:14px;text-align:center;color:var(--text-muted)">لا توجد نتائج لـ "${escapeHtml(q)}"</div>`;
        else {
          html += `<div style="font-size:12px;color:var(--accent);margin-bottom:6px">${results.length} نتيجة:</div>`;
          results.forEach((item, idx) => {
            const icon = item.type === 'live' ? '📡' : item.type === 'movie' ? '🎬' : '📺';
            html += `<div class="search-result-row" data-idx="${idx}" tabindex="0">
              <div><div style="font-weight:800;font-size:14px">${icon} ${escapeHtml(item.name)}</div>
              <div style="font-size:11px;color:var(--text-muted)">${escapeHtml(item.category || 'عام')}</div></div>
              <span class="quality-tag ${['4K', 'UHD'].includes((item.quality || '').toUpperCase()) ? 'uhd' : ''}" style="position:static">${escapeHtml(item.quality || 'HD')}</span></div>`;
          });
        }
      }
      dropdown.innerHTML = html;

      dropdown.querySelectorAll('.search-result-row').forEach((row) => {
        const go = () => {
          const item = results[Number(row.dataset.idx)];
          window.R34Search.saveRecentSearch(q);
          dropdown.classList.remove('open');
          input.blur();
          handleItemClick(item, results);
        };
        row.addEventListener('click', go);
        row.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
      });
      dropdown.querySelectorAll('[data-sf]').forEach((c) => {
        const go = () => { state.searchTypeFilter = c.dataset.sf; renderDropdown(); };
        c.addEventListener('click', go);
        c.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
      });
      dropdown.querySelectorAll('[data-quick]').forEach((c) => {
        const go = () => { input.value = c.dataset.quick; renderDropdown(); };
        c.addEventListener('click', go);
        c.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
      });
    }

    input.addEventListener('focus', () => { dropdown.classList.add('open'); renderDropdown(); });
    input.addEventListener('input', () => {
      dropdown.classList.add('open');
      clearTimeout(timer);
      timer = setTimeout(renderDropdown, 160); // تأخير بسيط لتخفيف الحمل مع القوائم الكبيرة
    });
    clearBtn.addEventListener('click', () => { input.value = ''; renderDropdown(); input.focus(); });
    voiceBtn.addEventListener('click', () => {
      const ok = window.R34Search.startVoiceSearch(
        (text) => { input.value = text; dropdown.classList.add('open'); renderDropdown(); },
        (listening) => voiceBtn.classList.toggle('listening', listening)
      );
      if (!ok) toast('البحث الصوتي غير مدعوم على هذا الجهاز');
    });
    document.addEventListener('click', (e) => { if (!e.target.closest('.smart-search-wrap')) dropdown.classList.remove('open'); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { dropdown.classList.remove('open'); input.blur(); }
      if (e.key === 'ArrowDown') {
        const first = dropdown.querySelector('.search-result-row, .chip');
        if (first) { e.preventDefault(); e.stopPropagation(); first.focus(); }
      }
    });
  }

  /* ───────── الاشتراكات ───────── */
  function openSubModal() { renderSavedSubscriptions(); openModal('subModal'); }

  function renderSavedSubscriptions() {
    const wrap = $('savedSubsList');
    const subs = V().getSubscriptions();
    const active = localStorage.getItem('R34_ACTIVE_SUB');
    if (!subs.length) {
      wrap.innerHTML = '<p style="font-size:12px;color:var(--text-muted)">لا توجد اشتراكات محفوظة — تُعرض الباقة التجريبية.</p>';
      return;
    }
    wrap.innerHTML = '';
    subs.forEach((sub) => {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:10px;background:#080d1a;border:1px solid var(--border);padding:10px 12px;border-radius:10px;flex-wrap:wrap';
      row.innerHTML = `
        <div><div style="font-weight:800;font-size:14px">${active === sub.id ? '✅ ' : ''}${escapeHtml(sub.name)}</div>
        <div style="font-size:11px;color:var(--text-muted)">${sub.kind === 'xtream' ? 'Xtream Codes' : 'M3U'}</div></div>
        <div style="display:flex;gap:6px"><button class="btn btn-primary" data-load>${sub.kind === 'm3u-file' ? 'فتح' : 'تحديث وتفعيل'}</button><button class="btn btn-danger" data-del>حذف</button></div>`;
      row.querySelector('[data-load]').addEventListener('click', () => activateSubscription(sub));
      row.querySelector('[data-del]').addEventListener('click', () => {
        V().deleteSubscription(sub.id);
        V().kvSet(cacheKey(sub.id), null);
        if (localStorage.getItem('R34_ACTIVE_SUB') === sub.id) localStorage.removeItem('R34_ACTIVE_SUB');
        toast('تم حذف الاشتراك (مفضلتك ما زالت محفوظة)');
        renderSavedSubscriptions();
      });
      wrap.appendChild(row);
    });
  }

  async function activateSubscription(sub, { background = false } = {}) {
    if (!background) showLoading(`جاري تحميل: ${sub.name}`);
    try {
      let items;
      if (sub.kind === 'xtream') items = (await window.R34Parser.fetchXtream(sub, (m) => !background && showLoading(m))).items;
      else if (sub.kind === 'm3u-url') { !background && showLoading('تحميل القائمة...'); items = await window.R34Parser.fetchM3UUrl(sub.url); }
      else if (sub.kind === 'm3u-file') {
        const c = await V().kvGet(cacheKey(sub.id));
        if (!c || !c.items) throw new Error('الملف المحفوظ غير موجود — ارفعه مرة أخرى');
        items = c.items;
      } else items = window.R34Parser.parseM3U(sub.rawText);

      if (!items.length) throw new Error('الاشتراك لا يحتوي على أي محتوى');
      localStorage.setItem('R34_ACTIVE_SUB', sub.id);
      setCatalog(items, sub.name);
      if (sub.kind !== 'm3u-file') saveCache(sub.id, items);
      const relinked = V().resolveFavoritesAgainstCatalog(state.catalog).filter((f) => f.relinked).length;
      if (!background) { closeModal('subModal'); toast(`تم تحميل ${items.length} عنصر وربط ${relinked} من مفضلتك`); }
      else toast('تم تحديث القنوات في الخلفية');
      return true;
    } catch (err) {
      const cached = await V().kvGet(cacheKey(sub.id));
      if (cached && cached.items && cached.items.length && state.activeSubName !== sub.name) {
        setCatalog(cached.items, sub.name);
        localStorage.setItem('R34_ACTIVE_SUB', sub.id);
        toast(`تعذر التحديث (${err.message}) — عُرضت النسخة المخزنة`);
        closeModal('subModal');
        return true;
      }
      toast(background ? `تعذر تحديث القنوات: ${err.message}` : `خطأ: ${err.message}`);
      return false;
    } finally {
      hideLoading();
    }
  }

  function initSubModal() {
    $('openSubModalBtn').addEventListener('click', openSubModal);
    $('subPillBtn').addEventListener('click', openSubModal);
    $('closeSubModalBtn').addEventListener('click', () => closeModal('subModal'));
    $('closeSeriesModalBtn').addEventListener('click', () => closeModal('seriesModal'));
    $('openSettingsBtn').addEventListener('click', () => openModal('settingsModal'));
    $('closeSettingsBtn').addEventListener('click', () => closeModal('settingsModal'));

    const tabBtns = $('subModal').querySelectorAll('.tab-btn');
    tabBtns.forEach((btn) => btn.addEventListener('click', () => {
      tabBtns.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      $('tabXtream').style.display = btn.dataset.tab === 'xtream' ? 'flex' : 'none';
      $('tabM3u').style.display = btn.dataset.tab === 'm3u' ? 'flex' : 'none';
    }));

    $('connectXtreamBtn').addEventListener('click', async () => {
      const name = $('xtName').value.trim() || 'اشتراك Xtream';
      const serverUrl = $('xtServer').value.trim();
      const username = $('xtUser').value.trim();
      const password = $('xtPass').value.trim();
      if (!serverUrl || !username || !password) { toast('أدخل رابط السيرفر واسم المستخدم وكلمة المرور'); return; }
      const sub = { id: 'sub_' + Date.now(), kind: 'xtream', name, serverUrl: /^https?:\/\//i.test(serverUrl) ? serverUrl : 'http://' + serverUrl, username, password };
      const ok = await activateSubscription(sub);
      if (ok) { V().saveSubscription(sub); renderSavedSubscriptions(); }
    });

    $('connectM3uUrlBtn').addEventListener('click', async () => {
      const name = $('m3uName').value.trim() || 'قائمة M3U';
      const url = $('m3uUrl').value.trim();
      if (!url) { toast('أدخل رابط القائمة'); return; }
      const sub = { id: 'sub_' + Date.now(), kind: 'm3u-url', name, url };
      const ok = await activateSubscription(sub);
      if (ok) { V().saveSubscription(sub); renderSavedSubscriptions(); }
    });

    $('m3uFileInput').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const items = window.R34Parser.parseM3U(await file.text());
      if (!items.length) { toast('لا توجد قنوات صالحة داخل الملف'); return; }
      const sub = { id: 'sub_' + Date.now(), kind: 'm3u-file', name: file.name };
      V().saveSubscription(sub);
      await saveCache(sub.id, items);
      localStorage.setItem('R34_ACTIVE_SUB', sub.id);
      setCatalog(items, file.name);
      closeModal('subModal');
      toast(`تم استيراد ${items.length} عنصر من الملف`);
      e.target.value = '';
    });

    $('loadDemoBtn').addEventListener('click', () => {
      localStorage.removeItem('R34_ACTIVE_SUB');
      setCatalog(window.R34Parser.getDemoCatalog(), 'الباقة التجريبية 4K');
      closeModal('subModal');
      toast('تم تحميل الباقة التجريبية');
    });
  }

  /* ───────── الإقلاع ───────── */
  async function restoreCatalog() {
    const id = localStorage.getItem('R34_ACTIVE_SUB');
    const sub = id && V().getSubscriptions().find((s) => s.id === id);
    if (sub) {
      const cached = await V().kvGet(cacheKey(sub.id));
      if (cached && cached.items && cached.items.length) {
        setCatalog(cached.items, sub.name);
        if (sub.kind !== 'm3u-file' && Date.now() - cached.ts > CACHE_MAX_AGE) activateSubscription(sub, { background: true });
        return;
      }
      if (sub.kind !== 'm3u-file') { await activateSubscription(sub); if (state.allItems.length) return; }
    }
    setCatalog(window.R34Parser.getDemoCatalog(), 'الباقة التجريبية 4K');
  }

  function reopenLastLive() {
    if (!window.R34Settings.get('reopenLast')) return;
    try {
      const it = JSON.parse(localStorage.getItem('R34_LAST_LIVE') || 'null');
      if (!it || !it.url) return;
      const same = state.catalog.filter((x) => x.type === 'live' && x.category === it.category);
      setTimeout(() => window.R34Player.open(it, buildCtx(it, same)), 400);
    } catch (_) {}
  }

  async function bootstrap() {
    await V().hydrateFromIDB();
    window.R34Settings.init();
    window.R34Player.init();
    initSmartSearch();
    initSubModal();

    document.querySelectorAll('.nav-btn, .bottom-nav button').forEach((btn) => btn.addEventListener('click', () => setView(btn.dataset.view)));
    $('mobileMenuBtn').addEventListener('click', () => $('sidebar').classList.toggle('open'));

    window.addEventListener('r34:favorites-changed', () => {
      state.pool = null;
      updateSidebarBadges();
      if (state.view === 'favorites') renderView();
    });
    window.R34Settings.onChange((k) => {
      if (k === 'hideAdult') { applyFilters(); updateSidebarBadges(); renderView(); }
    });
    window.R34Player.onClose(() => {
      updateSidebarBadges();
      fillContinueRow();
      const rf = state.returnFocus;
      if (rf && document.contains(rf) && document.documentElement.classList.contains('kbd-nav')) rf.focus({ preventScroll: true });
    });

    // لا نسجل الـ Service Worker داخل APK (التحديثات تأتي مع التطبيق)
    if (!window.R34Net.isNative && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }

    await restoreCatalog();
    const sp = $('splash');
    sp.classList.add('hide');
    setTimeout(() => sp.remove(), 500);
    reopenLastLive();

    // تحميل مسبق لمحرك HLS أثناء خمول الجهاز ليبدأ أول تشغيل أسرع
    (window.requestIdleCallback || setTimeout)(() => {
      const s = document.createElement('script');
      s.src = 'js/vendor/hls.min.js';
      s.onerror = () => s.remove();
      document.head.appendChild(s);
    });
  }

  document.addEventListener('DOMContentLoaded', bootstrap);
})();
