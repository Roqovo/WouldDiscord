export type SupportedLanguage = "en" | "ru" | "uk";

export interface CountryPreset {
    iso: string;
    name: string;
    locale: string;
    timezone: string;
    rtcRegion: string;
}

export interface ExperimentOverride {
    id: string;
    label: string;
    description: string;
    enabledByDefault: boolean;
    bucket: number;
}

export interface RegionSpoofConfig {
    enabled: boolean;
    countryIso: string;
    spoofLocale: boolean;
    spoofTimezone: boolean;
    spoofRtcRegion: boolean;
    experiments: Record<string, boolean>;
}

export interface CustomBadge {
    id: string;
    users: string[];
    colour: string;
    title: string;
    text: string;
    text_ru?: string;
    text_uk?: string;
    button?: string;
    button_ru?: string;
    button_uk?: string;
    iconSvg?: string;
}

export type AvatarFrameId =
    | "none"
    | "angel_glow"
    | "neon_ring"
    | "liquid_glass"
    | "vice_gradient";

export type AvatarShapeId = "circle" | "squircle" | "rounded_square" | "hexagon";

export type NickFontId =
    | "default"
    | "mono"
    | "poster"
    | "lilita"
    | "minecraft"
    | "lobster"
    | "russo"
    | "handwritten";

export interface NickStyleConfig {
    font: NickFontId;
    gradientEnabled: boolean;
    gradientFrom: string;
    gradientTo: string;
}

export interface ProfileCustomizationConfig {
    showCustomBadges: boolean;
    showRegistrationDate: boolean;
    showCountryFlag: boolean;
    avatarFrame: AvatarFrameId;
    avatarShape: AvatarShapeId;
    nickStyle: NickStyleConfig;
    customBannerUrl: string;
}

export type ThemePresetId =
    | "default"
    | "material3"
    | "liquid_glass"
    | "fluent"
    | "vice_city"
    | "amoled";

export interface ThemeConfig {
    enabled: boolean;
    preset: ThemePresetId;
    accentColor: string;
    backgroundColor: string;
    backgroundStrength: number; // 0..100
    amoledBlack: boolean;
    roundedFont: boolean;
    reduceMotion: boolean;
}

export interface TextAnimationConfig {
    enabled: boolean;
    typingParticles: boolean;
    smoothCaret: boolean;
    scrollEffects: boolean;
}
