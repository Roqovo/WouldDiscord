/* Would Discord — mobileLayout
   Мобильный режим для Android WebView (активен только при data-wd-platform="android"):
   1) Синхронизация со встроенным MobileWebSidebarStore Discord (.is-mobile) + свайп-шторка для не-is-mobile
   2) Нижняя мобильная панель навигации («Чаты» / «Друзья» / «Настройки»), скрывается при открытии клавиатуры
   3) Убирает десктопные блоки («Активные контакты», баннеры скачивания ПК, лишние иконки в компоузере) */

(function () {
  'use strict';

  var isAndroid = document.documentElement.dataset.wdPlatform === 'android'
    || (window.WouldDiscord && window.WouldDiscord.platform === 'android');
  if (!isAndroid) return;

  if (window.__wdMobileLayout && window.__wdMobileLayout.running) {
    window.__wdMobileLayout.stop();
  }

  document.documentElement.dataset.wdPlatform = 'android';

  var styleEl = null;
  var backdropEl = null;
  var tabbarEl = null;
  var closeChipEl = null;
  var observer = null;
  var scheduled = false;
  var touchStartX = null;
  var touchStartY = null;
  var baseScreenH = window.innerHeight || 800;

  var CSS = [
    'html[data-wd-platform="android"],html[data-wd-platform="android"] body{max-width:100vw!important;overflow-x:hidden!important;-webkit-tap-highlight-color:transparent}',
    'html[data-wd-platform="android"] ::-webkit-scrollbar{width:0!important;height:0!important;display:none!important}',

    /* Основной макет: одна колонка на всю ширину экрана */
    'html[data-wd-platform="android"] [class*="base_"]:has([class*="page_"]){grid-template-columns:1fr!important;grid-template-areas:"titleBar" "notice" "page"!important;--custom-app-top-bar-height:0px!important;height:calc(100dvh - var(--wd-mob-tabbar-h,0px))!important}',
    'html[data-wd-platform="android"] [class*="base_"]:has([class*="page_"]) > [class*="bar_"]{display:none!important}',
    'html[data-wd-platform="android"] [class*="page_"]{grid-column:1 / -1!important;width:100vw!important;max-width:100vw!important;min-width:0!important;border-inline-start:none!important}',

    /* Шторка в режиме .is-mobile (Discord сам монтирует sidebar при открытии) */
    'html[data-wd-platform="android"].is-mobile [class*="sidebar_"]:has([class*="guilds_"]){position:fixed!important;top:0!important;bottom:var(--wd-mob-tabbar-h,0px)!important;left:0!important;z-index:950!important;display:flex!important;flex-direction:row!important;width:min(90vw,350px)!important;max-width:100vw!important;height:calc(100dvh - var(--wd-mob-tabbar-h,0px))!important;background:var(--background-base-lowest,#141218)!important;box-shadow:8px 0 32px rgba(0,0,0,.65)!important;transform:translateX(0)!important;transition:transform .2s cubic-bezier(.2,0,0,1)!important}',
    'html[data-wd-platform="android"].is-mobile[data-wd-drawer-closed="1"] [class*="sidebar_"]:has([class*="guilds_"]){transform:translateX(-106%)!important;pointer-events:none!important}',

    /* Шторка в fallback-режиме (если .is-mobile не выставлен сайтом) */
    'html[data-wd-platform="android"]:not(.is-mobile) [class*="sidebar_"]:has([class*="guilds_"]){position:fixed!important;top:0!important;bottom:var(--wd-mob-tabbar-h,0px)!important;left:0!important;z-index:950!important;display:flex!important;flex-direction:row!important;width:min(90vw,350px)!important;max-width:100vw!important;height:calc(100dvh - var(--wd-mob-tabbar-h,0px))!important;background:var(--background-base-lowest,#141218)!important;box-shadow:8px 0 32px rgba(0,0,0,.65)!important;transform:translateX(-106%)!important;transition:transform .2s cubic-bezier(.2,0,0,1)!important}',
    'html[data-wd-platform="android"]:not(.is-mobile)[data-wd-drawer="open"] [class*="sidebar_"]:has([class*="guilds_"]){transform:translateX(0)!important}',

    /* Внутренности шторки */
    'html[data-wd-platform="android"] [class*="sidebar_"]:has([class*="guilds_"]) > [class*="guilds_"]{width:68px!important;min-width:68px!important;flex:0 0 68px!important;height:100%!important}',
    'html[data-wd-platform="android"] [class*="sidebar_"]:has([class*="guilds_"]) > [class*="sidebarList_"]{flex:1 1 auto!important;width:auto!important;min-width:0!important;height:100%!important;padding-bottom:74px!important}',
    'html[data-wd-platform="android"] [class*="sidebar_"]:has([class*="guilds_"]) > [class*="sidebarList_"] > *{display:flex!important}',
    'html[data-wd-platform="android"] [class*="sidebarResizeHandle_"]{display:none!important}',
    'html[data-wd-platform="android"] [class*="sidebar_"]:has([class*="guilds_"]) [class*="panels_"]{width:calc(100% - 12px)!important;left:6px!important;bottom:6px!important;z-index:960!important}',
    'html[data-wd-platform="android"] [class*="channel_"] [class*="link_"],html[data-wd-platform="android"] [class*="peopleListItem_"]{min-height:44px!important}',

    /* Подложка и кнопка закрытия шторки */
    '.wd-mob-backdrop{position:fixed;inset:0;bottom:var(--wd-mob-tabbar-h,0px);z-index:940;background:rgba(0,0,0,.55);opacity:0;pointer-events:none;transition:opacity .2s ease}',
    'html[data-wd-platform="android"][data-wd-sidebar-visible="1"] .wd-mob-backdrop{opacity:1;pointer-events:auto}',
    '.wd-mob-close-drawer{position:fixed;top:10px;right:10px;z-index:955;height:36px;padding:0 12px;border-radius:999px;border:1px solid rgba(255,255,255,.18);background:rgba(20,24,22,.92);color:#eef3f0;font-size:13px;font-weight:600;display:none;align-items:center;gap:6px;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.45)}',
    'html[data-wd-platform="android"][data-wd-sidebar-visible="1"] .wd-mob-close-drawer{display:inline-flex}',

    /* Улучшение встроенного гамбургера Discord и запасная кнопка */
    'html[data-wd-platform="android"] [class*="hamburger_"]{display:inline-flex!important;align-items:center!important;justify-content:center!important;min-width:36px!important;min-height:36px!important;margin-inline:0 6px!important}',
    'html[data-wd-platform="android"] [class*="btnHamburger_"]{transform:scale(.46)!important;margin:0 -8px!important}',
    '.wd-mob-menu-btn{all:unset;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;width:36px;height:34px;border-radius:10px;cursor:pointer;color:var(--interactive-normal,#dbdee1);background:rgba(255,255,255,.07);font-size:17px;line-height:1;flex:0 0 auto;margin-inline:0 8px}',
    '.wd-mob-menu-btn:active{background:rgba(141,209,176,.22);color:#fff}',

    /* Нижняя мобильная панель навигации */
    '.wd-mob-tabbar{position:fixed;left:0;right:0;bottom:0;height:52px;z-index:938;display:none;align-items:stretch;background:var(--background-base-lowest,#141218);border-top:1px solid rgba(255,255,255,.09);padding-bottom:env(safe-area-inset-bottom,0px);box-sizing:border-box}',
    'html[data-wd-platform="android"][data-wd-mob-bar="1"] .wd-mob-tabbar{display:flex}',
    '.wd-mob-tab-btn{all:unset;box-sizing:border-box;flex:1 1 0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;font-size:11px;font-weight:600;color:var(--text-muted,#949ba4);cursor:pointer;font-family:var(--font-primary,sans-serif)}',
    '.wd-mob-tab-btn .wd-tab-ico{font-size:17px;line-height:1}',
    '.wd-mob-tab-btn.wd-active,.wd-mob-tab-btn:active{color:#8dd1b0}',

    /* Чистый мобильный вид: убираем десктопный мусор */
    'html[data-wd-platform="android"] [class*="nowPlayingColumn_"]{display:none!important}',
    'html[data-wd-platform="android"] [class*="notice_"]:has(a[href*="/download"]){display:none!important}',
    'html[data-wd-platform="android"] [class*="tabBar_"]{overflow-x:auto!important;flex-wrap:nowrap!important}',
    'html[data-wd-platform="android"] [class*="upperContainer_"]{min-width:0!important;padding-inline:6px!important}',
    'html[data-wd-platform="android"] [class*="upperContainer_"] [class*="title_"]{flex:1 1 auto!important;min-width:40px!important}',
    'html[data-wd-platform="android"] [class*="upperContainer_"] [class*="toolbar_"]{flex:0 1 auto!important;gap:2px!important}',
    'html[data-wd-platform="android"] [class*="upperContainer_"] [class*="search_"]{max-width:86px!important}',
    'html[data-wd-platform="android"] [class*="upperContainer_"] a[href*="support.discord.com"]{display:none!important}',
    'html[data-wd-platform="android"] [class*="channelTextArea_"] [class*="buttons_"] button[aria-label*="подар" i],html[data-wd-platform="android"] [class*="channelTextArea_"] [class*="buttons_"] button[aria-label*="Gift" i],html[data-wd-platform="android"] [class*="channelTextArea_"] [class*="buttons_"] button[aria-label*="App" i],html[data-wd-platform="android"] [class*="channelTextArea_"] [class*="buttons_"] button[aria-label*="Прилож" i]{display:none!important}',
    'html[data-wd-platform="android"] [class*="membersWrap_"],html[data-wd-platform="android"] [class*="profilePanel_"]{position:fixed!important;top:48px!important;bottom:var(--wd-mob-tabbar-h,0px)!important;right:0!important;z-index:930!important;width:min(84vw,290px)!important;min-width:0!important;background:var(--background-secondary,#1d1b20)!important;box-shadow:-6px 0 24px rgba(0,0,0,.6)!important}',

    /* Настройки Discord и модалки */
    'html[data-wd-platform="android"] [role="dialog"]:has([data-settings-sidebar-item]){width:100vw!important;max-width:100vw!important;height:100dvh!important;max-height:100dvh!important;border-radius:0!important;margin:0!important;z-index:10020!important}',
    'html[data-wd-platform="android"] [data-wd-mob-settings-split="1"]{display:flex!important;flex-direction:column!important;width:100%!important;height:100%!important;max-width:100vw!important}',
    'html[data-wd-platform="android"] [data-wd-mob-settings-side="1"]{width:100%!important;min-width:0!important;max-width:100%!important;flex:0 0 auto!important;max-height:30dvh!important;overflow-y:auto!important;border-inline-end:none!important;border-bottom:1px solid rgba(255,255,255,.1)!important}',
    'html[data-wd-platform="android"] [data-wd-mob-settings-panel="1"]{width:100%!important;min-width:0!important;max-width:100%!important;flex:1 1 auto!important;min-height:0!important}',
    'html[data-wd-platform="android"] [class*="standardSidebarView_"]{flex-direction:column!important}',
    'html[data-wd-platform="android"] [class*="standardSidebarView_"] [class*="sidebarRegion_"]{flex:0 0 auto!important;max-width:100vw!important;max-height:36dvh!important;overflow-y:auto!important;justify-content:flex-start!important;border-bottom:1px solid rgba(255,255,255,.08)}',
    'html[data-wd-platform="android"] [class*="standardSidebarView_"] [class*="sidebar_"]{width:100%!important;padding:10px!important}',
    'html[data-wd-platform="android"] [class*="standardSidebarView_"] [class*="contentRegion_"]{flex:1 1 auto!important;width:100%!important;min-width:0!important}',
    'html[data-wd-platform="android"] [class*="standardSidebarView_"] [class*="contentColumn_"]{max-width:100%!important;min-width:0!important;padding:14px 12px 36px!important}',
    'html[data-wd-platform="android"] [role="dialog"],html[data-wd-platform="android"] [class*="modal_"],html[data-wd-platform="android"] [class*="userPopout"],html[data-wd-platform="android"] [class*="popout_"]{max-width:calc(100vw - 16px)!important}',

    /* Экран входа */
    'html[data-wd-platform="android"] [class*="authBox_"],html[data-wd-platform="android"] [class*="wrapper_"][class*="auth"]{max-width:calc(100vw - 16px)!important;width:100%!important;box-sizing:border-box!important}'
  ].join('\n');

  function isDiscordMobileMode() {
    return document.documentElement.classList.contains('is-mobile');
  }

  function findSidebarEl() {
    return document.querySelector('[class*="sidebar_"]:has([class*="guilds_"])');
  }

  function isSidebarVisible() {
    var sb = findSidebarEl();
    if (!sb) return false;
    if (isDiscordMobileMode()) {
      return document.documentElement.dataset.wdDrawerClosed !== '1';
    }
    return document.documentElement.dataset.wdDrawer === 'open';
  }

  function syncSidebarAttrs() {
    var visible = isSidebarVisible();
    if (visible) document.documentElement.dataset.wdSidebarVisible = '1';
    else delete document.documentElement.dataset.wdSidebarVisible;

    if (tabbarEl) {
      var chatBtn = tabbarEl.querySelector('[data-mob-tab="chats"]');
      var friendsBtn = tabbarEl.querySelector('[data-mob-tab="friends"]');
      var isFriends = location.pathname === '/channels/@me';
      if (chatBtn) chatBtn.classList.toggle('wd-active', visible);
      if (friendsBtn) friendsBtn.classList.toggle('wd-active', !visible && isFriends);
    }
  }

  function openDrawer() {
    delete document.documentElement.dataset.wdDrawerClosed;
    var sb = findSidebarEl();
    if (isDiscordMobileMode()) {
      if (!sb) {
        var nativeBurger = document.querySelector('[class*="hamburger_"] button, button[class*="hamburger_"], [class*="hamburger_"]');
        if (nativeBurger) nativeBurger.click();
      }
    } else {
      document.documentElement.dataset.wdDrawer = 'open';
    }
    setTimeout(syncSidebarAttrs, 20);
  }

  function closeDrawer() {
    if (isDiscordMobileMode()) {
      if (findSidebarEl()) {
        document.documentElement.dataset.wdDrawerClosed = '1';
      }
    } else {
      delete document.documentElement.dataset.wdDrawer;
    }
    syncSidebarAttrs();
  }

  function toggleDrawer(e) {
    if (e) { e.preventDefault(); e.stopPropagation(); }
    if (isSidebarVisible()) closeDrawer();
    else openDrawer();
  }

  function isKeyboardOpen() {
    var active = document.activeElement;
    if (active && (active.tagName === 'TEXTAREA' || active.tagName === 'INPUT' || active.getAttribute('role') === 'textbox' || active.isContentEditable)) {
      return true;
    }
    if (window.visualViewport && window.visualViewport.height < baseScreenH - 140) {
      return true;
    }
    return false;
  }

  function updateBottomBarVisibility() {
    var hasPage = Boolean(document.querySelector('[class*="base_"]:has([class*="page_"])'));
    var hasSettings = Boolean(document.querySelector('[data-settings-sidebar-item], [class*="standardSidebarView_"]'));
    var showBar = hasPage && !hasSettings && !isKeyboardOpen();
    if (showBar) {
      document.documentElement.dataset.wdMobBar = '1';
      document.documentElement.style.setProperty('--wd-mob-tabbar-h', '52px');
    } else {
      delete document.documentElement.dataset.wdMobBar;
      document.documentElement.style.setProperty('--wd-mob-tabbar-h', '0px');
    }
  }

  function navigateToFriends() {
    closeDrawer();
    var homeLink = document.querySelector('a[href="/channels/@me"], [data-list-item-id="guildsnav___home"]');
    if (homeLink) {
      homeLink.click();
      return;
    }
    try {
      window.history.pushState({}, '', '/channels/@me');
      window.dispatchEvent(new PopStateEvent('popstate'));
    } catch (e) {}
  }

  function openDiscordSettings() {
    var findGear = function () {
      return document.querySelector('[class*="panels_"] button[aria-label*="Настройк" i], [class*="panels_"] button[aria-label*="Settings" i], [class*="panels_"] [role="button"][aria-label*="Settings" i]');
    };
    var gear = findGear();
    if (gear) {
      closeDrawer();
      gear.click();
      return;
    }
    // В .is-mobile панели лежат внутри сайдбара — открываем его, ждём монтирования кнопки и переходим в настройки
    openDrawer();
    var tries = 0;
    var poll = setInterval(function () {
      tries++;
      var g = findGear();
      if (g) {
        clearInterval(poll);
        closeDrawer();
        g.click();
      } else if (tries >= 12) {
        clearInterval(poll);
        closeDrawer();
        if (window.__wdModSettings && typeof window.__wdModSettings.open === 'function') {
          window.__wdModSettings.open();
        }
      }
    }, 50);
  }

  function injectButtons() {
    // Очищаем wdDrawerClosed, если Discord сам размонтировал сайдбар
    if (!findSidebarEl()) {
      delete document.documentElement.dataset.wdDrawerClosed;
    }

    var headers = document.querySelectorAll('[class*="upperContainer_"]');
    headers.forEach(function (hdr) {
      var nativeBurger = hdr.querySelector('[class*="hamburger_"]');
      if (nativeBurger) {
        if (!nativeBurger.dataset.wdMobHook) {
          nativeBurger.dataset.wdMobHook = '1';
          nativeBurger.addEventListener('click', function () {
            delete document.documentElement.dataset.wdDrawerClosed;
            setTimeout(syncSidebarAttrs, 30);
          }, true);
        }
        return;
      }
      if (!hdr.querySelector('.wd-mob-menu-btn')) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'wd-mob-menu-btn';
        btn.setAttribute('aria-label', 'Каналы и серверы');
        btn.textContent = '☰';
        btn.addEventListener('click', toggleDrawer);
        hdr.insertBefore(btn, hdr.firstChild);
      }
    });

    // Размечаем сплит-контейнер актуальной модалки настроек Discord 2026 для вертикального адаптива
    var sideItem = document.querySelector('[data-settings-sidebar-item]');
    var anchorItem = document.querySelector('[data-nav-anchor-key]');
    if (sideItem && isSidebarVisible()) {
      closeDrawer();
    }
    if (sideItem && anchorItem) {
      var sideAncestors = [];
      for (var s = sideItem.parentElement; s && s !== document.body; s = s.parentElement) sideAncestors.push(s);
      for (var a = anchorItem.parentElement; a && a !== document.body; a = a.parentElement) {
        if (sideAncestors.indexOf(a) !== -1) {
          var sideBranch = sideItem;
          while (sideBranch && sideBranch.parentElement !== a) sideBranch = sideBranch.parentElement;
          var panelBranch = anchorItem;
          while (panelBranch && panelBranch.parentElement !== a) panelBranch = panelBranch.parentElement;
          if (sideBranch && panelBranch && sideBranch !== panelBranch) {
            a.setAttribute('data-wd-mob-settings-split', '1');
            sideBranch.setAttribute('data-wd-mob-settings-side', '1');
            panelBranch.setAttribute('data-wd-mob-settings-panel', '1');
          }
          break;
        }
      }
    }

    updateBottomBarVisibility();
    syncSidebarAttrs();
  }

  function schedule() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(function () {
      scheduled = false;
      injectButtons();
    });
  }

  function onDocumentClick(e) {
    if (!isSidebarVisible()) return;
    var t = e.target;
    if (!t || typeof t.closest !== 'function') return;
    if (t.closest('[class*="sidebarList_"]')) {
      var navItem = t.closest('a[href*="/channels/"], [data-list-item-id*="channels"], [class*="channel_"], [class*="link_"]');
      if (navItem && !t.closest('[class*="mainContent_"] [class*="collapse"]')) {
        setTimeout(function () {
          delete document.documentElement.dataset.wdDrawerClosed;
          closeDrawer();
        }, 80);
      }
    }
  }

  function onTouchStart(e) {
    if (!e.touches || e.touches.length !== 1) return;
    touchStartX = e.touches[0].clientX;
    touchStartY = e.touches[0].clientY;
  }

  function onTouchEnd(e) {
    if (touchStartX == null || !e.changedTouches || !e.changedTouches.length) return;
    var dx = e.changedTouches[0].clientX - touchStartX;
    var dy = e.changedTouches[0].clientY - touchStartY;
    var startX = touchStartX;
    touchStartX = null;
    touchStartY = null;

    if (Math.abs(dy) > 55) return;
    if (!isSidebarVisible() && startX <= 42 && dx > 55) {
      openDrawer();
    } else if (isSidebarVisible() && dx < -55) {
      closeDrawer();
    }
  }

  function buildTabBar() {
    var bar = document.createElement('nav');
    bar.className = 'wd-mob-tabbar';
    bar.setAttribute('aria-label', 'Мобильная навигация');

    var items = [
      { id: 'chats', ico: '💬', label: 'Серверы', fn: toggleDrawer },
      { id: 'friends', ico: '👥', label: 'Друзья', fn: navigateToFriends },
      { id: 'settings', ico: '⚙', label: 'Настройки', fn: openDiscordSettings }
    ];
    items.forEach(function (it) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'wd-mob-tab-btn';
      b.setAttribute('data-mob-tab', it.id);
      b.innerHTML = '<span class="wd-tab-ico">' + it.ico + '</span><span>' + it.label + '</span>';
      b.addEventListener('click', it.fn);
      bar.appendChild(b);
    });
    return bar;
  }

  var focusOutTimer = null;
  function onFocusOut() {
    if (focusOutTimer) clearTimeout(focusOutTimer);
    focusOutTimer = setTimeout(function () {
      focusOutTimer = null;
      updateBottomBarVisibility();
    }, 120);
  }

  function start() {
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'wd-mobile-layout-css';
      styleEl.textContent = CSS;
      (document.head || document.documentElement).appendChild(styleEl);
    }
    if (!backdropEl && document.body) {
      backdropEl = document.createElement('div');
      backdropEl.className = 'wd-mob-backdrop';
      backdropEl.addEventListener('click', closeDrawer);
      document.body.appendChild(backdropEl);
    }
    if (!closeChipEl && document.body) {
      closeChipEl = document.createElement('button');
      closeChipEl.type = 'button';
      closeChipEl.className = 'wd-mob-close-drawer';
      closeChipEl.textContent = 'Чат →';
      closeChipEl.addEventListener('click', closeDrawer);
      document.body.appendChild(closeChipEl);
    }
    if (!tabbarEl && document.body) {
      tabbarEl = buildTabBar();
      document.body.appendChild(tabbarEl);
    }
    injectButtons();
    if (!observer && document.body) {
      observer = new MutationObserver(schedule);
      observer.observe(document.body, { childList: true, subtree: true });
    }
    document.addEventListener('click', onDocumentClick, true);
    document.addEventListener('touchstart', onTouchStart, { passive: true });
    document.addEventListener('touchend', onTouchEnd, { passive: true });
    document.addEventListener('focusin', updateBottomBarVisibility, true);
    document.addEventListener('focusout', onFocusOut, true);
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', updateBottomBarVisibility);
    }
  }

  function stop() {
    if (focusOutTimer) { clearTimeout(focusOutTimer); focusOutTimer = null; }
    delete document.documentElement.dataset.wdDrawer;
    delete document.documentElement.dataset.wdDrawerClosed;
    delete document.documentElement.dataset.wdSidebarVisible;
    delete document.documentElement.dataset.wdMobBar;
    document.documentElement.style.removeProperty('--wd-mob-tabbar-h');
    if (observer) { observer.disconnect(); observer = null; }
    if (backdropEl) { backdropEl.remove(); backdropEl = null; }
    if (closeChipEl) { closeChipEl.remove(); closeChipEl = null; }
    if (tabbarEl) { tabbarEl.remove(); tabbarEl = null; }
    if (styleEl) { styleEl.remove(); styleEl = null; }
    document.querySelectorAll('.wd-mob-menu-btn').forEach(function (el) { el.remove(); });
    document.removeEventListener('click', onDocumentClick, true);
    document.removeEventListener('touchstart', onTouchStart);
    document.removeEventListener('touchend', onTouchEnd);
    document.removeEventListener('focusin', updateBottomBarVisibility, true);
    document.removeEventListener('focusout', onFocusOut, true);
    if (window.visualViewport) {
      window.visualViewport.removeEventListener('resize', updateBottomBarVisibility);
    }
  }

  window.__wdMobileLayout = { running: true, start: start, stop: stop, openDrawer: openDrawer, closeDrawer: closeDrawer };

  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start, { once: true });
})();
