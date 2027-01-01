/**
 * @file src/features/editor/cm6/bracketColorizerExtension.ts
 * @description Fast, viewport-only bracket pair colorization for CodeMirror 6.
 * Harmonizes 6 subtle nested colors across `()`, `{}`, and `[]`, skipping strings and comments.
 */
import { RangeSetBuilder } from '@codemirror/state';
import { Decoration, DecorationSet, EditorView, ViewPlugin, ViewUpdate } from '@codemirror/view';

const DARK_COLORS = ['#60A5FA', '#C084FC', '#34D399', '#FBBF24', '#F472B6', '#38BDF8'];
const LIGHT_COLORS = ['#2563EB', '#7C3AED', '#059669', '#D97706', '#DB2777', '#0284C7'];

const OPEN_SET = new Set(['(', '{', '[']);
const CLOSE_SET = new Set([')', '}', ']']);

export function createBracketPairColorizer(enabled: boolean, isLight: boolean) {
  if (!enabled) return [];
  const palette = isLight ? LIGHT_COLORS : DARK_COLORS;
  const marks = palette.map((color) =>
    Decoration.mark({ attributes: { style: `color: ${color};` } })
  );

  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = this.build(view);
      }
      update(update: ViewUpdate) {
        if (update.docChanged || update.viewportChanged) {
          this.decorations = this.build(update.view);
        }
      }
      build(view: EditorView): DecorationSet {
        const builder = new RangeSetBuilder<Decoration>();
        const { from, to } = view.viewport;
        const text = view.state.doc.sliceString(from, to);
        let depth = 0;
        let inQuote: string | null = null;
        let inLineComment = false;
        let inBlockComment = false;

        for (let i = 0; i < text.length; i++) {
          const ch = text[i];
          const next = text[i + 1];

          if (inLineComment) {
            if (ch === '\n') inLineComment = false;
            continue;
          }
          if (inBlockComment) {
            if (ch === '*' && next === '/') {
              inBlockComment = false;
              i++;
            }
            continue;
          }
          if (inQuote) {
            if (ch === '\\') {
              i++;
              continue;
            }
            if (ch === inQuote) inQuote = null;
            continue;
          }

          if (ch === '/' && next === '/') { inLineComment = true; i++; continue; }
          if (ch === '/' && next === '*') { inBlockComment = true; i++; continue; }
          if (ch === '"' || ch === "'" || ch === '`') { inQuote = ch; continue; }

          if (OPEN_SET.has(ch)) {
            const mark = marks[depth % marks.length];
            builder.add(from + i, from + i + 1, mark);
            depth++;
          } else if (CLOSE_SET.has(ch)) {
            depth = Math.max(0, depth - 1);
            const mark = marks[depth % marks.length];
            builder.add(from + i, from + i + 1, mark);
          }
        }
        return builder.finish();
      }
    },
    { decorations: (v) => v.decorations }
  );
}
