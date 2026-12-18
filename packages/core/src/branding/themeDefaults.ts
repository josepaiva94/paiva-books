import type {
  CustomLightingRig,
  LightingPreset,
  PaivaBookTheme,
  PaivaBookThemeTokens,
  ResolvedPaivaBookTheme,
  StageBackdropOptions,
  ThemePreset,
} from '../types/theme';

export const THEME_TOKEN_CSS_VARS: Record<keyof PaivaBookThemeTokens, string> = {
  brandPrimary: '--pb-brand-primary',
  brandOnPrimary: '--pb-brand-on-primary',
  brandSecondary: '--pb-brand-secondary',
  bgStage: '--pb-bg-stage',
  surface: '--pb-surface',
  surfaceGlass: '--pb-surface-glass',
  hoverBg: '--pb-hover-bg',
  text: '--pb-text',
  textMuted: '--pb-text-muted',
  border: '--pb-border',
  radius: '--pb-radius',
  fontFamily: '--pb-font-family',
  shadow: '--pb-shadow',
  zIndex: '--pb-z-index',
};

export const THEME_PRESETS: Record<Exclude<ThemePreset, 'system'>, PaivaBookThemeTokens> = {
  light: {
    brandPrimary: '#2563eb',
    brandOnPrimary: '#ffffff',
    brandSecondary: '#0f172a',
    bgStage: '#f1f5f9',
    surface: '#ffffff',
    surfaceGlass: 'rgba(255, 255, 255, 0.86)',
    hoverBg: 'rgba(15, 23, 42, 0.08)',
    text: '#0f172a',
    textMuted: '#475569',
    border: 'rgba(15, 23, 42, 0.12)',
    radius: '10px',
    fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    shadow: '0 12px 32px rgba(15, 23, 42, 0.12)',
    zIndex: 20,
  },
  dark: {
    brandPrimary: '#60a5fa',
    brandOnPrimary: '#0b1120',
    brandSecondary: '#e2e8f0',
    bgStage: '#0b1120',
    surface: '#111827',
    surfaceGlass: 'rgba(17, 24, 39, 0.86)',
    hoverBg: 'rgba(248, 250, 252, 0.12)',
    text: '#f8fafc',
    textMuted: '#94a3b8',
    border: 'rgba(248, 250, 252, 0.14)',
    radius: '10px',
    fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    shadow: '0 14px 36px rgba(0, 0, 0, 0.45)',
    zIndex: 20,
  },
  sepia: {
    brandPrimary: '#9a3412',
    brandOnPrimary: '#fffaf5',
    brandSecondary: '#431407',
    bgStage: '#ede4d3',
    surface: '#f7f1e5',
    surfaceGlass: 'rgba(247, 241, 229, 0.88)',
    hoverBg: 'rgba(67, 20, 7, 0.1)',
    text: '#292018',
    textMuted: '#6b5a4a',
    border: 'rgba(67, 20, 7, 0.15)',
    radius: '10px',
    fontFamily: 'Georgia, "Times New Roman", serif',
    shadow: '0 12px 30px rgba(41, 32, 24, 0.14)',
    zIndex: 20,
  },
  'high-contrast': {
    brandPrimary: '#ffff00',
    brandOnPrimary: '#000000',
    brandSecondary: '#00ffff',
    bgStage: '#000000',
    surface: '#000000',
    surfaceGlass: 'rgba(0, 0, 0, 0.96)',
    hoverBg: 'rgba(255, 255, 0, 0.24)',
    text: '#ffffff',
    textMuted: '#e5e5e5',
    border: '#ffffff',
    radius: '4px',
    fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    shadow: '0 0 0 2px #ffffff',
    zIndex: 20,
  },
};

export const LIGHTING_PRESETS: Record<LightingPreset, Required<CustomLightingRig>> = {
  studio: {
    ambientColor: '#ffffff',
    ambientIntensity: 1.55,
    keyLightColor: '#ffffff',
    keyLightIntensity: 0.85,
    keyLightPosition: [1.1, 5.8, 2.0],
    fillLightColor: '#ffffff',
    fillLightIntensity: 0.52,
    rimLightColor: '#ffffff',
    rimLightIntensity: 0.22,
    castShadows: true,
    shadowSoftness: 0.65,
  },
  warm: {
    ambientColor: '#fffaf2',
    ambientIntensity: 1.55,
    keyLightColor: '#fff6e8',
    keyLightIntensity: 0.86,
    keyLightPosition: [1.1, 5.8, 2.0],
    fillLightColor: '#fff7eb',
    fillLightIntensity: 0.52,
    rimLightColor: '#fffaf2',
    rimLightIntensity: 0.2,
    castShadows: true,
    shadowSoftness: 0.75,
  },
  dramatic: {
    ambientColor: '#f8fafc',
    ambientIntensity: 1.38,
    keyLightColor: '#ffffff',
    keyLightIntensity: 1.02,
    keyLightPosition: [1.3, 5.5, 2.0],
    fillLightColor: '#f8fafc',
    fillLightIntensity: 0.58,
    rimLightColor: '#f8fafc',
    rimLightIntensity: 0.24,
    castShadows: true,
    shadowSoftness: 0.45,
  },
  flat: {
    ambientColor: '#ffffff',
    ambientIntensity: 2.35,
    keyLightColor: '#ffffff',
    keyLightIntensity: 0.45,
    keyLightPosition: [0, 5.5, 1.5],
    fillLightColor: '#ffffff',
    fillLightIntensity: 0.24,
    rimLightColor: '#ffffff',
    rimLightIntensity: 0.1,
    castShadows: false,
    shadowSoftness: 0.5,
  },
};

function stripUndefined<T extends object>(obj: Partial<T> | undefined): Partial<T> {
  if (!obj) return {};
  const result: Partial<T> = {};
  for (const key of Object.keys(obj) as Array<keyof T>) {
    const value = obj[key];
    if (value !== undefined) {
      result[key] = value;
    }
  }
  return result;
}

export function resolveTheme(
  theme?: PaivaBookTheme,
  prefersDark = false,
): ResolvedPaivaBookTheme {
  const requestedPreset = theme?.preset ?? 'light';
  const resolvedPreset: Exclude<ThemePreset, 'system'> =
    requestedPreset === 'system' ? (prefersDark ? 'dark' : 'light') : requestedPreset;

  const tokens: PaivaBookThemeTokens = {
    ...THEME_PRESETS[resolvedPreset],
    ...stripUndefined(theme?.tokens),
  };

  const backdrop: StageBackdropOptions = theme?.backdrop ?? { type: 'transparent' };

  const lightingInput = theme?.lighting ?? 'studio';
  const lighting: Required<CustomLightingRig> =
    typeof lightingInput === 'string'
      ? { ...LIGHTING_PRESETS[lightingInput] }
      : { ...LIGHTING_PRESETS.studio, ...stripUndefined(lightingInput) };

  return {
    preset: resolvedPreset,
    tokens,
    backdrop,
    lighting,
  };
}
