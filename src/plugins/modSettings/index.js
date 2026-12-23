/* Would Discord — modSettings & Owner Panel
   - Меню настроек мода: Настройки Discord -> Would Discord, кнопка "Would Mod" или Ctrl+Shift+M
   - Отдельная Панель владельца (защита по PIN + Discord ID в LocalAppData): кнопка замка или Ctrl+Shift+A */

(function () {
  'use strict';

  if (window.__wdModSettings && window.__wdModSettings.running) {
    window.__wdModSettings.stop();
  }

  var THEMES = [
    { id: 'material3', label: 'Material 3 Expressive' },
    { id: 'liquidGlass', label: 'Liquid Glass' },
    { id: 'fluent', label: 'Windows 11 Fluent' },
    { id: 'viceCity', label: 'Vice City' },
    { id: 'off', label: 'Стандартная Discord' }
  ];

  var SHAPES = [
    { id: 'circle', label: 'Круг' },
    { id: 'squircle', label: 'Скруглённый (Squircle)' },
    { id: 'flower', label: 'Цветок (Material 3)' },
    { id: 'square', label: 'Квадрат' },
    { id: 'hexagon', label: 'Шестиугольник' },
    { id: 'diamond', label: 'Ромб' }
  ];

  var FRAMES = [
    { id: 'none', label: 'Без рамки' },
    { id: 'neon', label: 'Неон' },
    { id: 'gold', label: 'Золото' },
    { id: 'ember', label: 'Огонь (Ember)' },
    { id: 'glass', label: 'Стекло (Glass)' },
    { id: 'rainbow', label: 'Радуга (анимация)' }
  ];

  var FONTS = [
    { id: '', label: 'По умолчанию' },
    { id: "'JetBrains Mono', 'Fira Code', monospace", label: 'Mono' },
    { id: "'Impact', 'Anton', sans-serif", label: 'Poster' },
    { id: "'Lilita One', cursive", label: 'Lilita' },
    { id: "'Press Start 2P', monospace", label: 'Minecraft' },
    { id: "'Lobster', cursive", label: 'Lobster' },
    { id: "'Russo One', sans-serif", label: 'Russo One' },
    { id: "'Caveat', cursive", label: 'Handwritten' }
  ];

  var styleEl = null;
  var modalEl = null;
  var inlineWrap = null;
  var inlinePanel = null;
  var observer = null;
  var colorTimer = null;

  var CSS = [
    '.wd-ms-nav-block{margin:4px 0 10px 0;padding:0 4px 10px 4px;border-bottom:1px solid rgba(255,255,255,.08)}',
    '.wd-ms-nav-hdr{font-size:11px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:var(--text-muted,#949ba4);padding:4px 8px 6px}',
    '.wd-ms-nav-item{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;margin:2px 0;border-radius:8px;cursor:pointer;font-size:14px;font-weight:600;color:var(--interactive-hover,#f5ecee);background:color-mix(in srgb,var(--wd-user-accent,#f23044) 10%,transparent);border:1px solid color-mix(in srgb,var(--wd-user-accent,#f23044) 28%,transparent);transition:background .12s,border-color .12s,color .12s}',
    '.wd-ms-nav-item:hover,.wd-ms-nav-item:focus-visible{background:color-mix(in srgb,var(--wd-user-accent,#f23044) 18%,transparent);border-color:var(--wd-user-accent,#f23044);color:#fff;outline:none}',
    '.wd-ms-nav-item.wd-active{background:color-mix(in srgb,var(--wd-user-accent,#f23044) 26%,transparent);border-color:var(--wd-user-accent,#f23044);color:#fff}',
    '.wd-ms-inline-wrap{padding:18px 20px 44px;max-width:740px;width:100%;box-sizing:border-box;color:var(--text-normal,#f5ecee);font-family:var(--font-primary,"Segoe UI",sans-serif)}',
    'html[data-wd-platform="android"] .wd-ms-inline-wrap{padding:12px 12px 36px}',
    '.wd-ms-native-hidden{display:none!important}',
    '.wd-ms-tabs{position:sticky;top:0;z-index:5;display:flex;flex-wrap:nowrap;overflow-x:auto;gap:6px;padding:6px 0 10px;margin:0 0 12px 0;background:var(--background-primary,var(--background-secondary,#181214));border-bottom:1px solid rgba(255,255,255,.08)}',
    '.wd-ms-tab{all:unset;box-sizing:border-box;flex:0 0 auto;padding:6px 12px;border-radius:999px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.05);color:var(--text-muted,#b5bac1);font-size:12px;font-weight:600;cursor:pointer;transition:background .12s,color .12s,border-color .12s}',
    '.wd-ms-tab:hover,.wd-ms-tab.wd-active{background:var(--wd-user-accent,#f23044);color:var(--wd-on-accent,#ffffff);border-color:var(--wd-user-accent,#f23044)}',
    '.wd-ms-sec{scroll-margin-top:52px;margin-bottom:14px;padding:12px 14px;border-radius:12px;background:rgba(0,0,0,.22);border:1px solid rgba(255,255,255,.07);transition:border-color .2s}',
    '.wd-ms-sec.wd-sec-focus{border-color:var(--wd-user-accent,#f23044)}',
    '.wd-ms-backdrop{position:fixed;inset:0;z-index:10050;background:rgba(0,0,0,.68);display:flex;align-items:center;justify-content:center;padding:20px}',
    'html[data-wd-platform="android"] .wd-ms-backdrop{padding:8px;align-items:flex-end}',
    '.wd-ms-modal{width:100%;max-width:600px;max-height:86vh;overflow-y:auto;background:var(--background-secondary,#181214);color:var(--text-normal,#f5ecee);border:1px solid rgba(255,255,255,.1);border-radius:16px;padding:18px 20px;font-family:var(--font-primary,"Segoe UI",sans-serif)}',
    'html[data-wd-platform="android"] .wd-ms-modal{max-width:100%;max-height:90dvh;border-radius:16px;padding:14px}',
    '.wd-ms-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;padding-bottom:10px;border-bottom:1px solid rgba(255,255,255,.08)}',
    '.wd-ms-title{margin:0;font-size:17px;font-weight:700}',
    '.wd-ms-close{background:rgba(255,255,255,.08);color:inherit;border:none;border-radius:8px;width:30px;height:30px;cursor:pointer;font-size:15px}',
    '.wd-ms-close:hover,.wd-ms-close:focus-visible{background:rgba(255,255,255,.16);outline:2px solid var(--wd-user-accent,#f23044)}',
    '.wd-ms-sec h3{margin:0 0 10px 0;font-size:13px;font-weight:600;color:color-mix(in srgb,var(--wd-user-accent,#f23044) 75%,#ffffff)}',
    '.wd-ms-row{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:8px 0;font-size:13px}',
    '.wd-ms-row select,.wd-ms-row input[type=text],.wd-ms-row input[type=password],.wd-ms-input{background:#140f11;color:#f5ecee;border:1px solid rgba(255,255,255,.14);border-radius:8px;padding:6px 9px;font-size:13px}',
    '.wd-ms-row input[type=color]{background:#140f11;border:1px solid rgba(255,255,255,.14);border-radius:8px;padding:2px;width:42px;height:30px;cursor:pointer}',
    '.wd-ms-badges{display:flex;flex-wrap:wrap;gap:8px;margin-top:6px}',
    '.wd-ms-badge-chk{display:flex;align-items:center;gap:6px;padding:5px 10px;border-radius:8px;background:rgba(255,255,255,.06);font-size:12px;cursor:pointer;user-select:none}',
    '.wd-ms-del{all:unset;cursor:pointer;margin-left:4px;color:#ff8a95;font-weight:700;font-size:12px;padding:0 3px}',
    '.wd-ms-grid{display:grid;grid-template-columns:64px 1fr 1fr auto;gap:6px;margin-top:8px;align-items:center}',
    '.wd-ms-list{display:flex;flex-direction:column;gap:6px;margin-top:8px}',
    '.wd-ms-item{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 10px;border-radius:8px;background:rgba(255,255,255,.04);font-size:12px}',
    '.wd-ms-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:14px;padding-top:12px;border-top:1px solid rgba(255,255,255,.08);font-size:12px;color:var(--text-muted,#b8a9ac)}',
    '.wd-ms-btn{padding:7px 12px;border-radius:8px;border:none;font-weight:600;font-size:13px;cursor:pointer}',
    '.wd-ms-btn:focus-visible{outline:2px solid var(--wd-user-accent,#f23044);outline-offset:2px}',
    '.wd-ms-btn-sec{background:rgba(255,255,255,.09);color:inherit}',
    '.wd-ms-btn-pri{background:var(--wd-user-accent,#f23044);color:var(--wd-on-accent,#ffffff)}',
    '.wd-ms-btn-sm{padding:5px 9px;font-size:12px}',
    '.wd-supporter-card{margin-bottom:14px;padding:14px 16px;border-radius:14px;background:linear-gradient(135deg,color-mix(in srgb,var(--wd-user-accent,#f23044) 22%,#1a1114) 0%,rgba(24,18,20,.96) 100%);border:1px solid color-mix(in srgb,var(--wd-user-accent,#f23044) 48%,transparent)}',
    '.wd-supporter-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:6px}',
    '.wd-supporter-title{font-size:14px;font-weight:700;color:#fff;display:flex;align-items:center;gap:6px}',
    '.wd-supporter-pill{font-size:11px;font-weight:700;padding:3px 9px;border-radius:999px;background:color-mix(in srgb,var(--wd-user-accent,#f23044) 26%,transparent);color:#ffd54a;border:1px solid rgba(255,213,74,.35)}',
    '.wd-supporter-desc{font-size:12px;line-height:1.45;color:#e5d8dc;margin-bottom:10px}',
    '.wd-swatches{display:flex;flex-wrap:wrap;gap:6px;align-items:center}',
    '.wd-swatch{width:22px;height:22px;border-radius:999px;border:2px solid rgba(255,255,255,.22);cursor:pointer;padding:0;transition:transform .12s,border-color .12s}',
    '.wd-swatch:hover{transform:scale(1.12)}',
    '.wd-swatch.wd-swatch-act{border-color:#fff;box-shadow:0 0 0 2px var(--wd-user-accent,#f23044)}',
    '.wd-icon-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(98px,1fr));gap:8px;margin-top:8px}',
    '.wd-icon-card{all:unset;box-sizing:border-box;display:flex;flex-direction:column;align-items:center;gap:6px;padding:8px 6px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.09);cursor:pointer;font-size:11px;text-align:center;color:#e6dce0;transition:border-color .12s,background .12s}',
    '.wd-icon-card:hover{background:rgba(255,255,255,.08)}',
    '.wd-icon-card.wd-icon-act{border-color:var(--wd-user-accent,#f23044);background:color-mix(in srgb,var(--wd-user-accent,#f23044) 16%,transparent);color:#fff;font-weight:600}',
    '.wd-icon-card img{width:40px;height:40px;border-radius:10px;object-fit:contain}',
    '.wd-plugin-area{width:100%;min-height:84px;box-sizing:border-box;background:#140f11;color:#f5ecee;border:1px solid rgba(255,255,255,.14);border-radius:8px;padding:8px;font-family:Consolas,monospace;font-size:12px;resize:vertical;margin-top:6px}'
  ].join('\n');

  function escHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getPS() { return window.__wdProfileStyle || null; }
  function currentTheme() { return document.documentElement.dataset.wdTheme || 'off'; }

  function closeModal() {
    if (colorTimer) { clearTimeout(colorTimer); colorTimer = null; }
    if (modalEl) {
      modalEl.remove();
      modalEl = null;
    }
  }

  function closeInlineSettings() {
    if (colorTimer) { clearTimeout(colorTimer); colorTimer = null; }
    if (inlineWrap) {
      inlineWrap.remove();
      inlineWrap = null;
    }
    if (inlinePanel) {
      Array.prototype.slice.call(inlinePanel.children).forEach(function (ch) {
        ch.classList.remove('wd-ms-native-hidden');
      });
      inlinePanel = null;
    }
    document.querySelectorAll('[data-wd-settings-btn]').forEach(function (el) {
      el.classList.remove('wd-active');
    });
  }

  async function renderSettingsBox(box, opts) {
    opts = opts || {};
    var isInline = Boolean(opts.inline);
    var ps = getPS();
    var cfg = ps ? ps.getConfig() : { enabled: true, showRegDate: true, badgeDefs: [], users: {} };
    var myId = ps && typeof ps.getMyId === 'function' ? ps.getMyId() : null;
    var me = (myId && cfg.users && cfg.users[myId])
      ? JSON.parse(JSON.stringify(cfg.users[myId]))
      : ((cfg.users && cfg.users['@me']) ? JSON.parse(JSON.stringify(cfg.users['@me'])) : {});
    if (!Array.isArray(me.badges)) me.badges = [];
    if (!me.nick) me.nick = { gradient: ['#ff3c9e', '#19e3ff'], angle: 90, animate: true, font: '' };
    if (!Array.isArray(me.nick.gradient) || me.nick.gradient.length < 2) me.nick.gradient = ['#ff3c9e', '#19e3ff'];
    if (!me.banner) me.banner = { mode: 'gradient', color1: '#f23044', color2: '#1b0c10', imageUrl: '' };
    if (!me.profileTheme) me.profileTheme = { enabled: true, primary: '#210a0f', accent: '#f23044' };

    var proxyPort = null;
    var voiceStatus = null;
    var ownerState = null;
    var appIconsData = null;
    var wd = window.WouldDiscord;
    try {
      if (wd) {
        if (typeof wd.getProxyPort === 'function') proxyPort = await wd.getProxyPort();
        if (typeof wd.getVoiceStatus === 'function') voiceStatus = await wd.getVoiceStatus();
        if (typeof wd.getOwnerState === 'function') ownerState = await wd.getOwnerState(myId);
        if (typeof wd.getAppIcons === 'function') appIconsData = await wd.getAppIcons();
      }
    } catch (e) {}

    var themeOptions = THEMES.map(function (t) {
      return '<option value="' + t.id + '"' + (currentTheme() === t.id ? ' selected' : '') + '>' + escHtml(t.label) + '</option>';
    }).join('');
    var shapeOptions = SHAPES.map(function (s) {
      return '<option value="' + s.id + '"' + ((me.shape || 'circle') === s.id ? ' selected' : '') + '>' + escHtml(s.label) + '</option>';
    }).join('');
    var frameOptions = FRAMES.map(function (f) {
      return '<option value="' + f.id + '"' + ((me.frame || 'none') === f.id ? ' selected' : '') + '>' + escHtml(f.label) + '</option>';
    }).join('');
    var fontOptions = FONTS.map(function (f) {
      return '<option value="' + escHtml(f.id) + '"' + ((me.nick.font || '') === f.id ? ' selected' : '') + '>' + escHtml(f.label) + '</option>';
    }).join('');

    var installMeta = ps && typeof ps.getInstallMeta === 'function' ? ps.getInstallMeta() : null;
    var earnedDefs = (myId && ps && typeof ps.getMyBadges === 'function') ? ps.getMyBadges() : [];

    var badgesHtml = !myId
      ? '<span style="font-size:12px;color:var(--text-muted,#b8a9ac)">Войди в аккаунт Discord, чтобы увидеть свои значки.</span>'
      : (earnedDefs.length
          ? earnedDefs.map(function (b) {
              return '<span class="wd-ms-badge-chk" title="' + escHtml(b.description || '') + '">' + escHtml(b.icon) + ' ' + escHtml(b.title) + '</span>';
            }).join('')
          : '<span style="font-size:12px;color:var(--text-muted,#b8a9ac)">Пока нет выданных значков.</span>');

    var veteranToggleHtml = (myId && installMeta && installMeta.earlyAdopter)
      ? '<div class="wd-ms-row"><span>Показывать значок «Старожил» (до 31.01.2027)</span><input id="wdVeteranShow" type="checkbox"' + (!me.hideVeteran ? ' checked' : '') + '></div>'
      : '';

    var voiceSecHtml = '';
    if (voiceStatus) {
      var stratOpts = (voiceStatus.strategies || []).map(function (st) {
        return '<option value="' + escHtml(st.id) + '"' + (voiceStatus.strategyId === st.id ? ' selected' : '') + '>' + escHtml(st.name) + '</option>';
      }).join('');
      var statusText = voiceStatus.starting
        ? 'Запускается...'
        : voiceStatus.active
          ? 'Активен (Flowseal winws2)'
          : voiceStatus.lastError
            ? 'Ошибка: ' + voiceStatus.lastError
            : 'Выключен (только чат)';
      var statusColor = voiceStatus.active ? '#ff6b7a' : voiceStatus.lastError ? '#f08080' : '#f4c974';

      voiceSecHtml =
        '<div class="wd-ms-sec" data-wd-sec="voice">' +
          '<h3>Голосовые каналы (без VPN)</h3>' +
          '<div class="wd-ms-row"><span>Статус обхода UDP</span><strong id="wdVoiceState" style="color:' + statusColor + '">' + escHtml(statusText) + '</strong></div>' +
          '<div class="wd-ms-row"><span>Стратегия</span><select id="wdVoiceStrat">' + stratOpts + '</select></div>' +
          '<div class="wd-ms-row" style="justify-content:flex-end;gap:8px;margin-top:10px">' +
            (voiceStatus.active
              ? '<button id="wdVoiceToggleBtn" class="wd-ms-btn wd-ms-btn-sec">Выключить голос</button>'
              : '<button id="wdVoiceToggleBtn" class="wd-ms-btn wd-ms-btn-pri">Включить голос (1 клик)</button>') +
          '</div>' +
        '</div>';
    }

    var hasDesktopOwner = Boolean(wd && typeof wd.setupOwner === 'function');
    var ownerBtnLabel = ownerState && ownerState.unlocked ? 'Панель владельца' : '🔒';
    var ownerBtnTitle = ownerState && ownerState.unlocked ? 'Открыть панель владельца (Ctrl+Shift+A)' : 'Панель владельца (Ctrl+Shift+A)';
    var ownerBtnHtml = hasDesktopOwner
      ? '<button id="wdOwnerBtn" type="button" class="wd-ms-btn wd-ms-btn-sec wd-ms-btn-sm" title="' + ownerBtnTitle + '">' + ownerBtnLabel + '</button>'
      : '';

    var hasSupporter = Boolean(ps && typeof ps.hasSupporter === 'function' && ps.hasSupporter());
    var supportUrl = (ps && typeof ps.getSupportUrl === 'function' && ps.getSupportUrl()) || 'https://t.me/Would_support';
    var supporterSecHtml =
      '<div class="wd-supporter-card" data-wd-sec="supporter">' +
        '<div class="wd-supporter-head">' +
          '<div class="wd-supporter-title">💎 Значок за поддержку Would Discord</div>' +
          '<span class="wd-supporter-pill">' + (hasSupporter ? 'АКТИВЕН' : 'От 200 ₽ или 250 ⭐') + '</span>' +
        '</div>' +
        '<div class="wd-supporter-desc">' +
          (hasSupporter
            ? 'Спасибо за поддержку! Тебе открыты эксклюзивный значок профиля <strong>💎 Поддержавший</strong> (виден всем) и фирменный переливающийся градиент на ник.'
            : 'Поддержи разработку от <strong>200 ₽</strong> или <strong>250 ⭐ Telegram Stars</strong> в чате <strong>@Would_support</strong> — получи эксклюзивный значок профиля <strong>💎 Поддержавший</strong> (виден всем пользователям) и особый переливающийся градиент на ник.') +
        '</div>' +
        (hasSupporter
          ? '<div class="wd-ms-row" style="margin:0"><span>Включить градиент поддержавшего (💎)</span><input id="wdSupporterGrad" type="checkbox"' + (me.supporterGradient ? ' checked' : '') + '></div>'
          : '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">' +
              '<button id="wdSupportBtn" type="button" class="wd-ms-btn wd-ms-btn-pri wd-ms-btn-sm">Поддержать в @Would_support</button>' +
              (myId ? '<button id="wdCopyMyIdSupport" type="button" class="wd-ms-btn wd-ms-btn-sec wd-ms-btn-sm">Скопировать мой ID</button>' : '') +
              '<span id="wdSupportMsg" style="font-size:12px;color:#ffd54a"></span>' +
            '</div>') +
      '</div>';

    var ACCENT_PRESETS = [
      { hex: '',        title: 'По теме',     bg: 'linear-gradient(135deg,#f23044,#2b2930)' },
      { hex: '#f23044', title: 'Would Red',   bg: '#f23044' },
      { hex: '#ff6a3d', title: 'Оранж',       bg: '#ff6a3d' },
      { hex: '#ffd54a', title: 'Золото',      bg: '#ffd54a' },
      { hex: '#19e3ff', title: 'Неон Циан',   bg: '#19e3ff' },
      { hex: '#a855f7', title: 'Аметист',     bg: '#a855f7' },
      { hex: '#ff3c9e', title: 'Маджента',    bg: '#ff3c9e' }
    ];
    var curAccent = cfg.accentColor || '';
    var accentSwatchesHtml = ACCENT_PRESETS.map(function (sw) {
      var act = curAccent.toLowerCase() === sw.hex.toLowerCase() ? ' wd-swatch-act' : '';
      return '<button type="button" class="wd-swatch' + act + '" data-wd-swatch="' + escHtml(sw.hex) + '" title="' + escHtml(sw.title) + '" style="background:' + escHtml(sw.bg) + '"></button>';
    }).join('');

    var appIconsHtml = '';
    if (appIconsData && Array.isArray(appIconsData.icons) && appIconsData.icons.length) {
      appIconsHtml =
        '<div style="margin-top:10px">' +
          '<div style="font-size:12px;color:var(--text-muted,#b8a9ac);margin-bottom:4px">Иконка приложения (окно и панель задач)</div>' +
          '<div class="wd-icon-grid">' +
            appIconsData.icons.map(function (ic) {
              var act = appIconsData.active === ic.id ? ' wd-icon-act' : '';
              var safeIconUrl = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(String(ic.dataUrl || '')) ? ic.dataUrl : '';
              return '<button type="button" class="wd-icon-card' + act + '" data-wd-icon-id="' + escHtml(ic.id) + '">' +
                (safeIconUrl ? '<img src="' + escHtml(safeIconUrl) + '" alt="">' : '<span>🟥</span>') +
                '<span>' + escHtml(ic.label) + '</span>' +
              '</button>';
            }).join('') +
          '</div>' +
        '</div>';
    }

    var pm = window.__wdPluginManager || null;
    var userPluginList = pm && typeof pm.list === 'function' ? pm.list() : [];
    var pluginsListHtml = userPluginList.length
      ? userPluginList.map(function (up) {
          return '<div class="wd-ms-item">' +
            '<div style="min-width:0;flex:1">' +
              '<strong>' + escHtml(up.name) + '</strong>' +
              (up.error ? ' <span style="color:#ff8a95">(' + escHtml(up.error) + ')</span>' : ' <span style="color:var(--text-muted,#b8a9ac)">(' + (up.enabled ? 'включён' : 'выключен') + ')</span>') +
            '</div>' +
            '<div style="display:flex;gap:6px;align-items:center">' +
              '<button type="button" class="wd-ms-btn wd-ms-btn-sec wd-ms-btn-sm" data-wd-plug-toggle="' + escHtml(up.id) + '">' + (up.enabled ? 'Выкл' : 'Вкл') + '</button>' +
              '<button type="button" class="wd-ms-del" data-wd-plug-del="' + escHtml(up.id) + '" title="Удалить">×</button>' +
            '</div>' +
          '</div>';
        }).join('')
      : '<div style="font-size:12px;color:var(--text-muted,#b8a9ac);margin-top:6px">Пользовательских плагинов пока нет. Вставь JS-код или загрузи `.js` файл.</div>';

    var tabsHtml =
      '<div class="wd-ms-tabs" role="tablist">' +
        '<button type="button" class="wd-ms-tab wd-active" data-wd-tab="all">Всё</button>' +
        (voiceStatus ? '<button type="button" class="wd-ms-tab" data-wd-tab="voice">Голос и сеть</button>' : '') +
        '<button type="button" class="wd-ms-tab" data-wd-tab="theme">Оформление</button>' +
        '<button type="button" class="wd-ms-tab" data-wd-tab="profile">Профиль</button>' +
        '<button type="button" class="wd-ms-tab" data-wd-tab="nick">Никнейм</button>' +
        '<button type="button" class="wd-ms-tab" data-wd-tab="badges">Значки</button>' +
        '<button type="button" class="wd-ms-tab" data-wd-tab="plugins">Плагины</button>' +
      '</div>';

    var headActionHtml = isInline
      ? '<button class="wd-ms-btn wd-ms-btn-sec wd-ms-btn-sm wd-ms-close" title="Назад к Discord">Назад</button>'
      : '<button class="wd-ms-close" title="Закрыть">✕</button>';

    box.innerHTML =
      '<div class="wd-ms-head">' +
        '<h2 class="wd-ms-title">Would Discord</h2>' +
        headActionHtml +
      '</div>' +
      tabsHtml +
      supporterSecHtml +
      voiceSecHtml +
      '<div class="wd-ms-sec" data-wd-sec="theme">' +
        '<h3>Оформление и иконка</h3>' +
        '<div class="wd-ms-row"><span>Тема интерфейса</span><select id="wdThemeSel">' + themeOptions + '</select></div>' +
        '<div class="wd-ms-row"><span>Акцентный цвет</span><div class="wd-swatches">' + accentSwatchesHtml + '<input id="wdAccentColor" type="color" value="' + escHtml(curAccent || '#f23044') + '" title="Свой цвет"></div></div>' +
        appIconsHtml +
      '</div>' +
      '<div class="wd-ms-sec" data-wd-sec="profile">' +
        '<h3>Профиль, аватар и баннер (бесплатный Nitro-стиль)</h3>' +
        '<div class="wd-ms-row"><span>Включить стилизацию профиля</span><input id="wdProfEnabled" type="checkbox"' + (cfg.enabled !== false ? ' checked' : '') + '></div>' +
        '<div class="wd-ms-row"><span>Дата регистрации (Snowflake ID)</span><input id="wdRegDate" type="checkbox"' + (cfg.showRegDate !== false ? ' checked' : '') + '></div>' +
        '<div class="wd-ms-row"><span>Форма аватара</span><select id="wdShapeSel">' + shapeOptions + '</select></div>' +
        '<div class="wd-ms-row"><span>Рамка аватара</span><select id="wdFrameSel">' + frameOptions + '</select></div>' +
        '<div class="wd-ms-row"><span>Баннер профиля</span><select id="wdBannerMode">' +
          '<option value="off"' + ((me.banner.mode || 'gradient') === 'off' ? ' selected' : '') + '>Стандартный Discord</option>' +
          '<option value="gradient"' + ((me.banner.mode || 'gradient') === 'gradient' ? ' selected' : '') + '>Градиент (бесплатно)</option>' +
          '<option value="image"' + ((me.banner.mode || 'gradient') === 'image' ? ' selected' : '') + '>Своя картинка / GIF (URL)</option>' +
        '</select></div>' +
        '<div class="wd-ms-row"><span>Цвета градиента баннера</span><div style="display:flex;gap:8px;align-items:center"><input id="wdBannerC1" type="color" value="' + escHtml(me.banner.color1 || '#f23044') + '"><input id="wdBannerC2" type="color" value="' + escHtml(me.banner.color2 || '#1b0c10') + '"></div></div>' +
        '<div class="wd-ms-row"><span>URL баннера (PNG/JPG/GIF)</span><input id="wdBannerUrl" type="text" placeholder="https://..." style="width:220px" value="' + escHtml(me.banner.imageUrl || '') + '"></div>' +
        '<div class="wd-ms-row"><span>Цветная карточка профиля</span><div style="display:flex;gap:8px;align-items:center"><input id="wdCardPrimary" type="color" value="' + escHtml(me.profileTheme.primary || '#210a0f') + '" title="Фон карточки"><input id="wdCardAccent" type="color" value="' + escHtml(me.profileTheme.accent || '#f23044') + '" title="Акцент рамки"><input id="wdCardThemeEn" type="checkbox"' + (me.profileTheme.enabled !== false ? ' checked' : '') + '></div></div>' +
      '</div>' +
      '<div class="wd-ms-sec" data-wd-sec="nick">' +
        '<h3>Никнейм</h3>' +
        '<div class="wd-ms-row"><span>Шрифт ника</span><select id="wdFontSel">' + fontOptions + '</select></div>' +
        '<div class="wd-ms-row"><span>Градиент (цвет 1 / цвет 2)</span><div style="display:flex;gap:8px;align-items:center"><input id="wdGrad1" type="color" value="' + escHtml(me.nick.gradient[0]) + '"><input id="wdGrad2" type="color" value="' + escHtml(me.nick.gradient[1]) + '"></div></div>' +
        '<div class="wd-ms-row"><span>Анимация перелива градиента</span><input id="wdGradAnim" type="checkbox"' + (me.nick.animate ? ' checked' : '') + '></div>' +
      '</div>' +
      '<div class="wd-ms-sec" data-wd-sec="badges">' +
        '<h3>Значки профиля</h3>' +
        veteranToggleHtml +
        '<div class="wd-ms-badges">' + badgesHtml + '</div>' +
      '</div>' +
      '<div class="wd-ms-sec" data-wd-sec="plugins">' +
        '<h3>Плагины (свои JS-расширения)</h3>' +
        '<div class="wd-ms-row">' +
          '<input id="wdPlugName" type="text" placeholder="Название плагина" style="flex:1">' +
          '<label class="wd-ms-btn wd-ms-btn-sec wd-ms-btn-sm" style="cursor:pointer">Загрузить .js<input id="wdPlugFile" type="file" accept=".js,.txt" style="display:none"></label>' +
          '<button id="wdPlugAddBtn" type="button" class="wd-ms-btn wd-ms-btn-pri wd-ms-btn-sm">Добавить</button>' +
        '</div>' +
        '<textarea id="wdPlugCode" class="wd-plugin-area" placeholder="// Вставь JS-код плагина или загрузи файл .js выше"></textarea>' +
        '<div id="wdPlugErr" style="font-size:12px;color:#ff8a95;margin-top:4px"></div>' +
        '<div class="wd-ms-list">' + pluginsListHtml + '</div>' +
      '</div>' +
      '<div class="wd-ms-foot">' +
        '<span>' + (proxyPort ? 'TLS+DoH порт ' + proxyPort : (wd && wd.platform === 'android' ? 'Android Мод' : 'Хоткей: Ctrl+Shift+M')) + '</span>' +
        '<div style="display:flex;gap:8px;align-items:center">' +
          ownerBtnHtml +
          '<button id="wdResetBtn" type="button" class="wd-ms-btn wd-ms-btn-sec">Сбросить</button>' +
          (isInline ? '' : '<button id="wdDoneBtn" type="button" class="wd-ms-btn wd-ms-btn-pri">Готово</button>') +
        '</div>' +
      '</div>';

    var refreshView = opts.onRefresh || openModal;
    var doneAction = opts.onClose || closeModal;

    var customAccentInput = null;
    function applyChanges() {
      var p = getPS();
      if (!p) return;
      var nextTheme = box.querySelector('#wdThemeSel').value;
      p.setTheme(nextTheme);

      var vetEl = box.querySelector('#wdVeteranShow');
      var hideVeteran = vetEl ? !vetEl.checked : Boolean(me.hideVeteran);
      var supGradEl = box.querySelector('#wdSupporterGrad');
      var supporterGradient = supGradEl ? supGradEl.checked : Boolean(me.supporterGradient);

      var updated = p.getConfig();
      updated.enabled = box.querySelector('#wdProfEnabled').checked;
      updated.showRegDate = box.querySelector('#wdRegDate').checked;
      updated.theme = nextTheme;
      if (customAccentInput !== null) updated.accentColor = customAccentInput;
      updated.users = updated.users || {};
      updated.users['@me'] = Object.assign({}, updated.users['@me'] || {}, {
        hideVeteran: hideVeteran,
        supporterGradient: supporterGradient,
        shape: box.querySelector('#wdShapeSel').value,
        frame: box.querySelector('#wdFrameSel').value,
        banner: {
          mode: box.querySelector('#wdBannerMode').value,
          color1: box.querySelector('#wdBannerC1').value,
          color2: box.querySelector('#wdBannerC2').value,
          imageUrl: (box.querySelector('#wdBannerUrl').value || '').trim()
        },
        profileTheme: {
          enabled: box.querySelector('#wdCardThemeEn').checked,
          primary: box.querySelector('#wdCardPrimary').value,
          accent: box.querySelector('#wdCardAccent').value
        },
        nick: {
          font: box.querySelector('#wdFontSel').value,
          gradient: [box.querySelector('#wdGrad1').value, box.querySelector('#wdGrad2').value],
          angle: 90,
          animate: box.querySelector('#wdGradAnim').checked
        }
      });
      if (myId && updated.users[myId]) {
        updated.users[myId] = Object.assign({}, updated.users[myId], {
          hideVeteran: hideVeteran,
          supporterGradient: supporterGradient,
          shape: updated.users['@me'].shape,
          frame: updated.users['@me'].frame,
          banner: updated.users['@me'].banner,
          profileTheme: updated.users['@me'].profileTheme,
          nick: updated.users['@me'].nick
        });
      }
      p.setConfig(updated);
    }

    box.querySelectorAll('[data-wd-tab]').forEach(function (tab) {
      tab.addEventListener('click', function () {
        var key = tab.getAttribute('data-wd-tab');
        box.querySelectorAll('[data-wd-tab]').forEach(function (t) { t.classList.remove('wd-active'); });
        tab.classList.add('wd-active');
        box.querySelectorAll('.wd-ms-sec').forEach(function (s) { s.classList.remove('wd-sec-focus'); });
        if (key === 'all') {
          var first = box.querySelector('.wd-ms-tabs');
          if (first) first.scrollIntoView({ behavior: 'smooth', block: 'start' });
          return;
        }
        var targetSec = box.querySelector('[data-wd-sec="' + key + '"]');
        if (targetSec) {
          targetSec.classList.add('wd-sec-focus');
          targetSec.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    });

    box.querySelector('.wd-ms-close').addEventListener('click', doneAction);
    var doneBtn = box.querySelector('#wdDoneBtn');
    if (doneBtn) doneBtn.addEventListener('click', doneAction);
    var ownerBtn = box.querySelector('#wdOwnerBtn');
    if (ownerBtn) ownerBtn.addEventListener('click', openOwnerPanel);
    box.querySelector('#wdResetBtn').addEventListener('click', function () {
      try { localStorage.removeItem('wd.profileStyle.config'); localStorage.removeItem('wd.theme'); } catch (e) {}
      var p = getPS();
      if (p) { p.setTheme('material3'); p.stop(); p.start(); }
      refreshView();
    });

    box.querySelectorAll('select:not(#wdVoiceStrat), input[type=checkbox]').forEach(function (el) {
      el.addEventListener('change', applyChanges);
    });
    var bannerUrlInput = box.querySelector('#wdBannerUrl');
    if (bannerUrlInput) {
      bannerUrlInput.addEventListener('change', applyChanges);
    }
    var accentInput = box.querySelector('#wdAccentColor');
    if (accentInput) {
      accentInput.addEventListener('input', function () {
        customAccentInput = accentInput.value;
        if (colorTimer) clearTimeout(colorTimer);
        colorTimer = setTimeout(applyChanges, 120);
      });
      accentInput.addEventListener('change', function () {
        customAccentInput = accentInput.value;
        applyChanges();
        box.querySelectorAll('[data-wd-swatch]').forEach(function (sw) { sw.classList.remove('wd-swatch-act'); });
      });
    }
    box.querySelectorAll('[data-wd-swatch]').forEach(function (sw) {
      sw.addEventListener('click', function () {
        customAccentInput = sw.getAttribute('data-wd-swatch') || '';
        if (accentInput && customAccentInput) accentInput.value = customAccentInput;
        box.querySelectorAll('[data-wd-swatch]').forEach(function (b) { b.classList.remove('wd-swatch-act'); });
        sw.classList.add('wd-swatch-act');
        applyChanges();
      });
    });
    box.querySelectorAll('input[type=color]:not(#wdAccentColor)').forEach(function (el) {
      el.addEventListener('change', applyChanges);
      el.addEventListener('input', function () {
        if (colorTimer) clearTimeout(colorTimer);
        colorTimer = setTimeout(applyChanges, 120);
      });
    });
    box.querySelectorAll('[data-wd-icon-id]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        if (!wd || typeof wd.setAppIcon !== 'function') return;
        var nextIcon = btn.getAttribute('data-wd-icon-id');
        await wd.setAppIcon(nextIcon);
        box.querySelectorAll('[data-wd-icon-id]').forEach(function (c) { c.classList.remove('wd-icon-act'); });
        btn.classList.add('wd-icon-act');
      });
    });

    var supBtn = box.querySelector('#wdSupportBtn');
    if (supBtn) {
      supBtn.addEventListener('click', function () {
        var msg = box.querySelector('#wdSupportMsg');
        if (supportUrl && /^https:\/\//i.test(supportUrl) && wd && typeof wd.openExternal === 'function') {
          wd.openExternal(supportUrl);
          if (msg) msg.textContent = 'Открыта страница поддержки! После доната отправь свой Discord ID.';
        } else if (supportUrl && /^https:\/\//i.test(supportUrl)) {
          window.open(supportUrl, '_blank', 'noopener,noreferrer');
        } else {
          if (msg) msg.textContent = 'Переведи от 200 ₽ или 250 ⭐ и отправь свой Discord ID разработчику.';
        }
      });
    }
    var copyIdSup = box.querySelector('#wdCopyMyIdSupport');
    if (copyIdSup) {
      copyIdSup.addEventListener('click', function () {
        var msg = box.querySelector('#wdSupportMsg');
        try { navigator.clipboard.writeText(String(myId)); } catch (e) {}
        if (msg) msg.textContent = 'ID скопирован: ' + myId;
      });
    }

    var plugFile = box.querySelector('#wdPlugFile');
    if (plugFile) {
      plugFile.addEventListener('change', function () {
        var f = plugFile.files && plugFile.files[0];
        if (!f) return;
        var errEl = box.querySelector('#wdPlugErr');
        if (f.size > 256 * 1024) {
          if (errEl) errEl.textContent = 'Файл плагина слишком большой (макс. 256 КБ).';
          plugFile.value = '';
          return;
        }
        var reader = new FileReader();
        reader.onload = function () {
          var nameEl = box.querySelector('#wdPlugName');
          var codeEl = box.querySelector('#wdPlugCode');
          if (nameEl && !nameEl.value.trim()) nameEl.value = f.name.replace(/\.(js|txt)$/i, '');
          if (codeEl) codeEl.value = String(reader.result || '');
        };
        reader.readAsText(f);
      });
    }
    var plugAddBtn = box.querySelector('#wdPlugAddBtn');
    if (plugAddBtn && pm) {
      plugAddBtn.addEventListener('click', function () {
        var errEl = box.querySelector('#wdPlugErr');
        try {
          pm.add({
            name: (box.querySelector('#wdPlugName').value || '').trim(),
            code: (box.querySelector('#wdPlugCode').value || '').trim(),
            enabled: true
          });
          refreshView();
        } catch (err) {
          if (errEl) errEl.textContent = err && err.message ? err.message : 'Ошибка добавления';
        }
      });
    }
    box.querySelectorAll('[data-wd-plug-toggle]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!pm) return;
        pm.toggle(btn.getAttribute('data-wd-plug-toggle'));
        refreshView();
      });
    });
    box.querySelectorAll('[data-wd-plug-del]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!pm) return;
        pm.remove(btn.getAttribute('data-wd-plug-del'));
        refreshView();
      });
    });

    var voiceStratSel = box.querySelector('#wdVoiceStrat');
    if (voiceStratSel && window.WouldDiscord) {
      voiceStratSel.addEventListener('change', async function () {
        if (!voiceStatus || !voiceStatus.active) return;
        var stateEl = box.querySelector('#wdVoiceState');
        if (stateEl) stateEl.textContent = 'Переключаю стратегию...';
        try {
          await window.WouldDiscord.enableVoice(voiceStratSel.value);
          refreshView();
        } catch (err) {
          if (stateEl) {
            stateEl.style.color = '#f08080';
            stateEl.textContent = 'Ошибка: ' + (err && err.message ? err.message : 'отмена UAC');
          }
        }
      });
    }

    var voiceBtn = box.querySelector('#wdVoiceToggleBtn');
    if (voiceBtn && window.WouldDiscord) {
      voiceBtn.addEventListener('click', async function () {
        var stateEl = box.querySelector('#wdVoiceState');
        var stratSel = box.querySelector('#wdVoiceStrat');
        voiceBtn.disabled = true;
        try {
          if (voiceStatus && voiceStatus.active) {
            if (stateEl) stateEl.textContent = 'Выключаю...';
            await window.WouldDiscord.disableVoice();
          } else {
            if (stateEl) stateEl.textContent = 'Запуск winws2...';
            await window.WouldDiscord.enableVoice(stratSel ? stratSel.value : undefined);
          }
          refreshView();
        } catch (err) {
          if (stateEl) {
            stateEl.style.color = '#f08080';
            stateEl.textContent = 'Ошибка: ' + (err && err.message ? err.message : 'отмена UAC');
          }
          voiceBtn.disabled = false;
        }
      });
    }
  }

  async function openModal() {
    closeModal();
    closeInlineSettings();
    modalEl = document.createElement('div');
    modalEl.className = 'wd-ms-backdrop';
    modalEl.addEventListener('click', function (e) {
      if (e.target === modalEl) closeModal();
    });
    var box = document.createElement('div');
    box.className = 'wd-ms-modal';
    modalEl.appendChild(box);
    document.body.appendChild(modalEl);
    await renderSettingsBox(box, { inline: false, onRefresh: openModal, onClose: closeModal });
  }

  function findSettingsPanelContainer(settingsRoot) {
    var anchor = settingsRoot.querySelector('[data-nav-anchor-key], [class*="contentColumn_"], [class*="contentRegion_"]');
    if (!anchor) return null;
    var cur = anchor;
    var best = null;
    while (cur && cur !== settingsRoot && cur !== document.body) {
      if (cur.querySelector('[data-settings-sidebar-item], [data-wd-settings-block]')) break;
      var ov = getComputedStyle(cur).overflowY;
      if (ov === 'auto' || ov === 'scroll') {
        best = cur;
        break;
      }
      best = cur;
      cur = cur.parentElement;
    }
    return best || anchor.parentElement;
  }

  async function openInlineSettings(settingsRoot) {
    closeModal();
    var root = settingsRoot || document.querySelector('[role="dialog"]:has([data-settings-sidebar-item]), [class*="standardSidebarView_"]') || document.body;
    var panel = findSettingsPanelContainer(root);
    if (!panel) {
      return openModal();
    }
    closeInlineSettings();
    inlinePanel = panel;
    Array.prototype.slice.call(panel.children).forEach(function (ch) {
      if (!ch.classList.contains('wd-ms-inline-wrap')) ch.classList.add('wd-ms-native-hidden');
    });
    inlineWrap = document.createElement('div');
    inlineWrap.className = 'wd-ms-inline-wrap';
    panel.insertBefore(inlineWrap, panel.firstChild);
    panel.scrollTop = 0;
    document.querySelectorAll('[data-wd-settings-btn]').forEach(function (el) {
      el.classList.add('wd-active');
    });
    await renderSettingsBox(inlineWrap, {
      inline: true,
      onRefresh: function () { openInlineSettings(root); },
      onClose: closeInlineSettings
    });
  }

  /* ---------- Отдельная Панель владельца (только для тебя) ---------- */
  async function openOwnerPanel() {
    closeModal();
    var ps = getPS();
    var wd = window.WouldDiscord || null;
    var myId = ps && typeof ps.getMyId === 'function' ? ps.getMyId() : null;
    var state = wd && typeof wd.getOwnerState === 'function'
      ? await wd.getOwnerState(myId)
      : { configured: false, unlocked: false };

    modalEl = document.createElement('div');
    modalEl.className = 'wd-ms-backdrop';
    modalEl.addEventListener('click', function (e) {
      if (e.target === modalEl) closeModal();
    });

    var box = document.createElement('div');
    box.className = 'wd-ms-modal';

    if (!state.unlocked) {
      var isFirstSetup = !state.configured;
      box.innerHTML =
        '<div class="wd-ms-head">' +
          '<h2 class="wd-ms-title">' + (isFirstSetup ? 'Настройка владельца' : 'Панель владельца') + '</h2>' +
          '<button class="wd-ms-close" title="Закрыть">✕</button>' +
        '</div>' +
        '<div class="wd-ms-sec">' +
          '<h3>' + (isFirstSetup ? 'Привязка к этому ПК и твоему Discord ID' : 'Требуется PIN-код владельца') + '</h3>' +
          '<div style="font-size:12px;color:var(--text-muted,#b8a9ac);margin-bottom:10px">' +
            (isFirstSetup
              ? 'Задай PIN-код (от 4 символов). Доступ сохранится только в твоём AppData (не попадает в сборку для других) и привяжется к ID: ' + escHtml(myId || 'не определён') + '.'
              : 'Введи PIN-код владельца, чтобы открыть управление значками и скрытые настройки.') +
          '</div>' +
          '<div class="wd-ms-row">' +
            '<input id="wdPinInput" type="password" placeholder="PIN-код (мин. 4 символа)" style="flex:1">' +
            '<button id="wdPinSubmit" class="wd-ms-btn wd-ms-btn-pri">' + (isFirstSetup ? 'Привязать и открыть' : 'Войти') + '</button>' +
          '</div>' +
          '<div id="wdPinErr" style="color:#f08080;font-size:12px;margin-top:6px"></div>' +
        '</div>' +
        '<div class="wd-ms-foot">' +
          '<span>Хоткей: Ctrl+Shift+A</span>' +
          '<button id="wdBackBtn" class="wd-ms-btn wd-ms-btn-sec">Назад</button>' +
        '</div>';

      modalEl.appendChild(box);
      document.body.appendChild(modalEl);

      box.querySelector('.wd-ms-close').addEventListener('click', closeModal);
      box.querySelector('#wdBackBtn').addEventListener('click', openModal);
      var submitPin = async function () {
        var pin = box.querySelector('#wdPinInput').value;
        var errEl = box.querySelector('#wdPinErr');
        try {
          if (!wd) throw new Error('Доступно только в десктоп-клиенте');
          if (isFirstSetup) await wd.setupOwner({ pin: pin, discordId: myId });
          else await wd.unlockOwner({ pin: pin, discordId: myId });
          openOwnerPanel();
        } catch (err) {
          errEl.textContent = err && err.message ? err.message : 'Ошибка проверки';
        }
      };
      box.querySelector('#wdPinSubmit').addEventListener('click', submitPin);
      box.querySelector('#wdPinInput').addEventListener('keydown', function (e) {
        if (e.key === 'Enter') submitPin();
      });
      setTimeout(function () { box.querySelector('#wdPinInput').focus(); }, 20);
      return;
    }

    // Разблокированный режим владельца
    var cfg = ps ? ps.getConfig() : { badgeDefs: [], users: {}, showUserId: false };
    var reg = wd && typeof wd.getBadgeRegistry === 'function'
      ? await wd.getBadgeRegistry()
      : { remoteUrl: '', badges: [], userStyles: {} };
    var installMeta = ps && typeof ps.getInstallMeta === 'function' ? ps.getInstallMeta() : null;
    var allBadgeList = ps && typeof ps.getAllBadgeDefs === 'function' ? ps.getAllBadgeDefs() : (reg.badges || cfg.badgeDefs || []);

    var allBadgeOpts = allBadgeList.map(function (b) {
      return '<label class="wd-ms-badge-chk"><input type="checkbox" data-own-badge="' + escHtml(b.id) + '"> ' + escHtml(b.icon) + ' ' + escHtml(b.title) + '</label>';
    }).join('');
    var frameOpts = FRAMES.map(function (f) { return '<option value="' + f.id + '">' + escHtml(f.label) + '</option>'; }).join('');
    var shapeOpts = SHAPES.map(function (s) { return '<option value="' + s.id + '">' + escHtml(s.label) + '</option>'; }).join('');

    // Сводка всех выданных пользователей из реестра + локального конфига
    var BAD_KEYS = { __proto__: 1, constructor: 1, prototype: 1 };
    var userSummaryMap = {};
    Object.keys(cfg.users || {}).forEach(function (uid) {
      if (!BAD_KEYS[uid]) userSummaryMap[uid] = Object.assign({}, cfg.users[uid]);
    });
    Object.keys(reg.userStyles || {}).forEach(function (uid) {
      if (!BAD_KEYS[uid]) userSummaryMap[uid] = Object.assign({}, userSummaryMap[uid] || {}, reg.userStyles[uid]);
    });
    (reg.badges || []).forEach(function (b) {
      (b.users || []).forEach(function (uid) {
        if (!uid || BAD_KEYS[uid]) return;
        userSummaryMap[uid] = userSummaryMap[uid] || { badges: [] };
        userSummaryMap[uid].badges = Array.from(new Set((userSummaryMap[uid].badges || []).concat([b.id])));
      });
    });

    var assignedHtml = Object.keys(userSummaryMap).map(function (uid) {
      var u = userSummaryMap[uid] || {};
      var bNames = (u.badges || []).join(', ') || 'нет';
      return '<div class="wd-ms-item">' +
        '<span><strong>' + escHtml(uid) + '</strong> · значки: ' + escHtml(bNames) + ' · рамка: ' + escHtml(u.frame || 'нет') + '</span>' +
        '<div style="display:flex;gap:6px">' +
          '<button type="button" class="wd-ms-btn wd-ms-btn-sec wd-ms-btn-sm" data-edit-uid="' + escHtml(uid) + '">Изм.</button>' +
          (uid !== '@me' ? '<button type="button" class="wd-ms-del" data-del-uid="' + escHtml(uid) + '">×</button>' : '') +
        '</div>' +
      '</div>';
    }).join('');

    var badgeMgmtHtml = allBadgeList.map(function (b) {
      return '<div class="wd-ms-item">' +
        '<span>' + escHtml(b.icon) + ' <strong>' + escHtml(b.title) + '</strong> (' + escHtml(b.id) + ') — ' + escHtml(b.description || '') + '</span>' +
        '<button type="button" class="wd-ms-del" data-own-del-badge="' + escHtml(b.id) + '" title="Удалить">×</button>' +
      '</div>';
    }).join('');

    box.innerHTML =
      '<div class="wd-ms-head">' +
        '<h2 class="wd-ms-title">Панель владельца</h2>' +
        '<button class="wd-ms-close" title="Закрыть">✕</button>' +
      '</div>' +
      '<div class="wd-ms-sec">' +
        '<h3>Выдача значков и стиля любому человеку (по Discord User ID)</h3>' +
        '<div class="wd-ms-row">' +
          '<input id="wdTargetUid" type="text" placeholder="Discord User ID (например 123456789012345678)" style="flex:1" value="' + escHtml(myId || '@me') + '">' +
          '<button id="wdFillMyId" type="button" class="wd-ms-btn wd-ms-btn-sec wd-ms-btn-sm">Мой ID</button>' +
        '</div>' +
        '<div class="wd-ms-row"><span>Форма</span><select id="wdTargetShape">' + shapeOpts + '</select><span>Рамка</span><select id="wdTargetFrame">' + frameOpts + '</select></div>' +
        '<div class="wd-ms-badges">' + allBadgeOpts + '</div>' +
        '<div class="wd-ms-row" style="justify-content:flex-end;margin-top:10px"><button id="wdSaveUidBtn" type="button" class="wd-ms-btn wd-ms-btn-pri wd-ms-btn-sm">Выдать и сохранить в badges.json</button></div>' +
        '<div class="wd-ms-list">' + assignedHtml + '</div>' +
      '</div>' +
      '<div class="wd-ms-sec">' +
        '<h3>Конструктор значков (иконка или URL картинки)</h3>' +
        '<div class="wd-ms-grid">' +
          '<input id="wdOwnIcon" class="wd-ms-input" type="text" placeholder="🔥 или URL">' +
          '<input id="wdOwnTitle" class="wd-ms-input" type="text" placeholder="Название">' +
          '<input id="wdOwnDesc" class="wd-ms-input" type="text" placeholder="Описание">' +
          '<button id="wdOwnAddBadge" type="button" class="wd-ms-btn wd-ms-btn-pri wd-ms-btn-sm">Создать</button>' +
        '</div>' +
        '<div class="wd-ms-list">' + badgeMgmtHtml + '</div>' +
      '</div>' +
      '<div class="wd-ms-sec">' +
        '<h3>Раздача бейджей всем пользователям + Старожил (до 31.01.2027)</h3>' +
        '<div style="font-size:12px;color:var(--text-muted,#b8a9ac);margin-bottom:8px">Статус старожила на этом ПК: <strong style="color:#ff6b7a">' + (installMeta && installMeta.earlyAdopter ? 'АКТИВЕН' : 'истёк') + '</strong> (первый запуск: ' + escHtml((installMeta && installMeta.firstSeenAt || '').slice(0, 10)) + ', дедлайн: 2027-01-31)</div>' +
        '<div class="wd-ms-row">' +
          '<input id="wdRemoteUrlInput" type="text" placeholder="URL удалённого badges.json (GitHub raw / Gist — для всех юзеров)" style="flex:1" value="' + escHtml(reg.remoteUrl || '') + '">' +
          '<button id="wdSaveRemoteBtn" type="button" class="wd-ms-btn wd-ms-btn-sec wd-ms-btn-sm">Сохранить URL</button>' +
        '</div>' +
        '<div class="wd-ms-row">' +
          '<input id="wdSupportUrlInput" type="text" placeholder="Ссылка поддержки (Telegram / Tribute / Boosty — для кнопки 💎)" style="flex:1" value="' + escHtml(reg.supportUrl || '') + '">' +
        '</div>' +
        '<div class="wd-ms-row"><span>Показывать ID пользователей в профилях (для копирования)</span><input id="wdShowUidChk" type="checkbox"' + (cfg.showUserId ? ' checked' : '') + '></div>' +
        '<div class="wd-ms-row" style="justify-content:flex-start;gap:8px;flex-wrap:wrap">' +
          '<button id="wdDevToolsBtn" type="button" class="wd-ms-btn wd-ms-btn-sec wd-ms-btn-sm">Открыть DevTools</button>' +
          '<button id="wdExportJsonBtn" type="button" class="wd-ms-btn wd-ms-btn-sec wd-ms-btn-sm">Копировать badges.json</button>' +
          '<button id="wdRefreshRegBtn" type="button" class="wd-ms-btn wd-ms-btn-sec wd-ms-btn-sm">Обновить с сервера</button>' +
          '<button id="wdLockBtn" type="button" class="wd-ms-btn wd-ms-btn-sec wd-ms-btn-sm">Заблокировать</button>' +
        '</div>' +
        '<div id="wdOwnMsg" style="font-size:12px;color:#ff6b7a;margin-top:6px"></div>' +
      '</div>' +
      '<div class="wd-ms-foot">' +
        '<span>Владелец ID: ' + escHtml(state.ownerId || myId || 'локальный') + '</span>' +
        '<button id="wdBackModBtn" type="button" class="wd-ms-btn wd-ms-btn-sec">Обычные настройки</button>' +
      '</div>';

    modalEl.appendChild(box);
    document.body.appendChild(modalEl);

    async function persistRegistry(nextReg) {
      if (wd && typeof wd.saveBadgeRegistry === 'function') {
        reg = await wd.saveBadgeRegistry(nextReg);
      }
      if (ps && typeof ps.refreshRegistry === 'function') {
        await ps.refreshRegistry();
      }
    }

    function ensureRegistryBadges() {
      var map = {};
      var list = [];
      (reg.badges || []).concat(allBadgeList).forEach(function (b) {
        if (!b || !b.id || map[b.id]) return;
        map[b.id] = { id: b.id, icon: b.icon, title: b.title, description: b.description || '', users: Array.isArray(b.users) ? b.users.slice() : [] };
        list.push(map[b.id]);
      });
      reg.badges = list;
      reg.userStyles = reg.userStyles || {};
      return reg;
    }

    function loadTargetIntoForm(uid) {
      var u = userSummaryMap[uid] || (uid === myId && userSummaryMap['@me']) || {};
      box.querySelector('#wdTargetUid').value = uid;
      if (u.shape) box.querySelector('#wdTargetShape').value = u.shape;
      if (u.frame) box.querySelector('#wdTargetFrame').value = u.frame;
      box.querySelectorAll('[data-own-badge]').forEach(function (chk) {
        chk.checked = Array.isArray(u.badges) && u.badges.indexOf(chk.getAttribute('data-own-badge')) !== -1;
      });
    }

    loadTargetIntoForm(myId || '@me');

    box.querySelector('.wd-ms-close').addEventListener('click', closeModal);
    box.querySelector('#wdBackModBtn').addEventListener('click', openModal);
    box.querySelector('#wdFillMyId').addEventListener('click', function () {
      loadTargetIntoForm(myId || '@me');
    });

    box.querySelector('#wdSaveUidBtn').addEventListener('click', async function () {
      if (!ps) return;
      var uid = (box.querySelector('#wdTargetUid').value || '').trim();
      if (!uid || /^(?:__proto__|constructor|prototype)$/.test(uid)) return;
      var badges = Array.from(box.querySelectorAll('[data-own-badge]:checked')).map(function (el) {
        return el.getAttribute('data-own-badge');
      });
      var updated = ps.getConfig();
      updated.users = updated.users || {};
      updated.users[uid] = Object.assign({}, updated.users[uid] || {}, {
        badges: badges,
        shape: box.querySelector('#wdTargetShape').value,
        frame: box.querySelector('#wdTargetFrame').value
      });
      ps.setConfig(updated);

      if (uid !== '@me') {
        ensureRegistryBadges();
        reg.badges.forEach(function (b) {
          b.users = (b.users || []).filter(function (x) { return x !== uid; });
          if (badges.indexOf(b.id) !== -1) b.users.push(uid);
        });
        reg.userStyles[uid] = Object.assign({}, reg.userStyles[uid] || {}, {
          shape: box.querySelector('#wdTargetShape').value,
          frame: box.querySelector('#wdTargetFrame').value
        });
        await persistRegistry(reg);
      }
      openOwnerPanel();
    });

    box.querySelectorAll('[data-edit-uid]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        loadTargetIntoForm(btn.getAttribute('data-edit-uid'));
      });
    });

    box.querySelectorAll('[data-del-uid]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        if (!ps) return;
        var uid = btn.getAttribute('data-del-uid');
        var updated = ps.getConfig();
        if (updated.users) delete updated.users[uid];
        ps.setConfig(updated);

        ensureRegistryBadges();
        reg.badges.forEach(function (b) {
          b.users = (b.users || []).filter(function (x) { return x !== uid; });
        });
        if (reg.userStyles) delete reg.userStyles[uid];
        await persistRegistry(reg);
        openOwnerPanel();
      });
    });

    box.querySelector('#wdOwnAddBadge').addEventListener('click', async function () {
      if (!ps) return;
      var icon = (box.querySelector('#wdOwnIcon').value || '⭐').trim();
      var title = (box.querySelector('#wdOwnTitle').value || '').trim();
      var desc = (box.querySelector('#wdOwnDesc').value || '').trim();
      if (!title) { box.querySelector('#wdOwnTitle').focus(); return; }
      var id = 'badge_' + Date.now();
      var newDef = { id: id, icon: icon, title: title, description: desc, users: [] };
      var updated = ps.getConfig();
      updated.badgeDefs = updated.badgeDefs || [];
      updated.badgeDefs.push(newDef);
      ps.setConfig(updated);

      ensureRegistryBadges();
      reg.badges.push(newDef);
      await persistRegistry(reg);
      openOwnerPanel();
    });

    box.querySelectorAll('[data-own-del-badge]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        if (!ps) return;
        var delId = btn.getAttribute('data-own-del-badge');
        var updated = ps.getConfig();
        updated.badgeDefs = (updated.badgeDefs || []).filter(function (b) { return b.id !== delId; });
        Object.keys(updated.users || {}).forEach(function (uid) {
          if (Array.isArray(updated.users[uid].badges)) {
            updated.users[uid].badges = updated.users[uid].badges.filter(function (id) { return id !== delId; });
          }
        });
        ps.setConfig(updated);

        ensureRegistryBadges();
        reg.badges = reg.badges.filter(function (b) { return b.id !== delId; });
        await persistRegistry(reg);
        openOwnerPanel();
      });
    });

    box.querySelector('#wdSaveRemoteBtn').addEventListener('click', async function () {
      ensureRegistryBadges();
      reg.remoteUrl = (box.querySelector('#wdRemoteUrlInput').value || '').trim();
      var supInput = box.querySelector('#wdSupportUrlInput');
      if (supInput) reg.supportUrl = (supInput.value || '').trim();
      await persistRegistry(reg);
      box.querySelector('#wdOwnMsg').textContent = 'URL реестра и поддержки сохранены.';
    });

    box.querySelector('#wdRefreshRegBtn').addEventListener('click', async function () {
      if (ps && typeof ps.refreshRegistry === 'function') {
        await ps.refreshRegistry();
        openOwnerPanel();
      }
    });

    box.querySelector('#wdShowUidChk').addEventListener('change', function (e) {
      if (!ps) return;
      var updated = ps.getConfig();
      updated.showUserId = e.target.checked;
      ps.setConfig(updated);
    });

    box.querySelector('#wdDevToolsBtn').addEventListener('click', function () {
      if (wd && typeof wd.openDevTools === 'function') wd.openDevTools();
    });

    box.querySelector('#wdExportJsonBtn').addEventListener('click', function () {
      ensureRegistryBadges();
      var json = JSON.stringify(reg, null, 2);
      try {
        navigator.clipboard.writeText(json);
        box.querySelector('#wdOwnMsg').textContent = 'badges.json скопирован в буфер (также обновлён локальный файл).';
      } catch (e) {
        box.querySelector('#wdOwnMsg').textContent = 'Не удалось скопировать в буфер.';
      }
    });

    box.querySelector('#wdLockBtn').addEventListener('click', async function () {
      if (wd && typeof wd.lockOwner === 'function') await wd.lockOwner();
      openModal();
    });
  }

  function makeSettingsBlock(settingsRoot) {
    var wrap = document.createElement('div');
    wrap.className = 'wd-ms-nav-block';
    wrap.setAttribute('data-wd-settings-block', '1');

    var hdr = document.createElement('div');
    hdr.className = 'wd-ms-nav-hdr';
    hdr.textContent = 'Would Discord';
    wrap.appendChild(hdr);

    var item = document.createElement('div');
    item.className = 'wd-ms-nav-item';
    item.setAttribute('role', 'button');
    item.setAttribute('tabindex', '0');
    item.setAttribute('data-wd-settings-btn', '1');
    item.innerHTML = '<span>⚙ Меню мода</span>';
    var onActivate = function (e) {
      if (e) { e.preventDefault(); e.stopPropagation(); }
      openInlineSettings(settingsRoot);
    };
    item.addEventListener('click', onActivate);
    item.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') onActivate(e);
    });
    wrap.appendChild(item);
    return wrap;
  }

  function injectIntoSettingsSidebar() {
    // 1. Актуальная модалка настроек Discord 2026 ([data-settings-sidebar-item])
    var firstItem = document.querySelector('[data-settings-sidebar-item]');
    if (firstItem) {
      var dialog = firstItem.closest('[role="dialog"], [class*="layer_"], [class*="standardSidebarView_"]') || document.body;
      if (!dialog.querySelector('[data-wd-settings-block]')) {
        var cur = firstItem.parentElement;
        var sideScroller = null;
        while (cur && cur !== dialog && cur !== document.body) {
          if (cur.querySelector('[data-nav-anchor-key]')) break;
          var ov = getComputedStyle(cur).overflowY;
          if (ov === 'auto' || ov === 'scroll') { sideScroller = cur; break; }
          sideScroller = cur;
          cur = cur.parentElement;
        }
        var targetList = sideScroller || firstItem.parentElement;
        if (targetList) {
          var firstChild = targetList.firstElementChild;
          var afterSearch = (firstChild && firstChild.querySelector('input')) ? firstChild.nextSibling : firstChild;
          targetList.insertBefore(makeSettingsBlock(dialog), afterSearch);
        }
      }
      if (!dialog.dataset.wdNavListener) {
        dialog.dataset.wdNavListener = '1';
        dialog.addEventListener('click', function (e) {
          if (e.target && typeof e.target.closest === 'function' && e.target.closest('[data-settings-sidebar-item]')) {
            closeInlineSettings();
          }
        }, true);
      }
    }

    // 2. Запасной вариант для классического таб-листа настроек
    var sidebars = document.querySelectorAll('[class*="standardSidebarView_"] [role="tablist"], nav[aria-label*="Settings" i] [role="tablist"]');
    sidebars.forEach(function (tablist) {
      if (tablist.querySelector('[data-wd-settings-block]') || tablist.closest('[data-wd-settings-block]')) return;
      var root = tablist.closest('[class*="standardSidebarView_"], [role="dialog"]') || document.body;
      tablist.insertBefore(makeSettingsBlock(root), tablist.firstChild);
    });
  }

  function onKeyDown(e) {
    if (e.ctrlKey && e.shiftKey && (e.key === 'M' || e.key === 'm' || e.code === 'KeyM')) {
      e.preventDefault();
      e.stopPropagation();
      if (modalEl) closeModal();
      else if (inlineWrap) closeInlineSettings();
      else if (document.querySelector('[data-settings-sidebar-item]')) openInlineSettings();
      else openModal();
    } else if (e.ctrlKey && e.shiftKey && (e.key === 'A' || e.key === 'a' || e.code === 'KeyA')) {
      e.preventDefault();
      e.stopPropagation();
      openOwnerPanel();
    } else if (e.key === 'Escape' && modalEl) {
      e.preventDefault();
      e.stopPropagation();
      closeModal();
    }
  }

  var injectTimer = null;
  function scheduleInject() {
    if (injectTimer) return;
    injectTimer = setTimeout(function () {
      injectTimer = null;
      injectIntoSettingsSidebar();
    }, 150);
  }

  function start() {
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'wd-mod-settings-css';
      styleEl.textContent = CSS;
      document.head.appendChild(styleEl);
    }
    injectIntoSettingsSidebar();
    observer = new MutationObserver(scheduleInject);
    observer.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('keydown', onKeyDown, true);
  }

  function stop() {
    closeModal();
    closeInlineSettings();
    if (injectTimer) { clearTimeout(injectTimer); injectTimer = null; }
    if (observer) { observer.disconnect(); observer = null; }
    if (styleEl) { styleEl.remove(); styleEl = null; }
    document.querySelectorAll('[data-wd-settings-block], [data-wd-settings-btn]').forEach(function (el) { el.remove(); });
    window.removeEventListener('keydown', onKeyDown, true);
  }

  window.__wdModSettings = {
    running: true,
    start: start,
    stop: stop,
    open: function () {
      if (document.querySelector('[data-settings-sidebar-item]')) return openInlineSettings();
      return openModal();
    },
    openOwner: openOwnerPanel
  };

  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start, { once: true });
})();
