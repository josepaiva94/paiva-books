import type { PaivaBookTheme, PaivaBookThemeTokens, ResolvedPaivaBookTheme } from '../types/theme';
import { THEME_TOKEN_CSS_VARS, resolveTheme } from './themeDefaults';

export class ThemeManager {
  private readonly container: HTMLElement;
  private readonly onSystemThemeChange?: (resolved: ResolvedPaivaBookTheme) => void;
  private readonly appliedCssVars = new Set<string>();

  private rawTheme: PaivaBookTheme | undefined;
  private resolvedTheme: ResolvedPaivaBookTheme;
  private mediaQuery: MediaQueryList | null = null;
  private disposed = false;

  private readonly handleSystemChange = () => {
    if (this.disposed || this.rawTheme?.preset !== 'system') return;
    this.resolvedTheme = resolveTheme(this.rawTheme, this.detectPrefersDark());
    this.applyToDom(this.resolvedTheme, this.rawTheme?.tokens);
    this.onSystemThemeChange?.(this.resolvedTheme);
  };

  constructor(
    container: HTMLElement,
    initialTheme?: PaivaBookTheme,
    onSystemThemeChange?: (resolved: ResolvedPaivaBookTheme) => void,
  ) {
    this.container = container;
    this.onSystemThemeChange = onSystemThemeChange;
    this.rawTheme = initialTheme;
    this.resolvedTheme = resolveTheme(initialTheme, this.detectPrefersDark());
    this.syncSystemListener();
    this.applyToDom(this.resolvedTheme, initialTheme?.tokens);
  }

  private detectPrefersDark(): boolean {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }

  private syncSystemListener(): void {
    const needsListener = this.rawTheme?.preset === 'system';
    if (!needsListener) {
      if (this.mediaQuery) {
        this.mediaQuery.removeEventListener('change', this.handleSystemChange);
        this.mediaQuery = null;
      }
      return;
    }

    if (!this.mediaQuery && typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      this.mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
      this.mediaQuery.addEventListener('change', this.handleSystemChange);
    }
  }

  apply(theme?: PaivaBookTheme): ResolvedPaivaBookTheme {
    if (this.disposed) return this.resolvedTheme;
    this.rawTheme = theme;
    this.resolvedTheme = resolveTheme(theme, this.detectPrefersDark());
    this.syncSystemListener();
    this.applyToDom(this.resolvedTheme, theme?.tokens);
    return this.resolvedTheme;
  }

  getResolvedTheme(): ResolvedPaivaBookTheme {
    return this.resolvedTheme;
  }

  private applyToDom(
    resolved: ResolvedPaivaBookTheme,
    customTokens?: Partial<PaivaBookThemeTokens>,
  ): void {
    this.container.setAttribute('data-pb-root', '');
    this.container.setAttribute('data-pb-theme', resolved.preset);

    for (const cssVar of this.appliedCssVars) {
      this.container.style.removeProperty(cssVar);
    }
    this.appliedCssVars.clear();

    if (customTokens) {
      for (const key of Object.keys(customTokens) as Array<keyof PaivaBookThemeTokens>) {
        const value = customTokens[key];
        if (value === undefined) continue;
        const cssVar = THEME_TOKEN_CSS_VARS[key];
        this.container.style.setProperty(cssVar, String(value));
        this.appliedCssVars.add(cssVar);
      }
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.mediaQuery) {
      this.mediaQuery.removeEventListener('change', this.handleSystemChange);
      this.mediaQuery = null;
    }
    for (const cssVar of this.appliedCssVars) {
      this.container.style.removeProperty(cssVar);
    }
    this.appliedCssVars.clear();
  }
}
