import type { TextureInput } from './materials';

export type ThemePreset = 'light' | 'dark' | 'sepia' | 'high-contrast' | 'system';
export type LightingPreset = 'studio' | 'warm' | 'dramatic' | 'flat';

export interface PaivaBookThemeTokens {
  brandPrimary: string;
  brandOnPrimary: string;
  brandSecondary: string;
  bgStage: string;
  surface: string;
  surfaceGlass: string;
  hoverBg: string;
  text: string;
  textMuted: string;
  border: string;
  radius: string;
  fontFamily: string;
  shadow: string;
  zIndex: number | string;
}

export type StageBackdropOptions =
  | { type: 'transparent' }
  | { type: 'solid'; color: string }
  | { type: 'gradient'; css: string }
  | { type: 'desk'; surface: 'wood' | 'slate' | 'linen' | 'custom'; texture?: TextureInput; tint?: string }
  | { type: 'envMap'; url: string; backgroundBlurriness?: number };

export interface CustomLightingRig {
  ambientColor?: string;
  ambientIntensity?: number;
  keyLightColor?: string;
  keyLightIntensity?: number;
  keyLightPosition?: [number, number, number];
  fillLightColor?: string;
  fillLightIntensity?: number;
  rimLightColor?: string;
  rimLightIntensity?: number;
  castShadows?: boolean;
  shadowSoftness?: number;
}

export interface PaivaBookTheme {
  preset?: ThemePreset;
  tokens?: Partial<PaivaBookThemeTokens>;
  backdrop?: StageBackdropOptions;
  lighting?: LightingPreset | CustomLightingRig;
}

export interface ResolvedPaivaBookTheme {
  preset: Exclude<ThemePreset, 'system'>;
  tokens: PaivaBookThemeTokens;
  backdrop: StageBackdropOptions;
  lighting: Required<CustomLightingRig>;
}
