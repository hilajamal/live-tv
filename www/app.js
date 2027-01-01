/* Live TV — smart-TV front end for iptv-org public playlists.
 * Everything is loaded at runtime: the country list and each country's channels,
 * so new channels/countries appear without rebuilding the app. */
(function () {
  'use strict';

  // ---------- config ----------
  var API = 'https://iptv-org.github.io/api/countries.json';
  var PLAYLIST = function (code) { return 'https://iptv-org.github.io/iptv/countries/' + code.toLowerCase() + '.m3u'; };
  var FLAG = function (code) { return 'https://flagcdn.com/w160/' + code.toLowerCase() + '.png'; };
  var DEFAULT_COUNTRY = 'IL';
  var PREVIEW_DELAY = 300;   // ms of rest on a channel before its live preview starts (its picture is shown at once)
  var keyAt = 0;             // last key press: heavy background work waits until the remote rests
  function idleFor(ms) { return Date.now() - keyAt >= ms; }
  var STALL_TIMEOUT = 8000;
  // a Jellyfin film: the first pieces come only once the server has converted them (slow on a big 4K file)
  var JF_HLS = { manifestLoadingTimeOut: 40000, manifestLoadingMaxRetry: 3, levelLoadingTimeOut: 40000, levelLoadingMaxRetry: 4,
    fragLoadingTimeOut: 60000, fragLoadingMaxRetry: 6, fragLoadingRetryDelay: 1500, maxBufferLength: 60, liveSyncDurationCount: 3 };  // ms without playback before trying the next source

  var CAT_HE = {
    general: 'כללי', news: 'חדשות', entertainment: 'בידור', kids: 'ילדים', music: 'מוזיקה',
    sports: 'ספורט', movies: 'סרטים', series: 'סדרות', religious: 'דת', documentary: 'תעודה',
    education: 'חינוך', culture: 'תרבות', lifestyle: 'לייף סטייל', legislative: 'כנסת ופרלמנט',
    business: 'כלכלה', comedy: 'קומדיה', cooking: 'בישול', travel: 'טיולים', science: 'מדע',
    family: 'משפחה', animation: 'אנימציה', classic: 'קלאסי', auto: 'רכב', outdoor: 'טבע ושטח',
    shop: 'קניות', relax: 'רגיעה', weather: 'מזג אוויר', public: 'ציבורי', undefined: 'אחר'
  };

  // rows in this order first; the rest by size; "other" always last
  var CAT_ORDER = ['news', 'general', 'entertainment', 'kids', 'sports', 'movies', 'series', 'music'];

  var GROUP_HE = { special: '✨ אירועים מיוחדים ב-FreeTV', worldnews: '🌍 חדשות באנגלית', main: 'ערוצים מרכזיים', news: 'חדשות', sports: 'ספורט', kids: 'ילדים', entertainment: 'בידור וסדרות',
    movies: 'סרטים', documentary: 'תעודה וטבע', music: 'מוזיקה', lifestyle: 'אוכל, טיולים ולייף סטייל', religious: 'דת ומסורת', world: 'שפות אחרות', other: 'עוד ערוצים' };

  // ---------- platform ----------
  var isTizen = typeof window.tizen !== 'undefined';
  // phones & tablets: touch screen -> touch layout (TV boxes report no coarse pointer)
  var isTouch = !isTizen && !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);
  var isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (isTouch) document.documentElement.classList.add('touch');
  // A phone set to "large font" enlarges only the text (in an app it isn't the browser's zoom), so card texts ran into each other.
  // Measure how much bigger text comes out and scale the whole page down by the same amount: same look, nothing overlaps.
  (function fixTextScale() {
    if (!isTouch || !document.body) return;
    var t = document.createElement('div');
    t.style.cssText = 'position:absolute;visibility:hidden;left:-999px;top:0;font-size:100px;line-height:1;font-family:sans-serif';
    t.textContent = 'X'; document.body.appendChild(t);
    var sc = t.getBoundingClientRect().height / 100; document.body.removeChild(t);
    if (sc > 1.08 && sc < 4) document.documentElement.style.zoom = (1 / sc).toFixed(3);
  })();
  var isWebOS = /Web0S|webOS|NetCast/i.test(navigator.userAgent) || typeof window.webOS !== 'undefined';
  if (isTizen) document.documentElement.classList.add('tizen');
  if (isWebOS) document.documentElement.classList.add('webos');
  var K = { LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, ENTER: 13, BACK_TIZEN: 10009, BACK_ESC: 27, BACKSPACE: 8,
            CH_UP: 427, CH_DOWN: 428, YELLOW: 405, GREEN: 404, RED: 403, BLUE: 406, REW: 412, FF: 417, PLAY_PAUSE: 10252, PLAY: 415, PAUSE: 19, INFO: 457, F: 70 };
  if (isTizen) {
    try {
      ['ChannelUp', 'ChannelDown', 'ColorF2Yellow', 'ColorF1Green', 'ColorF0Red', 'ColorF3Blue', 'MediaRewind', 'MediaFastForward', 'MediaPlayPause', 'MediaPlay', 'MediaPause', 'Info',
       '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'].forEach(function (k) { tizen.tvinputdevice.registerKey(k); });
    } catch (e) {}
  }

  // any code error is shown on screen (and kept), so a fault on a device we can't debug can be photographed
  window.addEventListener('error', function (e) {
    var msg = (e && (e.message || (e.error && e.error.message))) || 'שגיאה';
    try { localStorage.setItem('tv.lastError', JSON.stringify({ m: msg, f: (e.filename || '') + ':' + (e.lineno || 0), t: Date.now(), ua: navigator.userAgent })); } catch (x) {}
    try { var t = document.getElementById('toast'); t.textContent = 'תקלה: ' + msg + ' (שורה ' + (e.lineno || '?') + ')'; t.classList.add('show'); } catch (x) {}
  });

  // ---------- storage ----------
  function load(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

  var settings = load('tv.settings', { country: DEFAULT_COUNTRY, preview: true });
  // the country and preview buttons were removed (Dec 2026): always Israel, preview always on
  if (settings.country !== DEFAULT_COUNTRY || settings.preview !== true) { settings.country = DEFAULT_COUNTRY; settings.preview = true; try { localStorage.setItem('tv.settings', JSON.stringify(settings)); } catch (e) {} }
  // the app always opens on TV — radio only when someone picks it (an update restart keeps the current mode)
  settings.media = load('tv.resumeMedia', null) === 'radio' ? 'radio' : 'tv';
  try { localStorage.removeItem('tv.resumeMedia'); } catch (e) {}
  function isRadio() { return settings.media === 'radio'; }
  // radio stations: the open Radio Browser directory (several mirrors), refreshed like the TV playlists
  var RADIO_HOSTS = ['de2.api.radio-browser.info', 'fi1.api.radio-browser.info', 'de1.api.radio-browser.info'];
  var RADIO_API = function (code, host) {
    return 'https://' + host + '/json/stations/bycountrycodeexact/' + code + '?hidebroken=true&order=votes&reverse=true&limit=400';
  };
  var favs = load('tv.favs', []);       // channel keys
  var recent = load('tv.recent', []);   // channel keys, newest first

  // ---------- state ----------
  var all = [];          // channels of current country
  var rows = [];         // {title, sub, items}
  var dead = {};         // key -> true for this session
  var countries = [];
  var focus = { zone: 'rows', r: 0, c: 0, top: 0 };
  var mode = 'browse';   // browse | player | country
  var current = null;    // playing channel
  var currentList = null;
  var countryFocus = 0;

  var $ = function (id) { return document.getElementById(id); };
  var video = $('video'), stage = $('stage'), rowsEl = $('rows');

  // ---------- scale 1920x1080 stage to screen ----------
  var fitW = 0, fitS = 1;
  function fit() {
    if (isTouch) return;
    var s = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
    // the TV's on-screen keyboard makes the window shorter: keep the size, keep the top in place (no tiny screen)
    var ae = document.activeElement, typing = ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA');
    if (typing && fitW && window.innerWidth === fitW && s < fitS) {
      var a0 = $('app'); a0.style.transform = Math.abs(fitS - 1) < 0.001 ? 'none' : 'scale(' + fitS + ')'; a0.style.top = '0px'; return;
    }
    fitW = window.innerWidth; fitS = s;
    var app = $('app');
    // a transform on an ancestor hides the hardware video layer on Samsung TVs: none when no scaling is needed
    app.style.transform = Math.abs(s - 1) < 0.001 ? 'none' : 'scale(' + s + ')';
    app.style.left = ((window.innerWidth - 1920 * s) / 2) + 'px';
    app.style.top = ((window.innerHeight - 1080 * s) / 2) + 'px';
  }
  window.addEventListener('resize', fit); fit();

  // ---------- clock ----------
  function tick() {
    var d = new Date(), t;
    try { t = d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', hour12: false }); }
    catch (e) { t = ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
    $('clock').textContent = t;
  }
  tick(); setInterval(tick, 10000);

  // ---------- helpers ----------
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function hue(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360; return h; }
  function initials(n) {
    var w = n.replace(/[!-\/:-@\[-`{-~]/g, ' ').trim().split(/\s+/);
    var lead = /^(\d+)(\D?)/.exec(w[0] || '');                          // "5Gold" -> "5G", "5Sport 4K" -> "5S 4K"
    if (lead) return ((lead[1] + lead[2]) + (w[1] && w[1].length <= 3 ? ' ' + w[1] : '')).toUpperCase();
    var num = n.match(/\d+/);
    if (num) return ((w[0] || '').charAt(0) + num[0]).toUpperCase().slice(0, 4);
    return ((w[0] || '?').charAt(0) + (w[1] ? w[1].charAt(0) : '')).toUpperCase();
  }
  function monoOf(ch) { return ch.mono || initials(ch.name); }
  function each(sel, fn) { Array.prototype.forEach.call(document.querySelectorAll(sel), fn); }
  var toastT;
  function toast(msg) { var t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(function () { t.classList.remove('show'); }, 2200); }

  function fetchText(url, timeout) {
    return new Promise(function (res, rej) {
      var x = new XMLHttpRequest();
      x.open('GET', url, true); x.timeout = timeout || 20000;
      x.onload = function () { var ok = (x.status >= 200 && x.status < 300) || (x.status === 0 && x.responseText); if (ok) res(x.responseText); else rej(new Error('HTTP ' + x.status)); };
      x.onerror = x.ontimeout = function () { rej(new Error('network')); };
      x.send();
    });
  }
  // stale-while-revalidate cache in localStorage
  function cached(key, url, onUpdate) {
    var c = load(key, null);
    var p = fetchText(url).then(function (txt) {
      if (!c || c.t !== txt) { save(key, { t: txt, at: Date.now() }); if (c && onUpdate) onUpdate(txt); }
      return txt;
    });
    return c ? Promise.resolve(c.t) : p;
  }

  // ---------- M3U parsing ----------
  function parseM3U(text) {
    var lines = text.split(/\r?\n/), map = {}, order = [], meta = null;
    for (var i = 0; i < lines.length; i++) {
      var l = lines[i].trim();
      if (!l) continue;
      if (l.indexOf('#EXTINF') === 0) {
        var attrs = {}, re = /([\w-]+)="([^"]*)"/g, m;
        while ((m = re.exec(l))) attrs[m[1]] = m[2];
        var title = l.slice(l.lastIndexOf(',') + 1).trim();
        meta = { attrs: attrs, title: title };
      } else if (l[0] !== '#' && meta) {
        var raw = meta.title;
        var name = raw.replace(/\s*\([^)]*\)/g, '').replace(/\s*\[[^\]]*\]/g, '').trim() || raw;
        var id = (meta.attrs['tvg-id'] || '').split('@')[0];
        var key = id || name.toLowerCase();
        var cats = (meta.attrs['group-title'] || 'Undefined').split(';').map(function (s) { return s.trim().toLowerCase(); });
        var q = (raw.match(/\((\d{3,4}p)\)/) || [])[1] || '';
        var flags = [];
        if (/geo-blocked/i.test(raw)) flags.push('חסום גאוגרפית');
        if (/not 24\/7/i.test(raw)) flags.push('לא 24/7');
        if (!map[key]) {
          map[key] = { key: key, name: name, logo: meta.attrs['tvg-logo'] || '', cats: cats, sources: [], quality: q, flags: flags };
          order.push(key);
        }
        map[key].sources.push(l);
        (map[key].srcQ = map[key].srcQ || []).push(parseInt(q, 10) || 0);
        if ((parseInt(q, 10) || 0) > (parseInt(map[key].quality, 10) || 0)) map[key].quality = q;
        if (!map[key].logo && meta.attrs['tvg-logo']) map[key].logo = meta.attrs['tvg-logo'];
        meta = null;
      }
    }
    return order.map(function (k) {
      var c = map[k];
      // highest resolution source first (stable for equal quality)
      var idx = c.sources.map(function (_, i) { return i; });
      idx.sort(function (a, b) { return (c.srcQ[b] - c.srcQ[a]) || (a - b); });
      c.sources = idx.map(function (i) { return c.sources[i]; });
      c.he = HE_NAMES[k];
      if (c.he) { c.orig = c.name; c.name = c.he; }
      return c;
    });
  }

  // foreign news channels: removed at Hila's request (Dec 2026). The row and numbers 301+ come back if entries are added here.
  var WORLD_NEWS = [];
  function keepIL(c) {
    var n = (c.orig || '') + ' ' + c.name;
    if (/i24/i.test(n) && !/עברית|hebrew/i.test(n)) return false;      // i24 only in Hebrew
    if (/ערוץ 24 צרפת/.test(n)) return false;
    if (c.key === 'Channel9.il' || /(^|\s)(ערוץ 9|Channel 9)(\s|$)/i.test(n)) return false;   // channel 9 (Russian) removed at Hila's request, Dec 2026
    if (/(^|\s)(ערוץ הכלכלה|ערוץ הקומדיה|Economy Channel|Comedy Channel|Reality Channel|Vacation Channel|RTG\b)/i.test(n)) return false;   // no guide for these (removed at Hila's request, Dec 2026)
    if (/kabbal|קבלה לעם|kab\.tv/i.test(n + ' ' + (c.sources || []).join(' '))) return false;   // removed at Hila's request, Dec 2026
    if (c.key === 'Now14.il' || /(^|\s)(עכשיו 14|ערוץ 14|(now|channel) ?14)(\s|$)/i.test(n)) return false;   // channel 14 removed for good at Hila's request, Dec 2026
    var g = groupOf(c);
    return g !== 'world' && g !== 'religious';                               // no "other languages" or "religion" rows (Hila's choice)
  }
  function withWorld(list, code) {
    if (code !== 'IL') return list;
    list = list.filter(keepIL);
    var have = {}; list.forEach(function (c) { c.sources.forEach(function (u) { have[u] = 1; }); });
    return list.concat(WORLD_NEWS.filter(function (w) { return !have[w[2]]; }).map(function (w) {
      return { key: w[0], name: w[1], logo: w[3], cats: ['news'], sources: [w[2]], quality: '', flags: [], group: 'worldnews' };
    }));
  }

  // ---------- channel order ----------
  // well-known channels first (by tvg-id), the rest by category, then by name.
  // the viewer can reorder; their order is saved per country and new channels slot in after it.
  var TOP_CHANNELS = {
    IL: ['Kan11.il', 'Keshet12.il', 'Channel13.il', 'Now14.il', 'i24NEWSHebrew.il', 'Channel9.il', 'KanEducational.il',
         'Makan33.il', 'KnessetChannel.il', 'Channel24.il', '5Sport.il', '5Plus.il', '5Live.il', '5Gold.il', '5Stars.il',
         '5Sport4K.il', '5Max.il', 'ArutzHaYeladim.il', 'Junior.il', 'Yalduti.il', 'Hop.il', 'Channel16.il']
  };
  var HE_NAMES = {
    'Kan11.il': 'כאן 11', 'Keshet12.il': 'קשת 12', 'Channel13.il': 'רשת 13', 'Now14.il': 'עכשיו 14',
    'i24NEWSHebrew.il': 'i24NEWS עברית', 'Channel9.il': 'ערוץ 9', 'KanEducational.il': 'כאן חינוכית',
    'Makan33.il': 'מכאן 33', 'KnessetChannel.il': 'ערוץ הכנסת', 'Channel24.il': 'ערוץ 24 (מוזיקה)',
    '5Sport.il': 'ספורט 5', '5Plus.il': 'ספורט 5+', '5Live.il': 'ספורט 5 Live', '5Gold.il': 'ספורט 5 Gold',
    '5Stars.il': 'ספורט 5 Stars', '5Sport4K.il': 'ספורט 5 4K', '5Max.il': 'ספורט 5 Max',
    'ArutzHaYeladim.il': 'ערוץ הילדים', 'One.il': 'ONE', 'One2.il': 'ONE 2', 'Junior.il': "ג'וניור", 'Yalduti.il': 'ילדותי', 'Channel16.il': 'ערוץ 16',
    'ArutzHaTeva.il': 'ערוץ הטבע', 'ArutzHaKochavim.il': 'ערוץ הכוכבים', 'EretzNehederet.il': 'ארץ נהדרת',
    'Foody.il': 'פודי', 'Hidabroot.il': 'הידברות', 'EconomyChannel.il': 'ערוץ הכלכלה', 'ComedyChannel.il': 'ערוץ הקומדיה',
    'MusicIL.il': 'מיוזיק IL', 'Pele.il': 'פלא', 'Logi.il': 'לוגי', 'YaldutiSongs.il': 'ילדותי שירים'
  };
  // groups in display order; every channel lands in exactly one group
  var GROUPS = ['special', 'main', 'news', 'worldnews', 'sports', 'kids', 'entertainment', 'movies', 'documentary', 'music', 'lifestyle', 'religious', 'world', 'other'];
  var GROUP_OF_CAT = {
    sports: 'sports', auto: 'sports', outdoor: 'sports',
    kids: 'kids', animation: 'kids', family: 'kids',
    news: 'news', business: 'news', weather: 'news', legislative: 'news',
    general: 'main', public: 'main',
    entertainment: 'entertainment', series: 'entertainment', comedy: 'entertainment',
    movies: 'movies', classic: 'movies',
    documentary: 'documentary', science: 'documentary', education: 'documentary', culture: 'documentary',
    music: 'music',
    lifestyle: 'lifestyle', cooking: 'lifestyle', travel: 'lifestyle', shop: 'lifestyle', relax: 'lifestyle',
    religious: 'religious'
  };
  var CAT_PRIORITY = ['sports', 'kids', 'news', 'legislative', 'movies', 'documentary', 'music', 'religious', 'cooking', 'travel', 'lifestyle', 'series', 'comedy', 'entertainment', 'general'];
  // known channels whose playlist category is missing or misleading
  var GROUP_FIX = {
    'One2.il': 'sports', 'OneEdge.il': 'sports', 'OneDoco.il': 'sports',
    '5Sport.il': 'sports', '5Plus.il': 'sports', '5Live.il': 'sports', '5Gold.il': 'sports', '5Stars.il': 'sports',
    '5Sport4K.il': 'sports', '5Max.il': 'sports', 'Sport1.il': 'sports', 'Sport2.il': 'sports',
    'Kan11.il': 'main', 'Keshet12.il': 'main', 'Channel13.il': 'main', 'Now14.il': 'main', 'One.il': 'sports',
    'KanEducational.il': 'kids', 'Channel9.il': 'main', 'Makan33.il': 'main', 'KnessetChannel.il': 'news',
    'i24NEWSHebrew.il': 'news', 'i24NEWSArabic.il': 'news', 'i24NEWSFrench.il': 'news', 'i24NEWSEnglishWorld.il': 'news',
    'EconomyChannel.il': 'news', 'ArutzHaTeva.il': 'documentary', 'Channel24.il': 'music', 'Hidabroot.il': 'religious',
    'VivaIstanbul.il': 'entertainment', 'VivaTelenovelas.il': 'entertainment', 'HalaTV.il': 'world', 'RTGint.il': 'world', 'PatefonaTV.il': 'world'
  };
  var SPORT_NAME = /sport|ספורט|\bsports?\b|football|soccer|nba|ufc|racing|golf|tennis|eurosport|espn|\bone ?2?\b/i;
  var NAME_RULES = [
    [/arabic|french|fran[cç]ais|english|russian|\brtg\b|hala|israeli network|عرب|\bru\b/i, 'world'],
    [/kabbal|angel tv|daystar|god tv|church|shelanu|hidabroot|הידברות|torah|תורה|יהדות|kabbalah/i, 'religious'],
    [/doco|docu|דוקו|טבע|nature|history|science|discovery|nat ?geo/i, 'documentary'],
    [/movie|movies|סרט|cinema|film/i, 'movies'],
    [/kid|baby|junior|ילד|yoyo|logi|cartoon|toon/i, 'kids'],
    [/music|מוזיק|karaoke|קריוקי|\bmtv\b|radio/i, 'music'],
    [/food|foody|cook|אוכל|פודי|beauty|lifestyle|לייף|travel|vacation|fashion|style|design|home/i, 'lifestyle'],
    [/drama|comedy|קומדיה|דרמה|series|סדרות|reality|telenovel|viva|turk|savri|נהדרת|humor|הומור|fomo/i, 'entertainment'],
    [/news|חדשות|i24/i, 'news']
  ];
  function groupOf(ch) {
    if (/^ערוץ 16\b/.test(ch.name)) return 'news';                       // the new channel 16: news & current affairs
    if (ch.group) return ch.group;
    if (GROUP_FIX[ch.key]) return GROUP_FIX[ch.key];
    if (ch.cats.indexOf('sports') >= 0 || SPORT_NAME.test(ch.orig || ch.name)) return 'sports';
    for (var i = 0; i < CAT_PRIORITY.length; i++) if (ch.cats.indexOf(CAT_PRIORITY[i]) >= 0 && CAT_PRIORITY[i] !== 'general') return GROUP_OF_CAT[CAT_PRIORITY[i]];
    // channels with no useful category: sort them by what their name says
    var nm = (ch.orig || '') + ' ' + ch.name;
    for (var r = 0; r < NAME_RULES.length; r++) if (NAME_RULES[r][0].test(nm)) return NAME_RULES[r][1];
    if (ch.cats.indexOf('general') >= 0) return 'main';
    for (var j = 0; j < ch.cats.length; j++) if (GROUP_OF_CAT[ch.cats[j]]) return GROUP_OF_CAT[ch.cats[j]];
    return 'other';
  }
  // channels from one family ("FreeTV Movies X", "i24NEWS Y", "5Gold") sort next to each other
  function family(ch) { return (ch.orig || ch.name).toLowerCase().replace(/^(\d+)\D.*/, '$1').split(/\s+/)[0]; }
  function defaultOrder(list, code) {
    var top = TOP_CHANNELS[code] || [], GL = groupList();
    if (isRadio()) return list.slice().sort(function (a, b) {   // radio: group, then known stations, then most popular
      var ga = GL.indexOf(groupOf(a)), gb = GL.indexOf(groupOf(b));
      if (ga !== gb) return ga - gb;
      return (a.rank - b.rank) || (b.pop - a.pop) || a.name.localeCompare(b.name);
    });
    return list.slice().sort(function (a, b) {
      var ya = yesNum(a), yb = yesNum(b);
      if (ya > 300 && yb > 300) return ya - yb;
      if (ya > 300) ya = 0; if (yb > 300) yb = 0;              // English news: numbered 301+, listed with their group
      if (ya || yb) return (ya || 1e6) - (yb || 1e6);
      var ga = GROUPS.indexOf(groupOf(a)), gb = GROUPS.indexOf(groupOf(b));
      if (ga !== gb) return ga - gb;
      var ta = top.indexOf(a.key), tb = top.indexOf(b.key);
      if (ta >= 0 || tb >= 0) return (ta < 0 ? 999 : ta) - (tb < 0 ? 999 : tb);
      var fa = family(a), fb = family(b);
      return fa === fb ? (a.orig || a.name).localeCompare(b.orig || b.name, 'en', { numeric: true }) : fa.localeCompare(fb, 'en');
    });
  }
  // channel numbers as on yes (Israel), so 11 is Kan 11, 55 is Sport 5 …; channels yes doesn't carry get 100 and up
  var YES_NUM = { 'Channel9.il': 9, 'EconomyChannel.il': 10, 'Kan11.il': 11, 'Keshet12.il': 12, 'Channel13.il': 13, 'Now14.il': 14,
    'i24NEWSHebrew.il': 15, 'Channel24.il': 24, 'HalaTV.il': 30, 'Makan33.il': 33, 'VivaTelenovelas.il': 35, 'VivaIstanbul.il': 36,
    'One2.il': 49, 'One.il': 50, 'Sport1.il': 51, 'Sport2.il': 52, '5Sport.il': 55, '5Plus.il': 56, '5Gold.il': 57, '5Live.il': 58,
    '5Stars.il': 59, '5Sport4K.il': 60, 'OneEdge.il': 70, 'OneDoco.il': 71, 'YaldutiSongs.il': 79, 'KanEducational.il': 80,
    'ArutzHaKochavim.il': 86, 'ArutzHaYeladim.il': 87, 'Yalduti.il': 96, 'Hidabroot.il': 97, 'KnessetChannel.il': 99, 'MusicIL.il': 200 };
  var YES_BY_NAME = [[/^yoyo/i, 78], [/^baby\b/i, 81], [/junior|ג'?וניור/i, 93], [/reality channel|ערוץ הריאליטי/i, 27]];
  function yesNum(c) {
    if (isRadio() || settings.country !== 'IL') return 0;
    if (YES_NUM[c.key]) return YES_NUM[c.key];
    if (c.key.indexOf('wn.') === 0) { for (var w = 0; w < WORLD_NEWS.length; w++) if (WORLD_NEWS[w][0] === c.key) return 301 + w; }
    for (var i = 0; i < YES_BY_NAME.length; i++) if (YES_BY_NAME[i][0].test(c.orig || c.name)) return YES_BY_NAME[i][1];
    return 0;
  }
  function assignNumbers(list) {
    var used = {}, n = 100;
    list.forEach(function (c) { c.num = yesNum(c); if (c.num) used[c.num] = 1; });
    if (!isRadio() && settings.country === 'IL') list.forEach(function (c) { if (!c.num) { while (used[n]) n++; c.num = n++; } });
    else list.forEach(function (c, i) { c.num = i + 1; });
  }
  function applyOrder(list) {
    var ordered = defaultOrder(list, settings.country);
    var saved = load(orderKey(), null);
    if (saved && saved.length) {
      var pos = {}; saved.forEach(function (k, i) { pos[k] = i; });
      var known = ordered.filter(function (c) { return c.key in pos; }).sort(function (a, b) { return pos[a.key] - pos[b.key]; });
      var fresh = ordered.filter(function (c) { return !(c.key in pos); });
      ordered = known.concat(fresh);
    }
    assignNumbers(ordered);
    return ordered;
  }
  function orderKey() { return 'tv.order.' + (isRadio() ? 'radio.' : '') + settings.country; }
  function saveOrder() { save(orderKey(), all.map(function (c) { return c.key; })); }

  // ---------- radio ----------
  var RGROUPS = ['main', 'news', 'regional', 'hits', 'mizrahi', 'rock', 'electronic', 'classical', 'music', 'kids', 'religious', 'world', 'other'];
  var RGROUP_HE = { main: 'תחנות מרכזיות', news: 'חדשות ודיבור', regional: 'תחנות אזוריות', hits: 'להיטים ופופ', mizrahi: 'מזרחית וים תיכונית',
    rock: 'רוק ובלוז', electronic: 'אלקטרוני ודאנס', classical: "קלאסית וג'אז", music: 'עוד מוזיקה', kids: 'ילדים', religious: 'דת ומסורת',
    world: 'שפות אחרות', other: 'עוד תחנות' };
  function groupList() { return isRadio() ? RGROUPS : GROUPS; }
  // well-known Israeli stations: one card each (the directory lists many copies), Hebrew name, fixed place
  var KNOWN_RADIO = [
    ['kanbet', 'כאן ב', 'כאן ב', 'main', /kan.?(reshet.?)?bet|reshet.?bet|kan_bet|kan_reshet_bet|כאן ב(?![א-ת])|רשת ב/i],
    ['glz', 'גלצ', 'גלי צה״ל', 'main', /^(?!.*(glglz|galgalatz|galgalaz|גלגלצ)).*(galei.?(zahal|tsahal|tzahal)|\/glz_mp3|גלצ|גלי צה)/i],
    ['glglz', 'גלגלצ', 'גלגלצ', 'main', /^(?!.*sofshavua)(.*(glglz|galgalatz|galgalaz|גלגלצ))/i],
    ['kangimel', 'כאן ג', 'כאן גימל', 'main', /gimm?el|גימל/i],
    ['kan88', '88', 'כאן 88', 'main', /kan.?88|kan_88|^88 ?fm/i],
    ['103fm', '103FM', '103FM', 'main', /103 ?fm/i],
    ['eco99', 'eco99', 'eco99fm', 'main', /eco.?99|99fm_aac/i],
    ['tlv102', '102FM', 'רדיו תל אביב 102FM', 'main', /102 ?fm|102fm|tel aviv 102/i],
    ['radios100', '100FM', 'רדיוס 100FM', 'main', /Radios_100FM|^radios 100 ?fm( רדיוס)?$/i],
    ['kantarbut', 'תרבות', 'כאן תרבות', 'classical', /kan.?tarbut|kan_tarbut|כאן תרבות/i],
    ['kankolhamusica', 'קוה״מ', 'כאן קול המוסיקה', 'classical', /kol.?ha.?musi[ck]a|kan_kol|קול המוסיקה/i],
    ['kanmoreshet', 'מורשת', 'כאן מורשת', 'religious', /moreshet|מורשת/i],
    ['kanreka', 'רקע', 'כאן רקע', 'world', /kan.?reka|רקע/i],
    ['makan', 'مكان', 'מכאן', 'world', /makan|مكان/i],
    ['nostalgia963', '96.3', 'רדיוס נוסטלגי 96.3', 'hits', /nostalgi|96\.3|נוסטלגי/i],
    ['galeiisrael', '94FM', 'גלי ישראל', 'regional', /galei.?israel|גלי ישראל/i],
    ['kolrega', 'קול רגע', 'קול רגע', 'regional', /kol.?rega|קול רגע/i],
    ['haifa', '107.5', 'רדיו חיפה', 'regional', /radio.?haifa|רדיו חיפה|radiohaifa/i],
    ['darom', 'דרום', 'רדיו דרום', 'regional', /darom|רדיו דרום/i],
    ['jerusalem101', '101FM', 'רדיו ירושלים 101', 'regional', /radio.?jerusalem|רדיו ירושלים|jerusalem 101/i],
    ['tsafon', '104.5', 'רדיו צפון 104.5', 'regional', /tsafon|tzafon|104\.5|רדיו צפון/i],
    ['levhamedina', 'לב', 'רדיו לב המדינה', 'regional', /lev.?ha.?medina|לב המדינה/i],
    ['kolbarama', 'ברמה', 'קול ברמה', 'religious', /barama|ברמה/i],
    ['kolchai', 'קול חי', 'קול חי', 'religious', /kol.?c?hai|קול חי/i]
  ];
  var R_RULES = [
    [/religio|torah|jewish|chassid|hasid|חסיד|דתי|תורה|breslev|ברסלב|kabbal|christian|church|gospel|quran|islam|קודש/i, 'religious'],
    [/kids|children|ילדים/i, 'kids'],
    [/mizrah|oriental|מזרחי|ים תיכוני|greek|turk|arabesk/i, 'mizrahi'],
    [/rock|blues|metal|punk|grunge|רוק/i, 'rock'],
    [/trance|edm|electro|house|techno|dance|psy|chill|lounge|ambient|drum|bass/i, 'electronic'],
    [/classical|jazz|קלאסי|ג'אז|opera|symphon/i, 'classical'],
    [/news|talk|current|politic|speech|חדשות|אקטואליה|דיבור/i, 'news'],
    [/pop|hits|top ?40|[6-9]0s|oldies|nostalg|retro|להיטים|kpop|k-pop/i, 'hits']
  ];
  var R_TAG_HE = { news: 'חדשות', talk: 'דיבור', music: 'מוזיקה', pop: 'פופ', rock: 'רוק', jazz: "ג'אז", classical: 'קלאסית',
    oriental: 'מזרחית', hits: 'להיטים', religious: 'דת', electronic: 'אלקטרוני', trance: 'טראנס', blues: 'בלוז', reggae: 'רגאיי',
    oldies: 'נוסטלגיה', 'top 40': 'טופ 40', culture: 'תרבות', sport: 'ספורט', sports: 'ספורט', kids: 'ילדים', arabic: 'ערבית', russian: 'רוסית' };
  // stream hosts measured fastest to start from Israel (0.3–0.7 s, vs ~1.5 s for the others)
  var RADIO_FAST = /glzwizzlv\.bynetcdn\.com|eco01\.livecdn\.biz|cdn\.cybercdn\.live|cdna\.streamgates\.net|\.il\.cdn-redge\.media\/livehls\/oil\/kancdn-live\/live\/radio|kancdn\.medonecdn\.net\/livehls\/oil\/kancdn-live\/live\/radio/i;
  function parseRadio(text) {
    var list = []; try { list = JSON.parse(text); } catch (e) { return []; }
    var map = {}, order = [];
    list.forEach(function (st) {
      var url = st.url_resolved || st.url; if (!url || st.lastcheckok === 0) return;
      var name = (st.name || '').replace(/^#\s*/, '').replace(/\s+/g, ' ').trim(); if (!name) return;
      name = name.replace(/^radios 100 ?fm\s*-\s*100%\s*/i, '100FM ').replace(/\?{2,}\s*(-\s*)?/g, '').trim() || name;
      var dig = /radios-audio\/100([a-z][a-z0-9]+)\//i.exec(url);                  // 100FM's digital channels share one name
      if (dig && /^radios 100 ?fm$/i.test(name)) name = '100FM ' + dig[1].charAt(0).toUpperCase() + dig[1].slice(1);
      var hay = name + ' ' + url, known = null, rank = 999;
      for (var i = 0; i < KNOWN_RADIO.length; i++) if (KNOWN_RADIO[i][4].test(hay)) { known = KNOWN_RADIO[i]; rank = i; break; }
      if (settings.country !== 'IL') { known = null; rank = 999; }
      var key = 'r.' + (known ? known[0] : name.toLowerCase().replace(/[^a-z0-9\u0590-\u05ff\u0600-\u06ff\u0400-\u04ff]+/g, ''));
      var tags = (st.tags || '').toLowerCase().split(',').map(function (t) { return t.trim(); }).filter(Boolean);
      var c = map[key];
      if (!c) {
        c = map[key] = { key: key, name: known ? known[2] : name, mono: known ? known[1] : (name.length <= 6 ? name : ''), logo: '', cats: [], sources: [], srcRank: [], quality: '', flags: [],
          rank: rank, pop: 0, tags: [], lang: (st.languagecodes || '').toLowerCase(), group: known ? known[3] : null, radio: true };
        order.push(key);
      }
      c.pop += (st.votes || 0) + 10 * (st.clickcount || 0);
      tags.forEach(function (t) { if (c.tags.indexOf(t) < 0) c.tags.push(t); });
      if (!c.lang && st.languagecodes) c.lang = st.languagecodes.toLowerCase();
      var fav = st.favicon || '';
      if (fav && /\.(png|jpe?g|svg|webp|gif|ico)(\?|$)|gstatic|imgur|cloudfront/i.test(fav) && (!c.logo || (/^http:/.test(c.logo) && /^https:/.test(fav)))) c.logo = fav;
      if (c.sources.indexOf(url) < 0) {
        // fastest, most reliable first: https before http, direct audio before HLS, better bitrate first
        c.sources.push(url);
        c.srcRank.push((/^https:/.test(url) ? 0 : 100) + ((st.hls || /\.m3u8/i.test(url)) ? 10 : 0) - Math.min(9, Math.round((st.bitrate || 0) / 40)) - (RADIO_FAST.test(url) ? 30 : 0));

      }
    });
    return order.map(function (k) {
      var c = map[k];
      var idx = c.sources.map(function (_, i) { return i; }).sort(function (a, b) { return (c.srcRank[a] - c.srcRank[b]) || (a - b); });
      c.sources = idx.map(function (i) { return c.sources[i]; });
      var hay = c.name + ' ' + c.tags.join(' ');
      if (!c.group) {
        var foreign = c.lang && !/\b(he|en)\b/.test(c.lang) && /\b(ar|ru|am|fr|es|uk|yi|ro|fa)\b/.test(c.lang);
        if (foreign || /arab|عرب|russian|русск|amhar/i.test(hay)) c.group = 'world';
        for (var r = 0; !c.group && r < R_RULES.length; r++) if (R_RULES[r][0].test(hay)) c.group = R_RULES[r][1];
        if (!c.group) c.group = c.tags.length ? 'music' : 'other';
      }
      c.cats = c.tags.map(function (t) { return R_TAG_HE[t]; }).filter(function (t, i, a) { return t && a.indexOf(t) === i; }).slice(0, 3);
      if (!c.cats.length) c.cats = [RGROUP_HE[c.group]];
      return c;
    });
  }
  function fetchRadio(code) {
    var key = 'tv.cache.radio.' + code, c = load(key, null), i = 0;
    function attempt() {
      return fetchText(RADIO_API(code, RADIO_HOSTS[i]), 12000).catch(function (e) { if (++i < RADIO_HOSTS.length) return attempt(); throw e; });
    }
    var p = attempt().then(function (txt) { save(key, { t: txt, at: Date.now() }); return txt; });
    // cached list shows at once; a fresh one is used next time (radio lists change slowly)
    if (c) { p.catch(function () {}); return Promise.resolve(c.t); }
    return p;
  }

  // ---------- rows ----------
  function byKey(k) { for (var i = 0; i < all.length; i++) if (all[i].key === k) return all[i]; return null; }
  // ---------- even logos: trimmed copies hosted with the app (tools/make_logos.py), drawn at one visual size ----------
  var LOGO_BASE = 'https://hilajamal.github.io/live-tv/', logoMap = load('tv.logos', null) || {};
  // 1st choice: high-resolution logos made for dark screens (tv-logo/tv-logos, trimmed, shipped with the app)
  var HD_LOGOS = [[/^ערוץ 9$/, 'channel9-il'], [/^כאן 11$/, 'kan11-il'], [/^קשת 12$/, 'keshet12-il'], [/^רשת 13$/, 'reshet13-il'],
    [/^עכשיו 14$/, 'channel14-il'], [/^i24/i, 'i24-news-il'], [/^ערוץ 24/, 'channel-24-il'], [/^מכאן/, 'makan-33-il'],
    [/^ONE$/i, 'one-il'], [/^ONE 2$/i, 'one2-il'], [/^One Doco$/i, 'one-doco-il'], [/^ספורט 5$/, '5sport-il'], [/^ספורט 5\+$/, '5plus-il'],
    [/^ספורט 5 Gold$/i, '5gold-il'], [/^ספורט 5 Live$/i, '5live-il'], [/^ספורט 5 Stars$/i, '5stars-il'], [/^ספורט 5 4K$/i, '5sport4k-il'],
    [/^כאן חינוכית$/, 'kan-kids-il'], [/^Baby$/i, 'baby-channel-il'], [/^ערוץ הכוכבים$/, 'star-channel-il'], [/^ג'וניור$/, 'junior-channel-il'],
    [/^ערוץ הכנסת$/, 'knesset-channel-il'], [/^Viva Telenovelas$/i, 'viva-il'], [/^Vamos$/i, 'vamos-channel-il']];
  function hdLogo(c) { for (var i = 0; i < HD_LOGOS.length; i++) if (HD_LOGOS[i][0].test(c.name)) return LOGO_BASE + 'logos-hd/' + HD_LOGOS[i][1] + '.png'; return ''; }
  var ftvLogo = {};                                            // 2nd: FreeTV's own clean white logo for that live channel
  function evenLogos() {
    all.forEach(function (c) {
      if (!c.orgLogo) c.orgLogo = c.logo || '';
      var hd = hdLogo(c), f = ftvLogo[epgOf[c.key]], m = logoMap[c.orgLogo];
      c.logo = hd || f || (m ? LOGO_BASE + m : c.orgLogo);       // 3rd: our trimmed copy of the original
    });
  }
  // new logos arrived: the channel data always takes them; the screen is redrawn where that's harmless
  function logosChanged() {
    if (mode === 'browse') { rendered = {}; renderRows(); applyFocus(); }
    else rendered = {};                                       // the list is redrawn on the way back
    if (typeof zsOpen === 'function' && zsOpen()) zsPaint();
  }
  function setFreeTvLogos(lives) {
    var changed = false;
    (lives || []).forEach(function (l) {
      if (!l.logo || !l.id) return;
      var u = (l.logo.indexOf('//') === 0 ? 'https:' : '') + l.logo;
      u = u.replace(/dsth=\d+/, 'dsth=512').replace(/dstw=\d+/, 'dstw=512');
      if (ftvLogo[l.id] !== u) { ftvLogo[l.id] = u; changed = true; }
    });
    if (changed && all.length) { evenLogos(); logosChanged(); }
  }
  function loadLogoMap() {
    var x = new XMLHttpRequest();
    x.open('GET', LOGO_BASE + 'logos.json?d=' + new Date().toDateString().replace(/ /g, ''), true);
    x.onload = function () {
      if (x.status !== 200) return;
      try {
        var m = JSON.parse(x.responseText); if (JSON.stringify(m) === JSON.stringify(logoMap)) return;
        logoMap = m; save('tv.logos', m);
        if (all.length) { evenLogos(); logosChanged(); }
      } catch (e) {}
    };
    x.send();
  }
  setTimeout(loadLogoMap, 4000);
  // every logo gets the same amount of picture: a wide one is drawn wide and low, a square one smaller and taller
  // the drawn part of each logo (transparent margins measured once, kept per address), so every logo gets the same visual size
  var ltrim = load('tv.ltrim', null) || {}, trimQ = [], trimBusy = false, trimSaveT = null;
  function queueTrim(u) { if (ltrim[u] === undefined && trimQ.indexOf(u) < 0) { trimQ.push(u); if (!trimBusy) nextTrim(); } }
  function nextTrim() {
    if (!idleFor(900)) { trimBusy = true; setTimeout(nextTrim, 500); return; }   // never while the user is moving around
    var u = trimQ.shift(); if (!u) { trimBusy = false; return; }
    trimBusy = true;
    var im = new Image(); im.crossOrigin = 'anonymous';
    var done = function (v) {
      ltrim[u] = v; clearTimeout(trimSaveT); trimSaveT = setTimeout(function () { save('tv.ltrim', ltrim); }, 2000);
      if (v) Array.prototype.forEach.call(document.querySelectorAll('img'), function (x) { if (x.src === u && x._share) logoFit(x, x._share); });
      setTimeout(nextTrim, 30);
    };
    im.onload = function () {
      try {
        var W = Math.min(256, im.naturalWidth), H = Math.round(W * im.naturalHeight / im.naturalWidth);
        var c = document.createElement('canvas'); c.width = W; c.height = H;
        var g = c.getContext('2d'); g.drawImage(im, 0, 0, W, H);
        var d = g.getImageData(0, 0, W, H).data, x0 = W, y0 = H, x1 = -1, y1 = -1;
        for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) if (d[(y * W + x) * 4 + 3] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        if (x1 < 0 || (x0 === 0 && y0 === 0 && x1 === W - 1 && y1 === H - 1)) { done(0); return; }   // nothing to trim
        done([x0 / W, y0 / H, (x1 - x0 + 1) / W, (y1 - y0 + 1) / H]);
      } catch (e) { done(0); }                                // the site doesn't allow reading the picture
    };
    im.onerror = function () { done(0); };
    im.src = u;
  }
  // every logo gets the same amount of picture: a wide one is drawn wide and low, a square one smaller and taller
  window.logoFit = function (im, share) {
    var box = im.parentNode; if (!box || !im.naturalWidth) return;
    im._share = share || 0.56;
    var bw = box.clientWidth, bh = box.clientHeight; if (!bw || !bh) return;
    var t = ltrim[im.src]; if (t === undefined) queueTrim(im.src);
    if (!t) t = [0, 0, 1, 1];
    var r = (im.naturalWidth * t[2]) / (im.naturalHeight * t[3]), area = bw * bh * im._share;
    var w = Math.sqrt(area * r), h = w / r;                  // size of the drawn part
    if (w > bw) { w = bw; h = w / r; } if (h > bh) { h = bh; w = h * r; }
    var fw = w / t[2], fh = h / t[3];                        // the whole picture, margins included
    im.style.maxWidth = 'none'; im.style.maxHeight = 'none'; im.style.flex = 'none';
    im.style.width = Math.round(fw) + 'px'; im.style.height = Math.round(fh) + 'px';
    im.style.transform = 'translate(' + Math.round((0.5 - (t[0] + t[2] / 2)) * fw) + 'px,' + Math.round((0.5 - (t[1] + t[3] / 2)) * fh) + 'px)';
  };
  function buildRows() {
    evenLogos();
    rows = [];
    var f = favs.map(byKey).filter(Boolean);
    var r = recent.map(byKey).filter(Boolean);
    if (f.length) rows.push({ title: '★ המועדפים שלי', items: f });
    var jr = jfMainRow(); if (jr) rows.push(jr);
    if (r.length) rows.push({ title: recentTitle(), items: r.slice(0, 12) });
    var groups = {}, GH = isRadio() ? RGROUP_HE : GROUP_HE;
    // TV: the few news channels sit at the end of the main row, not in a row of their own (Hila's choice)
    var main = [], news = [];
    all.forEach(function (ch) {
      var g = groupOf(ch);
      if (!isRadio() && g === 'main') { main.push(ch); return; }
      if (!isRadio() && g === 'news') { news.push(ch); return; }
      (groups[g] = groups[g] || []).push(ch);
    });
    if (main.length || news.length) groups.main = main.concat(news);
    groupList().forEach(function (g) {
      if (!groups[g] || groups[g].length === all.length) return;
      rows.push({ title: GH[g], items: groups[g] });
      if (g === 'main') { var sr = isRadio() ? chartsRow() : sportRow(); if (sr) rows.push(sr); }
    });
    // the full list goes last: at the top it would just repeat the first category
    rows.push({ title: isRadio() ? 'כל התחנות' : 'כל הערוצים', items: all });
  }

  // ---------- radio: the charts Galgalatz broadcast on Fridays, whole, from the station's own podcasts ----------
  // the list is a file on the site, looked at every day by the job on GitHub: a new chart appears without a new version
  var charts = null, chartsBusy = false;
  function chartsRow() {
    if (settings.country !== 'IL') return null;
    if (!charts) { var c = load('tv.charts', null); if (c && c.length) charts = c; chartsLoad(); if (!charts) return null; }
    var pos = vodPos();
    return { title: '🏆 מצעדי יום שישי של גלגלצ', charts: true, items: charts.map(function (x) {
      var p = pos['chart:' + x.id], D = x.day.split('-'), h = Math.floor(x.min / 60), m = x.min % 60;
      return { key: 'chart:' + x.id, name: x.t, num: '', cats: [], flags: [], sources: [], logo: '', mono: '🏆', chart: x, pct: p && p.d ? Math.round(p.t / p.d * 100) : 0,
        when: +D[2] + '.' + +D[1] + '.' + D[0], len: (h > 2 ? h + ' שעות' : h === 2 ? 'שעתיים' : 'שעה') + (m ? ' ו-' + m + ' דק׳' : '') };
    }) };
  }
  function chartsLoad() {
    if (chartsBusy) return; chartsBusy = true; setTimeout(function () { chartsBusy = false; }, 3600e3);
    fetchText(UPDATE_BASE + 'charts.json?t=' + Math.floor(Date.now() / 6e5)).then(function (t) {
      var L = JSON.parse(t).items; if (!L || !L.length) return; var same = JSON.stringify(L) === JSON.stringify(charts); charts = L; save('tv.charts', L);
      if (!same && isRadio() && mode === 'browse' && rows.length) chartsPaint(focusedChannel() && focusedChannel().key);
    }).catch(function () { chartsBusy = false; });
  }
  function chartsPaint(key) {
    var z = focus.zone; buildRows(); rendered = {}; renderRows();
    for (var r = 0; r < rows.length; r++) for (var c = 0; c < rows[r].items.length; c++) if (rows[r].items[c].key === key) { focus.r = r; focus.c = c; focus.zone = z; applyFocus(); return; }
    focus.r = Math.min(focus.r, rows.length - 1); applyFocus();
  }
  function chartCardHTML(ch) {
    return '<div class="card chcard" data-k="' + esc(ch.key) + '" style="background:linear-gradient(150deg,hsl(' + hue(ch.name.split(',')[0]) + ',55%,30%),#1a0a10)"><div class="cc-t">' + esc(ch.name) + '</div><div class="cc-s">' + esc(ch.when) + '</div>' + (ch.pct ? '<i class="jc-bar"><b style="width:' + ch.pct + '%"></b></i>' : '') + '</div>';
  }
  function chartPlay(x) {
    var key = 'chart:' + x.id, p = vodPos()[key], at = p && p.t > 30 ? p.t : 0;
    startEpisode({ key: key, name: x.t, vod: true, chart: x, fromMain: true, prog: 'גלגלצ' + (x.h ? ' · ' + x.h : ''), sources: [x.u], cats: [], flags: [], logo: '', num: '', mono: '🏆' }, at);
    renderRadioNow(current);
    if (at) toast('ממשיך מ-' + fmtClock(at));
  }
  function chartNext(x) {                                            // a chart in parts: from 100-81 on to 80-61, and so to the top
    var b = function (y) { return y.t.split(/[,:]/)[0]; }, n = function (y) { var m = /(?:מקומות |: )(\d+)/.exec(y.t); return m ? +m[1] : 0; }, best = null;
    (charts || []).forEach(function (y) { if (b(y) === b(x) && n(y) && n(y) < n(x) && n(x) <= 100 && Math.abs(new Date(y.day) - new Date(x.day)) < 20 * 864e5 && (!best || n(y) > n(best))) best = y; });
    return best;
  }

  // "carry on watching" from the VOD server, right on the channels screen: one OK and the film goes on
  function jfMainRow() {
    if (!jf || isRadio()) return null;
    var kept = load(jfLibKey(), null), l = kept && kept.resume || [];
    if (!l.length) return null;
    return { title: '⏯ ממשיכים לצפות', jf: true, items: l.slice(0, 12).map(function (x) {
      var it = jfItem(x); return { key: 'jfc:' + x.Id, name: it.jf.series && it.jf.type === 'Episode' ? it.jf.series : it.t, num: '', cats: [], flags: [], sources: [], logo: '', jfCard: it };
    }) };
  }
  function jfCardHTML(ch) {
    var it = ch.jfCard, left = it.jf.min && it.pct ? Math.max(1, Math.round(it.jf.min * (100 - it.pct) / 100)) : 0;
    return '<div class="card jfcard" data-k="' + esc(ch.key) + '"><img loading="lazy" src="' + esc(it.img) + '" alt="" onerror="this.style.visibility=\'hidden\'">' +
      '<div class="name">' + esc(ch.name) + (left ? ' · נותרו ' + left + ' דק׳' : '') + '</div>' + (it.pct ? '<i class="jc-bar"><b style="width:' + it.pct + '%"></b></i>' : '') + '</div>';
  }
  function cardHTML(ch) {
    if (ch.jfCard) return jfCardHTML(ch);
    if (ch.chart) return chartCardHTML(ch);
    if (ch.spCard) return spCardHTML(ch);
    var logo = ch.logo
      ? '<img loading="lazy" src="' + esc(ch.logo) + '" onload="logoFit(this)" onerror="this.parentNode.innerHTML=\'<span class=mono>' + esc(monoOf(ch)) + '</span>\'">'
      : '<span class="mono' + (monoOf(ch).length > 3 ? ' sm' : '') + '">' + esc(monoOf(ch)) + '</span>';
    var cls = 'card' + (favs.indexOf(ch.key) >= 0 ? ' is-fav' : '') + (dead[ch.key] ? ' dead' : '') + (current && current.key === ch.key ? ' playing-now' : '') + (picked === ch ? ' picked' : '');
    var bg = ch.logo ? '' : ' style="background:linear-gradient(135deg,hsl(' + hue(ch.name) + ',55%,32%),hsl(' + (hue(ch.name) + 40) % 360 + ',60%,18%))"';
    var ep = cardEpg(ch); if (ep) cls += ' has-prog';
    return '<div class="' + cls + '" data-k="' + esc(ch.key) + '"' + bg + '>' + '<span class="num">' + ch.num + '</span><span class="star">★</span><div class="logo">' + logo + '</div><div class="name">' + esc(shortName(ch)) + '</div>' + ep + '</div>';
  }

  // "FreeTV" in a channel's name only takes room (its logo says it already)
  function shortName(ch) { return (ch.name || '').replace(/^\s*free\s*tv\s+/i, '').replace(/\s+free\s*tv\s*$/i, '') || ch.name; }
  function cardEpg(ch) {
    var nn = nowNext(ch); if (!nn || !nn.now) return '';
    return '<div class="c-prog"><span>' + esc(nn.now.t) + '</span><i style="width:' + pct(nn.now) + '%"></i></div>';
  }
  var rendered = {};
  function renderRows() {
    rendered = {};
    if (!rows.length || !all.length) { rowsEl.innerHTML = '<div class="empty">לא נמצאו ערוצים למדינה הזו. נסו מדינה אחרת מהתפריט העליון.</div>'; return; }
    rowsEl.innerHTML = rows.map(function (row, i) {
      return '<section class="row' + (row.items === all ? ' all-row' : '') + '" data-r="' + i + '"><div class="row-title">' + icTitle(row.title) + '</div><div class="track"></div></section>';
    }).join('');
    ensureRendered();
  }
  // only fill tracks near the focused row (keeps big countries fast on TV hardware)
  var farT = null, arrowAt = 0;
  function ensureRendered(far) {
    var secs = rowsEl.children, later = false;
    for (var i = 0; i < rows.length; i++) {
      if (!secs[i] || !secs[i].querySelector('.track')) continue;
      var d = Math.abs(i - focus.r), near = isTouch || d <= 2;
      if (near && !rendered[i]) {
        if (d === 2 && !far && Date.now() - arrowAt < 60) { later = true; continue; }   // moving with the arrows: two rows away is drawn once the remote rests
        secs[i].querySelector('.track').innerHTML = rows[i].items.map(cardHTML).join(''); rendered[i] = true;
      }
      else if (!near && rendered[i]) { secs[i].querySelector('.track').innerHTML = ''; rendered[i] = false; }
    }
    if (later) { clearTimeout(farT); farT = setTimeout(function farRows() { if (!idleFor(400)) { farT = setTimeout(farRows, 300); return; } ensureRendered(true); }, 350); }
  }
  function refreshCards() { rendered = {}; ensureRendered(); applyFocus(); }

  // ---------- focus ----------
  var STEP = 256 + 22, ROW_H = 262;
  function realCh(c) { return c && c.spCard ? c.spCard.ch : c; }
  function focusedChannel() { var row = rows[focus.r]; return row && row.items[focus.c]; }

  function applyFocus() {
    each('.focus', function (el) { el.classList.remove('focus'); });
    each('.row.active', function (el) { el.classList.remove('active'); });
    if (focus.zone === 'top') {
      document.querySelectorAll('.top-btn')[focus.top].classList.add('focus');
      placeRing(-1);
      return;
    }
    if (!rows.length) { placeRing(-1); return; }
    ensureRendered();
    rowsEl.style.transform = 'translateY(' + (-focus.r * ROW_H) + 'px)';
    var sec = rowsEl.children[focus.r]; if (!sec) return;
    sec.classList.add('active');
    var track = sec.querySelector('.track');
    var off = Math.max(0, focus.c - 1) * STEP;
    track.style.transform = 'translateX(' + off + 'px)';   // RTL: item 0 sits at the right edge
    var card = track.children[focus.c]; if (card) card.classList.add('focus');
    each('.card.picked', function (el) { el.classList.remove('picked'); });
    if (picked) each('.card', function (el) { if (el.getAttribute('data-k') === picked.key && el.closest('.row') === sec) el.classList.add('picked'); });
    placeRing(focus.c - off / STEP);
    heroSoon();
  }
  // one focus frame for the whole screen: drawn once, then only slid (the TV never repaints a glow or a shadow)
  var ring = null;
  function placeRing(slot) {
    if (!ring) { ring = document.createElement('div'); ring.id = 'fring'; $('rows-viewport').appendChild(ring); }
    var on = slot >= 0 && focus.zone === 'rows' && !picked && !isTouch && mode !== 'player' && !!rows.length;
    ring.className = on ? 'on' : '';
    if (on) ring.style.transform = 'translateX(' + (-slot * STEP) + 'px)';
  }
  // a key press only moves the focus; the texts, the picture and the preview follow right after that frame is on screen.
  // holding an arrow: they wait until it is let go, so the row keeps gliding
  var heroT = null, moveAt = 0;
  function heroSoon() {
    var now = Date.now(), quick = now - moveAt < 170; moveAt = now;
    clearTimeout(heroT);
    heroT = setTimeout(function () {
      var raf = window.requestAnimationFrame || function (f) { setTimeout(f, 16); };
      raf(function () { setTimeout(function () { showHero(focusedChannel()); }, 0); });
    }, quick ? 200 : 0);
  }

  var previewT, movedAt = 0, movedN = 0;
  // an arrow on the channels screen: a preview still loading is dropped at once, so the next press is never kept waiting
  function browseMoved() {
    var now = Date.now(); movedN = now - movedAt < 900 ? movedN + 1 : 0; movedAt = now;
    clearTimeout(previewT); warmStop('');
    if (current && !current.radio && !stage.classList.contains('playing')) { clearTimeout(stallT); try { if (hls) hls.stopLoad(); } catch (e) {} current = null; markPlaying(); }
  }
  function previewWait() { return movedN ? 600 : PREVIEW_DELAY; }                   // going past channels one after another: a little more rest before the stream is opened
  function showHero(ch) {
    if (!ch) return;
    if (ch.spCard) {
      var sp = ch.spCard.p, rc = ch.spCard.ch, lv = sp.s <= Date.now(); wantInfo(sp);
      $('hero-title').textContent = shortName(rc); $('hero-num').textContent = 'ערוץ ' + rc.num;
      $('hero-tags').innerHTML = lv ? '' : '<span class="tag">' + (reminded(rc, sp) ? 'יש תזכורת · OK לביטול' : 'OK — להזכיר לי') + '</span>'; $('hero-sub').textContent = '';
      var hs = $('hero-epg'); hs.innerHTML = '<div class="e-now"><span class="e-lbl">' + (lv ? 'עכשיו' : 'בהמשך') + '</span><span class="e-t">' + esc(sp.t) + '</span><span class="e-time">' + rng(sp) + '</span></div>' + (lv ? '<div class="g-bar"><i style="width:' + pct(sp) + '%"></i></div>' : '') + (sp.d ? '<p class="e-desc">' + esc(sp.d) + '</p>' : ''); hs.style.display = '';
      if (mode !== 'browse') return;
      clearTimeout(previewT); if (current && current.key === rc.key) return;
      setStageLogo(rc); if (settings.preview && !isTouch) previewT = setTimeout(function () { play(rc, all, true); }, previewWait()); else stopPlayback();
      return;
    }
    if (ch.jfCard) {
      var it = ch.jfCard;
      $('hero-title').textContent = ch.name; $('hero-num').textContent = 'VOD · ממשיכים לצפות';
      $('hero-tags').innerHTML = it.m ? '<span class="tag">' + esc(it.m) + '</span>' : '';
      $('hero-sub').textContent = it.jf.type === 'Episode' ? it.t : '';
      var he = $('hero-epg'); he.innerHTML = it.d ? '<p class="e-desc">' + esc(it.d) + '</p>' : ''; he.style.display = it.d ? '' : 'none';
      if (mode !== 'browse') return;
      clearTimeout(previewT); stopPlayback(); setStageLogo(ch);
      return;
    }
    if (ch.chart) {
      $('hero-title').textContent = ch.name; $('hero-num').textContent = 'גלגלצ · ' + ch.when; $('hero-tags').innerHTML = '<span class="tag">' + esc(ch.len) + '</span>'; $('hero-sub').textContent = ch.chart.h ? 'עם ' + ch.chart.h : '';
      $('hero-epg').innerHTML = ''; $('hero-epg').style.display = 'none';
      if (mode !== 'browse') return;
      clearTimeout(previewT); stopPlayback(); setStageLogo(ch);
      return;
    }
    $('hero-title').textContent = ch.name;
    $('hero-num').textContent = (ch.radio ? 'תחנה ' : 'ערוץ ') + ch.num;
    var tags = ch.cats.map(function (c) { return '<span class="tag">' + esc(CAT_HE[c] || c) + '</span>'; });
    var q = qualityOf(ch); if (q) tags.push('<span class="tag">' + q + '</span>');
    clearTimeout(probeQuality.t); probeQuality.t = setTimeout(function () { probeQuality(ch); }, 700);
    if (favs.indexOf(ch.key) >= 0) tags.push('<span class="tag fav">★ מועדף</span>');
    $('hero-tags').innerHTML = tags.join('');
    $('hero-sub').textContent = dead[ch.key] ? 'השידור לא היה זמין בניסיון האחרון' : (ch.flags.join(' · ') || '');
    var nn = nowNext(ch), he = $('hero-epg');
    if (ch.radio) wantNowNextInfo(ch);
    if (nn) {
      he.innerHTML = (nn.now ? '<div class="e-now"><span class="e-lbl">עכשיו</span><span class="e-t">' + esc(nn.now.t) + '</span><span class="e-time">' + rng(nn.now) + '</span></div><div class="g-bar"><i style="width:' + pct(nn.now) + '%"></i></div>' +
        (nn.now.d ? '<p class="e-desc">' + esc(nn.now.d) + '</p>' : '') : '') +
        (nn.next ? '<div class="e-next"><span class="e-lbl">אחר כך</span><span class="e-time">' + hhmm(nn.next.s) + '</span><span class="e-t">' + esc(nn.next.t) + '</span></div>' : '');
      he.style.display = '';
    } else { he.innerHTML = ''; he.style.display = 'none'; }
    if (mode !== 'browse') return;
    restSoon(ch);
    clearTimeout(previewT);
    if (current && current.key === ch.key) return;
    setStageLogo(ch);
    if (settings.preview && !isTouch && !editing) previewT = setTimeout(function () { if (rows[focus.r] && all.indexOf(ch) >= 0) play(ch, rows[focus.r].items, true); }, previewWait());   // (the list may have been swapped meanwhile: TV ↔ radio)
    else stopPlayback();
  }
  // radio: what is on air, written out in full on the big screen (no cut-off text)
  var rnowCh = null;
  function renderRadioNow(ch) {
    rnowCh = ch || rnowCh; ch = rnowCh;
    var el = $('rnow'); if (!el) return;
    if (ch && ch.chart) {
      var cx = ch.chart, cd = cx.day.split('-');
      el.innerHTML = '<div class="rn-t">' + esc(cx.t) + '</div><div class="rn-time">' + (cx.h ? esc('עם ' + cx.h) + ' · ' : '') + +cd[2] + '.' + +cd[1] + '.' + cd[0] + '</div>' + (cx.d ? '<div class="rn-d">' + esc(cx.d) + '</div>' : ''); return;
    }
    if (!ch || !ch.radio) { el.innerHTML = ''; return; }
    var nn = nowNext(ch), h = '';
    if (nn && nn.now) {
      wantInfo(nn.now);
      h += '<div class="rn-t">' + esc(nn.now.t) + '</div><div class="rn-time">' + rng(nn.now) + '</div>' +
        '<div class="rn-bar"><i style="width:' + pct(nn.now) + '%"></i></div>' +
        (nn.now.d ? '<div class="rn-d">' + esc(nn.now.d) + '</div>' : '');
    } else h += '<div class="rn-t">' + esc(ch.name) + '</div>';
    if (nn && nn.next) h += '<div class="rn-next">אחר כך ' + hhmm(nn.next.s) + ' · ' + esc(nn.next.t) + '</div>';
    el.innerHTML = h;
  }
  // ---------- an instant picture on the big screen while the live preview loads ----------
  function picOf(ch) {
    if (ch.jfCard) return ch.jfCard.bg || ch.jfCard.img || '';
    var nn = nowNext(ch), u = nn && nn.now && nn.now.i || '';
    return u.replace(/dstw=\d+/, 'dstw=960').replace(/dsth=\d+/, 'dsth=540');
  }
  var picCache = {};
  function prePic(u) {                                       // fetch and decode ahead, so showing it costs nothing
    if (!u || picCache[u]) return;
    var im = new Image(); picCache[u] = im; im.src = u;
    if (im.decode) im.decode().catch(function () {});
    var ks = Object.keys(picCache); if (ks.length > 40) delete picCache[ks[0]];
  }
  var frames = {}, frameKeys = [], frameBad = 0;
  function stagePic(ch) {
    var img = $('stage-pic'), cv = $('stage-frame');
    if (!img) return;
    stage.classList.remove('pic'); img.classList.remove('show'); cv.classList.remove('show');
    img.removeAttribute('data-k');
    if (!ch || ch.radio || mode !== 'browse') return;
    var f = frames[ch.key];
    if (f && Date.now() - f.t < 5 * 60e3) {
      try { cv.getContext('2d').drawImage(f.c, 0, 0, cv.width, cv.height); cv.classList.add('show'); stage.classList.add('pic'); return; } catch (e) {}
    }
    var u = picOf(ch); if (!u) return;
    img.setAttribute('data-k', ch.key);
    img.onload = function () { if (img.getAttribute('data-k') === ch.key) { img.classList.add('show'); stage.classList.add('pic'); } };
    img.onerror = function () { img.removeAttribute('data-k'); };
    if (img.getAttribute('src') !== u) img.src = u; else if (img.complete && img.naturalWidth) img.onload();
  }
  // while a preview plays (and the remote rests), keep a small copy of its picture for coming back to that channel
  function grabFrame() {
    if (frameBad > 2 || mode !== 'browse' || !current || current.radio || current.vod || !video.videoWidth || !stage.classList.contains('playing') || video.classList.contains('switching') || !idleFor(900) || document.hidden) return;
    try {
      var f = frames[current.key] || { c: document.createElement('canvas') };
      f.c.width = 384; f.c.height = 216;
      var g = f.c.getContext('2d'); g.drawImage(video, 0, 0, 384, 216);
      var px = g.getImageData(0, 0, 384, 216).data, lit = 0;
      for (var i = 0; i < px.length; i += 4 * 97) if (px[i] + px[i + 1] + px[i + 2] > 60) lit++;
      if (lit < 20) { frameBad++; return; }                   // black: this TV doesn't hand out its video picture (or a black scene)
      frameBad = 0; f.t = Date.now(); frames[current.key] = f;
      var k = frameKeys.indexOf(current.key); if (k >= 0) frameKeys.splice(k, 1);
      frameKeys.push(current.key);
      if (frameKeys.length > 10) delete frames[frameKeys.shift()];
    } catch (e) {}                                            // a source that doesn't allow reading its picture
  }
  setInterval(grabFrame, 2500);
  // resting on a channel: its address is looked up, the neighbours' pictures are fetched
  var restT = null;
  function restSoon(ch) {
    clearTimeout(restT);
    warm(ch);
    restT = setTimeout(function () {
      if (mode !== 'browse' || focusedChannel() !== ch) return;
      var list = rows[focus.r].items, i = list.indexOf(ch);
      [list[i + 1], list[i - 1], list[i + 2], list[i - 2]].forEach(function (c) { if (c) prePic(picOf(c)); });
      var up = rows[focus.r - 1], dn = rows[focus.r + 1];
      [up, dn].forEach(function (r) { var c = r && r.items[Math.min(focus.c, r.items.length - 1)]; if (c) prePic(picOf(c)); });
    }, 250);
  }
  function setStageLogo(ch) {
    stagePic(ch);
    renderRadioNow(ch);
    var img = $('stage-logo'), mono = $('stage-mono');
    stage.style.background = 'radial-gradient(circle at 50% 40%,hsl(' + hue(ch.name) + ',45%,22%),#000 75%)';
    // the monogram only where there is no logo, or the logo fails: never both on screen (a cached logo may never fire onload)
    mono.style.fontSize = monoOf(ch).length > 3 ? '120px' : '';
    img.onerror = function () { img.style.display = 'none'; mono.textContent = monoOf(ch); };
    img.onload = null;
    if (ch.logo) { mono.textContent = ''; img.style.display = ''; if (img.getAttribute('src') !== ch.logo) img.src = ch.logo; }
    else { mono.textContent = monoOf(ch); img.style.display = 'none'; img.removeAttribute('src'); }
    stage.classList.remove('playing');
    // full screen: the picture usually comes at once, so nothing is shown before it; only if it's late — logo on black
    clearTimeout(lateT); stage.classList.remove('late'); lateT = setTimeout(function () { if (!stage.classList.contains('playing')) stage.classList.add('late'); }, 900);
  }
  var lateT = null;

  // ---------- playback ----------
  // ===== playback, tuned for fast zapping =====
  // 1. one long-lived hls.js instance (no teardown/re-init between channels)
  // 2. last frame stays on screen (dimmed) until the new channel's first frame — no black flash
  // 3. no bandwidth probe before start; short timeouts so a dead source fails over in seconds
  // 4. neighbours are pre-warmed: DNS/TLS/redirects resolved before you press the key
  // 5. the source that worked last time is tried first
  // 6. rapid presses only show the banner; the stream starts once you stop on a channel
  var RADIO_HLS = { liveSyncDurationCount: 5, liveMaxLatencyDurationCount: 30, maxBufferLength: 40, levelLoadingMaxRetry: 4, fragLoadingMaxRetry: 6 };      // sound is small: half a minute is kept
  var HLS_CFG = {
    enableWorker: true, lowLatencyMode: false, autoStartLoad: false,
    startLevel: -1, testBandwidth: false, abrEwmaDefaultEstimate: 4000000, abrBandWidthUpFactor: 0.8, capLevelToPlayerSize: false,
    startFragPrefetch: true, maxBufferLength: 12, backBufferLength: 6,
    manifestLoadingTimeOut: 5000, manifestLoadingMaxRetry: 1,
    levelLoadingTimeOut: 5000, levelLoadingMaxRetry: 1,
    fragLoadingTimeOut: 7000, fragLoadingMaxRetry: 2
  };
  // playlists fetched by the pre-warm are handed straight to hls.js (live playlists can't use the HTTP cache)
  var plCache = {};   // url -> {text, url, t}
  function CachedLoader(cfg) { this.inner = new Hls.DefaultConfig.loader(cfg); this.stats = this.inner.stats; this.context = null; }
  CachedLoader.prototype.load = function (ctx, cfg, cb) {
    var c = plCache[ctx.url], maxAge = ctx.type === 'manifest' ? 60000 : 8000;
    if (c && Date.now() - c.t < maxAge) {
      delete plCache[ctx.url];                 // use once; hls.js refreshes live playlists from the network
      var st = this.stats, now = (window.performance && performance.now()) || Date.now();
      st.loading.start = st.loading.first = st.loading.end = now;
      st.loaded = st.total = c.text.length;
      this.context = ctx;
      setTimeout(function () { cb.onSuccess({ url: c.url, data: c.text }, st, ctx, null); }, 0);
      return;
    }
    this.inner.load(ctx, cfg, cb); this.context = ctx; this.stats = this.inner.stats;
  };
  CachedLoader.prototype.abort = function () { this.inner.abort(); };
  CachedLoader.prototype.destroy = function () { this.inner.destroy(); };
  CachedLoader.prototype.getResponseHeader = function (n) { return this.inner.getResponseHeader ? this.inner.getResponseHeader(n) : null; };
  CachedLoader.prototype.getCacheAge = function () { return this.inner.getCacheAge ? this.inner.getCacheAge() : null; };

  // Sport 5's 4K stream is HEVC, but its pieces (MPEG-TS) are marked as H.264: every player then tries the wrong
  // decoder — sound, no picture. The mark is corrected on the way to the player.   returns true when it was wrong
  function fixTsHevc(buf) {
    var d = new Uint8Array(buf), n = d.length, pmt = -1, vid = -1, marks = [], hevc = false;
    if (n < 376 || d[0] !== 0x47 || d[188] !== 0x47) return false;
    for (var i = 0; i + 188 <= n; i += 188) {
      if (d[i] !== 0x47) return false;
      var pid = (d[i + 1] & 31) << 8 | d[i + 2], start = d[i + 1] & 64, o = i + 4 + (d[i + 3] & 32 ? d[i + 4] + 1 : 0);
      if (!start || o > i + 180) continue;
      if (pid === 0) { var a = o + 1 + d[o]; pmt = (d[a + 10] & 31) << 8 | d[a + 11]; }
      else if (pid === pmt) {
        var k = o + 1 + d[o], end = k + 3 + ((d[k + 1] & 15) << 8 | d[k + 2]) - 4, j = k + 12 + ((d[k + 10] & 15) << 8 | d[k + 11]);
        while (j < end && j < i + 184) { if (d[j] === 0x1b) { vid = (d[j + 1] & 31) << 8 | d[j + 2]; marks.push(j); } j += 5 + ((d[j + 3] & 15) << 8 | d[j + 4]); }
      } else if (pid === vid && !hevc) {
        // a picture that begins with HEVC's own parts: delimiter (46 01) then VPS (40 01)
        var vps = false, aud = false;
        for (var b = o; b < i + 184; b++) if (!d[b] && !d[b + 1] && d[b + 2] === 1 && d[b + 4] === 1) { if (d[b + 3] === 0x40) vps = true; if (d[b + 3] === 0x46) aud = true; }
        if (!vps) { if (!aud) return false; continue; }
        hevc = true;
      }
    }
    if (hevc) marks.forEach(function (m) { d[m] = 0x24; });
    return hevc;
  }
  var tsFixed = {};                                                                   // stream address -> its mark was wrong
  function TsLoader(cfg) { this.inner = new Hls.DefaultConfig.loader(cfg); this.stats = this.inner.stats; this.context = null; }
  // the neighbours' first pieces are kept in memory (the streams forbid the browser from caching them): used once, at once
  var segCache = {}, segKeys = [];
  function segKeep(u, data) {
    if (!data || data.byteLength > 6e6) return;
    if (!segCache[u]) segKeys.push(u);
    segCache[u] = { d: data, t: Date.now() };
    while (segKeys.length > 4) delete segCache[segKeys.shift()];
  }
  function segTake(u) {
    var c = segCache[u]; if (!c) return null;
    delete segCache[u]; var i = segKeys.indexOf(u); if (i >= 0) segKeys.splice(i, 1);
    return Date.now() - c.t < 20000 ? c.d : null;
  }
  TsLoader.prototype.load = function (ctx, cfg, cb) {
    var kept = segTake(ctx.url);
    if (kept) {
      var st0 = this.stats, now0 = (window.performance && performance.now()) || Date.now(), hv = hls && ctx.frag && hls.levels && hls.levels[ctx.frag.level], sr = order[srcPos];
      if (hv && isHevc(hv)) try { if (fixTsHevc(kept)) tsFixed[sr] = 1; } catch (e) {}
      st0.loading.start = st0.loading.first = st0.loading.end = now0; st0.loaded = st0.total = kept.byteLength; this.context = ctx;
      setTimeout(function () { cb.onSuccess({ url: ctx.url, data: kept }, st0, ctx, null); }, 0);
      return;
    }
    var me = this, l = hls && ctx.frag && hls.levels && hls.levels[ctx.frag.level], src = order[srcPos], c2 = cb;
    if (l && isHevc(l)) {
      c2 = Object.assign({}, cb, { onSuccess: function (r, st, cx, nd) {
        try { if (r.data && r.data.byteLength && fixTsHevc(r.data) && !tsFixed[src]) { tsFixed[src] = 1; dlog('HEVC marked as H.264: corrected'); } } catch (e) { dlog('ts ' + e); }
        cb.onSuccess(r, st, cx, nd);
      } });
    }
    me.inner.load(ctx, cfg, c2); me.context = ctx; me.stats = me.inner.stats;
  };
  TsLoader.prototype.abort = function () { this.inner.abort(); };
  TsLoader.prototype.destroy = function () { this.inner.destroy(); };
  TsLoader.prototype.getResponseHeader = CachedLoader.prototype.getResponseHeader;
  TsLoader.prototype.getCacheAge = CachedLoader.prototype.getCacheAge;

  var hls = null, stallT, order = [], srcPos = 0, usedResolved = false;
  // always the best picture: start on a mid level for a fast first frame, then lock to the top level
  function topLevel(levels) {
    var top = 0;
    for (var i = 0; i < levels.length; i++) {
      var a = levels[i], b = levels[top];
      if ((a.height || 0) > (b.height || 0) || ((a.height || 0) === (b.height || 0) && a.bitrate > b.bitrate)) top = i;
    }
    return top;
  }
  function applyQuality() {
    if (!hls || !hls.levels || hls.levels.length < 2 || hls.capTo) return;          // capTo: the top one gave no picture on this TV
    var top = topLevel(hls.levels);
    if (hls.currentLevel !== top || hls.autoLevelEnabled) hls.nextLevel = top;   // lock: never drop or switch mid-play
    hls.autoLevelCapping = -1;
  }
  // real picture quality per channel: measured while playing, or read once from the stream's own list (when you stop on it);
  // the public list's "(1080p)" is only a fallback — it's missing for many channels and sometimes wrong
  var resOf = load('tv.res', {});         // key -> {q: '1080p', m: measured?, t: time}
  function resLabel(h) { return h >= 2000 ? '4K' : h >= 1000 ? '1080p' : h >= 700 ? '720p' : h >= 500 ? h + 'p' : h ? h + 'p' : ''; }
  function qualityOf(ch) { var r = resOf[ch.key]; return (r && r.q) || ch.quality || ''; }
  var probing = {};
  function probeQuality(ch) {
    if (!ch || ch.radio || ch.vod || probing[ch.key]) return;
    var r = resOf[ch.key]; if (r && (r.m || Date.now() - r.t < 7 * 864e5)) return;
    var u = ch.sources[0]; if (!u) return;
    probing[ch.key] = 1;
    get(u, false, function (x) {
      var hs = x ? (x.responseText.match(/RESOLUTION=\d+x(\d+)/g) || []).map(function (m) { return +m.split('x')[1]; }) : [];
      if (!hs.length) return;
      var q = resLabel(Math.max.apply(null, hs));
      resOf[ch.key] = { q: q, t: Date.now() }; save('tv.res', resOf);
      var f = focusedChannel && focusedChannel(); if (f && f.key === ch.key && mode === 'browse') showHero(ch);
    });
  }
  var goodSrc = load('tv.goodSrc', {});     // channel key -> source url that last worked
  var resolved = {};                         // url -> {u: final url after redirects, t: time}
  var warming = {};
  var RESOLVE_TTL = 10 * 60 * 1000;
  var isM3U8 = function (u) { return /\.m3u8?(\?|$)/i.test(u); };
  // hls.js (MSE) everywhere it is supported, Samsung included (that's how the stream shows reliably there); iOS uses its native player
  var hlsOK = !!(window.Hls && Hls.isSupported()) && !isIOS;
  if (hlsOK) { HLS_CFG.pLoader = CachedLoader; HLS_CFG.fLoader = TsLoader; }

  var noPicSrc = load('tv.nopic', {}) || {};
  var health = load('tv.health', {}) || {};           // the nightly check on GitHub: links that answered but gave no picture
  function badSrc(u) { return (noPicSrc[u] && Date.now() - noPicSrc[u] < 14 * 864e5) || (health.bad && health.bad.indexOf(u) >= 0 && Date.now() - health.at < 3 * 864e5); }
  setTimeout(function () { get('https://raw.githubusercontent.com/hilajamal/live-tv/health/health.json?t=' + Math.floor(Date.now() / 36e5), false, function (x) { try { var h = JSON.parse(x.responseText); if (h.at) { health = { at: h.at, bad: h.bad || [] }; save('tv.health', health); } } catch (e) {} }); }, 15000);
  // this link plays without a picture here: on to the channel's next one
  function nextLink() {
    var u = order[srcPos]; dlog('no picture from link ' + (srcPos + 1) + '/' + order.length);
    if (srcPos >= order.length - 1) return false;
    noPicSrc[u] = Date.now(); save('tv.nopic', noPicSrc);
    if (goodSrc[current.key] === u) { delete goodSrc[current.key]; save('tv.goodSrc', goodSrc); }
    if (nat.on || nat.pending) nativeOff(false);
    killHls(); srcPos++; trySource(); return true;
  }
  function sourcesFor(ch) {
    var g = goodSrc[ch.key], list = ch.sources.slice();
    var i = list.indexOf(g);
    if (i > 0) { list.splice(i, 1); list.unshift(g); }
    if (list.length > 1) list = list.filter(function (u) { return !badSrc(u); }).concat(list.filter(badSrc));       // gave no picture on this TV: last
    return list;
  }
  function finalUrl(u) { var r = resolved[u]; return r && Date.now() - r.t < RESOLVE_TTL ? r.u : null; }

  // pre-warm a channel: resolve redirects, then pull the exact playlist + first segment
  // the player will ask for, so they come from the HTTP cache when you switch
  var MAX_START_BW = isTizen ? 1600000 : 2500000;           // start at <=3.5 Mbps for a fast first frame; ABR climbs after
  var variantFor = {};                  // master url -> chosen variant url
  function abs(base, rel) { try { return new URL(rel, base).href; } catch (e) { return rel; } }
  function get(u, bin, cb) {
    var x = new XMLHttpRequest();
    x.open('GET', u, true); x.timeout = 6000;
    if (bin) x.responseType = 'arraybuffer';
    x.onload = function () { cb(x.status === 200 ? x : null); };
    x.onerror = x.ontimeout = function () { cb(null); };
    x.send(); return x;
  }
  function pickVariant(text, base, top) {
    var lines = text.split(/\r?\n/), v = [];
    for (var i = 0; i < lines.length; i++) {
      var m = /^#EXT-X-STREAM-INF:.*?BANDWIDTH=(\d+)/.exec(lines[i]);
      if (m) { var j = i + 1; while (j < lines.length && (!lines[j] || lines[j][0] === '#')) j++; if (lines[j]) v.push({ bw: +m[1], u: abs(base, lines[j].trim()) }); }
    }
    if (!v.length) return null;
    v.sort(function (a, b) { return a.bw - b.bw; });
    if (top) return v[v.length - 1].u;   // pre-warmed: start straight on the best picture (no quality jump later)
    var best = v[0];
    v.forEach(function (x) { if (x.bw <= MAX_START_BW) best = x; });
    return best.u;
  }
  // what is being fetched ahead for a neighbour gives way the moment the viewer moves on: the network and the
  // processor then belong to the key press and to the channel that was chosen
  var warmRun = [];
  function warmX(u, x) { if (x) { warmRun.push({ u: u, x: x }); if (warmRun.length > 24) warmRun.shift(); } }
  function warmStop(keep) {
    var L = warmRun; warmRun = [];
    L.forEach(function (w) { if (w.u === keep) { warmRun.push(w); return; } if (w.x.readyState !== 4) { try { w.x.abort(); } catch (e) {} delete lastDeep[w.u]; } delete warming[w.u]; });
  }
  function warmMedia(text, base, own) {
    var lines = text.split(/\r?\n/), segs = [], init = null, ended = /#EXT-X-ENDLIST/.test(text);
    for (var i = 0; i < lines.length; i++) {
      var l = lines[i].trim();
      var m = /^#EXT-X-MAP:.*URI="([^"]+)"/.exec(l); if (m) init = abs(base, m[1]);
      if (l && l[0] !== '#') segs.push(abs(base, l));
    }
    if (init) warmX(own, get(init, true, function () {}));
    var seg = ended ? segs[0] : segs[Math.max(0, segs.length - 3)]; // where hls.js starts (live: 3 from the edge)
    if (seg && !segCache[seg]) warmX(own, get(seg, true, function (x) { if (x && !init) segKeep(seg, x.response); }));
  }
  var lastDeep = {};
  function warm(ch, deep) {
    if (!ch) return;
    var u = sourcesFor(ch)[0];
    if (!u || !isM3U8(u) || warming[u] || (!deep && finalUrl(u))) return;   // endless radio streams can't be pre-fetched
    if (deep && Date.now() - (lastDeep[u] || 0) < 5000) return;   // at most once per 5s per channel
    if (deep) lastDeep[u] = Date.now();
    warming[u] = 1;
    try {
      warmX(u, get(finalUrl(u) || u, false, function (x) {
        delete warming[u];
        if (!x || !/#EXTM3U/.test(x.responseText)) return;
        var base = x.responseURL || u;
        resolved[u] = { u: base, t: Date.now() };
        if (!deep) return;
        plCache[base] = { text: x.responseText, url: base, t: Date.now() };
        var vu = pickVariant(x.responseText, base, true);
        if (vu) {
          variantFor[base] = vu;
          warmX(u, get(vu, false, function (y) {
            if (!y) return;
            plCache[vu] = { text: y.responseText, url: y.responseURL || vu, t: Date.now() };
            warmMedia(y.responseText, y.responseURL || vu, u);
          }));
        } else warmMedia(x.responseText, base, u);
      }));
    } catch (e) { delete warming[u]; }
  }
  function warmAround(list, ch, deep) {
    if (ch && ch.radio) return;                                   // radio: nothing but the station that is heard
    if (!list || !ch) return;
    var i = list.indexOf(ch), n = list.length;
    if (i < 0 || n < 2) return;
    warm(list[(i + 1) % n], deep); warm(list[(i - 1 + n) % n], deep);
  }
  // while watching, keep the neighbours' warm data fresh (live playlists move on)
  var deepT;
  function keepWarm() {
    clearInterval(deepT);
    deepT = setInterval(function () { if (mode === 'player' && current && !document.hidden) warmAround(currentList, current, true); }, 6000);
  }

  // ---- the TV's own player (Android TV: ExoPlayer via the app; Samsung: AVPlay) — hardware 4K/HEVC, full quality ----
  // It draws under the page (see-through while it plays). Live channels: the page's player finds a working stream
  // first and hands over once the TV's player shows a picture. Films from the server: straight to the TV's player.
  // While it plays, the page's <video> element reports the TV player's time, length and state, so the time bar,
  // resume, subtitles and the rest work unchanged.
  var NV_WHY = '';
  // ---- where a film can really be entered ----
  // Samsung's player lands a jump on the nearest full picture (every few seconds), but its clock goes on from the moment
  // that was asked for: from then on the subtitles are early by the difference. So the list of full pictures is read from
  // the file itself (its index: a few small reads), and jumps are asked for exactly there. Clock and picture then agree.
  var KF = {}, kfOrder = [];
  function kfKey(u) { return String(u).split('?')[0]; }
  function kfRead(u, from, len, cb) {
    var x = new XMLHttpRequest(), done = false, fin = function (v) { if (done) return; done = true; cb(v); };
    x.open('GET', u, true); x.responseType = 'arraybuffer'; x.timeout = 12000; x.setRequestHeader('Range', 'bytes=' + from + '-' + (from + len - 1));
    x.onreadystatechange = function () { if (x.readyState === 2 && x.status !== 206) { fin(null); try { x.abort(); } catch (e) {} } };      // the whole film instead of a piece: no
    x.onload = function () { fin(x.response ? new Uint8Array(x.response) : null); }; x.onerror = x.ontimeout = function () { fin(null); };
    x.send();
  }
  function kfUint(b, p, n) { var v = 0; for (var i = 0; i < n; i++) v = v * 256 + b[p + i]; return v; }
  // MKV: id and size of the element at p
  function ebml(b, p) {
    if (p + 2 > b.length) return null;
    var n = 1, m = 0x80; while (n <= 4 && !(b[p] & m)) { n++; m >>= 1; } if (n > 4 || p + n >= b.length) return null;
    var id = kfUint(b, p, n), q = p + n, k = 1; m = 0x80; while (k <= 8 && !(b[q] & m)) { k++; m >>= 1; } if (k > 8 || q + k > b.length) return null;
    var s = b[q] & (m - 1), all = s === m - 1; for (var i = 1; i < k; i++) { if (b[q + i] !== 255) all = false; s = s * 256 + b[q + i]; }
    return { id: id, p: q + k, size: all ? Infinity : s, end: q + k + (all ? Infinity : s) };
  }
  function ebmlEach(b, p, end, fn) { var e; while (p < end && (e = ebml(b, p))) { if (fn(e) === false) return; p = e.end; } }
  function kfMkv(u, cb) {
    kfRead(u, 0, 131072, function (b) {
      if (!b) { cb(null); return; }
      var seg = 0, scale = 1e6, track = 0, cues = 0, more = 0;
      var heads = function (b, e, base) { ebmlEach(b, e.p, Math.min(e.end, b.length), function (s) {
        if (s.id !== 0x4DBB) return; var id = 0, pos = 0;
        ebmlEach(b, s.p, s.end, function (x) { if (x.id === 0x53AB) id = kfUint(b, x.p, x.size); if (x.id === 0x53AC) pos = kfUint(b, x.p, x.size); });
        if (id === 0x1C53BB6B) cues = base + pos; if (id === 0x114D9B74) more = base + pos;
      }); };
      ebmlEach(b, 0, b.length, function (e) { if (e.id === 0x18538067) { seg = e.p; return false; } });
      if (!seg) { cb(null); return; }
      ebmlEach(b, seg, b.length, function (e) {
        if (e.id === 0x114D9B74) heads(b, e, seg);
        else if (e.id === 0x1549A966) ebmlEach(b, e.p, Math.min(e.end, b.length), function (x) { if (x.id === 0x2AD7B1) scale = kfUint(b, x.p, x.size); });
        else if (e.id === 0x1654AE6B) ebmlEach(b, e.p, Math.min(e.end, b.length), function (t) { if (t.id !== 0xAE) return; var n = 0, ty = 0; ebmlEach(b, t.p, Math.min(t.end, b.length), function (x) { if (x.id === 0xD7) n = kfUint(b, x.p, x.size); if (x.id === 0x83) ty = b[x.p]; }); if (ty === 1 && !track) track = n; });
        else if (e.id === 0x1C53BB6B) cues = cues || e.p - 12;
        else if (e.id === 0x1F43B675) return false;
      });
      var read = function () {
        kfRead(u, cues, 262144, function (c) {
          var off = 0, e = c && ebml(c, 0); if (e && e.id !== 0x1C53BB6B) { for (off = 0; off < 16 && !(e && e.id === 0x1C53BB6B); off++) e = ebml(c, off); }
          if (!e || e.id !== 0x1C53BB6B) { cb(null); return; }
          var parse = function (c) {
            var L = []; ebmlEach(c, e.p, Math.min(e.end, c.length), function (q) {
              if (q.id !== 0xBB || q.end > c.length) return; var t = -1, tr = 0;
              ebmlEach(c, q.p, q.end, function (x) { if (x.id === 0xB3) t = kfUint(c, x.p, x.size); if (x.id === 0xB7) ebmlEach(c, x.p, x.end, function (y) { if (y.id === 0xF7 && (!tr || kfUint(c, y.p, y.size) === track)) tr = kfUint(c, y.p, y.size); }); });
              if (t >= 0 && (!track || !tr || tr === track)) L.push(t * scale / 1e9);
            }); cb(L);
          };
          if (e.end <= c.length || c.length < 262144) parse(c); else if (e.size > 8e6) cb(null); else kfRead(u, cues, Math.ceil(e.end), function (d) { if (d) parse(d); else cb(null); });
        });
      };
      if (cues) read(); else if (more) kfRead(u, more, 4096, function (h) { var e = h && ebml(h, 0); if (e) heads(h, e, seg); if (cues) read(); else cb(null); }); else cb(null);
    });
  }
  // MP4: the picture track's sync samples, with their times
  function kfMp4(u, cb) {
    var box = function (b, p) { if (p + 8 > b.length) return null; var s = kfUint(b, p, 4), h = 8; if (s === 1) { s = kfUint(b, p + 8, 8); h = 16; } return { t: String.fromCharCode(b[p + 4], b[p + 5], b[p + 6], b[p + 7]), p: p + h, end: s ? p + s : Infinity, size: s }; };
    var kids = function (b, x) { var o = {}, p = x.p, k; while (p < x.end && (k = box(b, p)) && k.size !== 0) { (o[k.t] = o[k.t] || []).push(k); p = k.end; } return o; };
    var find = function (at, n) {
      if (n > 12) { cb(null); return; }
      kfRead(u, at, 16, function (b) {
        var x = b && box(b, 0); if (!x || !x.size) { cb(null); return; }
        if (x.t !== 'moov') { find(at + x.end, n + 1); return; }
        if (x.size > 12e6) { cb(null); return; }
        kfRead(u, at, x.size, function (m) { var L = null; try { L = m && table(m); } catch (e) {} cb(L); });
      });
    };
    var table = function (b) {
      var L = null, mv = kids(b, box(b, 0)), mscale = 1000; if (mv.mvhd) mscale = kfUint(b, mv.mvhd[0].p + (b[mv.mvhd[0].p] ? 20 : 12), 4);
      (mv.trak || []).forEach(function (tk) {
        if (L) return; var t = kids(b, tk), md = kids(b, t.mdia[0]), hd = md.hdlr[0].p; if (String.fromCharCode(b[hd + 8], b[hd + 9], b[hd + 10], b[hd + 11]) !== 'vide') return;
        var mh = md.mdhd[0].p, ts = kfUint(b, mh + (b[mh] ? 20 : 12), 4), st = kids(b, kids(b, md.minf[0]).stbl[0]); if (!st.stss) return;
        var shift = 0;                                                           // the edit list: what of the track is shown, and from when
        if (t.edts) { var el = kids(b, t.edts[0]).elst; if (el) { var q = el[0].p, v = b[q], n = kfUint(b, q + 4, 4), r = q + 8; for (var i = 0; i < n; i++) { var d = kfUint(b, r, v ? 8 : 4), mt = v ? kfUint(b, r + 8, 8) : kfUint(b, r + 4, 4), empty = v ? b[r + 8] === 255 : mt === 4294967295; if (empty) shift += d / mscale; else { shift -= mt / ts; break; } r += v ? 20 : 12; } } }
        var want = {}, s = st.stss[0].p, ns = kfUint(b, s + 4, 4), S = []; for (var j = 0; j < ns; j++) S.push(kfUint(b, s + 8 + j * 4, 4) - 1);
        var run = function (x, fn) { var p = x.p, n = kfUint(b, p + 4, 4), at = 0, k = 0; for (var i = 0; i < n && k < S.length; i++) { var c = kfUint(b, p + 8 + i * 8, 4), dv = kfUint(b, p + 12 + i * 8, 4); while (k < S.length && S[k] < at + c) { fn(k, S[k] - at, dv); k++; } at += c; fn(-1, c, dv); } };
        var T = [], acc = 0; run(st.stts[0], function (k, n, d) { if (k < 0) acc += n * d; else T[k] = acc + n * d; });
        if (st.ctts) run(st.ctts[0], function (k, n, d) { if (k >= 0) T[k] += d > 2147483647 ? d - 4294967296 : d; });
        L = T.map(function (x) { return x / ts + shift; });
      });
      return L;
    };
    find(0, 0);
  }
  // the repacked / converted stream: the beginnings of its pieces
  function kfHls(u, cb, deep) {
    var x = new XMLHttpRequest(); x.open('GET', u, true); x.timeout = 12000; x.onerror = x.ontimeout = function () { cb(null); };
    x.onload = function () {
      var t = x.responseText || '', L = [], at = 0;
      if (/#EXT-X-STREAM-INF/.test(t) && !deep) { var l = t.split('\n').filter(function (s) { return s.trim() && s.charAt(0) !== '#'; })[0]; if (l) kfHls(new URL(l.trim(), u).href, cb, true); else cb(null); return; }
      t.replace(/#EXTINF:([\d.]+)/g, function (m, d) { L.push(at); at += +d; return m; }); cb(L);
    }; x.send();
  }
  function kfLoad(u) {
    var k = kfKey(u), e = KF[k]; if (e) return e;
    e = KF[k] = { list: null, done: false, wait: [] }; kfOrder.push(k); if (kfOrder.length > 4) delete KF[kfOrder.shift()];
    var t0 = Date.now(), fin = function (L) {
      if (e.done) return; e.done = true; e.list = L && L.length > 1 ? L.sort(function (a, b) { return a - b; }) : null;
      dlog('film index: ' + (e.list ? e.list.length + ' places' : 'none') + ' in ' + (Date.now() - t0) + ' ms'); e.wait.forEach(function (f) { f(); }); e.wait = [];
    };
    try { if (/\.m3u8/i.test(k)) kfHls(u, fin); else if (/\.mkv$/i.test(k)) kfMkv(u, fin); else if (/\.mp4$/i.test(k)) kfMp4(u, fin); else fin(null); } catch (er) { fin(null); }
    return e;
  }
  function kfWhen(u, ms, cb) { var e = kfLoad(u), over = false, go = function () { if (!over) { over = true; cb(); } }; if (e.done) go(); else { e.wait.push(go); setTimeout(go, ms); } }
  // the place to ask for instead of second t; a jump forward never lands behind where we are, nor one back ahead of it
  function kfSnap(u, t, cur) {
    var L = (KF[kfKey(u)] || {}).list; if (!L) return t;
    var a = 0, b = L.length - 1; while (a < b) { var m = (a + b + 1) >> 1; if (L[m] <= t) a = m; else b = m - 1; }
    var i = a + 1 < L.length && L[a + 1] - t < t - L[a] ? a + 1 : a;
    if (cur != null && t > cur + 1) while (i < L.length - 1 && L[i] <= cur + 0.5) i++;
    if (cur != null && t < cur - 1) while (i > 0 && L[i] >= cur - 0.5) i--;
    return Math.max(0.001, Math.floor(L[i] * 1000) / 1000);                        // exactly on it: a hair after, and Samsung goes on to the next one (her TV, Dec 2026)
  }
  function buildNV() {
    try {
      if (window.AndroidApp && AndroidApp.nAvail && AndroidApp.nAvail()) {
        var full = !!AndroidApp.nState;
        return { kind: 'android', full: full,
          play: function (u, at) { if (full && AndroidApp.nPlayAt) AndroidApp.nPlayAt(u, at || 0); else AndroidApp.nPlay(u); },
          stop: function () { AndroidApp.nStop(); }, pause: function (p) { AndroidApp.nPause(p); },
          seek: function (t) { if (AndroidApp.nSeek) AndroidApp.nSeek(t); },
          state: function () { try { return full ? JSON.parse(AndroidApp.nState() || '{}') : {}; } catch (e) { return {}; } } };
      }
      var av = window.webapis && webapis.avplay;
      if (av) {
        var st = { pos: 0, dur: 0, playing: false, buf: false, ready: false, ended: false, w: 0, h: 0 }, framed = false, ses = 0, sk = false, skNext = null, src = '';
        var obj = document.getElementById('avplayer'), land = null, landed = function (t) { land = t; };
        return { kind: 'tizen', full: true,
          play: function (u, at, live) {
            try { av.stop(); av.close(); } catch (e) {}
            sk = false; skNext = null; src = live ? '' : u; if (src) kfLoad(src);
            st = { pos: at || 0, dur: 0, playing: false, buf: true, ready: false, ended: false, w: 0, h: 0 }; framed = false;
            if (obj) obj.style.display = 'block';
            var me = ++ses, mine = function () { return me === ses; };          // late answers from an earlier stream are ignored
            av.open(u);
            try { av.setBufferingParam('PLAYER_BUFFER_FOR_PLAY', 'PLAYER_BUFFER_SIZE_IN_SECOND', 4); } catch (e) {}
            try { av.setBufferingParam('PLAYER_BUFFER_FOR_RESUME', 'PLAYER_BUFFER_SIZE_IN_SECOND', 4); } catch (e) {}   // after a jump too (its own default is 10 s)
            if (live) try { av.setStreamingProperty('ADAPTIVE_INFO', 'FIXED_MAX_RESOLUTION=3840x2160'); } catch (e) {}
            try { av.setStreamingProperty('SET_MODE_4K', 'TRUE'); } catch (e) {}
            av.setDisplayRect(0, 0, 1920, 1080);
            try { av.setDisplayMethod('PLAYER_DISPLAY_MODE_LETTER_BOX'); } catch (e) {}
            av.setListener({
              onbufferingstart: function () { if (!mine()) return; st.buf = true; dlog('avplay buffering'); },
              onbufferingprogress: function (p) { if (mine() && p % 50 === 0) dlog('avplay buffer ' + p + '%'); },
              onbufferingcomplete: function () {
                if (!mine()) return; st.buf = false; dlog('avplay buffered');
                // its memory is full and it still doesn't start: it can't play this form of the film — don't wait for nothing
                if (!st.ready) setTimeout(function () { if (mine() && !st.ready) { dlog('avplay hangs after buffering'); window.tvNative('error'); } }, 5000);
              },
              oncurrentplaytime: function (ms) { if (!mine() || sk) return; if (land != null) { dlog('avplay clock after the jump ' + (ms / 1000).toFixed(2) + ' (asked ' + land.toFixed(2) + ')'); land = null; } st.pos = ms / 1000; st.buf = false; if (!framed && ms > 0) { framed = true; window.tvNative('frame'); } },
              onstreamcompleted: function () { if (!mine()) return; st.ended = true; st.playing = false; window.tvNative('ended'); },
              onerror: function (e) { if (!mine()) return; dlog('avplay error ' + e); NV_WHY = 'נגן הטלוויזיה נכשל: ' + e; window.tvNative('error'); },
              onevent: function () {}
            });
            dlog('avplay open → prepare');
            av.prepareAsync(function () {
              if (!mine()) return;
              dlog('avplay prepared');
              try { st.dur = (av.getDuration() || 0) / 1000; } catch (e) {}
              var go = function () { try { av.play(); st.playing = true; } catch (e) { window.tvNative('error'); } };
              var begin = function () {
                if (!mine()) return; st.ready = true; if (st.at) at = st.at;
                if (!(at > 1)) { go(); return; }
                var to = src ? kfSnap(src, at) : at; st.pos = to; dlog('avplay start at ' + at.toFixed(1) + ' → ' + to.toFixed(2)); landed(to);
                if (to > 0.5) av.seekTo(Math.floor(to * 1000), go, go); else go();
              };
              if (src && (at > 1 || st.at)) kfWhen(src, 2500, begin); else begin();
              try {
                var info = av.getCurrentStreamInfo() || [];
                info.forEach(function (x) { if (x.type === 'VIDEO') { var e = JSON.parse(x.extra_info || '{}'); st.w = +e.Width || 0; st.h = +e.Height || 0; } });
                if (st.h) window.tvNative('size', st.h);
              } catch (e) {}
            }, function (e) { if (!mine()) return; dlog('avplay prepare ' + e); NV_WHY = 'נגן הטלוויזיה לא פתח: ' + (e && (e.name || e.message) || e); window.tvNative('error'); });
          },
          stop: function () { ses++; sk = false; skNext = null; try { av.stop(); av.close(); } catch (e) {} st.playing = false; if (obj) obj.style.display = 'none'; },
          pause: function (p) { try { if (p) av.pause(); else av.play(); st.playing = !p; } catch (e) {} },
          // one jump at a time: a jump asked for while another is on its way waits for it (AVPlay refuses it otherwise)
          seek: function (t) {
            t = Math.max(1, t);
            if (st.ready && src) { var was = null; try { was = av.getCurrentTime() / 1000; } catch (e) {} var to = kfSnap(src, t, was); dlog('avplay jump to ' + t.toFixed(1) + ' → ' + to.toFixed(2)); t = to; landed(t); }
            st.pos = t;
            if (!st.ready) { st.at = t; return; }                                    // still opening: it will start there                                  // second 0 can't be asked for
            if (sk) { skNext = t; return; }
            var me = ses, self = this, over = false, fin = function () {
              if (over) return; over = true; if (me !== ses) return;
              sk = false; if (skNext != null) { var n = skNext; skNext = null; self.seek(n); return; }
              st.buf = false;
            };
            sk = true; st.buf = true; setTimeout(fin, 15000);
            try { av.seekTo(Math.floor(t * 1000), fin, fin); } catch (e) { dlog('avplay seek ' + e); fin(); }
          },
          state: function () { try { var s2 = av.getState(); st.playing = s2 === 'PLAYING'; if (!st.dur) st.dur = (av.getDuration() || 0) / 1000; } catch (e) {} return st; } };
      }
    } catch (e) { NV_WHY = 'שגיאה: ' + e; }
    return null;
  }
  var NV = buildNV(), NAT_OK = !!NV;
  // Samsung: the TV's player library loads beside the app; if it wasn't there yet, load it and look again
  var isTizenUA = /Tizen/i.test(navigator.userAgent);
  if (!NV && isTizenUA) {
    NV_WHY = 'ספריית הנגן של סמסונג לא נטענה';
    if (!window.webapis) { try { var ws = document.createElement('script'); ws.src = '$WEBAPIS/webapis/webapis.js'; document.head.appendChild(ws); } catch (e) {} }
    var nvTries = 0, nvT = setInterval(function () {
      if (++nvTries > 30) { clearInterval(nvT); return; }
      if (window.webapis && webapis.avplay) { NV = buildNV(); if (NV) { NAT_OK = true; NV_WHY = ''; clearInterval(nvT); dlog('AVPlay ready'); } }
    }, 1000);
  }
  // flex "gap" support (old Samsung/LG browsers don't have it): the CSS falls back to margins
  (function () { try { var d = document.createElement('div'); d.style.cssText = 'display:flex;flex-direction:column;gap:1px;position:absolute;visibility:hidden';
    d.innerHTML = '<i></i><i></i>'; document.body.appendChild(d); var ok = d.scrollHeight === 1; d.remove(); if (!ok) document.documentElement.classList.add('nogap'); } catch (e) {} })();
  // live channels only the TV's own player can show (4K): remembered, so next time it starts there at once
  var lgLive = load('tv.live.lg2', {}) || {};          // LG: 1 = plays in the TV's own pipeline, 0 = not there either
  var liveNat = load('tv.live.nat2', {}) || {}, noShow = {};
  function liveKnown(ch) { return !!(ch && liveNat[ch.key]); }
  function liveNative(ch) {
    if (!NV || !ch || nat.on || nat.pending || !streamUrl || tsFixed[order[srcPos]]) return false;      // the TV's own player can't be given a corrected stream
    dlog('live → TV player ' + ch.name);
    nat.pending = ch; nat.ch = ch; nat.since = 0;
    clearTimeout(stallT);
    // a Samsung has one picture decoder: as long as the page's player holds it, the TV's player can't start
    if (NV.kind === 'tizen') { killHls(); video.removeAttribute('src'); try { video.load(); } catch (e) {} }
    status('פותח בנגן הטלוויזיה…');
    var me = nat.liveId = (nat.liveId || 0) + 1;
    setTimeout(function () { if (nat.liveId === me && nat.pending === ch) { dlog('live: TV player gave no picture'); window.tvNative('error'); } }, 15000);
    try { NV.play(streamUrl, 0, true); if (NV.full) natPollOn(); } catch (e) { dlog('live native ' + e); window.tvNative('error'); }
    return true;
  }
  var nat = { on: false, pending: null, tried: {}, since: 0, ch: null, st: {}, shim: false };
  // the page's <video> reports the TV player while it plays
  var SHIM = ['currentTime', 'duration', 'paused', 'ended', 'readyState', 'videoWidth', 'videoHeight', 'seekable', 'buffered', 'play', 'pause'];
  function shimOn() {
    if (nat.shim) return; nat.shim = true; nat.st = { pos: 0, dur: 0, playing: false, ready: false };
    var S = function () { return nat.st; };
    var rng = function () { var d = S().dur || 0; return { length: d ? 1 : 0, start: function () { return 0; }, end: function () { return d; } }; };
    var def = function (k, d) { try { Object.defineProperty(video, k, d); } catch (e) {} };
    def('currentTime', { configurable: true, get: function () { return S().pos || 0; }, set: function (t) { nat.st.pos = t; NV.seek(t); } });
    def('duration', { configurable: true, get: function () { return S().dur || NaN; } });
    def('paused', { configurable: true, get: function () { return S().want === false || (!S().playing && !S().buf && S().ready); } });
    def('ended', { configurable: true, get: function () { return !!S().ended; } });
    def('readyState', { configurable: true, get: function () { return S().ready ? (S().buf ? 2 : 4) : 0; } });
    def('videoWidth', { configurable: true, get: function () { return S().w || (S().ready ? 1920 : 0); } });
    def('videoHeight', { configurable: true, get: function () { return S().h || (S().ready ? 1080 : 0); } });
    def('seekable', { configurable: true, get: rng });
    def('buffered', { configurable: true, get: rng });
    def('play', { configurable: true, value: function () { nat.st.want = true; NV.pause(false); video.dispatchEvent(new Event('play')); return Promise.resolve(); } });
    def('pause', { configurable: true, value: function () { nat.st.want = false; NV.pause(true); video.dispatchEvent(new Event('pause')); } });
  }
  function shimOff() { if (!nat.shim) return; nat.shim = false; SHIM.forEach(function (k) { try { delete video[k]; } catch (e) {} }); }
  var natPoll = null;
  function natPollOn() {
    clearInterval(natPoll);
    var was = {};
    natPoll = setInterval(function () {
      if (!nat.on && !nat.pending) { clearInterval(natPoll); return; }
      var s2 = NV.state() || {}, want = nat.st.want;
      nat.st = s2; if (want === false) nat.st.want = false;
      if (!nat.shim) return;
      if (s2.ready && !was.ready) { video.dispatchEvent(new Event('loadedmetadata')); video.dispatchEvent(new Event('canplay')); }
      if (s2.playing && !was.playing) video.dispatchEvent(new Event('playing'));
      if (s2.buf && !was.buf) video.dispatchEvent(new Event('waiting'));
      if (s2.playing && !s2.buf && s2.pos !== was.pos && nat.on && $('stage-status').textContent) status('');
      if (s2.pos !== was.pos) video.dispatchEvent(new Event('timeupdate'));
      if (s2.ended && !was.ended) video.dispatchEvent(new Event('ended'));
      was = s2;
    }, 250);
  }
  function natMark(on) { document.body.classList.toggle('native', on); document.documentElement.classList.toggle('native', on); }
  function nativeOff(replay) {
    if (!nat.on && !nat.pending) return;
    var was = nat.on; nat.on = false; nat.pending = null; nat.ch = null;
    try { NV.stop(); } catch (e) {}
    shimOff(); natMark(false); clearInterval(natPoll);
    if (replay && was && current && mode === 'player') { var ch = current; current = null; play(ch, currentList, false); }
  }
  // a film from the server: straight to the TV's player (the page's player is the fall-back)
  function nativeFilm(ch, url) {
    nat.pending = ch; nat.on = false; nat.ch = ch;
    clearTimeout(stallT);                                        // the film has its own watch (jfWatch)
    killHls(); video.removeAttribute('src'); try { video.load(); } catch (e) {}
    shimOn(); natPollOn(); ch.natOpen = false;
    setTimeout(function () {                                      // a moment later: "carry on from" is known by then
      if (nat.pending !== ch) return; ch.natOpen = true;
      try { NV.play(url, ch.natAt || 0); } catch (e) { dlog('native start ' + e); window.tvNative('error'); }
    }, 0);
  }
  window.tvNative = function (ev, v) {
    if (ev === 'frame' && nat.pending && nat.pending === current && mode === 'player') {
      nat.on = true; nat.ch = current; nat.pending = null;
      clearTimeout(stallT);
      if (!nat.shim) { killHls(); stopActiveAudio(); video.removeAttribute('src'); try { video.load(); } catch (e) {} if (NV.full) { shimOn(); natPollOn(); } }
      natMark(true); dlog('native on ' + current.name + ' (' + NV.kind + ')');
      status(''); if (current.jfId) { jfLoadOff(); jfWorked(current); }
      else if (!liveNat[current.key]) { liveNat[current.key] = 1; save('tv.live.nat2', liveNat); }
    } else if (ev === 'size' && (nat.on || nat.pending) && v) {
      var el = $('osd-res'); if (el) el.textContent = v >= 2000 ? '4K' : v + 'p';
    } else if (ev === 'error' || ev === 'ended' || ev === 'stopped') {
      if (ev === 'ended' && nat.shim) return;                       // a film that ended: the page's own "ended" handling runs
      if (ev === 'error' && current && current.jfId && (nat.on || nat.pending)) { filmNext(current, 'error'); return; }
      var ch = current; if (ch) nat.tried[ch.key] = Date.now();
      if (ch && liveNat[ch.key] && ev === 'error') { delete liveNat[ch.key]; save('tv.live.nat2', liveNat); }
      var was = nat.on || nat.pending;
      if (!was) return;
      var at = nat.shim ? (nat.st.pos || 0) : 0, film = ch && ch.jfId;
      nat.on = false; nat.pending = null; try { NV.stop(); } catch (e) {} shimOff(); natMark(false); clearInterval(natPoll);
      if (ch && mode === 'player' && ev !== 'stopped') {
        dlog('native failed → page player');
        if (!film) { current = null; play(ch, currentList, false); }
      }
    }
  };
  setInterval(function () {
    if (!NV) return;
    if ((nat.on || nat.pending) && (mode !== 'player' || current !== nat.ch)) { if (!(nat.pending && current === nat.pending)) { nativeOff(false); return; } }
    if (nat.on || nat.pending) return;
    var ch = current;
    if (mode !== 'player' || !ch || ch.vod || ch.jfId || ch.radio || isRadio() || ts || !streamUrl || cuOpen()) { nat.since = 0; return; }
    if (nat.tried[ch.key] && Date.now() - nat.tried[ch.key] < 10 * 60000) return;
    if (liveKnown(ch)) { liveNative(ch); return; }
    if (video.readyState < 2 || video.paused) { nat.since = 0; return; }
    if (!nat.since) { nat.since = Date.now(); nat.t0 = video.currentTime; return; }
    // only when the page's player plays sound but shows no picture (a 4K stream it can't draw): switching players
    // on a channel that plays fine makes the picture jump, so that never happens
    if (Date.now() - nat.since < 3000 || video.currentTime - nat.t0 < 2) return;
    if (video.videoWidth > 0 && framesShown() !== 0) return;
    liveNative(ch);
  }, 400);
  function killHls() { feedStop(); if (hls) { try { hls.destroy(); } catch (e) {} hls = null; } }
  function stopPlayback() {
    clearTimeout(stallT);
    killHls(); stopActiveAudio();
    video.removeAttribute('src'); try { video.load(); } catch (e) {}
    video.classList.remove('on', 'switching'); stage.classList.remove('playing');
    current = null;
  }
  function status(msg) { if (current && noShow[current.key] && mode === 'player') msg = noShow[current.key];      // stays, instead of a message popping up again and again
    var s = $('stage-status'); s.textContent = msg || ''; s.classList.toggle('show', !!msg); }

  var activeAudio = null;
  // ---------- radio without gaps ----------
  // A station sends its last half minute or minute at once, and then goes on in lumps. A TV's own player keeps only a
  // second or two of it, so every late lump was a gap. Here the app reads the station itself and keeps all it was sent.
  var feed = null, noFeed = {};
  var canFeed = !isIOS && typeof window.fetch === 'function' && typeof window.MediaSource === 'function' && typeof window.ReadableStream === 'function' && MediaSource.isTypeSupported('audio/mpeg') &&
    Date.now() - (load('tv.noFeed', 0) || 0) > 7 * 86400e3;       // a TV that can't play sound this way: remembered for a week
  function feedStop() {
    var f = feed; if (!f) return; feed = null; clearInterval(f.tick);
    try { if (f.rd) f.rd.cancel().catch(function () {}); } catch (e) {}
    try { URL.revokeObjectURL(f.src); } catch (e) {}
  }
  function ahead() {
    var b = video.buffered, t = video.currentTime;
    for (var i = 0; i < b.length; i++) if (b.start(i) <= t + .3 && b.end(i) > t) return b.end(i) - t;
    return 0;
  }
  function feedStart(url) {
    var ms = new MediaSource(), f = feed = { url: url, q: [], sb: null, rd: null, at: Date.now(), again: 0, got: false };
    var plain = function (why) {                                   // can't be read this way: the player gets the address itself, as before
      if (feed !== f) return; dlog('radio: plain player, ' + why); noFeed[url] = 1;
      if (f.got && !f.heard) { canFeed = false; save('tv.noFeed', Date.now()); }
      feedStop(); clearTimeout(stallT); stallT = setTimeout(radioSlow, 5000); video.src = url; var p = video.play(); if (p && p.catch) p.catch(function () {});
    };
    f.plain = plain;
    var pump = function () {
      if (feed !== f || !f.sb || f.sb.updating || ms.readyState !== 'open') return;
      try {
        if (video.currentTime > 90 && f.sb.buffered.length && f.sb.buffered.start(0) < video.currentTime - 60) { f.sb.remove(0, video.currentTime - 30); return; }
        if (f.q.length) f.sb.appendBuffer(f.q.shift());
      } catch (e) { plain(e.name || e); }
    };
    var open = function () {
      var t0 = Date.now(), lost = function (why) {
        if (feed !== f) return; f.rd = null;
        if (!f.got) { plain(why); return; }
        if (f.again++ > 5) { feedStop(); failSource(); return; }
        dlog('radio: line lost, again');                          // what was kept goes on playing meanwhile
        setTimeout(function () { if (feed === f) open(); }, Math.max(1000, Math.min(20000, (ahead() - 4) * 1000)));
      };
      fetch(url, { cache: 'no-store' }).then(function (res) {
        if (feed !== f) { try { res.body.cancel(); } catch (e) {} return; }
        var ty = (res.headers.get('content-type') || '').toLowerCase(), mime = /aac/.test(ty) ? 'audio/aac' : /mpeg|mp3/.test(ty) ? 'audio/mpeg' : '';
        if (!res.ok || !res.body || !mime || !MediaSource.isTypeSupported(mime)) { try { res.body.cancel(); } catch (e) {} lost('type ' + ty + ' ' + res.status); return; }
        if (!f.sb) { f.sb = ms.addSourceBuffer(mime); try { f.sb.mode = 'sequence'; } catch (e) {} f.sb.addEventListener('updateend', pump); f.sb.addEventListener('error', function () { plain('can\'t decode'); }); }
        var rd = f.rd = res.body.getReader();
        var read = function () {
          if (feed !== f) { try { rd.cancel(); } catch (e) {} return; }
          if (ahead() > 240) { setTimeout(read, 2000); return; }     // paused for long: enough is kept
          rd.read().then(function (x) {
            if (feed !== f) return;
            if (x.done) { lost('ended'); return; }
            f.got = true; if (Date.now() - t0 > 60000) f.again = 0;
            f.q.push(x.value); pump(); read();
          }).catch(function (e) { lost(e && e.name); });
        };
        read();
      }).catch(function (e) { lost(e && e.name); });
    };
    ms.addEventListener('sourceopen', function () { if (feed === f && !f.sb) open(); });
    f.src = URL.createObjectURL(ms); video.src = f.src;
  }
  // a gap all the same: a few seconds are gathered once, instead of a gap every few seconds; if it goes on, the station's next link
  var rg = { ch: null, on: 0, n: 0, last: 0, hops: 0, hold: 0 };
  function radioGap() {
    var ch = current; if (!ch || !ch.radio || ts || pausedAt || document.hidden || mir.g || rg.hold) return;
    if (rg.ch !== ch || !rg.on || Date.now() - rg.on < 1000) return;
    rg.n = Date.now() - rg.last < 90000 ? rg.n + 1 : 1; rg.last = Date.now(); rg.on = 0; dlog('radio gap ' + rg.n + ' ' + ch.name + ' src ' + (srcPos + 1));
    if (rg.n >= 3 && order.length > 1 && rg.hops < order.length - 1) {
      rg.n = 0; rg.hops++; if (goodSrc[ch.key] === order[srcPos]) { delete goodSrc[ch.key]; save('tv.goodSrc', goodSrc); }
      srcPos = (srcPos + 1) % order.length; killHls(); trySource(); return;
    }
    var t0 = Date.now(), want = Math.min(8, 2 + rg.n * 2), me = rg.hold = t0;
    video.pause();
    var wait = setInterval(function () {
      if (current !== ch || ts || rg.hold !== me) { clearInterval(wait); if (rg.hold === me) rg.hold = 0; return; }
      if (pausedAt) { clearInterval(wait); rg.hold = 0; status(''); return; }
      var own = feed || hls;                                       // the page knows how much is kept; otherwise the time decides
      if (own ? ahead() < want && Date.now() - t0 < 15000 : Date.now() - t0 < want * 1000) return;
      clearInterval(wait); rg.hold = 0; var p = video.play(); if (p && p.catch) p.catch(function () { if (current === ch) trySource(); });
    }, 200);
  }
  function setMuted(m) { video.muted = m; if (activeAudio) activeAudio.muted = m; }
  function dropAudio(a) { try { a.pause(); a.removeAttribute('src'); a.load(); } catch (e) {} }
  function stopActiveAudio() { if (activeAudio) { dropAudio(activeAudio); activeAudio = null; } }
  function play(ch, list, preview) {
    if (nat.on || nat.pending) nativeOff(false);
    stopActiveAudio();
    if (ts) { ts = null; killHls(); }
    pausedAt = 0;
    clearTimeout(stallT);
    var hadFrame = video.classList.contains('on');
    current = ch; currentList = list || all;
    order = sourcesFor(ch); srcPos = 0; warmStop(order[0]);
    if (!noPic || noPic.key !== ch.key || Date.now() - noPic.at > 60000) delete noShow[ch.key];
    setMuted(!!preview);
    // Samsung drops the picture when the stream changes: show the new channel's logo at once instead of a black screen
    if (hadFrame && !isTizen && !ch.radio) { video.classList.add('switching'); }   // keep last frame, dimmed
    else setStageLogo(ch);
    markPlaying();
    trySource();
  }
  function trySource() {
    var ch = current; if (!ch) return;
    var orig = order[srcPos], fin = finalUrl(orig);
    var url = fin || orig; usedResolved = !!fin;
    streamUrl = url;
    feedStop();
    clearTimeout(stallT);
    // a film from a Jellyfin server: the server first has to prepare (convert) it, which can take a good while —
    // wait for it instead of giving up after a few seconds like on a live channel
    stallT = setTimeout(ch.radio ? radioSlow : failSource, ch.radio ? 5000 : ch.jfId ? 90000 : STALL_TIMEOUT);
    if (ch.jfId) { status(''); jfLoad(ch.jfNative ? 'פותח את הסרט…' : 'השרת מכין את הסרט…'); }
    if (ch.jfNative && NV && mode !== 'browse') { nativeFilm(ch, orig); return; }
    // LG: a film from the server goes straight to the TV's own media pipeline (hardware HEVC/4K) through the page's
    // <video> — no decoding in the page; if that fails, the page's player (hls.js) takes over
    // (a live 4K channel the page's player showed no picture for goes there too: lgLive)
    var lgNative = isWebOS && (ch.jfId ? !ch.lgWeb : lgLive[ch.key] === 1) && video.canPlayType('application/vnd.apple.mpegurl') !== '';
    if (isM3U8(orig) && hlsOK && !lgNative) {
      // Samsung's media pipeline doesn't take a new stream on a live player: start a fresh one per channel there
      if (hls && (isTizen || ch.jfId || hls.jfMode || !!hls.radioMode !== !!ch.radio)) killHls();
      if (!hls) {
        hls = new Hls(ch.jfId ? Object.assign({}, HLS_CFG, JF_HLS) : ch.radio ? Object.assign({}, HLS_CFG, RADIO_HLS) : HLS_CFG);
        hls.jfMode = !!ch.jfId; hls.radioMode = !!ch.radio;
        hls.on(Hls.Events.ERROR, function (_, d) { if (d.fatal) {
          if (!ch.jfId && current === ch && /IncompatibleCodecs|AddCodec/i.test(d.details || '') && order.length > 1 && nextLink()) return; lastErr = d.details + (d.response && d.response.code ? ' ' + d.response.code : ''); dlog('hls ' + lastErr); failSource(); } });
        hls.on(Hls.Events.LEVEL_SWITCHED, function () { setTimeout(applyQuality, 0); });
        hls.on(Hls.Events.MANIFEST_PARSED, function (_, d) {
          // a TV that showed no picture for an HEVC (4K) stream before: leave those versions out when others exist
          if (noHevc() && hls.levels && hls.removeLevel) {
            var bad = [], ok = 0;
            hls.levels.forEach(function (l, i) { if (isHevc(l)) bad.push(i); else ok++; });
            if (bad.length && ok) for (var b = bad.length - 1; b >= 0; b--) { try { hls.removeLevel(bad[b]); } catch (e) {} }
          }
          // start straight on the best picture: switching up a second later makes the picture freeze briefly
          var lv = hls.levels || d.levels || [];
          if (lv.length > 1) hls.startLevel = topLevel(lv);
          hls.startLoad(-1);
        });
        hls.attachMedia(video);
      } else {
        try { hls.stopLoad(); } catch (e) {}
      }
      hls.loadSource(url);
    } else if (isM3U8(orig) && !video.canPlayType('application/vnd.apple.mpegurl') && !isTizen) {
      failSource(); return;
    } else {
      killHls();
      if (ch.radio && canFeed && !noFeed[url]) feedStart(url); else video.src = url;
    }
    var p = video.play();
    if (p && p.catch) p.catch(function (err) {
      if (err && err.name === 'NotAllowedError' && !video.muted) {
        setMuted(true); video.play().catch(function () {});
        toast('הקישו על המסך להפעלת קול');
      }
    });
  }
  // a station that is slow to begin but does send: opening it again only starts the wait from zero, so give it time (unless it has
  // another link). The newest Chrome wants about a minute of a plain MP3 stream before it makes a sound.
  var slowMp3 = +(/Chrome\/(\d+)/.exec(navigator.userAgent) || [0, 0])[1] > 158;
  function radioSlow() {
    var ch = current, t0 = Date.now();
    (function more() {
      if (current !== ch) return;
      if (ch && ch.radio && !feed && !hls && !video.error && video.networkState === 2 && srcPos >= order.length - 1 && Date.now() - t0 < (slowMp3 ? 75000 : 12000)) { clearTimeout(stallT); stallT = setTimeout(more, 3000); return; }
      failSource();
    })();
  }
  function failSource() {
    if (!current) return;
    if (feed && feed.got) { feed.plain('no sound'); return; }
    if (mir.swap && mir.swap.ch === current) { mirUnswap(); return; }
    if (isWebOS && !hls && !current.jfId && lgLive[current.key] === 1) { lgLive[current.key] = 0; save('tv.live.lg2', lgLive); trySource(); return; }   // the TV's pipeline refused it
    if (isTouch && current.jfId && !current.jfNative && (current.jfTry || 0) < (current.jfDirect ? 2 : 5)) {      // the server isn't ready yet, or the line dropped: the same film again, the loading screen stays
      var jc = current, jt = video.currentTime || 0; jc.jfTry = (jc.jfTry || 0) + 1; dlog('jf: not ready, again ' + jc.jfTry); killHls(); clearTimeout(stallT); jfLoad('השרת מכין את הסרט…');
      setTimeout(function () { if (current !== jc || mode !== 'player') return; trySource(); if (jt > 2) seekWhenReady(jc, jt); }, 2500); return;
    }
    if (current.jfDirect) { killHls(); if (jfConvert('stream error', !isTouch)) return; }
    dlog('fail ' + current.name + ' src ' + (srcPos + 1) + '/' + order.length);
    killHls();                                  // a fatal error leaves hls.js unusable — rebuild next time
    if (usedResolved) { delete resolved[order[srcPos]]; trySource(); return; } // redirect target expired: retry original
    if (goodSrc[current.key] === order[srcPos]) { delete goodSrc[current.key]; save('tv.goodSrc', goodSrc); }
    srcPos++;
    if (srcPos < order.length) { trySource(); return; }
    clearTimeout(stallT);
    video.classList.remove('switching', 'on'); stage.classList.remove('playing');
    setStageLogo(current);
    dead[current.key] = true;
    // a stream that drops for a moment (often right after the app starts or updates) comes back by itself:
    // try the channel again a few times, so the screen never stays stuck on "not available"
    var ch = current, n = (retryN[ch.key] || 0) + 1; retryN[ch.key] = n;
    if (n <= 3 && !ch.vod) {
      status('השידור לא זמין כרגע · מנסה שוב…');
      clearTimeout(retryT);
      retryT = setTimeout(function () {
        if (current !== ch || document.hidden || (mode !== 'player' && mode !== 'browse')) return;
        dlog('retry ' + n + ' ' + ch.name); delete dead[ch.key]; resolved = {};
        var list = currentList; current = null; play(ch, list, mode === 'browse');
      }, [4000, 10000, 25000][n - 1]);
      refreshCards(); return;
    }
    if (current.jfId) jfLoadOff();
    status(current.jfId ? 'הסרט לא נפתח' : 'השידור לא זמין כרגע');
    if (mode === 'player') toast(current.jfId ? 'הסרט לא נפתח (' + (lastErr || 'שגיאה') + ')' : 'הערוץ "' + current.name + '" לא זמין כרגע');
    refreshCards();
  }
  var retryN = {}, retryT = null, lastErr = '';
  video.addEventListener('playing', onStarted);
  video.addEventListener('playing', function () { if (current) { delete retryN[current.key]; setTimeout(function (c) { if (current === c && video.currentTime > 1) c.jfTry = 0; }, 20000, current); } });
  function onStarted() {
    if (!current && mode === 'browse') { try { video.pause(); } catch (e) {} return; }      // the preview that was left just now: not to be shown
    clearTimeout(stallT); status('');
    showTs();
    video.classList.remove('switching');
    video.classList.add('on'); stage.classList.add('playing');
    if (!current) return;
    if (current.radio) { if (feed) feed.heard = true; if (rg.ch !== current) { rg.ch = current; rg.n = rg.hops = rg.hold = 0; } rg.on = Date.now(); }
    delete dead[current.key];
    if (goodSrc[current.key] !== order[srcPos]) { goodSrc[current.key] = order[srcPos]; save('tv.goodSrc', goodSrc); }
    if (mode === 'player') { warmAround(currentList, current, true); keepWarm(); }
    else if (mode === 'browse' && !current.radio) {
      var bc = current;
      // in turn, so nothing competes with the channel being watched: first right and left, then the channels above and below
      setTimeout(function () { if (current === bc && mode === 'browse') { var ri = rows[focus.r] && rows[focus.r].items; if (ri && ri[focus.c] && ri[focus.c].spCard) [1, -1].forEach(function (d) { var x = realCh(ri[focus.c + d]); if (x) warm(x, true); }); else warmAround(ri, bc, true); grabFrame(); } }, 1200);
      setTimeout(function () {
        if (current !== bc || mode !== 'browse' || realCh(focusedChannel()) !== bc) return;
        [rows[focus.r - 1], rows[focus.r + 1]].forEach(function (r) { var c = r && realCh(r.items[Math.min(focus.c, r.items.length - 1)]); if (c && !c.radio) warm(c, true); });
      }, 2600);
    }
    applyQuality();
    updateRes();
  }
  // show the real resolution being played
  function updateRes() {
    var h = current && current.radio ? 0 : video.videoHeight, el = $('osd-res');
    if (el) el.textContent = h ? (h >= 2000 ? '4K' : h + 'p') : '';
    if (h && current && !current.vod) {                                   // remember the best picture this channel really gave
      var r = resOf[current.key], q = resLabel(h), old = r && r.m ? parseInt(r.q, 10) || (r.q === '4K' ? 2160 : 0) : 0;
      if (h > old) { resOf[current.key] = { q: q, m: 1, t: Date.now() }; save('tv.res', resOf); }
    }
  }
  video.addEventListener('resize', updateRes);
  video.addEventListener('error', function () { if (feed) { feed.plain('player error'); return; } if (!hls && current && video.getAttribute('src')) failSource(); });
  video.addEventListener('waiting', radioGap);
  video.addEventListener('waiting', function () { if (mode === 'player' && !video.classList.contains('switching')) status('טוען…'); });

  var markedKey = null;
  function markPlaying() {
    if (mode === 'player' && !isTouch) return;            // hidden behind the player: refreshed on the way back
    var k = current ? current.key : null; if (k === markedKey) return;
    each('.card.playing-now', function (el) { el.classList.remove('playing-now'); });
    if (k) each('.card[data-k="' + k.replace(/["\\]/g, '\\$&') + '"]', function (el) { el.classList.add('playing-now'); });
    markedKey = k;
  }

  // the player always zaps in channel-number order, like a TV remote (13 ▼ 12, 13 ▲ 14)
  function byNum() {
    return all.slice().sort(function (a, b) { return (a.num || 1e9) - (b.num || 1e9); });
  }
  function enterPlayer(ch, list) {
    clearTimeout(previewT);
    if (ch.spCard) { spOK(ch); return; }
    if (ch.chart) { chartPlay(ch.chart); return; }
    if (ch.jfCard) { jfFromMain = true; jfPlay(ch.jfCard, ch.jfCard.t); jfFromMain = false; return; }
    if (mode === 'browse') growCard();
    var nl = byNum(); if (nl.indexOf(ch) >= 0) list = nl;
    if (!current || current.key !== ch.key) play(ch, list, false);
    else { currentList = list; setMuted(false); }
    mode = 'player'; document.body.classList.add('player');
    warmAround(list, ch, true); keepWarm();
    if (isTouch) enterFullscreen();
    recent = [ch.key].concat(recent.filter(function (k) { return k !== ch.key; })).slice(0, 20);
    save('tv.recent', recent);
    showOSD();
  }
  function exitPlayer() {
    zsHide();
    cuHide(); plHide();
    if (current && current.vod) { stopPlayback(); $('tsbar').innerHTML = ''; clearInterval(tsTimer); document.body.classList.remove('cu', 'ts'); }
    mode = 'browse'; document.body.classList.remove('player'); $('osd').classList.remove('show');
    clearInterval(deepT);
    if (!isTouch) setMuted(true);
    leaveFullscreen();
    var hadRecent = rows.some(function (r) { return r.title === recentTitle(); });
    var key = focusedChannel() && focusedChannel().key, title = rows[focus.r] && rows[focus.r].title;
    buildRows();
    if (!hadRecent) { // keep focus on the same row after "recently watched" appears
      for (var i = 0; i < rows.length; i++) if (rows[i].title === title) { focus.r = i; break; }
    }
    renderRows();
    var idx = rows[focus.r].items.findIndex ? rows[focus.r].items.findIndex(function (c) { return c.key === key; }) : -1;
    if (idx >= 0) focus.c = idx;
    applyFocus();
    if (window.tvUpdateReady && window.tvUpdateReady()) setTimeout(window.tvApplyUpdate, 300);   // back on the list: a waiting update goes in now
  }
  // "(started 12 min ago)" with a small rewind mark: this programme can be watched from its start (red key, or the bar's button)
  function startedAgo(ch, p) {
    var ago = Math.round((Date.now() - p.s) / 60e3), left = (p.e - Date.now()) / 60e3;
    if (ts || ch.vod || ago < 4 || left < 4 || !canCatchup(ch)) return '';
    return '<span class="o-ago">' + ic('back') + '(התחילה לפני ' + (ago < 60 ? ago + ' דק׳' : Math.floor(ago / 60) + ':' + ('0' + ago % 60).slice(-2) + ' שע׳') + ')<i></i></span>';
  }
  var osdT;
  function showOSD(ch, quiet) {
    ch = ch || current; if (!ch) return;
    var nn = nowNext(ch), oe = $('osd-epg');
    oe.innerHTML = nn ? ((nn.now ? '<div class="o-now"><b>' + esc(nn.now.t) + '</b> <span>' + rng(nn.now) + '</span>' + startedAgo(ch, nn.now) + '</div><div class="g-bar"><i style="width:' + pct(nn.now) + '%"></i></div>' : '') +
      (nn.next ? '<div class="o-next">אחר כך ' + hhmm(nn.next.s) + ' · ' + esc(nn.next.t) + '</div>' : '')) : '';
    if (quiet && !$('osd').classList.contains('show')) return;
    $('osd-num').textContent = ch.num;
    $('osd-title').textContent = ch.name;
    var cats = ch.jfId ? filmMeta(ch) : ch.vod ? (ch.prog || 'הופעות והצגות') : ch.cats.map(function (c) { return CAT_HE[c] || c; }).join(' · ');
    $('osd-meta').textContent = cats + (favs.indexOf(ch.key) >= 0 ? ' · ★ מועדף' : '');
    var l = $('osd-logo'); l.onerror = function () { l.style.visibility = 'hidden'; }; if (ch.logo) { l.style.visibility = ''; l.src = ch.logo; } else l.style.visibility = 'hidden';
    $('osd').classList.add('show'); tsPeek();
    clearTimeout(osdT); osdT = setTimeout(function () { $('osd').classList.remove('show'); }, 4500);
  }
  // ---------- catch-up: start over, rewind, pause live — on channels whose stream keeps the last 12 hours ----------
  var CU_MAX = 12 * 3600e3, tsMoves = 0, ts = null, pausedAt = 0, pausedWall = 0, tsTimer = null;
  function catchupBase(ch) {
    if (!ch) return '';
    var s = sourcesFor(ch);
    for (var i = 0; i < s.length; i++) if (/live\.livx\/playlist\.m3u8/i.test(s[i])) return s[i];
    return '';
  }
  function canCatchup(ch) { return !(liveKnown(ch) && ch === current && (nat.on || nat.pending)) && !!catchupBase(ch) && (hlsOK || isIOS); }
  function dvrUrl(base, ms) { return base + (base.indexOf('?') < 0 ? '?' : '&') + 'dvr=' + ms; }
  function hlsDetails() { try { var l = hls.levels[hls.currentLevel < 0 ? 0 : hls.currentLevel]; return l && l.details; } catch (e) { return null; } }
  function liveEdge() {
    var d = hls && hlsDetails();
    if (d && d.fragments && d.fragments.length) return d.edge || d.fragments[d.fragments.length - 1].end;
    try { var sr = video.seekable; if (sr.length) return sr.end(sr.length - 1); } catch (e) {}
    return 0;
  }
  function windowStart() {
    var d = hls && hlsDetails();
    if (d && d.fragments && d.fragments.length) return d.fragments[0].start;
    try { var sr = video.seekable; if (sr.length) return sr.start(0); } catch (e) {}
    return 0;
  }
  function behindLive() { if (!ts) return 0; var e = ts.seeked ? liveEdge() : 0; return e ? Math.max(0, e - video.currentTime) : (Date.now() - ts.target) / 1000; }
  function wallNow() { return Date.now() - behindLive() * 1000; }          // the clock time of what is on screen
  function chProgAt(ch, t) {
    var list = ch && epg[epgOf[ch.key]]; if (!list) return null;
    for (var i = 0; i < list.length; i++) if (list[i].s <= t && t < list[i].e) return list[i];
    return null;
  }
  function playAt(ch, target) {
    var base = catchupBase(ch); if (!base) { toast('אין צפייה לאחור בערוץ הזה'); return; }
    var now = Date.now();
    target = Math.max(now - CU_MAX + 60000, Math.min(target, now));
    if (now - target < 20000) { goLive(ch); return; }
    // the stream's window starts 10 minutes before the target, so rewinding a little more needs no reload
    var dvr = Math.min(CU_MAX, Math.ceil((now - target + 10 * 60000) / 60000) * 60000);
    stopActiveAudio(); killHls(); clearTimeout(stallT); clearTimeout(previewT);
    current = ch; ts = { target: target, seeked: false };
    var url = dvrUrl(base, dvr), openedAt = Date.now(), tries = 0, moves = tsMoves;
    setStageLogo(ch); markPlaying(); status('טוען…');
    stallT = setTimeout(function () { if (ts) { toast('הצפייה לאחור לא זמינה כרגע'); goLive(ch); } }, 15000);
    function seekTo() {
      if (!ts || ts.seeked) return;
      var e = liveEdge(), w = windowStart(); if (!e) return;
      var want = e - (Date.now() - ts.target) / 1000, mineT = ts;
      if (want < w - 5 && Date.now() - openedAt < 6000) return;                    // it knows only the last minutes so far: a moment more
      ts.seeked = true;
      video.currentTime = Math.max(w + 1, want);
      // the jump is checked, five times over ten seconds: a player that wasn't ready for it goes back to the broadcast, and then it is made again
      var look = function (k) {
        setTimeout(function () {
          if (ts !== mineT || scrub != null || moves !== tsMoves || pausedAt) return;
          var off = behindLive() - (Date.now() - mineT.target) / 1000;
          if (Math.abs(off) < 45) { if (k < 5) look(k + 1); return; }
          dlog('back in time: ' + Math.round(off) + 's off, again; keeps ' + Math.round((liveEdge() - windowStart()) / 60) + ' min');
          if (tries++ < 6) { ts.seeked = false; seekTo(); }
        }, 2000);
      };
      look(1);
    }
    if (hlsOK) {
      // the window starts (dvr − wanted delay) before the target, so start loading right there (no load-then-seek)
      ts.seeked = true;
      var startPos = Math.max(0, (dvr - (Date.now() - target)) / 1000);
      hls = new Hls(Object.assign({}, HLS_CFG, { autoStartLoad: true, startPosition: startPos, backBufferLength: 30 }));
      hls.on(Hls.Events.ERROR, function (_, d) { if (d.fatal && ts) { toast('הצפייה לאחור לא זמינה כרגע'); goLive(ch); } });
      hls.loadSource(url); hls.attachMedia(video);
    } else {
      video.src = url;
      var mine = ts, EV = ['loadedmetadata', 'loadeddata', 'canplay', 'playing', 'durationchange', 'timeupdate'];
      var tryIt = function () { if (ts === mine) seekTo(); if (ts !== mine || mine.seeked) EV.forEach(function (n) { video.removeEventListener(n, tryIt); }); };
      EV.forEach(function (n) { video.addEventListener(n, tryIt); });
    }
    var pr = video.play(); if (pr && pr.catch) pr.catch(function () {});
    setMuted(false);
    showTs(); showOSD(ch, true);
  }
  function goLive(ch) {
    ch = ch || current; if (!ch || ch.vod) return;
    ts = null; pausedAt = 0; killHls();
    play(ch, currentList || all, false);
    showTs(); toast('● חזרה לשידור חי');
  }
  function startOver() {
    if (!current) return;
    if (current.vod) { video.currentTime = 0; showTs(); return; }
    if (!canCatchup(current)) { toast('אין צפייה מההתחלה בערוץ הזה'); return; }
    var p = chProgAt(current, wallNow());
    if (!p) { toast('אין מידע מתי התוכנית התחילה'); return; }
    playAt(current, p.s);
  }
  function tsJump(sec) {
    if (!current) return;
    if (mir.g && (current.vod || ts)) { mirSeek(Math.max(0, mirT() + sec)); return; }
    if (current.vod) { vodSeek(sec); return; }
    if (!canCatchup(current)) { showOSD(); return; }
    if (!ts) { if (sec < 0) playAt(current, Date.now() + sec * 1000); return; }
    var target = wallNow() + sec * 1000;
    if (target >= Date.now() - 15000) { goLive(); return; }
    if (!ts.seeked && Math.abs(target - ts.target) < 9 * 60000) { ts.target = target; showTs(); return; }      // still opening (iPhone): it will go straight to the new place
    var pos = video.currentTime + sec;
    if (pos > windowStart() + 3) { tsMoves++; video.currentTime = pos; showTs(); } else playAt(current, target);
  }
  function togglePause() {
    if (!current) return;
    if (mir.g) { mir.c.playOrPause(); return; }
    if (!video.paused || (activeAudio && !activeAudio.paused)) {
      pausedAt = Date.now(); pausedWall = wallNow();
      video.pause(); if (activeAudio) activeAudio.pause();
      toast('❚❚ מושהה'); showTs(); return;
    }
    // resuming after a pause on a live channel that keeps its broadcast: continue where it stopped
    if (!ts && pausedAt && Date.now() - pausedAt > 20000 && canCatchup(current)) { var w = pausedWall; pausedAt = 0; playAt(current, w); return; }
    pausedAt = 0;
    var pr = (activeAudio || video).play(); if (pr && pr.catch) pr.catch(function () {});
    showTs();
  }
  function fmtBehind(sec) {
    sec = Math.round(sec); var h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s2 = sec % 60;
    return h ? h + ':' + (m < 10 ? '0' : '') + m + ' שע׳' : m ? m + ' דק׳' : s2 + ' שנ׳';
  }
  // the time-shift banner: how far behind, which programme, and the keys
  // ---------- remote control bar: OK in the player opens it (for remotes without colour / ⏪⏩ keys) ----------
  // ---------- the player bar (like Sting): OK opens it on the time bar; OK again pauses / plays;
  //            ◀ ▶ move along the bar (held: faster and faster), the picture jumps there once you stop; ▼ the buttons ----------
  var cuFocus = 0, cuT = null, cuZone = 'bar', CU_ACTS = ['list', 'start', 'live', 'chase', 'lang', 'conv', 'rep'];
  var jumpedAt = 0, scrub = null, scrubN = 0, scrubAt = 0, scrubT = null, cuTick = null;
  function cuOpen() { return $('cubar').classList.contains('show'); }
  function cuAvail(a) {
    if (a === 'rep') return true;
    if (a === 'chase') return !!(ts && current && !current.vod && behindLive() > 60);
    if (a === 'lang') return !!(current && current.jfId && ((current.jfAudio || []).length > 1 || (current.jfSubs || []).length));
    if (a === 'conv') return !!(current && current.jfId && (current.jfDirect || jfCaps().hevc || (load('tv.jf.caps', {}) || {}).nohevc));
    if (current && current.vod) return a !== 'live' && a !== 'chase';
    return a === 'list' ? !!chProgs(current).length : a === 'live' ? !!ts : canCatchup(current);
  }
  function cuBtns() { return $('cubar').querySelectorAll('.cu-btns button'); }
  function cuShow(zone) {
    if (nat.on && current && !current.jfId && !liveKnown(current)) nativeOff(true);    // live: going back in time is the page player's job (films stay)
    var bs = cuBtns();
    for (var i = 0; i < bs.length; i++) bs[i].classList.toggle('na', !cuAvail(CU_ACTS[i]));
    if (!cuOpen()) { cuZone = zone || 'bar'; cuFocus = firstBtn(); }
    $('cubar').classList.add('show'); document.body.classList.add('cu-open'); $('osd').classList.remove('show'); cuHead(); cuPaint(); cuArm();
    clearInterval(cuTick); cuTick = setInterval(function () { if (cuOpen()) cuPaint(); else clearInterval(cuTick); }, 500);
  }
  function firstBtn() { for (var i = 0; i < CU_ACTS.length; i++) if (cuAvail(CU_ACTS[i])) return i; return 0; }
  function cuArm() { clearTimeout(cuT); cuT = setTimeout(function () { if (video.paused || scrub != null) cuArm(); else cuHide(); }, 7000); }   // stays while paused
  function cuHide() { clearTimeout(cuT); clearInterval(cuTick); if (scrub != null) scrubGo(); $('cubar').classList.remove('show'); document.body.classList.remove('cu-open'); }
  // the bar's own small header: logo, number, channel, and the programme at the marker
  function cuHead() {
    var ch = current; if (!ch) return;
    var l = $('cu-logo'); l.onerror = function () { l.style.display = 'none'; };
    if (ch.logo) { l.style.display = ''; if (l.getAttribute('src') !== ch.logo) l.src = ch.logo; } else l.style.display = 'none';
    $('cu-num').textContent = ch.num || ''; $('cu-name').textContent = ch.name;
    // which player is showing it, and in what quality
    var tvp = nat.on || nat.shim || (isWebOS && ch.jfId && !ch.lgWeb), h = video.videoHeight || 0;
    $('cu-eng').textContent = (tvp ? '⚡ נגן הטלוויזיה' : 'נגן רגיל') + (h ? ' · ' + (h >= 2000 ? '4K' : h + 'p') : '') + (!tvp && NV_WHY && !isTouch ? ' · ' + NV_WHY : '');
    $('cu-eng').className = tvp ? 'on' : '';
  }
  // the bar's span: the programme being watched (or being moved to); a VOD: the whole video
  function cuSpan(t) {
    if (current && current.vod) return { s: 0, e: video.duration || 0, vod: true };
    var p = chProgAt(current, t), now = Date.now();
    if (p) return { s: p.s, e: p.e, p: p };
    return { s: now - 3600e3, e: now };                          // no guide: the last hour
  }
  function cuPos() { return current && current.vod ? video.currentTime : wallNow(); }
  function hms(ms) { var x = Math.max(0, Math.round(ms / 1000)), h = Math.floor(x / 3600), m = Math.floor(x % 3600 / 60), q = x % 60; return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m + ':' + (q < 10 ? '0' : '') + q; }
  function clockOf(t) { var d = new Date(t); return (d.getHours() < 10 ? '0' : '') + d.getHours() + ':' + (d.getMinutes() < 10 ? '0' : '') + d.getMinutes(); }
  function cuPaint() {
    if (!current) return;
    var bar = $('cubar'), vod = !!current.vod, pos = cuPos(), at = scrub != null ? scrub : pos;
    var sp = cuSpan(at), len = Math.max(1, sp.e - sp.s), unit = vod ? 1000 : 1;   // VOD in seconds → ms for the labels
    var now = vod ? sp.e : Date.now();
    var pct = function (t) { return Math.max(0, Math.min(100, (t - sp.s) / len * 100)) + '%'; };
    $('cu-avail').style.width = pct(now);                        // what can be watched (up to the live broadcast)
    $('cu-fill').style.width = pct(pos);
    $('cu-knob').style.left = pct(at);
    $('cu-pp').textContent = video.paused ? '▶︎' : '❚❚';
    $('cu-conv').textContent = current.jfDirect ? 'המרה בשרת' : 'קובץ מקורי';
    $('cu-time').textContent = hms((at - sp.s) * unit) + ' / ' + hms((Math.min(now, sp.e) - sp.s) * unit);
    if (current.jfId) $('cu-name').textContent = filmMeta(current);
    $('cu-prog').innerHTML = vod ? esc(current.jfId ? current.name : current.prog || '') : sp.p ? '<b>' + esc(sp.p.t) + '</b><span>' + rng(sp.p) + '</span>' : '';
    var tip = $('cu-tip');
    if (scrub != null) {
      tip.textContent = vod ? fmtClock(at) : clockOf(at) + (now - at > 20000 ? '  ·  לפני ' + fmtBehind((now - at) / 1000) : '  ·  שידור חי');
      tip.style.display = 'block';
    } else tip.style.display = 'none';
    trickPaint(vod && scrub != null ? at : null);
    bar.classList.toggle('on-bar', cuZone === 'bar');
    bar.classList.toggle('scrub', scrub != null);
    var bs = cuBtns();
    for (var i = 0; i < bs.length; i++) bs[i].classList.toggle('f', cuZone === 'btns' && i === cuFocus);
  }
  function canMove() { return !!(current && (current.vod || canCatchup(current))); }
  // one press = 10 s; holding the arrow (or pressing fast) goes 30 s, 1 minute, 5 minutes a step
  function scrubStep(dir) {
    if (!canMove()) { toast('אין צפייה לאחור בערוץ הזה'); return; }
    var now = Date.now();
    scrubN = now - scrubAt < 450 ? scrubN + 1 : 0; scrubAt = now;
    var sec = scrubN < 4 ? 10 : scrubN < 10 ? 30 : scrubN < 20 ? 60 : 300;
    var vod = current.vod, at = scrub != null ? scrub : cuPos();
    if (vod) scrub = Math.max(0, Math.min((video.duration || 0) - 2, at + dir * sec));
    else scrub = Math.max(Date.now() - CU_MAX + 60000, Math.min(Date.now(), at + dir * sec * 1000));
    cuPaint(); cuArm();
    clearTimeout(scrubT); scrubT = setTimeout(scrubGo, 900);   // let go of the arrow → the picture jumps there (films: sooner, see keyup)
  }
  function scrubGo() {
    clearTimeout(scrubT);
    var t = scrub; scrub = null; scrubN = 0;
    if (t == null || !current) { cuPaint(); return; }
    if (current.vod && mir.g) { mirSeek(t); cuPaint(); return; }
    if (current.vod) { jumpedAt = Date.now(); jfL.ct = 0; if (!jumpWatch(current, t)) video.currentTime = t; showTs(); cuPaint(); return; }
    pausedAt = 0;
    var delta = (t - wallNow()) / 1000;
    if (t >= Date.now() - 15000) { if (ts) goLive(); else { var pr = video.play(); if (pr && pr.catch) pr.catch(function () {}); } }
    else if (Math.abs(delta) >= 2) tsJump(delta);
    cuPaint();
  }
  function cuDo(a) {
    if (a === 'list') { cuHide(); if (current && current.vod) window.tvBack(); else plShow(); return; }
    if (a === 'rep') { cuHide(); reportShow(); return; }
    if (a === 'start') startOver();
    else if (a === 'chase') chaseNext();
    else if (a === 'live') { if (ts) goLive(); else toast('כבר בשידור חי'); }
    else if (a === 'lang') { cuHide(); langOpen(); return; }
    else if (a === 'conv') { cuHide(); if (current && current.jfDirect) jfConvert('chosen', false); else jfOriginal(); return; }
    var bs = cuBtns(); for (var i = 0; i < bs.length; i++) bs[i].classList.toggle('na', !cuAvail(CU_ACTS[i]));
    if (!cuAvail(CU_ACTS[cuFocus])) { cuZone = 'bar'; }
    cuPaint();
  }
  function cuOK() {
    cuArm();
    if (cuZone === 'btns') { cuDo(CU_ACTS[cuFocus]); return; }
    if (scrub != null) { scrubGo(); return; }
    togglePause(); cuPaint();
  }
  function cuKey(k) {
    cuArm();
    if (cuZone === 'bar') {
      if (k === K.LEFT || k === K.RIGHT || k === K.REW || k === K.FF) { scrubStep(k === K.RIGHT || k === K.FF ? 1 : -1); return true; }   // the bar runs left to right, like any player
      if (k === K.DOWN) { if (cuAvail(CU_ACTS[cuFocus]) || (cuFocus = firstBtn(), cuAvail(CU_ACTS[cuFocus]))) { cuZone = 'btns'; cuPaint(); } return true; }
      if (k === K.UP) { cuHide(); return true; }
      return false;
    }
    if (k === K.UP) { cuZone = 'bar'; cuPaint(); return true; }
    if (k === K.DOWN) { cuHide(); return true; }
    var step = k === K.LEFT ? 1 : k === K.RIGHT ? -1 : 0;        // buttons read right to left (Hebrew)
    if (!step) return false;
    for (var j = cuFocus + step; j >= 0 && j < CU_ACTS.length; j += step) if (cuAvail(CU_ACTS[j])) { cuFocus = j; break; }
    cuPaint(); return true;
  }
  // ---------- the channel's programme list (inside the player): back up to 12 hours and forward ----------
  var plItems = [], plFocus = 0, plCh = null;
  function chProgs(ch) {
    var list = ch && epg[epgOf[ch.key]]; if (!list) return [];
    var from = Date.now() - (canCatchup(ch) ? CU_MAX : 3 * 3600e3);
    return list.filter(function (p) { return p.e > from; });
  }
  function plOpen() { return $('plist').classList.contains('show'); }
  function plShow() {
    plCh = current; plItems = chProgs(current);
    if (!plItems.length) { toast('אין מידע על התוכניות בערוץ הזה'); return; }
    var w = ts ? wallNow() : Date.now(); plFocus = 0;
    for (var i = 0; i < plItems.length; i++) if (plItems[i].s <= w && w < plItems[i].e) { plFocus = i; break; } else if (plItems[i].s > w) { plFocus = i; break; }
    $('pl-ch').textContent = current.num + '  ' + current.name;
    $('plist').classList.add('show'); $('osd').classList.remove('show');
    plPaint.done = 0; plPaint();
  }
  function plHide() { $('plist').classList.remove('show'); }
  function plState(p) {
    var now = Date.now();
    if (p.s <= now && now < p.e) return 'now';
    if (p.e <= now) return 'past';
    return 'fut';
  }
  function plPaint() {
    var box = $('pl-items'), now = Date.now(), cu = canCatchup(plCh), w = ts ? wallNow() : now;
    var first = isTouch ? 0 : Math.max(0, Math.min(plFocus - 3, plItems.length - 9)), html = '', lastDay = '';
    for (var i = first; i < (isTouch ? plItems.length : Math.min(plItems.length, first + 9)); i++) {
      var p = plItems[i], st = plState(p), day = new Date(p.s).toDateString();
      if (day !== lastDay && (lastDay || day !== new Date(now).toDateString())) html += '<div class="pl-day">' + dayName(p.s) + '</div>';
      lastDay = day;
      var badge = st === 'now' ? '● עכשיו' : st === 'past' ? (cu && p.s > now - CU_MAX + 60000 ? '▶ לצפייה' : 'שודרה') : 'בהמשך';
      html += '<div class="pl-it ' + st + (i === plFocus ? ' f' : '') + (p.s <= w && w < p.e && ts ? ' watch' : '') + '" data-i="' + i + '">' +
        '<span class="pl-t">' + hhmm(p.s) + '</span><span class="pl-n">' + esc(p.t) + '</span><span class="pl-b">' + badge + '</span></div>';
    }
    box.innerHTML = html;
    if (isTouch) { var fe = box.querySelector('.f'); if (fe && !plPaint.done) { var fr = fe.getBoundingClientRect(), br = box.getBoundingClientRect(); box.scrollTop += fr.top - br.top - (br.height - fr.height) / 2; plPaint.done = 1; } }
    var f = plItems[plFocus]; wantInfo(f);
    $('pl-desc').innerHTML = f ? '<b>' + esc(f.t) + ' · ' + rng(f) + '</b>' + esc(f.d || '') : '';
  }
  function dayName(t) {
    var d = new Date(t), today = new Date(); today.setHours(0, 0, 0, 0);
    var diff = Math.round((new Date(d).setHours(0, 0, 0, 0) - today) / 864e5);
    return diff === 0 ? 'היום' : diff === -1 ? 'אתמול' : diff === 1 ? 'מחר' : d.toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'numeric' });
  }
  function plKey(k) {
    if (k === K.UP || k === K.CH_UP) plFocus = Math.max(0, plFocus - 1);
    else if (k === K.DOWN || k === K.CH_DOWN) plFocus = Math.min(plItems.length - 1, plFocus + 1);
    else return;
    plPaint();
  }
  function plOK() {
    var p = plItems[plFocus]; if (!p) return;
    var now = Date.now(), st = plState(p);
    if (st === 'fut') { toast('התוכנית תשודר ב־' + hhmm(p.s)); return; }
    if (!canCatchup(plCh)) { plHide(); if (st === 'now') { if (ts) goLive(); } else toast('אין צפייה חוזרת בערוץ הזה'); return; }
    if (p.s <= now - CU_MAX + 60000) { toast('התוכנית שודרה לפני יותר מ־12 שעות'); return; }
    plHide(); playAt(plCh, p.s);
  }


  // ---------- channel surfing without switching (like Sting TV) ----------
  // ▲▼ walk through the channels in a strip at the bottom while the current one keeps playing; ◀ ▶ walk through
  // that channel's programmes (now, next, later; earlier ones too where catch-up exists). Nothing changes until OK.
  // CH+ / CH- still switch straight away.
  var zsCh = null, zsList = [], zsProgs = [], zsF = 0, zsT = null, zsDescT = null;
  // a programme picture that doesn't load: the channel's logo in its place
  window.zsImgFail = function (im) {
    var fb = im.getAttribute('data-fb'); im.removeAttribute('data-fb');
    if (fb) { im.parentNode.parentNode.classList.add('logo'); im.src = fb; } else im.style.visibility = 'hidden';
  };
  function zsOpen() { return $('zs').classList.contains('show'); }
  function zsShow(dirCh) {
    zsList = byNum(); if (zsList.indexOf(current) < 0) zsList = currentList || all;
    if (!zsList.length || !current) return;
    if (!zsOpen() || !zsCh) zsCh = current;
    if (dirCh) { var i = zsList.indexOf(zsCh); zsCh = zsList[(i + dirCh + zsList.length) % zsList.length]; }
    zsLoadProgs();
    $('zs').classList.add('show'); $('osd').classList.remove('show');
    zsPaint(); zsArm(); zsPrefetch();
    if (dirCh) { var cc = $('zs').querySelector('.zs-chs'); cc.classList.add(dirCh > 0 ? 'go-up' : 'go-down'); }
  }
  function zsLoadProgs() {
    var list = (zsCh && epg[epgOf[zsCh.key]]) || [], now = Date.now();
    var from = now - (canCatchup(zsCh) ? CU_MAX : 0);
    zsProgs = list.filter(function (p) { return p.e > from; });
    zsF = 0;
    for (var i = 0; i < zsProgs.length; i++) if (zsProgs[i].e > now) { zsF = i; break; }
  }
  function zsArm() { clearTimeout(zsT); zsT = setTimeout(zsHide, 9000); }
  function zsHideNow() {                                       // gone at once, so nothing of it shows under the channel banner
    var z = $('zs'); z.style.transition = 'none'; zsHide(); void z.offsetWidth; z.style.transition = '';
  }
  function zsHide() { clearTimeout(zsT); clearTimeout(zsDescT); $('zs').classList.remove('show'); zsCh = null; }
  function zsLabel(p, i) {
    var now = Date.now();
    if (p.s <= now && now < p.e) return 'עכשיו';
    if (p.s > now && reminded(zsCh, p)) return 'תזכורת · ' + hhmm(p.s);
    if (p.e <= now) return canCatchup(zsCh) ? '⏪ צפייה חוזרת' : 'שודרה';
    var nn = zsProgs.filter(function (x) { return x.s > now; })[0];
    if (nn === p) return 'הבא';
    return dayName(p.s) === 'היום' ? 'בהמשך' : dayName(p.s);
  }
  // the whole programme row is drawn once per channel; ◀ ▶ only slide it (GPU transform) and move the highlight
  var ZS_STEP = 352;                                           // card width + gap
  function zsPaint() {
    var i = zsList.indexOf(zsCh), n = zsList.length;
    var chCell = function (c, cls) {
      return '<div class="zs-c ' + cls + '">' + (c.num ? '<span class="zs-cn">' + c.num + '</span>' : '') +
        (c.logo ? '<img src="' + esc(c.logo) + '" alt="" onload="logoFit(this,.6)" onerror="this.style.visibility=\'hidden\'">' : '<b>' + esc(c.name) + '</b>') + '</div>';
    };
    var html = '<div class="zs-chs">' + chCell(zsList[(i + 1) % n], 'up') + chCell(zsCh, 'cur') + chCell(zsList[(i - 1 + n) % n], 'down') +
      '<div class="zs-name">' + (zsCh.num ? '<span class="zs-n">' + zsCh.num + '</span>' : '') + esc(shortName(zsCh)) + (zsCh === current ? ' <small>· כאן עכשיו</small>' : '') + '</div></div><div class="zs-progs"><div class="zs-track">';
    if (!zsProgs.length) html += '<div class="zs-p f empty"><div class="zs-img">' + (zsCh.logo ? '<img src="' + esc(zsCh.logo) + '" alt="">' : '') + '</div><div class="zs-t">אין מידע על התוכניות</div><div class="zs-r">OK — מעבר לערוץ</div></div>';
    for (var k = 0; k < zsProgs.length; k++) {
      var p = zsProgs[k], live = p.s <= Date.now() && Date.now() < p.e;
      var img = p.i || zsCh.logo || '', near = Math.abs(k - zsF) <= 5;
      html += '<div class="zs-p' + (k === zsF ? ' f' : '') + (img === p.i && p.i ? '' : ' logo') + '"><div class="zs-lab">' + zsLabel(p, k) + '</div>' +
        '<div class="zs-img">' + (img ? '<img ' + (near ? 'src' : 'data-src') + '="' + esc(img) + '" alt="" data-fb="' + esc(img === zsCh.logo ? '' : (zsCh.logo || '')) + '" onerror="zsImgFail(this)">' : '') +
        (live ? '<div class="zs-bar"><i style="width:' + pct(p) + '%"></i></div>' : '') + '</div>' +
        '<div class="zs-t">' + esc(p.t) + '</div><div class="zs-r">' + rng(p) + '</div></div>';
    }
    html += '</div></div><div class="zs-keys">▲▼ ערוצים · ◀ ▶ תוכניות · OK צפייה · חזור — סגירה</div>';
    $('zs').innerHTML = html;
    var tr = $('zs').querySelector('.zs-track'); tr.style.transition = 'none'; tr.style.transform = 'translateX(' + (zsF * ZS_STEP) + 'px)';
    void tr.offsetWidth; tr.style.transition = '';
    zsDescLater();
  }
  function zsFocus(nf) {
    var cards = $('zs').querySelectorAll('.zs-p'); if (!cards.length) return;
    if (cards[zsF]) { cards[zsF].classList.remove('f'); var od = cards[zsF].querySelector('.zs-desc'); if (od) od.parentNode.removeChild(od); }
    zsF = nf; cards[zsF].classList.add('f');
    for (var k = Math.max(0, zsF - 2); k < Math.min(cards.length, zsF + 6); k++) {         // pictures load just ahead of the focus
      var im = cards[k].querySelector('img[data-src]'); if (im) { im.src = im.getAttribute('data-src'); im.removeAttribute('data-src'); }
    }
    $('zs').querySelector('.zs-track').style.transform = 'translateX(' + (zsF * ZS_STEP) + 'px)';
    zsDescLater();
  }
  // a short summary, only after resting on a card for a moment, only on that card
  function zsDescLater() {
    clearTimeout(zsDescT);
    var fp = zsProgs[zsF]; if (fp) wantInfo(fp);
    zsDescT = setTimeout(function () {
      var p = zsProgs[zsF], box = $('zs').querySelector('.zs-p.f .zs-img');
      if (!p || !p.d || !box || !zsOpen() || box.querySelector('.zs-desc')) return;
      var d = document.createElement('div'); d.className = 'zs-desc'; var dt = document.createElement('div'); dt.className = 'zs-dt'; d.appendChild(dt);
      box.appendChild(d);
      // whole lines, cut at a word with "…" (measured, so it works the same on every TV browser)
      // short: a band at the bottom of the picture; long: it covers the whole card (dark), up to 6 lines
      var lh = parseFloat(getComputedStyle(dt).lineHeight) || 24, words = p.d.split(/\s+/);
      dt.textContent = p.d;
      if (dt.scrollHeight > lh * 4 + 2) d.className = 'zs-desc full';
      var max = Math.round(lh * (d.className.indexOf('full') >= 0 ? 6 : 4) + 2);
      dt.textContent = p.d;
      if (dt.scrollHeight > max) {
        var lo = 0, hi = words.length;
        while (lo < hi) { var mid = (lo + hi + 1) >> 1; dt.textContent = words.slice(0, mid).join(' ') + '…'; if (dt.scrollHeight > max) hi = mid - 1; else lo = mid; }
        dt.textContent = words.slice(0, lo).join(' ') + '…';
      }
      requestAnimationFrame(function () { d.classList.add('show'); });
      zsArm();                                                     // give time to read it
    }, 500);
  }
  // the channel being looked at is fetched ahead, so OK switches at once; its neighbours' pictures too
  var zsWarmT = null;
  function zsPrefetch() {
    clearTimeout(zsWarmT);
    zsWarmT = setTimeout(function () {
      if (!zsCh || !zsOpen()) return;
      if (zsCh !== current) warm(zsCh, true);
      var i = zsList.indexOf(zsCh), n = zsList.length;
      [zsList[(i + 1) % n], zsList[(i - 1 + n) % n]].forEach(function (c) {
        var l = (epg[epgOf[c.key]] || []).filter(function (p) { return p.e > Date.now(); }).slice(0, 3);
        l.forEach(function (p) { if (p.i) { var im = new Image(); im.src = p.i; } });
        if (c.logo) { var lg = new Image(); lg.src = c.logo; }
      });
    }, 200);
  }
  function zsKey(k) {
    zsArm();
    if (k === K.UP) { zsShow(1); return true; }
    if (k === K.DOWN) { zsShow(-1); return true; }
    if (k === K.LEFT) { if (zsF < zsProgs.length - 1) zsFocus(zsF + 1); return true; }     // the row runs right to left: left = later
    if (k === K.RIGHT) { if (zsF > 0) zsFocus(zsF - 1); return true; }
    if (k === K.CH_UP || k === K.CH_DOWN) { zsHide(); zap(k === K.CH_UP ? 1 : -1); return true; }
    return false;
  }
  function zsOK() {
    var ch = zsCh, p = zsProgs[zsF], now = Date.now(); zsHideNow();
    if (!ch) return;
    if (p && p.e <= now) {                                   // an earlier programme: watch it from its start, where possible
      if (canCatchup(ch)) { if (ch !== current) play(ch, zsList, false); playAt(ch, p.s); return; }
      toast('אין צפייה חוזרת בערוץ הזה');
    }
    if (p && p.s > now + 60e3) { remindToggle(ch, p); return; }
    if (ch !== current) { play(ch, zsList, false); recent = [ch.key].concat(recent.filter(function (x) { return x !== ch.key; })).slice(0, 20); save('tv.recent', recent); showOSD(); }
    else if (ts && !(p && p.e <= now)) goLive();
  }

  // ◀ ▶ held or pressed repeatedly: add up the jumps and apply once
  var jumpSum = 0, jumpT = null;
  function queueJump(sec) {
    jumpSum += sec; clearTimeout(jumpT);
    toast((jumpSum < 0 ? '⏪ ' : '⏩ ') + fmtBehind(Math.abs(jumpSum)) + (jumpSum < 0 ? ' אחורה' : ' קדימה'));
    jumpT = setTimeout(function () { var j = jumpSum; jumpSum = 0; tsJump(j); }, 650);
  }

  // the catch-up / programme banner shows for a few seconds after a key press, then gets out of the way
  var tsPeekT = null;
  function tsPeek() {
    var el = $('tsbar'); if (!el) return;
    el.classList.add('show'); clearTimeout(tsPeekT);
    tsPeekT = setTimeout(function () { if (!cuOpen()) el.classList.remove('show'); else tsPeek(); }, 5000);
  }
  function showTs() {
    tsPeek();
    var cu = !!(current && canCatchup(current));
    document.body.classList.toggle('cu', cu);
    document.body.classList.toggle('ts', !!ts);
    var el = $('tsbar'); if (!el) return;
    clearInterval(tsTimer);
    if (current && current.vod) {
      document.body.classList.add('cu', 'ts');
      var vupd = function () {
        if (!current || !current.vod) { el.innerHTML = ''; clearInterval(tsTimer); return; }
        el.innerHTML = '<span class="ts-badge">▶ ' + fmtClock(video.currentTime) + (video.duration ? ' / ' + fmtClock(video.duration) : '') + '</span>' +
          '<span class="ts-prog">' + esc(current.name) + '</span>';
      };
      vupd(); tsTimer = setInterval(vupd, 1000); return;
    }
    if (!ts) { el.innerHTML = ''; return; }
    function upd() {
      if (!ts) { el.innerHTML = ''; clearInterval(tsTimer); return; }
      var b = behindLive(), p = chProgAt(current, wallNow());
      el.innerHTML = '<span class="ts-badge">⏪ לפני ' + fmtBehind(b) + '</span>' +
        (p ? '<span class="ts-prog">' + esc(p.t) + ' · ' + rng(p) + '</span>' : '');
    }
    upd(); tsTimer = setInterval(upd, 1000);
  }

  var zapT, lastZap = 0, pending = null;
  function zap(dir) {
    cuHide();
    if (current && current.vod) { showOSD(); return; }
    var base = pending || current; if (!base) return;
    var list = byNum(); if (list.indexOf(base) < 0) list = currentList || all;
    if (!list.length) return;
    var i = list.indexOf(base);
    var next = list[(i + dir + list.length) % list.length];
    pending = next;
    showOSD(next);                                   // banner updates instantly on every press
    clearTimeout(zapT);
    var now = Date.now(), burst = now - lastZap < 350; lastZap = now;
    var go = function () {
      pending = null;
      play(next, list, false);
      recent = [next.key].concat(recent.filter(function (k) { return k !== next.key; })).slice(0, 20);
      save('tv.recent', recent);
    };
    if (burst) zapT = setTimeout(go, 280); else go(); // single press: start immediately
  }

  // ---------- number entry ----------
  var numBuf = '', numT;
  function digit(d) {
    numBuf = (numBuf + d).slice(-4);
    var n = $('numentry'); n.textContent = numBuf; n.classList.add('show');
    clearTimeout(numT);
    numT = setTimeout(function () {
      n.classList.remove('show');
      var want = parseInt(numBuf, 10), ch = null; numBuf = '';
      for (var i = 0; i < all.length; i++) if (all[i].num === want) { ch = all[i]; break; }
      if (!ch) { toast('אין ערוץ במספר הזה'); return; }
      if (mode === 'player') { play(ch, all, false); showOSD(); }
      else { focus = { zone: 'rows', r: rows.findIndex(function (r) { return r.items === all; }), c: all.indexOf(ch), top: 0 }; applyFocus(); enterPlayer(ch, all); }
    }, 1400);
  }

  // ---------- favorites ----------
  function isFav(ch) { return !!ch && favs.indexOf(ch.key) >= 0; }
  function toggleFav(ch) {
    if (!ch || ch.vod || ch.jfCard || ch.chart) return;
    var i = favs.indexOf(ch.key);
    if (i >= 0) { favs.splice(i, 1); toast('הוסר מהמועדפים'); } else { favs.unshift(ch.key); toast('★ נוסף למועדפים'); }
    save('tv.favs', favs);
    if (mode === 'player') { showOSD(); return; }
    var key = ch.key, hadFavRow = rows[0] && rows[0].title.indexOf('★') === 0;
    var title = rows[focus.r].title;
    buildRows(); renderRows();
    var hasFavRow = rows[0] && rows[0].title.indexOf('★') === 0;
    if (title.indexOf('★') !== 0) {
      for (var r = 0; r < rows.length; r++) if (rows[r].title === title) { focus.r = r; break; }
    } else if (!hasFavRow) { focus.r = 0; focus.c = 0; }
    else focus.c = Math.min(focus.c, rows[focus.r].items.length - 1);
    applyFocus();
  }

  // ---------- countries ----------
  // real flag image (TV fonts often lack emoji flags); falls back to the emoji
  function flagHTML(c) {
    return '<img class="flag" src="' + FLAG(c.code) + '" alt="" onerror="this.outerHTML=\'<span class=flag-e>' + (c.flag || '') + '</span>\'">';
  }
  function countryName(c) {
    try { if (window.Intl && Intl.DisplayNames) return new Intl.DisplayNames(['he'], { type: 'region' }).of(c.code) || c.name; } catch (e) {}
    return c.name;
  }
  function setCountryLabel() {
    var c = countries.filter(function (x) { return x.code === settings.country; })[0];
    if (!$('country-flag')) return;
    $('country-flag').innerHTML = flagHTML(c || { code: settings.country, flag: '🌍' });
    $('country-name').textContent = c ? countryName(c) : settings.country;
  }
  function loadCountries() {
    return cached('tv.cache.countries', API).then(function (txt) {
      var list = JSON.parse(txt);
      list.forEach(function (c) { c.he = countryName(c); });
      var recentC = load('tv.recentCountries', []);
      list.sort(function (a, b) {
        var ra = recentC.indexOf(a.code), rb = recentC.indexOf(b.code);
        if (ra >= 0 || rb >= 0) return (ra < 0 ? 99 : ra) - (rb < 0 ? 99 : rb);
        return a.he.localeCompare(b.he, 'he');
      });
      countries = list; setCountryLabel();
    }).catch(function () {});
  }
  var COLS = 6, CROW = 102;
  function openCountries() {
    if (!countries.length) { toast('רשימת המדינות עדיין נטענת…'); loadCountries(); return; }
    mode = 'country';
    var g = $('country-grid');
    g.innerHTML = '<div id="country-inner">' + countries.map(function (c) {
      return '<div class="cty' + (c.code === settings.country ? ' cur' : '') + '"><span class="f">' + flagHTML(c) + '</span><span>' + esc(c.he) + '</span></div>';
    }).join('') + '</div>';
    countryFocus = Math.max(0, countries.findIndex(function (c) { return c.code === settings.country; }));
    $('country-overlay').classList.remove('hidden');
    applyCountryFocus();
  }
  function applyCountryFocus() {
    var inner = $('country-inner'), items = inner.children;
    for (var i = 0; i < items.length; i++) items[i].classList.toggle('focus', i === countryFocus);
    var row = Math.floor(countryFocus / COLS);
    inner.style.transform = 'translateY(' + (-Math.max(0, row - 2) * CROW) + 'px)';
  }
  function closeCountries() { mode = 'browse'; $('country-overlay').classList.add('hidden'); applyFocus(); }
  function chooseCountry(c) {
    var rc = load('tv.recentCountries', []);
    rc = [c.code].concat(rc.filter(function (x) { return x !== c.code; })).slice(0, 6);
    save('tv.recentCountries', rc);
    settings.country = c.code; save('tv.settings', settings);
    closeCountries(); setCountryLabel();
    loadChannels();
  }

  // ---------- load channels ----------
  function loadChannels() {
    stopPlayback(); dead = {};
    $('hero-title').textContent = 'טוען ערוצים…'; $('hero-tags').innerHTML = ''; $('hero-sub').textContent = '';
    rowsEl.innerHTML = '';
    var code = settings.country, radio = isRadio();
    document.body.classList.toggle('radio', radio);
    updateMediaButton();
    var src = radio ? fetchRadio(code) : cached('tv.cache.pl.' + code, PLAYLIST(code), function (fresh) {
      if (settings.country !== code || mode === 'player' || isRadio()) return;
      all = applyOrder(withWorld(parseM3U(fresh), code)); buildRows(); renderRows(); applyFocus(); toast('רשימת הערוצים עודכנה');
    });
    return src.then(function (txt) {
      if (isRadio() !== radio || settings.country !== code) return;
      all = applyOrder(radio ? parseRadio(txt) : withWorld(parseM3U(txt), code));
      buildRows();
      focus = { zone: 'rows', r: 0, c: 0, top: 0 };
      renderRows(); applyFocus();
      if (!all.length) { $('hero-title').textContent = 'אין ערוצים'; }
      resumeAfterUpdate();
      if (!radio) { epgLoaded = 0; epg = {}; loadEpg(true); } else loadRadioEpg(true);
    }).catch(function () {
      $('hero-title').textContent = 'אין חיבור';
      $('hero-sub').textContent = 'לא הצלחתי לטעון את ' + (isRadio() ? 'רשימת התחנות' : 'רשימת הערוצים') + '. בדקו את החיבור לאינטרנט ולחצו "רענון".';
      all = []; rows = []; renderRows();
      focus = { zone: 'top', r: 0, c: 0, top: topIndex('refresh') }; applyFocus();
    });
  }

  // ---------- TV / radio ----------
  function topIndex(action) {
    var b = document.querySelectorAll('.top-btn');
    for (var i = 0; i < b.length; i++) if (b[i].getAttribute('data-action') === action) return i;
    return 0;
  }
  function recentTitle() { return isRadio() ? 'הושמעו לאחרונה' : 'נצפו לאחרונה'; }
  // TV / radio switch: two buttons, the current one lit; every label follows the mode
  function updateMediaButton() {
    var r = isRadio();
    each('.seg-tv', function (b) { b.classList.toggle('on', !r); });
    each('.seg-radio', function (b) { b.classList.toggle('on', r); });
    each('.w-watch', function (e) { e.textContent = r ? 'האזנה' : 'צפייה'; });
    each('.w-to', function (e) { e.textContent = r ? 'לתחנה' : 'לערוץ'; });
    each('.w-ch', function (e) { e.textContent = r ? 'תחנה' : 'ערוץ'; });
    each('.w-switch', function (e) { e.textContent = r ? 'טלוויזיה' : 'רדיו'; });
  }
  function switchMedia(want) {
    if ((want === 'radio') === isRadio()) return;      // already there
    if (editing) setEditing(false);
    settings.media = want; save('tv.settings', settings);
    stopPlayback(); picked = null;
    toast(isRadio() ? '📻 רדיו' : '📺 טלוויזיה');
    loadChannels().then(function () { focus = { zone: 'rows', r: 0, c: 0, top: 0 }; if (rows.length) applyFocus(); });
  }

  // ---------- top actions ----------
  function topAction(i) {
    var a = document.querySelectorAll('.top-btn')[i].getAttribute('data-action');
    if (a === 'country') openCountries();
    if (a === 'preview') {
      settings.preview = !settings.preview; save('tv.settings', settings);
      $('preview-label').textContent = settings.preview ? 'תצוגה מקדימה' : 'תצוגה מקדימה כבויה'; document.querySelector('[data-action=preview]').classList.toggle('off', !settings.preview);
      if (!settings.preview) { stopPlayback(); var ch = focusedChannel(); if (ch) setStageLogo(ch); }
    }
    if (a === 'tv' || a === 'radio') { switchMedia(a); return; }
    if (a === 'guide') { openGuide(); return; }
    if (a === 'vod') { openVod('kan'); return; }
    if (a === 'gigs') { openVod('gigs'); return; }
    if (a === 'search') { openVod('all'); vodR = -1; $('vod-q').focus(); return; }
    if (a === 'report') { reportShow(); return; }
    if (a === 'jf') { if (jf) openVod('jf'); else jfSetup(); return; }
    if (a === 'order') { setEditing(!editing); return; }
    if (a === 'reset') { resetOrder(); return; }
    if (a === 'refresh') { localStorage.removeItem((isRadio() ? 'tv.cache.radio.' : 'tv.cache.pl.') + settings.country); loadChannels(); toast('מרענן…'); }
  }

  // ---------- reorder mode ----------
  var editing = false, picked = null;    // picked = channel being moved
  function allRowIndex() { for (var i = 0; i < rows.length; i++) if (rows[i].items === all) return i; return 0; }
  function setEditing(on) {
    editing = on; picked = null;
    document.body.classList.toggle('editing', on);
    if ($('order-label')) $('order-label').textContent = on ? 'סיום סידור' : 'סידור';
    if (on) {
      stopPlayback(); clearTimeout(previewT);
      focus = { zone: 'rows', r: allRowIndex(), c: 0, top: 0 };
      toast(isTouch ? 'הקישו על ערוץ, ואז על המקום החדש שלו' : 'OK לבחירת ערוץ · חצים להזזה · OK לשחרור');
    } else { saveOrder(); toast('הסדר נשמר'); }
    rendered = {}; renderRows(); applyFocus();
  }
  function moveTo(ch, idx) {
    var from = all.indexOf(ch); if (from < 0) return;
    idx = Math.max(0, Math.min(all.length - 1, idx));
    all.splice(from, 1); all.splice(idx, 0, ch);
    assignNumbers(all);
    saveOrder();
    var r = allRowIndex();
    buildRows(); focus = { zone: 'rows', r: allRowIndex(), c: idx, top: 0 };
    if (r !== focus.r) rendered = {};
    rendered = {}; renderRows(); applyFocus();
  }
  function resetOrder() {
    try { localStorage.removeItem(orderKey()); } catch (e) {}
    all = applyOrder(all); buildRows(); focus = { zone: 'rows', r: allRowIndex(), c: 0, top: 0 };
    rendered = {}; renderRows(); applyFocus(); toast('הסדר חזר לברירת המחדל');
  }

  // ---------- back (also called by the Android wrapper) ----------
  window.tvBack = function () {
    if (repOn) { reportHide(); return true; }
    if (remNow) { remClose(); return true; }
    if (coverWait) { closeCover(coverWait); return true; }
    if (gig) { gigStop(); return true; }
    if (tvPk) { var tpm = tvPk; tvPickClose(); tvResume(tpm); return true; }
    if (vodAsk) { askClose(); return true; }
    if (lang) { lang = null; langPaint(); return true; }
    if (apkAsk) { apkClose(false); return true; }
    if (jfNext && jfNext.show) { jfNextCancel(); return true; }
    if (mode === 'player') { if (zsOpen()) { zsHide(); return true; } if (plOpen()) { plHide(); return true; } if (cuOpen()) { cuHide(); return true; } if (current && current.vod) { exitVodPlayer(); return true; } exitPlayer(); return true; }
    if (mode === 'country') { closeCountries(); return true; }
    if (mode === 'guide') { closeGuide(); return true; }
    if (mode === 'jfsetup') { jfsClose(); return true; }
    if (mode === 'vod') { vodBack(); return true; }
    if (editing) { if (picked) { picked = null; applyFocus(); } else setEditing(false); return true; }
    if (focus.zone === 'top') { focus.zone = 'rows'; applyFocus(); return true; }
    if (focus.r > 0 || focus.c > 0) { focus.r = 0; focus.c = 0; applyFocus(); return true; }
    if (isTizen) { try { tizen.application.getCurrentApplication().exit(); } catch (e) {} return true; }
    if (isWebOS) { try { if (window.webOS && webOS.platformBack) webOS.platformBack(); else window.close(); } catch (e) {} return true; }
    return false; // let the platform close the app
  };

  // ---------- keys ----------
  var okDownAt = 0, okLongT = null, okConsumed = false;
  function onOK() {
    if (vodAsk) { askChoose(); return; }
    if (jfNext && jfNext.show && mode === 'player') { jfNextGo(); return; }
    if (mode === 'country') { chooseCountry(countries[countryFocus]); return; }
    if (mode === 'guide') { guideOK(); return; }
    if (mode === 'jfsetup') { jfsOK(); return; }
    if (mode === 'vod') { vodOK(); return; }
    if (mode === 'player') {
      if (zsOpen()) { zsOK(); return; }
      if (plOpen()) { plOK(); return; }
      if (cuOpen()) { cuOK(); return; }
      if (current && (current.vod || canCatchup(current) || chProgs(current).length)) cuShow(); else showOSD();
      return;
    }
    if (focus.zone === 'top') { topAction(focus.top); return; }
    if (editing) {
      var row = rows[focus.r];
      if (row && row.items === all) { picked = picked ? null : focusedChannel(); applyFocus(); }
      return;
    }
    var ch = focusedChannel(); if (ch && ch.spCard) { spOK(ch); return; } if (ch) enterPlayer(ch, rows[focus.r].items);
  }

  // native wrappers forward keys the WebView doesn't deliver (channel +/-, colour keys, media)
  window.tvKey = function (code) { handleKey({ keyCode: code, repeat: false, preventDefault: function () {} }); };
  document.addEventListener('keydown', handleKey);
  function handleKey(e) {
    keyAt = Date.now();
    if (document.activeElement && document.activeElement.id === 'vod-q') { vodTyping(e); return; }
    if (document.activeElement && document.activeElement.closest && document.activeElement.closest('#jfs')) { jfsTyping(e); return; }
    var k = e.keyCode;
    if (k === 461) k = K.BACK_ESC;                                   // LG webOS back key
    if (coverWait) { e.preventDefault(); if (!e.repeat) coverKey(k); return; }
    if ((repOn || remNow || skipSeg) && plusKey(k, e)) { e.preventDefault(); lastInput = Date.now(); return; }
    if (gig) { e.preventDefault(); lastInput = Date.now(); gigKey(k, e.repeat); return; }
    if (lang) { e.preventDefault(); if (!e.repeat || k !== K.ENTER) langKey(k); return; }
    if (apkAsk) { e.preventDefault(); if (k === K.ENTER && !e.repeat) apkClose(true); else if (k === K.BACK_TIZEN || k === K.BACK_ESC || k === K.BACKSPACE) apkClose(false); return; }
    if (k === 33) k = K.CH_UP;                                       // CH+ / CH- arrive as PageUp / PageDown on LG remotes and keyboards
    if (k === 34) k = K.CH_DOWN;
    if (k === K.ENTER) {
      e.preventDefault();
      if (e.repeat || okDownAt) return;
      okDownAt = Date.now(); okConsumed = false;
      okLongT = setTimeout(function () {
        okConsumed = true;
        if (mode === 'browse' && focus.zone === 'rows' && !editing) toggleFav(realCh(focusedChannel()));
        else if (mode === 'player') toggleFav(current);
      }, 700);
      return;
    }
    if (k === K.BACK_TIZEN || k === K.BACK_ESC || k === K.BACKSPACE) { e.preventDefault(); window.tvBack(); return; }
    if (k >= 48 && k <= 57 && mode !== 'country' && mode !== 'guide' && mode !== 'vod') { digit(k - 48); return; }
    if (k >= 96 && k <= 105 && mode !== 'country' && mode !== 'vod') { digit(k - 96); return; }
    if (k === K.YELLOW || k === K.F) { toggleFav(mode === 'player' ? current : realCh(focusedChannel())); return; }
    if (k === K.GREEN || k === 82 /* R */) {           // green key: TV <-> radio, from anywhere
      if (mode === 'guide') closeGuide();
      if (mode === 'country') closeCountries();
      if (mode === 'player') exitPlayer();
      switchMedia(isRadio() ? 'tv' : 'radio'); return;
    }
    if (k === K.PLAY_PAUSE || k === K.PLAY || k === K.PAUSE) { togglePause(); return; }
    if (k === K.RED || k === 83 /* S */) {             // red: this programme from the start
      if (mode === 'player') startOver(); else if (mode === 'guide') guideOK(true);
      return;
    }
    if ((k === K.BLUE || k === 76 /* L */) && mode === 'player') { if (ts) goLive(); return; }
    if ((k === K.REW || k === K.FF) && mode === 'player') { if (!cuOpen()) cuShow('bar'); cuZone = 'bar'; scrubStep(k === K.REW ? -1 : 1); return; }

    if (vodAsk) { e.preventDefault(); if ([K.LEFT, K.RIGHT, K.UP, K.DOWN].indexOf(k) >= 0) { vodAsk.f = 1 - vodAsk.f; askPaint(); } return; }
    if (mode === 'jfsetup') { e.preventDefault(); if ([K.LEFT, K.RIGHT, K.UP, K.DOWN].indexOf(k) >= 0) jfsKey(k); return; }
    if (mode === 'vod') { e.preventDefault(); if ([K.LEFT, K.RIGHT, K.UP, K.DOWN, K.CH_UP, K.CH_DOWN].indexOf(k) >= 0) vodKey(k); return; }
    if (mode === 'guide') {
      e.preventDefault();
      if ([K.LEFT, K.RIGHT, K.UP, K.DOWN].indexOf(k) >= 0) guideKey(k);
      if (k === K.CH_UP) { gRow = Math.max(0, gRow - G_ROWS); renderGuide(); }
      if (k === K.CH_DOWN) { gRow = Math.min(gChannels.length - 1, gRow + G_ROWS); renderGuide(); }
      return;
    }
    if (mode === 'country') {
      e.preventDefault();
      var n = countries.length;
      if (k === K.LEFT) countryFocus = Math.min(n - 1, countryFocus + 1);       // RTL
      if (k === K.RIGHT) countryFocus = Math.max(0, countryFocus - 1);
      if (k === K.DOWN) countryFocus = Math.min(n - 1, countryFocus + COLS);
      if (k === K.UP) countryFocus = Math.max(0, countryFocus - COLS);
      applyCountryFocus(); return;
    }
    if (mode === 'player') {
      e.preventDefault();
      tsPeek();
      if (zsOpen() && zsKey(k)) return;
      if (plOpen()) { plKey(k); return; }
      if (cuOpen() && cuKey(k)) return;
      var surf = current && !current.vod && !isRadio();
      if ((k === K.LEFT || k === K.RIGHT) && current && (ts || current.vod)) { cuShow('bar'); scrubStep(k === K.LEFT ? -1 : 1); return; }   // watching back in time: ◀ ▶ move on the time bar
      if (surf && [K.LEFT, K.RIGHT, K.UP, K.DOWN].indexOf(k) >= 0) { zsShow(0); return; }     // any arrow = this channel's guide strip; ▲▼ again = other channels, no switching
      if (k === K.UP || k === K.CH_UP) zap(1);          // CH+ = higher channel number, switches at once
      else if (k === K.DOWN || k === K.CH_DOWN) zap(-1);
      else showOSD();
      return;
    }
    // browse
    if ([K.LEFT, K.RIGHT, K.UP, K.DOWN, K.CH_UP, K.CH_DOWN].indexOf(k) < 0) return;
    e.preventDefault();
    if (focus.zone === 'top') {
      var btns = document.querySelectorAll('.top-btn'), step = k === K.LEFT ? 1 : k === K.RIGHT ? -1 : 0, t = focus.top;
      while (step) { t += step; if (t < 0 || t >= btns.length) break; if (btns[t].offsetParent !== null) { focus.top = t; break; } }
      if (k === K.DOWN && rows.length) focus.zone = 'rows';
      applyFocus(); return;
    }
    if (!rows.length) { focus.zone = 'top'; applyFocus(); return; }
    if (editing && picked && (k === K.LEFT || k === K.RIGHT)) {
      moveTo(picked, all.indexOf(picked) + (k === K.LEFT ? 1 : -1)); return;   // RTL: left = later
    }
    if (editing && picked && (k === K.UP || k === K.DOWN)) return;
    var row = rows[focus.r];
    if (k === K.LEFT) focus.c = Math.min(row.items.length - 1, focus.c + 1);   // RTL: left = next
    if (k === K.RIGHT) focus.c = Math.max(0, focus.c - 1);
    arrowAt = Date.now(); browseMoved();
    if (k === K.DOWN || k === K.CH_DOWN) { if (focus.r < rows.length - 1) { focus.r++; focus.c = Math.min(focus.c, rows[focus.r].items.length - 1); } }
    if (k === K.UP || k === K.CH_UP) { if (focus.r > 0) { focus.r--; focus.c = Math.min(focus.c, rows[focus.r].items.length - 1); } else focus.zone = 'top'; }
    applyFocus();
  }
  document.addEventListener('keyup', function (e) {
    if (scrub != null && current && current.vod && [K.LEFT, K.RIGHT, K.REW, K.FF].indexOf(e.keyCode) >= 0) { clearTimeout(scrubT); scrubT = setTimeout(scrubGo, 400); return; }
    if (e.keyCode !== K.ENTER) return;
    if (!okDownAt) return;                                     // its press was used elsewhere (e.g. closing "what's new")
    if (document.activeElement && (document.activeElement.id === 'vod-q' || (document.activeElement.closest && document.activeElement.closest('#jfs')))) return;
    e.preventDefault();
    clearTimeout(okLongT);
    var wasDown = okDownAt; okDownAt = 0;
    if (wasDown && !okConsumed) onOK();
  });
  // if the window loses focus mid-press, don't get stuck
  window.addEventListener('blur', function () { okDownAt = 0; clearTimeout(okLongT); });

  // ---------- leaving the app while watching ----------
  // TVs: pause. Phones: keep going — in a small floating window (picture-in-picture) or, with the screen off, as sound.
  var inPip = false, streamUrl = '', handedOff = false;
  function canBg() {
    if (!current || !isTouch) return false;
    try { if (window.AndroidApp && AndroidApp.canBackground) return !!AndroidApp.canBackground(); } catch (e) {}
    return isIOS;
  }
  function audible() { return !!current && !video.muted && (!video.paused || (isRadio() && $('stage').classList.contains('playing'))); }
  var bgOffT = null, bgLast = null;
  function bgReport() {
    if (handedOff) return;                                     // the phone's own player has the sound right now
    var on = audible();
    clearTimeout(bgOffT);
    if (!on && bgLast) { bgOffT = setTimeout(function () { if (!audible()) { bgLast = false; bgSend(false); } }, 2500); }   // a channel switch is not a stop
    else if (on && !bgLast) { bgLast = true; bgSend(true); }
    else if (on) bgSend(true);                                 // name may have changed
    bgMeta();
  }
  setInterval(function () { if (!handedOff && window.AndroidApp && AndroidApp.setPlaying) bgSend(audible()); }, 3000);
  function bgSend(on) { try { if (window.AndroidApp && AndroidApp.setPlaying) AndroidApp.setPlaying(on, current ? current.name : '', current && !current.vod ? streamUrl : (current ? streamUrl : '')); } catch (e) {} }
  // Android: screen off / app in the background → the stream moves to the phone's own player; back on screen → here again
  window.tvBgHandoff = function () { handedOff = true; try { video.pause(); if (activeAudio) activeAudio.pause(); } catch (e) {} };
  window.tvBgReturn = function () {
    handedOff = false;
    if (!current) return;
    if (current.vod) { var p = video.play(); if (p && p.catch) p.catch(function () {}); }
    else play(current, currentList || all, false);             // back at the live edge
  };
  function bgMeta() {
    try {                                                     // lock screen / notification controls on phones that show them
      if ('mediaSession' in navigator && current) {
        navigator.mediaSession.metadata = new MediaMetadata({ title: current.name, artist: 'Hila TV', artwork: current.logo ? [{ src: current.logo, sizes: '512x512' }] : [] });
      }
    } catch (e) {}
  }
  ['playing', 'pause', 'volumechange', 'emptied'].forEach(function (ev) { video.addEventListener(ev, bgReport); });
  window.tvPip = function (on) { inPip = !!on; document.body.classList.toggle('pip', inPip); if (on) { $('osd').classList.remove('show'); zsHide(); } };
  window.tvStopBg = function () { video.pause(); stopActiveAudio && stopActiveAudio(); bgReport(); };
  video.addEventListener('enterpictureinpicture', function () { inPip = true; });
  video.addEventListener('leavepictureinpicture', function () { inPip = false; });
  video.addEventListener('webkitpresentationmodechanged', function () { inPip = video.webkitPresentationMode === 'picture-in-picture'; });
  try { video.setAttribute('autopictureinpicture', ''); video.autoPictureInPicture = true; video.setAttribute('x-webkit-airplay', 'allow'); } catch (e) {}
  function pipSupported() {
    if (window.AndroidApp && AndroidApp.enterPip) return true;
    if (isIOS) return true;                                    // iPhone: Safari's floating player, or its own full-screen player (which has one)
    return !!(document.pictureInPictureEnabled || (video.webkitSupportsPresentationMode && video.webkitSupportsPresentationMode('picture-in-picture')));
  }
  // iPhone fallback: the phone's own video player — it has the floating-window button and keeps playing on the home screen
  function iosNative() {
    try { if (video.webkitEnterFullscreen) { video.webkitEnterFullscreen(); return; } } catch (e) { pipDiag('fs', e && e.message); return; }
    toast('הנגן הצף לא זמין במכשיר הזה');
  }
  function longToast(m) { var t = $('toast'); t.textContent = m; t.style.direction = 'ltr'; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(function () { t.classList.remove('show'); t.style.direction = ''; }, 9000); }
  function pipDiag(path, err) {                               // temporary: shows what the phone answered, to fix it from a photo
    var v = video, sup = '-';
    try { sup = v.webkitSupportsPresentationMode ? String(v.webkitSupportsPresentationMode('picture-in-picture')) : 'none'; } catch (e) { sup = 'err'; }
    var info = 'v' + verText() + ' | ' + path + (err ? ' ✗ ' + err : '') + ' | sup=' + sup + ' | std=' + !!document.pictureInPictureEnabled +
      ' | sa=' + !!navigator.standalone + ' | fs=' + !!v.webkitEnterFullscreen + ' | rs=' + v.readyState + ' | src=' + (v.currentSrc ? 'yes' : 'no');
    longToast(info); dlog(info);
    setTimeout(function () { longToast(info + ' || אחרי: mode=' + (v.webkitPresentationMode || '-') + ' | fs=' + !!v.webkitDisplayingFullscreen + ' | pipEl=' + !!document.pictureInPictureElement); }, 1500);
  }
  function togglePip() {
    dlog('tap-pip');
    // a silent (muted) preview never gets a floating window on iPhone: turn the sound on first
    if (video.muted) { try { setMuted(false); } catch (e) { video.muted = false; } }
    try {
      if (window.AndroidApp && AndroidApp.enterPip) { AndroidApp.enterPip(); return; }
      // iPhone app saved on the home screen: Safari gives it no floating window, so go straight (within the tap) to the phone's own player
      // Chrome / Firefox / Edge on iPhone don't give pages a floating window either
      if (isIOS && (navigator.standalone || window.matchMedia('(display-mode: standalone)').matches || /CriOS|FxiOS|EdgiOS/.test(navigator.userAgent))) { pipDiag('native'); iosNative(); return; }
      if (video.webkitSupportsPresentationMode && video.webkitSupportsPresentationMode('picture-in-picture')) {
        var want = video.webkitPresentationMode === 'picture-in-picture' ? 'inline' : 'picture-in-picture';
        try { video.webkitSetPresentationMode(want); pipDiag('wk-' + want); } catch (e) { pipDiag('wk', e && e.message); iosNative(); return; }
        return;
      }
      if (document.pictureInPictureElement) { document.exitPictureInPicture(); return; }
      if (video.requestPictureInPicture && document.pictureInPictureEnabled) { var r = video.requestPictureInPicture(); if (r && r.catch) r.catch(iosNative); return; }
      iosNative();
    } catch (e) { pipDiag('catch', e && e.message); }
  }
  if (isTouch && pipSupported()) document.documentElement.classList.add('pip-ok');
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      if (audible() && (inPip || canBg())) {                      // keep playing outside the app
        if (isIOS && !inPip && video.webkitSupportsPresentationMode && video.webkitSupportsPresentationMode('picture-in-picture')) {
          try { video.webkitSetPresentationMode('picture-in-picture'); } catch (e) {}
        }
        return;
      }
      if (isIOS) return;                                       // iPhone: iOS itself decides (floating window keeps going)
      awayAt = Date.now();
      video.pause();
    } else if (current) { if (!freshAfterAway()) { var p = video.play(); if (p && p.catch) p.catch(function () {}); } }
  });
  // ---------- coming back after a while: a live channel continues from NOW, never from where it was left ----------
  // (live streams keep up to 12 hours behind them, so a paused picture would otherwise go on from hours ago)
  var awayAt = 0;
  function isLiveNow() { return !!(current && !current.vod && !ts && !pausedAt); }   // catch-up, or a pause of yours: continue where you were
  function liveLag() {
    if (current && current.radio && !hls) return 0;               // a plain radio stream has no known end: its "lag" is a made-up number, and the station was opened again every 15 seconds
    if (nat.on || nat.pending) return 0;                          // the TV's own player keeps to the broadcast itself; its clock can't be compared
    try {
      if (hls && hls.latency != null && isFinite(hls.latency) && hls.latency > 0) return hls.latency;
      var s = video.seekable; if (s && s.length) return s.end(s.length - 1) - video.currentTime;
    } catch (e) {}
    return 0;
  }
  var restartedAt = 0;
  function restartLive(why) {
    if (!isLiveNow()) return false;
    if (Date.now() - restartedAt < 5000) return true;               // already done for this return
    restartedAt = Date.now();
    dlog('live again: ' + why);
    var ch = current, list = mode === 'browse' ? (rows[focus.r] && rows[focus.r].items) || currentList || all : currentList || all;
    killHls(); current = null; video.classList.remove('on', 'switching');   // never show the old picture, even dimmed
    play(ch, list, mode === 'browse');
    return true;
  }
  function freshAfterAway() {
    var away = awayAt ? Date.now() - awayAt : 0; awayAt = 0; lastSeen = Date.now();
    if (away > 15000 && restartLive('away ' + Math.round(away / 1000) + 's')) return true;
    setTimeout(function () { if (!document.hidden && liveLag() > 90) restartLive('behind'); }, 4000);
    return false;
  }
  // and in any case: a live channel that drifted far behind the broadcast jumps back to it
  setInterval(function () { if (!document.hidden && !video.paused && isLiveNow() && liveLag() > 120) restartLive('drifted'); }, 15000);
  // ---------- event log for testing on a phone (tap the version label 5 times to see it) ----------
  var dbg = load('tv.dbg', []) || [];
  function dlog(m) {
    var d = new Date(), t = ('0' + d.getMinutes()).slice(-2) + ':' + ('0' + d.getSeconds()).slice(-2) + '.' + ('00' + d.getMilliseconds()).slice(-3).slice(0, 1);
    dbg.push(t + ' ' + m + ' [' + (video.paused ? 'P' : '▶') + (video.muted ? 'M' : '') + ' ' + (video.webkitPresentationMode || '') + (video.webkitDisplayingFullscreen ? ' FS' : '') + (document.hidden ? ' H' : '') + ']');
    if (dbg.length > 80) dbg = dbg.slice(-80);
    try { localStorage.setItem('tv.dbg', JSON.stringify(dbg)); } catch (e) {}
  }
  window.tvLog = dlog;
  ['visibilitychange', 'pagehide', 'pageshow', 'freeze', 'resume'].forEach(function (ev) { document.addEventListener(ev, function () { dlog(ev); }); window.addEventListener(ev, function () { if (ev === 'pagehide' || ev === 'pageshow') dlog('w-' + ev); }); });
  ['play', 'playing', 'pause', 'waiting', 'stalled', 'ended', 'error', 'emptied', 'webkitbeginfullscreen', 'webkitendfullscreen',
   'webkitpresentationmodechanged', 'enterpictureinpicture', 'leavepictureinpicture', 'volumechange'].forEach(function (ev) { video.addEventListener(ev, function () { dlog('v:' + ev); }); });
  window.addEventListener('error', function (e) { dlog('ERR ' + (e.message || '')); });
  dlog('start ' + navigator.userAgent.replace(/^.*?\(/, '(').slice(0, 70) + ' sa=' + !!navigator.standalone);
  var verTaps = 0, verTapT = null;
  document.addEventListener('click', function (e) {
    if (!e.target.closest || !e.target.closest('#ver')) return;
    verTaps++; clearTimeout(verTapT); verTapT = setTimeout(function () { verTaps = 0; }, 1500);
    if (verTaps >= 5) { verTaps = 0; showLog(); }
  }, true);
  function showLog() {
    var o = document.getElementById('dbglog');
    if (!o) { o = document.createElement('div'); o.id = 'dbglog'; document.body.appendChild(o); o.addEventListener('click', function () { o.remove(); }); }
    o.textContent = dbg.slice(-45).join('\n');
  }

  // ---------- touch & mouse ----------
  function enterFullscreen() {
    try { if (window.AndroidApp) AndroidApp.setLandscape(true); } catch (e) {}
    var el = document.documentElement, rq = el.requestFullscreen || el.webkitRequestFullscreen;
    if (rq && !document.fullscreenElement) {
      try {
        var r = rq.call(el);
        var lock = function () { try { screen.orientation.lock('landscape').catch(function () {}); } catch (e) {} };
        if (r && r.then) r.then(lock, function () {}); else lock();
      } catch (e) {}
    }
  }
  function leaveFullscreen() {
    try { if (window.AndroidApp) AndroidApp.setLandscape(false); } catch (e) {}
    try { if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock(); } catch (e) {}
    try { if (document.fullscreenElement) document.exitFullscreen(); } catch (e) {}
  }
  document.addEventListener('fullscreenchange', function () {
    if (!document.fullscreenElement && mode === 'player' && isTouch) exitPlayer();   // system back / swipe out
  });

  function cardAt(el) {
    var card = el.closest && el.closest('.card'); if (!card) return null;
    var row = card.closest('.row'); if (!row) return null;
    var r = +row.getAttribute('data-r'), c = Array.prototype.indexOf.call(card.parentNode.children, card);
    return { r: r, c: c, ch: rows[r] && rows[r].items[c] };
  }
  var pressT = null, pressed = null, longDone = false;
  rowsEl.addEventListener('pointerdown', function (e) {
    var hit = cardAt(e.target); if (!hit) return;
    pressed = hit; longDone = false;
    clearTimeout(pressT);
    if (editing) return;
    pressT = setTimeout(function () { longDone = true; focus = { zone: 'rows', r: hit.r, c: hit.c, top: 0 }; toggleFav(hit.ch); }, 600);
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (t) { rowsEl.addEventListener(t, function () { clearTimeout(pressT); }); });
  rowsEl.addEventListener('scroll', function () { clearTimeout(pressT); }, true);
  window.addEventListener('scroll', function () { clearTimeout(pressT); }, { passive: true });
  rowsEl.addEventListener('contextmenu', function (e) { if (cardAt(e.target)) e.preventDefault(); });
  rowsEl.addEventListener('click', function (e) {
    var hit = cardAt(e.target); if (!hit || !hit.ch) return;
    if (longDone) { longDone = false; return; }
    if (editing) {
      if (rows[hit.r].items !== all) return;
      if (!picked) { picked = hit.ch; focus = { zone: 'rows', r: hit.r, c: hit.c, top: 0 }; applyFocus(); }
      else { var p2 = picked; picked = null; moveTo(p2, hit.c); }
      return;
    }
    focus = { zone: 'rows', r: hit.r, c: hit.c, top: 0 };
    applyFocus();
    if (hit.ch.chart || hit.ch.jfCard || hit.ch.spCard) { enterPlayer(hit.ch, rows[hit.r].items); return; }      // not a channel: a chart, a film to carry on with, a game
    if (isTouch) {                       // phone/tablet: play in the top player, with sound
      setMuted(false);
      if (!current || current.key !== hit.ch.key) play(hit.ch, rows[hit.r].items, false);
      else { var p = video.play(); if (p && p.catch) p.catch(function () {}); }
      recent = [hit.ch.key].concat(recent.filter(function (k) { return k !== hit.ch.key; })).slice(0, 20);
      save('tv.recent', recent);
    } else enterPlayer(hit.ch, rows[hit.r].items);   // mouse on a computer/TV browser
  });
  Array.prototype.forEach.call(document.querySelectorAll('.top-btn'), function (b, i) {
    b.addEventListener('click', function () { focus.zone = 'top'; focus.top = i; topAction(i); if (mode !== 'country') { focus.zone = 'rows'; applyFocus(); } });
  });
  $('country-grid').addEventListener('click', function (e) {
    var el = e.target.closest && e.target.closest('.cty'); if (!el) return;
    var i = Array.prototype.indexOf.call(el.parentNode.children, el);
    if (countries[i]) chooseCountry(countries[i]);
  });
  $('guide').addEventListener('click', function (e) {
    var t = e.target;
    if (t.closest && t.closest('.g-close')) { closeGuide(); return; }
    if (t.closest && t.closest('.g-later')) { gStart += 60 * 60000; gTime = gStart; renderGuide(); return; }
    if (t.closest && t.closest('.g-earlier')) { gStart = Math.max(gStart - 60 * 60000, Date.now() - 12 * 3600e3); gTime = gStart; renderGuide(); return; }
    var row = t.closest && t.closest('.g-row'); if (!row) return;
    var r = +row.getAttribute('data-r');
    if (r === gRow && gSel) { guideOK(); return; }
    gRow = r; renderGuide();
  });
  $('country-overlay').addEventListener('click', function (e) { if (e.target === this) closeCountries(); });

  // player area: tap = controls, swipe up/down = next/previous channel
  var sx = 0, sy = 0, st = 0, sList = false;
  stage.addEventListener('touchstart', function (e) { var t = e.touches[0]; sx = t.clientX; sy = t.clientY; st = Date.now(); sList = plOpen() || !!(e.target.closest && e.target.closest('#plist,#cubar')); }, { passive: true });      // a finger that scrolls the list of programmes doesn't change the channel under it
  stage.addEventListener('touchend', function (e) {
    var t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy;
    if (sList || plOpen()) return;
    if (mode === 'player' && Math.abs(dy) > 60 && Math.abs(dy) > Math.abs(dx) && Date.now() - st < 800) {
      zap(dy < 0 ? 1 : -1); e.preventDefault();
    }
  });
  $('cubar').addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-a]'); if (!b) return;
    e.stopPropagation(); cuFocus = CU_ACTS.indexOf(b.getAttribute('data-a')); cuZone = 'btns'; cuDo(CU_ACTS[cuFocus]); if (cuOpen()) cuArm();
  });
  $('plist').addEventListener('click', function (e) {
    if (e.target.id === 'pl-x') { e.stopPropagation(); plHide(); if (fpHere()) fpShow(); return; }
    e.stopPropagation();
    var it = e.target.closest && e.target.closest('.pl-it');
    if (!it) { plHide(); return; }
    var i = +it.getAttribute('data-i');
    var tap = isTouch && plItems[i] && (plState(plItems[i]) === 'now' || (plState(plItems[i]) === 'past' && canCatchup(plCh)));      // by finger: what can be watched starts at once
    if (i === plFocus || tap) { plFocus = i; plOK(); return; }
    plFocus = i; plPaint();
    if (isTouch && plItems[i]) toast(plState(plItems[i]) === 'past' ? 'אין צפייה חוזרת בערוץ הזה' : 'התוכנית תשודר ב־' + hhmm(plItems[i].s));
  });
  stage.addEventListener('click', function (e) {
    var btn = e.target.closest && e.target.closest('[data-t]');
    if (video.muted && isTouch && mode === 'player' || (video.muted && isTouch && current && !btn)) { setMuted(false); }
    if (btn) {
      e.stopPropagation();
      var t = btn.getAttribute('data-t');
      if (t === 'full') { var ch = current || focusedChannel(); if (ch) enterPlayer(ch, currentList || rows[focus.r].items); }
      else if (t === 'close') { if (current && current.vod) exitVodPlayer(); else exitPlayer(); }
      else if (t === 'next') zap(1);
      else if (t === 'prev') zap(-1);
      else if (t === 'list') { plShow(); return; }
      else if (t === 'start') startOver();
      else if (t === 'back30') tsJump(-30);
      else if (t === 'fwd30') tsJump(30);
      else if (t === 'live') goLive();
      else if (t === 'fav') toggleFav(current || focusedChannel());
      else if (t === 'pip') { togglePip(); return; }
      else if (t === 'cast') mirGo();
      showCtrl(); return;
    }
    if (fpHere()) { if ($('fp').classList.contains('on') && !video.paused) fpHide(); else fpShow(); return; }
    if (mode === 'player') { showOSD(); showCtrl(); }
    else if (isTouch) { if (current) showCtrl(); else { var f = focusedChannel(); if (f) { setMuted(false); play(f, rows[focus.r].items, false); } } }
    else { var g = current || focusedChannel(); if (g) enterPlayer(g, currentList || rows[focus.r].items); }
  });
  var ctrlT;
  function showCtrl() { stage.classList.add('ctrl'); clearTimeout(ctrlT); ctrlT = setTimeout(function () { stage.classList.remove('ctrl'); }, 4000); }

  // ---------- a film on a phone or tablet: a bar to drag, pause in the middle, 10 seconds either way ----------
  var fpT = null, fpDrag = false, fpPP = '', fpSp = null, fpHome = $('fp').parentNode, fpNext = $('fp').nextSibling;
  function fpHere() { return isTouch && !!(current && !current.radio) && (mode === 'player' || (mode === 'browse' && !editing)); }
  function fpLive() { return !!(current && !current.vod); }
  function fpPos() { return !ts && pausedAt && video.paused ? pausedWall : wallNow(); }                  // a channel: the clock time on the screen
  function fpLivePaint() {
    var now = Date.now(), cu = canCatchup(current), pos = fpPos(), at = scrub != null ? scrub : pos, sp = fpDrag && fpSp || cuSpan(at), len = Math.max(1, sp.e - sp.s), b = now - at;
    var pct = function (t) { return Math.max(0, Math.min(100, (t - sp.s) / len * 100)) + '%'; }, p = chProgAt(current, at);
    $('fp-avail').style.width = pct(now); $('fp-fill').style.width = pct(at); $('fp-knob').style.left = pct(at);
    $('fp-now').textContent = clockOf(sp.s); $('fp-left').textContent = clockOf(sp.e);
    $('fp-tip').textContent = clockOf(at) + (b > 20000 ? ' · לפני ' + fmtBehind(b / 1000) : ' · שידור חי');
    var h = esc((current.num ? current.num + '  ' : '') + current.name) + '<small>' + (b > 20000 ? '⏪ לפני ' + fmtBehind(b / 1000) : '● שידור חי') + (p ? ' · ' + esc(p.t) : '') + '</small>', nm = $('fp-name'); if (nm._h !== h) { nm._h = h; nm.innerHTML = h; }
    document.body.classList.toggle('fp-cu', cu);
    $('fp-back').classList.toggle('off', !cu); $('fp-fwd').classList.toggle('off', !cu || b < 15000); $('fp-start').classList.toggle('na', !cu || !p);
    $('fp-live').classList.toggle('na', !ts); $('fp-chase').classList.toggle('na', !cuAvail('chase')); $('fp-fav').classList.toggle('f', isFav(current)); $('fp-lang').classList.add('na');
  }
  function fpShow() { if (fpLive()) $('osd').classList.remove('show'); $('fp').classList.add('on'); document.body.classList.add('fp-on'); fpPaint(); fpArm(); }
  function fpHide() { clearTimeout(fpT); fpDrag = false; $('fp').classList.remove('on', 'drag'); document.body.classList.remove('fp-on'); }
  function fpArm() { clearTimeout(fpT); fpT = setTimeout(function () { if (fpDrag || mirPaused() || mir.g || scrub != null) fpArm(); else fpHide(); }, 4000); }
  function fpPaint() {
    var here = fpHere(), el = $('fp');
    document.body.classList.toggle('filmjf', here && !!current.jfId);
    if (document.body.classList.contains('filmt') !== here) { document.body.classList.toggle('filmt', here); el.classList.toggle('hidden', !here); if (here && mode === 'player') fpShow(); else fpHide(); }
    document.body.classList.toggle('livet', here && fpLive());
    var mini = here && mode === 'browse'; if (document.body.classList.contains('fpmini') !== mini) { document.body.classList.toggle('fpmini', mini); if (mini) { stage.appendChild(el); fpHide(); } else { stage.parentNode.contains(el) && fpHome.insertBefore(el, fpNext); if (here) fpShow(); } }      // the small picture above the channels: the same controls, inside it
    if (!here || !el.classList.contains('on')) return;
    var d = video.duration, ok = d > 0 && d < 1e6, t = scrub != null ? scrub : mirT(), pc = (ok ? Math.max(0, Math.min(100, t / d * 100)) : 0) + '%', pp = mirPaused() ? 'M7 4l13 8-13 8z' : 'M6 4h4v16H6zM14 4h4v16h-4z';
    if (pp !== fpPP) { fpPP = pp; $('fp-pp').innerHTML = '<svg viewBox="0 0 24 24"><path d="' + pp + '"/></svg>'; }
    if (fpLive()) { fpLivePaint(); return; }
    $('fp-back').classList.remove('off'); $('fp-fwd').classList.remove('off'); $('fp-start').classList.remove('na'); $('fp-name')._h = '';
    $('fp-fill').style.width = pc; $('fp-knob').style.left = pc;
    $('fp-now').textContent = fmtClock(t); $('fp-left').textContent = ok ? '-' + fmtClock(d - t) : ''; $('fp-tip').textContent = fmtClock(t);
    $('fp-name').textContent = current.name || ''; $('fp-lang').classList.toggle('na', !cuAvail('lang'));
  }
  function fpBound(t) { return Math.max(Date.now() - CU_MAX + 60000, Math.min(Date.now(), t)); }
  function fpAt(e) {
    if (fpLive()) { var q = $('fp-track').getBoundingClientRect(); if (q.width > 0 && fpSp) { scrub = fpBound(fpSp.s + Math.max(0, Math.min(1, (e.clientX - q.left) / q.width)) * (fpSp.e - fpSp.s)); fpPaint(); } return; }
    var r = $('fp-track').getBoundingClientRect(), d = video.duration || 0; if (!(r.width > 0 && d > 0)) return; scrub = Math.max(0, Math.min(d - 2, (e.clientX - r.left) / r.width * d)); fpPaint(); }
  function fpStep(sec) {                                         // several taps add up; one jump once they stop
    if (fpLive()) {
      if (!canCatchup(current)) return; if (nat.on) nativeOff(true);
      var from = scrub != null ? scrub : fpPos(); if (sec < 0 && !ts && scrub == null) from = Math.min(from, Date.now() - 15000);      // the picture itself is some 15 seconds behind the clock
      scrub = fpBound(from + sec * 1000); fpPaint(); clearTimeout(scrubT); scrubT = setTimeout(function () { scrubGo(); fpPaint(); }, 600); return;
    }
    var d = video.duration || 0; if (!(d > 0)) return;
    scrub = Math.max(0, Math.min(d - 2, (scrub != null ? scrub : mirT()) + sec)); fpPaint(); clearTimeout(scrubT); scrubT = setTimeout(function () { scrubGo(); fpPaint(); }, 450);
  }
  if (isTouch) {
    setInterval(fpPaint, 250); video.addEventListener('pause', fpPaint); video.addEventListener('playing', fpPaint);
    $('fp').addEventListener('click', function (e) {
      if (e.target.closest && e.target.closest('#fp-track')) { e.stopPropagation(); return; }
      var b = e.target.closest && e.target.closest('[data-p]'), a = b && b.getAttribute('data-p'); if (!a) return;
      e.stopPropagation(); fpArm();
      if (a === 'close') { scrub = null; clearTimeout(scrubT); fpHide(); if (fpLive()) exitPlayer(); else exitVodPlayer(); fpPaint(); }
      else if (a === 'prev' || a === 'next') { scrub = null; clearTimeout(scrubT); zap(a === 'next' ? 1 : -1); fpPaint(); }
      else if (a === 'full') { enterPlayer(current, currentList || all); fpPaint(); }
      else if (a === 'list') { fpHide(); if (mode === 'browse') { enterPlayer(current, currentList || all); fpPaint(); fpHide(); } plShow(); }
      else if (a === 'fav') { toggleFav(current); fpPaint(); }
      else if (a === 'live') { scrub = null; goLive(); fpPaint(); }
      else if (a === 'chase') { chaseNext(); fpPaint(); }
      else if (a === 'start' && fpLive()) { if (nat.on) nativeOff(true); startOver(); fpPaint(); }
      else if (a === 'pp') { togglePause(); fpPaint(); }
      else if (a === 'back') fpStep(-10);
      else if (a === 'fwd') fpStep(10);
      else if (a === 'start') { scrub = 0; scrubGo(); fpPaint(); }
      else if (a === 'lang') { fpHide(); langOpen(); }
      else if (a === 'pip') togglePip();
      else if (a === 'cast') { if (current && current.jfId && !mirOn()) tvPick(); else mirGo(); }
    });
    var fpTr = $('fp-track');
    fpTr.addEventListener('pointerdown', function (e) { if (fpLive() ? !canCatchup(current) : !(video.duration > 0)) return; e.preventDefault(); clearTimeout(scrubT); if (fpLive()) { if (nat.on) nativeOff(true); fpSp = cuSpan(scrub != null ? scrub : fpPos()); } fpDrag = true; try { fpTr.setPointerCapture(e.pointerId); } catch (x) {} $('fp').classList.add('drag'); fpAt(e); });
    fpTr.addEventListener('pointermove', function (e) { if (fpDrag) fpAt(e); });
    fpTr.addEventListener('pointerup', function (e) { if (!fpDrag) return; fpAt(e); fpDrag = false; $('fp').classList.remove('drag'); scrubGo(); fpPaint(); fpArm(); });
    fpTr.addEventListener('pointercancel', function () { fpDrag = false; scrub = null; $('fp').classList.remove('drag'); fpPaint(); fpArm(); });
  }

  // ---------- on a television: AirPlay on iPhone / iPad, Chromecast on Android (Chrome) — channels, Kan's library, films, radio ----------
  // iPhone: the phone's own player hands the stream over. A film's subtitles are normally drawn by this page, so only while it is on
  //   the television the server is asked for the same stream with the subtitles listed beside it (a track of its own, nothing converted for it).
  // Android: the television opens the stream and the subtitle file by itself, and the phone becomes its remote.
  var mir = { g: false, p: null, c: null, key: '', ts: null, t: 0, paused: false, swap: null, asked: false, busy: false };
  function mirAir() { try { return !!(isIOS && video.webkitCurrentPlaybackTargetIsWireless); } catch (e) { return false; } }
  function mirOn() { return mir.g || mirAir(); }
  function mirT() { return mir.g && mir.key ? mir.t : video.currentTime || 0; }
  function mirPaused() { return mir.g && mir.key ? mir.paused : video.paused; }
  function mirSeek(t) { if (!mir.key) return; mir.t = t; mir.hold = Date.now(); mir.p.currentTime = t; mir.c.seek(); fpPaint(); }
  function mirGo() {
    if (!current) return;
    if (mir.g) { mirStop(); return; }                              // Android, while it is on: the button lets go. An iPhone lets go only through its own list
    dlog('mirror: asked');
    if (isIOS && video.webkitShowPlaybackTargetPicker) { if (video.muted) setMuted(false); try { video.webkitShowPlaybackTargetPicker(); } catch (e) { dlog('mirror ' + e); } return; }
    if (mir.c) { var q = cast.framework.CastContext.getInstance().requestSession(); if (q && q.catch) q.catch(function (e) { dlog('mirror: ' + e); if (e !== 'cancel') toast('לא נמצאה טלוויזיה לשיקוף ברשת הזאת'); }); return; }
    toast(window.AndroidApp ? 'שיקוף באנדרואיד עובד כשפותחים את האפליקציה בדפדפן Chrome' : 'השיקוף עובד בדפדפן Chrome');
  }
  function mirStop() { dlog('mirror: stop'); mir.stopAt = Date.now(); if (mir.g) { try { cast.framework.CastContext.getInstance().endCurrentSession(true); } catch (e) {} mirTick(); } else mirGo(); }
  // ---- iPhone ----
  function mirPlayAt(u, at) {
    var go = function () { video.removeEventListener('loadedmetadata', go); if (at > 1) video.currentTime = at; var q = video.play(); if (q && q.catch) q.catch(function () {}); };
    video.addEventListener('loadedmetadata', go); video.src = u; var pr = video.play(); if (pr && pr.catch) pr.catch(function () {});
  }
  function mirUnswap() { var w = mir.swap; mir.swap = null; w.ch.mirNo = true; dlog('mirror: with subtitles it does not start there — without them, from ' + Math.round(w.from)); mirPlayAt(w.old, w.ok ? w.at : w.from); toast('הטלוויזיה לא פתחה את הסרט עם הכתוביות. מנגן בלעדיהן'); }
  function mirTracks(on) {
    var L = [].slice.call(video.textTracks || []).filter(function (t) { return t.kind === 'subtitles' || t.kind === 'captions'; }), ch = current; if (!L.length) return;
    var text = (ch.jfSubs || []).filter(isTextSub), at = -1, i;
    if (on && ch.jfSub) { for (i = 0; i < text.length; i++) if (text[i].Index === ch.jfSub.idx) at = i; if (L.length !== text.length) { var nm = at < 0 ? '' : text[at].DisplayTitle || ''; at = 0; L.forEach(function (t, k) { if (t.label === nm) at = k; }); } }
    L.forEach(function (t, k) { var m = k === at ? 'showing' : 'disabled'; if (t.mode !== m) t.mode = m; });
  }
  function mirIos() {
    var ch = current, on = mirAir(); if (!ch) return;
    if (mir.swap && mir.swap.ch === ch) {
      var w = mir.swap, t = video.currentTime || 0; mirTracks(on);
      if (on) { w.on = true; w.off = 0; }
      if (w.on && !w.ok && !on) {                                   // it took the film, gave up and let go: the next try goes without the subtitles
        w.off = w.off || Date.now(); if (Date.now() - w.off < 2500) return;
        mir.swap = null; ch.mirNo = true; dlog('mirror: the television gave the film up after ' + Math.round((w.off - w.t1) / 1000) + 's'); mirPlayAt(w.old, w.from);
        if (Date.now() - (mir.stopAt || 0) > 30000) toast('הטלוויזיה לא הצליחה לפתוח את הסרט בשיקוף'); return;
      }
      if (!w.ok) {                                                  // some televisions refuse a stream that lists subtitles: wait 20 seconds for it to move
        if (scrub != null || Math.abs(t - w.last) > 5) w.moved = 0; else if (t > w.last + 0.1) w.moved += t - w.last;
        w.last = t; if (!on || (video.paused && video.readyState >= 3)) w.t0 = Date.now();
        if (w.moved > 2) { w.ok = true; dlog('mirror: with subtitles it plays, ' + Math.round((Date.now() - w.t0) / 1000) + 's'); }
        else if (Date.now() - w.t0 > 20000) { mirUnswap(); return; }
      }
      w.at = t || w.at; return;
    }
    if (!on || !ch.jfId || !ch.jfSub || ch.jfSubBurn || ch.mirNo || video.readyState < 2 || scrub != null) return;
    var old = video.currentSrc || video.src || streamUrl; if (!/\/master\.m3u8/i.test(old)) { ch.mirNo = true; return; }
    var u = old.replace(/&(SubtitleStreamIndex|SubtitleMethod|EnableSubtitlesInManifest)=[^&]*/gi, '') + '&SubtitleStreamIndex=' + ch.jfSub.idx + '&SubtitleMethod=Hls';
    mir.swap = { ch: ch, old: old, at: video.currentTime || 0, from: video.currentTime || 0, last: 0, moved: 0, t0: Date.now(), t1: Date.now(), ok: false }; dlog('mirror: with the subtitles beside it, from ' + Math.round(mir.swap.at)); mirPlayAt(u, mir.swap.at);
  }
  // ---- Android ----
  function mirLoadApi() {
    if (mir.asked || isIOS || !isTouch || window.AndroidApp || !/Android.*Chrome\//.test(navigator.userAgent)) return; mir.asked = true;
    window.__onGCastApiAvailable = function (ok) {
      if (!ok) { dlog('mirror: no Chromecast here'); return; }
      try {
        cast.framework.CastContext.getInstance().setOptions({ receiverApplicationId: chrome.cast.media.DEFAULT_MEDIA_RECEIVER_APP_ID, autoJoinPolicy: chrome.cast.AutoJoinPolicy.PAGE_SCOPED });
        mir.p = new cast.framework.RemotePlayer(); mir.c = new cast.framework.RemotePlayerController(mir.p); dlog('mirror: ready');
      } catch (e) { mir.c = null; dlog('mirror ' + e); }
    };
    var sc = document.createElement('script'); sc.src = 'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1'; document.head.appendChild(sc);
  }
  function mirUrl(ch) {                                                           // what the television is given
    if (ch.jfId && ch.jfDirect) return jfSpeed().then(function (br) { return jfStream2a(ch.jfId, 'gc' + Math.random().toString(36).slice(2, 12), false, Math.round(br), { a: ch.jfA, s: ch.jfS }); }).then(function (st) { return st.url; });   // the phone can show HEVC; a Chromecast often can't
    var h = hls && hls.url; return Promise.resolve(h && /^https?:/.test(h) ? h : streamUrl);
  }
  function mirKey(ch) { return ch.key + '|' + (ch.jfSub ? ch.jfSub.idx : '') + '|' + (ch.jfA != null ? ch.jfA : ''); }
  function mirLoad() {
    var ch = current, k = mirKey(ch), at = ch.vod || ts ? video.currentTime || 0 : 0, M = chrome.cast.media; if (mir.key && mir.id === ch.key) at = mir.t;
    mir.busy = true; mir.key = k; mir.id = ch.key; mir.ts = ts; mir.t = at; mir.paused = false; mir.seen = false; mir.hold = Date.now();
    mirUrl(ch).then(function (u) {
      var m3 = isM3U8(u) || !ch.radio, info = new M.MediaInfo(u, m3 ? 'application/x-mpegURL' : 'audio/mpeg'), rq;
      info.streamType = ch.vod || ts ? M.StreamType.BUFFERED : M.StreamType.LIVE;
      info.metadata = new M.GenericMediaMetadata(); info.metadata.title = ch.name || ''; if (ch.logo && /^https:/.test(ch.logo)) info.metadata.images = [{ url: ch.logo }];
      rq = new M.LoadRequest(info); rq.autoplay = true; if (at > 1) rq.currentTime = at;
      if (ch.jfSub && ch.jfSub.url) {
        var t = new M.Track(1, M.TrackType.TEXT); t.trackContentId = ch.jfSub.url; t.trackContentType = 'text/vtt'; t.subtype = M.TextTrackType.SUBTITLES; t.name = 'כתוביות'; t.language = 'he';
        info.tracks = [t]; rq.activeTrackIds = [1];
      }
      return cast.framework.CastContext.getInstance().getCurrentSession().loadMedia(rq);
    }).then(function () { mir.busy = false; dlog('mirror: playing there'); }, function (e) {
      mir.busy = false; dlog('mirror: ' + (e && e.message || e)); if (!mir.g || mir.key !== k) return;
      toast('הטלוויזיה לא הצליחה לפתוח את זה'); try { cast.framework.CastContext.getInstance().endCurrentSession(true); } catch (x) {}
    });
  }
  function mirQuiet() { if (!video.muted) setMuted(true); if (video.readyState >= 2 && !video.paused && stage.classList.contains('playing')) { video.pause(); if (hls) try { hls.stopLoad(); } catch (e) {} } if (activeAudio && !activeAudio.paused) activeAudio.pause(); }
  function mirBack() {                                                            // the television was let go: go on here, from the same moment
    var ch = current, t = mir.t, had = mir.key; mir.key = ''; mir.g = false; setMuted(false); if (!ch || !had || mir.id !== ch.key) return;
    dlog('mirror: back to the phone at ' + Math.round(t));
    if (!ch.vod && !ts) { play(ch, currentList, mode === 'browse'); return; }
    if (hls) try { hls.startLoad(); } catch (e) {}
    if (t > 1) video.currentTime = t; var q = video.play(); if (q && q.catch) q.catch(function () {});
  }
  function mirTick() {
    var ok = !!(isIOS ? video.webkitShowPlaybackTargetPicker : mir.c || window.AndroidApp), ch = current; document.documentElement.classList.toggle('mir-ok', ok);
    if (ch) mirLoadApi();
    if (isIOS) mirIos();
    else if (mir.p) {
      var on = !!mir.p.isConnected;
      if (!on && mir.g) mirBack();
      mir.g = on;
      if (on && !ch) { if (mir.key) { mir.key = ''; try { mir.c.stop(); } catch (e) {} } }
      else if (on) {
        if (!mir.busy && (mir.key !== mirKey(ch) || mir.ts !== ts) && (!(ch.vod || ts) || video.readyState >= 2)) mirLoad();
        mirQuiet();
        if (mir.key && !mir.busy && mir.p.isMediaLoaded) {
          mir.seen = true; mir.paused = !!mir.p.isPaused; if (Date.now() - (mir.hold || 0) > 1500 && mir.p.currentTime > 0) mir.t = mir.p.currentTime;
        } else if (mir.seen && !mir.busy && ch.vod && mir.t > (video.duration || 1e9) - 15) { mir.seen = false; mir.key = 'end'; video.dispatchEvent(new Event('ended')); }
      }
    }
    var now = mirOn(), show = now && ch && mode === 'player', el = $('mir-on'); document.body.classList.toggle('mirrored', now); el.classList.toggle('hidden', !show);
    if (now !== mir.was) { mir.was = now; dlog('mirror: ' + (now ? 'on' : 'off') + (ch ? ', state ' + video.readyState : '')); }
    if (show) { var dv = ''; try { dv = cast.framework.CastContext.getInstance().getCurrentSession().getCastDevice().friendlyName; } catch (e) {} $('mir-name').textContent = 'מוצג בטלוויזיה' + (dv ? ' · ' + dv : ''); }
  }
  $('mir-stop').addEventListener('click', function (e) { e.stopPropagation(); mirStop(); });
  if (isIOS) $('mir-how').textContent = 'ברשימה שתיפתח בוחרים iPhone';
  if (isTouch) { setInterval(mirTick, 500); video.addEventListener('webkitcurrentplaybacktargetiswirelesschanged', mirTick); }

  // ---------- "play it on the television": the phone tells Hila TV on a television to open the film itself ----------
  // Jellyfin's own remote control: a television that is signed in keeps a line open to the server and is listed there; the phone,
  // signed in as the same user, asks the server for the list and sends the film and the moment. Nothing is converted, and the
  // television plays it the way it always does. Nothing here runs on a television that isn't signed in to a server.
  var tvS = { ws: null, t: null, wait: 10000, ka: null, tried: 0 };
  function tvListen() {
    clearTimeout(tvS.t);
    if (isTouch || !jf || document.hidden || tvS.ws || !window.WebSocket) return;
    var ws, key = jf.t; try { ws = new WebSocket(jf.s.replace(/^http/, 'ws') + '/socket?api_key=' + encodeURIComponent(jf.t) + '&ApiKey=' + encodeURIComponent(jf.t) + '&deviceId=' + encodeURIComponent(jfDev)); } catch (e) { dlog('tv line ' + e); return; }
    tvS.ws = ws;
    ws.onopen = function () {
      tvS.wait = 10000; dlog('tv line: open');
      jfReq('POST', '/Sessions/Capabilities/Full', { PlayableMediaTypes: ['Video'], SupportedCommands: [], SupportsMediaControl: true, SupportsPersistentIdentifier: true }).catch(function () {});
      tvS.ka = setInterval(function () { if (!jf || jf.t !== key) { ws.close(); return; } try { ws.send('{"MessageType":"KeepAlive"}'); } catch (e) {} }, 30000);
    };
    ws.onmessage = function (e) {
      var m, d; try { m = JSON.parse(e.data); } catch (x) { return; } d = m.Data || {};
      if (m.MessageType === 'Play' && d.ItemIds && d.ItemIds.length && (!d.PlayCommand || d.PlayCommand === 'PlayNow')) tvPlay(d.ItemIds[d.StartIndex || 0] || d.ItemIds[0], (d.StartPositionTicks || 0) / 1e7);
      else if (m.MessageType === 'Playstate' && current && current.jfId && mode === 'player') {
        if (d.Command === 'Stop') exitVodPlayer();
        else if (d.Command === 'PlayPause' || (d.Command === 'Pause' && !video.paused) || (d.Command === 'Unpause' && video.paused)) togglePause();
      }
    };
    ws.onclose = ws.onerror = function () {
      if (tvS.ws !== ws) return; tvS.ws = null; clearInterval(tvS.ka); try { ws.close(); } catch (e) {}
      if (!tvS.tried++) dlog('tv line: closed'); tvS.t = setTimeout(tvListen, tvS.wait); tvS.wait = Math.min(tvS.wait * 2, 300000);
    };
  }
  function tvPlay(id, at, n) {
    if (vodBusy) { if ((n || 0) < 40) setTimeout(function () { tvPlay(id, at, (n || 0) + 1); }, 500); return; }
    dlog('from the phone: a film at ' + Math.round(at));
    jfReq('GET', '/Users/' + jf.u + '/Items/' + id).then(function (x) {
      if (editing) setEditing(false);
      for (var i = 0; i < 9 && (repOn || remNow || coverWait || vodAsk || (mode !== 'browse' && mode !== 'vod')); i++) window.tvBack();      // out of whatever is open
      var it = jfItem(x); toast('📱 מהטלפון: ' + (it.jf.series ? it.jf.series + ' · ' : '') + it.t);
      jfRemAt = at; jfFromMain = mode === 'browse'; jfPlay(it, it.t); jfFromMain = false;
    }).catch(function (e) { dlog('from the phone: ' + (e && (e.status || e.message))); toast('לא הצלחתי לפתוח את הסרט מהטלפון'); });
  }
  if (!isTouch) {
    setTimeout(tvListen, 12000);                                    // after the channels are up
    setInterval(function () { if (jf && !tvS.ws && tvS.wait <= 10000) tvListen(); }, 30000);      // signed in just now
    document.addEventListener('visibilitychange', function () { if (!document.hidden) { setTimeout(tvListen, 3000); return; } var w = tvS.ws; if (w) { tvS.ws = null; clearInterval(tvS.ka); w.close(); } });
  }
  // ---- the phone ----
  var tvPk = null;
  function tvHome(a, b) {                                          // the same home: one address towards the server, or one local network
    var f = function (x) { x = String(x || '').replace(/^\[?::ffff:/i, ''); if (/^[\d.]+:\d+$/.test(x)) x = x.split(':')[0]; return /^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(x) ? x.split('.').slice(0, 3).join('.') : x; };
    return !a || !b || f(a) === f(b);
  }
  function tvPickClose() { tvPk = null; $('tvpick').classList.add('hidden'); $('tvpick').innerHTML = ''; }
  function tvPick() {
    if (!jf || !jfPend) return;
    var on = current && current.jfId === jfPend.id && mode === 'player';
    tvPk = { id: jfPend.id, name: jfPend.name, at: on && video.currentTime > 1 ? video.currentTime : jfPend.at || 0, list: null }; tvPickPaint(); tvFind(tvPk, 0);
  }
  function tvFind(me, n) {
    var again = function () { if (n < 40) setTimeout(function () { if (tvPk === me && !me.sent) tvFind(me, n + 1); }, 3000); };      // one that is being opened right now shows up by itself
    jfReq('GET', '/Sessions?ActiveWithinSeconds=600').then(function (L) {
      if (tvPk !== me || me.sent) return; L = Array.isArray(L) ? L : [];
      var self = L.filter(function (x) { return x.DeviceId === jfDev; })[0], nm = { 'Samsung TV': 'סמסונג', TV: 'טלוויזיה', 'LG TV': 'LG' };
      me.err = false;
      me.list = L.filter(function (x) { return x.Client === 'Hila TV' && x.DeviceId !== jfDev && x.SupportsRemoteControl && (!x.UserId || x.UserId === jf.u); })
        .map(function (x) { return { sid: x.Id, name: nm[x.DeviceName] || x.DeviceName, now: x.NowPlayingItem && x.NowPlayingItem.Name, home: tvHome(self && self.RemoteEndPoint, x.RemoteEndPoint) }; })
        .sort(function (a, b) { return (b.home ? 1 : 0) - (a.home ? 1 : 0); });
      tvPickPaint(); again();
    }).catch(function () { if (tvPk !== me || me.sent) return; if (!me.list) { me.list = []; me.err = true; } tvPickPaint(); again(); });
  }
  function tvPickPaint() {
    var m = tvPk, el = $('tvpick'), L = m.list, mirror = document.documentElement.classList.contains('mir-ok') && current && current.jfId && mode === 'player' && !jfL.on;
    var h = '<div class="tp-box"><div class="tp-k">לנגן בטלוויזיה</div><div class="tp-t">' + esc(m.name || '') + '</div>';
    if (m.sent) h += '<div class="tp-s">' + esc(m.sent) + '</div>';
    else {
      if (!L) h += '<div class="tp-s">מחפש טלוויזיות…</div>';
      else if (!L.length) h += '<div class="tp-s">' + (m.err ? 'השרת לא ענה, מנסה שוב…' : 'פתחו את Hila TV בטלוויזיה, מחוברת לאותו משתמש ב-VOD. היא תופיע כאן לבד.') + '</div>';
      (L || []).forEach(function (x, i) { h += '<button data-tv="' + i + '">📺 ' + esc(x.name) + (x.home ? '' : '<small>מחוץ לבית</small>') + (x.now ? '<small>מנגנת עכשיו: ' + esc(x.now) + '</small>' : '') + '</button>'; });
      if (mirror) h += '<button data-tv="mir" class="tp-2">שיקוף מהטלפון</button>';
    }
    h += '<button data-tv="x" class="tp-2">ביטול</button></div>';
    if (m.h !== h) { m.h = h; el.innerHTML = h; } el.classList.remove('hidden');
  }
  function tvResume(m) { if (m.was && current && current.jfId === m.id && video.paused) { var q = video.play(); if (q && q.catch) q.catch(function () {}); } }
  function tvSend(x) {
    var m = tvPk; if (current && current.jfId === m.id && mode === 'player' && video.currentTime > 1) m.at = video.currentTime;      // it went on playing behind the list
    m.was = !!(current && current.jfId === m.id && mode === 'player' && !video.paused); m.sent = 'פותח ב' + x.name + '…'; tvPickPaint(); if (m.was && video.readyState >= 3) video.pause();
    dlog('to the television: at ' + Math.round(m.at));
    var bare = function (s) { return String(s || '').replace(/-/g, '').toLowerCase(); };
    var fail = function () { if (tvPk !== m) return; tvPickClose(); toast('הטלוויזיה לא פתחה את הסרט'); tvResume(m); };
    var look = function (n) {
      if (tvPk !== m) return; if (n > 9) { fail(); return; }
      var next = function () { setTimeout(function () { look(n + 1); }, 1500); };
      jfReq('GET', '/Sessions?ActiveWithinSeconds=600').then(function (L) {
        if (tvPk !== m) return; var s = (Array.isArray(L) ? L : []).filter(function (y) { return y.Id === x.sid; })[0];
        if (!s || !s.NowPlayingItem || bare(s.NowPlayingItem.Id) !== bare(m.id)) { next(); return; }
        if (vodBusy) jfDrop = true; if (vodAsk) askClose(); tvPickClose(); jfLoadOff(); if (mode === 'player' && current && current.jfId) exitVodPlayer(); toast('הסרט נפתח ב' + x.name);
      }).catch(next);
    };
    jfReq('POST', '/Sessions/' + x.sid + '/Playing?playCommand=PlayNow&itemIds=' + m.id + '&startPositionTicks=' + Math.floor(m.at * 1e7)).then(function () { setTimeout(function () { look(0); }, 1500); }, fail);
  }
  $('tvpick').addEventListener('click', function (e) {
    e.stopPropagation(); var b = e.target.closest && e.target.closest('[data-tv]'), a = b ? b.getAttribute('data-tv') : e.target.id === 'tvpick' ? 'x' : null, m = tvPk; if (a == null || !m) return;
    if (a === 'x') { tvPickClose(); tvResume(m); }
    else if (a === 'mir') { tvPickClose(); mirGo(); }
    else if (m.list && m.list[+a]) tvSend(m.list[+a]);
  });
  $('jl-tv').addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); tvPick(); });

  // ---------- TV guide (EPG) ----------
  // Israeli channels: schedules come from FreeTV's public guide. The channel list is fetched live and matched
  // to our streams by the stream's own name (.../live/<name>/live.livx), so new channels get a guide on their own.
  var EPG_BASE = 'https://web.freetv.tv/api/products/lives';
  var EPG_FALLBACK = { 'Kan11.il': 3370462, 'Keshet12.il': 3340020, 'Channel13.il': 3328044, 'Now14.il': 3457869,
    'Channel9.il': 3359448, 'i24NEWSHebrew.il': 4821192, 'KanEducational.il': 3370497, 'Makan33.il': 3371021,
    'KnessetChannel.il': 3362990, 'Channel24.il': 3355712, 'One.il': 3502701, 'One2.il': 3502702 };
  var epg = {};            // liveId -> [{t,s,e,d,i}] sorted by start
  var epgOf = {};          // channel key -> liveId
  var epgLoaded = 0;
  function streamSlug(u) { var m = /\/live\/([a-z0-9_]+?)(?:_hevc)?\/live\.livx/i.exec(u || ''); return m ? m[1].toLowerCase() : null; }
  function isoMin(d) { return new Date(d).toISOString().slice(0, 16) + '+0000'; }
  function epgGet(url, cb) {
    var x = new XMLHttpRequest();
    x.open('GET', url, true); x.timeout = 15000;
    x.onload = function () { var j = null; try { j = JSON.parse(x.responseText); } catch (e) {} cb(x.status === 200 ? j : null); };
    x.onerror = x.ontimeout = function () { cb(null); };
    x.send();
  }
  // FreeTV channels the public playlist doesn't list yet — above all the special channels FreeTV opens now and then
  // for live concerts, plays and festivals — are added straight from FreeTV's own channel list (same open streams)
  var FTV_STREAM = 'https://r.il.cdn-redge.media/livehls/oil/freetv/live/';
  var FTV_CAT = { 'מוסיקלי': 'music', 'ילדים': 'kids', 'טבע': 'documentary', 'פעולה': 'movies', 'קומדיה': 'entertainment',
    'דרמה': 'entertainment', 'מתח': 'movies', 'טלנובלה': 'entertainment',
    'חדשות': 'news', news: 'news', sport: 'sports', sports: 'sports', 'ספורט': 'sports', kids: 'kids', music: 'music', nature: 'documentary',
    movies: 'movies', series: 'entertainment', entertainment: 'entertainment', lifestyle: 'lifestyle', food: 'lifestyle', religion: 'religious' };
  var FTV_SAME = { 'baby': 81, 'sport 5 4k': 60, 'חינוכית': 80, 'מכאן': 33, 'ערוץ 9': 9, 'ערוץ 13': 13, 'ערוץ 11': 11, 'ערוץ 12': 12, 'ערוץ 14': 14, 'i24 עברית': 15, 'ערוץ הכנסת': 99 };
  function addFreeTvExtras(lives) {
    if (isRadio() || settings.country !== 'IL' || !lives || !lives.length || !all.length) return;
    var known = {}, have = {};
    all.forEach(function (ch) { have[ch.key] = 1; ch.sources.forEach(function (u) { var k = streamSlug(u); if (k) known[k] = 1; }); });
    var extra = [];
    lives.forEach(function (l) {
      if (!l.t || l.radio || /כבדי שמיעה/.test(l.t)) return;
      var sl = l.slides && l.slides['16x9'] && l.slides['16x9'][0] && l.slides['16x9'][0].url, slug = streamSlug(sl);
      if (!slug || known[slug] || have['ftv.' + l.id]) return;
      var recent = l.created && Date.now() - Date.parse(l.created) < 60 * 864e5;
      var special = recent || /הופע|מופע|הצג|פסטיבל|קונצרט|אירוע|לייב|live|מיוחד|show/i.test(l.t);
      extra.push({ key: 'ftv.' + l.id, name: l.t.replace(/\s+/g, ' ').trim(), logo: l.logo ? (l.logo.indexOf('//') === 0 ? 'https:' + l.logo : l.logo) : '',
        cats: [], sources: [FTV_STREAM + slug + '/live.livx/playlist.m3u8'], quality: '', flags: [],
        group: special ? 'special' : (FTV_CAT[l.cat] || undefined) });
      known[slug] = 1;
    });
    var byNum = {}; all.forEach(function (c) { var y = yesNum(c); if (y && !byNum[y]) byNum[y] = c; });
    var backups = 0;
    extra = extra.filter(function (c) {
      if (!keepIL(c)) return false;
      var y = FTV_SAME[c.name.toLowerCase()], same = y && byNum[y];
      if (!same) return true;
      // the same channel is already in the list: FreeTV's stream goes FIRST (1080p, watching back, and it carries the programme
      // when the channel's own web stream shows a "not available online" slate — seen on Reshet 13), the original stays as backup
      if (same.sources.indexOf(c.sources[0]) < 0) {
        same.sources.unshift(c.sources[0]); backups++;
        if (goodSrc[same.key] && goodSrc[same.key] !== c.sources[0]) { delete goodSrc[same.key]; save('tv.goodSrc', goodSrc); }
      }
      return false;
    });
    if (!extra.length) { if (backups && mode === 'browse') refreshCards(); return; }
    all = applyOrder(all.concat(extra));
    if (mode === 'browse') { buildRows(); rendered = {}; renderRows(); focus.r = Math.min(focus.r, rows.length - 1); applyFocus(); }
  }
  function epgMatch(lives) {
    var bySlug = {};
    (lives || []).forEach(function (l) {
      var sl = l.slides && l.slides['16x9'] && l.slides['16x9'][0] && l.slides['16x9'][0].url;
      var k = streamSlug(sl); if (k && !bySlug[k]) bySlug[k] = l.id;
    });
    epgOf = {};
    all.forEach(function (ch) {
      for (var i = 0; i < ch.sources.length; i++) { var k = streamSlug(ch.sources[i]); if (k && bySlug[k]) { epgOf[ch.key] = bySlug[k]; return; } }
      if (EPG_FALLBACK[ch.key]) epgOf[ch.key] = EPG_FALLBACK[ch.key];
    });
  }
  function loadEpg(force) {
    if (isRadio()) { loadRadioEpg(force); return; }
    if (settings.country !== 'IL' || !all.length) return;
    if (!force && Date.now() - epgLoaded < 25 * 60 * 1000) return;
    epgLoaded = Date.now();
    var lc = load('tv.epg.lives2', null);
    var withLives = function (lives) {
      addFreeTvExtras(lives);
      epgMatch(lives);
      setFreeTvLogos(lives);
      var ids = []; Object.keys(epgOf).forEach(function (k) { if (ids.indexOf(epgOf[k]) < 0) ids.push(epgOf[k]); });
      var since = isoMin(Date.now() - 12 * 3600e3), till = isoMin(Date.now() + 11 * 3600e3);
      for (var b = 0; b < ids.length; b += 12) (function (batch) {
        epgGet(EPG_BASE + '/programmes?' + batch.map(function (i) { return 'liveId[]=' + i; }).join('&') +
          '&since=' + encodeURIComponent(since) + '&till=' + encodeURIComponent(till) + '&lang=HEB&platform=BROWSER', function (list) {
          if (!list || !list.forEach) return;
          var got = {};
          list.forEach(function (p) {
            var id = p.live && p.live.id; if (!id) return;
            var img = p.images && p.images['16x9'] && p.images['16x9'][0] && p.images['16x9'][0].url;
            (got[id] = got[id] || []).push({ t: p.title || '', s: Date.parse(p.since), e: Date.parse(p.till),
              d: (p.description || p.lead || '').slice(0, 260), i: img ? 'https:' + img : '' });
          });
          Object.keys(got).forEach(function (id) { epg[id] = got[id].sort(function (a, b) { return a.s - b.s; }); });
          epgChanged();
        });
      })(ids.slice(b, b + 12));
    };
    if (lc && Date.now() - lc.at < 6 * 3600e3 && lc.items && lc.items[0] && 't' in lc.items[0]) withLives(lc.items);
    else epgGet(EPG_BASE + '?platform=BROWSER&lang=HEB&maxResults=200', function (j) {
      var items = j && j.items ? j.items.map(function (l) {
        var lg = l.images && ((l.images['1x1'] && l.images['1x1'][0]) || (l.images['16x9'] && l.images['16x9'][0]));
        return { id: l.id, slides: l.slides, t: l.title, logo: lg ? lg.url : '', created: l.createdAt || l.since || '',
          cat: l.mainCategory && (l.mainCategory.name || l.mainCategory.slug) || '', radio: !!l.radio };
      }) : null;
      if (items) save('tv.epg.lives2', { at: Date.now(), items: items });
      withLives(items || (lc && lc.items) || []);
    });
  }
  // radio guide: Kan publishes each station's full-day schedule on its station page (open to apps);
  // other stations don't offer one
  var RADIO_EPG = { kanbet: 'kan-b', kangimel: 'kan-gimel', kan88: 'kan-88', kantarbut: 'kan-tarbut',
    kankolhamusica: 'kan-music', kanmoreshet: 'kan-moreshet', kanreka: 'kan-reka' };
  var radioEpgAt = 0, radioEpgBusy = false;
  function parseKanSchedule(html) {
    var re = /liveSchedule\.push\((\{"ChannelId"[\s\S]*?\})\);\s*\n/g, m, out = [];
    while ((m = re.exec(html))) {
      var o; try { o = JSON.parse(m[1]); } catch (e) { continue; }
      (o.SchedulelItems || []).forEach(function (it) {
        var s = Date.parse(it.StartingTime), e = Date.parse(it.EndingTime); if (!(s < e)) return;
        var t = it.ProgramName || it.EpisodeName || it.Description || (e - s <= 6 * 60000 ? 'מבזק חדשות' : ''); if (!t) return;
        var d = it.Description && it.Description !== t ? it.Description : (it.EpisodeName && it.EpisodeName !== t ? it.EpisodeName : '');
        var p = { t: t, s: s, e: e, d: (d || '').slice(0, 260), i: it.CoverImage ? encodeURI('https://www.kan.org.il' + it.CoverImage) : '', u: it.ItemUrl || '' };
        applyInfo(p); out.push(p);
      });
      break;   // the first block on a station page is that station
    }
    return out.sort(function (a, b) { return a.s - b.s; });
  }
  // Kan's programme pages name the presenter and the regular hours (there is no longer description)
  var progInfo = load('tv.rinfo', {}), infoQueue = [], infoBusy = false;
  function infoText(x) {
    if (!x) return '';
    // times are wrapped in a left-to-right isolate so "12:00–14:00" is not flipped inside Hebrew text
    var w = x.w ? x.w.replace(/(\d{1,2}:\d{2}\s*[–-]\s*\d{1,2}:\d{2})/, '\u2066$1\u2069') : '';
    var meta = [x.h ? 'מגיש/ה: ' + x.h : '', w ? 'משודרת ' + w : ''].filter(Boolean).join(' · ');
    return [x.a || '', meta].filter(Boolean).join(' — ');
  }
  function applyInfo(p) { var x = p && p.u && progInfo[p.u]; if (x && !p.d) p.d = infoText(x); }
  function wantInfo(p) {
    if (!p || !p.u || p.d) return;
    var x = progInfo[p.u];
    if (x && Date.now() - x.at < 14 * 864e5) { applyInfo(p); return; }
    if (infoQueue.indexOf(p.u) < 0) infoQueue.push(p.u);
    if (!infoBusy) nextInfo();
  }
  function nextInfo() {
    var u = infoQueue.shift(); if (!u) { infoBusy = false; return; }
    infoBusy = true;
    fetchText('https://www.kan.org.il' + u, 15000).then(function (html) {
      var hrs = (/class="program-hours"[^>]*>([^<]*)</.exec(html) || [])[1] || '';
      hrs = hrs.replace(/\s+/g, ' ').trim();
      var m = /^(.*?\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2})\s*(.*)$/.exec(hrs);
      // a paragraph about the programme, where the page has one
      var about = '';
      try {
        var doc = new DOMParser().parseFromString(html, 'text/html');
        Array.prototype.forEach.call(doc.querySelectorAll('script,style,nav,header,footer'), function (e) { e.parentNode.removeChild(e); });
        var els = doc.querySelectorAll('main p, .banner-info p, article p, p');
        for (var i = 0; i < els.length && !about; i++) {
          var tx = els[i].textContent.replace(/\s+/g, ' ').trim();
          if (tx.length > 70 && !/share|שיתוף|Chrome|cookie|עוגיות|כל הזכויות/i.test(tx)) about = tx.slice(0, 240) + (tx.length > 240 ? '…' : '');
        }
      } catch (e) {}
      progInfo[u] = { h: m ? m[2] : '', w: m ? m[1].replace(/\s*-\s*/, '–') : '', a: about, at: Date.now() };
      save('tv.rinfo', progInfo);
      Object.keys(epg).forEach(function (id) { if (id.indexOf('radio:') === 0) epg[id].forEach(applyInfo); });
      epgChanged();
    }).catch(function () {}).then(function () { setTimeout(nextInfo, 200); });
  }
  function wantNowNextInfo(ch) { var nn = nowNext(ch); if (nn) { wantInfo(nn.now); wantInfo(nn.next); } }
  function loadRadioEpg(force) {
    if (!isRadio() || settings.country !== 'IL' || !all.length || radioEpgBusy) return;
    if (!force && Date.now() - radioEpgAt < 30 * 60 * 1000) return;
    radioEpgAt = Date.now();
    var todo = [];
    all.forEach(function (ch) {
      var k = ch.key.replace(/^r\./, ''), slug = RADIO_EPG[k]; if (!slug) return;
      var id = 'radio:' + slug; epgOf[ch.key] = id;
      var c = load('tv.repg2.' + slug, null);
      if (c && c.items) epg[id] = c.items;
      var last = c && c.items && c.items.length ? c.items[c.items.length - 1].e : 0;
      if (!c || Date.now() - c.at > 3 * 3600e3 || last < Date.now() + 2 * 3600e3) todo.push(slug);
    });
    epgChanged();
    radioEpgBusy = true;
    (function next() {   // one page at a time: the pages are big, keep the TV responsive
      var slug = todo.shift(); if (!slug) { radioEpgBusy = false; return; }
      fetchText('https://www.kan.org.il/content/kan/' + slug + '/', 20000).then(function (html) {
        var items = parseKanSchedule(html);
        if (items.length) {
          epg['radio:' + slug] = items; save('tv.repg2.' + slug, { at: Date.now(), items: items }); epgChanged();
          all.forEach(function (ch) { if (epgOf[ch.key] === 'radio:' + slug) wantNowNextInfo(ch); });
        }
      }).catch(function () {}).then(function () { setTimeout(next, 300); });
    })();
  }
  // now / next for a channel
  function nowNext(ch) {
    if (!ch) return null;
    var list = epg[epgOf[ch.key]]; if (!list) return null;
    var t = Date.now(), now = null, next = null;
    for (var i = 0; i < list.length; i++) {
      if (list[i].s <= t && list[i].e > t) { now = list[i]; next = list[i + 1] || null; break; }
      if (list[i].s > t) { next = list[i]; break; }
    }
    return now || next ? { now: now, next: next } : null;
  }
  function rng(p) { return '<bdi dir="ltr">' + hhmm(p.s) + '–' + hhmm(p.e) + '</bdi>'; }
  function hhmm(ms) { var d = new Date(ms); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
  function pct(p) { return p ? Math.max(0, Math.min(100, (Date.now() - p.s) / (p.e - p.s) * 100)) : 0; }
  var epgUiT;
  function epgChanged() {
    clearTimeout(epgUiT);
    epgUiT = setTimeout(function () {
      if (mode === 'browse') {
        var hadSp = rows.some(function (r) { return r.sport; }), fk = focusedChannel() && focusedChannel().key, ft = rows[focus.r] && rows[focus.r].title;
        if (!editing && !hadSp && !isRadio() && sportRow()) {
          buildRows(); rendered = {}; renderRows();
          for (var ri = 0; ri < rows.length; ri++) if (rows[ri].title === ft) { focus.r = ri; for (var ci = 0; ci < rows[ri].items.length; ci++) if (rows[ri].items[ci].key === fk) focus.c = ci; }
          applyFocus();
        }
        refreshCards();
      }
      if (mode === 'player') showOSD(pending || current, true);
      renderRadioNow();
      if (mode === 'guide') renderGuide();
    }, 300);
  }
  setInterval(function () { loadEpg(false); if (mode === 'browse') refreshCards(); if (mode === 'guide') renderGuide(); renderRadioNow(); }, 60 * 1000);

  // ---------- full guide screen ----------
  var GUIDE_SPAN = isTouch && (window.innerWidth || 800) < 700 ? 90 : 180;   // minutes visible
  var gStart = 0, gRow = 0, gTime = 0, gSel = null, gChannels = [];
  function guideChannels() { return all.filter(function (ch) { return epg[epgOf[ch.key]]; }); }
  function openGuide() {
    gChannels = guideChannels();
    if (!gChannels.length) { toast(settings.country === 'IL' ? 'המדריך עדיין נטען…' : 'אין מדריך שידורים למדינה הזו'); loadEpg(true); return; }
    mode = 'guide'; clearTimeout(previewT);
    var t = Date.now(); gStart = t - (t % (30 * 60000)); gTime = t;
    var cur = current || focusedChannel(); gRow = Math.max(0, gChannels.indexOf(cur));
    $('guide').classList.remove('hidden');
    renderGuide.scrolled = 0;
    renderGuide();
  }
  function closeGuide() { mode = 'browse'; $('guide').classList.add('hidden'); applyFocus(); }
  function progAt(list, t) {
    if (!list) return null;
    for (var i = 0; i < list.length; i++) if (list[i].s <= t && list[i].e > t) return list[i];
    for (var j = 0; j < list.length; j++) if (list[j].s > t) return list[j];
    return null;
  }
  var G_ROWS = 8, G_W = 1520, G_CH = 280;  // rows shown, timeline width (px), channel column width
  var gNow = document.createElement('div'); gNow.id = 'g-nowline';
  function chHue(ch) { return hue(ch.name); }
  function renderGuide() {
    if (mode !== 'guide') return;
    var chW = isTouch ? 110 : G_CH;
    var lineW = isTouch ? Math.max(300, (window.innerWidth || 800) - chW - 24) : G_W;
    var ppm = lineW / GUIDE_SPAN, end = gStart + GUIDE_SPAN * 60000, nowT = Date.now();
    var rowsShown = isTouch ? gChannels.length : G_ROWS;
    var first = isTouch ? 0 : Math.max(0, Math.min(gRow - 3, gChannels.length - G_ROWS));
    var head = '';
    for (var m = 0; m < GUIDE_SPAN; m += 30) head += '<span class="g-tick" style="right:' + (m * ppm) + 'px">' + hhmm(gStart + m * 60000) + '</span>';
    var body = '';
    gSel = null;
    for (var r = first; r < Math.min(gChannels.length, first + rowsShown); r++) {
      var ch = gChannels[r], list = epg[epgOf[ch.key]] || [], blocks = '', h = chHue(ch);
      var sel = r === gRow ? progAt(list, Math.max(gTime, gStart)) : null;
      if (r === gRow) gSel = { ch: ch, p: sel };
      for (var q = 0; q < list.length; q++) {
        var p = list[q];
        if (p.e <= gStart || p.s >= end) continue;
        var a = Math.max(p.s, gStart), b2 = Math.min(p.e, end);
        var right = (a - gStart) / 60000 * ppm, width = Math.max(4, (b2 - a) / 60000 * ppm - 6);
        var live = p.s <= nowT && p.e > nowT;
        var cls = 'g-prog' + (p === sel ? ' sel' : '') + (live ? ' live' : '') + (p.e <= nowT ? ' past' : '');
        var bg = p === sel ? '' : ' background:hsl(' + h + ',' + (live ? '42%,30%' : '35%,19%') + ')';
        blocks += '<div class="' + cls + '" style="right:' + right + 'px;width:' + width + 'px;' + bg + '">' +
          (live ? '<small>' + esc(ch.name) + (qualityOf(ch) ? ' <u>' + qualityOf(ch) + '</u>' : '') + ' · ' + hhmm(p.s) + '</small>' : '<small>' + hhmm(p.s) + '</small>') +
          '<b>' + esc(p.t) + '</b></div>';
      }
      var tile = ch.logo ? '<img src="' + esc(ch.logo) + '" onerror="this.outerHTML=\'<i>' + esc(monoOf(ch)) + '</i>\'">' : '<i>' + esc(monoOf(ch)) + '</i>';
      body += '<div class="g-row' + (r === gRow ? ' on' : '') + '" data-r="' + r + '"><div class="g-ch" style="width:' + chW + 'px">' +
        '<div class="g-tile" style="background:hsl(' + h + ',55%,' + (r === gRow ? '46%' : '30%') + ')">' + tile + '</div>' +
        '<div class="g-chtext"><span class="g-num">' + ch.num + '</span><span class="g-name">' + esc(ch.name) + '</span></div></div>' +
        '<div class="g-line" style="width:' + lineW + 'px">' + blocks + '</div></div>';
    }
    var nowX = (nowT - gStart) / 60000 * ppm;
    $('g-head').style.width = lineW + 'px';
    $('g-head').innerHTML = head;
    $('g-hcol').style.width = chW + 'px';
    var gb = $('g-body'); gb.innerHTML = body; gb.appendChild(gNow);
    if (nowX >= 0 && nowX <= lineW) { gNow.style.display = ''; gNow.style.right = (nowX + chW) + 'px'; } else gNow.style.display = 'none';
    var dl = '';
    try { dl = new Date(gStart).toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long' }); } catch (e) {}
    $('g-date').textContent = (new Date(gStart).toDateString() === new Date().toDateString() ? 'היום · ' : '') + dl;
    // top panel: the selected programme
    var p2 = gSel && gSel.p, d = $('g-detail');
    wantInfo(p2);
    if (!p2) { d.innerHTML = '<div class="g-dtext"><div class="g-dtitle">' + esc(gSel ? gSel.ch.name : '') + '</div></div>'; return; }
    var isLive = p2.s <= nowT && p2.e > nowT, ch2 = gSel.ch;
    var pic = p2.i ? '<img src="' + esc(p2.i) + '" onerror="this.style.display=\'none\'">' : (ch2.logo ? '<img class="lg" src="' + esc(ch2.logo) + '">' : '');
    d.innerHTML = '<div class="g-pic" style="background:hsl(' + chHue(ch2) + ',45%,22%)">' + pic + (isLive ? '<span class="g-livebadge">LIVE</span>' : '') + '</div>' +
      '<div class="g-dtext"><div class="g-dch">' + esc(ch2.name) + (qualityOf(ch2) ? ' <u>' + qualityOf(ch2) + '</u>' : '') + '</div>' +
      '<div class="g-dtitle">' + esc(p2.t) + '</div><div class="g-dtime">' + rng(p2) + (isLive ? ' · נותרו ' + Math.max(1, Math.round((p2.e - nowT) / 60000)) + ' דק׳' : '') + '</div>' +
      (isLive ? '<div class="g-bar"><i style="width:' + pct(p2) + '%"></i></div>' : '') +
      '<div class="g-ddesc">' + esc(p2.d) + '</div></div>';
    if (isTouch) { var on = gb.querySelector('.g-row.on'); if (on && on.scrollIntoView && !renderGuide.scrolled) { renderGuide.scrolled = 1; on.scrollIntoView({ block: 'center' }); } }
  }
  function guideKey(k) {
    var ch = gChannels[gRow]; if (!ch) return;
    var list = epg[epgOf[ch.key]] || [], cur = progAt(list, Math.max(gTime, gStart));
    if (k === K.UP) gRow = Math.max(0, gRow - 1);
    else if (k === K.DOWN) gRow = Math.min(gChannels.length - 1, gRow + 1);
    else if (k === K.LEFT || k === K.RIGHT) {      // RTL: left = later
      var i = cur ? list.indexOf(cur) : -1, n = list[i + (k === K.LEFT ? 1 : -1)];
      if (n && n.e > Date.now() - 12 * 3600e3) {
        gTime = Math.max(n.s, gStart - 1e9);
        var endT = gStart + GUIDE_SPAN * 60000;
        while (n.s >= endT - 30 * 60000) { gStart += 30 * 60000; endT += 30 * 60000; }
        while (n.e <= gStart + 15 * 60000) gStart -= 30 * 60000;
        if (n.s < gStart) gTime = gStart;
      }
    }
    renderGuide();
  }
  // OK on a programme that already started (up to 12 hours back) plays it from its start where the channel keeps
  // its broadcast; on one that is on now, OK is live and red is "from the start"
  function guideOK(fromStart) {
    var ch = gSel && gSel.ch, p = gSel && gSel.p; if (!ch) return;
    var now = Date.now(), past = p && p.e <= now, started = p && p.s < now;
    if (p && p.s > now + 60e3) { remindToggle(ch, p); return; }
    closeGuide();
    if (p && canCatchup(ch) && p.s > now - CU_MAX + 60000 && (past || (fromStart && started))) {
      enterPlayer(ch, all); playAt(ch, p.s); return;
    }
    if (past) toast(canCatchup(ch) ? 'התוכנית שודרה לפני יותר מ־12 שעות' : 'אין צפייה חוזרת בערוץ הזה – עוברים לשידור חי');
    enterPlayer(ch, all);
  }


  // ---------- concerts & plays: Kan's free archive (unencrypted HLS), browsed and played inside the app ----------
  var KAN = 'https://www.kan.org.il';
  var VOD_FIXED = [
    { t: 'תיאטרון מצולם', d: 'שידורים טלוויזיוניים של הצגות מופת מהתיאטרות הגדולים בישראל', img: '', href: '/content/archive1/projects/p-839450/' },
    { t: 'מופע 40 שנים למחכים למשיח', d: 'שלום חנוך מופע חי', img: '', href: '/content/kan/kan-11/p-955645/' }
  ];
  // every row of the library: [key, title, Kan lobby page (or null = thematic, filled by matching titles), title filter]
  // whole Hebrew words only (with ה/ו/ב/ל/מ/ש/כ before them): "לילות" must not be found inside "עלילותיהם"
  function heb(w) { return new RegExp('(?:^|[^א-ת])[הובלמשכ]{0,2}(?:' + w + ')(?:ים|ות|ן)?(?![א-ת])'); }
  // the rows of the library, by what a programme is. Kan's own section headings come first, then its address and name
  var VOD_ROWS = [
    ['music', '🎵 מוזיקה והופעות'], ['comedy', '😂 קומדיה וסאטירה'], ['drama', '🎞 סדרות ודרמה'], ['docu', '🎬 דוקו ותרבות'],
    ['kids', '🧸 ילדים ונוער'], ['fun', '🎙 בידור, אירוח ושעשועונים'], ['kan11', '🆕 תוכניות כאן 11'], ['abroad', '🌍 סדרות מחו"ל'],
    ['plays', '🎭 הצגות ותיאטרון'], ['euro', '🏆 אירוויזיון ופסטיבלי זמר'], ['news', '📰 אקטואליה ותחקירים'], ['sport', '⚽ ספורט'],
    ['treasury', '📼 אוצרות הארכיון'], ['radio', '📻 רדיו והסכתים']
  ];
  var VOD_PAGES = [['music', '/lobby/archive_music/'], ['box', '/lobby/kan-box/'], ['news', '/lobby/newstv/'], ['series', '/lobby/series/'],
    ['treasury', '/lobby/archive_treasury/'], ['archive', '/lobby/archive/'], ['projects', '/lobby/archive_projects/'], ['sport', '/lobby/kan_sport/']];
  var RX_PLAY = heb('תיאטרו|הצגה|הצגת|הצגות|מחזה|מחזות|מחזמר'), RX_EURO = /אירוויזיון|אירווזיון|eurovision|פסטיבלי? ה?זמר|פסטיבל הפזמון|פסטיבל שירי|ימי הפסטיבלים/i,
    RX_SHOW = heb("הופעה|הופעת|הופעות|מופע|מופעי|קונצרט|ג'אז|ג׳אז|פסטיבל|שירה בציבור|צוותא"),
    RX_COM = heb('קומדיה|קומדיית|קומי|סיטקום|סאטירה|סאטירי|סאטירית|מערכון|מערכוני'), RX_DRA = heb('דרמה|דרמת|מותחן|דרמטית|טלנובלה|מיני סדרה'),
    RX_DOC = heb('דוקומנטרי|דוקומנטרית|דוקו|תיעודי|תיעודית|תיעוד'), RX_KID = heb('ילדים|לילדים|נוער|הילדים');
  // from: the lobby pages it is on; it.sec: the headings it stands under there
  function vodRowOf(it, from) {
    var h = it.href, t = it.t, x = t + ' ' + it.d, sec = it.sec || '';
    if (/kankids/.test(h) || /ילדים|נוער/.test(sec)) return 'kids';
    if (from.sport || /\/sport\//.test(h)) return 'sport';
    if (/podcast/.test(h)) return 'radio';
    if (RX_EURO.test(t) || /eurovision/.test(h)) return 'euro';
    if (RX_PLAY.test(t)) return 'plays';
    if (/קומדי|סאטיר/.test(sec)) return 'comedy';
    if (from.music || /archivemusic/.test(h) || /מוזיק/.test(sec)) return RX_PLAY.test(x) ? 'plays' : 'music';
    if (/חו"ל|חו״ל/.test(sec)) return 'abroad';
    if (/דרמה/.test(sec)) return 'drama';
    if (/דוקו|תרבות/.test(sec)) return 'docu';
    if (/בידור|אירוח|מפעילים את המוח/.test(sec)) return 'fun';
    if (from.news || /news-series|kan-actual/.test(h)) return 'news';
    if (RX_SHOW.test(t)) return 'music';
    if (from.series || from.box) {
      if (RX_COM.test(x)) return 'comedy';
      if (RX_DRA.test(x)) return 'drama';
      if (RX_DOC.test(x)) return 'docu';
      if (RX_KID.test(x)) return 'kids';
      return from.series ? 'drama' : 'kan11';
    }
    return 'treasury';
  }
  var vodGen = 0, vodRows = [], vodBase = [], vodR = 0, vodC = 0, vodLevel = 0, vodProg = null, vodEps = [], vodE = 0, vodBusy = false, vodFrom = null, vodQ = '';
  function cleanTitle(s) {
    s = (s || '').replace(/Poster Image (Small|Big)[^|]*?\d+\s*[xX]\s*\d+\s*(\(\d+\))?/g, '').replace(/\d*\s*Cover Image\s*\d+\s*[xX]\s*\d+\s*(\(\d+\))?/gi, '')
      .replace(/פוסטר קטן/g, '').replace(/\.?\s*כאן ארכיון\s*\|?/g, '').replace(/^\s*\|\s*|\s*\|\s*$/g, '').replace(/\s+/g, ' ').trim();
    if (/^(-|לוגו|\d+|\d*\s*pic)$/i.test(s) || /\.(jpe?g|png|webp)$/i.test(s) || s.length < 2) return '';
    return s;
  }
  function kanUrl(h) { return !h ? '' : h.indexOf('//') === 0 ? 'https:' + h : h[0] === '/' ? KAN + h : h; }
  function parseHtml(h) { return new DOMParser().parseFromString(h, 'text/html'); }
  function lobbyItems(html) {
    var d = parseHtml(html), m = {}, out = [];
    var as = d.querySelectorAll('h2, a[href*="/content/"]'), sec = '';
    for (var i = 0; i < as.length; i++) {
      if (as[i].tagName === 'H2') { sec = as[i].textContent.replace(/\s+/g, ' ').trim(); continue; }        // Kan's own heading above this row
      var a = as[i], href = a.getAttribute('href').replace(KAN, ''), img = a.querySelector('img');
      var e = m[href]; if (!e) { e = m[href] = { href: href, t: '', d: '', img: '', sec: '' }; out.push(e); }
      if (sec && e.sec.indexOf(sec) < 0) e.sec += ' ' + sec;
      if (img && !e.img) { e.img = kanUrl(img.getAttribute('src') || img.getAttribute('data-src') || ''); e.t = cleanTitle(img.getAttribute('alt')); }
      var h3 = a.querySelector('h3, h4, .title'), tx = (h3 || a).textContent.replace(/\s+/g, ' ').trim();
      if (/^לצפייה/.test(tx)) tx = '';
      if (tx && !e.d) e.d = tx;
      if (h3 && tx.length <= 40 && /\d|פסטיבל|אירוויזיון|אירווזיון|קדם/.test(tx) && !e.short) e.short = tx;   // "פסטיבל הזמר והפזמון 78'" beats a photo caption
    }
    return out.filter(function (e) {
      if (!e.img) return false;
      if (e.short) { if (e.t && e.t !== e.short) e.d = e.t + ' — ' + e.d; e.t = e.short; delete e.short; }   // keep the caption (artist) searchable
      if (!e.t) e.t = e.d.slice(0, 60);
      return !!e.t;
    });
  }
  // the library: Kan's lobby pages, fetched together, sorted into rows; kept for 12 hours
  function loadVodCatalog(onPart) {
    var c = load('tv.vod.cat6', null);
    if (c && c.rows && Date.now() - c.at < (c.full ? 12 : 1) * 3600e3) return Promise.resolve(c.rows);
    var got = {};
    var pages = VOD_PAGES;
    function build() {
      var seen = {}, list = [], rowsOut = VOD_ROWS.map(function (r) { return { k: r[0], title: r[1], items: [] }; });
      var byKey = {}; rowsOut.forEach(function (r) { byKey[r.k] = r; });
      [['music', VOD_FIXED]].concat(pages.map(function (r) { return [r[0], got[r[0]] || []]; })).forEach(function (sl) {
        sl[1].forEach(function (it) {
          var e = seen[it.href]; if (!e) { e = seen[it.href] = { it: it, from: {}, sec: '' }; list.push(e); }
          e.from[sl[0]] = 1;
          if (sl[0] === 'series' || sl[0] === 'box' || sl[0] === 'archive') e.sec += ' ' + (it.sec || '');       // the other pages have rows without a heading
          if ((it.d || '').length > (e.it.d || '').length) e.it.d = it.d;
        });
      });
      list.forEach(function (e) {
        var o = Object.assign({}, e.it, { sec: e.sec }), k = vodRowOf(o, e.from); delete o.sec;
        byKey[k].items.push(o);
      });
      return rowsOut.filter(function (r) { return r.items.length; });
    }
    var gen = ++vodGen;
    return Promise.all(pages.map(function (r) {
      return fetchText(KAN + r[1], 30000).then(function (h) {
        if (gen !== vodGen) return;                       // left the library: drop it, don't spend the TV's time on it
        got[r[0]] = lobbyItems(h); if (onPart) onPart(build());
      }).catch(function () {});
    })).then(function () {
      var rowsOut = build();
      var n = Object.keys(got).length;
      if (gen === vodGen && n) save('tv.vod.cat6', { at: Date.now(), full: n === pages.length, rows: rowsOut });   // a part missing: try again within the hour
      return rowsOut;
    });
  }
  function vodComplete() { var c = load('tv.vod.cat6', null); return !!(c && c.rows); }
  var vodSrc = 'kan', vodTop = 0;
  function openVod(src) {
    src = src || vodSrc;
    if (src !== vodSrc) { vodSrc = src; vodGen++; vodBase = []; vodRows = []; vodQ = ''; vodR = 0; vodC = 0; $('vod-q').value = ''; }
    clearTimeout(previewT);
    mode = 'vod'; vodLevel = 0; vodTop = 0;
    $('vod').classList.toggle('jf', src === 'jf'); $('vod').classList.toggle('gigs', src === 'gigs');
$('vod-title').innerHTML = icTitle(src === 'jf' ? '🎞 VOD' + (jf && jf.sn ? ' · ' + jf.sn : '') : src === 'all' ? '🔎 חיפוש' : src === 'gigs' ? '🎸 הופעות' : '🎭 ספריית כאן');
    $('vod-q').placeholder = src === 'jf' ? 'חיפוש: סרט, סדרה, פרק…' : 'חיפוש: אמן, הצגה, תוכנית…';
    $('vod-foot').textContent = src === 'jf' ? 'מהשרת שלך · OK צפייה · ▲ חיפוש והגדרות · חזור יציאה' : 'מהארכיון והספרייה החינמיים של כאן · OK צפייה · ▲ חיפוש · חזור יציאה';
    vodShow(true); $('vod-eps').classList.add('hidden');
    if (src === 'jf') { jfOpen(); return; }
    if (src === 'gigs') { gigsOpen(); return; }
    if (src === 'all') { $('vod-q').placeholder = 'ערוץ, תוכנית, סרט, שחקן…'; $('vod-foot').textContent = 'מחפש יחד בערוצים, בלוח השידורים, בסרטים ובספריית כאן · OK צפייה או תזכורת · חזור יציאה'; if (!kanIdx) loadKanIndex(function () {}); if (vodQ) renderVod(); else { vodRows = []; vodR = -1; micF = false; renderVod(); $('vod-rows').innerHTML = '<div class="ve-msg">מה מחפשים?</div>'; } return; }
    if (vodBase.length) { renderVod(); return; }
    $('vod-rows').innerHTML = '<div class="ve-msg">טוען את הספרייה של כאן…</div>';
    var show = function (r) {
      if (mode !== 'vod' && mode !== 'player') return;   // closed meanwhile
      vodBase = r; if (!vodQ) vodRows = r;
      if (mode === 'vod' && vodLevel === 0 && r.length) renderVod();
    };
    loadVodCatalog(show).then(function (r) {
      show(r);
      if (!r.length) $('vod-rows').innerHTML = '<div class="ve-msg">לא הצלחתי לטעון את הספרייה של כאן. נסו שוב בעוד רגע.</div>';
    });
  }
  function closeVod() {
    if (vodSrc === 'kan' && !vodComplete()) { vodGen++; vodBase = []; vodRows = []; }   // half-loaded: stop now, load again next time
    mode = 'browse'; vodShow(false); $('vod-q').blur();
    if (vodSrc === 'jf') jfMainRefresh(); else applyFocus(); }
  // search: every programme title and description in the library
  function vodSearch(q) {
    vodQ = q.trim();
    if (vodSrc === 'all') { if (vodQ) searchAll(vodQ); else { vodGen++; vodRows = []; vodR = -1; renderVod(); } return; }
    if (!vodQ) { vodRows = vodBase; }
    else {
      var words = vodQ.toLowerCase().split(/\s+/), hits = [], seen = {};
      vodBase.forEach(function (r) {
        r.items.forEach(function (it) {
          var txt = (it.t + ' ' + it.d).toLowerCase();
          if (!seen[it.href] && words.every(function (w) { return txt.indexOf(w) >= 0; })) { seen[it.href] = 1; hits.push(it); }
        });
      });
      if (vodSrc === 'jf') { jfSearch(vodQ); return; }
      if (vodSrc === 'gigs') { vodRows = [{ k: 'q', title: hits.length ? '🔎 "' + vodQ + '"' : '🔎 לא נמצא "' + vodQ + '"', items: hits }].concat(vodBase); vodR = 0; vodC = 0; renderVod(); return; }
      var epHits = searchEpisodes(words);
      var res = [{ k: 'q', title: hits.length || epHits.length ? '🔎 תוכניות: "' + vodQ + '"' : (kanIdx ? '🔎 לא נמצא "' + vodQ + '" — נסו מילה אחרת' : '🔎 מחפש…'), items: hits }];
      if (epHits.length) res.push({ k: 'qe', title: '🎬 פרקים: "' + vodQ + '"', items: epHits });
      if (!hits.length && epHits.length) res.shift();
      vodRows = res.concat(vodBase);
      if (!kanIdx) loadKanIndex(function () { if (vodQ) vodSearch(vodQ); });
    }
    vodR = vodQ ? 0 : vodR; vodC = 0;
    renderVod();
  }
  // episode titles: a daily-built index (kan-index.json next to the app), downloaded only when searching
  var kanIdx = null, kanIdxBusy = false;
  function loadKanIndex(done) {
    if (kanIdx || kanIdxBusy) return; kanIdxBusy = true;
    fetchText(UPDATE_BASE + 'kan-index.json', 30000).then(function (t) {
      try { kanIdx = JSON.parse(t); } catch (e) { kanIdx = { p: [], e: [] }; }
      kanIdxBusy = false; done();
    }).catch(function () { kanIdxBusy = false; kanIdx = { p: [], e: [] }; done(); });
  }
  function searchEpisodes(words) {
    if (!kanIdx || !kanIdx.e) return [];
    var out = [], P = kanIdx.p;
    for (var i = 0; i < kanIdx.e.length && out.length < 150; i++) {
      var e = kanIdx.e[i], p = P[e[0]] || [], txt = (e[1] + ' ' + (p[0] || '')).toLowerCase();
      if (words.every(function (w) { return txt.indexOf(w) >= 0; })) out.push({ t: e[1], d: p[0] || '', img: p[2] || '', href: e[2][0] === '/' ? e[2] : (p[1] || '') + e[2], ep: 1, pt: p[0] || '' });   // v2: episode path after the programme's
    }
    return out;
  }
  var vodQT = null;
  $('vod-q').addEventListener('input', function () { clearTimeout(vodQT); var v = this.value; vodQT = setTimeout(function () { vodSearch(v); }, 250); });
  // the library takes the whole screen: nothing of the channels screen (clock, strip, cards) peeks out at the side
  var vodSince = 0;
  function vodShow(on) { if (on && !document.body.classList.contains('vod-open')) vodSince = Date.now(); if (!on) trailerStop(); $('vod').classList.toggle('hidden', !on); document.body.classList.toggle('vod-open', !!on); }
  function renderVod() {
    var jfm = vodSrc === 'jf', T = tabsNow();
    var q = $('vod-q'); q.parentNode.classList.toggle('f', vodR < 0 && !(micF && vodSrc === 'all') && vodTop === T.length && !isTouch);
    micPaint();
    $('vod-set').classList.toggle('f', vodR < 0 && vodTop === JF_TABS.length + 1 && jfm && !isTouch);
    $('vod-tabs').innerHTML = T.length ? T.map(function (t, i) {
      if (jfTabsData && t[0] !== T[0][0] && !(jfTabsData[t[0]] || []).length) return '';
      return '<div class="vt-tab' + (t[0] === vodTab ? ' on' : '') + (vodR < 0 && vodTop === i && !isTouch ? ' f' : '') + '" data-tab="' + t[0] + '">' + icTitle(t[1]) + '</div>';
    }).join('') : '';
    var html = '', first = isTouch ? 0 : tabsNow().length ? Math.max(0, vodR) : Math.max(0, Math.min(Math.max(vodR, 0), vodRows.length - 2));
    for (var r = first; r < (isTouch ? vodRows.length : Math.min(vodRows.length, first + 3)); r++) {
      var row = vodRows[r], cards = '';
      // only the cards near the focus are drawn: a row can hold hundreds of programmes
      var c0 = isTouch ? 0 : (r === vodR ? Math.max(0, vodC - 1) : 0), c1 = isTouch ? Math.min(row.items.length, 80) : Math.min(row.items.length, c0 + (row.items[0] && row.items[0].tall ? 11 : 9));
      for (var c = c0; c < c1; c++) {
        var it = row.items[c];
        cards += '<div class="vc' + (it.tall ? ' tall' : '') + (it.logo ? ' lg' : '') + (r === vodR && c === vodC && !isTouch ? ' f' : '') + '" data-r="' + r + '" data-c="' + c + '"><div class="vi"><img loading="lazy" src="' + esc(it.img) + '" alt=""' + (vodSrc !== 'jf' ? ' onload="vcFit(this)"' : '') + ' onerror="this.style.visibility=\'hidden\'">' +
          (it.pct ? '<i class="vpct"><b style="width:' + it.pct + '%"></b></i>' : '') + '</div><div class="vt">' + (it.when ? '<small>' + esc(it.when) + '</small>' : '') + (vodSrc === 'gigs' ? '<b>' + esc(it.t) + '</b>' : esc(it.t)) + '</div></div>';
      }
      html += '<div class="vr"><h3>' + icTitle(row.title) + '</h3><div class="vr-track">' + cards + '</div></div>';
    }
    $('vod-rows').innerHTML = html;
    vodInfo();
  }
  // the library in sections: home (a bit of everything), films, series, kids — each with its own rows
  var JF_TABS = [['home', '🏠 בית'], ['movies', '🎬 סרטים'], ['series', '📺 סדרות'], ['kids', '🧸 ילדים'], ['il', '🇮🇱 ישראלי']];
  var GIG_TABS = [['all', 'הכול'], ['new', 'מה חדש'], ['il', 'ישראלי'], ['world', 'עולמי'], ['aid', 'לייב אייד']];
  var vodTab = 'home', jfTabsData = null;
  function tabsNow() { return vodSrc === 'jf' ? JF_TABS : vodSrc === 'gigs' ? GIG_TABS : []; }
  function jfTabIdx() { var T = tabsNow(); for (var i = 0; i < T.length; i++) if (T[i][0] === vodTab) return i; return 0; }
  function jfTab(t) {
    if (t === vodTab && vodRows.length) return;
    vodTab = t; vodR = Math.min(vodR, -1); vodC = 0;
    if (jfTabsData) { vodBase = jfTabsData[t] || []; if (!vodQ) vodRows = vodBase; }
    renderVod();
  }
  // a tab that was pressed: it leaves the search results; "home" on the library's own first screen leads to the app's home page
  function jfTabPress(t) {
    if (t === 'home' && vodTab === 'home' && !vodQ) { if (Date.now() - vodSince > 1500) closeVod(); return; }      // not by the second half of a double press on the way in
    if (vodQ) { clearTimeout(vodQT); vodQ = ''; $('vod-q').value = ''; $('vod-q').blur(); vodRows = vodBase; }
    vodR = -1; vodC = 0; vodTab = ''; jfTab(t); vodTop = jfTabIdx(); renderVod(); $('vod').scrollTop = 0;
  }
  // the programme in focus: its name, details and summary at the top, like the channels screen
  // Kan gives each programme a summary on its own page: fetched after resting on it for a moment, and kept
  var kanD = load('tv.kan.desc', {}) || {}, kanDT = null;
  function kanDesc(it) {
    clearTimeout(kanDT);
    var h = it.href; if (!h || it.jf) return;
    var show = function (d) {
      if (d && d.length > (it.d || '').length) it.d = d;
      var f = vodRows[vodR] && vodRows[vodR].items[vodC];
      if (f && f.href === h) $('vi-desc').textContent = it.d || '';
    };
    if (kanD[h] != null) { show(kanD[h]); return; }
    kanDT = setTimeout(function () {
      fetchText(kanUrl(h), 20000).then(function (x) {
        var m = parseHtml(x).querySelector('meta[name="description"]'), d = m ? (m.getAttribute('content') || '').replace(/\s+/g, ' ').trim().slice(0, 500) : '';
        var ks = Object.keys(kanD); if (ks.length > 400) ks.slice(0, 100).forEach(function (k) { delete kanD[k]; });
        kanD[h] = d; save('tv.kan.desc', kanD); show(d);
      }).catch(function () {});
    }, 450);
  }
  // Kan's pictures come wide or as tall posters: a poster is shown whole, over a dimmed copy of itself
  window.vcFit = function (im) {
    var p = im.parentNode, tall = im.naturalHeight > im.naturalWidth;
    if (!p || p.classList.contains('por') === tall) return;
    p.classList.toggle('por', tall);
    if (tall) { var b = document.createElement('i'); b.className = 'vbk'; b.style.backgroundImage = 'url("' + im.src.replace(/"/g, '%22') + '")'; p.insertBefore(b, im); }
  };
  var vodInfoT = null;
  function vodInfo() {
    var box = $('vod-info'); if (!box) return;
    var it = !isTouch && vodR >= 0 && vodRows[vodR] && vodRows[vodR].items[vodC];
    box.classList.toggle('hidden', !it);
    if (!it) { trailerStop(); return; }
    $('vi-title').textContent = it.jf && it.jf.series && it.jf.type === 'Episode' ? it.jf.series : it.t;
    $('vi-meta').textContent = it.m || '';
    $('vi-desc').textContent = it.d || '';
    if (vodSrc !== 'jf' && !it.jf && !it.go) { kanDesc(it); if (it.pt) $('vi-meta').textContent = it.pt; }
    var pg = $('vi-prog'); if (pg) pg.innerHTML = it.pct && it.jf && it.jf.min ? '<i><b style="width:' + it.pct + '%"></b></i> נותרו ' + Math.max(1, Math.round(it.jf.min * (100 - it.pct) / 100)) + ' דק׳' : '';
    trailerArm(it);
    clearTimeout(vodInfoT);
    vodInfoT = setTimeout(function () {
      var b = $('vi-bg'), u = it.bg || it.img || '';
      if (b.getAttribute('src') === u) return;
      b.style.opacity = 0;
      setTimeout(function () { b.onload = function () { b.style.objectFit = vodSrc === 'kan' && b.naturalHeight > b.naturalWidth ? 'contain' : ''; b.style.opacity = 1; }; b.setAttribute('src', u); }, 160);
    }, 250);
  }
  function vodKey(k) {
    if (vodLevel === 1 && jfEpsMode()) { jfEpsKey(k); return; }
    if (vodLevel === 1) {
      if (k === K.UP || k === K.CH_UP) vodE = Math.max(0, vodE - 1);
      else if (k === K.DOWN || k === K.CH_DOWN) vodE = Math.min(vodEps.length - 1, vodE + 1);
      renderEps(); return;
    }
    if (vodR < 0) {
      if (vodSrc === 'all' && (k === K.LEFT || k === K.RIGHT)) { micF = k === K.LEFT && micCan(); renderVod(); return; }
      if (k === K.DOWN && vodRows.length) { vodR = 0; vodC = 0; }
      else if (tabsNow().length && (k === K.LEFT || k === K.RIGHT)) {                 // RTL, from the right: tabs · search · settings
        var T = tabsNow(), d = k === K.LEFT ? 1 : -1, nt = vodTop + d;
        while (nt > 0 && nt < T.length && jfTabsData && !(jfTabsData[T[nt][0]] || []).length) nt += d;
        vodTop = Math.max(0, Math.min(T.length + (vodSrc === 'jf' ? 1 : 0), nt));
        if (vodTop < T.length) jfTab(T[vodTop][0]);
      }
      renderVod(); return;
    }
    if (!vodRows.length) return;
    var n = vodRows[vodR].items.length;
    if (k === K.LEFT) vodC = Math.min(n - 1, vodC + 1);          // RTL: left = next
    else if (k === K.RIGHT) vodC = Math.max(0, vodC - 1);
    else if (k === K.DOWN) { vodR = Math.min(vodRows.length - 1, vodR + 1); vodC = Math.min(vodC, Math.max(0, vodRows[vodR].items.length - 1)); }
    else if (k === K.UP) { if (vodR === 0) { vodR = -1; if (tabsNow().length) vodTop = jfTabIdx(); } else { vodR--; vodC = Math.min(vodC, Math.max(0, vodRows[vodR].items.length - 1)); } }
    renderVod();
  }
  function vodOK() {
    if (vodLevel === 1 && jfEpsMode() && vodEF === 1) { vodEF = 0; renderEps(); return; }
    if (vodLevel === 1) { playEpisode(vodEps[vodE]); return; }
    if (vodR < 0 && vodSrc === 'jf' && vodTop === JF_TABS.length + 1) { jfSetup(); return; }
    if (vodR < 0 && vodTop < tabsNow().length) { var tk = tabsNow()[vodTop][0]; if (vodQ || tk === 'home') { jfTabPress(tk); return; } if (vodRows.length) { vodR = 0; vodC = 0; } renderVod(); return; }
    if (vodR < 0 && micF && vodSrc === 'all') { micGo(); return; }
    if (vodR < 0) { var q = $('vod-q'); q.focus(); try { q.click(); } catch (e) {} return; }      // the TV shows its keyboard
    var it = vodRows[vodR] && vodRows[vodR].items[vodC]; if (!it) return;
    if (it.go) { it.go(); return; }
    if (it.jf) { if (it.jf.play) jfPlay(it, it.t); else openProgram(it); return; }
    if (it.ep) { vodProg = { t: it.pt, img: it.img, d: '' }; playEpisode({ href: it.href, t: it.t }); return; }   // an episode found by search: play it
    openProgram(it);
  }
  // keys while typing in the search box: letters go to the box; OK / ▼ finish, back clears and leaves
  function vodTyping(e) {
    var k = e.keyCode;
    if (k === 461) k = K.BACK_ESC;
    if (k === K.ENTER || k === K.DOWN || k === 65376 /* Tizen keyboard Done */) {
      e.preventDefault(); $('vod-q').blur(); vodSearch($('vod-q').value); if (vodRows.length) { vodR = 0; vodC = 0; } renderVod(); return true;
    }
    if (k === K.LEFT && !$('vod-q').value && vodSrc === 'all' && micCan() && !isTouch) { e.preventDefault(); $('vod-q').blur(); vodR = -1; micF = true; renderVod(); return true; }
    if (k === K.BACK_TIZEN || k === K.BACK_ESC || k === 65385 /* Tizen keyboard Cancel */) { e.preventDefault(); $('vod-q').blur(); vodR = -1; renderVod(); return true; }
    return true;
  }
  function vodBack() {
    if (vodLevel === 1) { vodLevel = 0; $('vod-eps').classList.add('hidden'); renderVod(); return; }
    closeVod();
  }
  // a programme page: its seasons and episodes (or the page itself when it is a single show)
  function programEpisodes(it) {
    var base = it.href.replace(/\/$/, '');
    return fetchText(kanUrl(it.href), 30000).then(function (html) {
      var d = parseHtml(html), eps = [], seen = {}, seasons = [];
      var self = /Manifest\.ism\/playlist\.m3u8/.test(html);
      var desc = d.querySelector('meta[name="description"]'), dt0 = desc && desc.getAttribute('content') || ''; if (dt0.length > (it.d || '').length) it.d = dt0;
      var og = d.querySelector('meta[property="og:image"]'); if (og && !it.img) { it.img = kanUrl(og.getAttribute('content')); if (vodProg === it) $('ve-img').src = it.img; }
      function collect(doc, prefix) {
        var as = doc.querySelectorAll('a[href]');
        for (var i = 0; i < as.length; i++) {
          var h = as[i].getAttribute('href').replace(KAN, '');
          if (h.indexOf(prefix + '/') !== 0 || h === prefix + '/') continue;
          var rest = h.slice(prefix.length + 1).replace(/\/$/, '').split('/');
          if (/^\d+$/.test(rest[rest.length - 1])) {
            var img = as[i].querySelector('img');
            var t = (as[i].querySelector('h3, h4, .title') || as[i]).textContent.replace(/\s+/g, ' ').trim();
            if (!t && img) t = cleanTitle(img.getAttribute('alt'));
            if (!seen[h]) { seen[h] = { href: h, t: t }; eps.push(seen[h]); }
            else if (t && (!seen[h].t || seen[h].t === 'לצפייה')) seen[h].t = t;
          } else if (rest.length === 1 && seasons.indexOf(h) < 0) seasons.push(h);
        }
      }
      collect(d, base);
      return Promise.all(seasons.slice(0, 5).map(function (sh) {
        return fetchText(KAN + sh, 30000).then(function (x) { collect(parseHtml(x), sh.replace(/\/$/, '')); }).catch(function () {});
      })).then(function () {
        eps.forEach(function (e, i) { if (!e.t || e.t === 'לצפייה') e.t = it.t + ' · ' + (i + 1); e.t = e.t.slice(0, 110); });
        if (!eps.length && self) eps.push({ href: it.href, t: it.t });
        return eps;
      });
    });
  }
  function openProgram(it) {
    vodProg = it; vodLevel = 1; vodEps = []; vodE = 0;
    $('vod-eps').classList.remove('hidden');
    $('ve-img').style.objectFit = it.jf ? '' : 'contain'; $('ve-img').src = it.img || ''; $('ve-title').textContent = it.t; $('ve-desc').textContent = it.d || '';
    $('ve-list').innerHTML = '<div class="ve-msg">טוען…</div>';
    (it.jf ? jfChildren(it) : programEpisodes(it)).then(function (eps) {
      if (vodProg !== it) return;
      vodEps = eps; $('ve-desc').textContent = it.d || '';
      if (!eps.length) { $('ve-list').innerHTML = '<div class="ve-msg">לא נמצאו פרקים לצפייה בתוכנית הזו.</div>'; return; }
      renderEps();
    }).catch(function () { if (vodProg === it) $('ve-list').innerHTML = '<div class="ve-msg">לא הצלחתי לטעון. נסו שוב.</div>'; });
  }
  // a Jellyfin series: season tabs on top, the episodes as picture cards (how far you got in each, ✓ for the ones
  // watched, the one to carry on marked), and the summary of the episode in focus underneath
  var vodEF = 0;                                              // 0 = the episodes, 1 = the season tabs
  function jfSeasons() {
    var m = {}, out = [];
    vodEps.forEach(function (e, i) { var n = e.jf.season != null ? e.jf.season : 1; if (!m[n]) { m[n] = { n: n, idx: [] }; out.push(m[n]); } m[n].idx.push(i); });
    out.sort(function (a, b) { return a.n - b.n; });
    return out;
  }
  function jfEpsMode() { return vodSrc === 'jf' && vodEps.length && vodEps.every(function (e) { return e.jf && e.jf.type === 'Episode'; }); }
  function renderJfEps() {
    var seas = jfSeasons(), cur = seas.filter(function (x) { return x.idx.indexOf(vodE) >= 0; })[0] || seas[0];
    var tabs = seas.length > 1 ? seas.map(function (x) {
      var done = x.idx.every(function (i) { return vodEps[i].jf.played; });
      return '<div class="je-tab' + (x === cur ? ' on' : '') + (x === cur && vodEF === 1 && !isTouch ? ' f' : '') + '" data-s="' + x.n + '">' + (x.n === 0 ? 'מיוחדים' : 'עונה ' + x.n) + (done ? ' ✓' : '') + '</div>';
    }).join('') : '<div class="je-tab on">' + (cur && cur.n ? 'עונה ' + cur.n : 'פרקים') + '</div>';
    var list = cur ? cur.idx : [], at = Math.max(0, list.indexOf(vodE));
    var a = isTouch ? 0 : Math.max(0, Math.min(at - 1, list.length - 5)), b = isTouch ? list.length : Math.min(list.length, a + 6), cards = '';
    var next = list.filter(function (i) { return !vodEps[i].jf.played; })[0];
    for (var k = a; k < b; k++) {
      var i = list[k], e = vodEps[i], j = e.jf, left = j.min && e.pct ? Math.max(1, Math.round(j.min * (100 - e.pct) / 100)) : 0;
      cards += '<div class="je-card ve-it' + (i === vodE && vodEF === 0 && !isTouch ? ' f' : '') + (j.played ? ' seen' : '') + '" data-i="' + i + '">' +
        '<div class="je-pic"><img loading="lazy" src="' + esc(e.img) + '" alt="" onerror="this.style.visibility=\'hidden\'">' +
        (j.played ? '<span class="je-badge">✓ נצפה</span>' : e.pct ? '<span class="je-badge go">נותרו ' + left + ' דק׳</span>' : i === next ? '<span class="je-badge nx">הבא בתור</span>' : '') +
        (e.pct && !j.played ? '<i class="je-bar"><b style="width:' + e.pct + '%"></b></i>' : '') + '<span class="je-n">' + (j.idx != null ? j.idx : k + 1) + '</span></div>' +
        '<div class="je-name">' + esc(j.name || e.t) + '</div><div class="je-sub">' + (j.idx != null ? 'פרק ' + j.idx : '') + (j.min ? ' · ' + j.min + ' דק׳' : '') + '</div></div>';
    }
    var f = vodEps[vodE], fj = f && f.jf;
    $('ve-list').innerHTML = '<div class="je"><div class="je-tabs">' + tabs + '</div><div class="je-track">' + cards + '</div>' +
      (f && !isTouch ? '<div class="je-desc"><b>' + (fj.idx != null ? 'פרק ' + fj.idx + ' · ' : '') + esc(fj.name || f.t) + '</b>' +
        (f.pct && !fj.played ? '<span class="je-go">▶ OK — ממשיך מאיפה שעצרת</span>' : '') + '<p>' + esc(f.d || '') + '</p></div>' : '') + '</div>';
  }
  function jfEpsKey(k) {
    var seas = jfSeasons(), si = 0;
    seas.forEach(function (x, n) { if (x.idx.indexOf(vodE) >= 0) si = n; });
    var list = seas[si] ? seas[si].idx : [], at = list.indexOf(vodE);
    if (vodEF === 1) {
      if ((k === K.LEFT || k === K.RIGHT) && seas.length > 1) {
        si = Math.max(0, Math.min(seas.length - 1, si + (k === K.LEFT ? 1 : -1)));          // RTL: left = next season
        var l2 = seas[si].idx; vodE = l2.filter(function (i) { return !vodEps[i].jf.played; })[0]; if (vodE == null) vodE = l2[0];
      } else if (k === K.DOWN) vodEF = 0;
    } else {
      if (k === K.LEFT) vodE = list[Math.min(list.length - 1, at + 1)];
      else if (k === K.RIGHT) vodE = list[Math.max(0, at - 1)];
      else if (k === K.UP && seas.length > 1) vodEF = 1;
      else if (k === K.CH_UP || k === K.CH_DOWN) { var n2 = Math.max(0, Math.min(seas.length - 1, si + (k === K.CH_DOWN ? 1 : -1))); vodE = seas[n2].idx[0]; }
    }
    renderEps();
  }
  function renderEps() {
    $('vod-eps').classList.toggle('jfe', !!jfEpsMode());
    if (jfEpsMode()) { renderJfEps(); return; }
    var first = isTouch ? 0 : Math.max(0, Math.min(vodE - 3, vodEps.length - 8)), h = '';
    for (var i = first; i < (isTouch ? vodEps.length : Math.min(vodEps.length, first + 8)); i++)
      h += '<div class="ve-it' + (i === vodE ? ' f' : '') + '" data-i="' + i + '">' + (vodEps[i].jf && !vodEps[i].jf.play ? '📁 ' : '▶ ') + esc(vodEps[i].t) +
        (vodEps[i].pct ? '<i class="ve-pct"><b style="width:' + vodEps[i].pct + '%"></b></i>' : '') + '</div>';
    $('ve-list').innerHTML = h;
  }
  function playEpisode(ep) {
    if (ep && ep.jf) { if (ep.jf.play) jfPlay(ep, ep.t); else openProgram(ep); return; }
    if (!ep || vodBusy) return;
    vodBusy = true; toast('טוען…');
    fetchText(KAN + ep.href, 30000).then(function (html) {
      vodBusy = false;
      var m = (html.match(/[^"' ]*Manifest\.ism\/playlist\.m3u8[^"' <]*/) || [])[0];
      if (!m) { toast('לא נמצא וידאו לפרק הזה'); return; }
      var ch = { key: 'vod:' + ep.href, name: ep.t, logo: vodProg ? vodProg.img : '', cats: [], sources: [kanUrl(m.replace(/&amp;/g, '&'))], quality: '', flags: [], num: '', vod: true, prog: vodProg ? vodProg.t : '' };
      var saved = vodPos()[ch.key];
      if (saved) askResume(ch, saved); else startEpisode(ch, 0);
    }).catch(function () { vodBusy = false; toast('לא הצלחתי לטעון את הפרק'); });
  }
  // ---- where you stopped in each Kan programme: leave by mistake, come back, carry on from the same moment ----
  function vodPos() { var m = load('tv.vodpos', {}); return m && typeof m === 'object' ? m : {}; }
  function saveVodPos() {
    if (!current || !current.vod || !video.duration) return;
    var t = mirT(), d = video.duration, m = vodPos();
    if (t < 20 || t > d - 60) delete m[current.key];                // barely started or practically over: start fresh next time
    else m[current.key] = { t: Math.floor(t), d: Math.floor(d), at: Date.now() };
    if (current.jfId) jfProgress(current, t);
    var ks = Object.keys(m); if (ks.length > 150) { ks.sort(function (a, b) { return m[a].at - m[b].at; }); ks.slice(0, ks.length - 150).forEach(function (k) { delete m[k]; }); }
    save('tv.vodpos', m);
  }
  function seekWhenReady(ch, t) {
    if (nat.pending === ch && ch.jfNative && !ch.natOpen) { ch.natAt = t; return; }
    var go = function () {
      video.removeEventListener('loadedmetadata', go);
      if (current !== ch) return;
      if (!video.duration || t < video.duration - 30) { video.currentTime = t; showTs(); }
    };
    if (video.readyState >= 1) go(); else video.addEventListener('loadedmetadata', go);
  }
  setInterval(function () { if (mode === 'player' && current && current.vod && !mirPaused()) saveVodPos(); }, 5000);
  video.addEventListener('pause', saveVodPos);
  document.addEventListener('visibilitychange', function () { if (document.hidden) saveVodPos(); });
  window.addEventListener('pagehide', saveVodPos);
  function startEpisode(ch, at) {
    if (ch.jfId) jfPend = { id: ch.jfId, name: ch.name, at: at || 0 };
    vodShow(false);
    vodFrom = { level: vodLevel };
    if (ch.jfNative && mode === 'browse') { mode = 'player'; document.body.classList.add('player'); }      // from the home screen too: the TV's own player, not the page's
    play(ch, [ch], false);
    if (at) seekWhenReady(ch, at);
    mode = 'player'; document.body.classList.add('player');
    if (isTouch) enterFullscreen();
    showOSD();
  }
  // a programme you already started: ask, clearly, whether to carry on or start over
  var vodAsk = null;
  function askResume(ch, p) {
    vodAsk = { ch: ch, p: p, f: 0 };
    var d = p.d || 0, pct = d ? Math.min(100, Math.round(p.t / d * 100)) : 0;
    var el = $('vod-ask');
    el.innerHTML = '<div class="va-box"><div class="va-k">כבר התחלת לצפות</div><div class="va-t">' + esc(ch.name) + '</div>' +
      (d ? '<div class="va-bar"><i style="width:' + pct + '%"></i></div><div class="va-s">עצרת ב-' + fmtClock(p.t) + ' מתוך ' + fmtClock(d) + '</div>'
         : '<div class="va-s">עצרת ב-' + fmtClock(p.t) + '</div>') +
      '<div class="va-btns"><button data-v="0">▶ להמשיך מ-' + fmtClock(p.t) + '</button><button data-v="1">⏮ מההתחלה</button>' + (isTouch && ch.jfId ? '<button data-v="2">📺 לנגן בטלוויזיה</button>' : '') + '</div>' +
      '<div class="va-h">' + (isTouch ? 'בחרי אפשרות' : '◀ ▶ לבחירה · OK לאישור · חזרה לביטול') + '</div></div>';
    el.classList.remove('hidden'); askPaint();
  }
  function askPaint() { var bs = $('vod-ask').querySelectorAll('button'); for (var i = 0; i < bs.length; i++) bs[i].classList.toggle('f', i === vodAsk.f); }
  function askClose() { vodAsk = null; $('vod-ask').classList.add('hidden'); $('vod-ask').innerHTML = ''; }
  function askChoose(v) {
    if (!vodAsk) return;
    if (v === 2) { jfPend = { id: vodAsk.ch.jfId, name: vodAsk.ch.name, at: vodAsk.p.t }; tvPick(); return; }
    var a = vodAsk, fromStart = (v === undefined ? a.f : v) === 1; askClose();
    if (fromStart) { var m = vodPos(); delete m[a.ch.key]; save('tv.vodpos', m); }
    if (a.ch.gig) { gigStart(a.ch.gig, fromStart ? 0 : a.p.t); return; }
    startEpisode(a.ch, fromStart ? 0 : a.p.t);
  }
  ['vod-back', 'jl-back'].forEach(function (id) { $(id).addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); window.tvBack(); }); });
  $('vod-ask').addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('button');
    if (b) askChoose(+b.getAttribute('data-v')); else if (e.target.id === 'vod-ask') askClose();
  });
  function exitVodPlayer() {
    saveVodPos(); var was = current;
    cuHide(); plHide();
    stopPlayback(); if (isTouch && was && was.jfId) jfKill(was.jfSess); $('tsbar').innerHTML = ''; clearInterval(tsTimer); document.body.classList.remove('cu', 'ts');
    document.body.classList.remove('player'); $('osd').classList.remove('show');
    leaveFullscreen();
    if (was && was.chart) { mode = 'browse'; vodShow(false); chartsPaint(was.key); return; }
    if (was && was.fromMain) { mode = 'browse'; vodShow(false); jfMainRefresh(); return; }
    mode = 'vod'; vodShow(true);
    if (vodLevel === 1) { $('vod-eps').classList.remove('hidden'); renderEps(); } else renderVod();
  }
  // back on the channels screen: the "carry on watching" row shows the latest
  function jfMainRefresh() {
    if (!jf) { applyFocus(); return; }
    var key = focusedChannel() && focusedChannel().key;
    jfReq('GET', '/Users/' + jf.u + '/Items/Resume?Limit=24&MediaTypes=Video' + JF_FIELDS).then(function (r) {
      var kept = load(jfLibKey(), null); if (!kept) return;
      kept.resume = (r.Items || []).map(function (x) { return jfSlim(x, 320); }); try { localStorage.setItem(jfLibKey(), JSON.stringify(kept)); } catch (e) {}
    }).catch(function () {}).then(function () {
      if (mode !== 'browse') return;
      buildRows(); rendered = {}; renderRows();
      for (var r = 0; r < rows.length; r++) for (var c = 0; c < rows[r].items.length; c++) if (rows[r].items[c].key === key) { focus.r = r; focus.c = c; r = rows.length; break; }
      focus.r = Math.min(focus.r, rows.length - 1); applyFocus();
    });
  }
  video.addEventListener('ended', function () { if (current && current.vod) { var m = vodPos(); delete m[current.key]; save('tv.vodpos', m); } var cn = current && current.chart && mode === 'player' && chartNext(current.chart); if (cn) { toast('ממשיך: ' + cn.t); chartPlay(cn); return; } if (current && current.vod && mode === 'player') { toast('הסתיים'); exitVodPlayer(); } });
  function vodSeek(sec) {
    var d = video.duration || 0, t = Math.max(0, Math.min((d || 1e9) - 2, video.currentTime + sec));
    video.currentTime = t; showTs();
  }
  function fmtClock(sec) {
    sec = Math.max(0, Math.floor(sec || 0)); var h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), x = sec % 60;
    return (h ? h + ':' + (m < 10 ? '0' : '') : '') + m + ':' + (x < 10 ? '0' : '') + x;
  }
  $('vod').addEventListener('click', function (e) {
    var vc = e.target.closest && e.target.closest('.vc'), ve = e.target.closest && e.target.closest('.ve-it');
    var tb = e.target.closest && e.target.closest('.vt-tab[data-tab]');
    if (tb && tabsNow().length) { jfTabPress(tb.getAttribute('data-tab')); return; }          // by finger or mouse
    if (vc) { vodR = +vc.getAttribute('data-r'); vodC = +vc.getAttribute('data-c'); vodOK(); }
    else if (ve) { vodE = +ve.getAttribute('data-i'); renderEps(); playEpisode(vodEps[vodE]); }
    else if (e.target.closest && e.target.closest('.je-tab[data-s]')) {
      var sn = +e.target.closest('.je-tab').getAttribute('data-s'), sx = jfSeasons().filter(function (x) { return x.n === sn; })[0];
      if (sx) { vodE = sx.idx[0]; renderEps(); }
    }
  });

  // ---------- VOD: the user's own Jellyfin media server (films, series, home videos) ----------
  // The server's address and a sign-in key are kept only on this device (never in the app's code or online).
  // Sign in once: Quick Connect (a code approved from the phone, or the QR code) or user name and password.
  var jf = load('tv.jf', null);                      // { s: server, t: key, u: user id, n: user name, sn: server name }
  var jfDev = load('tv.jf.dev', null);
  if (!jfDev) { jfDev = 'hilatv-' + Math.random().toString(36).slice(2, 12); save('tv.jf.dev', jfDev); }
  function jfTvName() {                                             // how a television is called in the phone's list
    if (/Tizen/.test(navigator.userAgent)) return 'Samsung TV';
    if (isWebOS) return 'LG TV';
    var m = /Android [\d.]+; ([^;)]+?)(?: Build|\)|;)/.exec(navigator.userAgent), n = m ? m[1].replace(/[^\w .-]/g, '').trim() : '';
    return n.length > 1 ? n.slice(0, 40) : 'TV';
  }
  function jfAuth(tok) {
    return 'MediaBrowser Client="Hila TV", Device="' + (isTizen ? 'Samsung TV' : isTouch ? 'Phone' : jfTvName()) + '", DeviceId="' + jfDev + '", Version="' + (window.APP_VER || '1') + '"' + (tok ? ', Token="' + tok + '"' : '');
  }
  function jfReq(method, path, body, base, tok) {
    base = base || (jf && jf.s); tok = tok === undefined ? (jf && jf.t) : tok;
    return new Promise(function (res, rej) {
      var x = new XMLHttpRequest();
      x.open(method, base + path, true); x.timeout = 20000;
      x.setRequestHeader('Authorization', jfAuth(tok));                 // Jellyfin 10.9+ (the old header below is off by default from 10.11)
      x.setRequestHeader('X-Emby-Authorization', jfAuth(tok));
      if (tok) x.setRequestHeader('X-Emby-Token', tok);
      if (body) x.setRequestHeader('Content-Type', 'application/json');
      x.onload = function () {
        if (x.status >= 200 && x.status < 300) { var j = {}; try { j = x.responseText ? JSON.parse(x.responseText) : {}; } catch (e) {} res(j); }
        else { dlog('jf ' + method + ' ' + path.split('?')[0] + ' → ' + x.status); rej({ status: x.status }); }
      };
      x.onerror = x.ontimeout = function () { rej({ status: 0 }); };
      x.send(body ? JSON.stringify(body) : null);
    });
  }
  // wide pictures, like the cards on the channels screen: the programme's thumb (picture with its name), else a
  // backdrop (a still from it), else its poster cut to fit
  function jfImg(it, h) {
    var T = it.ImageTags || {}, bd = it.BackdropImageTags || [];
    if (T.Thumb) return jf.s + '/Items/' + it.Id + '/Images/Thumb?fillWidth=640&quality=85&tag=' + T.Thumb;
    if (it.Type !== 'Episode' && bd.length) return jf.s + '/Items/' + it.Id + '/Images/Backdrop/0?fillWidth=640&quality=85&tag=' + bd[0];
    if (it.Type === 'Episode' && T.Primary) return jf.s + '/Items/' + it.Id + '/Images/Primary?fillWidth=640&quality=85&tag=' + T.Primary;
    if (it.ParentThumbItemId && it.ParentThumbImageTag) return jf.s + '/Items/' + it.ParentThumbItemId + '/Images/Thumb?fillWidth=640&quality=85&tag=' + it.ParentThumbImageTag;
    if (it.ParentBackdropItemId && (it.ParentBackdropImageTags || []).length) return jf.s + '/Items/' + it.ParentBackdropItemId + '/Images/Backdrop/0?fillWidth=640&quality=85&tag=' + it.ParentBackdropImageTags[0];
    var id = it.Id, tag = T.Primary;
    if (!tag && it.SeriesId && it.SeriesPrimaryImageTag) { id = it.SeriesId; tag = it.SeriesPrimaryImageTag; }
    if (!tag && it.ParentThumbItemId) { id = it.ParentThumbItemId; tag = it.ParentThumbImageTag; }
    return tag ? jf.s + '/Items/' + id + '/Images/Primary?fillHeight=' + (h || 420) + '&quality=85&tag=' + tag : '';
  }
  var JF_PLAY = { Movie: 1, Episode: 1, Video: 1, MusicVideo: 1, Trailer: 1, TvChannel: 1, Program: 1, Recording: 1 };
  // brackets keep their side in a title: marks of the title's own direction around them (also on TVs with an old browser)
  function fixBr(t) {
    t = t.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '');
    var m = /[A-Za-z\u00c0-\u024f\u0590-\u06ff]/.exec(t), d = m && m[0] < '\u0590' ? '\u200e' : '\u200f';
    return t.replace(/[(\[][^()\[\]]*[)\]]/g, function (x) { return d + x + d; });
  }
  function jfItem(it) {
    var t = it.Name || '';
    if (it.Type === 'Episode') t = (it.ParentIndexNumber != null ? 'עונה ' + it.ParentIndexNumber + ' · ' : '') + (it.IndexNumber != null ? 'פרק ' + it.IndexNumber + ' · ' : '') + t;
    if (it.ProductionYear && (it.Type === 'Movie' || it.Type === 'Series')) t += ' (' + it.ProductionYear + ')';
    t = fixBr(t);
    var ud = it.UserData || {}, pct = ud.PlayedPercentage ? Math.round(ud.PlayedPercentage) : 0;
    var m = [];
    if (it.Type === 'Episode' && t) m.push(t);
    if (it.ProductionYear) m.push(it.ProductionYear);
    if (it.Genres && it.Genres.length) m.push(it.Genres.slice(0, 3).map(function (g) { return jfGenre(g).replace(/^\S+\s/, ''); }).join(', '));
    if (it.RunTimeTicks) { var mi = Math.round(it.RunTimeTicks / 6e8); m.push(mi >= 60 ? Math.floor(mi / 60) + ' ש׳ ' + (mi % 60) + ' ד׳' : mi + ' דק׳'); }
    if (it.Type === 'Series' && it.ChildCount) m.push(it.ChildCount + ' עונות');
    if (it.CommunityRating) m.push('⭐ ' + it.CommunityRating.toFixed(1));
    if (it.OfficialRating) m.push(it.OfficialRating);
    var bd = it.BackdropImageTags && it.BackdropImageTags[0];
    return { m: m.join(' · '), bg: bd ? jf.s + '/Items/' + it.Id + '/Images/Backdrop/0?fillWidth=1280&quality=80&tag=' + bd : '', t: t, d: it.Overview || '', img: jfImg(it), href: 'jf:' + it.Id, pct: pct, tall: false,
             jf: { id: it.Id, type: it.Type, play: !!JF_PLAY[it.Type] || (!it.IsFolder && it.MediaType === 'Video'), pos: ud.PlaybackPositionTicks ? ud.PlaybackPositionTicks / 1e7 : 0, series: it.SeriesName || '', seriesId: it.SeriesId || '', genres: it.Genres || [], season: it.ParentIndexNumber, idx: it.IndexNumber, name: it.Name || '', played: !!ud.Played,
                  min: it.RunTimeTicks ? Math.round(it.RunTimeTicks / 6e8) : 0 } };
  }
  var JF_FIELDS = '&Fields=Overview,PrimaryImageAspectRatio,Genres,CommunityRating,OfficialRating,ChildCount&EnableImageTypes=Primary,Thumb,Backdrop&ImageTypeLimit=1&EnableUserData=true';
  function jfFail(e) {
    if (e && (e.status === 401 || e.status === 403)) { toast('החיבור לשרת פג. התחברו מחדש'); jfSetup(); return; }
    var mixed = location.protocol === 'https:' && jf && /^http:/i.test(jf.s);
    $('vod-rows').innerHTML = '<div class="ve-msg">' + (mixed ? 'בדפדפן אי אפשר להתחבר לשרת בכתובת http. באפליקציה בטלוויזיה ובטלפון זה עובד.' : 'אין חיבור לשרת ' + esc(jf ? jf.s : '') + '. ודאו שהשרת דולק ושאתם באותה רשת.') + '</div>';
  }
  // the library opens at once from what this TV kept last time, and refreshes from the server in the background
  var JF_KEEP = ['Id', 'Name', 'SortName', 'Type', 'ProductionYear', 'Genres', 'ProductionLocations', 'OriginalTitle', 'OfficialRating', 'CommunityRating',
    'DateCreated', 'PremiereDate', 'RunTimeTicks', 'ChildCount', 'SeriesName', 'SeriesId', 'ParentIndexNumber', 'IndexNumber', 'IsFolder', 'MediaType',
    'SeriesPrimaryImageTag', 'ParentThumbItemId', 'ParentThumbImageTag', 'ParentBackdropItemId', 'ParentBackdropImageTags'];
  function jfSlim(x, ov) {
    var o = {}; JF_KEEP.forEach(function (k) { if (x[k] != null) o[k] = x[k]; });
    if (x.Overview && ov) o.Overview = x.Overview.slice(0, ov);
    var T = x.ImageTags || {}; o.ImageTags = {}; if (T.Primary) o.ImageTags.Primary = T.Primary; if (T.Thumb) o.ImageTags.Thumb = T.Thumb;
    if (x.BackdropImageTags && x.BackdropImageTags[0]) o.BackdropImageTags = [x.BackdropImageTags[0]];
    if (x.Studios) o.Studios = x.Studios.slice(0, 3).map(function (st) { return { Name: st.Name || st }; });
    var U = x.UserData || {}; o.UserData = { Played: !!U.Played, PlayedPercentage: U.PlayedPercentage || 0, PlaybackPositionTicks: U.PlaybackPositionTicks || 0 };
    return o;
  }
  function jfLibKey() { return 'tv.jf.lib.' + jf.u + '.' + jf.s.length; }
  function jfKeep(raw) {
    var w = function (ov) { return { resume: raw.resume.map(function (x) { return jfSlim(x, ov); }), next: raw.next.map(function (x) { return jfSlim(x, ov); }),
      mv: raw.mv.map(function (x) { return jfSlim(x, ov); }), sr: raw.sr.map(function (x) { return jfSlim(x, ov); }),
      other: (raw.other || []).map(function (r) { return { k: r.k, title: r.title, items: r.items.map(function (x) { return jfSlim(x, ov); }) }; }), at: Date.now() }; };
    try { localStorage.setItem(jfLibKey(), JSON.stringify(w(320))); }
    catch (e) { try { localStorage.setItem(jfLibKey(), JSON.stringify(w(0))); } catch (e2) { try { localStorage.removeItem(jfLibKey()); } catch (e3) {} } }
  }
  function jfBuild(raw) {
    var keepK = vodRows[vodR] && vodRows[vodR].k, keepId = keepK && vodRows[vodR].items[vodC] && vodRows[vodR].items[vodC].jf && vodRows[vodR].items[vodC].jf.id;
    var top = [];
    var resume = raw.resume.map(jfItem); if (resume.length) top.push({ k: 'resume', title: '⏯ להמשיך לצפות', items: resume });
    var next = raw.next.map(jfItem); if (next.length) top.push({ k: 'next', title: '⏭ הפרק הבא', items: next });
    var other = (raw.other || []).map(function (r) { return { k: r.k, title: r.title, items: r.items.map(jfItem) }; });
    var th = jfThemes(raw.mv, raw.sr);
    jfTabsData = { home: top.concat(th.home, other), movies: th.movies, series: next.length ? [top[top.length - 1]].concat(th.series) : th.series, kids: th.kids, il: th.il };
    vodBase = jfTabsData[vodTab] || jfTabsData.home;
    if (!vodQ) vodRows = vodBase;
    if (keepK && vodR >= 0) {                                  // stay on the same card when the fresh library arrives
      var r = -1; vodRows.forEach(function (x, n) { if (x.k === keepK) r = n; });
      if (r >= 0) { vodR = r; var c = -1; vodRows[r].items.forEach(function (x, n) { if (x.jf && x.jf.id === keepId) c = n; }); vodC = c >= 0 ? c : Math.min(vodC, vodRows[r].items.length - 1); }
      else { vodR = Math.min(vodR, vodRows.length - 1); vodC = 0; }
    }
    if (mode === 'vod' && vodLevel === 0) renderVod();
    if (!vodBase.length && !vodQ) $('vod-rows').innerHTML = '<div class="ve-msg">הספרייה בשרת ריקה.</div>';
  }
  function jfOpen() {
    if (!jf) { jfSetup(); return; }
    if (vodBase.length) { renderVod(); jfRefresh(++vodGen); return; }
    var gen = ++vodGen; jfTabsData = null; vodTab = 'home'; vodR = 0; vodC = 0; vodLevel = 0; vodQ = ''; $('vod-q').value = '';
    var kept = load(jfLibKey(), null);
    if (kept && kept.mv) jfBuild(kept);
    else $('vod-rows').innerHTML = '<div class="ve-msg">טוען את הספרייה מהשרת…</div>';
    jfRefresh(gen);
  }
  function jfRefresh(gen) {
    var u = '/Users/' + jf.u;
    var F = '&Fields=Overview,PrimaryImageAspectRatio,ChildCount,Genres,ProductionLocations,OriginalTitle,OfficialRating,CommunityRating,DateCreated,PremiereDate,Studios&EnableImageTypes=Primary,Thumb,Backdrop&ImageTypeLimit=1&EnableUserData=true';
    Promise.all([
      jfReq('GET', u + '/Items/Resume?Limit=24&MediaTypes=Video' + JF_FIELDS).catch(function () { return {}; }),
      jfReq('GET', '/Shows/NextUp?UserId=' + jf.u + '&Limit=24' + JF_FIELDS).catch(function () { return {}; }),
      jfReq('GET', u + '/Views')
    ]).then(function (r) {
      if (gen !== vodGen) return;
      var raw = { resume: r[0].Items || [], next: r[1].Items || [], mv: [], sr: [], other: [] };
      var views = (r[2].Items || []).filter(function (v) { return ['music', 'books', 'photos', 'playlists'].indexOf(v.CollectionType) < 0; });
      // the whole library is read once (movies + series with their genres, year, country, rating, length),
      // then cut into themed rows here on the TV
      var main = views.filter(function (v) { return v.CollectionType === 'movies' || v.CollectionType === 'tvshows'; });
      var other = views.filter(function (v) { return main.indexOf(v) < 0 && v.CollectionType !== 'boxsets' && !/collection/i.test(v.Name || ''); });
      return Promise.all(main.map(function (v) {
        var t = v.CollectionType === 'tvshows' ? 'sr' : 'mv';
        return jfReq('GET', u + '/Items?ParentId=' + v.Id + '&Recursive=true&IncludeItemTypes=' + (t === 'sr' ? 'Series' : 'Movie') + '&SortBy=DateCreated,SortName&SortOrder=Descending&Limit=3000' + F)
          .then(function (x) { raw[t] = raw[t].concat(x.Items || []); }).catch(function () {});
      }).concat(other.map(function (v) {
        return jfReq('GET', u + '/Items?ParentId=' + v.Id + '&SortBy=SortName&Limit=400' + JF_FIELDS).then(function (x) {
          if ((x.Items || []).length) raw.other.push({ k: 'o-' + v.Id, title: '📁 ' + jfLib(v), items: x.Items });
        }).catch(function () {});
      }))).then(function () {
        if (gen !== vodGen) return;
        jfBuild(raw); jfKeep(raw);
      });
    }).catch(function (e) { if (gen === vodGen && !vodBase.length) jfFail(e); });
  }

  // a series: its episodes (by season); a folder or collection: what's inside
  var JF_LIB = { shows: 'סדרות', 'tv shows': 'סדרות', series: 'סדרות', tv: 'סדרות', movies: 'סרטים', films: 'סרטים', collections: 'אוספים', 'home videos': 'סרטונים ביתיים', 'kids': 'ילדים', anime: 'אנימה', documentaries: 'דוקומנטריים' };
  function jfLib(v) { var n = (v.Name || '').trim(); return JF_LIB[n.toLowerCase()] || n; }
  var JF_GENRE = { action: '💥 אקשן', adventure: '🧭 הרפתקאות', 'action & adventure': '💥 אקשן והרפתקאות', animation: '🎨 אנימציה', comedy: '😂 קומדיה', crime: '🕵️ פשע',
    documentary: '🎥 דוקומנטרי', drama: '🎭 דרמה', family: '👨‍👩‍👧 משפחה', kids: '🧸 ילדים', children: '🧸 ילדים', fantasy: '🐉 פנטזיה', history: '🏛️ היסטוריה', horror: '👻 אימה',
    music: '🎵 מוזיקה', musical: '🎵 מחזמר', mystery: '🔍 מסתורין', romance: '❤️ רומנטיקה', 'science fiction': '🚀 מדע בדיוני', 'sci-fi': '🚀 מדע בדיוני', 'sci-fi & fantasy': '🚀 מדע בדיוני ופנטזיה',
    thriller: '🔪 מתח', suspense: '🔪 מתח', war: '⚔️ מלחמה', 'war & politics': '⚔️ מלחמה ופוליטיקה', western: '🤠 מערבון', 'tv movie': '📺 סרט טלוויזיה', reality: '📸 ריאליטי',
    'talk show': '🎙️ תוכניות אירוח', talk: '🎙️ תוכניות אירוח', news: '📰 חדשות', soap: '🧼 אופרת סבון', sport: '⚽ ספורט', sports: '⚽ ספורט', biography: '👤 ביוגרפיה', anime: '🍥 אנימה',
    'game show': '🎲 שעשועונים', 'mini-series': '🎬 מיני-סדרה', short: '⏱️ קצרים', 'stand-up': '🎤 סטנדאפ', 'stand up': '🎤 סטנדאפ', food: '🍳 אוכל', travel: '✈️ טיולים', nature: '🌿 טבע', crime_drama: '🕵️ דרמת פשע' };
  function jfGenre(n) { return JF_GENRE[(n || '').trim().toLowerCase()] || ('🏷️ ' + n); }
  // themed rows, built from what the library has (a row only when it has enough in it)
  function jfThemes(mv, sr) {
    var yr = new Date().getFullYear(), rows = [], used = {};
    var heb = function (x) { return /[\u0590-\u05FF]/.test((x.Name || '') + (x.OriginalTitle || '')); };
    var loc = function (x, re) { return (x.ProductionLocations || []).some(function (c) { return re.test(c); }); };
    var il = function (x) { return loc(x, /israel/i) || heb(x); };
    var en = function (x) { return !il(x) && (loc(x, /united states|usa|united kingdom|^uk$|great britain|england|canada|australia|ireland|new zealand/i) || !(x.ProductionLocations || []).length); };
    var g = function (x, re) { return (x.Genres || []).some(function (n) { return re.test(n); }); };
    var R = function (x) { var r = (x.OfficialRating || '').toUpperCase(); return /^TV-/.test(r) ? r : r.replace(/^[A-Z]{2}-/, ''); };
    var tiny = function (x) { return /^(G|TV-Y|TV-G|0|U)$/.test(R(x)) && (g(x, /animation|family|kids|children/i) || /^TV-Y$/.test(R(x))); };
    var kidsOnly = function (x) { return g(x, /^(kids|children)$/i) || /^(TV-Y|TV-Y7|TV-Y7-FV)$/.test(R(x)) || (g(x, /^animation$/i) && /^(G|TV-G|TV-Y|TV-Y7)$/.test(R(x))); };
    var family = function (x) { return !kidsOnly(x) && (g(x, /^family$/i) || (g(x, /^animation$/i) && /^(PG|TV-PG)$/.test(R(x)))); };
    var anim = function (x) { return g(x, /^animation$/i) && !/^(R|NC-17|TV-MA|18)$/.test(R(x)); };
    var studio = function (x, re) { return (x.Studios || []).some(function (st) { return re.test(st.Name || st); }); };
    var rate = function (a, b) { return (b.CommunityRating || 0) - (a.CommunityRating || 0); };
    var shuffle = function (l) { l = l.slice(); for (var i = l.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = l[i]; l[i] = l[j]; l[j] = t; } return l; };
    var T = { home: [], movies: [], series: [], kids: [], il: [] };
    var row = function (tabs, k, title, list, sort, min) {
      list = list.slice(); if (sort) list.sort(sort);
      if (list.length < (min || 6)) return;
      var r = { k: k, title: title, items: list.slice(0, 60).map(jfItem) };
      tabs.split(' ').forEach(function (t) { T[t].push(r); });
    };
    var all = mv.concat(sr), seen = function (x) { return x.UserData && (x.UserData.Played || x.UserData.PlayedPercentage > 0); };
    var recent = function (a, b) { return (b.DateCreated || '').localeCompare(a.DateCreated || ''); };
    var newest = function (a, b) { return (b.PremiereDate || '').localeCompare(a.PremiereDate || ''); };
    var kidAll = function (x) { return tiny(x) || kidsOnly(x) || family(x); };
    // home: a taste of everything
    row('home movies', 'mv', '🎬 סרטים שנוספו לאחרונה', mv, recent, 1);
    row('home series', 'sr', '📺 סדרות שנוספו לאחרונה', sr, recent, 1);
    row('home', 'top', '⭐ הכי מדורגים', all.filter(function (x) { return (x.CommunityRating || 0) >= 7.5; }), rate);
    row('home movies il', 'il-mv', '🇮🇱 סרטים ישראליים', mv.filter(il), rate);
    row('home series il', 'il-sr', '🇮🇱 סדרות ישראליות', sr.filter(il), rate);
    row('il', 'il-kids', '🧸 ישראלי לילדים', all.filter(function (x) { return il(x) && kidAll(x); }), rate);
    row('il', 'il-new', '🆕 ישראלי חדש', all.filter(function (x) { return il(x) && x.ProductionYear >= yr - 3; }), newest);
    row('il', 'il-top', '⭐ ישראלי — הכי מדורגים', all.filter(il), rate);
    row('il', 'il-old', '📼 ישראלי נוסטלגיה', all.filter(function (x) { return il(x) && x.ProductionYear && x.ProductionYear < 2000; }), rate);
    row('home', 'kids-h', '🧸 לילדים', all.filter(kidAll), rate);
    row('home movies', 'fresh', '🍿 חדשים מהשנים האחרונות', mv.filter(function (x) { return x.ProductionYear >= yr - 2; }), newest);
    row('home', 'nost', '📼 נוסטלגיה — שנות ה-80 וה-90', all.filter(function (x) { return x.ProductionYear >= 1980 && x.ProductionYear < 2000; }), rate);
    row('home', 'unseen', '👀 עוד לא ראית', shuffle(all.filter(function (x) { return !seen(x); })), null);
    row('home', 'surprise', '🎲 הפתעה', shuffle(all), null);
    // films
    row('movies', 'top-mv', '⭐ הסרטים הכי מדורגים', mv.filter(function (x) { return (x.CommunityRating || 0) >= 7.3; }), rate);
    row('movies', 'en-mv', '🇺🇸 הוליווד — באנגלית', mv.filter(en), rate);
    row('movies', 'world', '🌍 קולנוע מסביב לעולם', mv.filter(function (x) { return !il(x) && !en(x); }), rate);
    row('movies', 'nost-mv', '📼 סרטי נוסטלגיה', mv.filter(function (x) { return x.ProductionYear >= 1980 && x.ProductionYear < 2000; }), rate);
    row('movies', 'classic', '🎞️ קלאסיקות', mv.filter(function (x) { return x.ProductionYear && x.ProductionYear < 1980; }), rate);
    row('movies', 'short', '⏱️ לערב קצר — עד שעה וחצי', mv.filter(function (x) { return x.RunTimeTicks && x.RunTimeTicks / 6e8 <= 95; }), rate);
    row('movies', 'unseen-mv', '👀 סרטים שעוד לא ראית', shuffle(mv.filter(function (x) { return !seen(x); })), null);
    // series
    row('series', 'top-sr', '⭐ הסדרות הכי מדורגות', sr.filter(function (x) { return (x.CommunityRating || 0) >= 7.3; }), rate);
    row('series', 'en-sr', '🇬🇧 סדרות באנגלית', sr.filter(en), rate);
    row('series', 'new-sr', '🆕 סדרות חדשות', sr.filter(function (x) { return x.ProductionYear >= yr - 2; }), newest);
    row('series', 'nost-sr', '📼 סדרות נוסטלגיה', sr.filter(function (x) { return x.ProductionYear && x.ProductionYear < 2005; }), rate);
    row('series', 'unseen-sr', '👀 סדרות שעוד לא התחלת', shuffle(sr.filter(function (x) { return !seen(x); })), null);
    // kids
    row('kids', 'tiny', '🍼 לקטנטנים', all.filter(tiny), rate);
    row('kids', 'kids', '🧸 רק לילדים', all.filter(kidsOnly), rate);
    row('kids', 'kids-sr', '📺 סדרות לילדים', sr.filter(kidAll), rate);
    row('kids', 'family', '👨‍👩‍👧 לכל המשפחה', all.filter(family), rate);
    row('kids', 'anim', '🎨 סרטי אנימציה', mv.filter(anim), rate);
    row('kids', 'disney', '🏰 דיסני ופיקסאר', all.filter(function (x) { return studio(x, /disney|pixar/i) && (anim(x) || g(x, /family/i)); }), rate);
    row('kids', 'dw', '🐉 דרימוורקס ואילומינישן', all.filter(function (x) { return studio(x, /dreamworks|illumination/i) && anim(x); }), rate);
    // genres in Hebrew: for films and for series separately, the biggest first
    [['movies', mv], ['series', sr]].forEach(function (p) {
      var cnt = {};
      p[1].forEach(function (x) { (x.Genres || []).forEach(function (n) { cnt[n] = (cnt[n] || 0) + 1; }); });
      Object.keys(cnt).filter(function (n) { return !/^(animation|family|kids|children)$/i.test(n); })
        .sort(function (a, b) { return cnt[b] - cnt[a]; }).slice(0, 12)
        .forEach(function (n) { row(p[0], 'g-' + p[0] + n, jfGenre(n), p[1].filter(function (x) { return (x.Genres || []).indexOf(n) >= 0; }), rate); });
    });
    row('movies', 'all-mv', '🎬 כל הסרטים', mv, function (a, b) { return (a.SortName || a.Name || '').localeCompare(b.SortName || b.Name || ''); }, 1);
    row('series', 'all-sr', '📺 כל הסדרות', sr, function (a, b) { return (a.SortName || a.Name || '').localeCompare(b.SortName || b.Name || ''); }, 1);
    return T;
  }
  function jfChildren(it) {
    var u = '/Users/' + jf.u;
    var p = it.jf.type === 'Series' ? jfReq('GET', '/Shows/' + it.jf.id + '/Episodes?UserId=' + jf.u + JF_FIELDS)
      : it.jf.type === 'Season' ? jfReq('GET', '/Shows/' + (it.jf.series || it.jf.id) + '/Episodes?UserId=' + jf.u + '&SeasonId=' + it.jf.id + JF_FIELDS)
      : jfReq('GET', u + '/Items?ParentId=' + it.jf.id + '&SortBy=IsFolder,SortName' + JF_FIELDS);
    return p.then(function (r) {
      var eps = (r.Items || []).map(jfItem);
      // carry on with the first episode not watched to the end
      var i = eps.findIndex(function (e) { return e.pct && e.pct < 95; });
      if (i < 0) { var last = -1; (r.Items || []).forEach(function (x, k) { if (x.UserData && x.UserData.Played) last = k; }); i = last + 1 < eps.length ? last + 1 : 0; }
      setTimeout(function () { if (vodProg === it) { vodE = Math.max(0, i); vodEF = 0; renderEps(); } }, 0);
      return eps;
    }).catch(function (e) { jfFail(e); throw e; });
  }
  function jfSearch(q) {
    var gen = ++vodGen;
    vodRows = [{ k: 'q', title: '🔎 מחפש "' + q + '"…', items: [] }].concat(vodBase); renderVod();
    jfReq('GET', '/Users/' + jf.u + '/Items?searchTerm=' + encodeURIComponent(q) + '&Recursive=true&IncludeItemTypes=Movie,Series,Episode,Video,MusicVideo&Limit=80' + JF_FIELDS).then(function (r) {
      if (gen !== vodGen || vodQ !== q) return;
      var hits = (r.Items || []).map(jfItem);
      vodRows = [{ k: 'q', title: hits.length ? '🔎 "' + q + '"' : '🔎 לא נמצא "' + q + '"', items: hits }].concat(vodBase);
      vodR = 0; vodC = 0; renderVod();
    }).catch(function () {});
  }
  // play: the best picture this TV can show. What the TV can decode is checked first and told to the server:
  //  - 4K HEVC (Blu-ray remux) on a TV that plays it: the picture is sent as is (no conversion), only the sound
  //    (TrueHD / DTS-HD) is turned into one the TV knows — full quality, almost no work for the server;
  //  - otherwise the server converts to H.264 at full resolution, up to 120 Mb/s (with its hardware acceleration).
  // TVs sometimes say they can play HEVC and then show no picture: if no picture comes within a few seconds the app
  // switches to the converted stream by itself, at the same moment of the film, and remembers it for this TV.
  function jfCaps() {
    var mem = load('tv.jf.caps', {}) || {}, ms = window.MediaSource;
    var t = function (m) { try { return !!(ms && ms.isTypeSupported(m)); } catch (e) { return false; } };
    if (isIOS) t = function (m) { try { return video.canPlayType(m) !== ''; } catch (e) { return false; } };      // an iPhone has no MediaSource: its own player is asked
    return { hevc: !mem.nohevc && t('video/mp4; codecs="hvc1.2.4.L153.B0"'), ac3: t('audio/mp4; codecs="ac-3"'), eac3: t('audio/mp4; codecs="ec-3"') };
  }
  function jfUrl(id, sess, direct) {
    var c = jfCaps(), hevc = direct && c.hevc, aud = 'aac,mp3' + (c.ac3 ? ',ac3' : '') + (c.eac3 ? ',eac3' : '');
    return jf.s + '/Videos/' + id + '/master.m3u8?MediaSourceId=' + id + '&DeviceId=' + jfDev + '&PlaySessionId=' + sess + '&api_key=' + jf.t + '&ApiKey=' + jf.t +
      '&VideoCodec=' + (hevc ? 'hevc,h264' : 'h264') + '&AudioCodec=' + aud + '&MaxStreamingBitrate=120000000&TranscodingMaxAudioChannels=' + (c.ac3 || c.eac3 ? 6 : 2) +
      '&SegmentContainer=' + (hevc ? 'mp4' : 'ts') + '&MinSegments=1&BreakOnNonKeyFrames=true&EnableAutoStreamCopy=true&AllowVideoStreamCopy=true&AllowAudioStreamCopy=true';
  }
  // the server itself says how to play this file on this TV (its own address for the stream, right for its version);
  // if it can't be asked, the standard address is used
  // how fast the line from the server to this TV really is (a server at someone's home sends far less than a 4K file
  // needs): measured once, then the server is asked for a stream that fits — it converts down when the file is too big
  var jfBps = 0, jfBpsAt = 0;
  function jfSpeed() {
    if (jfBps && Date.now() - jfBpsAt < 15 * 60000) return Promise.resolve(jfBps);
    return new Promise(function (res) {
      var x = new XMLHttpRequest(), t0 = Date.now(), size = 3000000, done = false;
      var fin = function (b) { if (done) return; done = true; jfBps = b; jfBpsAt = Date.now(); dlog('jf speed ' + Math.round(b / 1e6) + ' Mb/s'); res(b); };
      x.open('GET', jf.s + '/Playback/BitrateTest?Size=' + size, true); x.responseType = 'arraybuffer'; x.timeout = 9000;
      x.setRequestHeader('Authorization', jfAuth(jf.t)); x.setRequestHeader('X-Emby-Authorization', jfAuth(jf.t)); x.setRequestHeader('X-Emby-Token', jf.t);
      x.onload = function () {
        var n = x.response ? x.response.byteLength : 0, sec = Math.max(0.05, (Date.now() - t0) / 1000);
        fin(x.status === 200 && n > 100000 ? Math.max(2e6, Math.min(120e6, n * 8 / sec * 0.7)) : 15e6);
      };
      x.ontimeout = function () { fin(4e6); };                                   // not even 3 MB in 9 s: a slow line
      x.onerror = function () { fin(15e6); };
      x.send();
    });
  }
  function jfStream(id, sess, direct, want) {
    return jfSpeed().then(function (br) { if (jfL.on) jfLoad('מבקש את הסרט מהשרת…'); return jfStream2(id, sess, direct, Math.round(br), want); });
  }
  // which sound and which subtitles: kids' films play dubbed into Hebrew when the file has it; anything not in
  // Hebrew gets Hebrew subtitles when the file has them; the viewer can change both from the time bar
  function isHebS(x) { return /^(he|heb|iw|hebrew)$/i.test(x.Language || '') || /עברית|hebrew/i.test(x.DisplayTitle || x.Title || ''); }
  function jfIsKid(it) {
    var g = (it && it.jf && it.jf.genres) || [];
    return g.some(function (n) { return /^(animation|family|kids|children)$/i.test(n); });
  }
  // The ways a film can reach the TV's own player, the quickest first:
  //   file   – the film's own file, as it is: the server prepares nothing, starts at once, moves at once
  //   repack – same picture, the server only changes the box and the sound (sound the TV can't play, other language)
  //   conv   – the server converts it to H.264
  // What didn't work on this TV (while a later way did) is remembered and skipped the next time.
  function isNat(d) { return d === 'native' || d === 'repack'; }
  function jfWayKey(how, src) { return how + '|' + (how === 'file' ? src.box + '|' : '') + src.v + '|' + (how === 'file' ? src.a : ''); }
  function jfSrc(st) {
    var all = st.streams || [], v = all.filter(function (x) { return x.Type === 'Video'; })[0] || {}, au = all.filter(function (x) { return x.Type === 'Audio'; });
    var a = au.filter(function (x) { return x.Index === st.a; })[0] || au[0] || {};
    var box = /mkv|matroska/i.test(st.box) ? 'mkv' : /mp4|m4v|mov/i.test(st.box) ? 'mp4' : /^(mpeg)?ts$/i.test(st.box || '') ? 'ts' : '';
    return { box: box, v: (v.Codec || '').toLowerCase() + (v.BitDepth > 8 ? '10' : ''), a: (a.Codec || '').toLowerCase(), first: !au[0] || a.Index === au[0].Index, none: !au.length };
  }
  function jfStream2(id, sess, direct, br, want) {
    return jfStream2a(id, sess, direct, br, want).then(function (st) {
      st.direct = direct; st.how = isNat(direct) ? 'repack' : 'conv';
      if (!isNat(direct) || !st.streams) return st;
      var src = st.src = jfSrc(st), bad = load('tv.jf.ways', {}) || {};
      Object.keys(bad).forEach(function (k) { if (Date.now() - bad[k] > 14 * 864e5) delete bad[k]; });      // give it another chance after two weeks
      var sound = src.none || (NV && NV.kind === 'android' ? /^(aac|ac3|eac3|mp3|flac|opus|vorbis)$/ : /^(aac|ac3|eac3|mp3)$/).test(src.a);
      var why = !src.box ? 'box ' + st.box : !/^(h264|hevc|hevc10)$/.test(src.v) ? 'picture ' + src.v : !sound ? 'sound ' + src.a : !src.first ? 'other language' :
        st.s >= 0 && !st.sub ? 'picture subtitles' : st.rate > br / 0.7 * 0.9 ? 'line too slow for ' + Math.round(st.rate / 1e6) + 'Mb/s' : bad[jfWayKey('file', src)] ? 'failed here before' : '';
      if (direct === 'native' && !why) {
        st.how = 'file'; st.url = jf.s + '/Videos/' + id + '/stream.' + src.box + '?static=true&mediaSourceId=' + (st.ms || id) + '&playSessionId=' + st.sess + '&api_key=' + jf.t + '&ApiKey=' + jf.t;
      } else if (bad[jfWayKey('repack', src)]) {
        dlog('jf way: converting (repack failed here before)');
        return jfStream2a(id, st.sess, false, br, { a: st.a, s: st.s }).then(function (c) { c.direct = false; c.how = 'conv'; c.src = src; c.heb = st.heb; return c; });
      }
      dlog('jf way: ' + st.how + ' · ' + src.box + ' ' + src.v + ' ' + src.a + ' ' + Math.round(st.rate / 1e6) + 'Mb/s' + (st.how === 'file' ? '' : ' · not the file: ' + (why || 'asked')));
      return st;
    });
  }
  function jfWorked(ch) {
    if (!ch.jfFailed || !ch.jfFailed.length) return;
    var bad = load('tv.jf.ways', {}) || {}; ch.jfFailed.forEach(function (k) { bad[k] = Date.now(); }); save('tv.jf.ways', bad); ch.jfFailed = null;
  }
  // ---- a jump inside a film that gets stuck ----
  // the player's own jump gets 3.5 seconds; then the film is opened again right at that moment; then, the repacked
  // stream from there (its pieces are short, so a jump needs no reading through the file). What worked is remembered
  var jw = null;
  function jumpKey(ch) { return ch.jfSrc ? jfWayKey(ch.jfHow, ch.jfSrc) : ''; }
  function jumpWatch(ch, t) {
    if (!ch || !ch.jfNative || ch.jfHow === 'conv') { jw = null; return; }
    var mem = load('tv.jf.jump', {}) || {}, known = mem[jumpKey(ch)] === 'stay' ? 'stay' : '', again = mem.tv === 'reopen';      // learnt once for the whole TV
    jw = { id: ch.jfId, t: t, t0: Date.now(), at: Date.now(), step: 0, last: null, ok: 0, only: known === 'stay' };
    if (again && NV && !isWebOS) { jw.step = 1; jumpReopen(ch); return true; }
  }
  function jumpReopen(ch) {
    dlog('jump: opening again at ' + Math.round(jw.t)); jw.at = Date.now();
    try { NV.play(ch.sources[0], Math.max(1, jw.t)); nat.st = NV.state(); } catch (e) { dlog('jump ' + e); }
  }
  setInterval(function () {
    var ch = current; if (!jw) return;
    if (!ch || ch.jfId !== jw.id || mode !== 'player' || nat.st && nat.st.want === false) { jw = null; return; }
    var p = video.currentTime || 0, d = jw.last == null ? 0 : p - jw.last; jw.last = p;
    if (!video.paused && video.readyState >= 3 && d > 0.1 && d < 2) jw.ok++; else jw.ok = 0;
    if (jw.ok >= 2) {
      dlog('jump: ' + ['own', 'opened again', 'repacked'][jw.step] + ' ' + ((Date.now() - jw.t0) / 1000).toFixed(1) + 's');
      if (jw.step === 1) { var m = load('tv.jf.jump', {}) || {}; m.tv = 'reopen'; save('tv.jf.jump', m); }
      ch.jfBack = null; jw = null; return;
    }
    var wait = Date.now() - jw.at, how = ch.jfHow;
    if (jw.step === 0 && wait > (how === 'file' ? 3500 : 12000)) {
      if (NV && !isWebOS) { jw.step = 1; jumpReopen(ch); } else if (how === 'file' && !jw.only) { jw.step = 2; jw.at = Date.now(); filmNext(ch, 'jump'); } else jw = null;
    } else if (jw.step === 1 && wait > 8000) {
      var m1 = load('tv.jf.jump', {}) || {}; if (m1.tv) { delete m1.tv; save('tv.jf.jump', m1); }
      if (how === 'file' && !jw.only) { jw.step = 2; jw.at = Date.now(); filmNext(ch, 'jump'); } else jw = null;
    }
  }, 400);
  // this way didn't work in the TV's player: the next one, from the same moment of the film
  function filmNext(ch, why) {
    if (ch.jfMoving) return; ch.jfMoving = true;
    if (ch.jfBack && ch.jfHow === 'repack') {                     // it was only for a jump, and it doesn't start: back to the file, which did play
      var b = Object.assign({}, ch.jfBack.ch, { jfMoving: false, natAt: 0 }), bt = ch.jfBack.t, mj = load('tv.jf.jump', {}) || {};
      dlog('jump: repacked does not start here — back to the file'); mj[jumpKey(b)] = 'stay'; save('tv.jf.jump', mj); jw = null;
      nat.on = false; nat.pending = null; try { if (NV) NV.stop(); } catch (e) {} shimOff(); natMark(false); clearInterval(natPoll);
      play(b, [b], false); if (bt > 2) seekWhenReady(b, bt); return;
    }
    var jumping = jw && jw.id === ch.jfId && ch.jfHow === 'file' ? jw : null; if (jumping) jw.step = 2;
    var at = jumping ? jumping.t : Math.max(video.currentTime || 0, nat.on ? 0 : ch.natAt || 0), how = ch.jfHow || 'repack';
    dlog('film: ' + how + ' failed (' + why + ')');
    var failed = (ch.jfFailed || []).concat(ch.jfSrc && how !== 'conv' ? [jfWayKey(how, ch.jfSrc)] : []);
    nat.on = false; nat.pending = null; try { if (NV) NV.stop(); } catch (e) {} shimOff(); natMark(false); clearInterval(natPoll);
    var page = how === 'conv', d = how === 'file' ? 'repack' : page ? jfCaps().hevc : false;
    if (page) jfNoNative[ch.jfId] = 1;
    jfLoad('מנסה דרך אחרת לפתוח את הסרט…');
    jfStream(ch.jfId, ch.jfSess, d, { a: ch.jfA, s: ch.jfS }).then(function (st) {
      if (current !== ch) return;
      var c2 = Object.assign({}, ch, { jfMoving: false, natAt: 0, jfNative: !page, lgWeb: page && isWebOS, jfDirect: page ? d : st.direct, jfHow: st.how, jfFailed: failed, jfBack: jumping ? { ch: ch, t: at } : null, sources: [st.url], jfSub: st.sub || ch.jfSub });
      play(c2, [c2], false); if (at > 2) seekWhenReady(c2, at);
    }).catch(function () { jfLoadOff(); toast('הסרט לא נפתח'); });
  }
  function jfStream2a(id, sess, direct, br, want) {
    want = want || {};
    return jfStream3(id, sess, direct, br, want.a != null ? want.a : null, want.s != null && want.s >= 0 ? want.s : null).then(function (st) {
      st.id = id;
      var all = st.streams || [];
      jfTextSubs[id] = {}; all.forEach(function (x) { if (x.Type === 'Subtitle' && isTextSub(x)) jfTextSubs[id][x.Index] = 1; });
      var aud = all.filter(function (x) { return x.Type === 'Audio'; }), subs = all.filter(function (x) { return x.Type === 'Subtitle'; });
      st.audio = aud; st.subs = subs;
      if (want.a != null || want.s != null) { st.a = want.a; st.s = want.s; return jfSubFor2(st, want.s); }
      var heb = aud.filter(isHebS)[0], cur = aud.filter(function (x) { return x.IsDefault; })[0] || aud[0];
      var a = null;
      if (heb && aud.length > 1 && !heb.IsDefault && jfIsKid(want.it)) a = heb.Index;              // kids: dubbed
      var spoken = a != null ? heb : cur, hs = subs.filter(isHebS).filter(function (x) { return !x.IsForced; })[0];
      var sIdx = spoken && isHebS(spoken) ? -1 : hs ? hs.Index : -1;                               // not Hebrew: Hebrew subtitles
      if (a == null && sIdx < 0) { st.a = cur ? cur.Index : null; st.s = -1; return st; }
      if (a == null && jfTextSubs[id][sIdx]) { st.a = cur ? cur.Index : null; st.s = sIdx; return jfSubFor2(st, sIdx); }   // text subtitles: our own, same stream
      return jfStream3(id, st.sess, direct, br, a, sIdx >= 0 ? sIdx : null).then(function (s2) {
        s2.id = id; s2.audio = aud; s2.subs = subs; s2.a = a != null ? a : cur && cur.Index; s2.s = sIdx; s2.heb = a != null;
        return jfSubFor2(s2, sIdx);
      }).catch(function () { st.a = cur ? cur.Index : null; st.s = -1; return st; });
    });
  }
  // text subtitles come as a separate file; picture ones (or when there's no file) the server draws into the film
  function isTextSub(x) { return x && (x.IsTextSubtitleStream || /subrip|srt|ass|ssa|vtt|webvtt|mov_text|text/i.test(x.Codec || '')) && !/pgs|dvd|dvb|vobsub/i.test(x.Codec || ''); }
  function jfSubFor2(st, sIdx) {
    if (sIdx == null || sIdx < 0) return st;
    var m = (st.streams || []).filter(function (x) { return x.Index === sIdx; })[0];
    if (m) dlog('subs: ' + (isTextSub(m) ? 'own (text ' + (m.Codec || '') + ')' : 'burned by server (picture ' + (m.Codec || '') + ')'));
    if (isTextSub(m)) { st.sub = { url: jf.s + '/Videos/' + st.id + '/' + (st.ms || st.id) + '/Subtitles/' + sIdx + '/0/Stream.vtt?api_key=' + jf.t, idx: sIdx }; return st; }
    if (m && m.DeliveryUrl && /external/i.test(m.DeliveryMethod || '')) st.sub = { url: m.DeliveryUrl.charAt(0) === '/' ? jf.s + m.DeliveryUrl : m.DeliveryUrl, idx: sIdx };
    return st;
  }
  function jfStream3(id, sess, direct, br, aIdx, sIdx) {
    if (sIdx != null && jfTextSubs[id] && jfTextSubs[id][sIdx]) sIdx = null;
    // a phone: the picture as it is when it can show it; when the server has to convert, 1080p at a rate it can keep up with
    var phone = isTouch && !isNat(direct), line = br; if (phone) br = !(direct && jfCaps().hevc) ? Math.min(br, 12e6) : br >= 100e6 ? 400e6 : br;
    // the TV's own player takes the film as it is (HEVC/4K, surround sound): the server only repacks it, fast
    var c = isNat(direct) ? { hevc: true, ac3: true, eac3: true } : jfCaps(), hevc = direct && c.hevc, aud = 'aac,mp3' + (c.ac3 ? ',ac3' : '') + (c.eac3 ? ',eac3' : '');
    var prof = { Name: 'Hila TV', MaxStreamingBitrate: br, MaxStaticBitrate: br, MusicStreamingTranscodingBitrate: 384000,
      DirectPlayProfiles: [], ContainerProfiles: [], ResponseProfiles: [],
      CodecProfiles: [{ Type: 'Video', Codec: 'h264', Conditions: [
        { Condition: 'LessThanEqual', Property: 'VideoBitDepth', Value: '8', IsRequired: true },
        { Condition: 'EqualsAny', Property: 'VideoProfile', Value: 'high|main|baseline|constrained baseline', IsRequired: true },
        { Condition: 'LessThanEqual', Property: 'VideoLevel', Value: '51', IsRequired: false }].concat(phone && !hevc ? [{ Condition: 'LessThanEqual', Property: 'Width', Value: '1920', IsRequired: false }] : []) }],
      TranscodingProfiles: [{ Container: hevc && !(isNat(direct) && (isTizen || isTizenUA || isWebOS)) ? 'mp4' : 'ts', Type: 'Video', VideoCodec: hevc ? 'hevc,h264' : 'h264', AudioCodec: aud, Context: 'Streaming', Protocol: 'hls',
        MaxAudioChannels: isNat(direct) ? '6' : (c.ac3 || c.eac3) ? '6' : '2', MinSegments: '1', BreakOnNonKeyFrames: true }],
      SubtitleProfiles: [{ Format: 'vtt', Method: 'External' }, { Format: 'srt', Method: 'External' }, { Format: 'ass', Method: 'Encode' }, { Format: 'pgssub', Method: 'Encode' }] };
    return jfReq('POST', '/Items/' + id + '/PlaybackInfo?UserId=' + jf.u + '&IsPlayback=true&AutoOpenLiveStream=true&MaxStreamingBitrate=' + br + '&EnableDirectPlay=false&EnableDirectStream=false&EnableTranscoding=true&AllowVideoStreamCopy=true&AllowAudioStreamCopy=true' + (aIdx != null ? '&AudioStreamIndex=' + aIdx : '') + (sIdx != null ? '&SubtitleStreamIndex=' + sIdx : ''),
      { DeviceProfile: prof, UserId: jf.u, MaxStreamingBitrate: br, PlaySessionId: sess, AudioStreamIndex: aIdx != null ? aIdx : undefined, SubtitleStreamIndex: sIdx != null ? sIdx : undefined }).then(function (r) {
        var ms = r && r.MediaSources && r.MediaSources[0];
        if (r && r.ErrorCode) throw { code: r.ErrorCode };
        if (!ms || !ms.TranscodingUrl) throw { code: 'NoUrl' };
        var u = ms.TranscodingUrl; if (u.charAt(0) === '/') u = jf.s + u;
        var tr = /TranscodeReasons=([^&]+)/.exec(u), vc = /VideoCodec=([^&]+)/.exec(u), cp = /AllowVideoStreamCopy=([^&]+)/i.exec(u);
        dlog('jf: ' + (isNat(direct) ? 'TV player' : direct ? 'page, hevc ok' : 'page, h264') + ' · ' + Math.round(br / 1e6) + 'Mb/s · video ' + (vc ? decodeURIComponent(vc[1]) : '?') +
          ' · ' + (tr ? 'converting: ' + decodeURIComponent(tr[1]) : 'no conversion'));
        if (u.indexOf('api_key=') < 0 && u.indexOf('ApiKey=') < 0) u += (u.indexOf('?') < 0 ? '?' : '&') + 'ApiKey=' + jf.t + '&api_key=' + jf.t;
        if (phone && hevc && ms.Bitrate > br) { dlog('jf: the file (' + Math.round(ms.Bitrate / 1e6) + 'Mb/s) is more than the line carries'); return jfStream3(id, sess, false, line, aIdx, sIdx).then(function (c) { c.conv = true; return c; }); }
        return { url: u, sess: r.PlaySessionId || sess, streams: ms.MediaStreams || [], ms: ms.Id || id, box: ms.Container || '', rate: ms.Bitrate || 0 };
      }).catch(function (e) {
        dlog('jf PlaybackInfo: ' + (e && (e.code || e.status)));
        if (e && e.code && e.code !== 'NoUrl') throw e;                       // the server refused (e.g. not allowed to play): say so
        if (aIdx != null || sIdx != null) throw e;
        return { url: jfUrl(id, sess, direct).replace('MaxStreamingBitrate=120000000', 'MaxStreamingBitrate=' + br), sess: sess };
      });
  }
  // while a film is on its way: a spinner, what is happening now, the seconds, and how to cancel — never a dark screen
  var jfL = { on: false, t0: 0, msg: '' };
  function jfLoad(msg) {
    if (!jfL.on) jfL.t0 = Date.now();
    dlog('load: ' + msg);
    jfL.on = true; jfL.msg = msg; jfLoadPaint();
  }
  // Hebrew subtitles from the server: loaded as a file and shown on the film
  // subtitles drawn by the app itself (right-to-left, centred, big) — the same on every TV and with any player
  var jfSubFor = null, subCues = [], subShown = '';
  function vttTime(t) { var p = t.trim().replace(',', '.').split(':'); var s = 0; for (var i = 0; i < p.length; i++) s = s * 60 + parseFloat(p[i]); return s; }
  function parseSubs(txt) {
    var out = [], blocks = txt.replace(/\r/g, '').split(/\n\s*\n/);
    blocks.forEach(function (b) {
      var ls = b.split('\n'), k = -1;
      for (var i = 0; i < ls.length; i++) if (ls[i].indexOf('-->') > 0) { k = i; break; }
      if (k < 0) return;
      var tt = ls[k].split('-->'), text = ls.slice(k + 1).join('\n').replace(/<[^>]+>/g, '').replace(/\{\\[^}]*\}/g, '').trim();
      text = text.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '');      // stray direction marks inside the file
      if (text) out.push({ a: vttTime(tt[0]), b: vttTime(tt[1].trim().split(/\s+/)[0]), t: text });
    });
    return subsUnflip(out);
  }
  // Many Hebrew subtitle files were written for old players: the punctuation typed at the wrong end of the line
  // (".שלום" , "?מה זה -"). If that's how most of the file is, every line is put right. A normal file isn't touched.
  function subsUnflip(cues) {
    var HE = /[\u0590-\u05ff]/, flipped = 0, normal = 0;
    cues.forEach(function (c) { c.t.split('\n').forEach(function (l) {
      l = l.trim(); if (!HE.test(l)) return;
      if (/^[?!,:;]|^\.(?!\.)/.test(l) || /[^-]\s?-$/.test(l)) flipped++;
      if (/[?!,:;.]$/.test(l) || /^-/.test(l)) normal++;
    }); });
    if (flipped <= normal) return cues;
    var rev = function (x) { return x.split('').reverse().join(''); };
    cues.forEach(function (c) { c.t = c.t.split('\n').map(function (l) {
      if (!HE.test(l)) return l;
      var m = /^([\s.,?!:;"\-\u2026]*)([\s\S]*?)([\s.,?!:;"\-\u2026]*)$/.exec(l);
      return (rev(m[3]) + m[2] + rev(m[1])).trim();
    }).join('\n'); });
    return cues;
  }
  function jfSubs() {
    var ch = current;
    if (!ch || !ch.jfSub) { subCues = []; jfSubFor = null; subPaint(''); return; }
    if (jfSubFor === ch.jfSub) return;
    jfSubFor = ch.jfSub; subCues = []; var sub = ch.jfSub;
    var x = new XMLHttpRequest(); x.open('GET', sub.url, true); x.timeout = 20000;
    x.setRequestHeader('X-Emby-Token', jf.t); x.setRequestHeader('Authorization', jfAuth(jf.t));
    x.onload = function () { if (x.status === 200 && current && current.jfSub === sub) subCues = parseSubs(x.responseText); };
    x.send();
  }
  window.tvSubsTest = function (vtt) { subShown = null; subPaint(parseSubs(vtt)[0].t); return [].slice.call(document.querySelectorAll('#subs span')); };   // for the tests
  function subPaint(t) {
    if (t === subShown) return; subShown = t;
    var el = $('subs'); el.innerHTML = t ? '<div class="sb">' + t.split('\n').map(function (l) {
      return '<div dir="' + (/[\u0590-\u05ff\u0600-\u06ff]/.test(l) ? 'rtl' : 'ltr') + '"><span>' + esc(l) + '</span></div>'; }).join('') + '</div>' : '';
  }
  setInterval(function () {
    var ch = current;
    if (!ch || !ch.jfSub || !subCues.length || mode !== 'player' || mirOn()) { subPaint(''); return; }      // on a television through AirPlay / Chromecast: it draws them
    var t = video.currentTime - subShift, txt = '';
    for (var i = 0; i < subCues.length; i++) { var c = subCues[i]; if (t >= c.a && t <= c.b) { txt = (txt ? txt + '\n' : '') + c.t; } else if (c.a > t) break; }
    subPaint(txt);
  }, 200);
  video.addEventListener('loadedmetadata', function () { jfSubs(); });
  setInterval(function () { if (current && current.jfSub !== jfSubFor) jfSubs(); }, 1000);
  // ---- next episode: near the end of an episode a card counts down and the next one starts by itself ----
  var jfNext = null;
  function jfNextCheck() {
    var ch = current, it = ch && ch.jfIt;
    if (!it || !it.jf || it.jf.type !== 'Episode' || mode !== 'player' || !video.duration) return;
    var left = video.duration - video.currentTime;
    if (!jfNext || jfNext.for !== ch.jfId) {
      jfNext = { for: ch.jfId, item: null, asked: false, show: false, cancelled: false };
    }
    if (left > 45 || jfNext.cancelled) { if (jfNext.show && left > 45) jfNextHide(); return; }
    if (!jfNext.asked) {
      jfNext.asked = true;
      var n = jfNext;
      // the next one: from the episodes on screen, else asked from the server
      var i = vodEps.indexOf(it);
      if (i >= 0 && vodEps[i + 1]) n.item = vodEps[i + 1];
      else if (it.jf.seriesId) jfReq('GET', '/Shows/' + it.jf.seriesId + '/Episodes?UserId=' + jf.u + '&StartItemId=' + it.jf.id + '&Limit=2' + JF_FIELDS).then(function (r) {
        var l = (r.Items || []).filter(function (x) { return x.Id !== it.jf.id; }); if (l[0]) n.item = jfItem(l[0]);
      }).catch(function () {});
    }
    if (!jfNext.item) return;
    if (left <= 20 && !jfNext.show) { jfNext.show = true; jfNext.t0 = Date.now(); }
    if (jfNext.show) {
      var sec = Math.max(0, 10 - Math.floor((Date.now() - jfNext.t0) / 1000));
      var nj = jfNext.item.jf, el = $('jfnext');
      el.classList.remove('hidden');
      el.innerHTML = '<img src="' + esc(jfNext.item.img) + '" alt=""><div class="jn-t"><small>הפרק הבא</small><b>' + (nj.season != null ? 'עונה ' + nj.season + ' · ' : '') + (nj.idx != null ? 'פרק ' + nj.idx : '') + '</b><span>' + esc(nj.name || jfNext.item.t) + '</span>' +
        '<div class="jn-go"><i style="width:' + ((10 - sec) * 10) + '%"></i><em>▶ OK — מתחיל ' + (sec ? 'בעוד ' + sec : 'עכשיו') + '</em></div><div class="jn-k">חזור — להישאר כאן</div></div>';
      if (sec === 0 || video.ended) jfNextGo();
    }
  }
  function jfNextHide() { if (jfNext) jfNext.show = false; $('jfnext').classList.add('hidden'); }
  function jfNextCancel() { if (jfNext) jfNext.cancelled = true; jfNextHide(); }
  function jfNextGo() {
    var n = jfNext && jfNext.item; jfNextHide(); if (jfNext) jfNext.cancelled = true;
    if (!n) return;
    var i = vodEps.indexOf(n); if (i >= 0) vodE = i;
    saveVodPos(); jfPlay(n, n.t);
  }
  setInterval(jfNextCheck, 500);
  video.addEventListener('ended', function () { if (jfNext && jfNext.item && !jfNext.cancelled) jfNextGo(); });
  // ---- sound & subtitles picker ----
  var lang = null;
  function langName(x) {
    var n = x.DisplayTitle || x.Title || x.Language || ('#' + x.Index);
    var L = { heb: 'עברית', he: 'עברית', eng: 'אנגלית', en: 'אנגלית', ara: 'ערבית', rus: 'רוסית', fre: 'צרפתית', fra: 'צרפתית', spa: 'ספרדית', ger: 'גרמנית', deu: 'גרמנית', ita: 'איטלקית', jpn: 'יפנית', kor: 'קוריאנית', chi: 'סינית', zho: 'סינית' };
    var l = L[(x.Language || '').toLowerCase()];
    return l ? l + (x.Type === 'Audio' && x.Channels > 2 ? ' · ' + (x.Channels === 6 ? '5.1' : x.Channels === 8 ? '7.1' : x.Channels + 'ch') : '') + (x.IsForced ? ' · מאולצות' : '') : n;
  }
  function langOpen() {
    var ch = current; if (!ch || !ch.jfId) return;
    lang = { col: (ch.jfAudio || []).length > 1 ? 0 : 1, i: 0 };
    langPaint();
  }
  function langCols() {
    var ch = current;
    return [(ch.jfAudio || []).map(function (x) { return { n: langName(x), v: x.Index, on: x.Index === ch.jfA }; }),
      [{ n: 'כבוי', v: -1, on: !(ch.jfS >= 0) }].concat((ch.jfSubs || []).map(function (x) { return { n: langName(x), v: x.Index, on: x.Index === ch.jfS }; })), ch.jfSub ? subOpts() : []];
  }
  function langPaint() {
    var el = $('langpick'); if (!lang) { el.classList.add('hidden'); return; }
    var c = langCols();
    el.classList.remove('hidden');
    el.innerHTML = '<div class="lp-box">' + ['🔊 שמע', '💬 כתוביות', '⚙ תצוגה ' + subShiftText()].map(function (t, ci) {
      if (!c[ci].length || (ci === 0 && c[0].length < 2)) return '';
      return '<div class="lp-col"><h4>' + icTitle(t) + '</h4>' + c[ci].map(function (o, i) {
        return '<b data-c="' + ci + '" data-i="' + i + '" class="' + (o.on ? 'on ' : '') + (lang.col === ci && lang.i === i && !isTouch ? 'f' : '') + '">' + (o.on ? '✓ ' : '') + esc(o.n) + '</b>';
      }).join('') + '</div>';
    }).join('') + '<div class="lp-h">OK — בחירה · חזור — סגירה</div></div>';
  }
  function langKey(k) {
    var c = langCols(), col = c[lang.col];
    if (k === K.UP) lang.i = Math.max(0, lang.i - 1);
    else if (k === K.DOWN) lang.i = Math.min(col.length - 1, lang.i + 1);
    else if (k === K.LEFT || k === K.RIGHT) {
      var nc = lang.col, st = k === K.LEFT ? 1 : -1; do { nc += st; } while (c[nc] && !(nc === 0 ? c[0].length > 1 : c[nc].length)); if (c[nc]) { lang.col = nc; lang.i = 0; }
    }
    else if (k === K.ENTER) { langPick(lang.col, lang.i); return; }
    else if (k === K.BACK_TIZEN || k === K.BACK_ESC || k === K.BACKSPACE) { lang = null; langPaint(); return; }
    langPaint();
  }
  function langPick(ci, i) {
    var ch = current, o = langCols()[ci][i]; if (ci === 2) { if (o) o.act(); langPaint(); return; } lang = null; langPaint();
    if (!ch || !o || o.on) return;
    var want = { a: ci === 0 ? o.v : ch.jfA, s: ci === 1 ? o.v : ch.jfS };
    // a text subtitle file already offered for this stream: just show/hide it, no restart
    if (ci === 1) {
      var m = (ch.jfSubs || []).filter(function (x) { return x.Index === o.v; })[0];
      if (o.v < 0 && ch.jfSub && !ch.jfSubBurn) { ch.jfS = -1; ch.jfSub = null; jfSubs(); toast('כתוביות כבויות'); return; }
      if (m && isTextSub(m) && !ch.jfSubBurn) { ch.jfS = o.v; ch.jfSub = { url: jf.s + '/Videos/' + ch.jfId + '/' + (ch.jfMs || ch.jfId) + '/Subtitles/' + o.v + '/0/Stream.vtt?api_key=' + jf.t, idx: o.v }; jfSubs(); toast('כתוביות: ' + o.n); return; }
    }
    var at = video.currentTime || 0;
    toast(ci === 0 ? 'שמע: ' + o.n : o.v < 0 ? 'כתוביות כבויות' : 'כתוביות: ' + o.n); jfLoad('מחליף…');
    jfSpeed().then(function (br) { return jfStream2(ch.jfId, ch.jfSess, ch.jfDirect === 'repack' ? 'native' : ch.jfDirect, Math.round(br), want); }).then(function (st) {
      if (current !== ch) return;
      var ch2 = Object.assign({}, ch, { natAt: 0, jfDirect: ch.jfNative ? st.direct : ch.jfDirect, jfHow: st.how, jfSrc: st.src || ch.jfSrc, sources: [st.url], jfA: want.a, jfS: want.s, jfSub: st.sub || null, jfSubBurn: want.s >= 0 && !st.sub });
      play(ch2, [ch2], false); if (at > 2) seekWhenReady(ch2, at);
    }).catch(function () { jfLoadOff(); toast('השרת לא הצליח להחליף'); });
  }
  function jfLoadOff() { jfL.on = false; jfL.t0 = 0; $('jfload').classList.add('hidden'); document.body.classList.remove('jfl'); }
  function jfLoadPaint() {
    var el = $('jfload'), asking = !$('vod-ask').classList.contains('hidden');
    el.classList.toggle('hidden', !jfL.on || asking);
    el.classList.toggle('mini', jfL.on && jfL.t0 - jumpedAt < 5000 && Date.now() - jfL.t0 < 12000 && mode === 'player');   // a jump inside the film: don't cover the picture
    document.body.classList.toggle('jfl', jfL.on && !asking && !el.classList.contains('mini'));
    if (!jfL.on) return;
    var sec = Math.floor((Date.now() - jfL.t0) / 1000);
    $('jl-msg').textContent = jfL.msg;
    $('jl-sec').textContent = sec >= 2 ? sec + ' שניות' : '';
    $('jl-hint').textContent = sec >= 15 ? 'סרט גדול לוקח לשרת יותר זמן להכין — עוד רגע' : '';
    var dg = $('jl-diag');
    if (dg) dg.textContent = sec >= 20 ? ['נגן: ' + (NV ? NV.kind : 'רגיל') + (NV_WHY ? ' · ' + NV_WHY : '')].concat(dbg.filter(function (l) { return /jf|native|avplay|hls|load:|convert|error|stall|speed|probe/i.test(l); }).slice(-7)).join('\n') : '';
    $('jl-title').textContent = (current && current.jfId && current.name) || jfL.title || '';
  }
  setInterval(function () {
    if (!jfL.on) return;
    var playing = mode === 'player' && current && current.jfId && !video.paused && video.readyState >= 3 && video.currentTime > 0.3;
    if (playing && Math.abs(video.currentTime - (jfL.ct || 0)) > 0.2) { jfL.ct = 0; jfLoadOff(); jfWorked(current); return; }
    jfL.ct = video.currentTime;
    var waiting = vodBusy || !$('vod-ask').classList.contains('hidden') || (mode === 'player' && current && current.jfId);
    if (!waiting) { jfLoadOff(); return; }                                  // cancelled (back) or another channel
    jfLoadPaint();
  }, 500);
  video.addEventListener('timeupdate', function () {
    if (!jfL.on || !$('jfload').classList.contains('mini') || video.paused || video.readyState < 3) return;
    var t = video.currentTime, d = t - (jfL.mt || 0); jfL.mt = t;
    if (d > 0.05 && d < 2) { jfLoadOff(); if (current) jfWorked(current); }
  });
  video.addEventListener('waiting', function () { if (current && current.jfId && mode === 'player' && !jfL.on) jfLoad('טוען…'); });
  var jfFromMain = false, jfNoNative = {}, jfTextSubs = {}, jfRemAt = null, jfDrop = false, jfPend = null;
  function jfSlow(id) { var m = load('tv.jf.slow', {}) || {}; return m[id] && Date.now() - m[id] < 7 * 864e5; }
  function jfSlowAdd(id) { var m = load('tv.jf.slow', {}) || {}; m[id] = Date.now(); save('tv.jf.slow', m); }
  function jfKill(sess) {                                           // the server drops what it was preparing for this phone
    if (!jf || !sess) return Promise.resolve();
    return Promise.race([jfReq('DELETE', '/Videos/ActiveEncodings?deviceId=' + encodeURIComponent(jfDev) + '&playSessionId=' + encodeURIComponent(sess)).catch(function () {}), new Promise(function (ok) { setTimeout(ok, 1500); })]);
  }
  function jfAfterKill(ch, go) {
    if (!isTouch) return go();
    killHls(); try { video.removeAttribute('src'); video.load(); } catch (e) {}      // or it would ask for the next piece, and start it again
    return jfKill(ch.jfSess).then(go);
  }
  // the original doesn't start on this phone: how long the server takes for the list and for the first piece — once, then it is converted
  function jfProbe(ch) {
    var u = streamUrl, t0 = Date.now(), c0 = video.currentTime || 0, line = [], did = false, b = '0'; try { if (video.buffered.length) b = (video.buffered.end(video.buffered.length - 1) - c0).toFixed(1); } catch (e) {}
    line.push('state ' + video.readyState + ' net ' + video.networkState + ' buffered ' + b + 's');
    var first = function (x) { return x.split('\n').filter(function (l) { return l && l.charAt(0) !== '#'; })[0]; }, abs = function (x, base) { return new URL(x, base).href; };
    var done = function () { if (did) return; did = true; dlog('probe: ' + line.join(' · ')); if (current === ch && ch.jfDirect && Math.abs((video.currentTime || 0) - c0) < 0.5) jfConvert('stuck', false); };
    setTimeout(function () { if (!did) line.push('no answer in 9s'); done(); }, 9000);
    fetch(u).then(function (q) { return q.text(); }).then(function (m) {
      var inf = /BANDWIDTH=(\d+)/.exec(m), cod = /CODECS="([^"]+)"/.exec(m), vr = /VIDEO-RANGE=(\w+)/.exec(m); line.push((inf ? Math.round(inf[1] / 1e6) + 'Mb/s ' : '') + (cod ? cod[1] : '') + (vr ? ' ' + vr[1] : ''));
      u = abs(first(m), u); return fetch(u);
    }).then(function (q) { return q.text(); }).then(function (m) {
      line.push('list ' + (Date.now() - t0) + 'ms, piece ' + ((/#EXTINF:([\d.]+)/.exec(m) || [])[1] || '?') + 's'); t0 = Date.now(); return fetch(abs(first(m), u));
    }).then(function (q) { var st = q.status; return q.arrayBuffer().then(function (d) { line.push('first piece ' + st + ', ' + (d.byteLength / 1e6).toFixed(1) + 'MB in ' + (Date.now() - t0) + 'ms'); done(); }); }).catch(function (e) { line.push('' + e); done(); });
  }
  function jfPlay(it, title) {
    trailerStop();
    if (vodBusy) return;
    var fromMain = jfFromMain || !!(current && current.fromMain && mode === 'player'), rAt = jfRemAt; jfRemAt = null; jfDrop = false; jfPend = { id: it.jf.id, name: '', at: 0 };
    var id = it.jf.id, sess = Math.random().toString(36).slice(2), nativeOk = !!(((NV && NV.full) || isWebOS) && !isTouch && !jfNoNative[it.jf.id]);
    var direct = nativeOk ? 'native' : jfCaps().hevc;
    var name = it.jf.series ? it.jf.series + ' · ' + title : title;
    vodBusy = true; jfPend.name = name; jfL.title = name; jfL.ct = 0; var jbg = $('jl-bg'), ju = it.bg || it.img || ''; jbg.style.display = ju ? '' : 'none'; if (ju && jbg.getAttribute('src') !== ju) jbg.src = ju; jfLoad('בודק את מהירות החיבור לשרת…');
    if (isTouch && direct && jfSlow(id)) { dlog('jf: the original got stuck on this phone before: converted'); direct = false; }
    jfStream(id, sess, direct, { it: it }).then(function (st) {
      vodBusy = false; if (jfDrop) { jfDrop = false; jfLoadOff(); return; }      // it went to a television meanwhile
      var ch = { key: 'jf:' + jf.u + ':' + id, jfNative: nativeOk, jfIt: it, fromMain: fromMain, jfSub: st.sub || null, jfAudio: st.audio || [], jfSubs: st.subs || [], jfA: st.a, jfS: st.s, jfMs: st.ms, jfHow: st.how, jfSrc: st.src, jfId: id, jfSess: st.sess, jfDirect: nativeOk ? st.direct : !st.conv && direct, name: name, logo: it.img, cats: [], sources: [st.url], quality: '', flags: [], num: '', vod: true, prog: vodProg ? vodProg.t : 'VOD' };
      var saved = vodPos()[ch.key];
      if (!saved && it.jf.pos > 20) saved = { t: Math.floor(it.jf.pos), d: 0 };          // stopped elsewhere (another Jellyfin app)
      if (st.heb) toast('🔊 מדובב לעברית'); else if (st.s >= 0) toast('💬 כתוביות בעברית');
      if (rAt != null) startEpisode(ch, rAt); else if (saved) askResume(ch, saved); else startEpisode(ch, 0);
      jfReq('POST', '/Sessions/Playing', { ItemId: id, PlaySessionId: st.sess, PositionTicks: 0, CanSeek: true, PlayMethod: 'Transcode' }).catch(function () {});
    }).catch(function (e) {
      vodBusy = false; jfLoadOff();
      toast(e && e.code === 'NotAllowed' ? 'למשתמש הזה אין הרשאה לנגן בשרת' : 'השרת לא הצליח להכין את הסרט (' + (e && (e.code || e.status)) + ')');
    });
  }
  // ---- sound but no picture on a live channel (a 4K/HEVC stream this TV's player can't draw) ----
  function isHevc(l) { return /hvc1|hev1|hevc/i.test((l && (l.videoCodec || (l.attrs && l.attrs.CODECS))) || ''); }
  function noHevc() { return !!load('tv.nohevc2', false); }
  // quietly, one step after another: the TV's own player (above), then the stream's other versions, then other
  // links — and if nothing gives a picture: one message that stays, and no sound over an empty screen
  var noPic = { ch: null, key: '', t0: 0, ct: 0, done: false, at: 0, tried: {} };
  setInterval(function () {
    var ch = current;
    if (!ch || ch.jfId || ch.vod || ch.radio || (mode !== 'player' && mode !== 'browse')) { noPic.ch = null; return; }
    if (noPic.ch !== ch || noPic.src !== srcPos) {
      noPic = { ch: ch, key: ch.key, src: srcPos, t0: Date.now(), ct: video.currentTime, done: false, at: Date.now(), tried: {} };
      return;
    }
    if (noPic.done || noShow[ch.key] || nat.on || nat.pending || video.paused || video.readyState < 3) return;
    if (video.currentTime < noPic.ct) noPic.ct = video.currentTime;                      // the stream was opened again
    if (video.currentTime - noPic.ct < 4) return;
    if (video.videoWidth > 0 && framesShown() !== 0) { noPic.done = true; return; }
    if (tsFixed[order[srcPos]] && nextLink()) return;                                  // corrected and still nothing: this TV has no such decoder
    if (NV && mode === 'browse') return;                                               // the small preview: nothing to announce
    if (NV && mode === 'player' && !(nat.tried[ch.key] && Date.now() - nat.tried[ch.key] < 10 * 60000)) { if (liveNative(ch)) return; }
    if (isWebOS && mode === 'player' && lgLive[ch.key] !== 0 && !tsFixed[order[srcPos]]) {
      // LG: the TV's own pipeline first; no picture there either → back to the page's player and its other versions
      lgLive[ch.key] = lgLive[ch.key] === 1 ? 0 : 1; save('tv.live.lg2', lgLive);
      dlog('live → LG pipeline ' + (lgLive[ch.key] ? 'on ' : 'off ') + ch.name);
      status('פותח בנגן הטלוויזיה…'); noPic.ct = 0; killHls(); video.removeAttribute('src'); trySource(); return;
    }
    dlog('no picture on ' + ch.name);
    var lv = hls && hls.levels || [], cur = hls ? hls.levels[hls.currentLevel] || hls.levels[hls.loadLevel] : null;
    var alt = -1;
    lv.forEach(function (l, i) { if (cur && l === cur) noPic.tried[i] = 1; });
    lv.forEach(function (l, i) { if (alt < 0 && !noPic.tried[i] && !isHevc(l)) alt = i; });
    if (alt < 0) lv.forEach(function (l, i) { if (!noPic.tried[i] && cur && l.height && l.height < cur.height && (alt < 0 || l.height > lv[alt].height)) alt = i; });
    if (cur && isHevc(cur)) save('tv.nohevc2', true);
    if (alt >= 0) {
      if (mode === 'player') status('מחפש איכות שהטלוויזיה מציגה…');
      noPic.tried[alt] = 1; hls.capTo = 1; hls.currentLevel = alt; hls.autoLevelCapping = alt; noPic.ct = video.currentTime + 1;
      return;
    }
    noPic.done = true;
    if (nextLink()) return;
    if (mode !== 'player') return;
    // the same channel without the 4K, if there is one
    var base = ch.name.replace(/\s*4K\s*$/i, ''), twin = base !== ch.name && all.filter(function (c) { return c.name === base; })[0];
    killHls(); video.removeAttribute('src'); try { video.load(); } catch (e) {}
    clearTimeout(stallT);
    noShow[ch.key] = 'הטלוויזיה לא מצליחה להציג את השידור הזה' + (twin ? ' · אפשר לנסות את ' + twin.name + ' בערוץ ' + twin.num : '');
    status('');
  }, 1000);
  function framesShown() {
    try { if (video.getVideoPlaybackQuality) return video.getVideoPlaybackQuality().totalVideoFrames; } catch (e) {}
    return video.webkitDecodedFrameCount != null ? video.webkitDecodedFrameCount : -1;
  }
  // the original picture didn't work on this TV: converted from here on, same moment of the film
  function jfConvert(why, remember) {
    var ch = current; if (ch && ch.jfId && ch.jfNative && why !== 'chosen') { filmNext(ch, why); return true; }
    if (!ch || !ch.jfId || !ch.jfDirect) return false;
    dlog('jf convert: ' + why + ' (t=' + Math.round(video.currentTime || 0) + ' rs=' + video.readyState + ')');
    if (remember) { var m = load('tv.jf.caps', {}) || {}; m.nohevc = true; save('tv.jf.caps', m); }
    var at = video.currentTime || 0;
    toast(remember ? 'הטלוויזיה לא מציגה את הקובץ המקורי — עובר להמרה בשרת' : 'עובר להמרה בשרת'); jfLoad('עובר להמרה בשרת…');
    ch.jfDirect = false; if (isTouch && why === 'stuck') jfSlowAdd(ch.jfId);
    jfAfterKill(ch, function () { return jfStream(ch.jfId, ch.jfSess, false); }).then(function (st) {
      if (current !== ch) return;
      var ch2 = Object.assign({}, ch, { natAt: 0, jfTry: 0, jfDirect: false, jfHow: 'conv', jfNative: ch.jfNative && why === 'chosen', lgWeb: isWebOS && !ch.jfNative, sources: [st.url] });
      play(ch2, [ch2], false); if (at > 2) seekWhenReady(ch2, at);
    }).catch(function () { toast('השרת לא הצליח להמיר את הסרט'); });
    return true;
  }
  function jfOriginal() {
    var ch = current; if (!ch || !ch.jfId || ch.jfDirect) return;
    if (ch.jfNative) {                                                    // the viewer asks for the original: everything is tried again
      save('tv.jf.ways', {}); var at1 = video.currentTime || 0; toast('מנגן את הקובץ המקורי'); jfLoad('פותח את הקובץ המקורי…');
      jfStream(ch.jfId, ch.jfSess, 'native', { a: ch.jfA, s: ch.jfS }).then(function (st) {
        if (current !== ch) return;
        var c1 = Object.assign({}, ch, { natAt: 0, jfDirect: st.direct, jfHow: st.how, jfSrc: st.src, sources: [st.url], jfSub: st.sub || ch.jfSub });
        play(c1, [c1], false); if (at1 > 2) seekWhenReady(c1, at1);
      }).catch(function () { jfLoadOff(); });
      return;
    }
    var m = load('tv.jf.caps', {}) || {}; delete m.nohevc; save('tv.jf.caps', m);
    if (!jfCaps().hevc) { toast('הטלוויזיה הזו לא מנגנת את הקובץ המקורי'); return; }
    var at = video.currentTime || 0; toast('מנגן את הקובץ המקורי');
    jfStream(ch.jfId, ch.jfSess, true).then(function (st) {
      if (current !== ch) return;
      var ch2 = Object.assign({}, ch, { jfDirect: true, sources: [st.url] });
      play(ch2, [ch2], false); if (at > 2) seekWhenReady(ch2, at);
    }).catch(function () {});
  }
  setInterval(function () {                                   // sound but no picture → convert
    var ch = current; if (!ch || !ch.jfDirect || nat.shim || nat.on || nat.pending || mode !== 'player' || video.paused) return;      // pending: the TV's own player is still opening it; what plays in the page is the channel from before
    if (video.currentTime > 4 && (video.videoWidth === 0 || framesShown() === 0)) jfConvert('no picture', true);
  }, 1000);
  // a film that doesn't move (stuck on a dark screen): the original first goes to the converted stream; a converted one
  // that is still stuck gets a lower quality the line can carry — at the same moment of the film
  var jfWatch = { ch: null, t: 0, at: 0, low: 0 };
  setInterval(function () {
    var ch = current;
    if (!ch || !ch.jfId || mode !== 'player') { jfWatch.ch = null; return; }
    var now = Date.now(), ct = video.currentTime || 0;
    if (jfWatch.ch !== ch) { jfWatch = { ch: ch, t: ct, at: now, low: jfWatch.ch && jfWatch.ch.jfId === ch.jfId ? jfWatch.low : 0 }; return; }
    if (video.paused && video.readyState >= 3) { jfWatch.at = now; return; }    // paused by the viewer
    if (Math.abs(ct - jfWatch.t) > 0.5) { jfWatch.t = ct; jfWatch.at = now; return; }
    if (ch.jfMoving) { jfWatch.at = now; return; }
    var limit = ch.jfBack ? 20000 : !ch.jfNative ? (ch.jfDirect ? 25000 : 40000) : nat.on || ct > 1 && !nat.pending ? 60000 : ch.jfHow === 'file' ? 20000 : ch.jfHow === 'conv' ? 45000 : 35000;
    if (isTouch && ch.jfDirect) {
      var be = 0; try { be = video.buffered.length ? video.buffered.end(video.buffered.length - 1) : 0; } catch (e) {}
      if (be > (jfWatch.be || 0) + 0.2) { jfWatch.be = be; jfWatch.beAt = now; }
      if (now - jfWatch.at < 75000 && now - (jfWatch.beAt || 0) < 12000) return;       // still filling up: a heavy film, not a stuck one
    }
    if (now - jfWatch.at < limit) return;
    jfWatch.at = now;
    if (isTouch && ch.jfDirect && !ch.jfProbed) { ch.jfProbed = true; jfProbe(ch); return; }
    if (ch.jfNative) { filmNext(ch, 'stuck'); return; }
    if (ch.jfDirect) { jfConvert('stuck', false); return; }
    if (jfWatch.low >= 2) return;
    jfWatch.low++; jfBps = Math.max(2e6, (isTouch ? Math.min(12e6, jfBps || 12e6) : jfBps || 20e6) / 2.5); jfBpsAt = Date.now();
    dlog('jf stuck → ' + Math.round(jfBps / 1e6) + ' Mb/s');
    toast('החיבור לשרת איטי — עובר לאיכות נמוכה יותר'); jfLoad('החיבור איטי — מכין איכות נמוכה יותר…');
    var at = ct;
    jfAfterKill(ch, function () { return jfStream2(ch.jfId, ch.jfSess, false, Math.round(jfBps), { a: ch.jfA, s: ch.jfS }); }).then(function (st) {
      if (current !== ch) return;
      var ch2 = Object.assign({}, ch, { jfDirect: false, sources: [st.url] });
      play(ch2, [ch2], false); if (at > 2) seekWhenReady(ch2, at);
    }).catch(function () {});
  }, 1000);
  var jfLastReport = 0;
  function jfProgress(ch, t) {
    if (!jf || Date.now() - jfLastReport < 10000) return; jfLastReport = Date.now();
    jfReq('POST', '/Sessions/Playing/Progress', { ItemId: ch.jfId, PlaySessionId: ch.jfSess, PositionTicks: Math.floor(t * 1e7), IsPaused: video.paused, CanSeek: true }).catch(function () {});
  }

  // ---- sign in screen ----
  var jfs = { f: 0, poll: null, secret: '', busy: false };
  function jfsEls() { return [].slice.call($('jfs').querySelectorAll('[data-f]')).filter(function (e) { return e.offsetParent !== null; }); }
  function jfSetup() {
    mode = 'jfsetup'; $('jfs').classList.remove('hidden');
    $('jfs-url').value = jf ? jf.s : (load('tv.jf.last', '') || '');
    $('jfs-user').value = jf ? (jf.n || '') : ''; $('jfs-pass').value = '';
    $('jfs').classList.toggle('on', !!jf);
    $('jfs-who').textContent = jf ? 'מחובר ל-' + (jf.sn || jf.s) + (jf.n ? ' בתור ' + jf.n : '') : '';
    jfsMsg(''); jfsCodeClear();
    jfs.f = 0; $('jfs').classList.toggle('link', !isTouch); if (isTouch) linkStop(); else linkStart(); jfsPaint();
  }
  // ---- signing in from the phone: the TV shows a code, the phone opens a form (c.html) with the server, name and password.
  // The phone signs in to the server itself; what comes back here, through a public message service and locked with the key
  // that is only in the code on the screen, is the server's address and a one-time approval (Quick Connect). Never the password. ----
  var LINK_RELAYS = ['https://ntfy.sh/', 'https://ntfy.adminforge.de/'], link = null;
  function keyUrl(a) { return btoa(String.fromCharCode.apply(null, a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function linkStart() {
    linkStop(); if (!window.nacl) { $('jfs').classList.remove('link'); return; }
    var key = nacl.randomBytes(32), L = link = { key: key, topic: 'hilatv-' + keyUrl(nacl.hash(key).subarray(0, 18)), seen: {}, t0: Date.now() };
    try {
      var qr = qrcode(0, 'M'); L.url = UPDATE_BASE + 'c.html#' + keyUrl(key); qr.addData(L.url); qr.make();
      $('jfs-lqr').innerHTML = qr.createSvgTag({ cellSize: 8, margin: 2, scalable: true }); $('jfs-lqr').setAttribute('data-url', L.url);
    } catch (e) {}
    L.es = []; LINK_RELAYS.forEach(function (R) { try { var es = new EventSource(R + L.topic + '/sse'); es.onmessage = function (e) { linkLine(L, e.data); }; L.es.push(es); } catch (e) {} });
    L.iv = setInterval(function () {
      if (link !== L) return; if (Date.now() - L.t0 > 15 * 6e4) { linkStart(); return; }                       // a fresh code every quarter of an hour
      LINK_RELAYS.forEach(function (R) {
        var x = new XMLHttpRequest(); x.open('GET', R + L.topic + '/json?poll=1&since=all', true); x.timeout = 8000;
        x.onload = function () { if (x.status === 200) x.responseText.split('\n').forEach(function (l) { linkLine(L, l); }); }; x.send();
      });
    }, 8000);
  }
  function linkStop() { if (!link) return; clearInterval(link.iv); link.es.forEach(function (x) { try { x.close(); } catch (e) {} }); link = null; $('jfs-lqr').innerHTML = ''; $('jfs-lqr').removeAttribute('data-url'); }
  function linkLine(L, line) {
    if (link !== L || L.busy || !line) return; var o = null;
    try {
      var j = JSON.parse(line); if (!j.message || L.seen[j.id]) return; L.seen[j.id] = 1;
      var a = new Uint8Array(atob(j.message).split('').map(function (c) { return c.charCodeAt(0); })), m = nacl.secretbox.open(a.subarray(24), a.subarray(0, 24), L.key);
      o = m && JSON.parse(decodeURIComponent(escape(String.fromCharCode.apply(null, m))));
    } catch (e) { return; }
    if (!o || !o.k || !/^https?:\/\/[^\s]+$/i.test(o.s || '')) return;                                             // only what the phone locked with this code
    L.busy = true; jfsMsg('הטלפון אישר. מתחבר…');
    jfReq('POST', '/Users/AuthenticateWithQuickConnect', { Secret: o.k }, o.s, '').then(function (r) {
      try {
        var n = nacl.randomBytes(24), c = nacl.secretbox(new Uint8Array([123, 34, 111, 107, 34, 58, 49, 125]), n, L.key), b = new Uint8Array(24 + c.length); b.set(n); b.set(c, 24);      // {"ok":1}
        LINK_RELAYS.forEach(function (R) { var y = new XMLHttpRequest(); y.open('POST', R + L.topic, true); y.send(btoa(String.fromCharCode.apply(null, b))); });
      } catch (e) {}
      save('tv.jf.last', o.s); jfsDone(o.s, String(o.n || ''), r);
    }).catch(function () { L.busy = false; jfsMsg('השרת לא קיבל את האישור. סורקים שוב ומנסים.', true); linkStart(); });
  }
  function jfsClose() {
    linkStop(); jfsCodeClear(); var a = document.activeElement; if (a && a.blur) a.blur();
    $('jfs').classList.add('hidden');
    if ($('vod').classList.contains('hidden')) { mode = 'browse'; applyFocus(); } else { mode = 'vod'; renderVod(); }
  }
  function jfsMsg(m, bad) { var el = $('jfs-msg'); el.textContent = m || ''; el.classList.toggle('bad', !!bad); }
  function jfsPaint() { [].forEach.call($('jfs').querySelectorAll('.f'), function (e) { e.classList.remove('f'); }); var els = jfsEls(); els.forEach(function (e, i) { e.classList.toggle('f', i === jfs.f && !isTouch); }); }
  function jfsKey(k) {
    var n = jfsEls().length;
    if (k === K.DOWN || k === K.LEFT) jfs.f = Math.min(n - 1, jfs.f + 1);
    else if (k === K.UP || k === K.RIGHT) jfs.f = Math.max(0, jfs.f - 1);
    jfsPaint();
  }
  function jfsOK() {
    var el = jfsEls()[jfs.f]; if (!el) return;
    if (el.tagName === 'INPUT') { el.focus(); try { el.click(); } catch (e) {} return; }       // the TV shows its keyboard
    jfsDo(el.getAttribute('data-f'));
  }
  $('jfs').addEventListener('focusin', function (e) { if (e.target.tagName === 'INPUT') $('jfs').classList.add('typing'); });
  $('jfs').addEventListener('focusout', function () { $('jfs').classList.remove('typing'); setTimeout(fit, 300); });
  function jfsTyping(e) {
    var k = e.keyCode; if (k === 461) k = K.BACK_ESC;
    if (k === K.ENTER || k === K.DOWN || k === 65376) {
      e.preventDefault(); var id = document.activeElement.id; document.activeElement.blur();
      var els = jfsEls(); jfs.f = Math.min(els.length - 1, els.findIndex(function (x) { return x.id === id; }) + 1); jfsPaint();
      if (id === 'jfs-pass') jfsDo('login');
      return;
    }
    if (k === K.UP) { e.preventDefault(); document.activeElement.blur(); jfsKey(K.UP); return; }
    if (k === K.BACK_TIZEN || k === K.BACK_ESC || k === 65385) { e.preventDefault(); document.activeElement.blur(); jfsPaint(); }
  }
  // the address as typed; without http/https: https first (a server on the internet), then http, then http on Jellyfin's port
  function jfCandidates(raw) {
    var u = (raw || '').replace(/\s+/g, '').replace(/^(https?)(?:[:;]+\/*|\/+)/i, '$1://').replace(/\/+$/, '').replace(/\/web(\/.*)?$/i, '');
    if (/^https?:\/\/$/i.test(u)) u = '';
    if (!u) return [];
    if (/^https?:\/\//i.test(u)) return [u];
    var hostHasPort = /^[^\/]+:\d+/.test(u), out = ['https://' + u, 'http://' + u];
    if (!hostHasPort && u.indexOf('/') < 0) out.push('http://' + u + ':8096');
    return out;
  }
  function jfsServer() {
    var cands = jfCandidates($('jfs-url').value);
    if (!cands.length) { jfsMsg('כתבו קודם את כתובת השרת', true); jfs.f = 0; jfsPaint(); return Promise.reject(); }
    if (location.protocol === 'https:') cands = cands.filter(function (c) { return !/^http:/i.test(c); });   // a browser page can't reach http
    if (!cands.length) { jfsMsg('בדפדפן אי אפשר להתחבר לשרת בכתובת http. התחברו מהאפליקציה בטלוויזיה או בטלפון, או השתמשו בכתובת https.', true); return Promise.reject(); }
    jfsMsg('מתחבר לשרת…');
    var i = 0;
    function next() {
      var base = cands[i++];
      return jfReq('GET', '/System/Info/Public', null, base, '').then(function (inf) {
        if (!inf || !inf.Id) throw { status: 0 };
        $('jfs-url').value = base; save('tv.jf.last', base); return { base: base, name: inf.ServerName || '' };
      }).catch(function () {
        if (i < cands.length) return next();
        jfsMsg('לא הצלחתי להגיע לשרת "' + $('jfs-url').value.trim() + '". בדקו שהכתובת נכונה ושהשרת דולק. כתובת בבית נראית כמו http://192.168.1.10:8096, ושרת באינטרנט כמו https://jellyfin.example.com.', true);
        throw null;
      });
    }
    return next();
  }
  function jfsDone(base, sn, r) {
    jf = { s: base, t: r.AccessToken, u: r.User.Id, n: r.User.Name, sn: sn };
    save('tv.jf', jf); jfsCodeClear();
    toast('מחובר ל-' + (sn || base)); jfsClose(); openVod('jf');
    vodBase = []; vodRows = []; jfOpen();
  }
  function jfsDo(a) {
    if (a === 'out') { jf = null; try { localStorage.removeItem('tv.jf'); } catch (e) {} vodBase = []; vodRows = []; toast('נותק מהשרת'); jfsClose(); if (vodSrc === 'jf') closeVod(); return; }
    if (a === 'close') { jfsClose(); return; }
    if (a === 'type') { linkStop(); $('jfs').classList.remove('link'); jfs.f = 0; jfsPaint(); return; }
    if (jfs.busy) return;
    if (a === 'login') {
      var user = $('jfs-user').value.trim(), pw = $('jfs-pass').value;
      if (!user) { jfsMsg('כתבו שם משתמש', true); return; }
      jfs.busy = true;
      jfsServer().then(function (sv) {
        jfsMsg('נכנס…');
        return jfReq('POST', '/Users/AuthenticateByName', { Username: user, Pw: pw }, sv.base, '').then(function (r) { jfsDone(sv.base, sv.name, r); })
          .catch(function (e) { jfsMsg(e && e.status === 401 ? 'שם המשתמש או הסיסמה לא נכונים' : 'הכניסה לא הצליחה (השרת ענה ' + (e && e.status || 'בלי תשובה') + ')', true); });
      }).catch(function () {}).then(function () { jfs.busy = false; $('jfs-pass').value = ''; });
      return;
    }
    if (a === 'qc') {
      jfs.busy = true; jfsCodeClear();
      jfsServer().then(function (sv) {
        return jfReq('POST', '/QuickConnect/Initiate', null, sv.base, '').then(function (q) {
          if (!q || !q.Code) throw { status: 0 };
          jfs.secret = q.Secret;
          $('jfs-code').textContent = q.Code.replace(/(\d{3})(\d{3})/, '$1 $2');
          jfsQR(sv.base + '/web/#/quickconnect');
          jfsMsg('ממתין לאישור מהטלפון…');
          var tries = 0;
          jfs.poll = setInterval(function () {
            if (++tries > 100) { jfsCodeClear(); jfsMsg('הקוד פג. בקשו קוד חדש.', true); return; }
            jfReq('GET', '/QuickConnect/Connect?secret=' + encodeURIComponent(jfs.secret), null, sv.base, '').then(function (st) {
              if (!st || !st.Authenticated || !jfs.poll) return;
              clearInterval(jfs.poll); jfs.poll = null;
              return jfReq('POST', '/Users/AuthenticateWithQuickConnect', { Secret: jfs.secret }, sv.base, '').then(function (r) { jfsDone(sv.base, sv.name, r); });
            }).catch(function () {});
          }, 3000);
        }).catch(function (e) { jfsMsg(e && e.status === 401 ? 'Quick Connect כבוי בשרת. הפעילו אותו בלוח הבקרה של Jellyfin, או היכנסו עם שם משתמש וסיסמה.' : 'Quick Connect לא זמין בשרת הזה. היכנסו עם שם משתמש וסיסמה.', true); });
      }).catch(function () {}).then(function () { jfs.busy = false; });
    }
  }
  function jfsCodeClear() { if (jfs.poll) clearInterval(jfs.poll); jfs.poll = null; jfs.secret = ''; $('jfs-code').textContent = ''; $('jfs-qr').innerHTML = ''; $('jfs').classList.remove('qc'); }
  function jfsQR(text) {
    try {
      var qr = qrcode(0, 'M'); qr.addData(text); qr.make();
      $('jfs-qr').innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
    } catch (e) { $('jfs-qr').innerHTML = ''; }
    $('jfs').classList.add('qc');
  }
  $('jfs').addEventListener('click', function (e) {
    var el = e.target.closest && e.target.closest('[data-f]'); if (!el || el.tagName === 'INPUT') return;
    jfsDo(el.getAttribute('data-f'));
  });
  $('vod-set').addEventListener('click', function () { jfSetup(); });
  $('jfnext').addEventListener('click', function () { jfNextGo(); });
  $('langpick').addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('b[data-c]'); if (b) langPick(+b.getAttribute('data-c'), +b.getAttribute('data-i')); else if (e.target.id === 'langpick') { lang = null; langPaint(); } });
  $('jfs-x').addEventListener('click', function (e) { e.stopPropagation(); jfsClose(); });

  // ---------- self-update ----------
  // The installed app carries a bundled copy of this UI. Newer versions are published to GitHub Pages;
  // when one appears it is downloaded in the background and used from the next start (or when the app
  // comes back to the foreground). Channels themselves are always fetched live, independent of this.
  var UPDATE_BASE = 'https://hilajamal.github.io/live-tv/';
  var updateReady = false;
  // the app updates itself: check on start and whenever it comes back to the screen, then switch to the new
  // version at the next quiet moment (coming back to the app, or a minute without key presses on the channel list)
  var lastInput = Date.now(), lastCheck = 0, resumedAt = Date.now(), cameBack = false;
  ['keydown', 'touchstart', 'mousedown'].forEach(function (ev) { document.addEventListener(ev, function () { lastInput = Date.now(); }, true); });
  var checking = false;
  function checkUpdate() {
    if (updateReady || checking || Date.now() - lastCheck < 60000) return;
    lastCheck = Date.now(); checking = true;
    setTimeout(function () { checking = false; }, 30000);
    var mine = window.APP_V || 0;
    get(UPDATE_BASE + 'version.json?t=' + Date.now(), false, function (x) {
      if (!x) { checking = false; return; }
      var v = 0; try { v = JSON.parse(x.responseText).v; } catch (e) { checking = false; return; }
      if (!(v > mine)) { checking = false; return; }
      var have = +(localStorage.getItem('tv.code.v')) || 0;
      if (v <= have && localStorage.getItem('tv.code.html')) { updateReady = true; checking = false; return; }   // already downloaded, just not running yet
      get(UPDATE_BASE + 'bundle.html?v=' + v, false, function (y) {
        checking = false;
        if (!y || y.responseText.indexOf('<!--live-tv-app-->') < 0) return;
        if (y.responseText.indexOf('window.APP_V = ' + v) < 0 && y.responseText.indexOf('APP_V=' + v) < 0 && /APP_V\s*=\s*(\d+)/.test(y.responseText) && +RegExp.$1 !== v) return;   // a stale copy: try again later
        try { localStorage.setItem('tv.code.html', y.responseText); localStorage.setItem('tv.code.v', String(v)); updateReady = true; } catch (e) {}
        // just came back to the app and still on the channel list: switch now, not on the next visit
        if (updateReady && Date.now() - resumedAt < 20000 && (cameBack || mode === 'browse')) applyUpdate();
      });
    });
  }
  // right before switching, one more look: if an even newer version came out meanwhile, take that one, so the
  // switch always goes straight to the newest (never one version, then another, then another)
  var applying = false;
  function applyUpdate() {
    if (!updateReady || applying) return;
    applying = true;
    var have = +(localStorage.getItem('tv.code.v')) || 0, done = false;
    var go = function () { if (done) return; done = true; applyNow(); };
    setTimeout(go, 3000);
    get(UPDATE_BASE + 'version.json?t=' + Date.now(), false, function (x) {
      var v = 0; try { v = JSON.parse(x.responseText).v; } catch (e) {}
      if (!(v > have)) { go(); return; }
      get(UPDATE_BASE + 'bundle.html?v=' + v, false, function (y) {
        if (y && y.responseText.indexOf('<!--live-tv-app-->') > 0) { try { localStorage.setItem('tv.code.html', y.responseText); localStorage.setItem('tv.code.v', String(v)); } catch (e) {} }
        go();
      });
    });
  }
  function applyNow() {
    try {
      localStorage.setItem('tv.justUpdated', '1');
      if (mode === 'player' && current) localStorage.setItem('tv.resume', JSON.stringify({ k: current.key, t: Date.now() }));
      if (isRadio()) localStorage.setItem('tv.resumeMedia', '"radio"');
      var fc = focusedChannel();   // come back to the same spot in the list, so the switch goes unnoticed
      localStorage.setItem('tv.resumeFocus', JSON.stringify({ z: focus.zone, title: rows[focus.r] && rows[focus.r].title, k: fc && fc.key, top: focus.top, t: Date.now() }));
    } catch (e) {}
    var c = document.getElementById('upcover');
    if (c) { c.className = 'uc-in'; setTimeout(function () { location.reload(); }, 450); }   // cover first, then reload underneath it
    else location.reload();
  }
  function resumeAfterUpdate() {
    var r = null; try { r = JSON.parse(localStorage.getItem('tv.resume') || 'null'); localStorage.removeItem('tv.resume'); } catch (e) {}
    // first run of a new version, however it arrived (while open, or loaded at start-up): say so once
    var mine = window.APP_V || 0, last = +(localStorage.getItem('tv.lastRunV') || 0), lastVer = localStorage.getItem('tv.lastRunVer') || '';
    try { localStorage.setItem('tv.lastRunV', String(mine)); localStorage.setItem('tv.lastRunVer', verText()); localStorage.removeItem('tv.justUpdated'); } catch (e) {}
    if (last && mine > last) updateFx(lastVer, verText());
    else { var uc = document.getElementById('upcover'); if (uc && uc.className === '') uc.className = 'uc-hidden'; }
    var f = null; try { f = JSON.parse(localStorage.getItem('tv.resumeFocus') || 'null'); localStorage.removeItem('tv.resumeFocus'); } catch (e) {}
    if (f && Date.now() - f.t < 5 * 60 * 1000) {
      if (f.z === 'top') { focus = { zone: 'top', r: 0, c: 0, top: f.top || 0 }; applyFocus(); }
      else for (var ri = 0; ri < rows.length; ri++) if (rows[ri].title === f.title) {
        var ci = rows[ri].items.findIndex(function (c) { return c.key === f.k; });
        focus = { zone: 'rows', r: ri, c: ci >= 0 ? ci : 0, top: 0 }; applyFocus(); break;
      }
    }
    if (!r || Date.now() - r.t > 5 * 60 * 1000) return;
    for (var i = 0; i < all.length; i++) if (all[i].key === r.k) { enterPlayer(all[i], all); return; }
  }
  // ---------- "new version" moment ----------
  // a short light show (about 3 s) over whatever is on screen: a wine shockwave, sparks, the version number rolling
  // from the old one to the new one, then everything folds into the small version label in the corner.
  // It never takes keys or clicks, and only moves transform/opacity so it stays smooth on TVs.
  // The cover (#upcover, in app.html) is on screen from the first frame after an update reload: dark, the LIVE badge
  // breathing and a ring turning (pure CSS, keeps moving even while the app is busy loading). Once the channels are
  // drawn and things are quiet, it celebrates (flash, sparks, the version number rolling old → new, "הותקנה גרסה חדשה")
  // and then opens up onto the app. Started any other way (new version found at start-up), the cover fades in first.
  function updateFx(oldV, newV) {
    var c = document.getElementById('upcover'); if (!c) { toast('הותקנה גרסה חדשה ' + (newV || '')); return; }
    var wasShown = c.className !== 'uc-hidden';
    if (!wasShown) { c.className = 'uc-in'; }
    // wait for a quiet moment: channels drawn, a couple of idle frames
    setTimeout(function () { requestAnimationFrame(function () { requestAnimationFrame(function () { celebrate(c, oldV, newV); }); }); }, wasShown ? 700 : 900);
    setTimeout(function () { if (!coverWait && c.className && c.className !== 'uc-hidden' && c.className.indexOf('uc-out') < 0) closeCover(c); }, 12000);   // never stuck
  }
  function celebrate(c, oldV, newV) {
    try {
      var lite = isTizen || isWebOS || document.body.classList.contains('lite');
      var core = c.querySelector('.uc-core');
      // version digits: the ones that changed roll from old to new
      var a2 = ('v' + (newV || '')).split(''), a1 = ('v' + (oldV || newV || '')).split(''), k = 0, slots = '';
      while (a1.length < a2.length) a1.unshift(' ');
      for (var j = 0; j < a2.length; j++) {
        var o = a1[j + a1.length - a2.length], nw = a2[j];
        if (o !== nw) slots += '<span class="uc-slot"><b style="animation-delay:0.35s"><span>' + (o === ' ' ? '&nbsp;' : o) + '</span><span>' + nw + '</span></b></span>';
        else slots += '<span class="uc-slot"><span>' + nw + '</span></span>';
      }
      if (newV) c.querySelector('.uc-ver').innerHTML = slots;
      c.querySelector('.uc-title').textContent = 'הותקנה גרסה חדשה ✨';
      // what's new, in a few short lines (newest first; every version since the one that ran before)
      var notes = whatsNew(oldV, newV), nl = c.querySelector('.uc-notes');
      if (!nl) { nl = document.createElement('ul'); nl.className = 'uc-notes'; core.appendChild(nl); }
      nl.innerHTML = notes.map(function (t, i) { return '<li style="animation-delay:' + (0.9 + Math.min(i, 8) * 0.12).toFixed(2) + 's">' + esc(t) + '</li>'; }).join('');
      var closeBtn = c.querySelector('.uc-close');
      if (!closeBtn) { closeBtn = document.createElement('div'); closeBtn.className = 'uc-close'; core.appendChild(closeBtn); }
      closeBtn.innerHTML = notes.length ? '<span>OK</span> סגירה' + (notes.length > 7 ? ' · ▲▼ גלילה' : '') : '';
      var h = '<div class="uc-flash"></div>';
      for (var r = 0; r < (lite ? 2 : 3); r++) h += '<div class="uc-ring" style="animation-delay:' + (r * 0.18) + 's"></div>';
      var n = lite ? 16 : 28, ends = [];
      for (var i = 0; i < n; i++) {
        var ang = (i / n) * Math.PI * 2 + Math.random() * 0.3, dist = 24 + Math.random() * 24;
        ends.push('translate(' + (Math.cos(ang) * dist).toFixed(1) + 'vmin,' + (Math.sin(ang) * dist).toFixed(1) + 'vmin) scale(0)');
        h += '<i class="uc-spark"' + (i % 3 ? '' : ' style="background:#e8b07a"') + '></i>';
      }
      var burst = document.createElement('div'); burst.className = 'uc-burst'; burst.innerHTML = h;
      c.insertBefore(burst, core);
      c.className = 'uc-party';
      var sp = burst.querySelectorAll('.uc-spark');
      requestAnimationFrame(function () { requestAnimationFrame(function () {
        for (var q = 0; q < sp.length; q++) { sp[q].style.transform = ends[q]; sp[q].style.opacity = '0'; }
      }); });
      if (notes.length) {                                     // stays until the viewer closes it (OK / back / a tap) — never by itself
        c.classList.add('uc-wait'); coverWait = c;
      } else setTimeout(function () { closeCover(c); }, 2400);
    } catch (e) { closeCover(c); }
  }
  document.getElementById('upcover').addEventListener('click', function () { if (coverWait) closeCover(coverWait); });
  function verCmp(a, b) {
    var x = String(a).split('.'), y = String(b).split('.');
    for (var i = 0; i < Math.max(x.length, y.length); i++) { var d = (+x[i] || 0) - (+y[i] || 0); if (d) return d; }
    return 0;
  }
  function whatsNew(oldV, newV) {
    var list = window.APP_CHANGES || [], out = [];
    for (var i = 0; i < list.length; i++) {
      var v = list[i][0], t = list[i][1];
      if (t && verCmp(v, newV) <= 0 && (!oldV || verCmp(v, oldV) > 0)) out.push(t);
    }
    return out;
  }
  var coverWait = null;
  function coverKey(k) {                                       // keys while "what's new" waits to be read
    var nl = coverWait.querySelector('.uc-notes');
    if (k === K.UP) { nl.scrollTop -= 80; return; }
    if (k === K.DOWN) { nl.scrollTop += 80; return; }
    if (k === K.ENTER || k === K.BACK_TIZEN || k === K.BACK_ESC || k === K.BACKSPACE) closeCover(coverWait);
  }
  function closeCover(c) {
    if (coverWait === c) { coverWait = null; c.classList.remove('uc-wait'); }
    var core = c.querySelector('.uc-core'), tgt = document.getElementById('ver');
    try {
      var rc = core.getBoundingClientRect(), rt = tgt && tgt.getBoundingClientRect();
      if (rt && rt.width && rt.top >= 0 && mode === 'browse') {
        var dx = (rt.left + rt.width / 2) - (rc.left + rc.width / 2), dy = (rt.top + rt.height / 2) - (rc.top + rc.height / 2);
        core.style.transform = 'translate(' + dx + 'px,' + dy + 'px) scale(.08)';
      } else core.style.transform = 'scale(.6)';
    } catch (e) {}
    c.className = 'uc-party uc-out';
    setTimeout(function () { if (tgt) { tgt.classList.add('ux-glow'); setTimeout(function () { tgt.classList.remove('ux-glow'); }, 1600); } }, 450);
    setTimeout(function () { c.className = 'uc-hidden'; core.style.transform = ''; var b = c.querySelector('.uc-burst'); if (b) b.parentNode.removeChild(b);
      c.querySelector('.uc-title').textContent = 'מתקין גרסה חדשה…'; c.querySelector('.uc-ver').innerHTML = ''; var n = c.querySelector('.uc-notes'); if (n) n.innerHTML = ''; }, 800);
  }
  window.tvUpdateFx = updateFx;
  function verText() { var v = window.APP_VER; return v && v.indexOf('__') < 0 ? v : ''; }
  try { var vf = document.getElementById('ver'); if (vf && verText()) vf.textContent = 'v' + verText(); } catch (e) {}
  window.tvCheckUpdate = function () { lastCheck = 0; checkUpdate(); };
  window.tvUpdateReady = function () { return updateReady; };
  window.tvApplyUpdate = function () { if (mode === 'browse') applyUpdate(); };
  window.tvResume = function () { apkBack(); if (handedOff && window.tvBgReturn) window.tvBgReturn(); else if (current && !document.hidden) { if (!awayAt) awayAt = lastSeen; freshAfterAway(); } resumedAt = Date.now(); cameBack = true; if (updateReady) applyUpdate(); else { lastCheck = 0; checkUpdate(); } };
  // ---- Android: a newer package (the TV's own player etc.). Asked for by Hila, Dec 2026: her father's and brother's TVs by OK alone.
  // The new package has a name of its own (com.hila.tv), so it goes on beside the old one whatever key that was signed with;
  // on its first run it takes over the favourites and offers to remove the old app. Samsung and LG never need any of this. ----
  var apkAsk = null, apkQuiet = 0, apkTried = false, APK_URL = 'https://hilajamal.github.io/live-tv/tv.apk';
  var AND = window.AndroidApp || null, oldShell = !AND && location.protocol === 'file:' && /Android.*; wv\)/.test(navigator.userAgent);   // the first packages had no bridge at all
  var MOVE = ['tv.favs', 'tv.recent', 'tv.remind', 'tv.subs', 'tv.vodpos', 'tv.settings'];                                             // (the VOD sign-in is not among them)
  function apkCan() { return !!(AND && AND.installApk); }
  function apkCheck() {
    if ((!AND && !oldShell) || mode !== 'browse' || apkAsk || editing || Date.now() < apkQuiet || $('upcover').className !== 'uc-hidden') return;
    if (Date.now() - load('tv.apk.later', 0) < 864e5) return;
    if (AND && AND.hasOld && AND.hasOld()) { apkShow('old'); return; }
    var mine = AND && AND.nativeVer ? AND.nativeVer() : 1;
    var x = new XMLHttpRequest(); x.open('GET', 'https://hilajamal.github.io/live-tv/apk.json?t=' + Date.now(), true); x.timeout = 8000;
    x.onload = function () {
      try { var v = JSON.parse(x.responseText).v; if (v > mine) { if (mode === 'browse' && !apkAsk && $('upcover').className === 'uc-hidden') apkShow('new'); } else apkQuiet = Date.now() + 6 * 36e5; } catch (e) {}
    };
    x.send();
  }
  function apkShow(what) {
    var T = what === 'old' ? { t: 'Hila TV החדשה מותקנת', s: 'האפליקציה הישנה עוד נמצאת במכשיר. להסיר אותה?', l: [], n: 'אחרי OK המכשיר ישאל אם להסיר. מאשרים, וזהו.', b: 'OK — להסיר את הישנה' }
      : apkCan() ? { t: 'Hila TV חדשה מחכה לכם', s: 'סרטים שנפתחים מהר, הרצה מהירה ו-4K. מתקינים פעם אחת, בלי להסיר כלום.',
        l: ['לוחצים OK, וההורדה מתחילה', 'אם המכשיר מבקש לאפשר התקנה: נכנסים להגדרות, מאשרים את Hila TV, ופותחים שוב את האפליקציה', 'לוחצים "התקנה" ואז "פתיחה"'], n: 'המועדפים עוברים לבד. ל-VOD מתחברים שוב.', b: 'OK — להתקין עכשיו' }
      : { t: 'Hila TV חדשה מחכה לכם', s: 'סרטים שנפתחים מהר, הרצה מהירה ו-4K. מתקינים פעם אחת, בלי להסיר כלום.',
        l: [(isTouch ? 'פותחים בדפדפן:' : 'פותחים את האפליקציה Downloader ומקלידים:') + '<u dir="ltr">hilajamal.github.io/live-tv/tv.apk</u>', 'לוחצים "התקנה" ואז "פתיחה"'], n: 'אחרי ההתקנה מסמנים שוב את המועדפים ומתחברים ל-VOD.', b: 'OK — הבנתי' };
    if (what === 'new' && apkCan() && Date.now() - (+localStorage.getItem('tv.apk.try') || 0) < 36e5) { T.t = 'עוד רגע מסיימים'; T.s = 'ההתקנה עוד לא הושלמה. לוחצים OK וממשיכים.'; T.n = 'כבר הותקנה? סוגרים כאן ופותחים את Hila TV החדשה ממסך הבית.'; T.b = 'OK — להמשיך'; }
    apkAsk = what; $('au-t').textContent = T.t; $('au-s').textContent = T.s; $('au-n').textContent = T.n; $('au-go').textContent = T.b;
    $('au-l').innerHTML = T.l.map(function (x) { return '<li>' + x + '</li>'; }).join(''); $('au-l').style.display = T.l.length ? '' : 'none';
    $('apkup').classList.remove('hidden');
  }
  $('au-go').addEventListener('click', function (e) { e.stopPropagation(); if (apkAsk) apkClose(true); });
  $('au-later').addEventListener('click', function (e) { e.stopPropagation(); if (apkAsk) apkClose(false); });
  function apkClose(go) {
    var what = apkAsk; apkAsk = null; $('apkup').classList.add('hidden');
    var acts = go && (what === 'old' || apkCan());
    // put off: tomorrow. Tried: Android closes the app when it is allowed to install, so the next opening goes on from here at once
    var again = acts && what === 'new'; save('tv.apk.later', again ? 0 : Date.now()); localStorage.setItem('tv.apk.try', again ? String(Date.now()) : '0'); if (acts) apkQuiet = Date.now() + 5 * 6e4; apkTried = again;
    if (!acts) return;
    if (what === 'old') { try { AND.removeOld(); } catch (e) {} return; }
    apkPack(); toast('מוריד… עוד רגע המכשיר ישאל אם להתקין');
    try { AND.installApk(APK_URL); } catch (e) {}
  }
  // back from Android's installer and still the old app: go on at once (a new app never comes back here)
  function apkBack() { if (!apkTried) return; apkTried = false; apkQuiet = 0; setTimeout(apkCheck, 1500); }
  window.tvApkFailed = function () { toast('ההורדה נקטעה. מנסים שוב'); apkBack(); };
  function apkPack() {                                                             // favourites and settings, left on the clipboard for the new app
    try {
      var o = {}; MOVE.forEach(function (k) { var v = localStorage.getItem(k); if (v) o[k] = v; });
      var t = document.createElement('textarea'); t.value = 'HILATV1:' + JSON.stringify(o); t.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0';
      document.body.appendChild(t); t.focus(); t.select(); document.execCommand('copy'); document.body.removeChild(t); window.focus();
    } catch (e) {}
  }
  function apkUnpack(n) {                                                          // the new app's first minute: take them over, once
    try {
      if (!AND || !AND.takeClip || localStorage.getItem('tv.moved')) return;
      var s = AND.takeClip();
      if (s) {
        var o = JSON.parse(s.slice(8)); MOVE.forEach(function (k) { if (typeof o[k] === 'string') localStorage.setItem(k, o[k]); });
        localStorage.setItem('tv.moved', '1'); location.reload(); return;
      }
      if (n) setTimeout(function () { apkUnpack(n - 1); }, 3000); else localStorage.setItem('tv.moved', '1');
    } catch (e) {}
  }
  setTimeout(function () { apkUnpack(8); }, 1500);
  if (Date.now() - (+localStorage.getItem('tv.apk.try') || 0) < 36e5) { setTimeout(apkCheck, 1500); setTimeout(apkCheck, 4000); }
  setTimeout(apkCheck, 12000); setInterval(apkCheck, 60000);   // (only on the channels screen, once a day at most)
  var lastSeen = Date.now(); setInterval(function () { lastSeen = Date.now(); }, 2000);   // a frozen page (Android TV in the background) stops this clock
  setTimeout(checkUpdate, 300);          // right away: an update found in the first seconds is switched to at once (see resumedAt)
  setInterval(function () { if (!document.hidden) { lastCheck = 0; checkUpdate(); } }, 5000);   // tiny file (≈60 bytes): a few ms of network every 5 s, nothing on screen
  setInterval(function () { if (updateReady && mode === 'browse' && Date.now() - lastInput > 10000) applyUpdate(); }, 2000);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) return;
    resumedAt = Date.now(); cameBack = true;
    if (updateReady) applyUpdate(); else { lastCheck = 0; checkUpdate(); }
  });

  // ================= 1.2: icons, sport today, reminders, one search, screensaver, colour, report =================
  // ---------- one set of drawn icons instead of emoji (which look different on every TV) ----------
  var IC = {
    tv: '<rect x="3" y="5" width="18" height="12" rx="2"/><path d="M8 21h8"/>', radio: '<rect x="3" y="9" width="18" height="11" rx="2"/><path d="M7 9l10-5"/><circle cx="8" cy="14.500" r="2.200"/><path d="M14 13h4M14 16.500h4"/>',
    guide: '<path d="M4 6h16M4 12h16M4 18h10"/>', masks: '<path d="M4 5h10v6a5 5 0 0 1-10 0zM7 8h.01M11 8h.01M7 11.500q2 1.500 4 0"/><path d="M16.500 9H20v5a5 5 0 0 1-7 4.500"/>',
    film: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M8 5v14M16 5v14M3 10h5M3 14.500h5M16 10h5M16 14.500h5"/>', refresh: '<path d="M20 11a8 8 0 1 0-2.300 6.300"/><path d="M20 4v7h-7"/>',
    search: '<circle cx="11" cy="11" r="6.500"/><path d="M16 16l4.500 4.500"/>', home: '<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>', series: '<rect x="3" y="8" width="18" height="12" rx="2"/><path d="M6 5h12M8 2.500h8"/>',
    kids: '<circle cx="12" cy="12" r="8.500"/><path d="M9 10h.01M15 10h.01M8.500 14q3.500 3 7 0"/>', star: '<path d="M12 3.500l2.600 5.500 6 .7-4.400 4.100 1.200 5.900L12 16.800l-5.400 2.900 1.200-5.900L3.400 9.700l6-.7z"/>',
    play: '<path d="M7 4.500l12 7.500-12 7.500z"/>', next: '<path d="M5 5l9 7-9 7zM18 5v14"/>', note: '<path d="M9 18V5l11-2v13"/><circle cx="6.500" cy="18" r="2.500"/><circle cx="17.500" cy="16" r="2.500"/>',
    gig: '<circle cx="8.500" cy="15.500" r="5"/><circle cx="8.500" cy="15.500" r="1.300"/><path d="M12.200 12L19 5M17.500 3.500l3 3"/>',
    doc: '<rect x="3" y="7" width="12" height="11" rx="2"/><path d="M15 11l6-3v9l-6-3z"/>', mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.500 11a6.500 6.500 0 0 0 13 0M12 17.500V21"/>',
    spark: '<path d="M12 3l1.800 6.200L20 11l-6.200 1.800L12 19l-1.800-6.200L4 11l6.200-1.800z"/>', globe: '<circle cx="12" cy="12" r="8.500"/><path d="M3.500 12h17M12 3.500q5 8.500 0 17M12 3.500q-5 8.500 0 17"/>',
    cup: '<path d="M7 4h10v5a5 5 0 0 1-10 0zM7 6H4q0 4 3.500 4.500M17 6h3q0 4-3.500 4.500M12 14v4M8.500 20h7"/>', news: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 9h5v4H7zM15 9h3M15 12h3M7 16h11"/>',
    ball: '<circle cx="12" cy="12" r="8.500"/><path d="M12 8l3.800 2.800-1.500 4.400H9.700l-1.500-4.400zM12 8V3.600M15.800 10.800l4.300-1.300M14.300 15.200l2.600 3.700M9.700 15.200l-2.600 3.700M8.200 10.800L3.900 9.500"/>',
    box: '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v11h14V9M10 13h4"/>', gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.600 5.600l2.200 2.200M16.200 16.200l2.200 2.200M18.400 5.600l-2.200 2.200M7.800 16.200l-2.200 2.200"/>',
    back: '<path d="M5 5v14M19 5l-9 7 9 7z"/>', bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4"/>', help: '<circle cx="12" cy="12" r="8.500"/><path d="M9.500 9.500a2.500 2.500 0 1 1 3.500 2.300c-.8.400-1 .9-1 1.700M12 16.500h.01"/>', flag: '<path d="M5 21V4h14l-3 4.500 3 4.500H5"/>'
  };
  function ic(n) { return IC[n] ? '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">' + IC[n] + '</svg>' : ''; }
  var EMO = [['📺', 'tv'], ['📻', 'radio'], ['☰', 'guide'], ['🎭', 'masks'], ['🎞️', 'film'], ['🎞', 'film'], ['🎬', 'film'], ['⟳', 'refresh'], ['🔎', 'search'], ['🏠', 'home'], ['🇮🇱', 'flag'], ['🧸', 'kids'], ['🎵', 'note'], ['🎶', 'note'], ['🎤', 'mic'], ['🎸', 'gig'],
    ['🎙', 'mic'], ['😂', 'kids'], ['🆕', 'spark'], ['✨', 'spark'], ['🌍', 'globe'], ['🏆', 'cup'], ['📰', 'news'], ['⚽', 'ball'], ['📼', 'box'], ['🗄', 'box'], ['📁', 'box'], ['⏯', 'play'], ['⏭', 'next'], ['★', 'star'], ['⭐', 'star'], ['⚙', 'gear'], ['🔊', 'radio'], ['💬', 'news'], ['🍿', 'film']];
  // a title that begins with an emoji: the drawn icon in its place; an emoji we have no drawing for is simply dropped
  function icTitle(t) {
    t = String(t || '');
    for (var i = 0; i < EMO.length; i++) if (t.indexOf(EMO[i][0]) === 0) return ic(EMO[i][1]) + esc(t.slice(EMO[i][0].length).replace(/^[\ufe0f\ufe0e\s]+/, ''));
    return esc(t.replace(/^(?:[\ud83c-\ud83e][\udc00-\udfff]|[\u2600-\u27bf]|[\ufe0f\u200d])+\s*/, ''));
  }
  (function () { var b = document.querySelectorAll('.top-btn'); for (var i = 0; i < b.length; i++) { var s = b[i].children[0], h = icTitle(s.textContent + ' '); if (h.indexOf('<svg') === 0) s.innerHTML = h; }  var q = document.querySelector('.vod-search span'); if (q) q.innerHTML = ic('search'); })();

  // ---------- sport today: the games on all the sports channels, live ones first ----------
  var GAME = /נגד|ליגה|ליגת|ליגות|גביע|מוקדמות|מחזור|גמר|טורניר|פורמולה|מוטו|nba|nfl|nhl|יורוליג|יורוקאפ|אליפות|ufc|טניס|גרנד|לה ליגה|פרמייר|בונדסליגה|סרייה|מונדיאל|יורו|אולימפי|כדורגל|כדורסל|מכבי|הפועל|בית"ר/i, RERUN = /חוזר|ש\.ח|ש"ח|תקציר|מהארכיון|קלאסי/;
  function sportRow() {
    if (isRadio()) return null;
    var now = Date.now(), end = new Date(); end.setHours(26, 0, 0, 0); var out = [], seen = {}, live = [];
    all.forEach(function (ch) {
      if (groupOf(ch) !== 'sports') return;
      (epg[epgOf[ch.key]] || []).forEach(function (p) {
        if (p.e <= now + 5 * 60e3 || p.s > +end || RERUN.test(p.t)) return;
        var k = p.t + '|' + Math.round(p.s / 6e5); if (seen[k]) return; seen[k] = 1;
        var o = { key: 'sp:' + ch.key + ':' + p.s, name: p.t, num: '', cats: [], flags: [], sources: [], logo: '', spCard: { ch: ch, p: p } };
        if (GAME.test(p.t + ' ' + (p.d || '').slice(0, 80))) out.push(o); else if (p.s <= now) live.push(o);
      });
    });
    if (out.length < 3) out = out.concat(live);
    if (out.length < 2) return null;
    out.sort(function (a, b) { var x = a.spCard.p, y = b.spCard.p, lx = x.s <= now, ly = y.s <= now; return lx !== ly ? (lx ? -1 : 1) : x.s - y.s; });
    return { title: '⚽ ספורט היום', sport: true, items: out.slice(0, 16) };
  }
  function spCardHTML(o) {
    var p = o.spCard.p, ch = o.spCard.ch, live = p.s <= Date.now(), im = (p.i || '').replace(/dstw=\d+/, 'dstw=400').replace(/dsth=\d+/, 'dsth=225');
    return '<div class="card jfcard spcard' + (live ? ' now' : '') + '" data-k="' + esc(o.key) + '">' + (im ? '<img loading="lazy" src="' + esc(im) + '" alt="" onerror="this.style.visibility=\'hidden\'">' : '') +
      '<i class="shd"></i><span class="sp-t">' + (live ? 'עכשיו' : (reminded(ch, p) ? ic('bell') : '') + hhmm(p.s)) + '</span><span class="sp-c">' + esc(shortName(ch)) + '</span><div class="name">' + esc(p.t) + '</div>' + (live ? '<i class="jc-bar"><b style="width:' + pct(p) + '%"></b></i>' : '') + '</div>';
  }
  function spOK(o) {
    var c = o.spCard; if (c.p.s <= Date.now() + 60e3) { enterPlayer(c.ch, all); return; }
    remindToggle(c.ch, c.p); rendered = {}; renderRows(); applyFocus();
  }

  // ---------- reminders: OK on a programme that hasn't started; a minute before it starts — a note with one press to go there ----------
  var reminds = load('tv.remind', []) || [], remNow = null, remT = null;
  function reminded(ch, p) { return reminds.some(function (r) { return r.k === ch.key && r.s === p.s; }); }
  function remindToggle(ch, p) {
    var had = reminded(ch, p); reminds = reminds.filter(function (r) { return !(r.k === ch.key && r.s === p.s) && r.s > Date.now() - 60e3; });
    if (!had) reminds.push({ k: ch.key, s: p.s, t: p.t, n: shortName(ch) });
    save('tv.remind', reminds); toast(had ? 'התזכורת בוטלה' : 'אזכיר לך ב־' + hhmm(p.s - 60e3) + ' · ' + p.t);
  }
  function remClose() { remNow = null; clearTimeout(remT); $('remind').classList.add('hidden'); }
  function remGo() {
    var ch = byKey(remNow.k); remClose(); if (!ch) return;
    if (mode === 'vod') { if (vodLevel) vodLevel = 0; mode = 'browse'; vodShow(false); }
    if (mode === 'guide') closeGuide();
    if (mode === 'player') { cuHide(); plHide(); zsHide(); if (current && current.vod) exitVodPlayer(); if (mode === 'vod') { mode = 'browse'; vodShow(false); } }
    enterPlayer(ch, all);
  }
  setInterval(function () {
    if (remNow || !reminds.length) return;
    var now = Date.now(), due = reminds.filter(function (r) { return r.s - now < 60e3 && r.s - now > -120e3; })[0];
    var left = reminds.filter(function (r) { return r.s - now > -120e3 && r !== due; });
    if (left.length !== reminds.length) { reminds = left; save('tv.remind', reminds); }
    if (!due || (mode === 'player' && current && current.key === due.k)) return;
    remNow = due; $('remind').innerHTML = ic('bell') + '<div><b>' + esc(due.t) + '</b><span>' + (due.s > now ? 'מתחיל עכשיו' : 'התחיל') + ' · ' + esc(due.n) + '</span></div><em><kbd>OK</kbd> מעבר לערוץ</em>';
    $('remind').classList.remove('hidden'); remT = setTimeout(remClose, 30000);
  }, 5000);
  $('remind').addEventListener('click', function () { if (remNow) remGo(); });

  // ---------- concerts: whole shows from YouTube, in YouTube's own player (a small page of ours on the site: g.html) ----------
  // the list is a file on the site, filled again every day by a job on GitHub: a new concert appears without a new version
  var gigRows = null, gig = null;
  function gigItem(x) {
    var h = Math.floor(x.min / 60), m = x.min % 60, len = h ? (h === 1 ? 'שעה' : h === 2 ? 'שעתיים' : h + ' שעות') + (m ? ' ו-' + m + ' דק׳' : '') : m + ' דק׳', p = vodPos()['yt:' + x.id];
    var it = { t: x.t, d: x.d || '', m: [x.y || '', len, x.q >= 2160 ? '4K' : x.q >= 720 ? 'HD' : x.q && x.q < 480 ? 'איכות נמוכה' : ''].filter(Boolean).join(' · '), when: x.y ? String(x.y) : '', img: 'https://i.ytimg.com/vi/' + x.id + '/mqdefault.jpg',
      bg: 'https://i.ytimg.com/vi/' + x.id + '/hqdefault.jpg', href: 'yt:' + x.id, yt: x.id, s: x.s || '', pct: p && p.d ? Math.round(p.t / p.d * 100) : 0 };
    it.go = function () { gigPlay(it); };
    return it;
  }
  function gigsLoad(cb) {
    var use = function (txt) { try { var g = JSON.parse(txt); if (g.rows && g.rows.length) { gigRows = g.rows.map(function (r) { return { k: r.k || '', title: r.title, items: r.items.map(gigItem) }; }); return true; } } catch (e) {} return false; };
    var c = load('tv.gigs', null), had = !!(c && c.t && use(c.t)); if (had) cb(gigRows);
    fetchText(UPDATE_BASE + 'gigs.json?t=' + Math.floor(Date.now() / 6e5)).then(function (t) { if (had && c.t === t) return; if (use(t)) { save('tv.gigs', { t: t }); cb(gigRows); } }).catch(function () { if (!had) cb([]); });
  }
  function gigsTabs() {
    var pos = vodPos(), seen = {}, go = [], T = { all: [], 'new': [], il: [], world: [], aid: [] };
    gigRows.forEach(function (r) { r.items.forEach(function (it) { var p = pos[it.href]; it.pct = p && p.d ? Math.round(p.t / p.d * 100) : 0; if (p && !seen[it.href]) { seen[it.href] = 1; it.at = p.at || 0; go.push(it); } }); });
    go.sort(function (a, b) { return b.at - a.at; });
    gigRows.forEach(function (r) { T.all.push(r); (r.k === 'new' ? T['new'] : /לייב אייד/.test(r.title) ? T.aid : /ישראל|נשף|משותפים/.test(r.title) ? T.il : T.world).push(r); });
    if (go.length) T.all.unshift({ k: 'go', title: '▶ להמשיך לצפות', items: go.slice(0, 20) });
    return T;
  }
  function gigsOpen() {
    vodTab = 'all'; vodR = 0; vodC = 0; vodQ = ''; $('vod-q').value = ''; $('vod-q').placeholder = 'חיפוש: אמן, הופעה…'; $('vod-foot').textContent = 'הופעות מלאות מ-YouTube · OK צפייה · ▲ לשוניות וחיפוש · חזור יציאה';
    $('vod-rows').innerHTML = '<div class="ve-msg">טוען הופעות…</div>'; var gen = ++vodGen;
    gigsLoad(function (rs) {
      if (gen !== vodGen || mode !== 'vod' || vodSrc !== 'gigs') return;
      if (!rs.length) { $('vod-rows').innerHTML = '<div class="ve-msg">לא הצלחתי לטעון את ההופעות. נסו שוב בעוד רגע.</div>'; return; }
      gigsFill();
    });
  }
  function gigsFill() { jfTabsData = gigsTabs(); vodBase = jfTabsData[vodTab] || []; if (!vodQ) vodRows = vodBase; if (vodR >= vodRows.length) { vodR = 0; vodC = 0; } if (!gig) renderVod(); }
  function gigPlay(it) {
    var p = vodPos()[it.href];
    if (p && p.t > 60) { askResume({ key: it.href, name: it.t, gig: it }, p); return; }
    gigStart(it, 0);
  }
  function gigStart(it, at) {
    gigDrop(); trailerStop(); if (current || hls) stopPlayback();             // one picture decoder on a TV
    clearTimeout(previewT);
    var f = document.createElement('iframe'), x = gig = { it: it, f: f, t: at, d: 0, st: -1, to: null };
    f.setAttribute('allow', 'autoplay; encrypted-media; fullscreen; picture-in-picture'); f.setAttribute('allowfullscreen', ''); f.tabIndex = -1;
    f.src = UPDATE_BASE + 'g.html#' + it.yt + ',' + Math.floor(at) + ',' + (isTouch ? 1 : 0);
    $('gig-f').innerHTML = ''; $('gig-f').appendChild(f); $('gig-t').textContent = it.t; $('gig-m').textContent = [it.t, it.m, it.d].filter(Boolean).join(' · ');
    $('gig-msg').textContent = isTouch ? '' : 'פותח את ההופעה…'; $('gig').className = 'load'; document.body.classList.add('gig-on'); gigPaint(); gigShow(); dlog('gig ' + it.yt);
    x.wt = setTimeout(function () { if (gig === x && x.st !== 1 && !isTouch) gigFail(x, 'הנגן של YouTube לא נפתח במסך הזה. נסו שוב, או הופעה אחרת'); }, 30000);
  }
  function gigTell(o) { if (gig) try { gig.f.contentWindow.postMessage(o, '*'); } catch (e) {} }
  function gigSave(x) {
    if (!x || !(x.d > 0)) return; var m = vodPos(), k = x.it.href;
    if (x.t < 60 || x.t > x.d - 60) delete m[k]; else m[k] = { t: Math.floor(x.t), d: Math.floor(x.d), at: Date.now() };
    save('tv.vodpos', m);
  }
  function gigDrop() { var x = gig; if (!x) return; gigSave(x); gig = null; clearTimeout(x.wt); clearTimeout(x.sk); clearTimeout(x.hd); try { x.f.src = 'about:blank'; } catch (e) {} $('gig-f').innerHTML = ''; }
  function gigStop() {
    gigDrop(); $('gig').className = 'hidden'; document.body.classList.remove('gig-on'); try { window.focus(); } catch (e) {}
    if (mode === 'vod' && vodSrc === 'gigs' && gigRows) { gigsKeep(); } else if (mode === 'vod') renderVod();
  }
  function gigsKeep() {                                                    // back on the same card, though "carry on watching" may have come in above it
    var it = vodRows[vodR] && vodRows[vodR].items[vodC], k = vodRows[vodR] && vodRows[vodR].title; gigsFill();
    if (it) for (var r = 0; r < vodRows.length; r++) if (vodRows[r].title === k && vodRows[r].items.indexOf(it) >= 0) { vodR = r; vodC = vodRows[r].items.indexOf(it); }
    renderVod();
  }
  function gigFail(x, msg) { if (gig !== x) return; dlog('gig failed: ' + msg); gigStop(); toast(msg); }
  function gigNext(x) {                                                    // Live Aid and the like: the next part by itself
    var L = null; if (x.it.s) gigRows && gigRows.forEach(function (r) { var S = r.items.filter(function (i) { return i.s === x.it.s; }), n = S.map(function (i) { return i.yt; }).indexOf(x.it.yt); if (n >= 0 && S[n + 1]) L = S[n + 1]; });
    return L;
  }
  function gigPaint() {
    var x = gig; if (!x) return; var t = x.to == null ? x.t : x.to;
    $('gig-bar').firstChild.style.width = (x.d ? Math.min(100, t / x.d * 100) : 0) + '%'; $('gig-time').textContent = fmtClock(t) + (x.d ? ' / ' + fmtClock(x.d) : '');
    $('gig-st').textContent = x.st === 2 ? '❚❚' : '▶'; $('gig-n').classList.toggle('hidden', !gigNext(x));
  }
  function gigShow() { var x = gig; if (!x || isTouch) return; $('gig').classList.add('bar'); clearTimeout(x.hd); x.hd = setTimeout(function () { if (gig === x && x.st === 1 && x.to == null) $('gig').classList.remove('bar'); }, 4500); }
  function gigKey(k, rep) {
    var x = gig; if (k === K.BACK_TIZEN || k === K.BACK_ESC || k === K.BACKSPACE || k === 413) { if (!rep) gigStop(); return; }
    var side = k === K.LEFT || k === K.REW ? -1 : k === K.RIGHT || k === K.FF ? 1 : 0;       // like the films: ◀ back, ▶ forward
    if (x.muted && k === K.ENTER) { x.muted = false; gigTell({ g: 'sound' }); $('gig-msg').textContent = ''; $('gig').classList.remove('msg'); return; }
    if (side && x.d) {
      x.n = Date.now() - (x.la || 0) < 700 ? (x.n || 0) + 1 : 0; x.la = Date.now();
      x.to = Math.max(0, Math.min(x.d - 5, (x.to == null ? x.t : x.to) + side * (x.n > 12 ? 120 : x.n > 5 ? 60 : 10)));
      clearTimeout(x.sk); x.sk = setTimeout(function () { if (gig !== x) return; x.t = x.to; x.to = null; gigTell({ g: 'to', t: x.t }); gigShow(); }, 600);
    } else if ((k === K.ENTER || k === K.PLAY_PAUSE || k === K.PLAY || k === K.PAUSE) && !rep) { x.st = x.st === 2 ? 1 : 2; gigTell({ g: x.st === 2 ? 'pause' : 'play' }); }
    else if (k === K.RED) { x.t = 0; gigTell({ g: 'to', t: 0 }); }
    else if ((k === K.CH_UP || k === K.BLUE) && !rep) { var nx = gigNext(x); if (nx) { gigStart(nx, 0); return; } }
    gigPaint(); gigShow();
  }
  window.addEventListener('message', function (e) {
    var x = gig, d = e.data; if (!x || e.source !== x.f.contentWindow || !d || typeof d !== 'object') return;
    if (d.g === 't') {
      var was = x.st; x.t = d.t || x.t; x.d = d.d || x.d; x.st = d.st;
      if (d.st === 1 && was !== 1) { $('gig').classList.remove('load'); if (!x.muted) $('gig-msg').textContent = ''; clearTimeout(x.wt); gigShow(); }
      if (Date.now() - (x.sv || 0) > 15000) { x.sv = Date.now(); gigSave(x); }
      gigPaint();
    } else if (d.g === 'muted') { x.muted = true; $('gig').classList.add('msg'); $('gig-msg').textContent = 'OK להפעלת הקול'; }
    else if (d.g === 'end') { x.t = x.d; var n = gigNext(x); if (n) gigStart(n, 0); else gigStop(); }
    else if (d.g === 'err') gigFail(x, d.c === 100 || d.c === 101 || d.c === 150 ? 'ההופעה הזאת לא זמינה כרגע ב-YouTube' : 'YouTube לא הצליח לנגן (שגיאה ' + (d.c || '') + ')');
  });
  window.addEventListener('blur', function () { if (gig && !isTouch) setTimeout(function () { try { window.focus(); } catch (e) {} }, 50); });       // the remote's keys stay with the app
  $('gig-x').addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); gigStop(); });
  $('gig-n').addEventListener('click', function (e) { e.preventDefault(); var n = gig && gigNext(gig); if (n) gigStart(n, 0); });
  window.addEventListener('pagehide', function () { gigSave(gig); });
  document.addEventListener('visibilitychange', function () { if (document.hidden && gig) { gigSave(gig); if (!isTouch) gigTell({ g: 'pause' }); } });

  // ---------- one search for everything: channels, the guide, films and series, Kan's library ----------
  function searchAll(q) {
    var gen = ++vodGen, words = q.toLowerCase().split(/\s+/), now = Date.now(), R = { ch: [], tv: [], jf: [], who: [], gigs: [], kan: [] };
    var hit = function (t) { t = String(t || '').toLowerCase(); return words.every(function (w) { return t.indexOf(w) >= 0; }); };
    var go = function (ch) { return function () { mode = 'browse'; vodShow(false); enterPlayer(ch, all); }; };
    all.forEach(function (ch) {
      if (ch.radio) return;
      if (hit(ch.name + ' ' + (ch.orig || '')) || String(ch.num) === q) R.ch.push({ t: ch.num + ' · ' + shortName(ch), d: (nowNext(ch) && nowNext(ch).now || {}).t || '', img: ch.logo || '', href: 'ch:' + ch.key, logo: 1, go: go(ch) });
      (epg[epgOf[ch.key]] || []).forEach(function (p) {
        if (p.e <= now || !hit(p.t + ' ' + (p.d || ''))) return;
        var live = p.s <= now;
        R.tv.push({ s: p.s + (hit(p.t) ? 0 : 1e13), t: p.t, m: (live ? 'עכשיו' : dayName(p.s) + ' ' + hhmm(p.s)) + ' · ' + shortName(ch), when: (live ? 'עכשיו' : dayName(p.s) + ' ' + hhmm(p.s)) + ' · ' + shortName(ch), d: p.d || '', img: p.i || ch.logo || '', href: 'tv:' + ch.key + p.s, go: live ? go(ch) : function () { remindToggle(ch, p); } });
      });
    });
    R.tv.sort(function (a, b) { return a.s - b.s; }); R.tv = R.tv.slice(0, 40);
    var kan = function () {
      var c = load('tv.vod.cat6', null), seen = {}; R.kan = [];
      (c && c.rows || []).forEach(function (r) { r.items.forEach(function (it) { if (!seen[it.href] && hit(it.t + ' ' + it.d)) { seen[it.href] = 1; R.kan.push(it); } }); });
      R.kan = R.kan.concat(searchEpisodes(words)).slice(0, 80);
    };
    var wait = (jf ? 1 : 0) + (kanIdx ? 0 : 1);
    var draw = function (first) {
      if (gen !== vodGen || vodQ !== q || vodSrc !== 'all') return;
      vodRows = [['ch', '📺 ערוצים'], ['tv', '☰ בלוח השידורים'], ['jf', '🎬 סרטים וסדרות'], ['who', '🎬 בהשתתפות'], ['gigs', '🎸 הופעות'], ['kan', '🎭 ספריית כאן']].filter(function (x) { return R[x[0]].length; }).map(function (x) { return { k: x[0], title: x[1], items: R[x[0]] }; });
      if (!vodRows.length) vodRows = [{ k: 'q', title: wait > 0 ? 'מחפש "' + q + '"…' : 'לא נמצא "' + q + '"', items: [] }];
      if (first) { vodR = 0; vodC = 0; } else if (vodR >= vodRows.length) vodR = 0;
      if (mode === 'vod' && vodLevel === 0) renderVod();
    };
    kan(); draw(true);
    gigsLoad(function (rs) { var sn = {}; R.gigs = []; rs.forEach(function (r) { r.items.forEach(function (it) { if (!sn[it.href] && hit(it.t + ' ' + it.d)) { sn[it.href] = 1; R.gigs.push(it); } }); }); if (R.gigs.length) draw(); });
    if (!kanIdx) loadKanIndex(function () { wait--; kan(); draw(); });
    if (jf) jfReq('GET', '/Persons?searchTerm=' + encodeURIComponent(q) + '&Limit=3&UserId=' + jf.u).then(function (r) {       // films with this actor or director
      var ids = (r.Items || []).map(function (x) { return x.Id; }); if (!ids.length) return;
      return jfReq('GET', '/Users/' + jf.u + '/Items?PersonIds=' + ids.join(',') + '&Recursive=true&IncludeItemTypes=Movie,Series&Limit=40' + JF_FIELDS).then(function (x) { R.who = (x.Items || []).map(jfItem); draw(); });
    }).catch(function () {});
    if (jf) jfReq('GET', '/Users/' + jf.u + '/Items?searchTerm=' + encodeURIComponent(q) + '&Recursive=true&IncludeItemTypes=Movie,Series,Episode&Limit=40' + JF_FIELDS).then(function (r) { wait--; R.jf = (r.Items || []).map(jfItem); draw(); }).catch(function () { wait--; draw(); });
  }

  // ---------- the room's colour follows the picture in focus ----------


  // ---------- "something doesn't work": the whole technical report as a code to scan; it goes only to the phone that scans it ----------
  var repOn = false;
  function b64u(s) { return btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function reportText() {
    var ch = current, clean = function (x) { return String(x).replace(/((?:api_?key|token|apikey|pw|playSessionId|deviceId)=)[^&\s"]+/gi, '$1…').replace(/https?:\/\/([^\/\s]+)\/\S*/g, '$1/…').replace(/ \[[^\]]*\]$/, ''); };
    var tv = (/Tizen [\d.]+|Web0S|Android [\d.]+|iPhone OS [\d_]+|Windows|Mac OS X/.exec(navigator.userAgent) || ['?'])[0];
    return ['Hila TV ' + verText() + ' · ' + tv + ' · ' + (NV ? NV.kind : 'web'), new Date().toLocaleString('he-IL'), 'מסך: ' + mode + (ch ? ' · ' + ch.name + (ch.num ? ' (' + ch.num + ')' : '') : ''),
      ch ? 'נגן: ' + (nat.on ? 'טלוויזיה' : 'רגיל') + ' · ' + (video.videoWidth || 0) + 'x' + (video.videoHeight || 0) + ' · מצב ' + video.readyState + (video.paused ? ' מושהה' : '') + (ch.jfHow ? ' · ' + ch.jfHow : '') : '', '—']
      .concat(dbg.slice(-14).map(clean)).filter(Boolean).join('\n').slice(0, 640);
  }
  function reportShow() {
    var t = reportText(), url = UPDATE_BASE + 'r.html#' + b64u(t); if (url.length > 950) url = UPDATE_BASE + 'r.html#' + b64u(t.slice(0, 480));
    var qr = qrcode(0, 'L'); qr.addData(url); qr.make(); repOn = true;
    $('report').innerHTML = '<div class="rp-t"><h2>משהו לא עובד?</h2><p>סרקו עם מצלמת הטלפון. הדוח המלא ייפתח שם, עם כפתור להעתקה.</p><pre dir="auto">' + esc(t.split('\n').slice(0, 4).join('\n')) + '</pre><small>הדוח עובר רק לטלפון שסורק אותו, בלי סיסמאות. חזור — סגירה</small></div><div class="rp-q">' + qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true }) + '</div>';
    $('report').classList.remove('hidden');
  }
  function reportHide() { repOn = false; $('report').classList.add('hidden'); }
  $('report').addEventListener('click', reportHide);
  // keys for the things above; true = used
  function plusKey(k, e) {
    var back = k === K.BACK_TIZEN || k === K.BACK_ESC || k === K.BACKSPACE || k === 461;
    if (repOn) { if (back || k === K.ENTER) reportHide(); return true; }
    if (remNow && k === K.ENTER) { if (!e.repeat) remGo(); return true; }
    if (remNow && back) { remClose(); return true; }
    if (skipSeg && skipSeg.show && k === K.ENTER && mode === 'player' && !cuOpen() && !lang) { if (!e.repeat) skipGo(); return true; }
    return false;
  }

  // ---------- films: small pictures while moving along the bar (made by the server), and "skip the intro" ----------
  var trick = null, skipSeg = null;
  function filmExtras(ch) {
    trick = null; skipSeg = null; skipPaint(); if (!ch || !ch.jfId || !jf) return;
    var id = ch.jfId, same = function () { return current && current.jfId === id; };
    jfReq('GET', '/Users/' + jf.u + '/Items/' + id + '?Fields=Trickplay').then(function (r) {
      if (!same() || !r.Trickplay) return; var src = Object.keys(r.Trickplay)[0], ws = r.Trickplay[src] || {}, w = Object.keys(ws).map(Number).sort(function (a, b) { return a - b; }).filter(function (x) { return x >= 300; })[0] || Object.keys(ws)[0];
      if (!w) return; var m = ws[w]; trick = { id: id, src: src, w: +w, W: m.Width, H: m.Height, tw: m.TileWidth, th: m.TileHeight, n: m.ThumbnailCount, ms: m.Interval }; trickLoad(video.currentTime || 0);
    }).catch(function () {});
    jfReq('GET', '/MediaSegments/' + id + '?includeSegmentTypes=Intro').then(function (r) {
      var s = same() && (r.Items || [])[0]; if (s) skipSeg = { a: s.StartTicks / 1e7, b: s.EndTicks / 1e7, show: false };
    }).catch(function () {});
  }
  function trickUrl(n) { return jf.s + '/Videos/' + trick.id + '/Trickplay/' + trick.w + '/' + n + '.jpg?mediaSourceId=' + trick.src + '&ApiKey=' + jf.t; }
  function trickLoad(at) {                                       // the sheet around here and the ones beside it, ready before they are needed
    var per = trick.tw * trick.th, n = Math.floor(at * 1000 / trick.ms / per), last = Math.floor((trick.n - 1) / per);
    [n, n + 1, n - 1].forEach(function (x) { if (x >= 0 && x <= last && !(trick.got || (trick.got = {}))[x]) { trick.got[x] = new Image(); trick.got[x].onload = function () { if (trickAt != null) trickPaint(trickAt); }; trick.got[x].src = trickUrl(x); } });
  }
  var trickAt = null;
  function trickPaint(at) {
    var el = $('cu-trick'); if (!el) return; trickAt = at == null ? null : at;
    var on = at != null && !!trick && !!current && current.jfId === trick.id; document.body.classList.toggle('tricking', on);
    if (!on) { el.style.display = 'none'; return; }
    trickLoad(at);
    var i = Math.max(0, Math.min(trick.n - 1, Math.floor(at * 1000 / trick.ms))), per = trick.tw * trick.th, k = i % per, f = 340 / trick.W;
    var im = trick.got && trick.got[Math.floor(i / per)]; if (!im || !im.naturalWidth) { el.style.display = 'none'; return; }   // still on its way: just the time, never a black box
    var u = trickUrl(Math.floor(i / per));
    el.style.cssText = 'display:block;width:340px;height:' + Math.round(trick.H * f) + 'px;background-image:url("' + u + '");background-size:' + 340 * trick.tw + 'px auto;background-position:-' + 340 * (k % trick.tw) + 'px -' + Math.round(trick.H * f * Math.floor(k / trick.tw)) + 'px;left:' + $('cu-knob').style.left;
  }
  function skipPaint() { var el = $('skip'); if (el) el.classList.toggle('hidden', !(skipSeg && skipSeg.show)); }
  function skipGo() { var t = skipSeg.b; skipSeg = null; skipPaint(); jumpedAt = Date.now(); if (!jumpWatch(current, t)) video.currentTime = t; }
  $('skip').addEventListener('click', function () { if (skipSeg) skipGo(); });
  setInterval(function () {
    var ch = current; if ((ch && ch.jfId || '') !== (filmExtras.id || '')) { filmExtras.id = ch && ch.jfId || ''; filmExtras(ch); }
    if (!skipSeg) return; var t = video.currentTime, on = mode === 'player' && t >= skipSeg.a && t < skipSeg.b - 2; if (on !== skipSeg.show) { skipSeg.show = on; skipPaint(); }
  }, 700);

  // ---------- subtitles to your taste ----------
  var subSet = Object.assign({ size: 1, col: 0, pos: 0 }, load('tv.subs', {}) || {}), subShift = 0;
  var SUBOPT = [['size', 'גודל', ['קטן', 'רגיל', 'גדול', 'ענק']], ['col', 'צבע', ['לבן', 'צהוב', 'תכלת']], ['pos', 'מיקום', ['למטה', 'גבוה יותר']]];
  function subApply() { var e = $('subs'); e.setAttribute('data-size', subSet.size); e.setAttribute('data-col', subSet.col); e.setAttribute('data-pos', subSet.pos); }
  subApply();
  function subOpts() {
    return SUBOPT.map(function (o) { return { n: o[1] + ': ' + o[2][subSet[o[0]]], act: function () { subSet[o[0]] = (subSet[o[0]] + 1) % o[2].length; save('tv.subs', subSet); subApply(); } }; })
      .concat([{ n: 'להקדים חצי שנייה', act: function () { subShift -= 0.5; } }, { n: 'לאחר חצי שנייה', act: function () { subShift += 0.5; } }]);
  }
  function subShiftText() { return subShift ? 'סנכרון: ' + (subShift > 0 ? 'מאוחר ב-' : 'מוקדם ב-') + Math.abs(subShift) + ' שנ׳' : ''; }

  // ================= 1.3: catching up with the broadcast, trailers, voice search, a film's own title, the card that grows =================
  // ---------- behind the live broadcast: a little faster until it is reached ----------
  var chase = 0, CHASE = [0, 1.25, 1.5];
  function chaseNext() {
    if (!ts || behindLive() < 30) { toast('כבר בשידור חי'); return; }
    chase = CHASE[(CHASE.indexOf(chase) + 1) % CHASE.length]; chaseSet();
    toast(chase ? 'מהירות ' + chase + ' עד השידור החי' : 'מהירות רגילה');
  }
  function chaseSet() { try { video.preservesPitch = true; video.playbackRate = chase || 1; } catch (e) {} chasePaint(); }
  function chasePaint() {
    var el = $('chase'), on = !!(chase && ts); el.classList.toggle('hidden', !on); if (!on) return;
    var m = Math.max(1, Math.round(behindLive() / (chase - 1) / 60));
    el.innerHTML = '<b dir="ltr">×' + chase + '</b> שידור חי בעוד ' + (m < 60 ? m + ' דק׳' : Math.floor(m / 60) + ':' + ('0' + m % 60).slice(-2) + ' שע׳');
  }
  setInterval(function () {
    if (!chase) return;
    if (!ts || !current || current.vod) { chase = 0; chaseSet(); return; }
    if (!video.paused && video.playbackRate !== chase) chaseSet();                 // a jump opens the stream again at normal speed
    if (behindLive() < 25 && behindLive() > 0) { chase = 0; chaseSet(); goLive(); return; }
    chasePaint();
  }, 1000);

  // ---------- a film's line in the player: year, length, when it ends by the clock ----------
  function filmMeta(ch) {
    var it = ch.jfIt || {}, m = (it.m || '').split(' · '), dur = video.duration || (ch.jfMs && 0) || (it.jf && it.jf.min * 60) || 0, out = [];
    if (it.jf && it.jf.type === 'Episode') m.shift();
    m.forEach(function (x) { if (/^\d{4}$/.test(x) && (ch.name || '').indexOf(x) < 0 || /ד׳$|דק׳$/.test(x)) out.push(x); });
    if (current === ch && dur > 60 && isFinite(dur)) out.push('נגמר ב-' + clockOf(Date.now() + Math.max(0, dur - (video.currentTime || 0)) * 1000));
    return out.join(' · ') || 'VOD';
  }

  // ---------- resting on a film: its trailer plays quietly behind the title ----------
  // the server's own trailer file, else the YouTube one the server knows of (YouTube's player, in a page of ours: t.html)
  var tr = null, trT = null, trBad = load('tv.trailer.bad', 0);
  function trailerStop() {
    clearTimeout(trT); if (!tr) return; var x = tr; tr = null; clearTimeout(x.t);
    var h = $('vi-tr'); h.classList.remove('on');
    var v = h.querySelector('video'); if (v) { try { v.pause(); v.removeAttribute('src'); v.load(); } catch (e) {} }
    h.innerHTML = '';
  }
  function trailerArm(it) {
    trailerStop();
    if (isTouch || vodSrc === 'kan' || !jf || !it.jf || (it.jf.type !== 'Movie' && it.jf.type !== 'Series') || trBad >= 3) return;
    trT = setTimeout(function () {
      if (mode !== 'vod' || vodLevel) return;
      var x = tr = { it: it }, same = function () { return tr === x && mode === 'vod' && !vodLevel && !vodBusy; };
      jfReq('GET', '/Users/' + jf.u + '/Items/' + it.jf.id + '/LocalTrailers').catch(function () { return []; }).then(function (L) {
        if (!same()) return;
        if (L && L.length) { trailerFile(x, L[0]); return; }
        jfReq('GET', '/Users/' + jf.u + '/Items/' + it.jf.id).then(function (d) {
          if (!same()) return; var id = '';
          (d.RemoteTrailers || []).some(function (r) { var m = /(?:youtu\.be\/|[?&]v=|\/embed\/)([\w-]{11})/.exec(r.Url || ''); if (m) id = m[1]; return !!m; });
          if (id) trailerTube(x, id);
        }).catch(function () {});
      });
    }, 2000);
  }
  function trailerOn(x) { if (tr !== x) return; clearTimeout(x.t); $('vi-tr').classList.add('on'); if (trBad) { trBad = 0; save('tv.trailer.bad', 0); } }
  function trailerFail(x) { if (tr !== x) return; trailerStop(); trBad++; save('tv.trailer.bad', trBad); }       // a TV that can't: three times and no more
  function trailerClear() { if (current || hls) { stopPlayback(); } }                                          // one picture decoder on a TV: the channel behind gives it up
  function trailerFile(x, f) {
    trailerClear(); var v = document.createElement('video'); v.muted = true; v.setAttribute('playsinline', ''); v.autoplay = true;
    v.addEventListener('playing', function () { trailerOn(x); }); v.addEventListener('error', function () { trailerFail(x); }); v.addEventListener('ended', function () { if (tr === x) trailerStop(); });
    v.src = jf.s + '/Videos/' + f.Id + '/stream.mp4?static=false&VideoCodec=h264&AudioCodec=aac&MaxHeight=720&VideoBitrate=4000000&ApiKey=' + jf.t;
    $('vi-tr').appendChild(v); var p = v.play(); if (p && p.catch) p.catch(function () {});
    x.t = setTimeout(function () { trailerFail(x); }, 15000);
  }
  function trailerTube(x, id) {
    trailerClear(); var f = document.createElement('iframe'); f.setAttribute('allow', 'autoplay; encrypted-media'); f.tabIndex = -1; f.src = UPDATE_BASE + 't.html#' + id;
    x.frame = f; $('vi-tr').appendChild(f); x.t = setTimeout(function () { trailerFail(x); }, 15000);
  }
  window.addEventListener('message', function (e) {
    if (!tr || !tr.frame || e.source !== tr.frame.contentWindow) return;
    if (e.data === 'tr:on') trailerOn(tr); else if (e.data === 'tr:end') trailerStop(); else if (e.data === 'tr:no') { trailerStop(); }   // (this one may not be shown outside YouTube: not the TV's fault)
  });

  // ---------- voice search ----------
  var micF = false, micRec = null, SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  function micCan() { return !!((AND && (AND.voice || AND.installApk)) || (!AND && SR && window.isSecureContext && !isTizen && !isWebOS && !/Tizen|SMART-TV|SmartTV/i.test(navigator.userAgent))); }
  function micPaint() { var b = $('vod-mic'); b.classList.toggle('hidden', !(vodSrc === 'all' && micCan())); b.classList.toggle('f', micF && vodR < 0 && !isTouch); }
  function micGo() {
    if (AND) { if (AND.voice) AND.voice(); else { toast('חיפוש בקול צריך את האפליקציה החדשה'); mode = 'browse'; vodShow(false); applyFocus(); apkShow('new'); } return; }
    if (micRec) { try { micRec.stop(); } catch (e) {} return; }
    var r = micRec = new SR(); r.lang = 'he-IL'; r.interimResults = false; $('vod-mic').classList.add('on');
    r.onresult = function (e) { window.tvVoice(e.results[0][0].transcript); };
    r.onerror = function (e) { if (e.error !== 'aborted') toast(e.error === 'not-allowed' ? 'צריך לאשר את המיקרופון' : 'לא שמעתי. נסו שוב'); };
    r.onend = function () { micRec = null; $('vod-mic').classList.remove('on'); };
    try { r.start(); } catch (e) { micRec = null; }
  }
  // "a film with Tom Hanks", "look for Sport 5" → the words that matter
  function micWords(t) {
    var q = String(t || '').trim().replace(/[.?!]+$/, '').replace(/^(?:בבקשה\s+)?(?:תחפשי?|חפשי?|לחפש|תמצאי?|תראי? לי|תפתחי?|פתחי?|אני רוצה(?: לראות)?)\s+(?:לי\s+)?(?:את\s+)?/, '');
    var by = q.replace(/^(?:סרטים|סרט|סדרות|סדרה|תוכניות|תוכנית)\s+(?:של|עם|על)\s+/, '');
    return (by !== q ? by : q.replace(/^(?:הסרט|הסדרה|התוכנית|סרט|סדרה)\s+(?=[^\s\d])/, '')).trim();
  }
  window.tvVoice = function (t) {
    var q = micWords(t); if (!q) { toast('לא שמעתי. נסו שוב'); return; }
    if (mode !== 'vod' || vodSrc !== 'all') openVod('all');
    micF = false; $('vod-q').value = q; vodSearch(q);
  };
  $('vod-mic').innerHTML = ic('mic'); $('vod-mic').addEventListener('click', function (e) { e.stopPropagation(); micGo(); });

  // ---------- OK on a card: the card itself grows into the player ----------
  function growCard() {
    var c = document.querySelector('#rows .card.focus'); if (isTouch || isTizen || isWebOS || !c || !c.animate) return;      // (Samsung, LG: opening the channel comes before decoration)
    var im = c.querySelector('img'), src = im && im.naturalWidth && im.style.visibility !== 'hidden' ? im.src : '', a = c.getBoundingClientRect(), W = innerWidth, H = innerHeight;
    if (!a.width) return;
    var g = document.createElement('div'); g.id = 'grow'; if (src) { var i = document.createElement('img'); i.src = src; g.appendChild(i); }
    g.style.cssText = 'left:' + a.left + 'px;top:' + a.top + 'px;width:' + a.width + 'px;height:' + a.height + 'px'; document.body.appendChild(g);
    var to = 'translate(' + (W / 2 - a.left - a.width / 2) + 'px,' + (H / 2 - a.top - a.height / 2) + 'px) scale(' + W / a.width + ',' + H / a.height + ')';
    var an = g.animate([{ transform: 'none', opacity: 1 }, { transform: to, opacity: .85, offset: .7 }, { transform: to, opacity: 0 }], { duration: 320, easing: 'cubic-bezier(.2,.7,.2,1)' });
    var end = function () { if (g.parentNode) g.parentNode.removeChild(g); }; an.onfinish = end; setTimeout(end, 600);
  }

  // ---------- boot ----------
  if (/lite=1/.test(location.search)) document.body.classList.add('lite');
  loadCountries();
  loadChannels();
})();
