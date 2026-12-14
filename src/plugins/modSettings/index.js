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
  var fabEl = null;
  var modalEl = null;
  var observer = null;
  var colorTimer = null;

  var CSS = [
    '.wd-ms-nav-item{display:flex;align-items:center;justify-content:space-between;padding:7px 10px;margin:2px 0;border-radius:6px;cursor:pointer;font-size:14px;font-weight:500;color:var(--interactive-normal,#b5bac1);transition:background .12s,color .12s}',
    '.wd-ms-nav-item:hover,.wd-ms-nav-item:focus-visible{background:var(--background-modifier-hover,rgba(255,255,255,.06));color:var(--interactive-hover,#dbdee1);outline:2px solid #8dd1b0;outline-offset:-2px}',
    '.wd-ms-fab{position:fixed;bottom:62px;left:12px;z-index:9000;height:30px;padding:0 10px;border-radius:8px;border:1px solid rgba(255,255,255,.14);background:#181e1b;color:#eef3f0;font-size:12px;font-weight:600;cursor:pointer;display:flex;align-items:center;gap:6px;transition:border-color .15s}',
    '.wd-ms-fab:hover,.wd-ms-fab:focus-visible{border-color:#8dd1b0;outline:none}',
    '.wd-ms-backdrop{position:fixed;inset:0;z-index:10050;background:rgba(0,0,0,.68);display:flex;align-items:center;justify-content:center;padding:20px}',
    '.wd-ms-modal{width:100%;max-width:580px;max-height:86vh;overflow-y:auto;background:var(--background-secondary,#181e1b);color:var(--text-normal,#eef3f0);border:1px solid rgba(255,255,255,.1);border-radius:12px;padding:18px 20px;font-family:var(--font-primary,"Segoe UI",sans-serif)}',
    '.wd-ms-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;padding-bottom:10px;border-bottom:1px solid rgba(255,255,255,.08)}',
    '.wd-ms-title{margin:0;font-size:17px;font-weight:700}',
    '.wd-ms-close{background:rgba(255,255,255,.08);color:inherit;border:none;border-radius:8px;width:30px;height:30px;cursor:pointer;font-size:15px}',
    '.wd-ms-close:hover,.wd-ms-close:focus-visible{background:rgba(255,255,255,.16);outline:2px solid #8dd1b0}',
    '.wd-ms-sec{margin-bottom:14px;padding:12px 14px;border-radius:10px;background:rgba(0,0,0,.2);border:1px solid rgba(255,255,255,.06)}',
    '.wd-ms-sec h3{margin:0 0 10px 0;font-size:13px;font-weight:600;color:#8dd1b0}',
    '.wd-ms-row{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:8px 0;font-size:13px}',
    '.wd-ms-row select,.wd-ms-row input[type=text],.wd-ms-row input[type=password],.wd-ms-input{background:#101412;color:#eef3f0;border:1px solid rgba(255,255,255,.14);border-radius:8px;padding:6px 9px;font-size:13px}',
    '.wd-ms-row input[type=color]{background:#101412;border:1px solid rgba(255,255,255,.14);border-radius:8px;padding:2px;width:42px;height:30px;cursor:pointer}',
    '.wd-ms-badges{display:flex;flex-wrap:wrap;gap:8px;margin-top:6px}',
    '.wd-ms-badge-chk{display:flex;align-items:center;gap:6px;padding:5px 10px;border-radius:8px;background:rgba(255,255,255,.06);font-size:12px;cursor:pointer;user-select:none}',
    '.wd-ms-del{all:unset;cursor:pointer;margin-left:4px;color:#f08080;font-weight:700;font-size:12px;padding:0 3px}',
    '.wd-ms-grid{display:grid;grid-template-columns:64px 1fr 1fr auto;gap:6px;margin-top:8px;align-items:center}',
    '.wd-ms-list{display:flex;flex-direction:column;gap:6px;margin-top:8px}',
    '.wd-ms-item{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 10px;border-radius:8px;background:rgba(255,255,255,.04);font-size:12px}',
    '.wd-ms-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:14px;padding-top:12px;border-top:1px solid rgba(255,255,255,.08);font-size:12px;color:var(--text-muted,#98a69e)}',
    '.wd-ms-btn{padding:7px 12px;border-radius:8px;border:none;font-weight:600;font-size:13px;cursor:pointer}',
    '.wd-ms-btn:focus-visible{outline:2px solid #8dd1b0;outline-offset:2px}',
    '.wd-ms-btn-sec{background:rgba(255,255,255,.09);color:inherit}',
    '.wd-ms-btn-pri{background:#8dd1b0;color:#0b2017}',
    '.wd-ms-btn-sm{padding:5px 9px;font-size:12px}'
  ].join('\n');

  function escHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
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

  async function openModal() {
    closeModal();
    var ps = getPS();
    var cfg = ps ? ps.getConfig() : { enabled: true, showRegDate: true, badgeDefs: [], users: {} };
    var me = (cfg.users && cfg.users['@me']) ? JSON.parse(JSON.stringify(cfg.users['@me'])) : {};
    if (!Array.isArray(me.badges)) me.badges = [];
    if (!me.nick) me.nick = { gradient: ['#ff3c9e', '#19e3ff'], angle: 90, animate: true, font: '' };
    if (!Array.isArray(me.nick.gradient) || me.nick.gradient.length < 2) me.nick.gradient = ['#ff3c9e', '#19e3ff'];

    var proxyPort = null;
    var voiceStatus = null;
    var ownerState = null;
    try {
      var wd = window.WouldDiscord;
      var myId = ps && typeof ps.getMyId === 'function' ? ps.getMyId() : null;
      if (wd) {
        if (typeof wd.getProxyPort === 'function') proxyPort = await wd.getProxyPort();
        if (typeof wd.getVoiceStatus === 'function') voiceStatus = await wd.getVoiceStatus();
        if (typeof wd.getOwnerState === 'function') ownerState = await wd.getOwnerState(myId);
      }
    } catch (e) {}

    modalEl = document.createElement('div');
    modalEl.className = 'wd-ms-backdrop';
    modalEl.addEventListener('click', function (e) {
      if (e.target === modalEl) closeModal();
    });

    var box = document.createElement('div');
    box.className = 'wd-ms-modal';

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

    var allDefs = ps && typeof ps.getAllBadgeDefs === 'function' ? ps.getAllBadgeDefs() : (cfg.badgeDefs || []);
    var installMeta = ps && typeof ps.getInstallMeta === 'function' ? ps.getInstallMeta() : null;
    var effectiveMeBadges = me.badges.slice();
    if (installMeta && installMeta.earlyAdopter && !me.hideVeteran && effectiveMeBadges.indexOf('veteran_2027') === -1) {
      effectiveMeBadges.push('veteran_2027');
    }

    var badgesHtml = allDefs.map(function (b) {
      var checked = effectiveMeBadges.indexOf(b.id) !== -1 ? ' checked' : '';
      var isCustom = b.id.indexOf('custom_') === 0;
      var delBtn = isCustom ? '<button type="button" class="wd-ms-del" data-del-badge="' + escHtml(b.id) + '" title="Удалить значок">×</button>' : '';
      return '<label class="wd-ms-badge-chk"><input type="checkbox" data-wd-badge="' + escHtml(b.id) + '"' + checked + '> ' + escHtml(b.icon) + ' ' + escHtml(b.title) + delBtn + '</label>';
    }).join('');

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
      var statusColor = voiceStatus.active ? '#8dd1b0' : voiceStatus.lastError ? '#f08080' : '#f4c974';

      voiceSecHtml =
        '<div class="wd-ms-sec">' +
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

    var ownerBtnLabel = ownerState && ownerState.unlocked ? 'Панель владельца' : '🔒';
    var ownerBtnTitle = ownerState && ownerState.unlocked ? 'Открыть панель владельца (Ctrl+Shift+A)' : 'Панель владельца (Ctrl+Shift+A)';

    box.innerHTML =
      '<div class="wd-ms-head">' +
        '<h2 class="wd-ms-title">Would Discord</h2>' +
        '<button class="wd-ms-close" title="Закрыть">✕</button>' +
      '</div>' +
      voiceSecHtml +
      '<div class="wd-ms-sec">' +
        '<h3>Оформление (MargyT Looks)</h3>' +
        '<div class="wd-ms-row"><span>Тема интерфейса</span><select id="wdThemeSel">' + themeOptions + '</select></div>' +
      '</div>' +
      '<div class="wd-ms-sec">' +
        '<h3>Профиль и аватар</h3>' +
        '<div class="wd-ms-row"><span>Включить стилизацию профиля</span><input id="wdProfEnabled" type="checkbox"' + (cfg.enabled !== false ? ' checked' : '') + '></div>' +
        '<div class="wd-ms-row"><span>Дата регистрации (Snowflake ID)</span><input id="wdRegDate" type="checkbox"' + (cfg.showRegDate !== false ? ' checked' : '') + '></div>' +
        '<div class="wd-ms-row"><span>Форма аватара</span><select id="wdShapeSel">' + shapeOptions + '</select></div>' +
        '<div class="wd-ms-row"><span>Рамка аватара</span><select id="wdFrameSel">' + frameOptions + '</select></div>' +
        '<div style="margin-top:8px;font-size:12px;color:var(--text-muted,#98a69e)">Твои значки (нажми на значок, чтобы добавить/убрать):</div>' +
        (installMeta && installMeta.earlyAdopter ? '<div style="margin-top:4px;font-size:11px;color:#8dd1b0">🏛️ Бейдж «Старожил» активен (установлено до 31.01.2027)</div>' : '') +
        '<div class="wd-ms-badges">' + (badgesHtml || '<span>Нет значков</span>') + '</div>' +
        '<div class="wd-ms-grid">' +
          '<input id="wdNewIcon" class="wd-ms-input" type="text" placeholder="🔥" maxlength="6" value="⭐">' +
          '<input id="wdNewTitle" class="wd-ms-input" type="text" placeholder="Название значка">' +
          '<input id="wdNewDesc" class="wd-ms-input" type="text" placeholder="Описание (необяз.)">' +
          '<button id="wdAddBadgeBtn" type="button" class="wd-ms-btn wd-ms-btn-sec wd-ms-btn-sm">+ Добавить</button>' +
        '</div>' +
      '</div>' +
      '<div class="wd-ms-sec">' +
        '<h3>Никнейм</h3>' +
        '<div class="wd-ms-row"><span>Шрифт ника</span><select id="wdFontSel">' + fontOptions + '</select></div>' +
        '<div class="wd-ms-row"><span>Градиент (цвет 1 / цвет 2)</span><div style="display:flex;gap:8px;align-items:center"><input id="wdGrad1" type="color" value="' + escHtml(me.nick.gradient[0]) + '"><input id="wdGrad2" type="color" value="' + escHtml(me.nick.gradient[1]) + '"></div></div>' +
        '<div class="wd-ms-row"><span>Анимация перелива градиента</span><input id="wdGradAnim" type="checkbox"' + (me.nick.animate ? ' checked' : '') + '></div>' +
      '</div>' +
      '<div class="wd-ms-foot">' +
        '<span>' + (proxyPort ? 'TLS+DoH порт ' + proxyPort : 'Хоткей: Ctrl+Shift+M') + '</span>' +
        '<div style="display:flex;gap:8px;align-items:center">' +
          '<button id="wdOwnerBtn" type="button" class="wd-ms-btn wd-ms-btn-sec wd-ms-btn-sm" title="' + ownerBtnTitle + '">' + ownerBtnLabel + '</button>' +
          '<button id="wdResetBtn" type="button" class="wd-ms-btn wd-ms-btn-sec">Сбросить</button>' +
          '<button id="wdDoneBtn" type="button" class="wd-ms-btn wd-ms-btn-pri">Готово</button>' +
        '</div>' +
      '</div>';

    modalEl.appendChild(box);
    document.body.appendChild(modalEl);

    function applyChanges() {
      var p = getPS();
      if (!p) return;
      var nextTheme = box.querySelector('#wdThemeSel').value;
      p.setTheme(nextTheme);

      var selectedBadges = Array.from(box.querySelectorAll('[data-wd-badge]:checked')).map(function (el) {
        return el.getAttribute('data-wd-badge');
      });

      var updated = p.getConfig();
      updated.enabled = box.querySelector('#wdProfEnabled').checked;
      updated.showRegDate = box.querySelector('#wdRegDate').checked;
      updated.theme = nextTheme;
      updated.users = updated.users || {};
      updated.users['@me'] = Object.assign({}, updated.users['@me'] || {}, {
        badges: selectedBadges,
        hideVeteran: selectedBadges.indexOf('veteran_2027') === -1,
        shape: box.querySelector('#wdShapeSel').value,
        frame: box.querySelector('#wdFrameSel').value,
        nick: {
          font: box.querySelector('#wdFontSel').value,
          gradient: [box.querySelector('#wdGrad1').value, box.querySelector('#wdGrad2').value],
          angle: 90,
          animate: box.querySelector('#wdGradAnim').checked
        }
      });
      p.setConfig(updated);
    }

    box.querySelector('.wd-ms-close').addEventListener('click', closeModal);
    box.querySelector('#wdDoneBtn').addEventListener('click', closeModal);
    box.querySelector('#wdOwnerBtn').addEventListener('click', openOwnerPanel);
    box.querySelector('#wdResetBtn').addEventListener('click', function () {
      try { localStorage.removeItem('wd.profileStyle.config'); localStorage.removeItem('wd.theme'); } catch (e) {}
      var p = getPS();
      if (p) { p.setTheme('material3'); p.stop(); p.start(); }
      openModal();
    });

    box.querySelector('#wdAddBadgeBtn').addEventListener('click', function () {
      var p = getPS();
      if (!p) return;
      var icon = (box.querySelector('#wdNewIcon').value || '⭐').trim();
      var title = (box.querySelector('#wdNewTitle').value || '').trim();
      var desc = (box.querySelector('#wdNewDesc').value || '').trim();
      if (!title) { box.querySelector('#wdNewTitle').focus(); return; }
      var id = 'custom_' + Date.now();
      var updated = p.getConfig();
      updated.badgeDefs = updated.badgeDefs || [];
      updated.badgeDefs.push({ id: id, icon: icon, title: title, description: desc || 'Личный значок' });
      updated.users = updated.users || {};
      updated.users['@me'] = updated.users['@me'] || { badges: [] };
      updated.users['@me'].badges = (updated.users['@me'].badges || []).concat([id]);
      p.setConfig(updated);
      openModal();
    });

    box.querySelectorAll('[data-del-badge]').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        var p = getPS();
        if (!p) return;
        var delId = btn.getAttribute('data-del-badge');
        var updated = p.getConfig();
        updated.badgeDefs = (updated.badgeDefs || []).filter(function (b) { return b.id !== delId; });
        Object.keys(updated.users || {}).forEach(function (uid) {
          if (Array.isArray(updated.users[uid].badges)) {
            updated.users[uid].badges = updated.users[uid].badges.filter(function (id) { return id !== delId; });
          }
        });
        p.setConfig(updated);
        openModal();
      });
    });

    box.querySelectorAll('select:not(#wdVoiceStrat), input[type=checkbox]').forEach(function (el) {
      el.addEventListener('change', applyChanges);
    });
    box.querySelectorAll('input[type=color]').forEach(function (el) {
      el.addEventListener('change', applyChanges);
      el.addEventListener('input', function () {
        if (colorTimer) clearTimeout(colorTimer);
        colorTimer = setTimeout(applyChanges, 120);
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
          openModal();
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
          openModal();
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
          '<div style="font-size:12px;color:var(--text-muted,#98a69e);margin-bottom:10px">' +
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
    var userSummaryMap = {};
    Object.keys(cfg.users || {}).forEach(function (uid) {
      userSummaryMap[uid] = Object.assign({}, cfg.users[uid]);
    });
    Object.keys(reg.userStyles || {}).forEach(function (uid) {
      userSummaryMap[uid] = Object.assign({}, userSummaryMap[uid] || {}, reg.userStyles[uid]);
    });
    (reg.badges || []).forEach(function (b) {
      (b.users || []).forEach(function (uid) {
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
        '<div style="font-size:12px;color:var(--text-muted,#98a69e);margin-bottom:8px">Статус старожила на этом ПК: <strong style="color:#8dd1b0">' + (installMeta && installMeta.earlyAdopter ? 'АКТИВЕН' : 'истёк') + '</strong> (первый запуск: ' + escHtml((installMeta && installMeta.firstSeenAt || '').slice(0, 10)) + ', дедлайн: 2027-01-31)</div>' +
        '<div class="wd-ms-row">' +
          '<input id="wdRemoteUrlInput" type="text" placeholder="URL удалённого badges.json (GitHub raw / Gist — для всех юзеров)" style="flex:1" value="' + escHtml(reg.remoteUrl || '') + '">' +
          '<button id="wdSaveRemoteBtn" type="button" class="wd-ms-btn wd-ms-btn-sec wd-ms-btn-sm">Сохранить URL</button>' +
        '</div>' +
        '<div class="wd-ms-row"><span>Показывать ID пользователей в профилях (для копирования)</span><input id="wdShowUidChk" type="checkbox"' + (cfg.showUserId ? ' checked' : '') + '></div>' +
        '<div class="wd-ms-row" style="justify-content:flex-start;gap:8px;flex-wrap:wrap">' +
          '<button id="wdDevToolsBtn" type="button" class="wd-ms-btn wd-ms-btn-sec wd-ms-btn-sm">Открыть DevTools</button>' +
          '<button id="wdExportJsonBtn" type="button" class="wd-ms-btn wd-ms-btn-sec wd-ms-btn-sm">Копировать badges.json</button>' +
          '<button id="wdRefreshRegBtn" type="button" class="wd-ms-btn wd-ms-btn-sec wd-ms-btn-sm">Обновить с сервера</button>' +
          '<button id="wdLockBtn" type="button" class="wd-ms-btn wd-ms-btn-sec wd-ms-btn-sm">Заблокировать</button>' +
        '</div>' +
        '<div id="wdOwnMsg" style="font-size:12px;color:#8dd1b0;margin-top:6px"></div>' +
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
      if (!uid) return;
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
      await persistRegistry(reg);
      box.querySelector('#wdOwnMsg').textContent = 'URL сохранён и реестр обновлён.';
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

  function injectIntoSettingsSidebar() {
    var sidebars = document.querySelectorAll('[class*="standardSidebarView_"] [role="tablist"], nav[aria-label*="Settings" i] [role="tablist"]');
    sidebars.forEach(function (tablist) {
      if (tablist.querySelector('[data-wd-settings-btn]')) return;
      var item = document.createElement('div');
      item.className = 'wd-ms-nav-item';
      item.setAttribute('role', 'button');
      item.setAttribute('tabindex', '0');
      item.setAttribute('data-wd-settings-btn', '1');
      item.innerHTML = '<span>Would Discord</span>';
      item.addEventListener('click', openModal);
      item.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') openModal();
      });
      tablist.insertBefore(item, tablist.firstChild);
    });
  }

  function onKeyDown(e) {
    if (e.ctrlKey && e.shiftKey && (e.key === 'M' || e.key === 'm' || e.code === 'KeyM')) {
      e.preventDefault();
      e.stopPropagation();
      if (modalEl) closeModal();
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

  function start() {
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'wd-mod-settings-css';
      styleEl.textContent = CSS;
      document.head.appendChild(styleEl);
    }
    if (!fabEl) {
      fabEl = document.createElement('button');
      fabEl.className = 'wd-ms-fab';
      fabEl.title = 'Настройки Would Discord (Ctrl+Shift+M)';
      fabEl.innerHTML = '<span>⚙</span><span>Would Mod</span>';
      fabEl.addEventListener('click', openModal);
      document.body.appendChild(fabEl);
    }
    injectIntoSettingsSidebar();
    observer = new MutationObserver(injectIntoSettingsSidebar);
    observer.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('keydown', onKeyDown, true);
  }

  function stop() {
    closeModal();
    if (observer) { observer.disconnect(); observer = null; }
    if (fabEl) { fabEl.remove(); fabEl = null; }
    if (styleEl) { styleEl.remove(); styleEl = null; }
    document.querySelectorAll('[data-wd-settings-btn]').forEach(function (el) { el.remove(); });
    window.removeEventListener('keydown', onKeyDown, true);
  }

  window.__wdModSettings = { running: true, start: start, stop: stop, open: openModal, openOwner: openOwnerPanel };

  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start, { once: true });
})();
