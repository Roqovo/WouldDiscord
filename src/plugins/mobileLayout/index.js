/* Would Discord — mobileLayout
   Мобильный адаптив для Android WebView (активен только при data-wd-platform="android"):
   1) Одноколоночный полноэкранный чат вместо сжатого 3-колоночного ПК-интерфейса
   2) Выдвижная шторка серверов, каналов и личных сообщений (свайп от левого края или кнопка ☰)
   3) Адаптация настроек, списков участников, попапов и панели Would Mod под узкий экран */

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
  var fallbackBtn = null;
  var observer = null;
  var scheduled = false;
  var touchStartX = null;
  var touchStartY = null;

  var CSS = [
    'html[data-wd-platform="android"],html[data-wd-platform="android"] body{max-width:100vw!important;overflow-x:hidden!important;-webkit-tap-highlight-color:transparent}',
    'html[data-wd-platform="android"] ::-webkit-scrollbar{width:0!important;height:0!important;display:none!important}',

    /* Основной макет Discord: одна колонка во всю ширину экрана */
    'html[data-wd-platform="android"] [class*="base_"]{grid-template-columns:1fr!important;grid-template-areas:"titleBar" "notice" "page"!important;--custom-app-top-bar-height:0px!important}',
    'html[data-wd-platform="android"] [class*="base_"] [class*="page_"]{grid-column:1 / -1!important;width:100vw!important;max-width:100vw!important;min-width:0!important;border-inline-start:none!important}',
    'html[data-wd-platform="android"] [class*="base_"] [class*="bar_"]{display:none!important}',

    /* Навигация серверов и каналов — выдвижная шторка слева */
    'html[data-wd-platform="android"] [class*="sidebar_"]:has([class*="guilds_"]){position:fixed!important;top:0!important;bottom:0!important;left:0!important;z-index:950!important;display:flex!important;flex-direction:row!important;width:min(88vw,340px)!important;max-width:88vw!important;height:100dvh!important;background:var(--background-base-lowest,#141218)!important;box-shadow:8px 0 30px rgba(0,0,0,.65)!important;transform:translateX(-106%)!important;transition:transform .22s cubic-bezier(.2,0,0,1)!important;visibility:visible!important}',
    'html[data-wd-platform="android"][data-wd-drawer="open"] [class*="sidebar_"]:has([class*="guilds_"]){transform:translateX(0)!important}',
    'html[data-wd-platform="android"] [class*="sidebar_"]:has([class*="guilds_"]) > [class*="guilds_"]{width:68px!important;min-width:68px!important;flex:0 0 68px!important;height:100%!important}',
    'html[data-wd-platform="android"] [class*="sidebar_"]:has([class*="guilds_"]) > [class*="sidebarList_"]{flex:1 1 auto!important;width:auto!important;min-width:0!important;height:100%!important;padding-bottom:74px!important}',
    'html[data-wd-platform="android"] [class*="sidebar_"]:has([class*="guilds_"]) > [class*="sidebarList_"] > *{display:flex!important}',
    'html[data-wd-platform="android"] [class*="sidebarResizeHandle_"]{display:none!important}',
    'html[data-wd-platform="android"] [class*="sidebar_"]:has([class*="guilds_"]) [class*="panels_"]{width:calc(100% - 12px)!important;left:6px!important;bottom:6px!important;z-index:960!important}',

    /* Подложка при открытой шторке */
    '.wd-mob-backdrop{position:fixed;inset:0;z-index:940;background:rgba(0,0,0,.55);opacity:0;pointer-events:none;transition:opacity .2s ease}',
    'html[data-wd-platform="android"][data-wd-drawer="open"] .wd-mob-backdrop{opacity:1;pointer-events:auto}',

    /* Кнопки управления в шапке и запасная кнопка */
    '.wd-mob-menu-btn,.wd-mob-mod-btn{all:unset;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;width:36px;height:34px;border-radius:10px;cursor:pointer;color:var(--interactive-normal,#dbdee1);background:rgba(255,255,255,.07);font-size:17px;line-height:1;flex:0 0 auto;margin-inline:2px 6px}',
    '.wd-mob-menu-btn:active,.wd-mob-mod-btn:active{background:rgba(141,209,176,.22);color:#fff}',
    '.wd-mob-mod-btn{width:auto;padding:0 9px;font-size:13px;gap:4px;margin-inline:4px 0}',
    '.wd-mob-fallback{position:fixed;top:10px;left:10px;z-index:935;height:34px;padding:0 12px;border-radius:999px;border:1px solid rgba(255,255,255,.16);background:rgba(20,24,22,.9);color:#eef3f0;font-size:14px;font-weight:600;display:none;align-items:center;gap:6px;cursor:pointer;backdrop-filter:blur(8px)}',
    'html[data-wd-platform="android"][data-wd-mob-app="1"]:not([data-wd-mob-toolbar="1"]) .wd-mob-fallback{display:flex}',

    /* Верхняя панель чата и списки справа */
    'html[data-wd-platform="android"] [class*="upperContainer_"]{min-width:0!important;padding-inline:6px!important}',
    'html[data-wd-platform="android"] [class*="upperContainer_"] [class*="title_"]{flex:1 1 auto!important;min-width:40px!important}',
    'html[data-wd-platform="android"] [class*="upperContainer_"] [class*="toolbar_"]{flex:0 1 auto!important;gap:2px!important}',
    'html[data-wd-platform="android"] [class*="upperContainer_"] [class*="search_"]{max-width:92px!important}',
    'html[data-wd-platform="android"] [class*="upperContainer_"] a[href*="support.discord.com"]{display:none!important}',
    'html[data-wd-platform="android"] [class*="membersWrap_"],html[data-wd-platform="android"] [class*="profilePanel_"]{position:fixed!important;top:48px!important;bottom:0!important;right:0!important;z-index:930!important;width:min(84vw,290px)!important;min-width:0!important;background:var(--background-secondary,#1d1b20)!important;box-shadow:-6px 0 24px rgba(0,0,0,.6)!important}',

    /* Настройки Discord и модальные окна на телефоне */
    'html[data-wd-platform="android"] [role="dialog"]:has([data-settings-sidebar-item]){width:100vw!important;max-width:100vw!important;height:100dvh!important;max-height:100dvh!important;border-radius:0!important;margin:0!important}',
    'html[data-wd-platform="android"] [data-wd-mob-settings-split="1"]{display:flex!important;flex-direction:column!important;width:100%!important;height:100%!important;max-width:100vw!important}',
    'html[data-wd-platform="android"] [data-wd-mob-settings-side="1"]{width:100%!important;min-width:0!important;max-width:100%!important;flex:0 0 auto!important;max-height:30dvh!important;overflow-y:auto!important;border-inline-end:none!important;border-bottom:1px solid rgba(255,255,255,.1)!important}',
    'html[data-wd-platform="android"] [data-wd-mob-settings-panel="1"]{width:100%!important;min-width:0!important;max-width:100%!important;flex:1 1 auto!important;min-height:0!important}',
    'html[data-wd-platform="android"] [class*="standardSidebarView_"]{flex-direction:column!important}',
    'html[data-wd-platform="android"] [class*="standardSidebarView_"] [class*="sidebarRegion_"]{flex:0 0 auto!important;max-width:100vw!important;max-height:36dvh!important;overflow-y:auto!important;justify-content:flex-start!important;border-bottom:1px solid rgba(255,255,255,.08)}',
    'html[data-wd-platform="android"] [class*="standardSidebarView_"] [class*="sidebar_"]{width:100%!important;padding:10px!important}',
    'html[data-wd-platform="android"] [class*="standardSidebarView_"] [class*="contentRegion_"]{flex:1 1 auto!important;width:100%!important;min-width:0!important}',
    'html[data-wd-platform="android"] [class*="standardSidebarView_"] [class*="contentColumn_"]{max-width:100%!important;min-width:0!important;padding:14px 12px 36px!important}',
    'html[data-wd-platform="android"] [role="dialog"],html[data-wd-platform="android"] [class*="modal_"],html[data-wd-platform="android"] [class*="userPopout"],html[data-wd-platform="android"] [class*="popout_"]{max-width:calc(100vw - 16px)!important}',

    /* Экран входа: помещается по ширине без горизонтального скролла */
    'html[data-wd-platform="android"] [class*="authBox_"],html[data-wd-platform="android"] [class*="wrapper_"][class*="auth"]{max-width:calc(100vw - 16px)!important;width:100%!important;box-sizing:border-box!important}'
  ].join('\n');

  function isDrawerOpen() {
    return document.documentElement.dataset.wdDrawer === 'open';
  }

  function setDrawerOpen(open) {
    if (open) document.documentElement.dataset.wdDrawer = 'open';
    else delete document.documentElement.dataset.wdDrawer;
  }

  function toggleDrawer(e) {
    if (e) { e.preventDefault(); e.stopPropagation(); }
    setDrawerOpen(!isDrawerOpen());
  }

  function openModMenu(e) {
    if (e) { e.preventDefault(); e.stopPropagation(); }
    setDrawerOpen(false);
    if (window.__wdModSettings && typeof window.__wdModSettings.open === 'function') {
      window.__wdModSettings.open();
    }
  }

  function injectButtons() {
    var hasAppShell = Boolean(document.querySelector('[class*="base_"] [class*="sidebar_"]'));
    if (hasAppShell) document.documentElement.dataset.wdMobApp = '1';
    else delete document.documentElement.dataset.wdMobApp;

    var hasHeaderBtn = false;
    var headers = document.querySelectorAll('[class*="upperContainer_"]');
    headers.forEach(function (hdr) {
      if (!hdr.querySelector('.wd-mob-menu-btn')) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'wd-mob-menu-btn';
        btn.setAttribute('aria-label', 'Каналы и серверы');
        btn.textContent = '☰';
        btn.addEventListener('click', toggleDrawer);
        hdr.insertBefore(btn, hdr.firstChild);
      }
      hasHeaderBtn = true;

      var toolbar = hdr.querySelector('[class*="toolbar_"]');
      if (toolbar && !toolbar.querySelector('.wd-mob-mod-btn')) {
        var modBtn = document.createElement('button');
        modBtn.type = 'button';
        modBtn.className = 'wd-mob-mod-btn';
        modBtn.setAttribute('aria-label', 'Настройки Would Discord');
        modBtn.textContent = '⚙';
        modBtn.addEventListener('click', openModMenu);
        toolbar.insertBefore(modBtn, toolbar.firstChild);
      }
    });

    if (hasHeaderBtn) document.documentElement.dataset.wdMobToolbar = '1';
    else delete document.documentElement.dataset.wdMobToolbar;

    // Размечаем сплит-контейнер актуальной модалки настроек Discord 2026 для вертикального адаптива
    var sideItem = document.querySelector('[data-settings-sidebar-item]');
    var anchorItem = document.querySelector('[data-nav-anchor-key]');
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
    if (!isDrawerOpen()) return;
    var t = e.target;
    if (!t || typeof t.closest !== 'function') return;
    if (t.closest('[class*="sidebarList_"]')) {
      var navItem = t.closest('a[href*="/channels/"], [data-list-item-id*="channels"], [class*="channel_"], [class*="link_"]');
      if (navItem && !t.closest('[class*="mainContent_"] [class*="collapse"]')) {
        setTimeout(function () { setDrawerOpen(false); }, 70);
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
    if (!isDrawerOpen() && startX <= 38 && dx > 55) {
      setDrawerOpen(true);
    } else if (isDrawerOpen() && dx < -55) {
      setDrawerOpen(false);
    }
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
      backdropEl.addEventListener('click', function () { setDrawerOpen(false); });
      document.body.appendChild(backdropEl);
    }
    if (!fallbackBtn && document.body) {
      fallbackBtn = document.createElement('button');
      fallbackBtn.type = 'button';
      fallbackBtn.className = 'wd-mob-fallback';
      fallbackBtn.textContent = '☰ Каналы';
      fallbackBtn.addEventListener('click', toggleDrawer);
      document.body.appendChild(fallbackBtn);
    }
    injectButtons();
    if (!observer && document.body) {
      observer = new MutationObserver(schedule);
      observer.observe(document.body, { childList: true, subtree: true });
    }
    document.addEventListener('click', onDocumentClick, true);
    document.addEventListener('touchstart', onTouchStart, { passive: true });
    document.addEventListener('touchend', onTouchEnd, { passive: true });
  }

  function stop() {
    setDrawerOpen(false);
    delete document.documentElement.dataset.wdMobToolbar;
    delete document.documentElement.dataset.wdMobApp;
    if (observer) { observer.disconnect(); observer = null; }
    if (backdropEl) { backdropEl.remove(); backdropEl = null; }
    if (fallbackBtn) { fallbackBtn.remove(); fallbackBtn = null; }
    if (styleEl) { styleEl.remove(); styleEl = null; }
    document.querySelectorAll('.wd-mob-menu-btn, .wd-mob-mod-btn').forEach(function (el) { el.remove(); });
    document.removeEventListener('click', onDocumentClick, true);
    document.removeEventListener('touchstart', onTouchStart);
    document.removeEventListener('touchend', onTouchEnd);
  }

  window.__wdMobileLayout = { running: true, start: start, stop: stop, setDrawerOpen: setDrawerOpen };

  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start, { once: true });
})();
