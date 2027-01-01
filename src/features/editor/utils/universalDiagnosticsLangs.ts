/**
 * @file src/features/editor/utils/universalDiagnosticsLangs.ts
 * @description Live syntax & typo validators for Lua (`init.lua`), JS/TS/JSX/TSX,
 * CSS/SCSS, HTML, YAML, and TOML. Separated from JSON so every diagnostic module stays
 * compact and easy to navigate.
 */
import type { CodeDiagnostic } from '../../../types';
import { createWorkspaceLuaModuleResolver, evaluateLuaConfig } from '../../../utils/luaEngine';
import { pushDiag, scanBalancedDelimiters } from './universalDiagnosticsCommon';

/* ── 1. Live Lua / init.lua Validator ── */

export function analyzeLuaCode(
  source: string,
  filePath: string,
  workspaceFiles: ReadonlyArray<{ path: string; content: string }> = []
): CodeDiagnostic[] {
  const diags = scanBalancedDelimiters(source, {
    source: 'lua',
    lineComment: '--',
    blockCommentStart: '--[[',
    blockCommentEnd: ']]',
  });

  // Check Lua block balance (function/if/for/while/repeat vs end/until)
  const blocks: Array<{ kw: string; line: number; col: number }> = [];
  const lines = source.split('\n');
  for (let idx = 0; idx < lines.length; idx++) {
    const raw = lines[idx];
    const noStr = raw.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""');
    const codeOnly = noStr.replace(/--.*$/, '');
    const re = /\b(function|if|for|while|repeat|until|end)\b/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(codeOnly)) !== null) {
      const kw = m[1];
      if (kw === 'end') {
        if (blocks.length === 0) {
          pushDiag(diags, { line: idx + 1, col: m.index + 1, endCol: m.index + 4, severity: 'error', source: 'lua', message: 'Unexpected "end" with no matching block opener.' });
        } else {
          blocks.pop();
        }
      } else if (kw === 'until') {
        const last = blocks[blocks.length - 1];
        if (!last || last.kw !== 'repeat') {
          pushDiag(diags, { line: idx + 1, col: m.index + 1, endCol: m.index + 6, severity: 'error', source: 'lua', message: 'Unexpected "until" with no matching "repeat".' });
        } else {
          blocks.pop();
        }
      } else {
        blocks.push({ kw, line: idx + 1, col: m.index + 1 });
      }
    }

    const eqEqEq = codeOnly.indexOf('===');
    if (eqEqEq !== -1) {
      pushDiag(diags, { line: idx + 1, col: eqEqEq + 1, endCol: eqEqEq + 4, severity: 'error', source: 'lua', message: 'Lua uses "==" for equality, not "===".' });
    }
    const neq = codeOnly.indexOf('!=');
    if (neq !== -1) {
      pushDiag(diags, { line: idx + 1, col: neq + 1, endCol: neq + 3, severity: 'error', source: 'lua', message: 'Lua uses "~=" for inequality, not "!=".' });
    }

    const trimmedCode = codeOnly.trim();
    if (!trimmedCode || trimmedCode === '}' || trimmedCode === '})' || trimmedCode === ')' || trimmedCode === '],') continue;

    // Misspelled MindForge / Vim namespace typos
    const nsTypo = trimmedCode.match(/^(minforge|mindforg|midnforge|mndforge)\./i);
    if (nsTypo) {
      const col = raw.indexOf(nsTypo[1]) + 1;
      pushDiag(diags, { line: idx + 1, col, endCol: col + nsTypo[1].length, severity: 'error', source: 'lua', symbol: nsTypo[1], message: `Did you mean "mindforge" instead of "${nsTypo[1]}"?` });
    }
    const vmTypo = trimmedCode.match(/^(vm|vmi|vimn)\.(opt|g|o|wo|bo|cmd|keymap|api)\b/);
    if (vmTypo) {
      const col = raw.indexOf(vmTypo[1]) + 1;
      pushDiag(diags, { line: idx + 1, col, endCol: col + vmTypo[1].length, severity: 'error', source: 'lua', symbol: vmTypo[1], message: `Did you mean "vim" instead of "${vmTypo[1]}"?` });
    }
    const optTypo = trimmedCode.match(/^vim\.(op|ot|otp|optt)\./);
    if (optTypo) {
      const col = raw.indexOf(`.${optTypo[1]}.`) + 2;
      pushDiag(diags, { line: idx + 1, col, endCol: col + optTypo[1].length, severity: 'error', source: 'lua', symbol: optTypo[1], message: `Did you mean "vim.opt" instead of "vim.${optTypo[1]}"?` });
    }

    const mfCall = trimmedCode.match(/^mindforge\.([A-Za-z_]\w*)/);
    if (mfCall) {
      const VALID_MF = new Set(['setup', 'ui', 'editor', 'terminal', 'plugin', 'keymap', 'keybindings', 'accent', 'lunaline', 'theme']);
      if (!VALID_MF.has(mfCall[1])) {
        const col = raw.indexOf(`.${mfCall[1]}`) + 2;
        pushDiag(diags, { line: idx + 1, col, endCol: col + mfCall[1].length, severity: 'error', source: 'lua', symbol: mfCall[1], message: `Unknown method mindforge.${mfCall[1]}.` });
      }
    }

    const isTableEntry =
      /^[A-Za-z_][\w.]*\s*=\s*/.test(trimmedCode) ||
      /^"/.test(trimmedCode) ||
      /^'/.test(trimmedCode) ||
      /^\{/.test(trimmedCode) ||
      /^\[/.test(trimmedCode);
    const isCallOrKeyword =
      /\(|\[|\b(local|return|if|then|elseif|else|for|while|do|end|repeat|until|function|require|pcall)\b/.test(trimmedCode) ||
      trimmedCode.endsWith(',') ||
      trimmedCode.endsWith('{');
    if (!isTableEntry && !isCallOrKeyword && /^[A-Za-z_]/.test(trimmedCode)) {
      const col = raw.search(/\S/) + 1;
      pushDiag(diags, {
        line: idx + 1,
        col,
        endCol: col + trimmedCode.length,
        severity: 'error',
        source: 'lua',
        message: `Invalid Lua syntax: "${trimmedCode.slice(0, 48)}". Expected assignment (=) or function call ().`,
      });
    }
  }

  for (const unclosed of blocks.slice(-4)) {
    const closer = unclosed.kw === 'repeat' ? 'until' : 'end';
    pushDiag(diags, {
      line: unclosed.line,
      col: unclosed.col,
      endCol: unclosed.col + unclosed.kw.length,
      severity: 'error',
      source: 'lua',
      message: `Unclosed "${unclosed.kw}" block — missing "${closer}".`,
    });
  }

  // Live init.lua / MindForge config diagnostics while typing (no save required)
  const lowerName = filePath.replace(/\\/g, '/').toLowerCase().split('/').pop() ?? '';
  if (lowerName === 'init.lua' || filePath.toLowerCase().includes('.mindforge/')) {
    try {
      const resolveModule =
        workspaceFiles.length > 0 ? createWorkspaceLuaModuleResolver(workspaceFiles) : undefined;
      const evalRes = evaluateLuaConfig(source, resolveModule ? { resolveModule } : undefined);
      for (const d of evalRes.diagnostics) {
        if (/^\[.+?:\d+\]\s/.test(d.message) && lowerName === 'init.lua') continue;
        pushDiag(diags, {
          line: Math.max(1, d.line),
          severity: d.severity,
          source: 'lua',
          message: d.message,
        });
      }
    } catch {
      // Keep lexical diagnostics even if config evaluation encounters malformed input
    }
  }

  return diags;
}

/* ── 2. JS / TS / JSX / TSX Validator ── */

const JS_KEYWORD_TYPOS: Record<string, string> = {
  funtion: 'function',
  funciton: 'function',
  retrun: 'return',
  reutrn: 'return',
  improt: 'import',
  ipmort: 'import',
  exprot: 'export',
  cosnt: 'const',
  cnst: 'const',
  asycn: 'async',
  awiat: 'await',
  defualt: 'default',
};

export function analyzeJsTsCode(source: string, isTs: boolean, filePath = ''): CodeDiagnostic[] {
  const src: CodeDiagnostic['source'] = isTs ? 'ts' : 'js';
  const isJsx = /\.[jt]sx$/i.test(filePath);
  const diags = scanBalancedDelimiters(source, {
    source: src,
    lineComment: '//',
    blockCommentStart: '/*',
    blockCommentEnd: '*/',
    allowBacktick: true,
    allowRegex: true,
    allowJsx: isJsx,
  });

  const lines = source.split('\n');
  let inBlockComment = false;
  let inTemplateLiteral = false;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];

    // Track multiline block comments and template literals so embedded text never fires typo errors
    if (inBlockComment) {
      const endIdx = raw.indexOf('*/');
      if (endIdx === -1) continue;
      inBlockComment = false;
      continue;
    }
    if (inTemplateLiteral) {
      const unescapedTicks = (raw.replace(/\\./g, '').match(/`/g) ?? []).length;
      if (unescapedTicks % 2 === 1) inTemplateLiteral = false;
      continue;
    }

    const trimmed = raw.trimStart();
    if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('*')) continue;
    if (trimmed.startsWith('/*')) {
      if (!trimmed.includes('*/')) inBlockComment = true;
      continue;
    }

    // Mask inline string/template literals and line comments before checking code typos
    const strippedTicks = raw
      .replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, (m) => ' '.repeat(m.length))
      .replace(/\/\/.*$/, '');
    const unescapedTicks = (strippedTicks.replace(/\\./g, '').match(/`/g) ?? []).length;
    if (unescapedTicks % 2 === 1) {
      inTemplateLiteral = true;
    }
    const codeOnly = strippedTicks.replace(/`(?:\\.|[^`\\])*`/g, (m) => ' '.repeat(m.length));
    const trimmedCode = codeOnly.trimStart();

    const firstWordMatch = trimmedCode.match(/^([a-z]{4,10})\b(?!\s*:)/);
    if (firstWordMatch) {
      const w = firstWordMatch[1];
      if (JS_KEYWORD_TYPOS[w]) {
        const col = codeOnly.indexOf(w) + 1;
        pushDiag(diags, {
          line: i + 1,
          col,
          endCol: col + w.length,
          severity: 'error',
          source: src,
          symbol: w,
          message: `Did you mean "${JS_KEYWORD_TYPOS[w]}" instead of "${w}"?`,
        });
      }
    }

    const lgMatch = codeOnly.match(/\bconsole\.lg\s*\(/);
    if (lgMatch && lgMatch.index !== undefined) {
      pushDiag(diags, { line: i + 1, col: lgMatch.index + 1, endCol: lgMatch.index + 11, severity: 'error', source: src, symbol: 'console.lg', message: 'Did you mean "console.log"?' });
    }
    const docMatch = codeOnly.match(/\bdocumnet\./);
    if (docMatch && docMatch.index !== undefined) {
      pushDiag(diags, { line: i + 1, col: docMatch.index + 1, endCol: docMatch.index + 9, severity: 'error', source: src, symbol: 'documnet', message: 'Did you mean "document"?' });
    }
    const constNoInit = codeOnly.match(/\bconst\s+([A-Za-z_$][\w$]*)\s*;/);
    if (constNoInit && constNoInit.index !== undefined) {
      pushDiag(diags, {
        line: i + 1,
        col: constNoInit.index + 1,
        endCol: constNoInit.index + constNoInit[0].length,
        severity: 'error',
        source: src,
        symbol: constNoInit[1],
        message: `'const' declarations must be initialized ("${constNoInit[1]}").`,
      });
    }
  }

  return diags;
}

/* ── 3. CSS / SCSS Validator ── */

export function analyzeCssCode(source: string): CodeDiagnostic[] {
  const diags = scanBalancedDelimiters(source, {
    source: 'css',
    lineComment: '//',
    blockCommentStart: '/*',
    blockCommentEnd: '*/',
  });

  const lines = source.split('\n');
  let braceDepth = 0;
  let inBlockComment = false;
  let inMultilineDecl = false;
  for (let i = 0; i < lines.length; i++) {
    let raw = lines[i];
    if (inBlockComment) {
      const endIdx = raw.indexOf('*/');
      if (endIdx === -1) continue;
      raw = raw.slice(endIdx + 2);
      inBlockComment = false;
    }
    raw = raw.replace(/\/\*[\s\S]*?\*\//g, '');
    const startBlock = raw.indexOf('/*');
    if (startBlock !== -1) {
      raw = raw.slice(0, startBlock);
      inBlockComment = true;
    }
    const clean = raw.replace(/\/\/.*$/, '').trim();
    if (!clean) continue;

    const opens = (clean.match(/\{/g) ?? []).length;
    const closes = (clean.match(/\}/g) ?? []).length;

    if (inMultilineDecl) {
      if (clean.endsWith(';') || closes > 0) inMultilineDecl = false;
      braceDepth = Math.max(0, braceDepth + opens - closes);
      continue;
    }

    const nextTrimmed = lines[i + 1]?.trim() ?? '';
    const isSelectorLine = nextTrimmed.startsWith('{') || clean.endsWith(',');
    if (braceDepth > 0 && opens === 0 && closes === 0 && !clean.startsWith('@') && !isSelectorLine) {
      if (!clean.includes(':') && !clean.endsWith(';')) {
        pushDiag(diags, { line: i + 1, severity: 'error', source: 'css', message: `Invalid CSS declaration "${clean}" — expected "property: value;".` });
      } else if (clean.includes(':') && !clean.endsWith(';') && !nextTrimmed.startsWith('}')) {
        // Multiline CSS values (e.g. box-shadow, linear-gradient) continue on indented/comma lines
        const looksMultiline =
          clean.endsWith(':') ||
          clean.endsWith('(') ||
          clean.endsWith(',') ||
          clean.endsWith('+') ||
          clean.endsWith('-') ||
          /^[a-z0-9#.(,-]/i.test(nextTrimmed) && !/^[a-z-]+\s*:/i.test(nextTrimmed);
        if (looksMultiline) {
          inMultilineDecl = true;
        } else {
          pushDiag(diags, { line: i + 1, severity: 'warning', source: 'css', message: 'Missing semicolon (;) at end of CSS declaration.' });
        }
      }
    }
    braceDepth = Math.max(0, braceDepth + opens - closes);
  }
  return diags;
}

/* ── 4. HTML Validator ── */

const VOID_HTML_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

export function analyzeHtmlCode(source: string): CodeDiagnostic[] {
  const diags: CodeDiagnostic[] = [];
  const stack: Array<{ tag: string; line: number; col: number }> = [];
  // Strip comments and inline <script>/<style> bodies while preserving line numbers
  const preserveNewlines = (m: string) => m.replace(/[^\n]/g, ' ');
  const stripped = source
    .replace(/<!--[\s\S]*?-->/g, preserveNewlines)
    .replace(/(<script\b[^>]*>)([\s\S]*?)(<\/script>)/gi, (_m, open, body, close) => open + preserveNewlines(body) + close)
    .replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, (_m, open, body, close) => open + preserveNewlines(body) + close);
  const tagRe = /<(\/?)([A-Za-z][A-Za-z0-9-]*)([^>]*?)(\/?)>/g;

  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(stripped)) !== null) {
    const isClose = m[1] === '/';
    const tag = m[2].toLowerCase();
    const isSelfClose = m[4] === '/' || VOID_HTML_TAGS.has(tag);
    const before = stripped.slice(0, m.index);
    const line = before.split('\n').length;
    const col = m.index - before.lastIndexOf('\n');

    if (tag === 'script' || tag === 'style') {
      if (!isClose && !isSelfClose) stack.push({ tag, line, col });
      else if (isClose) {
        const last = stack[stack.length - 1];
        if (last?.tag === tag) stack.pop();
        else pushDiag(diags, { line, col, endCol: col + m[0].length, severity: 'error', source: 'html', message: `Unexpected closing tag </${tag}>.` });
      }
      continue;
    }

    if (isClose) {
      const idx = stack.map((s) => s.tag).lastIndexOf(tag);
      if (idx === -1) {
        pushDiag(diags, { line, col, endCol: col + m[0].length, severity: 'error', source: 'html', message: `Unexpected closing tag </${tag}> with no matching opening tag.` });
      } else {
        if (idx !== stack.length - 1) {
          const top = stack[stack.length - 1];
          pushDiag(diags, { line, col, endCol: col + m[0].length, severity: 'error', source: 'html', message: `Mismatched closing tag </${tag}> — expected </${top.tag}> (opened at line ${top.line}).` });
        }
        stack.splice(idx);
      }
    } else if (!isSelfClose) {
      stack.push({ tag, line, col });
    }
  }

  for (const unclosed of stack.slice(-5)) {
    pushDiag(diags, { line: unclosed.line, col: unclosed.col, endCol: unclosed.col + unclosed.tag.length + 1, severity: 'warning', source: 'html', message: `Unclosed <${unclosed.tag}> tag.` });
  }
  return diags;
}

/* ── 5. YAML & TOML Validators ── */

export function analyzeYamlCode(source: string): CodeDiagnostic[] {
  const diags: CodeDiagnostic[] = [];
  const seenRoot = new Set<string>();
  const lines = source.split('\n');
  let blockScalarIndent = -1;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const indent = raw.search(/\S/);
    if (blockScalarIndent >= 0) {
      if (indent > blockScalarIndent) continue;
      blockScalarIndent = -1;
    }

    if (/^\t+/.test(raw)) {
      pushDiag(diags, { line: i + 1, col: 1, endCol: indent + 1, severity: 'error', source: 'yaml', message: 'YAML does not allow tabs for indentation — use spaces.' });
    }

    // Track multiline block scalars (`|` / `>`) so embedded shell/code lines are not checked as YAML mappings
    if (/:\s*[|>][+-]?\d*\s*(#.*)?$/.test(trimmed)) {
      blockScalarIndent = indent;
    }

    const colonMatch = raw.match(/^(\s*)([A-Za-z0-9_.-]+):([^\s].*)$/);
    if (
      colonMatch &&
      !/^(https?|ftp|mailto|ssh|git):/i.test(colonMatch[2] + ':' + colonMatch[3]) &&
      !trimmed.startsWith('- ') &&
      !trimmed.includes('${{')
    ) {
      const col = colonMatch[1].length + colonMatch[2].length + 1;
      pushDiag(diags, { line: i + 1, col, endCol: col + 2, severity: 'error', source: 'yaml', message: 'Expected a space after ":" in YAML mapping.' });
    }

    const rootKey = raw.match(/^([A-Za-z0-9_.-]+)\s*:/);
    if (rootKey) {
      if (seenRoot.has(rootKey[1])) {
        pushDiag(diags, { line: i + 1, col: 1, endCol: rootKey[1].length + 1, severity: 'warning', source: 'yaml', symbol: rootKey[1], message: `Duplicate top-level YAML key "${rootKey[1]}".` });
      }
      seenRoot.add(rootKey[1]);
    }
  }
  return diags;
}

export function analyzeTomlCode(source: string): CodeDiagnostic[] {
  const diags: CodeDiagnostic[] = [];
  const seenTables = new Set<string>();
  const lines = source.split('\n');
  let bracketDepth = 0;
  let multilineQuote: '"""' | "'''" | null = null;

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    // Handle triple-quoted multiline TOML strings
    if (multilineQuote) {
      if (trimmed.includes(multilineQuote)) multilineQuote = null;
      continue;
    }

    // Strip inline comments outside quoted strings before counting brackets
    const codeOnly = trimmed.replace(/"(?:\\.|[^"\\])*"|'(?:[^']*)'/g, '""').replace(/#.*$/, '').trim();

    if (bracketDepth > 0) {
      const opens = (codeOnly.match(/[\[{]/g) ?? []).length;
      const closes = (codeOnly.match(/[\]}]/g) ?? []).length;
      bracketDepth = Math.max(0, bracketDepth + opens - closes);
      continue;
    }

    if (trimmed.startsWith('[')) {
      if (!codeOnly.endsWith(']')) {
        pushDiag(diags, { line: i + 1, severity: 'error', source: 'toml', message: 'Unclosed TOML table header — missing "]".' });
      } else if (!codeOnly.startsWith('[[')) {
        const name = codeOnly.slice(1, -1).trim();
        if (seenTables.has(name)) {
          pushDiag(diags, { line: i + 1, severity: 'error', source: 'toml', symbol: name, message: `Duplicate TOML table [${name}].` });
        }
        seenTables.add(name);
      }
    } else if (!codeOnly.includes('=')) {
      pushDiag(diags, { line: i + 1, severity: 'error', source: 'toml', message: 'Expected "key = value" pair in TOML.' });
    } else {
      if ((rawLine.match(/"""/g) ?? []).length % 2 === 1) {
        multilineQuote = '"""';
      } else if ((rawLine.match(/'''/g) ?? []).length % 2 === 1) {
        multilineQuote = "'''";
      } else {
        const rhs = codeOnly.slice(codeOnly.indexOf('=') + 1);
        const opens = (rhs.match(/[\[{]/g) ?? []).length;
        const closes = (rhs.match(/[\]}]/g) ?? []).length;
        bracketDepth = Math.max(0, opens - closes);
      }
    }
  }
  return diags;
}
