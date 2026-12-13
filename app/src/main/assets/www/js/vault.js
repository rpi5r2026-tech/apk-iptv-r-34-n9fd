/**
 * R-34 Permanent Vault (خزنة المفضلة الدائمة)
 * تحفظ المفضلة محلياً داخل التطبيق بشكل مستقل تماماً عن الاشتراك أو السيرفر،
 * وتعيد ربطها تلقائياً مع أي اشتراك جديد عند التجديد باستخدام البصمة الذكية.
 */
window.R34Vault = (() => {
  const LS_FAV_KEY = 'R34_PERMANENT_FAVORITES_V1';
  const LS_FOLDERS_KEY = 'R34_FAV_FOLDERS_V1';
  const LS_HISTORY_KEY = 'R34_WATCH_HISTORY_V1';
  const LS_PROGRESS_KEY = 'R34_RESUME_PROGRESS_V1';
  const LS_SUBS_KEY = 'R34_SUBSCRIPTIONS_V1';
  const DB_NAME = 'R34_IPTV_VAULT_DB';
  const DB_STORE = 'vault_store';

  const DEFAULT_FOLDERS = ['الكل', 'رياضة', 'أفلام السهرة', 'مسلسلات', 'قنوات عائلية'];

  function openIDB() {
    return new Promise((resolve) => {
      if (!window.indexedDB) return resolve(null);
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(DB_STORE)) {
          db.createObjectStore(DB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    });
  }

  async function saveIDB(key, val) {
    try {
      const db = await openIDB();
      if (!db) return;
      const tx = db.transaction(DB_STORE, 'readwrite');
      tx.objectStore(DB_STORE).put(val, key);
    } catch (_) {}
  }

  async function readIDB(key) {
    try {
      const db = await openIDB();
      if (!db) return null;
      return await new Promise((resolve) => {
        const tx = db.transaction(DB_STORE, 'readonly');
        const req = tx.objectStore(DB_STORE).get(key);
        req.onsuccess = () => resolve(req.result ?? null);
        req.onerror = () => resolve(null);
      });
    } catch (_) {
      return null;
    }
  }

  // Normalize text to create a server-independent fingerprint
  function cleanFingerprintName(str = '') {
    return String(str)
      .toLowerCase()
      .replace(/[\u064B-\u065F\u0670]/g, '') // Arabic tashkeel
      .replace(/[أإآ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي')
      .replace(/\b(ar|en|uk|us|vip|uhd|4k|fhd|hd|sd|hevc|h265|raw|low|backup|server\d*|ch\d*)\b/gi, ' ')
      .replace(/[\|\-\[\]\(\)\{\}_•★☆:\/\\]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function buildFingerprint(item) {
    const type = item.type || 'live';
    const coreName = cleanFingerprintName(item.name || '');
    const tvgId = (item.tvgId || '').toLowerCase().trim();
    return `${type}::${tvgId || coreName}`;
  }

  function safeParse(raw, fallback) {
    try {
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  let favCache = null;
  function getFavorites() {
    if (!favCache) favCache = safeParse(localStorage.getItem(LS_FAV_KEY), []);
    return favCache;
  }

  function saveFavorites(list) {
    favCache = list;
    localStorage.setItem(LS_FAV_KEY, JSON.stringify(list));
    saveIDB(LS_FAV_KEY, list);
  }

  async function hydrateFromIDB() {
    // If browser cleared localStorage or user reopened in another context, restore from IndexedDB
    const localFavs = getFavorites();
    if (!localFavs.length) {
      const idbFavs = await readIDB(LS_FAV_KEY);
      if (Array.isArray(idbFavs) && idbFavs.length) {
        localStorage.setItem(LS_FAV_KEY, JSON.stringify(idbFavs)); favCache = null;
      }
    }
  }

  function isFavorite(item) {
    const fp = buildFingerprint(item);
    const clean = cleanFingerprintName(item.name);
    return getFavorites().some(
      (f) => f.fingerprint === fp || (f.type === item.type && f.cleanName === clean)
    );
  }

  function toggleFavorite(item, folder = 'الكل') {
    const favs = getFavorites();
    const fp = buildFingerprint(item);
    const clean = cleanFingerprintName(item.name);
    const idx = favs.findIndex(
      (f) => f.fingerprint === fp || (f.type === item.type && f.cleanName === clean)
    );
    if (idx >= 0) {
      favs.splice(idx, 1);
      saveFavorites(favs);
      return { saved: false, count: favs.length };
    } else {
      favs.unshift({
        id: 'fav_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
        fingerprint: fp,
        cleanName: clean,
        tvgId: item.tvgId || '',
        name: item.name,
        type: item.type || 'live',
        category: item.category || 'عام',
        logo: item.logo || '',
        quality: item.quality || '',
        lastUrl: item.url || '',
        folder: folder || 'الكل',
        savedAt: new Date().toISOString(),
        episodes: item.episodes || null
      });
      saveFavorites(favs);
      return { saved: true, count: favs.length };
    }
  }

  function updateFavoriteFolder(favId, folder) {
    const favs = getFavorites();
    const target = favs.find((f) => f.id === favId);
    if (target) {
      target.folder = folder;
      saveFavorites(favs);
    }
  }

  function getFolders() {
    const saved = safeParse(localStorage.getItem(LS_FOLDERS_KEY), null);
    return Array.isArray(saved) && saved.length ? saved : DEFAULT_FOLDERS;
  }

  function addFolder(name) {
    const folders = getFolders();
    const clean = name.trim();
    if (clean && !folders.includes(clean)) {
      folders.push(clean);
      localStorage.setItem(LS_FOLDERS_KEY, JSON.stringify(folders));
    }
    return folders;
  }

  /**
   * Smart Auto-Relinker:
   * يأخذ المفضلة المحفوظة داخل البرنامج ويربطها تلقائياً بأفضل رابط شغال
   * في الاشتراك الحالي (مع تفضيل 4K ثم FHD) حتى لو تغير السيرفر أو تجدد الاشتراك.
   */
  function resolveFavoritesAgainstCatalog(catalogItems = []) {
    const favs = getFavorites();
    const qualityRank = { '4K': 4, 'UHD': 4, 'FHD': 3, 'HD': 2, 'SD': 1, '': 0 };

    // Index catalog by tvgId and normalized tokens for fast matching
    const byTvg = new Map();
    const byClean = new Map();

    for (const item of catalogItems) {
      const qScore = qualityRank[(item.quality || '').toUpperCase()] || 0;
      const tvg = (item.tvgId || '').toLowerCase().trim();
      const clean = cleanFingerprintName(item.name);

      if (tvg) {
        const key = `${item.type}::${tvg}`;
        const prev = byTvg.get(key);
        if (!prev || qScore > (qualityRank[(prev.quality || '').toUpperCase()] || 0)) {
          byTvg.set(key, item);
        }
      }
      if (clean) {
        const key = `${item.type}::${clean}`;
        const prev = byClean.get(key);
        if (!prev || qScore > (qualityRank[(prev.quality || '').toUpperCase()] || 0)) {
          byClean.set(key, item);
        }
      }
    }

    return favs.map((fav) => {
      let match = null;
      if (fav.tvgId) {
        match = byTvg.get(`${fav.type}::${fav.tvgId.toLowerCase().trim()}`);
      }
      if (!match && fav.cleanName) {
        match = byClean.get(`${fav.type}::${fav.cleanName}`);
      }
      // Fuzzy token overlap fallback when server renamed channel slightly (e.g. "beIN Sports 1 HD" -> "beIN Sport 1 4K")
      if (!match && fav.cleanName) {
        const favTokens = fav.cleanName.split(' ').filter((t) => t.length > 1);
        let bestScore = 0;
        for (const item of catalogItems) {
          if (item.type !== fav.type) continue;
          const cClean = cleanFingerprintName(item.name);
          if (!cClean) continue;
          let hits = 0;
          for (const tk of favTokens) {
            if (cClean.includes(tk)) hits++;
          }
          const ratio = favTokens.length ? hits / favTokens.length : 0;
          if (ratio >= 0.72) {
            const score = ratio * 10 + (qualityRank[(item.quality || '').toUpperCase()] || 0);
            if (score > bestScore) {
              bestScore = score;
              match = item;
            }
          }
        }
      }

      if (match) {
        return {
          ...fav,
          url: match.url,
          logo: match.logo || fav.logo,
          quality: match.quality || fav.quality,
          category: match.category || fav.category,
          episodes: match.episodes || fav.episodes,
          relinked: true,
          relinkLabel: 'مربوط تلقائياً بالاشتراك الحالي'
        };
      }
      return {
        ...fav,
        url: fav.lastUrl,
        relinked: false,
        relinkLabel: 'محفوظ بالخزنة المحلية'
      };
    });
  }

  // Watch History & Resume Playback
  function recordHistory(item) {
    const hist = safeParse(localStorage.getItem(LS_HISTORY_KEY), []);
    const fp = buildFingerprint(item);
    const filtered = hist.filter((h) => h.fingerprint !== fp);
    filtered.unshift({
      fingerprint: fp,
      name: item.name,
      type: item.type || 'live',
      category: item.category || '',
      logo: item.logo || '',
      quality: item.quality || '',
      url: item.url,
      watchedAt: new Date().toISOString()
    });
    localStorage.setItem(LS_HISTORY_KEY, JSON.stringify(filtered.slice(0, 40)));
  }

  function getHistory() {
    return safeParse(localStorage.getItem(LS_HISTORY_KEY), []);
  }

  function saveProgress(url, currentTime, duration) {
    if (!url || !duration || duration < 60) return;
    const map = progMap();
    map[url] = { currentTime, duration, updatedAt: Date.now() };
    localStorage.setItem(LS_PROGRESS_KEY, JSON.stringify(map));
  }

  let progCache = null;
  function progMap() {
    if (!progCache) progCache = safeParse(localStorage.getItem(LS_PROGRESS_KEY), {});
    return progCache;
  }
  function getAllProgress() { return progMap(); }
  function getProgress(url) {
    const map = progMap();
    return map[url] || null;
  }

  // Subscriptions Storage (Separated from Favorites!)
  function getSubscriptions() {
    return safeParse(localStorage.getItem(LS_SUBS_KEY), []);
  }

  function saveSubscription(sub) {
    const subs = getSubscriptions();
    const idx = subs.findIndex((s) => s.id === sub.id);
    if (idx >= 0) subs[idx] = sub;
    else subs.unshift(sub);
    localStorage.setItem(LS_SUBS_KEY, JSON.stringify(subs));
    saveIDB(LS_SUBS_KEY, subs);
    return subs;
  }

  function deleteSubscription(subId) {
    // NOTE: Deleting or replacing a subscription NEVER deletes favorites!
    const subs = getSubscriptions().filter((s) => s.id !== subId);
    localStorage.setItem(LS_SUBS_KEY, JSON.stringify(subs));
    saveIDB(LS_SUBS_KEY, subs);
    return subs;
  }

  // Export / Import Vault Backup (.r34backup JSON)
  function exportBackup() {
    const payload = {
      app: 'R-34 IPTV',
      version: 1,
      exportedAt: new Date().toISOString(),
      favorites: getFavorites(),
      folders: getFolders(),
      history: getHistory(),
      progress: safeParse(localStorage.getItem(LS_PROGRESS_KEY), {})
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `R34-Favorites-Backup-${new Date().toISOString().slice(0, 10)}.r34backup.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  function importBackup(jsonText) {
    const data = JSON.parse(jsonText);
    if (!data || !Array.isArray(data.favorites)) {
      throw new Error('ملف النسخة الاحتياطية غير صالح');
    }
    const existing = getFavorites();
    const existingFps = new Set(existing.map((f) => f.fingerprint));
    let added = 0;
    for (const fav of data.favorites) {
      if (!existingFps.has(fav.fingerprint)) {
        existing.push(fav);
        existingFps.add(fav.fingerprint);
        added++;
      }
    }
    saveFavorites(existing);
    if (Array.isArray(data.folders)) {
      const mergedFolders = Array.from(new Set([...getFolders(), ...data.folders]));
      localStorage.setItem(LS_FOLDERS_KEY, JSON.stringify(mergedFolders));
    }
    return { total: existing.length, added };
  }

  return {
    hydrateFromIDB,
    cleanFingerprintName,
    buildFingerprint,
    getFavorites,
    isFavorite,
    toggleFavorite,
    updateFavoriteFolder,
    getFolders,
    addFolder,
    resolveFavoritesAgainstCatalog,
    recordHistory,
    getHistory,
    saveProgress,
    getProgress,
    getSubscriptions,
    saveSubscription,
    deleteSubscription,
    exportBackup,
    importBackup,
    getAllProgress,
    kvGet: readIDB,
    kvSet: saveIDB
  };
})();
