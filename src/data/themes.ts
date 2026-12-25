import { AccentOverrides, ThemeKind, ThemePalette } from '../types';
import { getInstalledOpenVsxThemeById } from '../features/marketplace/openVsxThemes';

interface RawThemeDef {
  kind: ThemeKind;
  name: string;
  displayName: string;
  tagline: string;
  isLight: boolean;
  bg: [number, number, number];
  sidebar?: [number, number, number];
  surface?: [number, number, number];
  border?: [number, number, number];
  text: [number, number, number];
  accent: [number, number, number];
  muted: [number, number, number];
  highlight: [number, number, number];
  syntaxString?: [number, number, number];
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

/**
 * Hue-preserving luminance shift so warm themes stay warm and cool themes stay cool.
 */
function shiftTone(rgb: [number, number, number], delta: number): string {
  return rgbToHex(rgb[0] + delta, rgb[1] + delta, rgb[2] + delta);
}

const RAW_THEMES: Record<ThemeKind, RawThemeDef> = {
  cream: {
    kind: 'cream',
    name: 'cream',
    displayName: 'Warm Cream',
    tagline: 'Editorial parchment',
    isLight: true,
    bg: [248, 245, 238],
    sidebar: [241, 237, 228],
    surface: [236, 231, 221],
    border: [219, 212, 200],
    text: [40, 35, 30],
    accent: [176, 74, 28],
    muted: [116, 107, 96],
    highlight: [28, 108, 122],
    syntaxString: [62, 124, 68],
  },
  latte: {
    kind: 'latte',
    name: 'latte',
    displayName: 'Catppuccin Latte',
    tagline: 'Crisp studio daylight',
    isLight: true,
    bg: [239, 241, 245],
    sidebar: [230, 233, 239],
    surface: [223, 227, 235],
    border: [204, 208, 218],
    text: [76, 79, 105],
    accent: [136, 57, 239],
    muted: [108, 111, 133],
    highlight: [30, 102, 245],
    syntaxString: [64, 160, 43],
  },
  white: {
    kind: 'white',
    name: 'white',
    displayName: 'Pure Light',
    tagline: 'Minimal high-contrast light',
    isLight: true,
    bg: [252, 252, 254],
    sidebar: [245, 246, 249],
    surface: [240, 242, 246],
    border: [224, 227, 234],
    text: [24, 27, 33],
    accent: [15, 104, 212],
    muted: [98, 107, 120],
    highlight: [114, 78, 186],
    syntaxString: [26, 127, 74],
  },
  ayu: {
    kind: 'ayu',
    name: 'ayu',
    displayName: 'Ayu Obsidian',
    tagline: 'Deep graphite & warm gold',
    isLight: false,
    bg: [13, 16, 23],
    sidebar: [9, 12, 18],
    surface: [19, 23, 33],
    border: [34, 41, 56],
    text: [226, 224, 216],
    accent: [245, 178, 86],
    muted: [122, 134, 154],
    highlight: [102, 194, 245],
    syntaxString: [170, 217, 116],
  },
  github_dark: {
    kind: 'github_dark',
    name: 'github_dark',
    displayName: 'GitHub Carbon',
    tagline: 'Clean neutral dark slate',
    isLight: false,
    bg: [13, 17, 23],
    sidebar: [9, 12, 16],
    surface: [22, 27, 34],
    border: [40, 48, 59],
    text: [232, 238, 245],
    accent: [88, 166, 255],
    muted: [139, 148, 158],
    highlight: [121, 192, 255],
    syntaxString: [126, 231, 135],
  },
  tokyonight: {
    kind: 'tokyonight',
    name: 'tokyonight',
    displayName: 'Tokyo Night',
    tagline: 'Midnight indigo & cobalt',
    isLight: false,
    bg: [20, 22, 34],
    sidebar: [15, 17, 27],
    surface: [28, 31, 47],
    border: [44, 49, 72],
    text: [216, 224, 248],
    accent: [122, 162, 247],
    muted: [128, 139, 178],
    highlight: [187, 154, 247],
    syntaxString: [158, 206, 106],
  },
  catppuccin: {
    kind: 'catppuccin',
    name: 'catppuccin',
    displayName: 'Catppuccin Mocha',
    tagline: 'Velvet espresso & lavender',
    isLight: false,
    bg: [24, 24, 37],
    sidebar: [17, 17, 27],
    surface: [33, 33, 49],
    border: [51, 52, 74],
    text: [216, 222, 244],
    accent: [198, 160, 246],
    muted: [147, 153, 178],
    highlight: [137, 180, 250],
    syntaxString: [166, 227, 161],
  },
  onedark: {
    kind: 'onedark',
    name: 'onedark',
    displayName: 'One Dark Pro',
    tagline: 'Balanced charcoal & sky',
    isLight: false,
    bg: [26, 29, 36],
    sidebar: [20, 23, 29],
    surface: [34, 38, 47],
    border: [52, 58, 70],
    text: [222, 227, 235],
    accent: [97, 175, 239],
    muted: [136, 146, 163],
    highlight: [198, 120, 221],
    syntaxString: [152, 195, 121],
  },
  kanagawa: {
    kind: 'kanagawa',
    name: 'kanagawa',
    displayName: 'Kanagawa Dragon',
    tagline: 'Sumi ink & autumn slate',
    isLight: false,
    bg: [22, 22, 29],
    sidebar: [16, 16, 22],
    surface: [31, 31, 41],
    border: [49, 49, 64],
    text: [224, 219, 198],
    accent: [126, 156, 216],
    muted: [144, 141, 134],
    highlight: [210, 126, 153],
    syntaxString: [152, 187, 108],
  },
  rosepine: {
    kind: 'rosepine',
    name: 'rosepine',
    displayName: 'Rosé Pine',
    tagline: 'Plum night & muted rose',
    isLight: false,
    bg: [24, 22, 34],
    sidebar: [18, 16, 27],
    surface: [33, 30, 46],
    border: [52, 48, 71],
    text: [228, 226, 244],
    accent: [235, 111, 146],
    muted: [144, 140, 170],
    highlight: [246, 193, 119],
    syntaxString: [156, 207, 216],
  },
  dracula: {
    kind: 'dracula',
    name: 'dracula',
    displayName: 'Dracula Noir',
    tagline: 'Refined violet slate',
    isLight: false,
    bg: [26, 28, 38],
    sidebar: [20, 21, 30],
    surface: [35, 38, 51],
    border: [54, 58, 77],
    text: [238, 240, 246],
    accent: [189, 147, 249],
    muted: [138, 146, 178],
    highlight: [255, 121, 198],
    syntaxString: [80, 250, 123],
  },
  nord: {
    kind: 'nord',
    name: 'nord',
    displayName: 'Nord Polar',
    tagline: 'Crisp arctic fjord blue',
    isLight: false,
    bg: [29, 34, 44],
    sidebar: [23, 27, 36],
    surface: [38, 44, 56],
    border: [56, 65, 82],
    text: [232, 237, 244],
    accent: [136, 192, 208],
    muted: [139, 152, 174],
    highlight: [129, 161, 193],
    syntaxString: [163, 190, 140],
  },
  gruvbox: {
    kind: 'gruvbox',
    name: 'gruvbox',
    displayName: 'Gruvbox Material',
    tagline: 'Warm charcoal & terracotta',
    isLight: false,
    bg: [28, 27, 25],
    sidebar: [21, 20, 19],
    surface: [38, 36, 33],
    border: [58, 54, 49],
    text: [234, 219, 190],
    accent: [231, 138, 78],
    muted: [156, 145, 130],
    highlight: [216, 166, 87],
    syntaxString: [169, 182, 101],
  },
  everforest: {
    kind: 'everforest',
    name: 'everforest',
    displayName: 'Everforest Hard',
    tagline: 'Calm moss & pine charcoal',
    isLight: false,
    bg: [28, 34, 37],
    sidebar: [22, 27, 30],
    surface: [37, 45, 49],
    border: [55, 66, 71],
    text: [218, 211, 191],
    accent: [167, 192, 128],
    muted: [139, 153, 143],
    highlight: [131, 192, 146],
    syntaxString: [219, 188, 127],
  },
  monokai: {
    kind: 'monokai',
    name: 'monokai',
    displayName: 'Monokai Pro',
    tagline: 'Matte carbon & warm ochre',
    isLight: false,
    bg: [29, 27, 31],
    sidebar: [22, 21, 24],
    surface: [39, 37, 42],
    border: [58, 55, 62],
    text: [244, 242, 238],
    accent: [255, 216, 102],
    muted: [148, 144, 152],
    highlight: [255, 97, 136],
    syntaxString: [169, 220, 118],
  },
  shell: {
    kind: 'shell',
    name: 'shell',
    displayName: 'Solarized Deep',
    tagline: 'Abyssal petrol & seafoam',
    isLight: false,
    bg: [6, 30, 38],
    sidebar: [4, 22, 29],
    surface: [12, 41, 51],
    border: [25, 62, 74],
    text: [228, 234, 228],
    accent: [42, 179, 168],
    muted: [124, 152, 160],
    highlight: [72, 160, 224],
    syntaxString: [142, 184, 92],
  },
  midnight: {
    kind: 'midnight',
    name: 'midnight',
    displayName: 'Midnight Slate',
    tagline: 'Stealth obsidian & cyan',
    isLight: false,
    bg: [11, 15, 24],
    sidebar: [7, 10, 17],
    surface: [18, 24, 37],
    border: [34, 44, 65],
    text: [226, 232, 242],
    accent: [56, 189, 248],
    muted: [126, 142, 168],
    highlight: [52, 211, 153],
    syntaxString: [110, 231, 183],
  },
  palenight: {
    kind: 'palenight',
    name: 'palenight',
    displayName: 'Palenight Dusk',
    tagline: 'Soft indigo & iris',
    isLight: false,
    bg: [29, 32, 46],
    sidebar: [22, 25, 37],
    surface: [39, 43, 61],
    border: [58, 64, 89],
    text: [218, 224, 240],
    accent: [188, 146, 234],
    muted: [132, 141, 173],
    highlight: [130, 170, 255],
    syntaxString: [195, 232, 141],
  },
  ice: {
    kind: 'ice',
    name: 'ice',
    displayName: 'Glacier Slate',
    tagline: 'Deep frost & cerulean',
    isLight: false,
    bg: [13, 21, 31],
    sidebar: [9, 15, 24],
    surface: [21, 32, 46],
    border: [38, 54, 75],
    text: [224, 239, 250],
    accent: [94, 198, 242],
    muted: [122, 154, 178],
    highlight: [148, 226, 213],
    syntaxString: [125, 211, 192],
  },
  amber: {
    kind: 'amber',
    name: 'amber',
    displayName: 'Obsidian Amber',
    tagline: 'Matte espresso & warm gold',
    isLight: false,
    bg: [20, 17, 14],
    sidebar: [14, 12, 10],
    surface: [30, 26, 21],
    border: [50, 43, 35],
    text: [240, 228, 206],
    accent: [238, 168, 68],
    muted: [154, 138, 114],
    highlight: [224, 128, 82],
    syntaxString: [182, 194, 114],
  },
  green: {
    kind: 'green',
    name: 'green',
    displayName: 'Emerald Carbon',
    tagline: 'Dark graphite & sage emerald',
    isLight: false,
    bg: [12, 19, 16],
    sidebar: [8, 14, 11],
    surface: [19, 29, 25],
    border: [34, 52, 44],
    text: [216, 238, 226],
    accent: [52, 211, 153],
    muted: [120, 154, 138],
    highlight: [110, 231, 183],
    syntaxString: [163, 230, 153],
  },
  cyberpunk: {
    kind: 'cyberpunk',
    name: 'cyberpunk',
    displayName: 'Neon Graphite',
    tagline: 'Deep ink & electric coral',
    isLight: false,
    bg: [17, 16, 26],
    sidebar: [12, 11, 19],
    surface: [26, 24, 39],
    border: [46, 42, 68],
    text: [232, 236, 248],
    accent: [244, 114, 182],
    muted: [142, 136, 174],
    highlight: [56, 189, 248],
    syntaxString: [250, 204, 107],
  },
  synthwave: {
    kind: 'synthwave',
    name: 'synthwave',
    displayName: 'Dusk Synth',
    tagline: 'Aubergine dark & sunset rose',
    isLight: false,
    bg: [24, 19, 34],
    sidebar: [18, 14, 26],
    surface: [35, 28, 49],
    border: [56, 45, 77],
    text: [236, 232, 248],
    accent: [240, 128, 198],
    muted: [148, 136, 176],
    highlight: [94, 214, 232],
    syntaxString: [252, 186, 116],
  },
};

export const CORE_THEME_KINDS: ThemeKind[] = [
  'ayu',
  'github_dark',
  'tokyonight',
  'catppuccin',
  'onedark',
  'kanagawa',
  'rosepine',
  'dracula',
  'nord',
  'gruvbox',
  'everforest',
  'monokai',
  'shell',
  'amber',
  'green',
  'ice',
  'cyberpunk',
  'cream',
  'latte',
  'white',
];

export const PACK_THEME_KINDS: ThemeKind[] = [
  'midnight',
  'palenight',
  'synthwave',
];

export const ALL_THEME_KINDS: ThemeKind[] = [...CORE_THEME_KINDS, ...PACK_THEME_KINDS];

export const PALETTE_SWATCHES: Array<{ hex: string; name: string }> = [
  { hex: '#2AA198', name: 'Solarized Cyan' },
  { hex: '#10B981', name: 'Emerald Green' },
  { hex: '#F59E0B', name: 'Warm Amber' },
  { hex: '#F97316', name: 'Sunset Coral' },
  { hex: '#F43F5E', name: 'Crimson Rose' },
  { hex: '#A855F7', name: 'Soft Violet' },
  { hex: '#38BDF8', name: 'Sky Blue' },
  { hex: '#3B82F6', name: 'Royal Blue' },
  { hex: '#FFFFFF', name: 'Pure White' },
  { hex: '#CBD5E1', name: 'Soft Silver' },
];

export function getThemeMetadata(kind: ThemeKind): {
  tagline: string;
  syntaxString: string;
} {
  const def = RAW_THEMES[kind] ?? RAW_THEMES.ayu;
  return {
    tagline: def.tagline,
    syntaxString: def.syntaxString
      ? rgbToHex(...def.syntaxString)
      : rgbToHex(...def.highlight),
  };
}

export function getThemePalette(
  kind: ThemeKind,
  overrides?: AccentOverrides,
  customThemeId?: string | null
): ThemePalette {
  if (customThemeId) {
    const installed = getInstalledOpenVsxThemeById(customThemeId);
    if (installed) {
      const p = installed.palette;
      return {
        ...p,
        text: overrides?.text || p.text,
        accent: overrides?.accent || p.accent,
        highlight: overrides?.accent || p.highlight,
      };
    }
  }

  const def = RAW_THEMES[kind] ?? RAW_THEMES.ayu;

  const surface = def.surface
    ? rgbToHex(...def.surface)
    : shiftTone(def.bg, def.isLight ? -7 : 8);
  const border = def.border
    ? rgbToHex(...def.border)
    : shiftTone(def.bg, def.isLight ? -20 : 22);
  const sidebarBg = def.sidebar
    ? rgbToHex(...def.sidebar)
    : shiftTone(def.bg, def.isLight ? -5 : -5);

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
    emerald: 'green',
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
