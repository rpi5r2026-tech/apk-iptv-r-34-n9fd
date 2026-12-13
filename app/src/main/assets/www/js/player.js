/**
 * R-34 Universal Player Engine (v2)
 * HLS / MPEG-TS / DASH / MP4 — تحكم باللمس والريموت ولوحة المفاتيح
 * - أزرار تختفي تلقائياً + إيماءات (نقر مزدوج للتقديم، سحب للصوت/السطوع)
 * - تبديل القنوات (أسهم / أرقام / قائمة القنوات) + الدليل EPG
 * - تشغيل الحلقة التالية تلقائياً، استئناف المشاهدة، إعادة اتصال ذكية
 * - ربط مع الطبقة الأصلية في APK (اتجاه الشاشة، السطوع، الصوت)
 */
window.R34Player = (() => {
  let hls = null;
  let dashPlayer = null;
  let tsPlayer = null;
  let hlsSecondary = null;
  let currentItem = null;
  let ctx = { list: [], index: 0, kind: 'single' };
  let lastCtx = null;
  let retryCount = 0;
  let triedTs = false;
  let progressTimer = null;
  let overlayTimer = null;
  let stallTimer = null;
  let epgTimer = null;
  let numTimer = null;
  let numBuf = '';
  let wakeLock = null;
  let splitPickMode = false;
  let externalTrack = null;
  let brightness = 1;
  let onCloseCb = null;

  const native = window.R34Native || null;
  const el = {};
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function loadScriptOnce(localSrc, cdnSrc, check) {
    return new Promise((resolve, reject) => {
      if (check()) return resolve();
      const add = (src, onFail) => {
        const s = document.createElement('script');
        s.src = src;
        s.onload = () => (check() ? resolve() : reject(new Error('lib')));
        s.onerror = onFail;
        document.head.appendChild(s);
      };
      add(localSrc, () => add(cdnSrc, () => reject(new Error('lib'))));
    });
  }
  const ensureHls = () => loadScriptOnce('js/vendor/hls.min.js', 'https://cdn.jsdelivr.net/npm/hls.js@1.5.17/dist/hls.min.js', () => !!window.Hls);
  const ensureDash = () => loadScriptOnce('js/vendor/dash.all.min.js', 'https://cdn.jsdelivr.net/npm/dashjs@4.7.4/dist/dash.all.min.js', () => !!window.dashjs);
  const ensureTs = () => loadScriptOnce('js/vendor/mpegts.js', 'https://cdn.jsdelivr.net/npm/mpegts.js@1.7.3/dist/mpegts.js', () => !!window.mpegts);

  const isLive = () => !!currentItem && currentItem.type === 'live';
  const isOpen = () => !!el.modal && el.modal.classList.contains('open');

  /* ───────────── helpers ───────────── */
  function init() {
    [
      'playerModal', 'playerStage', 'r34Video', 'r34VideoSecondary', 'playerLoader', 'playerLoaderMsg',
      'playerTitle', 'playerLiveDot', 'hudResolution', 'hudEngine', 'hudBitrate', 'seekBar', 'timeCurrent',
      'timeDuration', 'playPauseBtn', 'playerFavBtn', 'subtitleFileInput', 'playerOverlay', 'gestureLayer',
      'dimLayer', 'osd', 'epgNow', 'playerError', 'playerErrorMsg', 'playerMenu', 'channelPanel',
      'prevBtn', 'nextBtn', 'channelsBtn'
    ].forEach((id) => { el[id] = $(id); });
    el.modal = el.playerModal;
    el.stage = el.playerStage;
    el.video = el.r34Video;
    el.video2 = el.r34VideoSecondary;
    el.loader = el.playerLoader;
    el.loaderMsg = el.playerLoaderMsg;
    el.title = el.playerTitle;
    el.liveDot = el.playerLiveDot;
    bindEvents();
  }

  function fmt(sec) {
    if (!isFinite(sec) || sec < 0) return '00:00';
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = Math.floor(sec % 60);
    const mm = String(m).padStart(2, '0');
    const ss = String(s).padStart(2, '0');
    return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
  }

  function toast(msg) { window.R34Toast && window.R34Toast(msg); }

  function osd(text, ms = 1000) {
    el.osd.textContent = text;
    el.osd.classList.add('show');
    clearTimeout(osd._t);
    osd._t = setTimeout(() => el.osd.classList.remove('show'), ms);
  }

  function showLoader(show, msg) {
    el.loader.classList.toggle('show', show);
    if (msg) el.loaderMsg.textContent = msg;
  }

  function showError(msg) {
    showLoader(false);
    el.playerErrorMsg.textContent = msg;
    el.playerError.classList.add('show');
    showOverlay(true);
  }

  function updateResolutionHud() {
    const h = el.video.videoHeight || 0;
    const w = el.video.videoWidth || 0;
    if (!h) return;
    let label = `${w}x${h}`;
    if (h >= 2160) label = `4K UHD (${h}p)`;
    else if (h >= 1440) label = `2K (${h}p)`;
    else if (h >= 1080) label = `FHD (${h}p)`;
    else if (h >= 720) label = `HD (${h}p)`;
    else label = `SD (${h}p)`;
    el.hudResolution.textContent = label;
  }

  /* ───────────── overlay (auto-hide) ───────────── */
  function anyPanelOpen() {
    return el.playerMenu.classList.contains('open') || el.channelPanel.classList.contains('open');
  }
  function overlayVisible() { return el.playerOverlay.classList.contains('show'); }

  function showOverlay(sticky = false) {
    el.playerOverlay.classList.add('show');
    el.stage.classList.remove('hide-cursor');
    clearTimeout(overlayTimer);
    if (sticky) return;
    overlayTimer = setTimeout(() => {
      if (!el.video.paused && !anyPanelOpen() && !el.playerError.classList.contains('show')) hideOverlay();
    }, 4200);
  }
  function hideOverlay() {
    el.playerOverlay.classList.remove('show');
    el.stage.classList.add('hide-cursor');
    if (document.activeElement && el.playerOverlay.contains(document.activeElement)) document.activeElement.blur();
  }
  function toggleOverlay() { overlayVisible() ? hideOverlay() : showOverlay(); }

  /* ───────────── engines ───────────── */
  function destroyEngines() {
    clearTimeout(stallTimer);
    if (hls) { try { hls.destroy(); } catch (_) {} hls = null; }
    if (dashPlayer) { try { dashPlayer.reset(); } catch (_) {} dashPlayer = null; }
    if (tsPlayer) {
      try { tsPlayer.pause(); tsPlayer.unload(); tsPlayer.detachMediaElement(); tsPlayer.destroy(); } catch (_) {}
      tsPlayer = null;
    }
    Array.from(el.video.querySelectorAll('track')).forEach((t) => t.remove());
    externalTrack = null;
    el.video.removeAttribute('src');
    try { el.video.load(); } catch (_) {}
  }

  function hlsConfig(live) {
    const small = matchMedia('(max-width: 900px)').matches;
    return {
      enableWorker: true,
      lowLatencyMode: false,
      maxBufferLength: live ? 20 : 40,
      maxMaxBufferLength: 90,
      backBufferLength: 30,
      liveSyncDurationCount: 3,
      liveMaxLatencyDurationCount: 10,
      capLevelToPlayerSize: small, // الجوال: لا حاجة لـ 4K على شاشة صغيرة (يوفر بطارية وإنترنت)
      startLevel: -1,
      manifestLoadingMaxRetry: 2,
      levelLoadingMaxRetry: 3,
      fragLoadingMaxRetry: 4
    };
  }

  async function loadStream(rawUrl) {
    el.playerError.classList.remove('show');
    showLoader(true, 'جاري تشغيل البث...');
    const lower = rawUrl.toLowerCase().split('?')[0];
    const url = window.R34Net.viaProxy(rawUrl); // يمر عبر البروكسي فقط في المتصفح عند توفره
    const live = isLive();

    try {
      if (lower.endsWith('.mpd')) {
        await ensureDash();
        el.hudEngine.textContent = 'MPEG-DASH';
        dashPlayer = dashjs.MediaPlayer().create();
        dashPlayer.initialize(el.video, url, true);
        dashPlayer.on(dashjs.MediaPlayer.events.STREAM_INITIALIZED, () => { showLoader(false); updateResolutionHud(); renderMenu(); });
        dashPlayer.on(dashjs.MediaPlayer.events.ERROR, () => showError('تعذر تشغيل بث DASH'));
        return;
      }

      if (lower.endsWith('.ts') && live) {
        await startTs(url);
        return;
      }

      if (lower.endsWith('.m3u8') || live) {
        try { await ensureHls(); } catch (_) {}
        if (window.Hls && Hls.isSupported()) { startHls(url); return; }
      }
    } catch (_) { /* fall through to native */ }

    el.hudEngine.textContent = 'Native';
    el.video.src = url;
    el.video.play().catch(() => {});
  }

  async function startTs(url) {
    try {
      await ensureTs();
      if (!mpegts.getFeatureList().mseLivePlayback) throw new Error('unsupported');
    } catch (_) {
      showError('هذا الجهاز لا يدعم بث MPEG-TS المباشر');
      return;
    }
    el.hudEngine.textContent = 'MPEG-TS';
    tsPlayer = mpegts.createPlayer(
      { type: 'mpegts', isLive: true, url: window.R34Net.viaProxy(url) },
      { enableWorker: true, liveBufferLatencyChasing: true, liveBufferLatencyMaxLatency: 8, liveBufferLatencyMinRemain: 1.5, autoCleanupSourceBuffer: true }
    );
    tsPlayer.attachMediaElement(el.video);
    tsPlayer.on(mpegts.Events.ERROR, () => {
      if (retryCount < 2) {
        retryCount++;
        showLoader(true, `إعادة الاتصال (${retryCount}/2)...`);
        setTimeout(() => { if (currentItem) { destroyEngines(); startTs(url); } }, 1200);
      } else {
        showError('تعذر تشغيل القناة. تحقق من الاشتراك أو جرّب قناة أخرى.');
      }
    });
    tsPlayer.load();
    try { await tsPlayer.play(); } catch (_) {}
  }

  function startHls(url) {
    const live = isLive();
    el.hudEngine.textContent = 'HLS.js';
    hls = new Hls(hlsConfig(live));
    hls.loadSource(url);
    hls.attachMedia(el.video);

    hls.on(Hls.Events.MANIFEST_PARSED, () => {
      showLoader(false);
      renderMenu();
      el.video.play().catch(() => {});
    });
    hls.on(Hls.Events.LEVEL_SWITCHED, (_, data) => {
      const lvl = hls && hls.levels[data.level];
      if (lvl && lvl.bitrate) el.hudBitrate.textContent = `${(lvl.bitrate / 1e6).toFixed(1)} Mbps`;
      setTimeout(updateResolutionHud, 300);
    });
    hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, renderMenu);
    hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, renderMenu);

    hls.on(Hls.Events.ERROR, (_, data) => {
      if (!data.fatal) return;
      if (data.type === Hls.ErrorTypes.NETWORK_ERROR && retryCount < 3) {
        retryCount++;
        showLoader(true, `إعادة الاتصال التلقائي (${retryCount}/3)...`);
        setTimeout(() => hls && hls.startLoad(), 800 * retryCount);
      } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR && retryCount < 4) {
        retryCount++;
        if (retryCount > 2) hls.swapAudioCodec();
        hls.recoverMediaError();
      } else if (live && !triedTs && /\.m3u8($|\?)/i.test(currentItem.url) && /\/live\//.test(currentItem.url)) {
        // بعض السيرفرات لا تدعم m3u8 للبث المباشر — نجرب صيغة TS تلقائياً
        triedTs = true;
        retryCount = 0;
        showLoader(true, 'تجربة صيغة بث بديلة (TS)...');
        destroyEngines();
        startTs(currentItem.url.replace(/\.m3u8($|\?)/i, '.ts$1'));
      } else {
        showError('تعذر تشغيل هذا البث — قد يكون الرابط غير متاح أو الاشتراك منتهياً.');
      }
    });
  }

  function reloadCurrent() {
    if (!currentItem) return;
    retryCount = 0;
    triedTs = false;
    destroyEngines();
    loadStream(currentItem.url);
  }

  /* ───────────── open / close / zapping ───────────── */
  function open(item, context) {
    if (!item || !item.url) { toast('لا يوجد رابط بث متاح لهذا العنصر'); return; }
    const alreadyOpen = isOpen();
    if (currentItem && currentItem.type === 'live') lastCtx = { item: currentItem, ctx };
    currentItem = item;
    ctx = context || { list: [item], index: 0, kind: 'single' };
    retryCount = 0;
    triedTs = false;
    destroyEngines();
    clearInterval(progressTimer);
    clearInterval(epgTimer);

    el.modal.classList.add('open');
    el.title.textContent = item.name;
    el.liveDot.style.display = isLive() ? 'inline-flex' : 'none';
    el.hudResolution.textContent = item.quality || 'AUTO';
    el.hudBitrate.textContent = '-- Mbps';
    el.epgNow.innerHTML = '';
    el.video.playbackRate = 1;
    applyAspect(window.R34Settings.get('defaultAspect') || 'contain');
    updateFavButton();
    updateNavButtons();
    closePanels();

    if (!alreadyOpen) {
      window.R34Nav && window.R34Nav.push(close);
      if (native && native.lockLandscape) { try { native.lockLandscape(); } catch (_) {} }
      else enterFullscreen();
    }

    window.R34Vault.recordHistory(item);
    if (isLive()) { try { localStorage.setItem('R34_LAST_LIVE', JSON.stringify(item)); } catch (_) {} }
    loadStream(item.url);
    showOverlay();

    // استئناف المشاهدة
    const sp = window.R34Vault.getProgress(item.url);
    if (window.R34Settings.get('resume') && sp && !isLive() && sp.currentTime > 15 && sp.currentTime < sp.duration - 30) {
      const onMeta = () => {
        el.video.currentTime = sp.currentTime;
        toast(`تم استئناف المشاهدة من ${fmt(sp.currentTime)}`);
        el.video.removeEventListener('loadedmetadata', onMeta);
      };
      el.video.addEventListener('loadedmetadata', onMeta);
    }

    progressTimer = setInterval(saveProgressNow, 5000);
    if (isLive()) { loadEPG(); epgTimer = setInterval(loadEPG, 60000); }
    acquireWakeLock();
  }

  function saveProgressNow() {
    if (currentItem && !isLive() && el.video.duration && !el.video.paused) {
      window.R34Vault.saveProgress(currentItem.url, el.video.currentTime, el.video.duration);
    }
  }

  function close(fromNav) {
    if (!isOpen()) return;
    saveProgressNow();
    clearInterval(progressTimer);
    clearInterval(epgTimer);
    clearTimeout(overlayTimer);
    destroyEngines();
    if (hlsSecondary) { try { hlsSecondary.destroy(); } catch (_) {} hlsSecondary = null; }
    el.video2.removeAttribute('src');
    el.stage.classList.remove('split-mode');
    el.modal.classList.remove('open');
    el.playerError.classList.remove('show');
    closePanels();
    currentItem = null;
    releaseWakeLock();
    if (native && native.unlockOrientation) { try { native.unlockOrientation(); } catch (_) {} }
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    if (fromNav !== true && window.R34Nav) window.R34Nav.pop(close);
    if (onCloseCb) onCloseCb();
  }

  function listItems() { return ctx.list || []; }

  function zap(dir) {
    const list = listItems();
    if (list.length < 2) { osd(dir > 0 ? 'لا توجد قناة تالية' : 'لا توجد قناة سابقة'); return; }
    const idx = (ctx.index + dir + list.length) % list.length;
    open(list[idx], { ...ctx, index: idx });
  }

  function zapTo(index) {
    const list = listItems();
    if (index < 0 || index >= list.length) { osd('رقم غير موجود'); return; }
    open(list[index], { ...ctx, index });
  }

  function updateNavButtons() {
    const multi = listItems().length > 1;
    el.prevBtn.style.display = multi ? '' : 'none';
    el.nextBtn.style.display = multi ? '' : 'none';
    el.channelsBtn.style.display = multi ? '' : 'none';
    const nrw = matchMedia('(max-width: 600px)').matches;
    el.channelsBtn.textContent = nrw ? '📋' : (ctx.kind === 'episodes' ? '📋 الحلقات' : '📋 القنوات');
  }

  function handleNumber(d) {
    numBuf += d;
    osd(`📺 ${numBuf}`, 1600);
    clearTimeout(numTimer);
    numTimer = setTimeout(() => {
      const n = Number(numBuf);
      numBuf = '';
      const list = listItems();
      let idx = list.findIndex((x) => Number(x.num) === n);
      if (idx < 0) idx = n - 1;
      zapTo(idx);
    }, 1400);
  }

  /* ───────────── EPG ───────────── */
  async function loadEPG() {
    const item = currentItem;
    if (!item || !isLive()) return;
    const list = await window.R34Parser.fetchEPG(item);
    if (item !== currentItem) return;
    if (!list.length) { el.epgNow.innerHTML = ''; return; }
    const now = Date.now();
    const cur = list.find((e) => e.start <= now && e.end > now) || list[0];
    const nxt = list.find((e) => e !== cur && e.start >= cur.end - 1000);
    const pct = cur.end > cur.start ? Math.min(100, Math.max(0, ((now - cur.start) / (cur.end - cur.start)) * 100)) : 0;
    const hhmm = (t) => new Date(t).toLocaleTimeString('ar', { hour: '2-digit', minute: '2-digit' });
    el.epgNow.innerHTML = `
      <div class="epg-row"><b>الآن:</b> ${esc(cur.title)} <span>${hhmm(cur.start)} – ${hhmm(cur.end)}</span></div>
      <div class="epg-progress"><i style="width:${pct}%"></i></div>
      ${nxt ? `<div class="epg-row next"><b>التالي:</b> ${esc(nxt.title)} <span>${hhmm(nxt.start)}</span></div>` : ''}`;
  }

  /* ───────────── side panels ───────────── */
  function closePanels() {
    el.playerMenu.classList.remove('open');
    el.channelPanel.classList.remove('open');
    splitPickMode = false;
  }

  function openPanel(panel) {
    const keepPick = splitPickMode;
    closePanels();
    splitPickMode = keepPick;
    panel.classList.add('open');
    showOverlay(true);
    setTimeout(() => {
      const target = panel.querySelector('.on') || panel.querySelector('.menu-opt') || panel.querySelector('button');
      if (target) { target.focus({ preventScroll: true }); target.scrollIntoView({ block: 'center' }); }
    }, 40);
  }

  function renderChannelPanel() {
    const list = listItems();
    const title = splitPickMode ? 'اختر القناة الثانية' : (ctx.kind === 'episodes' ? 'الحلقات' : 'القنوات');
    el.channelPanel.innerHTML = `<div class="panel-head">${title}<button class="btn" data-close>✕</button></div><div class="panel-list"></div>`;
    const box = el.channelPanel.querySelector('.panel-list');
    const frag = document.createDocumentFragment();
    const start = Math.max(0, ctx.index - 150);
    const end = Math.min(list.length, start + 400); // نافذة حول القناة الحالية لتفادي البطء
    for (let i = start; i < end; i++) {
      const it = list[i];
      const b = document.createElement('button');
      b.className = 'menu-opt' + (i === ctx.index ? ' on' : '');
      b.innerHTML = `<span class="num">${esc(it.num || i + 1)}</span><span class="nm">${esc(it.name)}</span>`;
      b.addEventListener('click', () => {
        if (splitPickMode) { loadSecondarySplit(it.url); closePanels(); }
        else { closePanels(); zapTo(i); }
      });
      frag.appendChild(b);
    }
    box.appendChild(frag);
    el.channelPanel.querySelector('[data-close]').addEventListener('click', closePanels);
  }

  function menuGroup(title, opts) {
    if (!opts.length) return '';
    return `<div class="menu-group"><div class="menu-title">${title}</div>${opts.map((o) =>
      `<button class="menu-opt${o.on ? ' on' : ''}" data-g="${o.g}" data-v="${esc(o.v)}">${o.on ? '● ' : '○ '}${esc(o.label)}</button>`).join('')}</div>`;
  }

  function renderMenu() {
    const q = [];
    if (hls) {
      const cur = hls.autoLevelEnabled ? -1 : hls.currentLevel;
      q.push({ g: 'quality', v: -1, label: 'تلقائي (Auto)', on: cur === -1 });
      hls.levels.forEach((l, i) => {
        const tag = l.height >= 2160 ? ' 🔥 4K' : l.height >= 1080 ? ' FHD' : '';
        q.push({ g: 'quality', v: i, label: `${l.height ? l.height + 'p' : 'مستوى ' + (i + 1)}${tag}${l.bitrate ? ` (${(l.bitrate / 1e6).toFixed(1)}M)` : ''}`, on: cur === i });
      });
    } else if (dashPlayer) {
      try {
        const list = dashPlayer.getBitrateInfoListFor('video') || [];
        const auto = dashPlayer.getSettings().streaming.abr.autoSwitchBitrate.video;
        q.push({ g: 'quality', v: -1, label: 'تلقائي (Auto)', on: auto });
        list.forEach((l, i) => q.push({ g: 'quality', v: i, label: `${l.height}p (${(l.bitrate / 1e6).toFixed(1)}M)`, on: !auto && dashPlayer.getQualityFor('video') === i }));
      } catch (_) {}
    }

    const au = [];
    if (hls && hls.audioTracks && hls.audioTracks.length > 1) {
      hls.audioTracks.forEach((t, i) => au.push({ g: 'audio', v: i, label: t.name || t.lang || `مسار ${i + 1}`, on: hls.audioTrack === i }));
    }

    const su = [{ g: 'sub', v: -1, label: 'إيقاف', on: !externalTrack && (!hls || hls.subtitleTrack === -1) }];
    if (hls && hls.subtitleTracks) {
      hls.subtitleTracks.forEach((t, i) => su.push({ g: 'sub', v: i, label: t.name || t.lang || `ترجمة ${i + 1}`, on: !externalTrack && hls.subtitleTrack === i }));
    }
    if (externalTrack) su.push({ g: 'sub', v: 'ext', label: `ملف: ${externalTrack}`, on: true });
    su.push({ g: 'sub', v: 'file', label: '📂 تحميل ملف ترجمة (.srt / .vtt)', on: false });

    const asp = [['contain', 'أصلي'], ['cover', 'ملء الشاشة (قص)'], ['fill', 'تمديد'], ['cinema', '21:9 سينمائي']]
      .map(([v, label]) => ({ g: 'aspect', v, label, on: (el.video.dataset.aspect || 'contain') === v }));

    const sp = isLive() ? [] : [0.75, 1, 1.25, 1.5, 2].map((v) => ({ g: 'speed', v, label: `${v}x`, on: el.video.playbackRate === v }));

    const wasFocused = document.activeElement && el.playerMenu.contains(document.activeElement)
      ? document.activeElement.dataset.g + '|' + document.activeElement.dataset.v : null;

    el.playerMenu.innerHTML = `<div class="panel-head">⚙ الإعدادات<button class="btn" data-close>✕</button></div>
      <div class="panel-list">${menuGroup('الجودة', q)}${menuGroup('الصوت', au)}${menuGroup('الترجمة', su)}${menuGroup('نسبة العرض', asp)}${menuGroup('السرعة', sp)}</div>`;
    el.playerMenu.querySelector('[data-close]').addEventListener('click', closePanels);
    el.playerMenu.querySelectorAll('.menu-opt').forEach((b) => {
      b.addEventListener('click', () => onMenuPick(b.dataset.g, b.dataset.v));
      if (wasFocused && b.dataset.g + '|' + b.dataset.v === wasFocused) setTimeout(() => b.focus({ preventScroll: true }), 0);
    });
  }

  function onMenuPick(g, v) {
    if (g === 'quality') {
      const n = Number(v);
      if (hls) hls.currentLevel = n;
      else if (dashPlayer) {
        try {
          dashPlayer.updateSettings({ streaming: { abr: { autoSwitchBitrate: { video: n === -1 } } } });
          if (n >= 0) dashPlayer.setQualityFor('video', n);
        } catch (_) {}
      }
    } else if (g === 'audio') {
      if (hls) hls.audioTrack = Number(v);
    } else if (g === 'sub') {
      if (v === 'file') { el.subtitleFileInput.click(); return; }
      if (v !== 'ext') {
        Array.from(el.video.querySelectorAll('track')).forEach((t) => t.remove());
        externalTrack = null;
        if (hls) hls.subtitleTrack = Number(v);
      }
    } else if (g === 'aspect') {
      applyAspect(v);
    } else if (g === 'speed') {
      el.video.playbackRate = Number(v);
    }
    renderMenu();
  }

  function applyAspect(v) {
    el.video.dataset.aspect = v;
    el.video.style.transform = 'none';
    el.video.style.objectFit = v === 'cover' || v === 'cinema' ? 'cover' : v === 'fill' ? 'fill' : 'contain';
    if (v === 'cinema') el.video.style.transform = 'scale(1.15)';
  }

  /* ───────────── split view ───────────── */
  function loadSecondarySplit(url) {
    if (hlsSecondary) { try { hlsSecondary.destroy(); } catch (_) {} hlsSecondary = null; }
    url = window.R34Net.viaProxy(url);
    if (/\.m3u8/i.test(url) && window.Hls && Hls.isSupported()) {
      hlsSecondary = new Hls({ enableWorker: true, maxBufferLength: 10 });
      hlsSecondary.loadSource(url);
      hlsSecondary.attachMedia(el.video2);
      hlsSecondary.on(Hls.Events.MANIFEST_PARSED, () => el.video2.play().catch(() => {}));
    } else {
      el.video2.src = url;
      el.video2.play().catch(() => {});
    }
  }

  function toggleSplit() {
    const active = el.stage.classList.toggle('split-mode');
    if (active) {
      if (listItems().length > 1) {
        splitPickMode = true;
        renderChannelPanel();
        openPanel(el.channelPanel);
      } else if (currentItem) loadSecondarySplit(currentItem.url);
      toast('الشاشة المنقسمة: الصوت من القناة الأولى فقط');
    } else {
      if (hlsSecondary) { hlsSecondary.destroy(); hlsSecondary = null; }
      el.video2.removeAttribute('src');
    }
  }

  /* ───────────── misc ───────────── */
  function updateFavButton() {
    if (!currentItem) return;
    const fav = window.R34Vault.isFavorite(currentItem);
    const narrow = matchMedia('(max-width: 600px)').matches;
    el.playerFavBtn.textContent = narrow ? (fav ? '❤️' : '🤍') : (fav ? '❤️ في المفضلة' : '🤍 مفضلة');
    el.playerFavBtn.classList.toggle('btn-danger', fav);
  }

  async function acquireWakeLock() {
    try {
      if ('wakeLock' in navigator && !wakeLock) {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => { wakeLock = null; });
      }
    } catch (_) {}
  }
  function releaseWakeLock() { try { wakeLock && wakeLock.release(); } catch (_) {} wakeLock = null; }

  function enterFullscreen() {
    if (document.fullscreenElement || !el.modal.requestFullscreen) return;
    el.modal.requestFullscreen().then(() => {
      try { screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape').catch(() => {}); } catch (_) {}
    }).catch(() => {});
  }

  function toggleFullscreen() {
    if (native) {
      // داخل APK الشاشة ممتلئة أصلاً — الزر يبدّل نسبة العرض (احتواء / ملء / تمديد)
      const order = ['contain', 'cover', 'fill'];
      const next = order[(order.indexOf(el.video.dataset.aspect || 'contain') + 1) % order.length];
      applyAspect(next);
      osd({ contain: 'العرض: أصلي', cover: 'العرض: ملء الشاشة', fill: 'العرض: تمديد' }[next]);
      return;
    }
    if (!document.fullscreenElement) enterFullscreen();
    else document.exitFullscreen().catch(() => {});
  }

  function seekBy(sec) {
    const dur = el.video.duration;
    if (isLive() && !isFinite(dur)) return;
    let t = el.video.currentTime + sec;
    t = Math.max(0, isFinite(dur) ? Math.min(dur - 1, t) : t);
    el.video.currentTime = t;
    osd(`${sec > 0 ? '⏩' : '⏪'} ${Math.abs(sec)}ث  •  ${fmt(t)}`);
  }

  function setVolume(v) {
    v = Math.max(0, Math.min(1, v));
    if (native && native.setVolume) { try { native.setVolume(Math.round(v * 100)); } catch (_) {} }
    else el.video.volume = v;
    osd(`🔊 ${Math.round(v * 100)}%`);
  }
  function getVolume() {
    if (native && native.getVolume) { try { return native.getVolume() / 100; } catch (_) {} }
    return el.video.volume;
  }
  function setBrightness(b) {
    brightness = Math.max(0.1, Math.min(1, b));
    if (native && native.setBrightness) { try { native.setBrightness(brightness); } catch (_) {} }
    else el.dimLayer.style.opacity = String((1 - brightness) * 0.85);
    osd(`☀ ${Math.round(brightness * 100)}%`);
  }

  /* ───────────── events ───────────── */
  function bindEvents() {
    $('closePlayerBtn').addEventListener('click', () => close());
    $('retryBtn').addEventListener('click', reloadCurrent);
    $('errNextBtn').addEventListener('click', () => zap(1));
    el.prevBtn.addEventListener('click', () => zap(-1));
    el.nextBtn.addEventListener('click', () => zap(1));
    el.channelsBtn.addEventListener('click', () => { splitPickMode = false; renderChannelPanel(); openPanel(el.channelPanel); });
    $('settingsBtn').addEventListener('click', () => { renderMenu(); openPanel(el.playerMenu); });
    $('splitViewBtn').addEventListener('click', toggleSplit);
    $('fullscreenBtn').addEventListener('click', toggleFullscreen);
    $('pipBtn').addEventListener('click', async () => {
      try {
        if (document.pictureInPictureElement) await document.exitPictureInPicture();
        else await el.video.requestPictureInPicture();
      } catch (_) { toast('صورة داخل صورة غير مدعومة على هذا الجهاز'); }
    });
    $('seekBackBtn').addEventListener('click', () => seekBy(-10));
    $('seekFwdBtn').addEventListener('click', () => seekBy(10));
    el.playPauseBtn.addEventListener('click', () => (el.video.paused ? el.video.play() : el.video.pause()));

    el.video.addEventListener('playing', () => {
      showLoader(false);
      clearTimeout(stallTimer);
      el.playPauseBtn.textContent = '⏸';
      el.playerError.classList.remove('show');
      updateResolutionHud();
    });
    el.video.addEventListener('pause', () => { el.playPauseBtn.textContent = '▶'; if (isOpen()) showOverlay(true); });
    el.video.addEventListener('waiting', () => {
      showLoader(true, 'جاري التخزين المؤقت...');
      clearTimeout(stallTimer);
      // مراقب التعليق: إذا بقي البث متوقفاً 20 ثانية نعيد تحميله
      stallTimer = setTimeout(() => {
        if (isOpen() && el.video.readyState < 3) { toast('البث متوقف — إعادة اتصال...'); reloadCurrent(); }
      }, 20000);
    });
    el.video.addEventListener('loadedmetadata', updateResolutionHud);
    el.video.addEventListener('error', () => {
      if (!hls && !tsPlayer && !dashPlayer && currentItem) showError('تعذر تشغيل هذا الملف على جهازك.');
    });
    el.video.addEventListener('ended', () => {
      if (isLive()) return;
      if (window.R34Settings.get('autoNext') && ctx.kind === 'episodes' && ctx.index < listItems().length - 1) {
        toast('تشغيل الحلقة التالية...');
        zap(1);
      }
    });
    el.video.addEventListener('timeupdate', () => {
      const dur = el.video.duration;
      const cur = el.video.currentTime;
      el.timeCurrent.textContent = fmt(cur);
      if (isFinite(dur) && dur > 0) {
        el.timeDuration.textContent = fmt(dur);
        if (!el.seekBar.dataset.drag) el.seekBar.value = String((cur / dur) * 100);
      } else {
        el.timeDuration.textContent = 'LIVE';
        el.seekBar.value = '100';
      }
    });
    el.seekBar.addEventListener('input', () => {
      el.seekBar.dataset.drag = '1';
      const dur = el.video.duration;
      if (isFinite(dur) && dur > 0) el.video.currentTime = (Number(el.seekBar.value) / 100) * dur;
      showOverlay();
    });
    el.seekBar.addEventListener('change', () => { delete el.seekBar.dataset.drag; });

    el.playerFavBtn.addEventListener('click', () => {
      if (!currentItem) return;
      const res = window.R34Vault.toggleFavorite(currentItem);
      updateFavButton();
      toast(res.saved ? 'تم الحفظ في المفضلة الدائمة' : 'تمت الإزالة من المفضلة');
      window.dispatchEvent(new CustomEvent('r34:favorites-changed'));
    });

    el.subtitleFileInput.addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      let text = await file.text();
      if (file.name.toLowerCase().endsWith('.srt')) {
        text = 'WEBVTT\n\n' + text.replace(/\r/g, '').replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
      }
      const blobUrl = URL.createObjectURL(new Blob([text], { type: 'text/vtt' }));
      Array.from(el.video.querySelectorAll('track')).forEach((t) => t.remove());
      if (hls) hls.subtitleTrack = -1;
      const track = document.createElement('track');
      track.kind = 'subtitles';
      track.label = file.name;
      track.srclang = 'ar';
      track.src = blobUrl;
      track.default = true;
      el.video.appendChild(track);
      setTimeout(() => { if (track.track) track.track.mode = 'showing'; }, 100);
      externalTrack = file.name;
      e.target.value = '';
      toast(`تم تحميل الترجمة: ${file.name}`);
      renderMenu();
    });

    // أي تفاعل يعيد إظهار الأزرار
    el.playerOverlay.addEventListener('pointerdown', () => showOverlay(anyPanelOpen()));
    el.playerOverlay.addEventListener('focusin', () => showOverlay(anyPanelOpen()));

    bindGestures();
    bindKeys();

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && isOpen()) acquireWakeLock();
    });
    document.addEventListener('fullscreenchange', () => {
      $('fullscreenBtn').textContent = '⛶';
    });
  }

  function bindGestures() {
    const layer = el.gestureLayer;
    let start = null;
    let lastTap = { t: 0, side: '' };
    let singleTimer = null;
    let mode = null; // 'vol' | 'bri' | 'seek'
    let startVal = 0;
    let seekDelta = 0;

    layer.addEventListener('pointerdown', (e) => {
      if (anyPanelOpen()) { closePanels(); return; }
      if (layer.setPointerCapture) { try { layer.setPointerCapture(e.pointerId); } catch (_) {} }
      const r = layer.getBoundingClientRect();
      start = { x: e.clientX, y: e.clientY, w: r.width, h: r.height, left: r.left, moved: false, touch: e.pointerType !== 'mouse' };
      mode = null;
      seekDelta = 0;
    });

    layer.addEventListener('pointermove', (e) => {
      if (!start) return;
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      if (!mode && Math.abs(dx) < 14 && Math.abs(dy) < 14) return;
      start.moved = true;
      if (!start.touch) return;
      if (!mode) {
        if (Math.abs(dy) > Math.abs(dx)) {
          const rel = (start.x - start.left) / start.w;
          mode = rel > 0.5 ? 'vol' : 'bri';
          startVal = mode === 'vol' ? getVolume() : brightness;
        } else if (!isLive()) {
          mode = 'seek';
        }
      }
      if (mode === 'vol') setVolume(startVal - dy / (start.h * 0.7));
      else if (mode === 'bri') setBrightness(startVal - dy / (start.h * 0.7));
      else if (mode === 'seek') {
        seekDelta = Math.round(((dx / start.w) * 120) / 5) * 5;
        osd(`${seekDelta >= 0 ? '⏩ +' : '⏪ '}${seekDelta}ث`, 600);
      }
    });

    layer.addEventListener('pointerup', (e) => {
      if (!start) return;
      const s = start;
      start = null;
      if (mode === 'seek' && seekDelta) { seekBy(seekDelta); mode = null; return; }
      if (s.moved || mode) { mode = null; return; }
      const rel = (e.clientX - s.left) / s.w;
      const side = rel < 0.33 ? 'L' : rel > 0.66 ? 'R' : 'C';
      const now = Date.now();
      if (now - lastTap.t < 320 && lastTap.side === side) {
        clearTimeout(singleTimer);
        lastTap = { t: 0, side: '' };
        if (side === 'C') toggleFullscreen();
        else seekBy(side === 'R' ? 10 : -10);
      } else {
        lastTap = { t: now, side };
        clearTimeout(singleTimer);
        singleTimer = setTimeout(toggleOverlay, 260);
      }
    });
    layer.addEventListener('pointercancel', () => { start = null; mode = null; });
  }

  function bindKeys() {
    document.addEventListener('keydown', (e) => {
      if (!isOpen()) return;
      const tag = (e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea') return;
      const k = e.key;
      const panel = anyPanelOpen();
      const swallow = () => { e.preventDefault(); e.stopImmediatePropagation(); };

      if (k.length === 1 && k >= '0' && k <= '9' && !e.ctrlKey && !e.altKey) {
        swallow();
        if (k === '0' && !numBuf) {
          if (lastCtx && lastCtx.item) { const l = lastCtx; open(l.item, l.ctx); osd('القناة السابقة'); }
        } else handleNumber(k);
        return;
      }

      switch (k) {
        case 'Escape':
        case 'GoBack':
        case 'BrowserBack':
          swallow();
          if (panel) closePanels();
          else close();
          return;
        case 'ContextMenu':
        case 'Menu':
        case 'm':
        case 'M':
          swallow(); renderMenu(); openPanel(el.playerMenu); return;
        case 'MediaPlayPause': swallow(); el.playPauseBtn.click(); return;
        case 'MediaPlay': swallow(); el.video.play(); return;
        case 'MediaPause': swallow(); el.video.pause(); return;
        case 'MediaTrackNext': case 'ChannelUp': case 'PageUp': swallow(); zap(1); return;
        case 'MediaTrackPrevious': case 'ChannelDown': case 'PageDown': swallow(); zap(-1); return;
        case 'MediaFastForward': swallow(); seekBy(30); return;
        case 'MediaRewind': swallow(); seekBy(-30); return;
        case 'f': case 'F': swallow(); toggleFullscreen(); return;
        case 'c': case 'C': swallow(); splitPickMode = false; renderChannelPanel(); openPanel(el.channelPanel); return;
        default: break;
      }

      if (panel) return; // التنقل داخل اللوحات يتولاه tv.js

      // الأزرار مخفية: الريموت يتحكم بالمشغل مباشرة
      if (!overlayVisible()) {
        if (k === 'ArrowLeft') { swallow(); if (isLive()) showOverlay(); else seekBy(-10); }
        else if (k === 'ArrowRight') { swallow(); if (isLive()) showOverlay(); else seekBy(10); }
        else if (k === 'ArrowUp') { swallow(); if (isLive()) zap(-1); else showOverlay(); }
        else if (k === 'ArrowDown') { swallow(); if (isLive()) zap(1); else showOverlay(); }
        else if (k === 'Enter' || k === ' ') {
          swallow();
          if (!isLive()) el.video.paused ? el.video.play() : el.video.pause();
          showOverlay();
        }
      } else if (k === ' ') { swallow(); el.playPauseBtn.click(); }
    }, true);
  }

  return {
    init, open, close, zap, isOpen,
    getCurrent: () => currentItem,
    onClose: (fn) => { onCloseCb = fn; },
    hasOverlayVisible: overlayVisible,
    hasPanelOpen: anyPanelOpen,
    showOverlay, hideOverlay
  };
})();
