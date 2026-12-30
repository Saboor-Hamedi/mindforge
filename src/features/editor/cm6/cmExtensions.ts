/**
 * @file src/features/editor/cm6/cmExtensions.ts
 * @description Custom MF IDE CodeMirror 6 extensions: centered chevron fold gutter with inline {...} pill,
 * breakpoints & debug line highlight, test runner gutter, inline virtual-text diagnostics,
 * Twilight dim inactive lines, [[wikilink]] & TODO/FIXME highlighting, and indent guides.
 */
import { Extension, RangeSetBuilder, StateEffect, StateField } from '@codemirror/state';
import {
  Decoration,
  DecorationSet,
  EditorView,
  GutterMarker,
  gutter,
  lineNumbers,
  ViewPlugin,
  ViewUpdate,
  WidgetType,
} from '@codemirror/view';
import { codeFolding, foldGutter } from '@codemirror/language';
import { CodeDiagnostic } from '../../../types';

/* ── StateEffects for zero-recreate dynamic decoration updates ── */

export const setBreakpointsEffect = StateEffect.define<number[]>();
export const setDebugLineEffect = StateEffect.define<number | null>();
export const setDiagnosticsEffect = StateEffect.define<CodeDiagnostic[]>();
export const setVisualLinesEffect = StateEffect.define<{ fromLine: number; toLine: number } | null>();
export const setGutterTestsEffect = StateEffect.define<
  Array<{ id: string; name: string; line: number; status: 'idle' | 'running' | 'pass' | 'fail' }>
>();

/* ── Visual-Line Full-Width Uniform Highlight ── */

export const visualLinesField = StateField.define<{ fromLine: number; toLine: number } | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) {
      if (e.is(setVisualLinesEffect)) return e.value;
    }
    return value;
  },
});

const visualLineDeco = Decoration.line({ class: 'mf-visual-line' });

export const visualLinesDecorations: Extension = [
  visualLinesField,
  EditorView.decorations.compute([visualLinesField, 'doc'], (state) => {
    const range = state.field(visualLinesField, false);
    if (!range || state.doc.lines === 0) return Decoration.none;
    const start = Math.max(1, Math.min(range.fromLine, state.doc.lines));
    const end = Math.max(start, Math.min(range.toLine, state.doc.lines));
    const builder = new RangeSetBuilder<Decoration>();
    for (let ln = start; ln <= end; ln++) {
      const line = state.doc.line(ln);
      builder.add(line.from, line.from, visualLineDeco);
    }
    return builder.finish();
  }),
];

/* ── Breakpoint Gutter & Debug Active Line ── */

class BreakpointMarker extends GutterMarker {
  constructor(private readonly active: boolean) {
    super();
  }
  toDOM() {
    const dot = document.createElement('span');
    dot.className = this.active ? 'mf-bp-dot' : 'mf-bp-ghost';
    return dot;
  }
  eq(other: GutterMarker) {
    return other instanceof BreakpointMarker && other.active === this.active;
  }
}

const activeBpMarker = new BreakpointMarker(true);
const ghostBpMarker = new BreakpointMarker(false);

export const breakpointsField = StateField.define<Set<number>>({
  create: () => new Set(),
  update(value, tr) {
    for (const e of tr.effects) {
      if (e.is(setBreakpointsEffect)) return new Set(e.value);
    }
    return value;
  },
});

export const debugLineField = StateField.define<number | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) {
      if (e.is(setDebugLineEffect)) return e.value;
    }
    return value;
  },
});

const debugLineDeco = Decoration.line({ class: 'mf-debug-active-line' });

export const debugLineDecorations: Extension = [
  debugLineField,
  EditorView.decorations.compute([debugLineField, 'doc'], (state) => {
    const ln = state.field(debugLineField, false);
    if (!ln || ln < 1 || ln > state.doc.lines) return Decoration.none;
    const line = state.doc.line(ln);
    return Decoration.set([debugLineDeco.range(line.from)]);
  }),
];

export function createBreakpointGutter(onToggle?: (line1Based: number) => void): Extension {
  return [
    breakpointsField,
    gutter({
      class: 'mf-bp-gutter',
      lineMarker: (view, line) => {
        const ln = view.state.doc.lineAt(line.from).number;
        const bps = view.state.field(breakpointsField);
        if (bps.has(ln)) return activeBpMarker;
        return onToggle ? ghostBpMarker : null;
      },
      domEventHandlers: {
        mousedown: (view, line, ev) => {
          if (!onToggle || (ev as MouseEvent).button !== 0) return false;
          const ln = view.state.doc.lineAt(line.from).number;
          onToggle(ln);
          return true;
        },
      },
    }),
  ];
}

/* ── Test Runner Gutter ── */

export interface GutterTestItem {
  id: string;
  name: string;
  line: number;
  status: 'idle' | 'running' | 'pass' | 'fail';
}

export const gutterTestsField = StateField.define<GutterTestItem[]>({
  create: () => [],
  update(value, tr) {
    for (const e of tr.effects) {
      if (e.is(setGutterTestsEffect)) return e.value;
    }
    return value;
  },
});

class TestMarker extends GutterMarker {
  constructor(private readonly status: GutterTestItem['status'], private readonly name: string) {
    super();
  }
  toDOM() {
    const el = document.createElement('span');
    el.title = `Run test: ${this.name}`;
    el.style.fontSize = '9px';
    el.style.lineHeight = '1';
    if (this.status === 'pass') {
      el.textContent = '✓';
      el.style.color = '#34D399';
    } else if (this.status === 'fail') {
      el.textContent = '✕';
      el.style.color = '#FB7185';
    } else if (this.status === 'running') {
      el.textContent = '●';
      el.style.color = '#F59E0B';
    } else {
      el.textContent = '▸';
      el.style.color = '#60A5FA';
    }
    return el;
  }
  eq(other: GutterMarker) {
    return other instanceof TestMarker && other.status === this.status && other.name === this.name;
  }
}

export function createTestGutter(onRunTest?: (id: string) => void): Extension {
  return [
    gutterTestsField,
    gutter({
      class: 'mf-test-gutter',
      lineMarker: (view, line) => {
        const tests = view.state.field(gutterTestsField);
        if (tests.length === 0) return null;
        const ln = view.state.doc.lineAt(line.from).number;
        const hit = tests.find((t) => t.line === ln);
        return hit ? new TestMarker(hit.status, hit.name) : null;
      },
      domEventHandlers: {
        mousedown: (view, line) => {
          if (!onRunTest) return false;
          const tests = view.state.field(gutterTestsField);
          const ln = view.state.doc.lineAt(line.from).number;
          const hit = tests.find((t) => t.line === ln);
          if (!hit) return false;
          onRunTest(hit.id);
          return true;
        },
      },
    }),
  ];
}

/* ── Inline Virtual-Text Diagnostics (Neovim-style) ── */

class InlineDiagWidget extends WidgetType {
  constructor(private readonly message: string, private readonly severity: CodeDiagnostic['severity']) {
    super();
  }
  toDOM() {
    const span = document.createElement('span');
    span.className = `mf-inline-diag mf-inline-diag-${this.severity}`;
    span.textContent = `■ ${this.message.length > 96 ? `${this.message.slice(0, 96)}…` : this.message}`;
    span.setAttribute('aria-hidden', 'true');
    return span;
  }
  eq(other: WidgetType) {
    return (
      other instanceof InlineDiagWidget &&
      other.message === this.message &&
      other.severity === this.severity
    );
  }
  ignoreEvent() {
    return true;
  }
}

export const inlineDiagnosticsField = StateField.define<CodeDiagnostic[]>({
  create: () => [],
  update(value, tr) {
    for (const e of tr.effects) {
      if (e.is(setDiagnosticsEffect)) return e.value;
    }
    return value;
  },
});

export const inlineDiagnosticsDecorations: Extension = [
  inlineDiagnosticsField,
  EditorView.decorations.compute([inlineDiagnosticsField, 'doc'], (state) => {
    const diags = state.field(inlineDiagnosticsField, false) ?? [];
    if (diags.length === 0 || state.doc.length === 0) return Decoration.none;
    const byLine = new Map<number, CodeDiagnostic>();
    for (const d of diags) {
      if (d.line >= 1 && d.line <= state.doc.lines && !byLine.has(d.line)) {
        byLine.set(d.line, d);
      }
    }
    const sorted = Array.from(byLine.entries()).sort((a, b) => a[0] - b[0]);
    const builder = new RangeSetBuilder<Decoration>();
    for (const [ln, d] of sorted) {
      const line = state.doc.line(ln);
      builder.add(
        line.to,
        line.to,
        Decoration.widget({
          widget: new InlineDiagWidget(d.message, d.severity),
          side: 1,
        })
      );
    }
    return builder.finish();
  }),
];

/* ── Centered Chevron Fold Gutter + Inline {...} Fold Placeholder + Line Count ── */

export function createMfFolding(): Extension {
  return [
    codeFolding({
      preparePlaceholder: (state, range) => {
        const startLine = state.doc.lineAt(range.from).number;
        const endLine = state.doc.lineAt(range.to).number;
        return Math.max(1, endLine - startLine);
      },
      placeholderDOM: (_view, onclick, lineCount) => {
        const wrap = document.createElement('span');
        wrap.className = 'cm-foldPlaceholder';
        const count = typeof lineCount === 'number' && lineCount > 0 ? lineCount : 0;
        wrap.title =
          count > 0
            ? `Click to expand ${count} folded ${count === 1 ? 'line' : 'lines'}`
            : 'Click to expand folded block';
        const pill = document.createElement('span');
        pill.className = 'mf-fold-badge';
        pill.textContent = '{...}';
        wrap.appendChild(pill);
        if (count > 0) {
          const meta = document.createElement('span');
          meta.className = 'mf-fold-count';
          meta.textContent = `${count} ${count === 1 ? 'line' : 'lines'}`;
          wrap.appendChild(meta);
        }
        wrap.onclick = (e) => {
          e.preventDefault();
          e.stopPropagation();
          onclick(e);
        };
        return wrap;
      },
    }),
    foldGutter({
      markerDOM: (open) => {
        const el = document.createElement('span');
        el.className = 'mf-fold-chevron';
        el.title = open ? 'Fold block' : 'Unfold block';
        const svgNs = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(svgNs, 'svg');
        svg.setAttribute('width', '11');
        svg.setAttribute('height', '11');
        svg.setAttribute('viewBox', '0 0 16 16');
        svg.setAttribute('fill', 'none');
        svg.setAttribute('stroke', 'currentColor');
        svg.setAttribute('stroke-width', '1.8');
        svg.setAttribute('stroke-linecap', 'round');
        svg.setAttribute('stroke-linejoin', 'round');
        const pathEl = document.createElementNS(svgNs, 'path');
        // Minimal +/- fold icons (minus = expanded/foldable, plus = collapsed/expandable)
        pathEl.setAttribute('d', open ? 'M3.5 8h9' : 'M8 3.5v9M3.5 8h9');
        svg.appendChild(pathEl);
        el.appendChild(svg);
        return el;
      },
    }),
  ];
}

/* ── Viewport-only Indent Guides (zero layout shift via inset box-shadow) ── */

const indentGuideDeco = Decoration.mark({ class: 'mf-indent-guide' });

export function createIndentGuides(tabSize: number, enabled = true): Extension {
  const step = Math.max(2, Math.min(8, Math.floor(tabSize) || 4));
  if (!enabled) return [];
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
        for (const { from, to } of view.visibleRanges) {
          let pos = from;
          while (pos <= to) {
            const line = view.state.doc.lineAt(pos);
            const text = line.text;
            let leadLen = 0;
            while (leadLen < text.length && (text.charCodeAt(leadLen) === 32 || text.charCodeAt(leadLen) === 9)) {
              leadLen++;
            }
            // Draw guides only inside leading indentation of non-empty lines
            if (leadLen > 0 && leadLen < text.length) {
              let col = 0;
              for (let i = 0; i < leadLen; i++) {
                const isTab = text.charCodeAt(i) === 9;
                if (col > 0 && col % step === 0) {
                  builder.add(line.from + i, line.from + i + 1, indentGuideDeco);
                }
                col = isTab ? col + (step - (col % step)) : col + 1;
              }
            }
            if (line.to >= to) break;
            pos = line.to + 1;
          }
        }
        return builder.finish();
      }
    },
    { decorations: (v) => v.decorations }
  );
}

/* ── Relative / Absolute Line Numbers ── */

export function createMfLineNumbers(show: boolean, relative: boolean): Extension {
  if (!show) return [];
  if (!relative) return lineNumbers();
  return lineNumbers({
    formatNumber: (lineNo, state) => {
      const activeLine = state.doc.lineAt(state.selection.main.head).number;
      if (lineNo === activeLine) return String(lineNo);
      return String(Math.abs(lineNo - activeLine));
    },
  });
}

/* ── Twilight Dim Inactive Lines ── */

const dimLineDeco = Decoration.line({ class: 'mf-dim-line' });

export function createDimInactiveLines(enabled: boolean): Extension {
  if (!enabled) return [];
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      lastActiveLine: number;
      constructor(view: EditorView) {
        this.lastActiveLine = view.state.doc.lineAt(view.state.selection.main.head).number;
        this.decorations = this.build(view, this.lastActiveLine);
      }
      update(update: ViewUpdate) {
        const nextLine = update.state.doc.lineAt(update.state.selection.main.head).number;
        if (update.docChanged || update.viewportChanged || nextLine !== this.lastActiveLine) {
          this.lastActiveLine = nextLine;
          this.decorations = this.build(update.view, nextLine);
        }
      }
      build(view: EditorView, activeLine: number): DecorationSet {
        const fromLine = Math.max(1, activeLine - 3);
        const toLine = Math.min(view.state.doc.lines, activeLine + 3);
        const builder = new RangeSetBuilder<Decoration>();
        for (const { from, to } of view.visibleRanges) {
          let pos = from;
          while (pos <= to) {
            const line = view.state.doc.lineAt(pos);
            if (line.number < fromLine || line.number > toLine) {
              builder.add(line.from, line.from, dimLineDeco);
            }
            if (line.to >= to) break;
            pos = line.to + 1;
          }
        }
        return builder.finish();
      }
    },
    { decorations: (v) => v.decorations }
  );
}

/* ── Viewport-only [[wikilink]] & TODO/FIXME/NOTE Highlights ── */

const wikilinkDeco = Decoration.mark({ class: 'mf-wikilink' });
const todoDeco = Decoration.mark({ class: 'mf-todo-tag' });
const fixmeDeco = Decoration.mark({ class: 'mf-fixme-tag' });
const noteDeco = Decoration.mark({ class: 'mf-note-tag' });

const WIKILINK_RE = /\[\[([^\[\]\n]+?)\]\]/g;
const TODO_RE = /\b(TODO|FIXME|HACK|NOTE)\b:?/g;

export function createInlineMarkupPlugin(wikilinksEnabled: boolean, todosEnabled: boolean): Extension {
  if (!wikilinksEnabled && !todosEnabled) return [];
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
        const marks: Array<{ from: number; to: number; deco: Decoration }> = [];
        for (const { from, to } of view.visibleRanges) {
          const text = view.state.doc.sliceString(from, to);
          if (wikilinksEnabled && text.indexOf('[[') !== -1) {
            WIKILINK_RE.lastIndex = 0;
            let m: RegExpExecArray | null;
            while ((m = WIKILINK_RE.exec(text)) !== null) {
              marks.push({ from: from + m.index, to: from + m.index + m[0].length, deco: wikilinkDeco });
            }
          }
          if (todosEnabled && (text.indexOf('TODO') !== -1 || text.indexOf('FIXME') !== -1 || text.indexOf('HACK') !== -1 || text.indexOf('NOTE') !== -1)) {
            TODO_RE.lastIndex = 0;
            let m: RegExpExecArray | null;
            while ((m = TODO_RE.exec(text)) !== null) {
              const word = m[1];
              const deco = word === 'FIXME' || word === 'HACK' ? fixmeDeco : word === 'TODO' ? todoDeco : noteDeco;
              marks.push({ from: from + m.index, to: from + m.index + m[0].length, deco });
            }
          }
        }
        marks.sort((a, b) => a.from - b.from || a.to - b.to);
        const builder = new RangeSetBuilder<Decoration>();
        let lastEnd = -1;
        for (const mk of marks) {
          if (mk.from < lastEnd || mk.to <= mk.from) continue;
          builder.add(mk.from, mk.to, mk.deco);
          lastEnd = mk.to;
        }
        return builder.finish();
      }
    },
    { decorations: (v) => v.decorations }
  );
}
