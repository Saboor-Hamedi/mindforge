/**
 * @file src/features/config/editorConfig.ts
 * @description Pure `.editorconfig` parser/resolver and `.vscode/settings.json` project-settings
 * reader so MindForge honors per-project formatting, indentation, and exclusion rules across
 * every language.
 */
import type { FileWithPath } from '../../types';

export interface ResolvedEditorConfig {
  indentStyle?: 'space' | 'tab';
  indentSize?: number;
  tabWidth?: number;
  endOfLine?: 'lf' | 'crlf' | 'cr';
  trimTrailingWhitespace?: boolean;
  insertFinalNewline?: boolean;
  charset?: string;
}

interface EditorConfigSection {
  pattern: string;
  props: Record<string, string>;
}

interface ParsedEditorConfig {
  root: boolean;
  sections: EditorConfigSection[];
}

export interface VsCodeProjectSettings {
  tabSize?: number;
  insertSpaces?: boolean;
  wordWrap?: boolean;
  fontSize?: number;
  formatOnSave?: boolean;
  trimTrailingWhitespace?: boolean;
  insertFinalNewline?: boolean;
  excludeGlobs?: string[];
}

/** Strips JSONC line/block comments and trailing commas safely without touching strings. */
export function stripJsonComments(raw: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    const next = raw[i + 1];
    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
    } else if (ch === '/' && next === '/') {
      while (i < raw.length && raw[i] !== '\n') i++;
      out += '\n';
    } else if (ch === '/' && next === '*') {
      i += 2;
      while (i < raw.length && !(raw[i] === '*' && raw[i + 1] === '/')) i++;
      i++;
    } else {
      out += ch;
    }
  }
  return out.replace(/,\s*([}\]])/g, '$1');
}

/** Parses the contents of a single `.editorconfig` file. */
export function parseEditorConfig(content: string): ParsedEditorConfig {
  let root = false;
  const sections: EditorConfigSection[] = [];
  let current: EditorConfigSection | null = null;

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) continue;

    if (line.startsWith('[') && line.endsWith(']')) {
      const pattern = line.slice(1, -1).trim();
      if (pattern) {
        current = { pattern, props: {} };
        sections.push(current);
      }
      continue;
    }

    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim().toLowerCase();
    const val = line.slice(eqIdx + 1).trim().toLowerCase();
    if (!current) {
      if (key === 'root' && val === 'true') root = true;
    } else {
      current.props[key] = val;
    }
  }

  return { root, sections };
}

/** Converts an EditorConfig glob pattern to a RegExp anchored against a relative path. */
function editorConfigGlobToRegex(glob: string, hasSlash: boolean): RegExp {
  let re = hasSlash ? '^' : '(?:^|/)';
  let inBrace = false;

  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i];
    if (ch === '\\' && i + 1 < glob.length) {
      re += glob[++i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      continue;
    }
    if (ch === '*') {
      if (glob[i + 1] === '*') {
        while (glob[i + 1] === '*') i++;
        if (glob[i + 1] === '/') {
          re += '(?:.*/)?';
          i++;
        } else {
          re += '.*';
        }
      } else {
        re += '[^/]*';
      }
    } else if (ch === '?') {
      re += '[^/]';
    } else if (ch === '{') {
      const closeIdx = findClosingBrace(glob, i);
      if (closeIdx !== -1) {
        const inner = glob.slice(i + 1, closeIdx);
        const numRange = inner.match(/^(-?\d+)\.\.(-?\d+)$/);
        if (numRange) {
          re += '-?\\d+';
        } else {
          const alts = inner.split(',').map((part) => escapeRegexLiteral(part));
          re += `(?:${alts.join('|')})`;
        }
        i = closeIdx;
        inBrace = false;
        continue;
      }
      re += '\\{';
    } else if (ch === '}' && !inBrace) {
      re += '\\}';
    } else if (ch === '[') {
      const closeIdx = glob.indexOf(']', i + 1);
      if (closeIdx !== -1) {
        let cls = glob.slice(i + 1, closeIdx);
        if (cls.startsWith('!')) cls = `^${cls.slice(1)}`;
        re += `[${cls}]`;
        i = closeIdx;
      } else {
        re += '\\[';
      }
    } else {
      re += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
  }

  re += '$';
  return new RegExp(re);
}

function escapeRegexLiteral(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function findClosingBrace(str: string, start: number): number {
  let depth = 0;
  for (let i = start; i < str.length; i++) {
    if (str[i] === '{') depth++;
    else if (str[i] === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function matchesEditorConfigPattern(pattern: string, relPath: string): boolean {
  const normalized = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const cleanPattern = pattern.replace(/\\/g, '/').replace(/^\/+/, '');
  const hasSlash = pattern.includes('/');
  try {
    const regex = editorConfigGlobToRegex(cleanPattern, hasSlash);
    if (regex.test(normalized)) return true;
    // EditorConfig spec: patterns containing `{a,b}` with numeric ranges are handled above
    if (!hasSlash) {
      const base = normalized.split('/').pop() ?? normalized;
      return regex.test(base);
    }
  } catch {
    return false;
  }
  return false;
}

function dirOf(p: string): string {
  const norm = p.replace(/\\/g, '/').replace(/^\/+/, '');
  const idx = norm.lastIndexOf('/');
  return idx === -1 ? '' : norm.slice(0, idx);
}

/**
 * Resolves the effective `.editorconfig` rules for `targetPath` by walking ancestor
 * `.editorconfig` files present in `files`, honoring `root = true`.
 */
export function resolveEditorConfigForPath(
  targetPath: string,
  files: FileWithPath[]
): ResolvedEditorConfig {
  const normTarget = targetPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const targetDir = dirOf(normTarget);
  const dirsToCheck: string[] = [];

  if (targetDir) {
    const parts = targetDir.split('/');
    for (let i = parts.length; i >= 1; i--) {
      dirsToCheck.push(parts.slice(0, i).join('/'));
    }
  }
  dirsToCheck.push('');

  const byPath = new Map<string, string>();
  for (const f of files) {
    if (f.kind !== 'file') continue;
    const norm = f.path.replace(/\\/g, '/').replace(/^\/+/, '');
    if (norm.toLowerCase().endsWith('.editorconfig') && (norm === '.editorconfig' || norm.endsWith('/.editorconfig'))) {
      byPath.set(norm, f.content);
    }
  }

  if (byPath.size === 0) return {};

  // Walk from closest directory up until root=true, then apply top-down
  const chain: Array<{ dir: string; parsed: ParsedEditorConfig }> = [];
  for (const dir of dirsToCheck) {
    const cfgPath = dir ? `${dir}/.editorconfig` : '.editorconfig';
    const content = byPath.get(cfgPath);
    if (!content) continue;
    const parsed = parseEditorConfig(content);
    chain.push({ dir, parsed });
    if (parsed.root) break;
  }

  chain.reverse();
  const merged: Record<string, string> = {};

  for (const { dir, parsed } of chain) {
    const relFromCfg = dir && normTarget.startsWith(`${dir}/`)
      ? normTarget.slice(dir.length + 1)
      : normTarget;
    for (const section of parsed.sections) {
      if (matchesEditorConfigPattern(section.pattern, relFromCfg)) {
        Object.assign(merged, section.props);
      }
    }
  }

  const out: ResolvedEditorConfig = {};
  if (merged.indent_style === 'space' || merged.indent_style === 'tab') {
    out.indentStyle = merged.indent_style;
  }
  if (merged.indent_size) {
    if (merged.indent_size === 'tab' && merged.tab_width) {
      const tw = parseInt(merged.tab_width, 10);
      if (tw >= 1 && tw <= 16) out.indentSize = tw;
    } else {
      const sz = parseInt(merged.indent_size, 10);
      if (sz >= 1 && sz <= 16) out.indentSize = sz;
    }
  }
  if (merged.tab_width) {
    const tw = parseInt(merged.tab_width, 10);
    if (tw >= 1 && tw <= 16) out.tabWidth = tw;
  }
  if (merged.end_of_line === 'lf' || merged.end_of_line === 'crlf' || merged.end_of_line === 'cr') {
    out.endOfLine = merged.end_of_line;
  }
  if (merged.trim_trailing_whitespace === 'true' || merged.trim_trailing_whitespace === 'false') {
    out.trimTrailingWhitespace = merged.trim_trailing_whitespace === 'true';
  }
  if (merged.insert_final_newline === 'true' || merged.insert_final_newline === 'false') {
    out.insertFinalNewline = merged.insert_final_newline === 'true';
  }
  if (merged.charset) out.charset = merged.charset;

  return out;
}

/** Applies whitespace hygiene (`trim_trailing_whitespace`, `insert_final_newline`) cleanly. */
export function applyEditorConfigOnSave(
  content: string,
  cfg: ResolvedEditorConfig
): string {
  let next = content;
  if (cfg.trimTrailingWhitespace) {
    next = next.replace(/[ \t]+(?=\r?\n|$)/g, '');
  }
  if (cfg.insertFinalNewline && next.length > 0 && !next.endsWith('\n')) {
    next += cfg.endOfLine === 'crlf' ? '\r\n' : '\n';
  }
  return next;
}

/** Reads common project settings from `.vscode/settings.json` (JSONC-safe). */
export function parseVsCodeProjectSettings(rawJson: string): VsCodeProjectSettings {
  try {
    const parsed = JSON.parse(stripJsonComments(rawJson)) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: VsCodeProjectSettings = {};
    if (typeof parsed['editor.tabSize'] === 'number' && parsed['editor.tabSize'] >= 1 && parsed['editor.tabSize'] <= 16) {
      out.tabSize = parsed['editor.tabSize'];
    }
    if (typeof parsed['editor.insertSpaces'] === 'boolean') {
      out.insertSpaces = parsed['editor.insertSpaces'];
    }
    if (typeof parsed['editor.wordWrap'] === 'string') {
      out.wordWrap = parsed['editor.wordWrap'] !== 'off';
    }
    if (typeof parsed['editor.fontSize'] === 'number' && parsed['editor.fontSize'] >= 9 && parsed['editor.fontSize'] <= 32) {
      out.fontSize = parsed['editor.fontSize'];
    }
    if (typeof parsed['editor.formatOnSave'] === 'boolean') {
      out.formatOnSave = parsed['editor.formatOnSave'];
    }
    if (typeof parsed['files.trimTrailingWhitespace'] === 'boolean') {
      out.trimTrailingWhitespace = parsed['files.trimTrailingWhitespace'];
    }
    if (typeof parsed['files.insertFinalNewline'] === 'boolean') {
      out.insertFinalNewline = parsed['files.insertFinalNewline'];
    }
    if (parsed['files.exclude'] && typeof parsed['files.exclude'] === 'object') {
      const globs = Object.entries(parsed['files.exclude'] as Record<string, unknown>)
        .filter(([, enabled]) => enabled === true)
        .map(([glob]) => glob.trim())
        .filter(Boolean);
      if (globs.length > 0) out.excludeGlobs = globs;
    }
    return out;
  } catch {
    return {};
  }
}
