/**
 * @file tests/architecture-cleanup.test.ts
 * @description Unit tests for the centralized typed app event bus and shared xterm helpers.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { emitAppEvent, onAppEvent } from '../src/utils/appEventBus';
import { emitEditorEvent, onEditorEvent } from '../src/utils/editorEventBus';
import {
  buildXtermSearchOptions,
  buildXtermTheme,
  clampXtermFontSize,
  clampXtermScrollback,
  formatXtermFontFamily,
  quoteShellPath,
} from '../src/features/terminal/xtermShared';
import { getThemePalette } from '../src/data/themes';

function withMockWindow(fn: () => void): void {
  const target = new EventTarget();
  const prevWindow = (globalThis as { window?: unknown }).window;
  const prevCustomEvent = (globalThis as { CustomEvent?: unknown }).CustomEvent;

  class MockCustomEvent<T = unknown> extends Event {
    readonly detail: T;
    constructor(type: string, init?: { detail?: T }) {
      super(type);
      this.detail = init?.detail as T;
    }
  }

  (globalThis as { window?: unknown }).window = target;
  (globalThis as { CustomEvent?: unknown }).CustomEvent = MockCustomEvent;
  try {
    fn();
  } finally {
    if (prevWindow === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = prevWindow;
    if (prevCustomEvent === undefined) delete (globalThis as { CustomEvent?: unknown }).CustomEvent;
    else (globalThis as { CustomEvent?: unknown }).CustomEvent = prevCustomEvent;
  }
}

test('appEventBus dispatches typed payloads and unsubscribes cleanly', () => {
  withMockWindow(() => {
    const received: Array<{ replace?: boolean }> = [];
    const off = onAppEvent('mindforge:find-in-file', (detail) => {
      received.push(detail);
    });
    emitAppEvent('mindforge:find-in-file', { replace: true });
    emitAppEvent('mindforge:find-in-file', { replace: false });
    off();
    emitAppEvent('mindforge:find-in-file', { replace: true });
    assert.deepEqual(received, [{ replace: true }, { replace: false }]);
  });
});

test('editorEventBus delegates cleanly to appEventBus with aligned payload contracts', () => {
  withMockWindow(() => {
    const dirs: Array<number | undefined> = [];
    const off = onEditorEvent('mindforge:find-step', (detail) => {
      dirs.push(detail.dir);
    });
    emitEditorEvent('mindforge:find-step', { dir: -1 });
    emitEditorEvent('mindforge:find-step', { dir: 1 });
    off();
    emitEditorEvent('mindforge:find-step', { dir: -1 });
    assert.deepEqual(dirs, [-1, 1]);
  });
});

test('xtermShared clamps, theme builder, font formatter, search options, and shell quoting work cleanly', () => {
  assert.equal(clampXtermFontSize(4), 10);
  assert.equal(clampXtermFontSize(13, 2), 15);
  assert.equal(clampXtermFontSize(30), 22);
  assert.equal(clampXtermScrollback(100), 1000);
  assert.equal(clampXtermScrollback(999999), 50000);
  assert.ok(formatXtermFontFamily('Fira Code').startsWith('"Fira Code", '));

  const palette = getThemePalette('tokyonight');
  const theme = buildXtermTheme(palette);
  assert.equal(theme.background, palette.bg);
  assert.equal(theme.foreground, palette.text);
  assert.equal(theme.cursor, palette.accent);

  const searchOpts = buildXtermSearchOptions(
    '#22c55e',
    { caseSensitive: true, wholeWord: false, regex: true },
    true
  );
  assert.equal(searchOpts.caseSensitive, true);
  assert.equal(searchOpts.regex, true);
  assert.equal(searchOpts.incremental, true);
  assert.equal(searchOpts.decorations.activeMatchColorOverviewRuler, '#22c55e');

  assert.equal(quoteShellPath('/tmp/my file.ts', 'bash'), '"/tmp/my file.ts"');
  assert.equal(quoteShellPath('/tmp/simple.ts', 'bash'), '/tmp/simple.ts');
  assert.equal(quoteShellPath("C:/My Dir/O'Brien.ps1", 'pwsh'), "'C:\\My Dir\\O''Brien.ps1'");
  assert.equal(quoteShellPath('C:/My Dir/a.bat', 'cmd'), '"C:\\My Dir\\a.bat"');
});
