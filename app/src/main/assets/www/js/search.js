/**
 * R-34 Smart Search Engine (محرك البحث الذكي)
 * - تطبيع تلقائي للغة العربية (أ إ آ -> ا، ة -> ه، ى -> ي، إزالة التشكيل)
 * - تصحيح الأخطاء الإملائية (Fuzzy Matching / Levenshtein)
 * - فهم نية البحث (4K، مباشر، أفلام، مسلسلات، رياضة، مفضلة)
 * - دعم البحث الصوتي بالعربية والإنجليزية
 */
window.R34Search = (() => {
  const LS_RECENT_SEARCH = 'R34_RECENT_SEARCHES_V1';

  const SYNONYMS = {
    'رياضه': ['sport', 'sports', 'bein', 'ssc', 'كوره', 'مباراه', 'الرياضيه'],
    'افلام': ['movie', 'movies', 'vod', 'cinema', 'فيلم', 'سينما', 'osn', 'mbc2'],
    'مسلسلات': ['series', 'مسلسل', 'drama', 'دراما', 'shahid', 'netflix'],
    'اطفال': ['kids', 'cartoon', 'كرتون', 'سبيستون', 'disney', 'mbc3'],
    'اخبار': ['news', 'الجزيره', 'العربيه', 'الحدث', 'cnn', 'bbc'],
    'وثائقي': ['doc', 'documentary', 'natgeo', 'ناشيونال', 'جيوغرافيك'],
    '4k': ['uhd', '2160', '2160p', 'ultra', '4k']
  };

  function normalizeText(str = '') {
    return String(str)
      .toLowerCase()
      .replace(/[\u064B-\u065F\u0670]/g, '')
      .replace(/[أإآ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي')
      .replace(/ؤ/g, 'و')
      .replace(/ئ/g, 'ي')
      .replace(/[^\u0600-\u06FFa-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function levenshtein(a, b) {
    if (a === b) return 0;
    if (!a.length) return b.length;
    if (!b.length) return a.length;
    if (Math.abs(a.length - b.length) > 2) return 3;
    const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      let curr = [i];
      for (let j = 1; j <= b.length; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
      }
      for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
    }
    return prev[b.length];
  }

  function search(query, items = [], options = {}) {
    const normQuery = normalizeText(query);
    if (!normQuery) return [];

    const tokens = normQuery.split(' ').filter(Boolean);
    const typeFilter = options.type || 'all';
    const only4K = options.only4K || false;
    const limit = options.limit || 40;

    // Expand query tokens with smart Arabic/English synonyms
    const expandedTokenGroups = tokens.map((tk) => {
      const group = new Set([tk]);
      for (const [k, vals] of Object.entries(SYNONYMS)) {
        if (k === tk || vals.includes(tk)) {
          group.add(k);
          vals.forEach((v) => group.add(v));
        }
      }
      return Array.from(group);
    });

    const scored = [];

    for (const item of items) {
      if (typeFilter !== 'all' && item.type !== typeFilter) continue;
      if (only4K && !['4K', 'UHD'].includes((item.quality || '').toUpperCase())) continue;

      const normName = normalizeText(item.name);
      const normCat = normalizeText(item.category || '');
      const normQual = normalizeText(item.quality || '');
      const combined = `${normName} ${normCat} ${normQual}`;
      const words = combined.split(' ');

      let score = 0;
      let matchedGroups = 0;

      // Exact phrase match bonus
      if (normName === normQuery) score += 200;
      else if (normName.startsWith(normQuery)) score += 120;
      else if (normName.includes(normQuery)) score += 85;
      else if (combined.includes(normQuery)) score += 50;

      for (const group of expandedTokenGroups) {
        let bestTokenScore = 0;
        for (const variant of group) {
          if (normName.includes(variant)) {
            bestTokenScore = Math.max(bestTokenScore, variant === group[0] ? 45 : 28);
          } else if (normCat.includes(variant) || normQual.includes(variant)) {
            bestTokenScore = Math.max(bestTokenScore, variant === group[0] ? 25 : 18);
          } else if (variant.length >= 3) {
            // Fuzzy typo tolerance
            for (const w of words) {
              if (w.length < 3) continue;
              const dist = levenshtein(variant, w);
              if (dist === 1) {
                bestTokenScore = Math.max(bestTokenScore, 22);
                break;
              } else if (dist === 2 && variant.length >= 5) {
                bestTokenScore = Math.max(bestTokenScore, 12);
                break;
              }
            }
          }
        }
        if (bestTokenScore > 0) {
          matchedGroups++;
          score += bestTokenScore;
        }
      }

      if (matchedGroups > 0 && (matchedGroups === expandedTokenGroups.length || score >= 40)) {
        // Boost 4K and Favorites slightly in ranking
        if (['4K', 'UHD'].includes((item.quality || '').toUpperCase())) score += 8;
        if (window.R34Vault && window.R34Vault.isFavorite(item)) score += 12;
        scored.push({ item, score });
      }
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, limit).map((s) => s.item);
  }

  function saveRecentSearch(q) {
    const clean = q.trim();
    if (clean.length < 2) return;
    let list = getRecentSearches().filter((x) => x !== clean);
    list.unshift(clean);
    localStorage.setItem(LS_RECENT_SEARCH, JSON.stringify(list.slice(0, 8)));
  }

  function getRecentSearches() {
    try {
      return JSON.parse(localStorage.getItem(LS_RECENT_SEARCH) || '[]');
    } catch (_) {
      return [];
    }
  }

  function startVoiceSearch(onResult, onStateChange) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      return false;
    }
    const rec = new SR();
    rec.lang = 'ar-SA';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onstart = () => onStateChange && onStateChange(true);
    rec.onend = () => onStateChange && onStateChange(false);
    rec.onerror = () => onStateChange && onStateChange(false);
    rec.onresult = (e) => {
      const transcript = e.results?.[0]?.[0]?.transcript || '';
      if (transcript && onResult) onResult(transcript);
    };
    rec.start();
    return true;
  }

  return {
    normalizeText,
    search,
    saveRecentSearch,
    getRecentSearches,
    startVoiceSearch
  };
})();
