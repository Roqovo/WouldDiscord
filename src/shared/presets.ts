import { CountryPreset, CustomBadge, ExperimentOverride, ThemePresetId } from "./types";

/**
 * Region presets adapted from MargyT's country list for Discord client spoofing
 * (locale headers, Intl timezone/locale, and preferred voice/RTC region).
 */
export const COUNTRY_PRESETS: CountryPreset[] = [
    { iso: "nl", name: "Netherlands", locale: "nl-NL", timezone: "Europe/Amsterdam", rtcRegion: "rotterdam" },
    { iso: "us", name: "United States", locale: "en-US", timezone: "America/New_York", rtcRegion: "us-east" },
    { iso: "gb", name: "United Kingdom", locale: "en-GB", timezone: "Europe/London", rtcRegion: "london" },
    { iso: "de", name: "Germany", locale: "de-DE", timezone: "Europe/Berlin", rtcRegion: "frankfurt" },
    { iso: "fr", name: "France", locale: "fr-FR", timezone: "Europe/Paris", rtcRegion: "frankfurt" },
    { iso: "es", name: "Spain", locale: "es-ES", timezone: "Europe/Madrid", rtcRegion: "madrid" },
    { iso: "it", name: "Italy", locale: "it-IT", timezone: "Europe/Rome", rtcRegion: "milan" },
    { iso: "se", name: "Sweden", locale: "sv-SE", timezone: "Europe/Stockholm", rtcRegion: "stockholm" },
    { iso: "pl", name: "Poland", locale: "pl-PL", timezone: "Europe/Warsaw", rtcRegion: "warsaw" },
    { iso: "ua", name: "Ukraine", locale: "uk-UA", timezone: "Europe/Kyiv", rtcRegion: "warsaw" },
    { iso: "kz", name: "Kazakhstan", locale: "kk-KZ", timezone: "Asia/Almaty", rtcRegion: "singapore" },
    { iso: "ru", name: "Russia", locale: "ru-RU", timezone: "Europe/Moscow", rtcRegion: "stockholm" },
    { iso: "tr", name: "Turkey", locale: "tr-TR", timezone: "Europe/Istanbul", rtcRegion: "frankfurt" },
    { iso: "br", name: "Brazil", locale: "pt-BR", timezone: "America/Sao_Paulo", rtcRegion: "brazil" },
    { iso: "mx", name: "Mexico", locale: "es-MX", timezone: "America/Mexico_City", rtcRegion: "us-south" },
    { iso: "ca", name: "Canada", locale: "en-CA", timezone: "America/Toronto", rtcRegion: "us-east" },
    { iso: "au", name: "Australia", locale: "en-AU", timezone: "Australia/Sydney", rtcRegion: "sydney" },
    { iso: "jp", name: "Japan", locale: "ja-JP", timezone: "Asia/Tokyo", rtcRegion: "japan" },
    { iso: "kr", name: "South Korea", locale: "ko-KR", timezone: "Asia/Seoul", rtcRegion: "japan" },
    { iso: "in", name: "India", locale: "en-IN", timezone: "Asia/Kolkata", rtcRegion: "india" },
    { iso: "id", name: "Indonesia", locale: "id-ID", timezone: "Asia/Jakarta", rtcRegion: "singapore" },
    { iso: "vn", name: "Vietnam", locale: "vi-VN", timezone: "Asia/Ho_Chi_Minh", rtcRegion: "singapore" },
    { iso: "th", name: "Thailand", locale: "th-TH", timezone: "Asia/Bangkok", rtcRegion: "singapore" },
    { iso: "ph", name: "Philippines", locale: "en-PH", timezone: "Asia/Manila", rtcRegion: "hongkong" }
];

export const EXPERIMENT_PRESETS: ExperimentOverride[] = [
    {
        id: "client_staff_devtools",
        label: "Client Experiments & DevTools",
        description: "Unlocks Discord's built-in client experiment selector (local only).",
        enabledByDefault: false,
        bucket: 1
    },
    {
        id: "new_profile_layout",
        label: "Enhanced Profile Layout",
        description: "Enables expanded profile cards, banners, and registration info.",
        enabledByDefault: true,
        bucket: 1
    },
    {
        id: "disable_telemetry_gates",
        label: "Suppress Client Telemetry",
        description: "Blocks optional client analytics/crash-gate experiments.",
        enabledByDefault: true,
        bucket: 0
    }
];

export const DEFAULT_BADGES: CustomBadge[] = [
    {
        id: "owner",
        users: [],
        colour: "8DD1B0",
        title: "Would Discord",
        text: "Creator of Would Discord",
        text_ru: "Создатель Would Discord",
        text_uk: "Творець Would Discord",
        button: "Got it",
        button_ru: "Понятно",
        button_uk: "Зрозуміло"
    },
    {
        id: "supporter",
        users: [],
        colour: "FF6FA5",
        title: "Would Discord",
        text: "Supported the making of Would Discord",
        text_ru: "Поддержал разработку Would Discord",
        text_uk: "Підтримав розробку Would Discord",
        button: "Got it",
        button_ru: "Понятно",
        button_uk: "Зрозуміло"
    }
];

export const THEME_PRESETS: Record<
    ThemePresetId,
    { label: string; accent: string; background: string; strength: number; amoled: boolean }
> = {
    default: { label: "Discord Default", accent: "#5865F2", background: "#313338", strength: 0, amoled: false },
    material3: { label: "Material 3 Expressive", accent: "#8DD1B0", background: "#141816", strength: 35, amoled: false },
    liquid_glass: { label: "Liquid Glass", accent: "#64B5F6", background: "#0F141A", strength: 45, amoled: false },
    fluent: { label: "Windows 11 Fluent", accent: "#60CDFF", background: "#202020", strength: 25, amoled: false },
    vice_city: { label: "Vice City", accent: "#FF6FA5", background: "#1A0F1F", strength: 55, amoled: false },
    amoled: { label: "AMOLED Pure Black", accent: "#8DD1B0", background: "#000000", strength: 100, amoled: true }
};

export const NICK_FONT_CSS: Record<string, { label: string; fontFamily: string }> = {
    default: { label: "Default", fontFamily: "inherit" },
    mono: { label: "Mono", fontFamily: "'JetBrains Mono', 'Fira Code', monospace" },
    poster: { label: "Poster", fontFamily: "'Impact', 'Anton', sans-serif" },
    lilita: { label: "Lilita", fontFamily: "'Lilita One', cursive" },
    minecraft: { label: "Minecraft", fontFamily: "'Press Start 2P', monospace" },
    lobster: { label: "Lobster", fontFamily: "'Lobster', cursive" },
    russo: { label: "Russo One", fontFamily: "'Russo One', sans-serif" },
    handwritten: { label: "Handwritten", fontFamily: "'Caveat', cursive" }
};
