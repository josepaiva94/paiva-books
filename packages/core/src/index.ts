export { PaivaBook } from './engine/PaivaBook';
export { BookStateModel, type BookStateConfig, type SpreadInfo, type SheetDistribution } from './engine/BookState';
export { EventBus } from './engine/EventBus';
export { PluginManager } from './engine/PluginManager';
export { TextureCache, type TextureCacheEntry, isAbortError } from './engine/TextureCache';
export { AudioController } from './audio/AudioController';
export { GestureController, type GestureControllerOptions } from './input/GestureController';
export { KeyboardA11y, type KeyboardA11yOptions } from './input/KeyboardA11y';
export { ThemeManager } from './branding/ThemeManager';
export { WatermarkCompositor, ensureWritableCanvas } from './branding/WatermarkCompositor';
export { ContentGuard } from './branding/ContentGuard';
export {
  LIGHTING_PRESETS,
  THEME_PRESETS,
  THEME_TOKEN_CSS_VARS,
  resolveTheme,
} from './branding/themeDefaults';
export { DEFAULT_LOCALE, mergeLocale } from './branding/localeDefaults';
export {
  createPlaceholderSource,
  type PlaceholderSourceOptions,
} from './renderer/ProceduralMaps';
export type * from './types';
