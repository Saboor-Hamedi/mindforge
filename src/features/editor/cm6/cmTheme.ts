/**
 * @file src/features/editor/cm6/cmTheme.ts
 * @description Dynamic CodeMirror 6 theme & syntax HighlightStyle synced to MF IDE's ThemePalette,
 * font settings, zoom level, caret style, selection background, and flat minimalist UI aesthetic.
 */
import { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';
import { AppSettings, ThemePalette } from '../../../types';
import { hexWithAlpha } from '../../../data/themes';
import { getTokenColor } from '../../../utils/syntaxHighlighter';
import { VimState } from '../../../utils/vimEngine';

type VimSubMode = VimState['subMode'];

export interface CmThemeOptions {
  palette: ThemePalette;
  settings: AppSettings;
  effectiveFontSize: number;
  vimSubMode: VimSubMode;
}

export function buildMfEditorTheme(opts: CmThemeOptions): Extension {
  const { palette, settings, effectiveFontSize } = opts;
  const isLight = Boolean(palette.isLight);
  const selectionBg = settings.selectionBackground
    ? hexWithAlpha(settings.selectionBackground, isLight ? 0.22 : 0.26)
    : isLight
      ? 'rgba(15, 23, 42, 0.12)'
      : 'rgba(148, 163, 184, 0.22)';
  const activeLineBg = settings.highlightActiveLine
    ? hexWithAlpha(palette.surface, isLight ? 0.56 : 0.42)
    : 'transparent';
  const activeGutterBg = settings.highlightActiveLine
    ? hexWithAlpha(palette.surface, isLight ? 0.48 : 0.32)
    : 'transparent';
  const fontStack = `"${settings.fontFamily}", "JetBrains Mono", "Fira Code", Menlo, Consolas, monospace`;

  const baseTheme = EditorView.theme(
    {
      '&': {
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        maxHeight: '100%',
        minHeight: '0',
        width: '100%',
        overflow: 'hidden',
        backgroundColor: 'transparent',
        color: palette.text,
        fontSize: `${effectiveFontSize}px`,
        fontFamily: fontStack,
      },
      '&.cm-focused': {
        outline: 'none',
      },
      '.cm-scroller': {
        flex: '1 1 0%',
        minHeight: '0',
        fontFamily: fontStack,
        fontSize: `${effectiveFontSize}px`,
        lineHeight: '1.62',
        overflow: 'auto',
        overscrollBehavior: 'contain',
        paddingTop: '14px',
        paddingBottom: '48px',
        scrollbarWidth: 'thin',
        scrollbarColor: `${hexWithAlpha(palette.muted, 0.28)} transparent`,
      },
      '.cm-scroller::-webkit-scrollbar': {
        width: '10px',
        height: '10px',
      },
      '.cm-scroller::-webkit-scrollbar-thumb': {
        backgroundColor: hexWithAlpha(palette.muted, 0.24),
        borderRadius: '999px',
        border: '3px solid transparent',
        backgroundClip: 'content-box',
      },
      '.cm-scroller::-webkit-scrollbar-thumb:hover': {
        backgroundColor: hexWithAlpha(palette.muted, 0.44),
      },
      '.cm-scroller::-webkit-scrollbar-track': {
        backgroundColor: 'transparent',
      },
      '.cm-content': {
        fontFamily: fontStack,
        fontWeight: '400',
        paddingLeft: '2px',
        paddingRight: '40px',
        caretColor: palette.accent,
        tabSize: String(settings.tabSize),
      },
      '.cm-line': {
        paddingLeft: '4px',
        paddingRight: '4px',
      },
      '.cm-activeLine': {
        backgroundColor: activeLineBg,
      },
      '&.mf-vim-visual .cm-activeLine, &.mf-vim-visual_line .cm-activeLine': {
        backgroundColor: 'transparent',
      },
      '.cm-activeLineGutter': {
        backgroundColor: activeGutterBg,
        color: palette.text,
      },
      '.cm-gutters': {
        backgroundColor: 'transparent',
        color: hexWithAlpha(palette.muted, 0.62),
        borderRight: 'none',
        fontFamily: fontStack,
        fontSize: `${Math.max(10, Math.min(13, effectiveFontSize * 0.86))}px`,
        userSelect: 'none',
        paddingLeft: '2px',
        paddingRight: '2px',
        contain: 'layout style',
      },
      '.cm-lineNumbers .cm-gutterElement': {
        paddingLeft: '4px',
        paddingRight: '4px',
        minWidth: '2.2ch',
        textAlign: 'right',
        fontVariantNumeric: 'tabular-nums',
      },
      '.cm-foldGutter .cm-gutterElement': {
        width: '12px',
        padding: '0',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      },
      '.mf-bp-gutter .cm-gutterElement': {
        width: '10px',
        padding: '0',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: 'pointer',
      },
      '.mf-test-gutter .cm-gutterElement': {
        width: 'auto',
        padding: '0',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: 'pointer',
      },
      '.cm-selectionBackground, ::selection': {
        backgroundColor: `${selectionBg} !important`,
      },
      '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': {
        backgroundColor: `${selectionBg} !important`,
      },
      '.mf-visual-line': {
        backgroundColor: `${selectionBg} !important`,
      },
      '&.mf-select-all .cm-selectionBackground, &.mf-select-all.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': {
        backgroundColor: 'transparent !important',
      },
      '&.mf-select-all .cm-activeLine': {
        backgroundColor: 'transparent !important',
      },
      '.cm-cursor, .cm-dropCursor': {
        borderLeft: `var(--mf-cursor-bl, 2px solid ${palette.accent})`,
        borderBottom: 'var(--mf-cursor-bb, none)',
        width: 'var(--mf-cursor-w, auto)',
        marginLeft: 'var(--mf-cursor-ml, -1px)',
      },
      '&.cm-focused .cm-matchingBracket': {
        backgroundColor: hexWithAlpha(palette.accent, isLight ? 0.14 : 0.18),
        outline: `1px solid ${hexWithAlpha(palette.accent, 0.45)}`,
        borderRadius: '2px',
      },
      '&.cm-focused .cm-nonmatchingBracket': {
        backgroundColor: hexWithAlpha('#FB7185', 0.2),
        outline: '1px solid #FB7185',
        borderRadius: '2px',
      },
      '.cm-searchMatch': {
        backgroundColor: hexWithAlpha('#F59E0B', isLight ? 0.22 : 0.26),
        borderRadius: '2px',
      },
      '.cm-searchMatch.cm-searchMatch-selected': {
        backgroundColor: hexWithAlpha(palette.accent, isLight ? 0.34 : 0.42),
        boxShadow: `inset 0 0 0 1px ${hexWithAlpha(palette.accent, 0.85)}`,
      },
      '.cm-foldPlaceholder': {
        display: 'inline-flex',
        alignItems: 'center',
        gap: '5px',
        backgroundColor: 'transparent',
        border: 'none',
        padding: '0',
        margin: '0 0 0 4px',
        lineHeight: '1',
        verticalAlign: 'middle',
        transform: 'translateY(-0.5px)',
        cursor: 'pointer',
        contain: 'layout style',
      },
      '.mf-fold-badge': {
        display: 'inline-flex',
        alignItems: 'center',
        padding: '0 2px',
        borderRadius: '2px',
        fontSize: '0.92em',
        lineHeight: '1',
        verticalAlign: 'middle',
        color: palette.accent,
        backgroundColor: 'transparent',
        boxShadow: 'none',
        contain: 'layout style',
      },
      '.mf-fold-count': {
        display: 'inline-flex',
        alignItems: 'center',
        fontSize: '10px',
        lineHeight: '1',
        verticalAlign: 'middle',
        fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
        fontVariantNumeric: 'tabular-nums',
        color: hexWithAlpha(palette.muted, 0.82),
      },
      '.mf-fold-chevron': {
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: '14px',
        height: '14px',
        borderRadius: '3px',
        color: hexWithAlpha(palette.muted, 0.72),
        cursor: 'pointer',
        transition: 'background-color 120ms ease, color 120ms ease',
      },
      '.mf-fold-chevron:hover': {
        backgroundColor: hexWithAlpha(palette.text, 0.08),
        color: palette.text,
      },
      '.mf-bp-dot': {
        width: '8px',
        height: '8px',
        borderRadius: '999px',
        backgroundColor: '#F43F5E',
        boxShadow: `0 0 6px ${hexWithAlpha('#F43F5E', 0.45)}`,
      },
      '.mf-bp-ghost': {
        width: '6px',
        height: '6px',
        borderRadius: '999px',
        backgroundColor: hexWithAlpha('#F43F5E', 0.35),
        opacity: '0',
        transition: 'opacity 100ms ease',
      },
      '.mf-bp-gutter .cm-gutterElement:hover .mf-bp-ghost': {
        opacity: '1',
      },
      '.mf-debug-active-line': {
        backgroundColor: `${hexWithAlpha('#F59E0B', isLight ? 0.18 : 0.2)} !important`,
        boxShadow: 'inset 2px 0 0 #F59E0B',
      },
      '.mf-dim-line': {
        opacity: '0.38',
      },
      '.mf-inline-diag': {
        marginLeft: '18px',
        fontSize: '0.84em',
        fontFamily: fontStack,
        pointerEvents: 'none',
        userSelect: 'none',
        whiteSpace: 'pre',
      },
      '.mf-inline-diag-error': {
        color: hexWithAlpha('#FB7185', 0.85),
      },
      '.mf-inline-diag-warning': {
        color: hexWithAlpha('#F59E0B', 0.8),
      },
      '.mf-inline-diag-info': {
        color: hexWithAlpha('#38BDF8', 0.78),
      },
      '.mf-wikilink': {
        color: palette.accent,
        backgroundColor: hexWithAlpha(palette.accent, isLight ? 0.1 : 0.14),
        textDecoration: 'underline',
        textUnderlineOffset: '3px',
        borderRadius: '2px',
        cursor: 'pointer',
      },
      '.mf-todo-tag': {
        color: '#F59E0B',
        backgroundColor: hexWithAlpha('#F59E0B', 0.16),
        borderRadius: '2px',
        padding: '0 2px',
      },
      '.mf-fixme-tag': {
        color: '#F43F5E',
        backgroundColor: hexWithAlpha('#F43F5E', 0.18),
        borderRadius: '2px',
        padding: '0 2px',
      },
      '.mf-note-tag': {
        color: '#38BDF8',
        backgroundColor: hexWithAlpha('#38BDF8', 0.16),
        borderRadius: '2px',
        padding: '0 2px',
      },
      '.mf-indent-guide': {
        borderLeft: `1px solid ${hexWithAlpha(palette.border, isLight ? 0.58 : 0.4)}`,
        marginLeft: '-1px',
      },
      '.cm-lintRange-error': {
        textDecoration: 'wavy underline #FB7185',
        textDecorationThickness: '1.5px',
        textUnderlineOffset: '3px',
        backgroundColor: hexWithAlpha('#FB7185', isLight ? 0.08 : 0.07),
        backgroundImage: 'none',
      },
      '.cm-lintRange-warning': {
        textDecoration: 'wavy underline #F59E0B',
        textDecorationThickness: '1.5px',
        textUnderlineOffset: '3px',
        backgroundColor: hexWithAlpha('#F59E0B', isLight ? 0.07 : 0.06),
        backgroundImage: 'none',
      },
      '.cm-lintRange-info': {
        textDecoration: 'wavy underline #38BDF8',
        textDecorationThickness: '1.5px',
        textUnderlineOffset: '3px',
        backgroundImage: 'none',
      },
      '.cm-panels': {
        backgroundColor: palette.sidebarBg,
        color: palette.text,
      },
      '.cm-tooltip': {
        maxWidth: 'min(380px, calc(100vw - 32px))',
        backgroundColor: palette.sidebarBg,
        color: palette.text,
        border: `1px solid ${hexWithAlpha(palette.border, 0.72)}`,
        borderRadius: '8px',
        boxShadow: isLight
          ? '0 8px 24px rgba(15, 23, 42, 0.14)'
          : '0 10px 28px rgba(0, 0, 0, 0.45)',
        overflow: 'hidden',
        zIndex: '40',
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      },
      '.cm-tooltip.cm-tooltip-lint': {
        padding: '2px 0',
      },
      '.cm-diagnostic': {
        padding: '6px 10px',
        margin: '0',
        fontSize: '11.5px',
        lineHeight: '1.45',
        whiteSpace: 'normal',
        wordBreak: 'break-word',
        overflowWrap: 'anywhere',
        borderLeft: '3px solid transparent',
      },
      '.cm-diagnostic + .cm-diagnostic': {
        borderTop: `1px solid ${hexWithAlpha(palette.border, 0.28)}`,
      },
      '.cm-diagnostic-error': {
        borderLeftColor: '#FB7185',
      },
      '.cm-diagnostic-warning': {
        borderLeftColor: '#F59E0B',
      },
      '.cm-diagnostic-info': {
        borderLeftColor: '#38BDF8',
      },
      '.cm-diagnosticText': {
        display: 'block',
        color: palette.text,
      },
      '.cm-diagnosticSource': {
        display: 'inline-block',
        marginTop: '3px',
        fontSize: '10px',
        fontFamily: fontStack,
        color: palette.muted,
        opacity: '0.8',
      },
    },
    { dark: !isLight }
  );

  // Match MF IDE's exact per-theme syntax palette across built-in and Open VSX themes
  const kw = getTokenColor('keyword', palette);
  const fn = getTokenColor('function', palette);
  const str = getTokenColor('string', palette);
  const num = getTokenColor('number', palette);
  const com = getTokenColor('comment', palette);
  const typ = getTokenColor('type', palette);
  const op = getTokenColor('operator', palette);
  const prop = getTokenColor('property', palette);
  const tag = getTokenColor('tag', palette);
  const param = getTokenColor('decorator', palette);

  const highlightStyle = HighlightStyle.define([
    { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.operatorKeyword, t.modifier], color: kw },
    { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: com },
    { tag: [t.string, t.special(t.string), t.docString, t.character, t.regexp], color: str },
    { tag: [t.number, t.integer, t.float, t.bool, t.null, t.atom], color: num },
    { tag: [t.function(t.variableName), t.function(t.propertyName), t.definition(t.function(t.variableName))], color: fn },
    { tag: [t.typeName, t.className, t.namespace, t.macroName, t.special(t.typeName)], color: typ },
    { tag: [t.propertyName, t.attributeName], color: prop },
    { tag: [t.tagName], color: tag },
    { tag: [t.operator, t.punctuation, t.separator, t.bracket], color: op },
    { tag: [t.variableName, t.self], color: palette.text },
    { tag: [t.definition(t.variableName)], color: param },
    { tag: [t.heading, t.heading1, t.heading2, t.heading3], color: fn },
    { tag: [t.link, t.url], color: palette.accent, textDecoration: 'underline' },
    { tag: [t.meta, t.annotation], color: num },
    { tag: [t.invalid], color: '#FB7185', textDecoration: 'wavy underline #FB7185' },
  ]);

  return [baseTheme, syntaxHighlighting(highlightStyle)];
}
