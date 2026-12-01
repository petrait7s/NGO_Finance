import { createDarkTheme, createLightTheme, teamsHighContrastTheme, type BrandVariants, type Theme } from '@fluentui/react-components';

const hex = (h: string) => {
  const s = h.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16));
};
const toHex = (rgb: number[]) => '#' + rgb.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
const mix = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i] - v) * t);

/** Build a 16-step Fluent brand ramp from one accent colour (step 80 = accent). */
export function brandRamp(accent: string): BrandVariants {
  const c = hex(/^#[0-9a-f]{6}$/i.test(accent) ? accent : '#075B62');
  const ramp: Record<number, string> = {};
  const steps = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160];
  for (const s of steps) {
    if (s < 80) ramp[s] = toHex(mix([8, 8, 14], c, (s - 10) / 70 * 0.92 + 0.08));
    else if (s === 80) ramp[s] = toHex(c);
    else ramp[s] = toHex(mix(c, [255, 255, 255], ((s - 80) / 80) * 0.85));
  }
  return ramp as unknown as BrandVariants;
}

export type ThemeMode = 'light' | 'dark' | 'contrast' | 'system';
export const ACCENTS = [
  { name: 'Deep Teal Green', value: '#075B62' }, { name: 'Champagne Gold', value: '#A8843F' }, { name: 'Charcoal', value: '#3A3A3A' },
  { name: 'Ocean', value: '#0F6CBD' }, { name: 'Plum', value: '#8A2F8E' }, { name: 'Crimson', value: '#B4232A' },
];

export function buildTheme(mode: ThemeMode, accent: string): Theme {
  const prefersDark = typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  const m = mode === 'system' ? (prefersDark ? 'dark' : 'light') : mode;
  if (m === 'contrast') return teamsHighContrastTheme;
  const brand = brandRamp(accent);
  const font = '"Montserrat", "Tiro Bangla", "Segoe UI", system-ui, sans-serif';
  if (m === 'dark') {
    const t = createDarkTheme(brand);
    return { ...t, colorBrandForeground1: brand[110], colorBrandForeground2: brand[120], fontFamilyBase: font, colorNeutralBackground1: '#252525', colorNeutralBackground2: '#1f1f1f', colorNeutralBackground3: '#1a1a1a' };
  }
  const t = createLightTheme(brand);
  return { ...t, fontFamilyBase: font, colorNeutralBackground2: '#f7f7f8', colorNeutralBackground3: '#f1f2f4' };
}
