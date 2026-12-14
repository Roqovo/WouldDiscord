# Would Discord — Разделение задач (Antigravity + Claude)

> **База:** Desktop Discord (Windows Electron) + **Vencord** (`userplugins/` + CSS-темы) + **No-VPN Launcher**.  
> **Источник фишек:** [MargyT](https://git.narez.xyz/narezany/MargyT) (только клиентские фишки; **админ-панель и серверная часть полностью исключены**).

---

## Кто за что отвечает

### Зона ответственности Antigravity (Сеть без VPN + Инфраструктура)
1. **Работа Discord в России без VPN (`src/launcher/`, `src/network/`, `scripts/`)**:
   - Автоматический Windows-лаунчер `Would Discord` с поиском `Discord / PTB / Canary`.
   - Поддержка **Zapret (`winws.exe`)** — обход DPI для чата (TCP/TLS) **и голосовых каналов (UDP/QUIC)** только по списку доменов Discord (`src/network/discord-domains.txt`).
   - Поддержка **ByeDPI (`ciadpi.exe`)** — локальный SOCKS5-прокси + запуск Discord с `--proxy-server` и DoH (`dns.google` / `cloudflare-dns.com`).
   - Поддержка кастомного локального прокси.
2. **Сборка и линковка с Vencord**: скрипты установки плагинов и тем в Discord Desktop.

### Зона ответственности Claude (Все фишки из MargyT)
Опирается на общие типы и пресеты в `src/shared/types.ts` и `src/shared/presets.ts`:
1. **`src/plugins/regionSpoofer/`** — подмена локали (`X-Discord-Locale`), таймзоны (`Intl`), RTC-региона и локальных клиентских экспериментов (`COUNTRY_PRESETS`, `EXPERIMENT_PRESETS`).
2. **`src/plugins/profileStyle/`** — кастомные бейджи с попапом (`DEFAULT_BADGES`), рамки и формы аватаров, шрифты и градиенты ников (`NICK_FONT_CSS`), дата регистрации из Snowflake ID.
3. **`src/plugins/textAnimations/`** — плавный курсор, частицы при печати, эффекты скролла.
4. **`src/themes/`** — `core.css` (акцент + сила фона + AMOLED), `material3.css`, `liquidGlass.css`, `fluent.css`, `viceCity.css`.

---

## План на 2 недели

- **Неделя 1:**
  - `[Antigravity]` Сетевой слой без VPN (лаунчер + `zapret`/`byedpi` + список доменов + DoH) + скрипт интеграции с Vencord.
  - `[Claude]` Плагины `regionSpoofer` и `profileStyle`.
- **Неделя 2:**
  - `[Claude]` `textAnimations` + темы (`core.css`, `material3.css`, `liquidGlass.css`, `fluent.css`, `viceCity.css`).
  - `[Вместе]` Тестирование на живом Discord в РФ без VPN, фикс багов, финальный установщик.
