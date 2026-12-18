export type BindingPreset = 'hardcover' | 'softcover';
export type CoverFinishPreset = 'matte' | 'glossy' | 'linen' | 'leather' | 'custom';
export type PaperFinishPreset = 'matte' | 'satin' | 'glossy' | 'uncoated' | 'custom';
export type PageEdgeStyle = 'natural' | 'sprayed' | 'gilded';
export type EndpaperPattern = 'solid' | 'marbled' | 'linen' | 'dots' | 'grid' | 'image';

export type TextureInput = string | HTMLCanvasElement | HTMLImageElement | ImageBitmap;

export interface CoverMaterialOptions {
  finish?: CoverFinishPreset;
  color?: string;
  frontTexture?: TextureInput;
  backTexture?: TextureInput;
  roughness?: number;
  metalness?: number;
  roughnessMap?: TextureInput;
  normalMap?: TextureInput;
  normalScale?: number;
  metalnessMap?: TextureInput;
  /** Grayscale mask for metallic foil-stamped logos/titles on the cover */
  foilMaskMap?: TextureInput;
  foilColor?: string;
}

export interface SpineOptions {
  color?: string;
  texture?: TextureInput;
  foilMaskMap?: TextureInput;
  foilColor?: string;
  /** Rounded hardcover spine vs flat square spine (default true for hardcover) */
  rounded?: boolean;
  /** Multiplier on calculated block thickness for spine width (default 1.06) */
  widthScale?: number;
}

export interface EndpaperConfig {
  pattern?: EndpaperPattern;
  color?: string;
  accentColor?: string;
  image?: TextureInput;
  repeat?: [number, number];
}

export interface PaperMaterialOptions {
  finish?: PaperFinishPreset;
  /** Subtle warm/cool paper stock tint (default '#fcfaf5') */
  tint?: string;
  roughness?: number;
  /** Procedural paper fiber grain strength [0..1] (default 0.15) */
  grainIntensity?: number;
  /** Center-gutter ambient occlusion darkening [0..1] (default 0.35) */
  gutterAOIntensity?: number;
}

export interface PageEdgeOptions {
  style?: PageEdgeStyle;
  /** Custom hex for sprayed edges or metallic foil color for gilded edges */
  color?: string;
  metalness?: number;
  roughness?: number;
  /** Horizontal sheet-layer striation contrast [0..1] (default 0.45) */
  striationIntensity?: number;
}

export interface RibbonBookmarkOptions {
  enabled: boolean;
  color?: string;
  /** Relative to page width (default 0.045) */
  width?: number;
  /** Relative to page height (default 1.08, peeks below bottom edge) */
  length?: number;
  texture?: TextureInput;
}

export interface BookMaterialOptions {
  binding?: BindingPreset;
  /** Physical stack thickness cap in world units (page width = 1.0; default 0.14) */
  maxThickness?: number;
  minThickness?: number;
  /** Board overhang past interior pages (default 0.032 hardcover, 0.002 softcover) */
  boardOverhang?: number;
  boardThickness?: number;
  /** Subtle cover bend resistance [0 = rigid board .. 1 = flexible magazine] */
  boardFlexibility?: number;
  cover?: CoverMaterialOptions;
  spine?: SpineOptions;
  endpapers?: {
    front?: EndpaperConfig;
    back?: EndpaperConfig;
  };
  paper?: PaperMaterialOptions;
  pageEdges?: PageEdgeOptions;
  ribbonBookmark?: RibbonBookmarkOptions;
}
