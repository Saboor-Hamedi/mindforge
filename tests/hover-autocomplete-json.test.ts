/**
 * @file tests/hover-autocomplete-json.test.ts
 * @description Regression & unit tests covering:
 *  1. Title bar center label fallback (active file vs project name when all tabs are closed)
 *  2. Rich JSDoc / Python docstring / Rustdoc / import-path / JSON schema hover engine
 *  3. Schema-aware JSON completions (`package.json`, `tsconfig.json`), JSDoc-enriched TS symbols,
 *     local object property dot-completions, and Rust completions
 *  4. JSON / `tsconfig.json` diagnostics and Quick Fixes (missing comma exact line, unquoted key,
 *     single quotes, Python/JS boolean typos, comments, duplicate keys)
 *  5. Per-file cached workspace diagnostic scanning
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import type { FileWithPath } from '../src/types';
import { resolveProjectName, resolveTitleBarCenterLabel } from '../src/utils/workspacePath';
import { parseJsDocBlock, resolveRichHoverInfo } from '../src/features/editor/utils/symbolHoverDocs';
import { getCodeCompletions } from '../src/features/editor/utils/completionEngine';
import { analyzeJsonCode } from '../src/features/editor/utils/universalDiagnosticsJson';
import { getQuickFixesAtLine } from '../src/features/editor/utils/quickFixEngine';
import {
  clearWorkspaceDiagnosticsCache,
  scanWorkspaceDiagnostics,
} from '../src/features/diagnostics/workspaceDiagnostics';

function makeFile(
  id: string,
  path: string,
  language: FileWithPath['language'],
  content: string
): FileWithPath {
  const name = path.split('/').pop() ?? path;
  return { id, kind: 'file', parentId: null, name, path, language, content, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' };
}

test('Title bar center label shows active file name and falls back to project name when all tabs are closed', () => {
  const files = [
    makeFile('f1', 'package.json', 'json', '{\n  "name": "stellar-canvas",\n  "version": "1.0.0"\n}'),
    makeFile('f2', 'src/App.tsx', 'typescript', 'export function App() { return null; }'),
  ];

  // Active tab open -> shows file name
  const withTab = resolveTitleBarCenterLabel({
    activeFileId: 'f2',
    files,
    workspaceRootPath: '/Users/dev/my-awesome-repo',
  });
  assert.equal(withTab.label, 'App.tsx');
  assert.equal(withTab.isProjectName, false);
  assert.equal(withTab.projectName, 'my-awesome-repo');

  // All tabs closed -> shows workspace folder project name
  const noTabFolder = resolveTitleBarCenterLabel({
    activeFileId: null,
    files,
    workspaceRootPath: '/Users/dev/my-awesome-repo',
  });
  assert.equal(noTabFolder.label, 'my-awesome-repo');
  assert.equal(noTabFolder.isProjectName, true);

  // No workspace root path -> falls back to package.json "name"
  const fromPkg = resolveTitleBarCenterLabel({
    activeFileId: null,
    files,
    workspaceRootPath: null,
  });
  assert.equal(fromPkg.label, 'stellar-canvas');
  assert.equal(fromPkg.isProjectName, true);

  // Cargo.toml fallback for Rust projects
  const cargoFiles = [{ path: 'Cargo.toml', name: 'Cargo.toml', content: '[package]\nname = "hyper-engine"\nversion = "0.2.0"\n' }];
  assert.equal(resolveProjectName(null, cargoFiles), 'hyper-engine');

  // Empty workspace fallback
  assert.equal(resolveProjectName(null, []), 'MindForge');
});

test('parseJsDocBlock parses summary, @param, @returns, @example, and @deprecated tags', () => {
  const parsed = parseJsDocBlock(`/**
   * Computes a clamped zoom scale for the canvas.
   * @param {number} rawScale Unclamped zoom factor
   * @param {number} [minScale] Minimum allowed zoom
   * @returns {number} Safe zoom level
   * @deprecated Use normalizeViewportZoom instead
   * @example
   * const z = clampZoom(1.8, 0.5);
   */`);

  assert.match(parsed.summary, /Computes a clamped zoom scale/);
  assert.equal(parsed.params.length, 2);
  assert.equal(parsed.params[0].name, 'rawScale');
  assert.equal(parsed.params[0].type, 'number');
  assert.match(parsed.params[0].description, /Unclamped zoom factor/);
  assert.match(parsed.returns ?? '', /Safe zoom level/);
  assert.match(parsed.deprecated ?? '', /normalizeViewportZoom/);
  assert.match(parsed.example ?? '', /clampZoom\(1\.8, 0\.5\)/);
});

test('resolveRichHoverInfo resolves cross-file JSDoc, import file overview, Python docstrings, Rustdoc, and JSON schema keys', () => {
  const mathFile = makeFile(
    'math',
    'src/utils/math.ts',
    'typescript',
    `/**
 * @file src/utils/math.ts
 * @description Fast numeric helpers for viewport geometry.
 */

/**
 * Linearly interpolates between two values.
 * @param a Start value
 * @param b End value
 * @param t Normalized factor between 0 and 1
 * @returns Interpolated result
 */
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
`
  );

  const appSource = `import { lerp } from './utils/math';\nconst v = lerp(0, 10, 0.5);\n`;
  const appFile = makeFile('app', 'src/App.ts', 'typescript', appSource);

  // 1. Cross-file imported symbol hover with JSDoc + targetFileId
  const lerpOffset = appSource.indexOf('lerp(0');
  const symHover = resolveRichHoverInfo({
    content: appSource,
    offset: lerpOffset + 2,
    language: 'typescript',
    filePath: appFile.path,
    fileId: appFile.id,
    files: [appFile, mathFile],
  });
  assert.ok(symHover, 'expected hover for imported symbol lerp');
  assert.equal(symHover.symbol, 'lerp');
  assert.equal(symHover.targetFileId, 'math');
  assert.match(symHover.summary ?? '', /Linearly interpolates/);
  assert.equal(symHover.params?.length, 3);
  assert.match(symHover.returns ?? '', /Interpolated result/);

  // 2. Quoted relative import path hover shows file overview & exports
  const importStrOffset = appSource.indexOf('./utils/math') + 4;
  const fileHover = resolveRichHoverInfo({
    content: appSource,
    offset: importStrOffset,
    language: 'typescript',
    filePath: appFile.path,
    fileId: appFile.id,
    files: [appFile, mathFile],
  });
  assert.ok(fileHover, 'expected file overview hover for ./utils/math');
  assert.equal(fileHover.kind, 'file');
  assert.equal(fileHover.targetFileId, 'math');
  assert.ok(fileHover.tags?.some((t) => t.tag === 'Exports' && t.value.includes('lerp')));

  // 3. Python docstring hover
  const pySrc = `def score_node(weight: float) -> float:\n    """Compute normalized graph score.\n\n    Args:\n        weight: Edge importance weight.\n    Returns:\n        Normalized float score.\n    """\n    return weight * 2.0\n\nscore_node(1.5)\n`;
  const pyFile = makeFile('py1', 'graph.py', 'python', pySrc);
  const pyHover = resolveRichHoverInfo({
    content: pySrc,
    offset: pySrc.lastIndexOf('score_node') + 3,
    language: 'python',
    filePath: pyFile.path,
    fileId: pyFile.id,
    files: [pyFile],
  });
  assert.ok(pyHover);
  assert.match(pyHover.summary ?? '', /Compute normalized graph score/);
  assert.equal(pyHover.params?.[0]?.name, 'weight');

  // 4. Rust /// doc comment hover
  const rsSrc = `/// Computes checksum over buffer bytes.\npub fn checksum(data: &[u8]) -> u32 {\n    data.len() as u32\n}\n\nfn main() { let _ = checksum(&[]); }\n`;
  const rsFile = makeFile('rs1', 'src/lib.rs', 'rust', rsSrc);
  const rsHover = resolveRichHoverInfo({
    content: rsSrc,
    offset: rsSrc.lastIndexOf('checksum') + 2,
    language: 'rust',
    filePath: rsFile.path,
    fileId: rsFile.id,
    files: [rsFile],
  });
  assert.ok(rsHover);
  assert.match(rsHover.summary ?? '', /Computes checksum/);

  // 5. tsconfig.json compilerOptions key hover
  const tsCfg = `{\n  "compilerOptions": {\n    "moduleResolution": "bundler"\n  }\n}\n`;
  const tsCfgHover = resolveRichHoverInfo({
    content: tsCfg,
    offset: tsCfg.indexOf('moduleResolution') + 3,
    language: 'json',
    filePath: 'tsconfig.json',
    files: [],
  });
  assert.ok(tsCfgHover);
  assert.equal(tsCfgHover.kind, 'json');
  assert.equal(tsCfgHover.symbol, 'moduleResolution');
  assert.match(tsCfgHover.summary ?? '', /resolve module specifiers/i);
});

test('getCodeCompletions provides schema-aware JSON, JSDoc-enriched TS, local object props, and Rust completions', () => {
  const plugins = new Set<string>();

  // 1. package.json root key completion
  const pkgSrc = `{\n  "devD`;
  const pkgRes = getCodeCompletions(pkgSrc, pkgSrc.length, 'json', [], plugins, false, 'postgresql', 'package.json');
  assert.ok(pkgRes);
  assert.ok(pkgRes.items.some((i) => i.label === 'devDependencies'));

  // 2. tsconfig.json compilerOptions enum completion
  const tsCfgSrc = `{\n  "compilerOptions": {\n    "target": "ES`;
  const tsCfgRes = getCodeCompletions(tsCfgSrc, tsCfgSrc.length, 'json', [], plugins, false, 'postgresql', 'tsconfig.json');
  assert.ok(tsCfgRes);
  assert.ok(tsCfgRes.items.some((i) => i.label === 'ES2022'));

  // 3. TS workspace symbol completion includes JSDoc documentation & local object literal dot-completion
  const helperFile = makeFile(
    'h1',
    'src/helpers.ts',
    'typescript',
    `/** Formats bytes into a compact string. */\nexport const formatBytes = (n: number) => \`\${n}B\`;\n`
  );
  const callerSrc = `const serverCfg = {\n  host: 'localhost',\n  port: 3000,\n};\nserverCfg.po`;
  const objRes = getCodeCompletions(callerSrc, callerSrc.length, 'typescript', [helperFile], plugins, false, 'postgresql', 'src/main.ts');
  assert.ok(objRes);
  assert.ok(objRes.items.some((i) => i.label === 'port'));

  const wsSrc = `const out = formatB`;
  const wsRes = getCodeCompletions(wsSrc, wsSrc.length, 'typescript', [helperFile], plugins, false, 'postgresql', 'src/main.ts');
  assert.ok(wsRes);
  const formatItem = wsRes.items.find((i) => i.label === 'formatBytes');
  assert.ok(formatItem);
  assert.match(formatItem.documentation ?? '', /Formats bytes/);

  // 4. Rust completions
  const rsSrc = `/// Boots worker pool.\npub fn boot_pool() {}\nfn main() { boot_p`;
  const rsRes = getCodeCompletions(rsSrc, rsSrc.length, 'rust', [], plugins, false, 'postgresql', 'src/main.rs');
  assert.ok(rsRes);
  const bootItem = rsRes.items.find((i) => i.label === 'boot_pool');
  assert.ok(bootItem);
  assert.match(bootItem.documentation ?? '', /Boots worker pool/);
});

test('analyzeJsonCode & getQuickFixesAtLine catch and cleanly fix JSON syntax and tsconfig enum issues', () => {
  // 1. Missing comma on exact line (no off-by-one bug)
  const missingComma = `{\n  "a": 1\n  "b": 2\n}`;
  const commaDiags = analyzeJsonCode(missingComma, 'data.json');
  const commaDiag = commaDiags.find((d) => d.code === 'JSON-COMMA');
  assert.ok(commaDiag);
  assert.equal(commaDiag.line, 2);
  const commaFixes = getQuickFixesAtLine(missingComma, 10, commaDiag.line, 'json', commaDiags, []);
  assert.ok(commaFixes.length > 0);
  const fixedComma = commaFixes[0].apply().nextText;
  assert.equal(analyzeJsonCode(fixedComma, 'data.json').length, 0);

  // 2. Unquoted key emits symbol and Quick Fix quotes it
  const unquoted = `{\n  port: 3000\n}`;
  const keyDiags = analyzeJsonCode(unquoted, 'data.json');
  const keyDiag = keyDiags.find((d) => d.code === 'JSON-KEY-QUOTE');
  assert.ok(keyDiag);
  assert.equal(keyDiag.symbol, 'port');
  const keyFixes = getQuickFixesAtLine(unquoted, 5, keyDiag.line, 'json', keyDiags, []);
  assert.ok(keyFixes.some((f) => f.title.includes('"port"')));
  const fixedKey = keyFixes[0].apply().nextText;
  assert.equal(analyzeJsonCode(fixedKey, 'data.json').length, 0);

  // 3. Single quotes & Python True/None typos
  const singleAndBool = `{\n  'enabled': True,\n  "meta": None\n}`;
  const sbDiags = analyzeJsonCode(singleAndBool, 'data.json');
  assert.ok(sbDiags.some((d) => d.code === 'JSON-QUOTE'));
  assert.ok(sbDiags.some((d) => d.code === 'JSON-BOOL-TYPO' && d.symbol === 'True'));
  assert.ok(sbDiags.some((d) => d.code === 'JSON-BOOL-TYPO' && d.symbol === 'None'));

  const line2Fixes = getQuickFixesAtLine(singleAndBool, 10, 2, 'json', sbDiags, []);
  assert.ok(line2Fixes.some((f) => f.title.includes('double quotes')));
  assert.ok(line2Fixes.some((f) => f.title.includes('true')));

  // 4. tsconfig.json compilerOptions enum validation
  const badTsConfig = `{\n  // JSONC comment allowed here\n  "compilerOptions": {\n    "target": "ES1999",\n    "strict": "yes"\n  }\n}`;
  const tsDiags = analyzeJsonCode(badTsConfig, 'tsconfig.json');
  assert.ok(tsDiags.some((d) => d.code === 'TSCONFIG-ENUM' && d.symbol === 'target'));
  assert.ok(tsDiags.some((d) => d.code === 'TSCONFIG-TYPE' && d.symbol === 'strict'));
});

test('scanWorkspaceDiagnostics caches unchanged files and updates immediately when a file edits', () => {
  clearWorkspaceDiagnosticsCache();
  const f1 = makeFile('j1', 'config.json', 'json', '{\n  "ok": true\n}');
  const f2 = makeFile('j2', 'broken.json', 'json', '{\n  "a": 1,\n}');

  const first = scanWorkspaceDiagnostics([f1, f2]);
  assert.equal(first.errorCount, 1);
  assert.equal(first.problems[0].filePath, 'broken.json');

  // Fix f2 -> cache invalidates for f2 while reusing f1 cleanly
  const f2Fixed = makeFile('j2', 'broken.json', 'json', '{\n  "a": 1\n}');
  const second = scanWorkspaceDiagnostics([f1, f2Fixed]);
  assert.equal(second.errorCount, 0);
  assert.equal(second.problems.length, 0);
});
