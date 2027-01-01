/**
 * @file src/features/editor/utils/smartIntelligence.ts
 * @description VS Code-grade editor intelligence:
 *  - Smart Path IntelliSense (`./`, `../`, `/` file & folder completion with drill-down)
 *  - Emmet abbreviation expansion (HTML, JSX/TSX, CSS)
 *  - TypeScript/JavaScript relative auto-import resolution & insertion
 *  - Quick-Fix code actions (`Ctrl+.`) for missing imports, unused imports, and lint fixes
 */
import { CodeDiagnostic, CodeLanguage, CompletionItem, FileWithPath } from '../../../types';
import { PYTHON_KNOWN_AUTO_IMPORTS } from '../../python/utils/pythonDiagnostics';
import { insertAutoImportIntoPython } from './completionEngine';

export interface SmartPathResult {
  triggerStart: number;
  query: string;
  items: CompletionItem[];
}

function normalizePosixPath(raw: string): string {
  return raw.replace(/\\/g, '/').replace(/^\/+/, '');
}

function resolveDirSegments(baseDir: string, relDir: string): string[] {
  const isRoot = relDir.startsWith('/');
  const parts = isRoot ? [] : baseDir.split('/').filter(Boolean);
  for (const seg of relDir.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (parts.length > 0) parts.pop();
    } else {
      parts.push(seg);
    }
  }
  return parts;
}

/**
 * Smart Path IntelliSense:
 * Detects relative/root paths inside strings (`"./`, `"../`, `"/`) or import/src/href/open/Path calls,
 * lists immediate child folders and files from the workspace, and supports recursive drill-down.
 */
export function getSmartPathCompletions(
  lineBefore: string,
  cursor: number,
  currentFilePath: string | undefined,
  files: FileWithPath[],
  language: CodeLanguage
): SmartPathResult | null {
  // Match an unclosed string literal at end of lineBefore: `"..."`, `'...'`, or `` `...` ``
  const quoteMatch = lineBefore.match(/(["'`])([^"'`\n]*)$/);
  if (!quoteMatch) return null;

  const quoteIdx = quoteMatch.index ?? 0;
  const typedPath = quoteMatch[2];
  const beforeQuote = lineBefore.slice(0, quoteIdx);

  const isImportContext =
    /\b(?:from|import|require|export\s+.*from)\s*\(?\s*$/.test(beforeQuote) ||
    /\b(?:src|href|action|data|url|open|Path|read_text|readFileSync|readFile)\s*[=(]\s*$/i.test(beforeQuote);

  const hasExplicitPathPrefix =
    typedPath.startsWith('./') ||
    typedPath.startsWith('../') ||
    typedPath.startsWith('/') ||
    typedPath === '.' ||
    typedPath === '..';

  if (!hasExplicitPathPrefix && !isImportContext) return null;
  if (typedPath.startsWith('http://') || typedPath.startsWith('https://')) return null;

  const normCurrent = normalizePosixPath(currentFilePath ?? '');
  const currentDir = normCurrent.includes('/')
    ? normCurrent.slice(0, normCurrent.lastIndexOf('/'))
    : '';

  // Split typedPath into directory portion (up to last `/`) and filter prefix (after last `/`)
  const lastSlash = typedPath.lastIndexOf('/');
  const dirPart = lastSlash === -1 ? '' : typedPath.slice(0, lastSlash + 1);
  const filterPrefix = lastSlash === -1 ? typedPath : typedPath.slice(lastSlash + 1);
  const triggerStart = cursor - filterPrefix.length;

  // If user typed `.` or `..` without trailing slash, offer `./` or `../` immediately
  if (lastSlash === -1 && (typedPath === '.' || typedPath === '..')) {
    const slashText = `${typedPath}/`;
    return {
      triggerStart: cursor - typedPath.length,
      query: typedPath,
      items: [
        {
          id: `path_dir_${slashText}`,
          label: slashText,
          insertText: slashText,
          kind: 'module',
          detail: typedPath === '.' ? 'Current folder' : 'Parent folder',
          documentation: `Browse files inside ${slashText}`,
          retriggerCompletion: true,
        },
      ],
    };
  }

  const targetSegments = resolveDirSegments(currentDir, dirPart || './');
  const targetDir = targetSegments.join('/');
  const targetPrefix = targetDir ? `${targetDir}/` : '';

  const folderNames = new Set<string>();
  const directFiles: FileWithPath[] = [];

  for (const f of files) {
    const normPath = normalizePosixPath(f.path);
    if (normPath === normCurrent) continue;
    if (targetPrefix && !normPath.startsWith(targetPrefix)) continue;

    const remainder = targetPrefix ? normPath.slice(targetPrefix.length) : normPath;
    if (!remainder) continue;

    const slashIdx = remainder.indexOf('/');
    if (slashIdx !== -1) {
      folderNames.add(remainder.slice(0, slashIdx));
    } else {
      directFiles.push(f);
    }
  }

  const stripJsTsExt =
    (language === 'typescript' || language === 'javascript') &&
    /\b(?:from|import|require)\s*\(?\s*$/.test(beforeQuote);

  const qLower = filterPrefix.toLowerCase();
  const items: CompletionItem[] = [];

  // Parent directory navigation if not already at workspace root
  if (targetSegments.length > 0 && (!qLower || '..'.startsWith(qLower))) {
    items.push({
      id: 'path_parent_dir',
      label: '../',
      insertText: '../',
      kind: 'module',
      detail: 'Parent folder',
      documentation: 'Navigate up one directory level.',
      retriggerCompletion: true,
    });
  }

  // Immediate subfolders
  Array.from(folderNames)
    .sort((a, b) => a.localeCompare(b))
    .forEach((folder) => {
      if (qLower && !folder.toLowerCase().includes(qLower)) return;
      items.push({
        id: `path_folder_${targetPrefix}${folder}`,
        label: `${folder}/`,
        insertText: `${folder}/`,
        kind: 'module',
        detail: `Folder · /${targetPrefix}${folder}`,
        documentation: `Open folder ${folder}/ to browse files inside.`,
        retriggerCompletion: true,
      });
    });

  // Immediate files
  directFiles
    .sort((a, b) => a.name.localeCompare(b.name))
    .forEach((f) => {
      if (qLower && !f.name.toLowerCase().includes(qLower)) return;
      const insertName = stripJsTsExt ? f.name.replace(/\.(tsx|ts|jsx|js)$/i, '') : f.name;
      items.push({
        id: `path_file_${f.id}`,
        label: f.name,
        insertText: insertName,
        kind: 'property',
        detail: f.path,
        documentation: `Workspace file (${f.language.toUpperCase()}): ${f.path}`,
        fileId: f.id,
      });
    });

  if (items.length === 0) return null;
  return {
    triggerStart,
    query: filterPrefix,
    items: items.slice(0, 14),
  };
}

// ── EMMET EXPANSION (HTML / JSX / TSX / CSS) ──────────────────────────────────────────────

const CSS_EMMET_MAP: Record<string, { css: string; desc: string }> = {
  df: { css: 'display: flex;', desc: 'Flexbox container' },
  dg: { css: 'display: grid;', desc: 'CSS Grid container' },
  db: { css: 'display: block;', desc: 'Block display' },
  dib: { css: 'display: inline-block;', desc: 'Inline-block display' },
  dn: { css: 'display: none;', desc: 'Hide element' },
  jcc: { css: 'justify-content: center;', desc: 'Center main axis' },
  jcsb: { css: 'justify-content: space-between;', desc: 'Space between items' },
  jcfe: { css: 'justify-content: flex-end;', desc: 'Align main axis end' },
  aic: { css: 'align-items: center;', desc: 'Center cross axis' },
  aifs: { css: 'align-items: flex-start;', desc: 'Align cross axis start' },
  fdc: { css: 'flex-direction: column;', desc: 'Vertical flex direction' },
  fdr: { css: 'flex-direction: row;', desc: 'Horizontal flex direction' },
  fw: { css: 'flex-wrap: wrap;', desc: 'Wrap flex children' },
  posr: { css: 'position: relative;', desc: 'Relative positioning' },
  posa: { css: 'position: absolute;', desc: 'Absolute positioning' },
  posf: { css: 'position: fixed;', desc: 'Fixed positioning' },
  poss: { css: 'position: sticky;', desc: 'Sticky positioning' },
  oh: { css: 'overflow: hidden;', desc: 'Hide overflow' },
  oa: { css: 'overflow: auto;', desc: 'Auto scroll overflow' },
  cp: { css: 'cursor: pointer;', desc: 'Pointer cursor' },
  tac: { css: 'text-align: center;', desc: 'Center text' },
  w100: { css: 'width: 100%;', desc: 'Full width' },
  h100: { css: 'height: 100%;', desc: 'Full height' },
  bg: { css: 'background: ;', desc: 'Background shorthand' },
  bgc: { css: 'background-color: ;', desc: 'Background color' },
  c: { css: 'color: ;', desc: 'Foreground text color' },
  m0a: { css: 'margin: 0 auto;', desc: 'Center block horizontally' },
  bd: { css: 'border: 1px solid ;', desc: '1px solid border' },
  bdrs: { css: 'border-radius: ;', desc: 'Border radius' },
  bxsh: { css: 'box-shadow: 0 4px 16px rgba(0, 0, 0, 0.16);', desc: 'Drop shadow' },
  trs: { css: 'transition: all 150ms ease;', desc: 'Smooth transition' },
  tdn: { css: 'text-decoration: none;', desc: 'Remove text underline' },
  tt: { css: 'text-transform: uppercase;', desc: 'Uppercase text' },
  op: { css: 'opacity: ;', desc: 'Element opacity' },
  z: { css: 'z-index: ;', desc: 'Stacking z-index' },
  lh: { css: 'line-height: 1.5;', desc: 'Line height' },
  gtc: { css: 'grid-template-columns: repeat(3, 1fr);', desc: 'Grid template columns' },
  pi: { css: 'place-items: center;', desc: 'Center grid items' },
};

const VOID_HTML_TAGS = new Set(['img', 'input', 'br', 'hr', 'meta', 'link', 'source']);

const EMMET_TAG_PRESETS: Record<string, { html: string; cursorBack?: number; desc: string }> = {
  '!': {
    html:
      '<!DOCTYPE html>\n<html lang="en">\n<head>\n  <meta charset="UTF-8" />\n  <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n  <title>Document</title>\n</head>\n<body>\n  \n</body>\n</html>',
    cursorBack: 16,
    desc: 'HTML5 document boilerplate',
  },
  'html:5': {
    html:
      '<!DOCTYPE html>\n<html lang="en">\n<head>\n  <meta charset="UTF-8" />\n  <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n  <title>Document</title>\n</head>\n<body>\n  \n</body>\n</html>',
    cursorBack: 16,
    desc: 'HTML5 document boilerplate',
  },
  'style': { html: '<style>\n  \n</style>', cursorBack: 9, desc: 'Embedded CSS stylesheet' },
  'script': { html: '<script>\n  \n</script>', cursorBack: 10, desc: 'Embedded JavaScript block' },
  'input:text': { html: '<input type="text" name="" id="" />', cursorBack: 14, desc: 'Text input element' },
  'input:email': { html: '<input type="email" name="" id="" />', cursorBack: 14, desc: 'Email input element' },
  'input:password': { html: '<input type="password" name="" id="" />', cursorBack: 14, desc: 'Password input element' },
  'input:checkbox': { html: '<input type="checkbox" name="" id="" />', cursorBack: 14, desc: 'Checkbox input element' },
  'a:link': { html: '<a href="https://"></a>', cursorBack: 6, desc: 'External hyperlink' },
  'link:css': { html: '<link rel="stylesheet" href="style.css" />', cursorBack: 4, desc: 'External stylesheet link' },
  'script:src': { html: '<script src=""></script>', cursorBack: 11, desc: 'External script tag' },
};

function expandSingleEmmetAtom(atom: string, isJsx: boolean): string | null {
  if (!atom) return null;
  const multMatch = atom.match(/^(.+)\*(\d{1,2})$/);
  const base = multMatch ? multMatch[1] : atom;
  const count = multMatch ? Math.max(1, Math.min(20, parseInt(multMatch[2], 10))) : 1;

  const preset = EMMET_TAG_PRESETS[base];
  if (preset) {
    return Array.from({ length: count }, () => preset.html).join('\n');
  }

  // Extract optional `{text}` and `[attrs]` from atom: e.g. `a.btn[href="#"]{Click $}`
  let work = base;
  let textContent = '';
  const textM = work.match(/\{([^{}]*)\}$/);
  if (textM) {
    textContent = textM[1];
    work = work.slice(0, textM.index);
  }
  let extraAttrs = '';
  const attrM = work.match(/\[([^\]]+)\]$/);
  if (attrM) {
    extraAttrs = ` ${attrM[1].trim()}`;
    work = work.slice(0, attrM.index);
  }

  // Parse tag#id.class1.class2
  const m = work.match(/^([a-z][a-z0-9-]*)?(#[a-zA-Z0-9_-]+)?((?:\.[a-zA-Z0-9_-]+)*)$/);
  if (!m) return null;
  const tag = m[1] || (m[2] || m[3] ? 'div' : '');
  if (!tag) return null;

  const idAttr = m[2] ? ` id="${m[2].slice(1)}"` : '';
  const classList = m[3] ? m[3].slice(1).split('.').filter(Boolean).join(' ') : '';
  const classAttr = classList ? ` ${isJsx ? 'className' : 'class'}="${classList}"` : '';

  return Array.from({ length: count }, (_, idx) => {
    const n = String(idx + 1);
    const idFinal = idAttr.replace(/\$/g, n);
    const classFinal = classAttr.replace(/\$/g, n);
    const attrsFinal = extraAttrs.replace(/\$/g, n);
    const textFinal = textContent.replace(/\$/g, n);
    return VOID_HTML_TAGS.has(tag)
      ? `<${tag}${idFinal}${classFinal}${attrsFinal} />`
      : `<${tag}${idFinal}${classFinal}${attrsFinal}>${textFinal}</${tag}>`;
  }).join('\n');
}

export function expandEmmetAbbreviation(
  abbr: string,
  language: CodeLanguage
): { expanded: string; cursorBack: number; description: string } | null {
  const clean = abbr.trim();
  if (!clean) return null;

  if (language === 'css') {
    const exact = CSS_EMMET_MAP[clean];
    if (exact) {
      return {
        expanded: exact.css,
        cursorBack: exact.css.endsWith(' ;') ? 1 : 0,
        description: `Emmet CSS · ${exact.desc}`,
      };
    }
    // Numeric CSS shortcuts: p16 -> padding: 16px;, m8 -> margin: 8px;, g12 -> gap: 12px;, br6 -> border-radius: 6px;
    const numMatch = clean.match(/^(p|m|mt|mb|ml|mr|pt|pb|pl|pr|g|br|fz|fw|w|h)(\d{1,4})(p|r|v)?$/);
    if (numMatch) {
      const propMap: Record<string, string> = {
        p: 'padding',
        m: 'margin',
        mt: 'margin-top',
        mb: 'margin-bottom',
        ml: 'margin-left',
        mr: 'margin-right',
        pt: 'padding-top',
        pb: 'padding-bottom',
        pl: 'padding-left',
        pr: 'padding-right',
        g: 'gap',
        br: 'border-radius',
        fz: 'font-size',
        fw: 'font-weight',
        w: 'width',
        h: 'height',
      };
      const prop = propMap[numMatch[1]];
      const val = numMatch[2];
      const unit =
        numMatch[1] === 'fw' || val === '0'
          ? ''
          : numMatch[3] === 'p'
            ? '%'
            : numMatch[3] === 'r'
              ? 'rem'
              : 'px';
      const css = `${prop}: ${val}${unit};`;
      return { expanded: css, cursorBack: 0, description: `Emmet CSS · ${css}` };
    }
    return null;
  }

  if (language !== 'html' && language !== 'typescript' && language !== 'javascript') {
    return null;
  }

  const isJsx = language === 'typescript' || language === 'javascript';

  if (EMMET_TAG_PRESETS[clean]) {
    const p = EMMET_TAG_PRESETS[clean];
    return {
      expanded: p.html,
      cursorBack: p.cursorBack ?? 0,
      description: `Emmet · ${p.desc}`,
    };
  }

  // Require an Emmet operator (`.`, `#`, `>`, `+`, `*`, `{`, `[`) in TS/JS so normal words don't spam Emmet
  const hasEmmetOperator = /[.#>+*:{[\]]/.test(clean);
  if (isJsx && !hasEmmetOperator) return null;
  if (
    language === 'html' &&
    !hasEmmetOperator &&
    !/^(?:html|head|body|title|meta|link|style|script|div|span|section|header|footer|main|nav|article|aside|ul|ol|li|button|form|input|label|textarea|select|option|fieldset|legend|h[1-6]|p|a|img|table|thead|tbody|tfoot|tr|td|th|svg|canvas|video|audio|iframe|figure|figcaption|code|pre|blockquote|strong|em|small|details|summary|dialog|template|br|hr)$/.test(clean)
  ) {
    return null;
  }

  // Handle `parent>child` nesting and `a+b` siblings
  const chain = clean.split('>');
  if (chain.length > 4) return null;

  const expandSiblings = (expr: string): string | null => {
    const parts = expr.split('+');
    const expandedParts: string[] = [];
    for (const part of parts) {
      const atom = expandSingleEmmetAtom(part, isJsx);
      if (!atom) return null;
      expandedParts.push(atom);
    }
    return expandedParts.join('\n');
  };

  let inner = expandSiblings(chain[chain.length - 1]);
  if (!inner) return null;

  for (let i = chain.length - 2; i >= 0; i--) {
    const wrapper = expandSingleEmmetAtom(chain[i], isJsx);
    if (!wrapper) return null;
    const closeIdx = wrapper.lastIndexOf('</');
    if (closeIdx === -1) return null;
    const indented = inner
      .split('\n')
      .map((l) => `  ${l}`)
      .join('\n');
    inner = `${wrapper.slice(0, closeIdx)}\n${indented}\n${wrapper.slice(closeIdx)}`;
  }

  const firstCloseTag = inner.indexOf('></');
  const cursorBack = firstCloseTag !== -1 ? inner.length - (firstCloseTag + 1) : 0;

  return {
    expanded: inner,
    cursorBack,
    description: `Emmet · ${inner.replace(/\n/g, ' ').slice(0, 72)}`,
  };
}

export function getEmmetCompletion(
  lineBefore: string,
  cursor: number,
  language: CodeLanguage
): { triggerStart: number; query: string; item: CompletionItem } | null {
  const m =
    language === 'css'
      ? lineBefore.match(/(?:^|[\s;{"'])([a-z]{1,4}\d{0,4}[prv]?)$/)
      : lineBefore.match(/(?:^|[\s(])(!|(?:[a-zA-Z.#])(?:[a-zA-Z0-9._#>*+:-]|\{[^{}]*\}|\[[^\]]*\])*)$/);
  if (!m) return null;

  const abbr = m[1];
  const res = expandEmmetAbbreviation(abbr, language);
  if (!res) return null;

  const preset = EMMET_TAG_PRESETS[abbr];
  return {
    triggerStart: cursor - abbr.length,
    query: abbr,
    item: {
      id: `emmet_${abbr}`,
      label: abbr,
      insertText: res.expanded,
      cursorBack: res.cursorBack,
      kind: 'snippet',
      detail: preset ? preset.desc : 'Emmet',
      documentation: res.expanded,
    },
  };
}

// ── TS / JS AUTO-IMPORT RESOLUTION & INSERTION ────────────────────────────────────────────

export function parseActiveTsJsImports(content: string): Set<string> {
  const imported = new Set<string>();
  const namedRe = /import\s+(?:type\s+)?\{([^}]+)\}\s+from\s+['"][^'"]+['"]/g;
  let m: RegExpExecArray | null;
  while ((m = namedRe.exec(content)) !== null) {
    m[1].split(',').forEach((part) => {
      const clean = part.trim().replace(/^type\s+/, '');
      const alias = clean.split(/\s+as\s+/).pop()?.trim();
      if (alias && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(alias)) imported.add(alias);
    });
  }
  const defRe = /import\s+(?:type\s+)?([A-Za-z_$][A-Za-z0-9_$]*)\s+from\s+['"][^'"]+['"]/g;
  while ((m = defRe.exec(content)) !== null) {
    imported.add(m[1]);
  }
  return imported;
}

export function computeRelativeModulePath(fromFilePath: string, toFilePath: string): string {
  const fromParts = normalizePosixPath(fromFilePath).split('/');
  fromParts.pop(); // drop current filename
  const toParts = normalizePosixPath(toFilePath).split('/');
  const toFile = (toParts.pop() ?? '').replace(/\.(tsx|ts|jsx|js)$/i, '');

  let common = 0;
  while (common < fromParts.length && common < toParts.length && fromParts[common] === toParts[common]) {
    common++;
  }
  const ups = fromParts.length - common;
  const prefix = ups === 0 ? './' : '../'.repeat(ups);
  const rest = [...toParts.slice(common), toFile].filter(Boolean).join('/');
  return `${prefix}${rest}`;
}

export function insertAutoImportIntoTsJs(
  source: string,
  importStmt: string,
  cursorOffset: number
): { nextText: string; cursorDelta: number } {
  const cleanStmt = importStmt.trim();
  const namedM = cleanStmt.match(/^import\s+\{\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*\}\s+from\s+(['"][^'"]+['"]);?$/);
  const activeImports = parseActiveTsJsImports(source);
  if (namedM && activeImports.has(namedM[1])) {
    return { nextText: source, cursorDelta: 0 };
  }

  const lines = source.split('\n');

  // Try merging into an existing single-line `import { ... } from '<same-path>';`
  if (namedM) {
    const sym = namedM[1];
    const modLiteral = namedM[2];
    const modPath = modLiteral.slice(1, -1).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    let offset = 0;
    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i];
      const existing = ln.match(new RegExp(`^(import\\s+(?:type\\s+)?\\{)([^}]+)(\\}\\s+from\\s+['"]${modPath}['"];?)$`));
      if (existing) {
        const inner = existing[2].trim();
        const nextInner = inner ? `${inner}, ${sym}` : sym;
        const updatedLine = `${existing[1]} ${nextInner} ${existing[3]}`;
        const delta = updatedLine.length - ln.length;
        lines[i] = updatedLine;
        return {
          nextText: lines.join('\n'),
          cursorDelta: offset + ln.length <= cursorOffset ? delta : 0,
        };
      }
      offset += ln.length + 1;
    }
  }

  // Insert right after the last top-level import line
  let lastImportLine = -1;
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (!t || t.startsWith('//') || t.startsWith('/*') || t.startsWith('*')) continue;
    if (t.startsWith('import ')) {
      lastImportLine = i;
      continue;
    }
    break;
  }

  let insertCharOffset = 0;
  let insertionText = '';
  if (lastImportLine !== -1) {
    for (let i = 0; i <= lastImportLine; i++) insertCharOffset += lines[i].length + 1;
    insertionText = `${cleanStmt}\n`;
  } else {
    insertionText = `${cleanStmt}\n`;
  }

  const nextText = source.slice(0, insertCharOffset) + insertionText + source.slice(insertCharOffset);
  return {
    nextText,
    cursorDelta: insertCharOffset <= cursorOffset ? insertionText.length : 0,
  };
}

// ── QUICK-FIX CODE ACTIONS (`Ctrl+.`) ─────────────────────────────────────────────────────

export interface QuickFixAction {
  id: string;
  title: string;
  detail: string;
  apply: () => { nextText: string; nextCursor: number; toast: string };
}

function removeUnusedPythonImportOnLine(source: string, line1Based: number, symbol: string): string {
  const lines = source.split('\n');
  const idx = line1Based - 1;
  const line = lines[idx];
  if (line === undefined) return source;

  const trimmed = line.trim();
  // `from mod import a, b, c`
  const fromM = line.match(/^(\s*from\s+\S+\s+import\s+)(.+)$/);
  if (fromM) {
    const parts = fromM[2]
      .split(',')
      .map((p) => p.trim())
      .filter((p) => {
        const alias = p.split(/\s+as\s+/).pop()?.trim();
        return alias !== symbol;
      });
    if (parts.length === 0) {
      lines.splice(idx, 1);
    } else {
      lines[idx] = `${fromM[1]}${parts.join(', ')}`;
    }
    return lines.join('\n');
  }

  // `import a, b`
  const impM = line.match(/^(\s*import\s+)(.+)$/);
  if (impM) {
    const parts = impM[2]
      .split(',')
      .map((p) => p.trim())
      .filter((p) => {
        const bound = p.split(/\s+as\s+/).pop()?.split('.')[0]?.trim();
        return bound !== symbol;
      });
    if (parts.length === 0) {
      lines.splice(idx, 1);
    } else {
      lines[idx] = `${impM[1]}${parts.join(', ')}`;
    }
    return lines.join('\n');
  }

  if (trimmed === symbol || trimmed === `${symbol},`) {
    lines.splice(idx, 1);
    return lines.join('\n');
  }
  return source;
}

const JSON_PKG_TYPO_MAP: Record<string, string> = {
  nmae: 'name', naem: 'name', verison: 'version', vesion: 'version',
  script: 'scripts', scritps: 'scripts', scirpts: 'scripts',
  dependecies: 'dependencies', dependancies: 'dependencies', dependencis: 'dependencies', depndencies: 'dependencies',
  devdependecies: 'devDependencies', devdependancies: 'devDependencies', devdepndencies: 'devDependencies', devdependency: 'devDependencies',
  peerdependecies: 'peerDependencies', autor: 'author', licnese: 'license',
  respository: 'repository', homepge: 'homepage', descripiton: 'description',
  mian: 'main', keywrds: 'keywords',
};

const JS_TS_TYPO_MAP: Record<string, string> = {
  funtion: 'function', funciton: 'function', retrun: 'return', reutrn: 'return',
  improt: 'import', ipmort: 'import', exprot: 'export', cosnt: 'const', cnst: 'const',
  asycn: 'async', awiat: 'await', defualt: 'default', documnet: 'document',
};

const LUA_NS_TYPO_MAP: Record<string, string> = {
  minforge: 'mindforge', mindforg: 'mindforge', midnforge: 'mindforge', mndforge: 'mindforge',
  vm: 'vim', vmi: 'vim', vimn: 'vim',
  op: 'opt', ot: 'opt', otp: 'opt', optt: 'opt',
};

function replaceLineAt(source: string, line1Based: number, transform: (line: string) => string): string {
  const lines = source.split('\n');
  const idx = line1Based - 1;
  if (idx < 0 || idx >= lines.length) return source;
  lines[idx] = transform(lines[idx]);
  return lines.join('\n');
}

function getUniversalQuickFixes(
  source: string,
  cursor: number,
  line1Based: number,
  language: CodeLanguage,
  lineDiags: CodeDiagnostic[]
): QuickFixAction[] {
  const actions: QuickFixAction[] = [];

  for (const diag of lineDiags) {
    // JSON & package.json fixes
    if (language === 'json' || diag.source === 'json') {
      if (diag.code === 'JSON-TRAILING-COMMA') {
        actions.push({
          id: `fix_json_trail_${diag.line}`,
          title: 'Remove trailing comma',
          detail: `JSON · Line ${diag.line}`,
          apply: () => {
            const nextText = replaceLineAt(source, diag.line, (ln) => ln.replace(/,(\s*)$/, '$1').replace(/,(\s*[\]}])/, '$1'));
            return { nextText, nextCursor: Math.max(0, Math.min(nextText.length, cursor)), toast: 'Removed trailing comma' };
          },
        });
      }
      if (diag.code === 'JSON-COMMA') {
        const targetLine = diag.line > 1 ? diag.line - 1 : diag.line;
        actions.push({
          id: `fix_json_comma_${diag.line}`,
          title: `Insert missing comma at end of line ${targetLine}`,
          detail: `JSON · Line ${targetLine}`,
          apply: () => {
            const lines = source.split('\n');
            let idx = targetLine - 1;
            while (idx > 0 && !lines[idx].trim()) idx--;
            if (lines[idx] !== undefined && !lines[idx].trimEnd().endsWith(',') && !lines[idx].trimEnd().endsWith('{') && !lines[idx].trimEnd().endsWith('[')) {
              lines[idx] = lines[idx].replace(/\s*$/, '') + ',';
            }
            const nextText = lines.join('\n');
            return { nextText, nextCursor: Math.max(0, Math.min(nextText.length, cursor + 1)), toast: 'Inserted missing comma' };
          },
        });
      }
      if (diag.code === 'JSON-KEY-QUOTE' && diag.symbol) {
        const key = diag.symbol;
        actions.push({
          id: `fix_json_quote_${diag.line}_${key}`,
          title: `Quote JSON key "${key}"`,
          detail: `JSON · Line ${diag.line}`,
          apply: () => {
            const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const nextText = replaceLineAt(source, diag.line, (ln) => ln.replace(new RegExp(`(?<!")\\b${escaped}\\b(?!")`), `"${key}"`));
            return { nextText, nextCursor: Math.max(0, Math.min(nextText.length, cursor + 2)), toast: `Quoted key "${key}"` };
          },
        });
      }
      if (diag.code === 'JSON-COLON') {
        actions.push({
          id: `fix_json_colon_${diag.line}`,
          title: 'Insert missing colon (:)',
          detail: `JSON · Line ${diag.line}`,
          apply: () => {
            const nextText = replaceLineAt(source, diag.line, (ln) => ln.replace(/^(\s*"[^"]+"\s*)(.+)$/, '$1: $2'));
            return { nextText, nextCursor: Math.max(0, Math.min(nextText.length, cursor + 2)), toast: 'Inserted missing colon' };
          },
        });
      }
      if (diag.code === 'PKG-TYPO' && diag.symbol) {
        const fixed = JSON_PKG_TYPO_MAP[diag.symbol.toLowerCase()];
        if (fixed) {
          actions.push({
            id: `fix_pkg_typo_${diag.line}_${diag.symbol}`,
            title: `Rename "${diag.symbol}" to "${fixed}"`,
            detail: `package.json · Line ${diag.line}`,
            apply: () => {
              const nextText = replaceLineAt(source, diag.line, (ln) => ln.replace(`"${diag.symbol}"`, `"${fixed}"`));
              return { nextText, nextCursor: Math.max(0, Math.min(nextText.length, cursor)), toast: `Renamed to "${fixed}"` };
            },
          });
        }
      }
    }

    // Lua / init.lua fixes
    if (language === 'lua' || diag.source === 'lua') {
      if (diag.message.includes('"==="')) {
        actions.push({
          id: `fix_lua_eq_${diag.line}`,
          title: 'Replace "===" with "=="',
          detail: `Lua · Line ${diag.line}`,
          apply: () => {
            const nextText = replaceLineAt(source, diag.line, (ln) => ln.replace('===', '=='));
            return { nextText, nextCursor: Math.max(0, Math.min(nextText.length, cursor)), toast: 'Replaced === with ==' };
          },
        });
      }
      if (diag.message.includes('"!="')) {
        actions.push({
          id: `fix_lua_neq_${diag.line}`,
          title: 'Replace "!=" with "~="',
          detail: `Lua · Line ${diag.line}`,
          apply: () => {
            const nextText = replaceLineAt(source, diag.line, (ln) => ln.replace('!=', '~='));
            return { nextText, nextCursor: Math.max(0, Math.min(nextText.length, cursor)), toast: 'Replaced != with ~=' };
          },
        });
      }
      if (diag.symbol) {
        const fixedNs = LUA_NS_TYPO_MAP[diag.symbol.toLowerCase()];
        if (fixedNs) {
          const isOpt = diag.symbol.toLowerCase() === 'op' || diag.symbol.toLowerCase() === 'ot' || diag.symbol.toLowerCase() === 'otp' || diag.symbol.toLowerCase() === 'optt';
          actions.push({
            id: `fix_lua_ns_${diag.line}_${diag.symbol}`,
            title: isOpt ? `Change "vim.${diag.symbol}" to "vim.opt"` : `Change "${diag.symbol}" to "${fixedNs}"`,
            detail: `Lua · Line ${diag.line}`,
            apply: () => {
              const nextText = replaceLineAt(source, diag.line, (ln) =>
                isOpt
                  ? ln.replace(new RegExp(`vim\\.${diag.symbol}\\.`), 'vim.opt.')
                  : ln.replace(new RegExp(`\\b${diag.symbol}\\b`), fixedNs)
              );
              return { nextText, nextCursor: Math.max(0, Math.min(nextText.length, cursor)), toast: `Fixed to ${isOpt ? 'vim.opt' : fixedNs}` };
            },
          });
        }
      }
    }

    // JS / TS fixes
    if (language === 'javascript' || language === 'typescript' || diag.source === 'js' || diag.source === 'ts') {
      if (diag.symbol === 'console.lg') {
        actions.push({
          id: `fix_jsts_log_${diag.line}`,
          title: 'Change "console.lg" to "console.log"',
          detail: `Line ${diag.line}`,
          apply: () => {
            const nextText = replaceLineAt(source, diag.line, (ln) => ln.replace(/\bconsole\.lg\b/, 'console.log'));
            return { nextText, nextCursor: Math.max(0, Math.min(nextText.length, cursor + 1)), toast: 'Fixed console.log' };
          },
        });
      } else if (diag.symbol && JS_TS_TYPO_MAP[diag.symbol]) {
        const fixed = JS_TS_TYPO_MAP[diag.symbol];
        actions.push({
          id: `fix_jsts_typo_${diag.line}_${diag.symbol}`,
          title: `Change "${diag.symbol}" to "${fixed}"`,
          detail: `Line ${diag.line}`,
          apply: () => {
            const nextText = replaceLineAt(source, diag.line, (ln) => ln.replace(new RegExp(`\\b${diag.symbol}\\b`), fixed));
            return { nextText, nextCursor: Math.max(0, Math.min(nextText.length, cursor)), toast: `Changed to "${fixed}"` };
          },
        });
      }
    }

    // CSS missing semicolon
    if ((language === 'css' || diag.source === 'css') && diag.message.toLowerCase().includes('missing semicolon')) {
      actions.push({
        id: `fix_css_semi_${diag.line}`,
        title: 'Add missing semicolon (;)',
        detail: `CSS · Line ${diag.line}`,
        apply: () => {
          const nextText = replaceLineAt(source, diag.line, (ln) => (ln.trimEnd().endsWith(';') ? ln : `${ln.trimEnd()};`));
          return { nextText, nextCursor: Math.max(0, Math.min(nextText.length, cursor + 1)), toast: 'Added semicolon' };
        },
      });
    }
  }

  return actions;
}

export function getQuickFixesAtLine(
  source: string,
  cursor: number,
  line1Based: number,
  language: CodeLanguage,
  diagnostics: CodeDiagnostic[],
  files: FileWithPath[]
): QuickFixAction[] {
  const lineDiags = diagnostics.filter((d) => d.line === line1Based);
  if (language !== 'python') {
    return getUniversalQuickFixes(source, cursor, line1Based, language, lineDiags);
  }

  const actions: QuickFixAction[] = [];

  for (const diag of lineDiags) {
    if (diag.code === 'F821' && diag.symbol) {
      const sym = diag.symbol;
      const stdlibStmt = PYTHON_KNOWN_AUTO_IMPORTS[sym];
      if (stdlibStmt) {
        actions.push({
          id: `fix_imp_std_${sym}`,
          title: `Add import: ${stdlibStmt}`,
          detail: 'Auto-import from stdlib',
          apply: () => {
            const res = insertAutoImportIntoPython(source, stdlibStmt, cursor);
            return {
              nextText: res.nextText,
              nextCursor: Math.max(0, Math.min(res.nextText.length, cursor + res.cursorDelta)),
              toast: `Added ${stdlibStmt}`,
            };
          },
        });
      }
      // Also check workspace Python files exporting `def <sym>` or `class <sym>`
      const symDefRe = new RegExp(`^(?:async\\s+)?(?:def|class)\\s+${sym}\\b`, 'm');
      for (const f of files) {
        if (f.language !== 'python' || f.content === source) continue;
        if (symDefRe.test(f.content)) {
          const modStem = f.name.replace(/\.py$/i, '');
          if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(modStem)) {
            const stmt = `from ${modStem} import ${sym}`;
            actions.push({
              id: `fix_imp_ws_${f.id}_${sym}`,
              title: `Add import: ${stmt}`,
              detail: `From ${f.path}`,
              apply: () => {
                const res = insertAutoImportIntoPython(source, stmt, cursor);
                return {
                  nextText: res.nextText,
                  nextCursor: Math.max(0, Math.min(res.nextText.length, cursor + res.cursorDelta)),
                  toast: `Added ${stmt}`,
                };
              },
            });
          }
        }
      }
    }

    if (diag.code === 'F401' && diag.symbol) {
      const sym = diag.symbol;
      actions.push({
        id: `fix_rm_unused_${diag.line}_${sym}`,
        title: `Remove unused import '${sym}'`,
        detail: `Line ${diag.line}`,
        apply: () => {
          const nextText = removeUnusedPythonImportOnLine(source, diag.line, sym);
          return {
            nextText,
            nextCursor: Math.max(0, Math.min(nextText.length, cursor)),
            toast: `Removed unused import '${sym}'`,
          };
        },
      });
    }

    if (diag.code === 'E711') {
      actions.push({
        id: `fix_e711_${diag.line}`,
        title: "Replace with 'is None' / 'is not None'",
        detail: `PEP 8 · Line ${diag.line}`,
        apply: () => {
          const lines = source.split('\n');
          const idx = diag.line - 1;
          if (lines[idx] !== undefined) {
            lines[idx] = lines[idx]
              .replace(/==\s*None\b/g, 'is None')
              .replace(/!=\s*None\b/g, 'is not None');
          }
          const nextText = lines.join('\n');
          return {
            nextText,
            nextCursor: Math.max(0, Math.min(nextText.length, cursor)),
            toast: 'Updated None comparison',
          };
        },
      });
    }

    if (diag.code === 'E722') {
      actions.push({
        id: `fix_e722_${diag.line}`,
        title: "Change bare 'except:' to 'except Exception:'",
        detail: `Line ${diag.line}`,
        apply: () => {
          const lines = source.split('\n');
          const idx = diag.line - 1;
          if (lines[idx] !== undefined) {
            lines[idx] = lines[idx].replace(/except\s*:/, 'except Exception:');
          }
          const nextText = lines.join('\n');
          return {
            nextText,
            nextCursor: Math.max(0, Math.min(nextText.length, cursor)),
            toast: 'Updated bare except clause',
          };
        },
      });
    }
  }

  // If multiple unused imports exist in the file, offer 1-click "Remove all unused imports"
  const allUnused = diagnostics.filter((d) => d.code === 'F401' && d.symbol);
  if (allUnused.length >= 2) {
    actions.push({
      id: 'fix_rm_all_unused',
      title: `Remove all unused imports (${allUnused.length})`,
      detail: 'Organize imports in file',
      apply: () => {
        let nextText = source;
        // Remove from bottom to top so earlier line numbers remain valid
        const sorted = [...allUnused].sort((a, b) => b.line - a.line);
        for (const u of sorted) {
          if (u.symbol) nextText = removeUnusedPythonImportOnLine(nextText, u.line, u.symbol);
        }
        return {
          nextText,
          nextCursor: Math.max(0, Math.min(nextText.length, cursor)),
          toast: `Removed ${allUnused.length} unused imports`,
        };
      },
    });
  }

  return actions;
}
