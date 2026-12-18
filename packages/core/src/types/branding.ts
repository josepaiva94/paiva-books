export type LogoPlacement =
  | 'toolbar-start'
  | 'toolbar-end'
  | 'corner-top-start'
  | 'corner-top-end'
  | 'corner-bottom-start'
  | 'corner-bottom-end'
  | 'none';

export interface BrandLogoOptions {
  src: string;
  /** Optional alternate logo for dark themes */
  darkSrc?: string;
  alt: string;
  href?: string;
  target?: '_blank' | '_self';
  placement?: LogoPlacement;
  height?: number | string;
}

export interface SplashScreenOptions {
  enabled?: boolean;
  logoSrc?: string;
  darkLogoSrc?: string;
  title?: string;
  subtitle?: string;
  showProgressBar?: boolean;
  showCoverSkeleton?: boolean;
  backgroundColor?: string;
  accentColor?: string;
}

export interface WatermarkOptions {
  enabled: boolean;
  type?: 'text' | 'svg' | 'image';
  /** Static text/SVG/URL, or per-page dynamic resolver (e.g. licensed user email + page #) */
  content: string | ((pageIndex: number) => string);
  /** [0..1], default 0.12 */
  opacity?: number;
  /** default -32 */
  rotationDeg?: number;
  /** default 1 */
  scale?: number;
  /** default true */
  tiled?: boolean;
  /** Normalized spacing [0..1] */
  tileGap?: number;
  color?: string;
  font?: string;
  /** Skip cover pages (default true) */
  excludeCovers?: boolean;
}

export interface ContentProtectionOptions {
  disableContextMenu?: boolean;
  disableSave?: boolean;
  disablePrint?: boolean;
  disableDownload?: boolean;
  disableTextSelection?: boolean;
}

export interface BookplateOptions {
  enabled: boolean;
  title?: string;
  subtitle?: string;
  publisher?: string;
  logoSrc?: string;
  placement?: 'inside-front' | 'inside-back' | 'overlay';
  /** Custom DOM/HTML string content rendered inside the bookplate card */
  customHtml?: string;
}

export interface PaivaBookBranding {
  /** Zero forced third-party watermarks or badges by default */
  title?: string;
  author?: string;
  logo?: BrandLogoOptions;
  splash?: SplashScreenOptions;
  watermark?: WatermarkOptions;
  protection?: ContentProtectionOptions;
  bookplate?: BookplateOptions;
}
