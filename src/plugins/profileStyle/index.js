/* Would Discord — profileStyle
   Чистый браузерный JS без import/require. Загрузчик оборачивает файл в IIFE.
   Возможности:
   1) кастомные бейджи в профиле + попап по клику
   2) рамки и формы аватаров
   3) шрифты и градиенты ников
   4) дата регистрации по Snowflake ID
   Все изменения только локальные: другие пользователи их не увидят.

   Настройки: window.WouldDiscord.settings (если есть) или localStorage["wd.profileStyle.config"].
   Ключ "@me" в users — это текущий аккаунт. Остальные ключи — ID пользователей.
   API из консоли: __wdProfileStyle.getConfig() / setConfig({...}) / stop() / start() */

(function () {
  'use strict';

  if (window.__wdProfileStyle && window.__wdProfileStyle.running) window.__wdProfileStyle.stop();

  var STORAGE_KEY = 'wd.profileStyle.config';
  var THEME_KEY = 'wd.theme';
  var DISCORD_EPOCH = 1420070400000;

  var FRAMES = {
    neon:    { color: '#19e3ff' },
    gold:    { color: '#ffd54a' },
    ember:   { color: '#ff6a3d' },
    glass:   { color: '#ffffff' },
    rainbow: { color: '#ff3c9e' }
  };
  var SHAPES = ['circle', 'squircle', 'flower', 'square', 'hexagon', 'diamond'];
  var CLIPPED = { flower: true, hexagon: true, diamond: true };

  var DEFAULT_CONFIG = {
    enabled: true,
    showRegDate: true,
    showUserId: false,
    theme: 'material3', // core + material3 | liquidGlass | fluent | viceCity
    accentColor: '', // '' = из темы, или '#f23044' и т.д.
    badgeDefs: [
      { id: 'supporter',    icon: '💎', title: 'Поддержавший', description: 'Поддержал проект (от 200 ₽ или 250 ⭐ Telegram Stars). Эксклюзивный значок профиля и градиент на ник.' },
      { id: 'dev',          icon: '🛠️', title: 'Разработчик',  description: 'Собирает Would Discord.' },
      { id: 'founder',      icon: '👑', title: 'Основатель',   description: 'С самого начала.' },
      { id: 'tester',       icon: '🧪', title: 'Тестировщик',  description: 'Нашёл баги до релиза.' },
      { id: 'night',        icon: '🌙', title: 'Ночная сова',  description: 'Онлайн, когда все спят.' },
      { id: 'veteran_2027', icon: '🏛️', title: 'Старожил',     description: 'Скачал Would Discord до конца января 2027 года.' }
    ],
    everyone: {},
    users: {
      '@me': {
        badges: [],
        frame: 'neon',
        shape: 'squircle',
        nick: { gradient: ['#ff3c9e', '#19e3ff'], angle: 90, animate: true, font: '' },
        banner: { mode: 'gradient', color1: '#f23044', color2: '#1b0c10', imageUrl: '' },
        profileTheme: { enabled: true, primary: '#210a0f', accent: '#f23044' }
      }
    }
  };

  /* ---------- конфиг ---------- */
  function bridge() { return window.WouldDiscord || null; }

  function loadConfig() {
    var saved = null;
    try {
      var b = bridge();
      if (b && b.settings && typeof b.settings.get === 'function') saved = b.settings.get('profileStyle');
    } catch (e) {}
    if (!saved) {
      try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'); } catch (e) {}
    }
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) {
      saved = null;
    }
    var clean = Object.assign({}, DEFAULT_CONFIG);
    if (saved) {
      Object.keys(saved).forEach(function (k) {
        if (k === '__proto__' || k === 'constructor' || k === 'prototype') return;
        clean[k] = saved[k];
      });
    }
    return clean;
  }

  function persist(cfg) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg)); } catch (e) {}
    try {
      var b = bridge();
      if (b && b.settings && typeof b.settings.set === 'function') b.settings.set('profileStyle', cfg);
    } catch (e) {}
  }

  var config = loadConfig();
  var running = false;
  var observer = null;
  var styleEl = null;
  var syncTimer = null;
  var scheduled = false;
  var touched = new Set();
  var extras = new Set();
  var popup = null;
  var myId = null;
  var installMeta = { earlyAdopter: Date.now() < Date.UTC(2027, 1, 1), firstSeenAt: new Date().toISOString(), deadline: '2027-01-31' };
  var registry = { remoteUrl: '', badges: [], userStyles: {} };

  function syncRemoteState() {
    var b = bridge();
    if (!b) return;
    if (typeof b.getInstallMeta === 'function') {
      b.getInstallMeta().then(function (meta) {
        if (meta && typeof meta.earlyAdopter === 'boolean') {
          var prev = JSON.stringify(installMeta);
          installMeta = meta;
          if (running && JSON.stringify(meta) !== prev) { stop(); start(true); }
        }
      }).catch(function () {});
    }
    if (typeof b.getBadgeRegistry === 'function') {
      b.getBadgeRegistry().then(function (reg) {
        if (reg && Array.isArray(reg.badges)) {
          var prevReg = JSON.stringify(registry);
          registry = reg;
          if (running && JSON.stringify(reg) !== prevReg) { stop(); start(true); }
        }
      }).catch(function () {});
    }
  }

  /* ---------- Snowflake ---------- */
  function snowflakeDate(id) {
    if (!/^\d{15,22}$/.test(String(id || ''))) return null;
    try {
      var d = new Date(Number(BigInt(id) >> 22n) + DISCORD_EPOCH);
      return Number.isNaN(d.getTime()) ? null : d;
    } catch (e) { return null; }
  }
  function fmtDate(d) {
    return d ? d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  }

  /* ---------- стили ---------- */
  var CSS = [
    '@property --wd-angle{syntax:"<angle>";inherits:false;initial-value:0deg}',
    '@keyframes wd-spin{to{--wd-angle:360deg}}',
    '@keyframes wd-nick-slide{to{background-position:200% 0}}',

    /* формы */
    '.wd-shape-circle{border-radius:50%!important}',
    '.wd-shape-squircle{border-radius:32%!important}',
    '.wd-shape-flower{border-radius:0!important;clip-path:polygon(50% 0%,63% 10%,79% 6%,85% 21%,96% 32%,90% 50%,96% 68%,85% 79%,79% 94%,63% 90%,50% 100%,37% 90%,21% 94%,15% 79%,4% 68%,10% 50%,4% 32%,15% 21%,21% 6%,37% 10%)!important}',
    '.wd-shape-square{border-radius:10%!important}',
    '.wd-shape-hexagon{border-radius:0!important;clip-path:polygon(25% 5%,75% 5%,100% 50%,75% 95%,25% 95%,0 50%)!important}',
    '.wd-shape-diamond{border-radius:0!important;clip-path:polygon(50% 0,100% 50%,50% 100%,0 50%)!important}',

    /* рамки */
    '.wd-frame-neon{outline:2px solid var(--wd-frame-color);outline-offset:1px;box-shadow:0 0 8px var(--wd-frame-color),0 0 18px var(--wd-frame-color)}',
    '.wd-frame-gold{box-shadow:0 0 0 2px #ffd54a,0 0 0 4px #8a6d1d,0 0 12px 2px rgba(255,213,74,.55)}',
    '.wd-frame-ember{box-shadow:0 0 0 2px #ff6a3d,0 0 12px 2px #ff3d00,0 0 22px 4px rgba(255,90,0,.45)}',
    '.wd-frame-glass{box-shadow:0 0 0 2px rgba(255,255,255,.55),0 0 0 4px rgba(255,255,255,.14),inset 0 0 8px rgba(255,255,255,.4)}',
    '.wd-frame-rainbow{box-sizing:border-box;border:3px solid transparent!important;background:conic-gradient(from var(--wd-angle),#ff3c3c,#ffd23c,#3cff7a,#3cd2ff,#6a3cff,#ff3cc8,#ff3c3c) border-box;animation:wd-spin 4s linear infinite}',
    '.wd-frame-host{filter:drop-shadow(0 0 4px var(--wd-frame-color)) drop-shadow(0 0 8px var(--wd-frame-color))}',

    /* ники */
    '.wd-nick{background-image:linear-gradient(var(--wd-nick-angle,90deg),var(--wd-nick-grad));-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;color:transparent}',
    '.wd-nick-animate{background-size:200% 100%;animation:wd-nick-slide 5s linear infinite}',

    /* профиль */
    '.wd-profile-extra{display:flex;flex-direction:column;gap:4px;margin:4px 0 6px 0}',
    '.wd-badges{display:flex;flex-wrap:wrap;gap:4px}',
    '.wd-badges-inline{display:inline-flex;align-items:center;gap:4px;margin-left:6px;vertical-align:middle;-webkit-text-fill-color:initial!important;color:var(--text-normal,#fff)!important}',
    '.wd-badge{all:unset;box-sizing:border-box;cursor:pointer;width:22px;height:22px;display:inline-flex;align-items:center;justify-content:center;font-size:15px;line-height:1;border-radius:6px;background:color-mix(in srgb,var(--wd-text,#fff) 10%,transparent);-webkit-text-fill-color:initial!important;transition:transform .12s ease,background-color .12s ease}',
    '.wd-badge:hover,.wd-badge:focus-visible{transform:translateY(-1px) scale(1.08);background:color-mix(in srgb,var(--wd-text,#fff) 16%,transparent)}',
    '.wd-badge:focus-visible{outline:2px solid var(--wd-accent,#5865f2);outline-offset:1px}',
    '.wd-badge img{width:18px;height:18px;object-fit:contain}',
    '.wd-regdate{font-size:12px;color:var(--text-muted,#949ba4)}',

    /* попап бейджа */
    '.wd-badge-popup{position:fixed;z-index:100000;width:240px;padding:12px 14px;border-radius:var(--wd-radius-md,10px);background:var(--background-floating,#111214);color:var(--text-normal,#dbdee1);border:1px solid var(--wd-border,rgba(255,255,255,.1));box-shadow:0 10px 30px rgba(0,0,0,.45);font-size:13px;line-height:1.4;animation:wd-pop .14s ease-out}',
    '@keyframes wd-pop{from{opacity:0;transform:translateY(4px) scale(.98)}to{opacity:1;transform:none}}',
    '.wd-badge-popup .wd-pop-head{display:flex;align-items:center;gap:10px;margin-bottom:6px}',
    '.wd-badge-popup .wd-pop-icon{font-size:26px;line-height:1}',
    '.wd-badge-popup .wd-pop-icon img{width:28px;height:28px;object-fit:contain}',
    '.wd-badge-popup .wd-pop-title{font-weight:700;font-size:14px;color:var(--header-primary,#fff)}',
    '.wd-badge-popup .wd-pop-desc{color:var(--text-muted,#949ba4)}',

    /* бесплатный баннер и тема карточки профиля (Nitro-стиль) */
    '.wd-banner-custom{background:var(--wd-banner-bg)!important;background-size:cover!important;background-position:center!important}',
    '.wd-banner-custom rect{fill:transparent!important}',
    '.wd-banner-custom foreignObject>div{background:var(--wd-banner-bg)!important;background-size:cover!important;background-position:center!important}',
    '.wd-profile-themed{--profile-gradient-primary-color:var(--wd-card-primary);--profile-gradient-secondary-color:var(--wd-card-accent);--profile-gradient-overlay-color:rgba(16,10,12,.72);background:linear-gradient(180deg,var(--wd-card-primary) 0%,rgba(20,18,24,.96) 55%)!important;border:1px solid color-mix(in srgb,var(--wd-card-accent) 45%,transparent)!important}',

    '@media (prefers-reduced-motion:reduce){.wd-frame-rainbow,.wd-nick-animate,.wd-badge-popup{animation:none!important}}'
  ].join('\n');

  function injectStyle() {
    if (styleEl) return;
    styleEl = document.createElement('style');
    styleEl.id = 'wd-profile-style-css';
    styleEl.textContent = CSS;
    document.head.appendChild(styleEl);
  }

  /* ---------- санитизация CSS и URL ---------- */
  var FORBIDDEN_OBJ_KEYS = { __proto__: 1, constructor: 1, prototype: 1 };
  function hasOwnSafe(obj, key) {
    return Boolean(obj && typeof key === 'string' && !FORBIDDEN_OBJ_KEYS[key] && Object.prototype.hasOwnProperty.call(obj, key));
  }
  function sanitizeCssColor(val, fallback) {
    var s = typeof val === 'string' ? val.trim() : '';
    if (/^#[0-9a-f]{3,8}$/i.test(s)) return s;
    if (/^(?:rgb|hsl)a?\(\s*[0-9.%\s,/+-]{3,40}\)$/i.test(s)) return s;
    return fallback || '';
  }
  function sanitizeFontFamily(val) {
    var s = typeof val === 'string' ? val.trim() : '';
    if (!s || s.length > 80) return '';
    return /^[A-Za-z0-9\s,'"-]+$/.test(s) ? s : '';
  }
  function sanitizeSafeImageSrc(val) {
    var s = typeof val === 'string' ? val.trim() : '';
    if (!s || s.length > 262144) return '';
    if (/^data:image\/(?:png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(s)) return s;
    try {
      var u = new URL(s);
      if (u.protocol === 'https:' && !u.username && !u.password) {
        return u.toString();
      }
    } catch (e) {}
    return '';
  }
  function sanitizeCssUrl(val) {
    var safe = sanitizeSafeImageSrc(val);
    if (!safe) return '';
    if (/[\r\n"'()\\;{}]/.test(safe)) return '';
    return safe;
  }

  /* ---------- вспомогательное ---------- */
  var AVATAR_RE = /\/(?:avatars|users)\/(\d{15,22})\/(?:avatars\/)?[^/?]+/;
  function idFromSrc(src) {
    var m = src && src.match(AVATAR_RE);
    return m ? m[1] : null;
  }

  function idFromReact(el) {
    try {
      var cur = el;
      for (var step = 0; step < 6 && cur; step++) {
        var keys = Object.keys(cur);
        for (var i = 0; i < keys.length; i++) {
          var k = keys[i];
          if (k.indexOf('__reactFiber$') === 0 || k.indexOf('__reactProps$') === 0) {
            var node = cur[k];
            for (var up = 0; up < 24 && node; up++) {
              var props = node.memoizedProps || node;
              if (props) {
                if (props.user && props.user.id) return String(props.user.id);
                if (props.currentUser && props.currentUser.id) return String(props.currentUser.id);
                if (props.author && props.author.id) return String(props.author.id);
                if (props.userId && /^\d{15,22}$/.test(String(props.userId))) return String(props.userId);
              }
              node = node.return;
            }
          }
        }
        cur = cur.parentElement;
      }
    } catch (e) {}
    return null;
  }

  function idFromStorage() {
    try {
      var raw = localStorage.getItem('user_id_cache');
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && /^\d{15,22}$/.test(String(parsed))) return String(parsed);
      }
    } catch (e) {}
    return null;
  }

  function detectMyId() {
    var pathName = (location && location.pathname) || '';
    var panel = document.querySelector('[class*="panels_"]');
    if (!panel || pathName.indexOf('/login') === 0 || pathName.indexOf('/register') === 0) {
      myId = null;
      return;
    }
    var img = panel.querySelector('img[src*="/avatars/"]');
    if (img) myId = idFromSrc(img.getAttribute('src')) || myId;
    if (!myId) {
      var panelUid = panel.querySelector('[data-user-id]');
      myId = (panelUid && panelUid.getAttribute('data-user-id')) || idFromReact(panel) || myId;
      if (!myId) {
        var inner = panel.querySelectorAll('[class*="avatarWrapper_"], [class*="nameTag_"], [class*="panelTitleContainer_"]');
        for (var i = 0; i < inner.length && !myId; i++) {
          myId = idFromReact(inner[i]);
        }
      }
    }
    if (!myId) {
      myId = idFromStorage() || myId;
    }
  }

  function detectMyName() {
    var selectors = [
      '[class*="panels_"] [class*="panelTitleContainer_"] [class*="text-"]',
      '[class*="panels_"] [class*="panelTitleContainer_"]',
      '[class*="panels_"] [class*="title_"]'
    ];
    for (var i = 0; i < selectors.length; i++) {
      var el = document.querySelector(selectors[i]);
      var txt = el ? (el.textContent || '').trim() : '';
      if (txt) return txt;
    }
    return '';
  }

  function extractProfileUserId(root, nickEl) {
    if (nickEl) {
      var rId = idFromReact(nickEl);
      if (rId) return rId;
    }
    var rootReactId = idFromReact(root);
    if (rootReactId) return rootReactId;
    var img = root.querySelector('img[src*="/avatars/"]');
    var id = img && idFromSrc(img.getAttribute('src'));
    if (id) return id;
    var uidEl = root.querySelector('[data-user-id]');
    if (uidEl) return uidEl.getAttribute('data-user-id');
    var myName = detectMyName();
    var nickTxt = nickEl ? (nickEl.textContent || '').trim() : '';
    if (myName && nickTxt && (nickTxt.indexOf(myName) !== -1 || myName.indexOf(nickTxt) !== -1)) {
      return myId || '@me';
    }
    return null;
  }

  function allBadgeDefs() {
    var map = Object.create(null);
    var order = [];
    var addList = function (list) {
      (list || []).forEach(function (b) {
        if (!b || !b.id || FORBIDDEN_OBJ_KEYS[b.id]) return;
        if (!map[b.id]) order.push(b.id);
        map[b.id] = b;
      });
    };
    addList(config.badgeDefs);
    addList(registry.badges);
    return order.map(function (id) { return map[id]; });
  }

  function settingsFor(id) {
    var s = Object.assign({}, config.everyone || {});
    var users = config.users || {};
    var realId = id === '@me' ? myId : id;
    if (hasOwnSafe(registry.userStyles, realId)) {
      s = Object.assign(s, registry.userStyles[realId]);
    }
    var isMe = Boolean(myId && (id === '@me' || id === myId));
    if (isMe && hasOwnSafe(users, '@me')) {
      var safeMe = Object.assign({}, users['@me']);
      delete safeMe.badges;
      s = Object.assign(s, safeMe);
    }
    if (hasOwnSafe(users, realId)) s = Object.assign(s, users[realId]);

    var combined = (hasOwnSafe(users, realId) && Array.isArray(users[realId].badges))
      ? users[realId].badges.slice()
      : [];
    if (realId && Array.isArray(registry.badges)) {
      registry.badges.forEach(function (b) {
        if (b && b.id && Array.isArray(b.users) && b.users.indexOf(realId) !== -1) {
          if (combined.indexOf(b.id) === -1) combined.push(b.id);
        }
      });
    }
    if (isMe && installMeta && installMeta.earlyAdopter && !s.hideVeteran) {
      if (combined.indexOf('veteran_2027') === -1) combined.push('veteran_2027');
    }
    s.badges = combined;
    if (combined.indexOf('supporter') !== -1 && (s.supporterGradient || !hasOwnSafe(users, realId) || !users[realId].nick)) {
      s.nick = Object.assign({}, s.nick || {}, {
        gradient: ['#ff2e55', '#ffd54a'],
        angle: 90,
        animate: true
      });
    }
    return s;
  }

  function badgeDef(ref) {
    if (ref && typeof ref === 'object') return ref;
    var all = allBadgeDefs();
    for (var i = 0; i < all.length; i++) {
      if (all[i].id === ref) return all[i];
    }
    return null;
  }

  function mark(el) { touched.add(el); }

  function clearEl(el) {
    Array.prototype.slice.call(el.classList).forEach(function (c) {
      if (c.indexOf('wd-') === 0) el.classList.remove(c);
    });
    ['--wd-frame-color', '--wd-nick-grad', '--wd-nick-angle', '--wd-banner-bg', '--wd-card-primary', '--wd-card-accent', 'font-family', 'display'].forEach(function (p) { el.style.removeProperty(p); });
    delete el.dataset.wdKey;
  }

  /* ---------- аватары ---------- */
  function processAvatar(img) {
    var id = idFromSrc(img.getAttribute('src')) || idFromReact(img);
    if (!id) return;
    var s = settingsFor(id);
    var frame = FRAMES[s.frame] ? s.frame : null;
    var shape = SHAPES.indexOf(s.shape) >= 0 ? s.shape : null;
    var key = id + '|' + frame + '|' + shape;
    if (img.dataset.wdKey === key) return;
    clearEl(img);
    var host = img.parentElement;
    if (host) { host.classList.remove('wd-frame-host'); host.style.removeProperty('--wd-frame-color'); }
    if (!frame && !shape) return;
    img.dataset.wdKey = key;
    mark(img);
    if (shape) img.classList.add('wd-shape-' + shape);
    if (frame) {
      img.style.setProperty('--wd-frame-color', FRAMES[frame].color);
      if (shape && CLIPPED[shape] && host) {
        // clip-path срезает тени, поэтому свечение вешаем на родителя
        host.classList.add('wd-frame-host');
        host.style.setProperty('--wd-frame-color', FRAMES[frame].color);
        mark(host);
      } else {
        img.classList.add('wd-frame-' + frame);
      }
    }
  }

  /* ---------- ники ---------- */
  function applyNick(el, id) {
    var s = settingsFor(id), n = s.nick;
    var date = config.showRegDate ? fmtDate(snowflakeDate(id)) : '';
    var key = id + '|' + JSON.stringify(n || null) + '|' + date;
    if (el.dataset.wdKey === key) return;
    clearEl(el);
    el.dataset.wdKey = key;
    mark(el);
    if (date) el.title = 'Аккаунт создан: ' + date;
    if (!n) return;
    var safeFont = sanitizeFontFamily(n.font);
    if (safeFont) el.style.fontFamily = safeFont;
    if (Array.isArray(n.gradient) && n.gradient.length > 1) {
      var colors = n.gradient.map(function (c) { return sanitizeCssColor(c, ''); }).filter(Boolean);
      if (colors.length > 1) {
        if (n.animate) colors.push(colors[0]);
        var angle = Number(n.angle);
        el.style.setProperty('--wd-nick-grad', colors.join(','));
        el.style.setProperty('--wd-nick-angle', (Number.isFinite(angle) ? angle : 90) + 'deg');
        el.classList.add('wd-nick');
        if (n.animate) el.classList.add('wd-nick-animate');
      }
    }
  }

  function processMessageNames(root) {
    root.querySelectorAll('[class*="username_"]').forEach(function (el) {
      var box = el.closest('[class*="contents_"], [class*="message_"]');
      var img = box && box.querySelector('img[src*="/avatars/"]');
      var id = (img && idFromSrc(img.getAttribute('src'))) || idFromReact(el);
      if (id) applyNick(el, id);
    });
  }

  /* ---------- профиль: бейджи и дата ---------- */
  var PROFILE_ROOTS = [
    '[class*="userPopout"]',
    '[class*="userProfile"]',
    '[class*="profilePanel"]',
    '[class*="user-profile"]',
    '[class*="profileThemed"]',
    '[role="dialog"]'
  ].join(',');
  var NICK_SELECTORS = [
    '[class*="nickname_"]',
    '[class*="nickname"]',
    '[class*="userTagUsername"]',
    'h1[class*="defaultColor"]',
    'h1',
    '[class*="username"]'
  ];

  function processProfile(root) {
    if (root.dataset.wdProfile || root.classList.contains('wd-ms-backdrop')) return;
    if (root.querySelector('[data-settings-sidebar-item], [class*="standardSidebarView_"]')) return;
    var hasAvatar = root.querySelector('img[src*="/avatars/"], img[src*="/assets/"], [class*="avatar_"]');
    var nickEl = null;
    for (var i = 0; i < NICK_SELECTORS.length && !nickEl; i++) {
      var cand = root.querySelector(NICK_SELECTORS[i]);
      if (cand && (cand.textContent || '').trim()) nickEl = cand;
    }
    if (!hasAvatar || !nickEl) return;

    var id = extractProfileUserId(root, nickEl);
    if (!id) return;
    var s = settingsFor(id);
    var refs = (s.badges || []).map(badgeDef).filter(Boolean);
    var date = (config.showRegDate && id !== '@me') ? fmtDate(snowflakeDate(id)) : '';
    var showId = Boolean(config.showUserId && id && id !== '@me');
    if (!refs.length && !date && !showId) return;

    if (refs.length) {
      if (getComputedStyle(nickEl).display === 'block') {
        nickEl.style.display = 'inline-block';
      }
      var row = document.createElement('span');
      row.className = 'wd-badges-inline';
      refs.forEach(function (def) { row.appendChild(buildBadge(def)); });
      nickEl.insertAdjacentElement('afterend', row);
      extras.add(row);
    }
    if (date || showId) {
      var box = document.createElement('div');
      box.className = 'wd-profile-extra';
      if (date) {
        var d = document.createElement('div');
        d.className = 'wd-regdate';
        d.textContent = 'Регистрация: ' + date;
        box.appendChild(d);
      }
      if (showId) {
        var uidBtn = document.createElement('button');
        uidBtn.type = 'button';
        uidBtn.className = 'wd-regdate';
        uidBtn.style.cssText = 'all:unset;cursor:pointer;font-size:11px;color:#ff6b7a;text-align:left';
        uidBtn.textContent = 'ID: ' + id + ' (копировать)';
        uidBtn.addEventListener('click', function (e) {
          e.preventDefault(); e.stopPropagation();
          try { navigator.clipboard.writeText(String(id)); uidBtn.textContent = 'ID скопирован: ' + id; } catch (err) {}
        });
        box.appendChild(uidBtn);
      }
      var headerAnchor = root.querySelector('[class*="userTag"], [class*="headerText"], [class*="pronouns"]') || nickEl.parentElement || nickEl;
      headerAnchor.insertAdjacentElement('afterend', box);
      extras.add(box);
    }

    root.dataset.wdProfile = '1';
    mark(root);
    applyBannerAndCard(root, id);

    root.querySelectorAll('[class*="nickname"],[class*="userTag"],[class*="username"]').forEach(function (el) {
      if (!el.closest('.wd-profile-extra') && !el.closest('.wd-badges-inline')) applyNick(el, id);
    });
  }

  function applyBannerAndCard(root, id) {
    var s = settingsFor(id);
    var b = s && s.banner;
    if (b && b.mode && b.mode !== 'off') {
      var bg = null;
      if (b.mode === 'image') {
        var safeBannerUrl = sanitizeCssUrl(b.imageUrl);
        if (safeBannerUrl) {
          bg = 'url("' + safeBannerUrl + '")';
        }
      } else if (b.mode === 'gradient') {
        var c1 = sanitizeCssColor(b.color1, '#f23044');
        var c2 = sanitizeCssColor(b.color2, '#1b0c10');
        bg = 'linear-gradient(135deg, ' + c1 + ' 0%, ' + c2 + ' 100%)';
      }
      if (bg) {
        var banners = root.querySelectorAll('[class*="bannerSVGWrapper_"], [class*="banner_"], [class*="profileBanner_"]');
        banners.forEach(function (bannerEl) {
          bannerEl.classList.add('wd-banner-custom');
          bannerEl.style.setProperty('--wd-banner-bg', bg);
          mark(bannerEl);
        });
      }
    }
    var pt = s && s.profileTheme;
    if (pt && pt.enabled) {
      root.classList.add('wd-profile-themed');
      root.style.setProperty('--wd-card-primary', sanitizeCssColor(pt.primary, '#210a0f'));
      root.style.setProperty('--wd-card-accent', sanitizeCssColor(pt.accent, '#f23044'));
    }
  }

  function buildBadge(def) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'wd-badge';
    b.setAttribute('aria-label', def.title || 'Бейдж');
    var safeIconSrc = sanitizeSafeImageSrc(def.icon);
    if (safeIconSrc) {
      var im = document.createElement('img');
      im.src = safeIconSrc; im.alt = '';
      b.appendChild(im);
    } else {
      b.textContent = def.icon || '⭐';
    }
    b.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      openPopup(def, b);
    });
    return b;
  }

  /* ---------- попап бейджа ---------- */
  function closePopup() {
    if (popup) { popup.remove(); popup = null; }
    document.removeEventListener('mousedown', onOutside, true);
    document.removeEventListener('keydown', onKey, true);
  }
  function onOutside(e) { if (popup && !popup.contains(e.target)) closePopup(); }
  function onKey(e) { if (e.key === 'Escape') closePopup(); }

  function openPopup(def, anchor) {
    closePopup();
    var p = document.createElement('div');
    p.className = 'wd-badge-popup';
    p.setAttribute('role', 'dialog');

    var head = document.createElement('div'); head.className = 'wd-pop-head';
    var icon = document.createElement('div'); icon.className = 'wd-pop-icon';
    var safeIconSrc = sanitizeSafeImageSrc(def.icon);
    if (safeIconSrc) {
      var im = document.createElement('img'); im.src = safeIconSrc; im.alt = ''; icon.appendChild(im);
    } else { icon.textContent = def.icon || '⭐'; }
    var title = document.createElement('div'); title.className = 'wd-pop-title'; title.textContent = def.title || 'Бейдж';
    head.appendChild(icon); head.appendChild(title);
    p.appendChild(head);
    if (def.description) {
      var desc = document.createElement('div'); desc.className = 'wd-pop-desc'; desc.textContent = def.description;
      p.appendChild(desc);
    }
    document.body.appendChild(p);

    var r = anchor.getBoundingClientRect();
    var w = p.offsetWidth, h = p.offsetHeight;
    var left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8);
    var top = r.bottom + 8;
    if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 8);
    p.style.left = left + 'px';
    p.style.top = top + 'px';

    popup = p;
    setTimeout(function () {
      document.addEventListener('mousedown', onOutside, true);
      document.addEventListener('keydown', onKey, true);
    }, 0);
  }

  /* ---------- главный проход ---------- */
  function run() {
    if (!running || !config.enabled) return;
    detectMyId();
    document.querySelectorAll('img[src*="/avatars/"], img[class*="avatar_"]').forEach(processAvatar);
    processMessageNames(document);
    document.querySelectorAll(PROFILE_ROOTS).forEach(function (root) {
      // берём только внешний корень
      var parent = root.parentElement && root.parentElement.closest(PROFILE_ROOTS);
      if (!parent) processProfile(root);
    });
  }

  var scheduleTimer = null;
  function schedule() {
    if (scheduled || scheduleTimer) return;
    scheduled = true;
    scheduleTimer = setTimeout(function () {
      scheduleTimer = null;
      requestAnimationFrame(function () { scheduled = false; run(); });
    }, 120);
  }

  /* ---------- темы и акцент ---------- */
  function applyAccentColor(hex) {
    var root = document.documentElement;
    if (hex && /^#[0-9a-f]{6}$/i.test(hex)) {
      root.style.setProperty('--wd-accent', hex);
      root.style.setProperty('--wd-accent-2', hex);
      root.style.setProperty('--wd-user-accent', hex);
      var r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
      var lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      root.style.setProperty('--wd-on-accent', lum > 0.62 ? '#141218' : '#ffffff');
    } else {
      ['--wd-accent', '--wd-accent-2', '--wd-on-accent', '--wd-user-accent'].forEach(function (k) {
        root.style.removeProperty(k);
      });
    }
  }
  function setTheme(name) {
    var root = document.documentElement;
    if (!name || name === 'off') { delete root.dataset.wdTheme; }
    else root.dataset.wdTheme = name;
    try { localStorage.setItem(THEME_KEY, name || 'off'); } catch (e) {}
    applyAccentColor(config.accentColor);
  }
  function initTheme() {
    if (!document.documentElement.dataset.wdTheme) {
      var saved = null;
      try { saved = localStorage.getItem(THEME_KEY); } catch (e) {}
      var name = saved || config.theme;
      if (name && name !== 'off') document.documentElement.dataset.wdTheme = name;
    }
    applyAccentColor(config.accentColor);
  }

  /* ---------- жизненный цикл ---------- */
  function start(preserveConfig) {
    if (running) return;
    running = true;
    api.running = true;
    if (!preserveConfig) config = loadConfig();
    injectStyle();
    initTheme();
    observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
    if (!syncTimer) {
      syncTimer = setInterval(syncRemoteState, 5 * 60 * 1000);
    }
    run();
  }

  function stop() {
    running = false;
    api.running = false;
    scheduled = false;
    if (syncTimer) { clearInterval(syncTimer); syncTimer = null; }
    if (scheduleTimer) { clearTimeout(scheduleTimer); scheduleTimer = null; }
    if (observer) { observer.disconnect(); observer = null; }
    closePopup();
    touched.forEach(function (el) {
      clearEl(el);
      el.classList.remove('wd-frame-host');
      delete el.dataset.wdProfile;
    });
    touched.clear();
    extras.forEach(function (el) { el.remove(); });
    extras.clear();
    if (styleEl) { styleEl.remove(); styleEl = null; }
  }

  function setConfig(patch) {
    config = Object.assign({}, config, patch || {});
    persist(config);
    // перерисовать всё с новыми настройками, не сбрасывая config в памяти
    stop();
    start(true);
    return config;
  }

  var api = {
    running: false,
    start: start,
    stop: stop,
    getMyId: function () { detectMyId(); return myId; },
    getMyBadges: function () {
      detectMyId();
      if (!myId) return [];
      return (settingsFor(myId).badges || []).map(badgeDef).filter(Boolean);
    },
    getInstallMeta: function () { return Object.assign({}, installMeta); },
    getSupportUrl: function () { return (registry && registry.supportUrl) || 'https://t.me/Would_support'; },
    hasSupporter: function () {
      detectMyId();
      if (!myId) return false;
      return (settingsFor(myId).badges || []).indexOf('supporter') !== -1;
    },
    getAllBadgeDefs: allBadgeDefs,
    refreshRegistry: function () {
      var b = bridge();
      if (b && typeof b.refreshBadgeRegistry === 'function') {
        return b.refreshBadgeRegistry().then(function (reg) {
          if (reg && Array.isArray(reg.badges)) {
            registry = reg;
            if (running) { stop(); start(true); }
          }
          return registry;
        });
      }
      return Promise.resolve(registry);
    },
    getConfig: function () { return JSON.parse(JSON.stringify(config)); },
    setConfig: setConfig,
    setTheme: setTheme,
    frames: Object.keys(FRAMES),
    shapes: SHAPES.slice()
  };
  window.__wdProfileStyle = api;
  window.WouldDiscordSetTheme = setTheme;
  syncRemoteState();

  try {
    var b = bridge();
    if (b && typeof b.registerPlugin === 'function') b.registerPlugin({ name: 'profileStyle', start: start, stop: stop });
  } catch (e) {}

  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start, { once: true });
})();
