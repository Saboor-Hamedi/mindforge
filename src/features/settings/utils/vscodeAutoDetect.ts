/**
 * @file src/features/settings/utils/vscodeAutoDetect.ts
 * @description Fast, cross-platform auto-detection and reading of local VS Code
 * `settings.json` and `keybindings.json` paths (Windows / macOS / Linux) inside
 * the Tauri desktop runtime. Falls back cleanly with a helpful path hint in web mode.
 */
import { fsGetInfo, fsReadTextFile, isTauriRuntime } from '../../../utils/tauriBridge';

export interface VsCodeDetectResult {
  ok: boolean;
  sourcePath?: string;
  content?: string;
  error?: string;
}

function buildCandidatePaths(homeDir: string, filename: 'settings.json' | 'keybindings.json'): string[] {
  const cleanHome = homeDir.replace(/[\\/]+$/, '');
  const isWin = /^[A-Za-z]:/.test(cleanHome) || cleanHome.includes('\\');
  const sep = isWin ? '\\' : '/';
  const join = (...parts: string[]) => parts.join(sep);

  if (isWin) {
    return [
      join(cleanHome, 'AppData', 'Roaming', 'Code', 'User', filename),
      join(cleanHome, 'AppData', 'Roaming', 'Code - Insiders', 'User', filename),
      join(cleanHome, 'AppData', 'Roaming', 'VSCodium', 'User', filename),
      join(cleanHome, 'AppData', 'Roaming', 'Cursor', 'User', filename),
    ];
  }
  return [
    // macOS
    join(cleanHome, 'Library', 'Application Support', 'Code', 'User', filename),
    join(cleanHome, 'Library', 'Application Support', 'Code - Insiders', 'User', filename),
    join(cleanHome, 'Library', 'Application Support', 'VSCodium', 'User', filename),
    join(cleanHome, 'Library', 'Application Support', 'Cursor', 'User', filename),
    // Linux
    join(cleanHome, '.config', 'Code', 'User', filename),
    join(cleanHome, '.config', 'Code - Insiders', 'User', filename),
    join(cleanHome, '.config', 'VSCodium', 'User', filename),
    join(cleanHome, '.config', 'Cursor', 'User', filename),
  ];
}

/**
 * Automatically locate and read the user's VS Code `settings.json` or `keybindings.json`
 * straight from their OS config directory in desktop mode.
 */
export async function detectAndReadVsCodeConfig(
  filename: 'settings.json' | 'keybindings.json'
): Promise<VsCodeDetectResult> {
  if (!isTauriRuntime()) {
    return {
      ok: false,
      error: `Auto-detect requires the desktop app. Use "Choose file" or paste ${filename}.`,
    };
  }

  try {
    const info = await fsGetInfo();
    if (!info?.homeDir) {
      return { ok: false, error: `Could not resolve home directory for ${filename}.` };
    }
    const candidates = buildCandidatePaths(info.homeDir, filename);
    for (const candidate of candidates) {
      try {
        const content = await fsReadTextFile(candidate);
        if (typeof content === 'string' && content.trim().length > 0) {
          return { ok: true, sourcePath: candidate, content };
        }
      } catch {
        // Try next candidate path silently
      }
    }
    return {
      ok: false,
      error: `No VS Code ${filename} found in standard user config folders. Use "Choose file" to pick it manually.`,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : `Failed to read VS Code ${filename}.`,
    };
  }
}
