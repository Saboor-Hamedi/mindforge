/**
 * @file src/features/editor/utils/symbolHoverDocs.ts
 * @description Zero-latency rich hover documentation engine for MindForge IDE.
 * Extracts structured JSDoc / TSDoc (`/** ... *\/`), Python docstrings (`"""..."""`),
 * Rust doc comments (`///` / `//!`), Lua EmmyLua docs (`---`), JSON schema docs,
 * and workspace import-path / file overview cards without needing an external LSP server.
 */
import type { CodeLanguage, FileWithPath } from '../../../types';
import { getBuiltinHoverInfo } from './builtinHover';
import { getJsonHoverInfo } from './jsonIntelligence';

export interface HoverParamDoc {
  name: string;
  type?: string;
  description: string;
}

export interface HoverTagDoc {
  tag: string;
  value: string;
}

export interface RichHoverInfo {
  symbol: string;
  kind:
    | 'function'
    | 'class'
    | 'type'
    | 'variable'
    | 'method'
    | 'module'
    | 'property'
    | 'file'
    | 'json'
    | 'builtin';
  signature: string;
  signatureLang?: string;
  summary?: string;
  params?: HoverParamDoc[];
  returns?: string;
  example?: string;
  deprecated?: string;
  tags?: HoverTagDoc[];
  sourcePath?: string;
  sourceLine?: number;
  targetFileId?: string;
  targetOffset?: number;
  serverId: string;
  rawText: string;
}

interface ParsedDocBlock {
  summary: string;
  params: HoverParamDoc[];
  returns?: string;
  example?: string;
  deprecated?: string;
  tags: HoverTagDoc[];
}

const MAX_SCAN_FILE_CHARS = 350_000;

function escapeRx(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizePosix(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\/+/, '');
}

/**
 * Parses a raw JSDoc / TSDoc block (`/** ... *\/`) into structured prose,
 * `@param`, `@returns`, `@example`, `@deprecated`, and auxiliary tags.
 */
export function parseJsDocBlock(rawBlock: string): ParsedDocBlock {
  const cleanedLines = rawBlock
    .replace(/^\/\*\*?/, '')
    .replace(/\*\/$/, '')
    .split('\n')
    .map((ln) => ln.replace(/^\s*\*\s?/, '').trimEnd());

  const summaryLines: string[] = [];
  const params: HoverParamDoc[] = [];
  const tags: HoverTagDoc[] = [];
  let returns: string | undefined;
  let deprecated: string | undefined;
  const exampleLines: string[] = [];

  let activeSection: 'summary' | 'example' | 'param' | 'returns' | 'tag' = 'summary';

  for (const rawLine of cleanedLines) {
    const trimmed = rawLine.trim();

    const tagMatch = trimmed.match(/^@([a-zA-Z0-9_-]+)(?:\s+(.*))?$/);
    if (tagMatch) {
      const tag = tagMatch[1].toLowerCase();
      const rest = (tagMatch[2] ?? '').trim();

      if (tag === 'param' || tag === 'arg' || tag === 'argument') {
        activeSection = 'param';
        const pm = rest.match(/^(?:\{([^}]+)\}\s+)?(\[?[A-Za-z0-9_$.=]+\]?)(?:\s*[-–:]?\s*(.*))?$/);
        if (pm) {
          params.push({
            name: pm[2],
            type: pm[1]?.trim(),
            description: (pm[3] ?? '').trim(),
          });
        }
        continue;
      }
      if (tag === 'returns' || tag === 'return') {
        activeSection = 'returns';
        const rm = rest.match(/^(?:\{([^}]+)\}\s+)?(.*)$/);
        const rType = rm?.[1]?.trim();
        const rDesc = (rm?.[2] ?? rest).trim();
        returns = rType ? (rDesc ? `${rType} — ${rDesc}` : rType) : rDesc;
        continue;
      }
      if (tag === 'example') {
        activeSection = 'example';
        if (rest) exampleLines.push(rest);
        continue;
      }
      if (tag === 'deprecated') {
        activeSection = 'tag';
        deprecated = rest || 'This symbol is deprecated.';
        continue;
      }
      if (tag === 'description' || tag === 'desc') {
        activeSection = 'summary';
        if (rest) summaryLines.push(rest);
        continue;
      }
      if (tag === 'file' || tag === 'calledby' || tag === 'throws' || tag === 'see' || tag === 'default' || tag === 'since') {
        activeSection = 'tag';
        if (rest) tags.push({ tag: `@${tagMatch[1]}`, value: rest });
        continue;
      }
      activeSection = 'tag';
      if (rest) tags.push({ tag: `@${tagMatch[1]}`, value: rest });
      continue;
    }

    if (activeSection === 'example') {
      exampleLines.push(rawLine);
    } else if (activeSection === 'param' && params.length > 0 && trimmed) {
      const last = params[params.length - 1];
      last.description = last.description ? `${last.description} ${trimmed}` : trimmed;
    } else if (activeSection === 'returns' && trimmed) {
      returns = returns ? `${returns} ${trimmed}` : trimmed;
    } else if (activeSection === 'tag' && tags.length > 0 && trimmed) {
      const last = tags[tags.length - 1];
      last.value = `${last.value} ${trimmed}`;
    } else if (activeSection === 'summary') {
      if (trimmed || summaryLines.length > 0) summaryLines.push(trimmed);
    }
  }

  return {
    summary: summaryLines.join('\n').trim(),
    params,
    returns,
    example: exampleLines.join('\n').replace(/^```[a-zA-Z]*\n?|\n?```$/g, '').trim() || undefined,
    deprecated,
    tags,
  };
}

/** Extracts JSDoc / single-line doc comments immediately preceding `defLineIdx` (0-based). */
function extractLeadingDocComment(
  lines: string[],
  defLineIdx: number,
  language: CodeLanguage
): ParsedDocBlock | null {
  let i = defLineIdx - 1;
  // Skip decorators / attributes (`@decorator`, `#[derive(...)]`) directly attached to the decl
  while (i >= 0) {
    const t = lines[i].trim();
    if (!t) break;
    if (
      (language === 'rust' && t.startsWith('#[')) ||
      ((language === 'typescript' || language === 'javascript' || language === 'python') && t.startsWith('@'))
    ) {
      i--;
      continue;
    }
    break;
  }
  if (i < 0) return null;

  const line = lines[i].trim();

  // 1. JS/TS/CSS/Rust block doc comment `/** ... */`
  if (line.endsWith('*/')) {
    const blockLines: string[] = [];
    let j = i;
    let foundStart = false;
    while (j >= 0 && i - j < 60) {
      blockLines.unshift(lines[j]);
      if (lines[j].trim().startsWith('/*')) {
        foundStart = true;
        break;
      }
      j--;
    }
    if (foundStart) {
      const raw = blockLines.join('\n').trim();
      if (raw.startsWith('/**') || raw.startsWith('/*')) {
        return parseJsDocBlock(raw);
      }
    }
  }

  // 2. Rust `///` or Lua `---` or consecutive `//` comments immediately above declaration
  const prefixRe =
    language === 'rust'
      ? /^\/\/\/?\s?(.*)$/
      : language === 'lua'
        ? /^---?\s?(.*)$/
        : language === 'python'
          ? /^#\s?(.*)$/
          : /^\/\/\s?(.*)$/;

  if (prefixRe.test(line)) {
    const commentLines: string[] = [];
    let j = i;
    while (j >= 0 && i - j < 30) {
      const m = lines[j].trim().match(prefixRe);
      if (!m) break;
      commentLines.unshift(m[1]);
      j--;
    }
    if (commentLines.length > 0) {
      // Reuse parseJsDocBlock so EmmyLua `---@param` and Rust/TS `@param` tags parse cleanly too
      return parseJsDocBlock(`/**\n${commentLines.join('\n')}\n*/`);
    }
  }

  return null;
}

/** Extracts Python triple-quoted docstring immediately following a `def` or `class` header. */
function extractPythonDocstring(lines: string[], defLineIdx: number): ParsedDocBlock | null {
  let i = defLineIdx + 1;
  while (i < lines.length && !lines[i].trim()) i++;
  if (i >= lines.length) return null;

  const first = lines[i].trim();
  const quote = first.startsWith('"""') ? '"""' : first.startsWith("'''") ? "'''" : null;
  if (!quote) return null;

  const docLines: string[] = [];
  const afterOpen = first.slice(3);
  const sameLineClose = afterOpen.indexOf(quote);
  if (sameLineClose !== -1) {
    docLines.push(afterOpen.slice(0, sameLineClose));
  } else {
    if (afterOpen.trim()) docLines.push(afterOpen);
    for (let j = i + 1; j < Math.min(lines.length, i + 45); j++) {
      const closeIdx = lines[j].indexOf(quote);
      if (closeIdx !== -1) {
        const beforeClose = lines[j].slice(0, closeIdx).trim();
        if (beforeClose) docLines.push(beforeClose);
        break;
      }
      docLines.push(lines[j].trim());
    }
  }

  const summaryLines: string[] = [];
  const params: HoverParamDoc[] = [];
  let returns: string | undefined;
  let section: 'summary' | 'args' | 'returns' = 'summary';

  for (const ln of docLines) {
    if (/^(?:Args|Arguments|Parameters):$/i.test(ln)) {
      section = 'args';
      continue;
    }
    if (/^(?:Returns|Return):$/i.test(ln)) {
      section = 'returns';
      continue;
    }
    if (section === 'args') {
      const pm = ln.match(/^([A-Za-z_][A-Za-z0-9_]*)(?:\s*\(([^)]+)\))?\s*:\s*(.*)$/);
      if (pm) {
        params.push({ name: pm[1], type: pm[2]?.trim(), description: pm[3].trim() });
      }
    } else if (section === 'returns' && ln) {
      returns = returns ? `${returns} ${ln}` : ln;
    } else {
      summaryLines.push(ln);
    }
  }

  return { summary: summaryLines.join('\n').trim(), params, returns, tags: [] };
}

/** Captures a clean multi-line declaration signature (up to opening `{` or `=>` or `:`). */
function extractDeclarationSignature(lines: string[], startIdx: number, language: CodeLanguage): string {
  const collected: string[] = [];
  const maxLines = 6;
  for (let i = startIdx; i < Math.min(lines.length, startIdx + maxLines); i++) {
    const raw = lines[i];
    const trimmed = i === startIdx ? raw.trim() : raw.trimEnd();
    collected.push(trimmed);
    const joined = collected.join('\n');
    if (language === 'python') {
      if (raw.trimEnd().endsWith(':')) break;
    } else if (language === 'lua') {
      if (raw.includes(')') || raw.includes('=')) break;
    } else {
      // Stop once we hit the function body `{` or single-line `;` or arrow `=>`
      if (/\{\s*$/.test(trimmed) || /;\s*$/.test(trimmed) || /=>\s*\{?\s*$/.test(trimmed)) break;
    }
    if (joined.length > 260) break;
  }
  return collected
    .join('\n')
    .replace(/\s*\{\s*$/, '')
    .trim();
}

/** Resolves a relative import specifier like `'./foo'` or `'../utils/bar'` to a workspace file. */
export function resolveRelativeWorkspaceFile(
  currentFilePath: string,
  specifier: string,
  files: ReadonlyArray<FileWithPath>
): FileWithPath | null {
  if (!specifier || specifier.startsWith('http://') || specifier.startsWith('https://')) return null;

  const normCurrent = normalizePosix(currentFilePath);
  const currentDir = normCurrent.includes('/') ? normCurrent.slice(0, normCurrent.lastIndexOf('/')) : '';
  const baseParts = specifier.startsWith('/') ? [] : currentDir.split('/').filter(Boolean);

  for (const seg of specifier.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') baseParts.pop();
    else baseParts.push(seg);
  }
  const targetBase = baseParts.join('/').toLowerCase();
  if (!targetBase) return null;

  const extensions = ['', '.ts', '.tsx', '.js', '.jsx', '.mts', '.mjs', '.json', '.css', '.scss', '.py', '.rs', '.lua', '.md'];
  const indexExts = ['/index.ts', '/index.tsx', '/index.js', '/index.jsx', '/mod.rs', '/__init__.py'];

  const byPath = new Map<string, FileWithPath>();
  for (const f of files) {
    byPath.set(normalizePosix(f.path).toLowerCase(), f);
  }

  for (const ext of extensions) {
    const hit = byPath.get(targetBase + ext);
    if (hit) return hit;
  }
  for (const idxExt of indexExts) {
    const hit = byPath.get(targetBase + idxExt);
    if (hit) return hit;
  }
  return null;
}

/** Extracts file-level JSDoc / docstring / exports overview for hovering an import path. */
function buildFileOverviewHover(targetFile: FileWithPath, specifier: string): RichHoverInfo {
  const lines = targetFile.content.split('\n');
  let parsedDoc: ParsedDocBlock | null = null;

  // Check top-of-file JSDoc (`/** ... */`), Python module docstring, or Rust `//!` header
  const firstNonEmptyIdx = lines.findIndex((l) => l.trim().length > 0);
  if (firstNonEmptyIdx !== -1) {
    const first = lines[firstNonEmptyIdx].trim();
    if (first.startsWith('/**')) {
      const endIdx = lines.findIndex((l, idx) => idx >= firstNonEmptyIdx && l.includes('*/'));
      if (endIdx !== -1 && endIdx - firstNonEmptyIdx < 35) {
        parsedDoc = parseJsDocBlock(lines.slice(firstNonEmptyIdx, endIdx + 1).join('\n'));
      }
    } else if (targetFile.language === 'python' && (first.startsWith('"""') || first.startsWith("'''"))) {
      parsedDoc = extractPythonDocstring(lines, firstNonEmptyIdx - 1);
    } else if (targetFile.language === 'rust' && first.startsWith('//!')) {
      const rustDocs: string[] = [];
      for (let j = firstNonEmptyIdx; j < Math.min(lines.length, firstNonEmptyIdx + 20); j++) {
        const m = lines[j].trim().match(/^\/\/!\s?(.*)$/);
        if (!m) break;
        rustDocs.push(m[1]);
      }
      if (rustDocs.length > 0) {
        parsedDoc = { summary: rustDocs.join('\n').trim(), params: [], tags: [] };
      }
    }
  }

  // Gather top exported symbols so the user immediately sees what the file offers
  const exportsList: string[] = [];
  const expRe =
    targetFile.language === 'python'
      ? /^(?:async\s+)?(?:def|class)\s+([A-Za-z][A-Za-z0-9_]*)/
      : targetFile.language === 'rust'
        ? /^pub(?:\([^)]*\))?\s+(?:async\s+)?(?:fn|struct|enum|trait|type|const)\s+([A-Za-z_][A-Za-z0-9_]*)/
        : /^export\s+(?:default\s+)?(?:async\s+)?(?:function|class|interface|type|enum|const|let)\s+([A-Za-z_$][A-Za-z0-9_$]*)/;

  for (const ln of lines) {
    const m = ln.trim().match(expRe);
    if (m && !exportsList.includes(m[1])) {
      exportsList.push(m[1]);
      if (exportsList.length >= 8) break;
    }
  }

  const tags: HoverTagDoc[] = [...(parsedDoc?.tags ?? [])];
  if (exportsList.length > 0) {
    tags.push({ tag: 'Exports', value: exportsList.join(', ') });
  }
  tags.push({ tag: 'Size', value: `${lines.length} lines · ${targetFile.language.toUpperCase()}` });

  const summary = parsedDoc?.summary || `Workspace module resolved from "${specifier}".`;
  return {
    symbol: targetFile.name,
    kind: 'file',
    signature: `module "${targetFile.path}"`,
    signatureLang: 'typescript',
    summary,
    tags,
    sourcePath: targetFile.path,
    sourceLine: 1,
    targetFileId: targetFile.id,
    targetOffset: 0,
    serverId: 'Module',
    rawText: `${targetFile.path}\n${summary}`,
  };
}

/** Detects if cursor is hovering inside a quoted path string and returns its file overview. */
function tryImportPathHover(
  content: string,
  offset: number,
  currentFilePath: string,
  files: ReadonlyArray<FileWithPath>
): RichHoverInfo | null {
  const lineStart = content.lastIndexOf('\n', Math.max(0, offset - 1)) + 1;
  const lineEndIdx = content.indexOf('\n', offset);
  const lineEnd = lineEndIdx === -1 ? content.length : lineEndIdx;
  const line = content.slice(lineStart, lineEnd);
  const relCol = offset - lineStart;

  const strRe = /(["'`])([^"'`\n]+)\1/g;
  let m: RegExpExecArray | null;
  while ((m = strRe.exec(line)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (relCol >= start && relCol <= end) {
      const spec = m[2].trim();
      const looksLikePath =
        spec.startsWith('./') ||
        spec.startsWith('../') ||
        spec.startsWith('/') ||
        /\.(?:tsx?|jsx?|css|scss|json|py|rs|lua|md|html|svg|png)$/i.test(spec);
      if (!looksLikePath) return null;
      const resolved = resolveRelativeWorkspaceFile(currentFilePath, spec, files);
      if (resolved) {
        return buildFileOverviewHover(resolved, spec);
      }
      return null;
    }
  }
  return null;
}

/** Finds a direct `import { sym } from './rel'` binding in the active buffer so cross-file JSDoc hits the exact module. */
function findImportedSpecifierForSymbol(content: string, symbol: string): string | null {
  const esc = escapeRx(symbol);
  const namedRe = new RegExp(`import\\s+(?:type\\s+)?\\{[^}]*\\b(?:[A-Za-z_$]\\w*\\s+as\\s+)?${esc}\\b[^}]*\\}\\s+from\\s+['"]([^'"]+)['"]`);
  const nm = content.match(namedRe);
  if (nm) return nm[1];
  const defRe = new RegExp(`import\\s+(?:type\\s+)?${esc}\\s+from\\s+['"]([^'"]+)['"]`);
  const dm = content.match(defRe);
  if (dm) return dm[1];
  return null;
}

function findDeclarationInFile(
  fileContent: string,
  filePath: string,
  fileId: string | undefined,
  language: CodeLanguage,
  symbol: string
): RichHoverInfo | null {
  if (fileContent.length > MAX_SCAN_FILE_CHARS) return null;
  const esc = escapeRx(symbol);
  const lines = fileContent.split('\n');

  const patterns: Array<{ re: RegExp; kind: RichHoverInfo['kind'] }> =
    language === 'python'
      ? [
          { re: new RegExp(`^\\s*(?:async\\s+)?def\\s+${esc}\\b`), kind: 'function' },
          { re: new RegExp(`^\\s*class\\s+${esc}\\b`), kind: 'class' },
          { re: new RegExp(`^\\s*${esc}\\s*(?::[^=]+)?=(?!=)`), kind: 'variable' },
        ]
      : language === 'rust'
        ? [
            { re: new RegExp(`^\\s*(?:pub(?:\\([^)]*\\))?\\s+)?(?:async\\s+)?fn\\s+${esc}\\b`), kind: 'function' },
            { re: new RegExp(`^\\s*(?:pub(?:\\([^)]*\\))?\\s+)?(?:struct|enum|trait|type)\\s+${esc}\\b`), kind: 'type' },
            { re: new RegExp(`^\\s*(?:pub(?:\\([^)]*\\))?\\s+)?(?:const|static)\\s+${esc}\\b`), kind: 'variable' },
          ]
        : language === 'lua'
          ? [
              { re: new RegExp(`^\\s*(?:local\\s+)?function\\s+(?:[A-Za-z0-9_.:]+[.:])?${esc}\\b`), kind: 'function' },
              { re: new RegExp(`^\\s*(?:local\\s+)?${esc}\\s*=`), kind: 'variable' },
            ]
          : [
              { re: new RegExp(`^\\s*(?:export\\s+)?(?:default\\s+)?(?:async\\s+)?function\\s+${esc}\\b`), kind: 'function' },
              { re: new RegExp(`^\\s*(?:export\\s+)?(?:default\\s+)?(?:abstract\\s+)?class\\s+${esc}\\b`), kind: 'class' },
              { re: new RegExp(`^\\s*(?:export\\s+)?(?:interface|type|enum)\\s+${esc}\\b`), kind: 'type' },
              { re: new RegExp(`^\\s*(?:export\\s+)?(?:const|let|var)\\s+${esc}\\b`), kind: 'variable' },
              { re: new RegExp(`^\\s*(?:public|private|protected|static|async|readonly\\s+)*${esc}\\s*\\(`), kind: 'method' },
            ];

  let offset = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    for (const pat of patterns) {
      if (pat.re.test(line)) {
        const signature = extractDeclarationSignature(lines, i, language);
        const doc =
          language === 'python'
            ? extractPythonDocstring(lines, i) ?? extractLeadingDocComment(lines, i, language)
            : extractLeadingDocComment(lines, i, language);

        const inferredKind: RichHoverInfo['kind'] =
          pat.kind === 'variable' && /=>|function\s*\(/.test(signature) ? 'function' : pat.kind;

        const langLabel =
          language === 'typescript'
            ? doc
              ? 'TSDoc'
              : 'TypeScript'
            : language === 'javascript'
              ? doc
                ? 'JSDoc'
                : 'JavaScript'
              : language === 'python'
                ? 'Python'
                : language === 'rust'
                  ? 'Rust'
                  : language === 'lua'
                    ? 'Lua'
                    : language.toUpperCase();

        const rawParts = [`\`\`\`${language}\n${signature}\n\`\`\``];
        if (doc?.summary) rawParts.push(doc.summary);

        return {
          symbol,
          kind: inferredKind,
          signature,
          signatureLang: language,
          summary: doc?.summary || undefined,
          params: doc?.params.length ? doc.params : undefined,
          returns: doc?.returns,
          example: doc?.example,
          deprecated: doc?.deprecated,
          tags: doc?.tags.length ? doc.tags : undefined,
          sourcePath: filePath,
          sourceLine: i + 1,
          targetFileId: fileId,
          targetOffset: offset + Math.max(0, line.indexOf(symbol)),
          serverId: langLabel,
          rawText: rawParts.join('\n\n'),
        };
      }
    }
    offset += line.length + 1;
  }
  return null;
}

/**
 * Resolves rich hover documentation at `offset` in the active editor buffer:
 *  1. JSON schema key docs (`package.json`, `tsconfig.json`, `settings.json`)
 *  2. Quoted relative import / file path overview (file JSDoc + exports + line count)
 *  3. Exact imported symbol declaration + JSDoc / docstring / Rustdoc / Lua doc
 *  4. Active buffer declaration + JSDoc / docstring
 *  5. Workspace-wide symbol declaration + JSDoc
 *  6. Enriched built-in API / HTML / CSS / Python hover docs
 */
export function resolveRichHoverInfo(args: {
  content: string;
  offset: number;
  language: CodeLanguage;
  filePath: string;
  fileId?: string;
  files: ReadonlyArray<FileWithPath>;
}): RichHoverInfo | null {
  const { content, offset, language, filePath, fileId, files } = args;
  if (!content || offset < 0 || offset > content.length) return null;

  // 1. JSON / JSONC property key schema hover
  if (language === 'json' || /\.jsonc?$/i.test(filePath)) {
    const jsonDoc = getJsonHoverInfo(content, offset, filePath);
    if (jsonDoc) {
      const tags: HoverTagDoc[] = [];
      if (jsonDoc.defaultValue) tags.push({ tag: 'Default', value: jsonDoc.defaultValue });
      if (jsonDoc.enumValues?.length) {
        tags.push({ tag: 'Allowed', value: jsonDoc.enumValues.join(' | ') });
      }
      return {
        symbol: jsonDoc.key,
        kind: 'json',
        signature: `"${jsonDoc.key}": ${jsonDoc.type}`,
        signatureLang: 'json',
        summary: jsonDoc.description,
        tags: tags.length > 0 ? tags : undefined,
        serverId: jsonDoc.schemaName,
        rawText: `"${jsonDoc.key}": ${jsonDoc.type}\n${jsonDoc.description}`,
      };
    }
  }

  // 2. Quoted relative import / file path hover
  const fileHover = tryImportPathHover(content, offset, filePath, files);
  if (fileHover) return fileHover;

  // 3. Extract identifier token under cursor
  let start = offset;
  let end = offset;
  const isIdent = (ch: string | undefined) => Boolean(ch && /[A-Za-z0-9_$]/.test(ch));
  if (!isIdent(content[start]) && start > 0 && isIdent(content[start - 1])) {
    start--;
    end = start;
  }
  while (start > 0 && isIdent(content[start - 1])) start--;
  while (end < content.length && isIdent(content[end])) end++;
  const symbol = end > start ? content.slice(start, end) : '';

  if (symbol && !/^\d+$/.test(symbol) && symbol.length >= 2) {
    // 3a. If symbol is explicitly imported from a relative workspace module, resolve that module first!
    if (language === 'typescript' || language === 'javascript') {
      const importedFrom = findImportedSpecifierForSymbol(content, symbol);
      if (importedFrom) {
        const targetFile = resolveRelativeWorkspaceFile(filePath, importedFrom, files);
        if (targetFile) {
          const hit = findDeclarationInFile(
            targetFile.content,
            targetFile.path,
            targetFile.id,
            targetFile.language,
            symbol
          );
          if (hit) return hit;
        }
      }
    }

    // 3b. Active buffer declaration (includes local JSDoc / docstrings / signatures)
    const localHit = findDeclarationInFile(content, filePath, fileId, language, symbol);
    if (localHit) return localHit;

    // 3c. Cross-workspace symbol declaration search (preferring matching language family)
    const isJsFamily = language === 'typescript' || language === 'javascript';
    for (const candidate of files) {
      if (candidate.id === fileId || candidate.path === filePath) continue;
      if (isJsFamily && candidate.language !== 'typescript' && candidate.language !== 'javascript') continue;
      if (!isJsFamily && candidate.language !== language) continue;
      if (!candidate.content.includes(symbol)) continue;
      const wsHit = findDeclarationInFile(
        candidate.content,
        candidate.path,
        candidate.id,
        candidate.language,
        symbol
      );
      if (wsHit) return wsHit;
    }
  }

  // 4. Built-in HTML / CSS / Web API / React / Python fallback
  const builtin = getBuiltinHoverInfo(content, offset, language);
  if (builtin) {
    const [firstLine, ...restLines] = builtin.text.split('\n');
    return {
      symbol: symbol || firstLine,
      kind: 'builtin',
      signature: firstLine,
      signatureLang: language,
      summary: restLines.join('\n').trim() || undefined,
      serverId: builtin.serverId,
      rawText: builtin.text,
    };
  }

  return null;
}
