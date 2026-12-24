import { AccentOverrides, ThemeKind, ThemePalette } from '../types';

interface RawThemeDef {
  kind: ThemeKind;
  name: string;
  displayName: string;
  isLight: boolean;
  bg: [number, number, number];
  text: [number, number, number];
  accent: [number, number, number];
  muted: [number, number, number];
  highlight: [number, number, number];
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

export function hexToRgb(hex: string): [number, number, number] | null {
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

export function hexWithAlpha(hex: string, alpha: number): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return hex;
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
}

const RAW_THEMES: Record<ThemeKind, RawThemeDef> = {
  cream: {
    kind: 'cream',
    name: 'cream',
    displayName: 'Warm Cream',
    isLight: true,
    bg: [247, 243, 233],
    text: [44, 38, 33],
    accent: [168, 70, 22],
    muted: [118, 108, 96],
    highlight: [28, 102, 118],
  },
  latte: {
    kind: 'latte',
    name: 'latte',
    displayName: 'Catppuccin Latte',
    isLight: true,
    bg: [239, 241, 245],
    text: [76, 79, 105],
    accent: [136, 57, 239],
    muted: [112, 115, 134],
    highlight: [30, 102, 245],
  },
  white: {
    kind: 'white',
    name: 'white',
    displayName: 'Pure Light',
    isLight: true,
    bg: [250, 250, 252],
    text: [28, 31, 35],
    accent: [9, 105, 218],
    muted: [101, 109, 118],
    highlight: [110, 84, 148],
  },
  shell: {
    kind: 'shell',
    name: 'shell',
    displayName: 'Shell (#012b36)',
    isLight: false,
    bg: [0, 36, 44],
    text: [246, 242, 226],
    accent: [42, 192, 180],
    muted: [128, 154, 162],
    highlight: [45, 165, 245],
  },
  tokyonight: {
    kind: 'tokyonight',
    name: 'tokyonight',
    displayName: 'Tokyo Night',
    isLight: false,
    bg: [22, 23, 34],
    text: [212, 222, 255],
    accent: [122, 162, 247],
    muted: [138, 148, 188],
    highlight: [187, 154, 247],
  },
  dracula: {
    kind: 'dracula',
    name: 'dracula',
    displayName: 'Dracula',
    isLight: false,
    bg: [34, 36, 48],
    text: [248, 248, 242],
    accent: [255, 121, 198],
    muted: [155, 162, 200],
    highlight: [139, 233, 253],
  },
  catppuccin: {
    kind: 'catppuccin',
    name: 'catppuccin',
    displayName: 'Catppuccin',
    isLight: false,
    bg: [24, 24, 37],
    text: [215, 222, 248],
    accent: [203, 166, 247],
    muted: [152, 158, 188],
    highlight: [245, 194, 231],
  },
  nord: {
    kind: 'nord',
    name: 'nord',
    displayName: 'Nord Arctic',
    isLight: false,
    bg: [40, 46, 58],
    text: [240, 243, 248],
    accent: [136, 192, 208],
    muted: [155, 165, 190],
    highlight: [143, 188, 187],
  },
  rosepine: {
    kind: 'rosepine',
    name: 'rosepine',
    displayName: 'Rosé Pine',
    isLight: false,
    bg: [25, 23, 36],
    text: [235, 233, 250],
    accent: [235, 111, 146],
    muted: [155, 150, 180],
    highlight: [246, 193, 119],
  },
  cyberpunk: {
    kind: 'cyberpunk',
    name: 'cyberpunk',
    displayName: 'Cyberpunk',
    isLight: false,
    bg: [18, 13, 30],
    text: [180, 250, 255],
    accent: [255, 225, 53],
    muted: [165, 130, 195],
    highlight: [255, 42, 109],
  },
  green: {
    kind: 'green',
    name: 'green',
    displayName: 'Matrix Green',
    isLight: false,
    bg: [8, 18, 10],
    text: [200, 255, 215],
    accent: [51, 255, 102],
    muted: [115, 175, 135],
    highlight: [130, 255, 180],
  },
  amber: {
    kind: 'amber',
    name: 'amber',
    displayName: 'Amber CRT',
    isLight: false,
    bg: [18, 14, 8],
    text: [255, 235, 195],
    accent: [255, 175, 45],
    muted: [185, 145, 95],
    highlight: [255, 215, 105],
  },
  ice: {
    kind: 'ice',
    name: 'ice',
    displayName: 'Glacier Ice',
    isLight: false,
    bg: [10, 20, 32],
    text: [225, 248, 255],
    accent: [80, 210, 255],
    muted: [115, 175, 205],
    highlight: [160, 240, 255],
  },
  gruvbox: {
    kind: 'gruvbox',
    name: 'gruvbox',
    displayName: 'Gruvbox Dark',
    isLight: false,
    bg: [32, 32, 32],
    text: [240, 224, 185],
    accent: [254, 128, 25],
    muted: [175, 160, 140],
    highlight: [184, 187, 38],
  },
  everforest: {
    kind: 'everforest',
    name: 'everforest',
    displayName: 'Everforest',
    isLight: false,
    bg: [31, 38, 42],
    text: [218, 206, 180],
    accent: [167, 192, 128],
    muted: [155, 165, 152],
    highlight: [127, 187, 179],
  },
  monokai: {
    kind: 'monokai',
    name: 'monokai',
    displayName: 'Monokai Pro',
    isLight: false,
    bg: [36, 33, 37],
    text: [253, 253, 251],
    accent: [255, 216, 102],
    muted: [170, 165, 172],
    highlight: [255, 97, 136],
  },
  onedark: {
    kind: 'onedark',
    name: 'onedark',
    displayName: 'One Dark',
    isLight: false,
    bg: [33, 37, 43],
    text: [228, 231, 236],
    accent: [97, 175, 239],
    muted: [158, 166, 182],
    highlight: [198, 120, 221],
  },
  ayu: {
    kind: 'ayu',
    name: 'ayu',
    displayName: 'Ayu Dark',
    isLight: false,
    bg: [8, 12, 18],
    text: [205, 203, 196],
    accent: [255, 180, 84],
    muted: [125, 137, 155],
    highlight: [89, 194, 255],
  },
  kanagawa: {
    kind: 'kanagawa',
    name: 'kanagawa',
    displayName: 'Kanagawa',
    isLight: false,
    bg: [24, 24, 32],
    text: [228, 223, 196],
    accent: [126, 156, 216],
    muted: [156, 153, 140],
    highlight: [210, 126, 153],
  },
  midnight: {
    kind: 'midnight',
    name: 'midnight',
    displayName: 'Midnight Slate',
    isLight: false,
    bg: [11, 15, 25],
    text: [226, 232, 240],
    accent: [56, 189, 248],
    muted: [130, 146, 170],
    highlight: [52, 211, 153],
  },
  palenight: {
    kind: 'palenight',
    name: 'palenight',
    displayName: 'Palenight',
    isLight: false,
    bg: [41, 45, 62],
    text: [214, 222, 235],
    accent: [199, 146, 234],
    muted: [138, 147, 178],
    highlight: [130, 170, 255],
  },
  github_dark: {
    kind: 'github_dark',
    name: 'github_dark',
    displayName: 'GitHub Dark',
    isLight: false,
    bg: [13, 17, 23],
    text: [230, 237, 243],
    accent: [88, 166, 255],
    muted: [139, 148, 158],
    highlight: [63, 185, 80],
  },
  synthwave: {
    kind: 'synthwave',
    name: 'synthwave',
    displayName: 'Synthwave 84',
    isLight: false,
    bg: [36, 27, 47],
    text: [244, 238, 255],
    accent: [255, 126, 219],
    muted: [158, 143, 184],
    highlight: [54, 249, 246],
  },
};

export const CORE_THEME_KINDS: ThemeKind[] = [
  'ayu',
  'shell',
  'tokyonight',
  'dracula',
  'catppuccin',
  'nord',
  'rosepine',
  'cyberpunk',
  'green',
  'amber',
  'ice',
  'gruvbox',
  'everforest',
  'monokai',
  'onedark',
  'kanagawa',
  'cream',
  'latte',
  'white',
];

export const PACK_THEME_KINDS: ThemeKind[] = [
  'midnight',
  'palenight',
  'github_dark',
  'synthwave',
];

export const ALL_THEME_KINDS: ThemeKind[] = [...CORE_THEME_KINDS, ...PACK_THEME_KINDS];

export const PALETTE_SWATCHES: Array<{ hex: string; name: string }> = [
  { hex: '#2AA198', name: 'Solarized Cyan' },
  { hex: '#10B981', name: 'Emerald Green' },
  { hex: '#F59E0B', name: 'Warm Amber' },
  { hex: '#F97316', name: 'Sunset Coral' },
  { hex: '#F43F5E', name: 'Crimson Rose' },
  { hex: '#A855F7', name: 'Neon Violet' },
  { hex: '#38BDF8', name: 'Sky Blue' },
  { hex: '#3B82F6', name: 'Royal Blue' },
  { hex: '#FFFFFF', name: 'Pure White' },
  { hex: '#CBD5E1', name: 'Soft Silver' },
];

export function getThemePalette(kind: ThemeKind, overrides?: AccentOverrides): ThemePalette {
  const def = RAW_THEMES[kind] ?? RAW_THEMES.ayu;
  const [r, g, b] = def.bg;

  const surface = def.isLight
    ? rgbToHex(r - 7, g - 7, b - 9)
    : rgbToHex(r + 8, g + 9, b + 12);
  const border = def.isLight
    ? rgbToHex(r - 22, g - 22, b - 24)
    : rgbToHex(r + 20, g + 22, b + 28);
  const sidebarBg = def.isLight
    ? rgbToHex(r - 5, g - 5, b - 7)
    : rgbToHex(Math.max(0, r - 4), Math.max(0, g - 4), Math.max(0, b - 4));

  const baseAccent = rgbToHex(...def.accent);
  const baseText = rgbToHex(...def.text);
  const baseHighlight = rgbToHex(...def.highlight);

  return {
    kind: def.kind,
    name: def.name,
    displayName: def.displayName,
    isLight: def.isLight,
    bg: rgbToHex(...def.bg),
    text: overrides?.text || baseText,
    accent: overrides?.accent || baseAccent,
    muted: rgbToHex(...def.muted),
    highlight: overrides?.accent || baseHighlight,
    surface,
    border,
    sidebarBg,
  };
}

export function parseThemeKind(input: string): ThemeKind | null {
  const norm = input.toLowerCase().replace(/[-_\s]/g, '');
  const map: Record<string, ThemeKind> = {
    cream: 'cream',
    warmcream: 'cream',
    parchment: 'cream',
    latte: 'latte',
    catppuccinlatte: 'latte',
    white: 'white',
    light: 'white',
    purelight: 'white',
    shell: 'shell',
    terminal: 'shell',
    solarized: 'shell',
    green: 'green',
    matrix: 'green',
    amber: 'amber',
    tokyo: 'tokyonight',
    tokyonight: 'tokyonight',
    dracula: 'dracula',
    catppuccin: 'catppuccin',
    mocha: 'catppuccin',
    nord: 'nord',
    cyberpunk: 'cyberpunk',
    cyber: 'cyberpunk',
    rose: 'rosepine',
    rosepine: 'rosepine',
    ice: 'ice',
    gruvbox: 'gruvbox',
    gruv: 'gruvbox',
    everforest: 'everforest',
    forest: 'everforest',
    monokai: 'monokai',
    monokaipro: 'monokai',
    onedark: 'onedark',
    atom: 'onedark',
    ayu: 'ayu',
    ayudark: 'ayu',
    kanagawa: 'kanagawa',
    midnight: 'midnight',
    midnightslate: 'midnight',
    palenight: 'palenight',
    githubdark: 'github_dark',
    github: 'github_dark',
    synthwave: 'synthwave',
    synthwave84: 'synthwave',
  };
  return map[norm] ?? null;
}
