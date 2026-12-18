import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LOCALE,
  LIGHTING_PRESETS,
  THEME_PRESETS,
  THEME_TOKEN_CSS_VARS,
  mergeLocale,
  resolveTheme,
} from '../src/index';

describe('resolveTheme', () => {
  it('defaults to light preset, studio lighting, and transparent backdrop', () => {
    const resolved = resolveTheme();
    expect(resolved.preset).toBe('light');
    expect(resolved.tokens).toEqual(THEME_PRESETS.light);
    expect(resolved.lighting).toEqual(LIGHTING_PRESETS.studio);
    expect(resolved.backdrop).toEqual({ type: 'transparent' });
  });

  it('resolves dark, sepia, and high-contrast presets accurately', () => {
    expect(resolveTheme({ preset: 'dark' }).tokens).toEqual(THEME_PRESETS.dark);
    expect(resolveTheme({ preset: 'sepia' }).tokens).toEqual(THEME_PRESETS.sepia);
    expect(resolveTheme({ preset: 'high-contrast' }).tokens).toEqual(
      THEME_PRESETS['high-contrast'],
    );
  });

  it('resolves system preset using prefersDark flag', () => {
    const lightSystem = resolveTheme({ preset: 'system' }, false);
    expect(lightSystem.preset).toBe('light');
    expect(lightSystem.tokens).toEqual(THEME_PRESETS.light);

    const darkSystem = resolveTheme({ preset: 'system' }, true);
    expect(darkSystem.preset).toBe('dark');
    expect(darkSystem.tokens).toEqual(THEME_PRESETS.dark);
  });

  it('merges partial custom token overrides without losing preset defaults', () => {
    const resolved = resolveTheme({
      preset: 'dark',
      tokens: {
        brandPrimary: '#ec4899',
        radius: '16px',
        border: undefined,
      },
    });

    expect(resolved.preset).toBe('dark');
    expect(resolved.tokens.brandPrimary).toBe('#ec4899');
    expect(resolved.tokens.radius).toBe('16px');
    expect(resolved.tokens.border).toBe(THEME_PRESETS.dark.border);
    expect(resolved.tokens.bgStage).toBe(THEME_PRESETS.dark.bgStage);
  });

  it('supports named lighting presets and partial custom lighting rig overrides', () => {
    const dramatic = resolveTheme({ lighting: 'dramatic' });
    expect(dramatic.lighting).toEqual(LIGHTING_PRESETS.dramatic);

    const custom = resolveTheme({
      lighting: {
        keyLightIntensity: 2.1,
        castShadows: false,
        ambientColor: undefined,
      },
    });
    expect(custom.lighting.keyLightIntensity).toBe(2.1);
    expect(custom.lighting.castShadows).toBe(false);
    expect(custom.lighting.ambientColor).toBe(LIGHTING_PRESETS.studio.ambientColor);
    expect(custom.lighting.rimLightColor).toBe(LIGHTING_PRESETS.studio.rimLightColor);
  });

  it('maps every theme token key to a --pb-* CSS custom property', () => {
    const tokenKeys = Object.keys(THEME_PRESETS.light);
    expect(Object.keys(THEME_TOKEN_CSS_VARS).sort()).toEqual(tokenKeys.sort());
    for (const cssVar of Object.values(THEME_TOKEN_CSS_VARS)) {
      expect(cssVar.startsWith('--pb-')).toBe(true);
    }
  });

  it('defines brandOnPrimary and hoverBg on every preset and uses internal --_pb-* defaults in theme.css', async () => {
    for (const [name, preset] of Object.entries(THEME_PRESETS)) {
      expect(preset.brandOnPrimary.length, `${name}.brandOnPrimary`).toBeGreaterThan(0);
      expect(preset.hoverBg.length, `${name}.hoverBg`).toBeGreaterThan(0);
    }
    expect(THEME_PRESETS['high-contrast'].hoverBg).not.toBe('#ffffff');

    const fsModuleId = 'node:fs';
    const { existsSync, readFileSync } = (await import(/* @vite-ignore */ fsModuleId)) as {
      existsSync: (path: string) => boolean;
      readFileSync: (path: string, encoding: 'utf8') => string;
    };
    const cssPath = existsSync('src/ui/styles/theme.css')
      ? 'src/ui/styles/theme.css'
      : 'packages/core/src/ui/styles/theme.css';
    const css = readFileSync(cssPath, 'utf8');
    expect(css).toContain('--_pb-brand-primary:');
    expect(css).toContain('var(--pb-brand-primary, var(--_pb-brand-primary))');
    // Preset blocks must only assign --_pb-brand-primary, leaving --pb-brand-primary free to inherit outside forced-colors
    const beforeForcedColors = css.split('@media (forced-colors: active)')[0] ?? '';
    expect(beforeForcedColors).not.toMatch(/^\s*--pb-brand-primary:/m);
  });
});

describe('mergeLocale', () => {
  it('returns default English locale when no override is supplied', () => {
    const locale = mergeLocale();
    expect(locale.previousPage).toBe(DEFAULT_LOCALE.previousPage);
    expect(locale.pageCounter('1-2', 12)).toBe('1-2 / 12');
    expect(locale.pageAnnouncement([], 10)).toBe('Closed cover of 10 pages');
    expect(locale.pageAnnouncement([1], 10)).toBe('Page 1 of 10');
    expect(locale.pageAnnouncement([2, 3], 10)).toBe('Pages 2 to 3 of 10');
  });

  it('merges partial locale overrides while preserving untouched defaults', () => {
    const pt = mergeLocale({
      nextPage: 'Próxima página',
      previousPage: 'Página anterior',
      loading: undefined,
    });
    expect(pt.nextPage).toBe('Próxima página');
    expect(pt.previousPage).toBe('Página anterior');
    expect(pt.loading).toBe(DEFAULT_LOCALE.loading);
    expect(pt.zoomIn).toBe(DEFAULT_LOCALE.zoomIn);
  });
});
