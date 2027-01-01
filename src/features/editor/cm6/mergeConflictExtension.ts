/**
 * @file src/features/editor/cm6/mergeConflictExtension.ts
 * @description Pure Git merge-conflict parser/resolver plus inline CodeMirror 6 CodeLens
 * actions (`Accept Current | Accept Incoming | Accept Both`) supporting standard and diff3
 * conflict markers with single-step undoable transactions.
 */
import { Extension, RangeSetBuilder, StateField, type Text } from '@codemirror/state';
import { Decoration, DecorationSet, EditorView, WidgetType } from '@codemirror/view';

export type MergeConflictChoice = 'current' | 'incoming' | 'both';

export interface MergeConflictBlock {
  startLine: number; // 1-based line of <<<<<<<
  baseLine?: number; // 1-based line of ||||||| (optional diff3)
  sepLine: number; // 1-based line of =======
  endLine: number; // 1-based line of >>>>>>>
  from: number; // char offset of start of <<<<<<< line
  to: number; // char offset of end of >>>>>>> line
  currentText: string;
  incomingText: string;
}

/** Finds all well-formed Git merge conflict blocks in a plain text string. */
export function findMergeConflicts(text: string): MergeConflictBlock[] {
  if (!text.includes('<<<<<<<')) return [];
  const lines = text.split('\n');
  const blocks: MergeConflictBlock[] = [];

  let offset = 0;
  let i = 0;
  while (i < lines.length) {
    const rawLine = lines[i];
    if (rawLine.startsWith('<<<<<<<')) {
      const startLine = i + 1;
      const from = offset;
      let baseLine: number | undefined;
      let sepLine = -1;
      let endLine = -1;
      let j = i + 1;
      let scanOffset = offset + rawLine.length + 1;
      let currentEndIdx = -1;
      let incomingStartIdx = -1;
      let incomingEndIdx = -1;

      while (j < lines.length) {
        const l = lines[j];
        if (l.startsWith('|||||||') && baseLine === undefined && sepLine === -1) {
          baseLine = j + 1;
          currentEndIdx = j;
        } else if (l.startsWith('=======') && sepLine === -1) {
          sepLine = j + 1;
          if (currentEndIdx === -1) currentEndIdx = j;
          incomingStartIdx = j + 1;
        } else if (l.startsWith('>>>>>>>') && sepLine !== -1) {
          endLine = j + 1;
          incomingEndIdx = j;
          const to = scanOffset + l.length;
          blocks.push({
            startLine,
            baseLine,
            sepLine,
            endLine,
            from,
            to,
            currentText: lines.slice(i + 1, currentEndIdx).join('\n'),
            incomingText: lines.slice(incomingStartIdx, incomingEndIdx).join('\n'),
          });
          offset = scanOffset + l.length + 1;
          i = j + 1;
          break;
        }
        scanOffset += l.length + 1;
        j++;
      }

      if (endLine !== -1) continue;
    }

    offset += rawLine.length + 1;
    i++;
  }

  return blocks;
}

/** Returns the replacement string for a single merge conflict resolution choice. */
export function buildConflictReplacement(
  block: MergeConflictBlock,
  choice: MergeConflictChoice
): string {
  if (choice === 'current') return block.currentText;
  if (choice === 'incoming') return block.incomingText;
  if (!block.currentText) return block.incomingText;
  if (!block.incomingText) return block.currentText;
  return `${block.currentText}\n${block.incomingText}`;
}

/** Pure helper resolving a single conflict block inside full document text. */
export function resolveMergeConflictText(
  text: string,
  block: MergeConflictBlock,
  choice: MergeConflictChoice
): string {
  const replacement = buildConflictReplacement(block, choice);
  return text.slice(0, block.from) + replacement + text.slice(block.to);
}

const currentHeaderDeco = Decoration.line({ class: 'mf-conflict-current-hdr' });
const currentBodyDeco = Decoration.line({ class: 'mf-conflict-current-body' });
const sepDeco = Decoration.line({ class: 'mf-conflict-sep' });
const incomingBodyDeco = Decoration.line({ class: 'mf-conflict-incoming-body' });
const incomingFooterDeco = Decoration.line({ class: 'mf-conflict-incoming-hdr' });

class ConflictActionWidget extends WidgetType {
  constructor(
    private readonly block: MergeConflictBlock,
    private readonly index: number,
    private readonly total: number
  ) {
    super();
  }

  eq(other: WidgetType): boolean {
    return (
      other instanceof ConflictActionWidget &&
      other.block.from === this.block.from &&
      other.block.to === this.block.to &&
      other.block.startLine === this.block.startLine &&
      other.block.endLine === this.block.endLine &&
      other.index === this.index &&
      other.total === this.total
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const bar = document.createElement('div');
    bar.className = 'mf-conflict-lens';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Merge conflict actions');

    const apply = (choice: MergeConflictChoice, ev: MouseEvent) => {
      ev.preventDefault();
      ev.stopPropagation();
      const replacement = buildConflictReplacement(this.block, choice);
      const docLen = view.state.doc.length;
      const from = Math.max(0, Math.min(this.block.from, docLen));
      const to = Math.max(from, Math.min(this.block.to, docLen));
      view.dispatch({
        changes: { from, to, insert: replacement },
        selection: { anchor: from },
        userEvent: 'input.complete',
      });
      view.focus();
    };

    const actions: Array<{ label: string; choice: MergeConflictChoice; cls: string }> = [
      { label: 'Accept Current', choice: 'current', cls: 'mf-conflict-btn-current' },
      { label: 'Accept Incoming', choice: 'incoming', cls: 'mf-conflict-btn-incoming' },
      { label: 'Accept Both', choice: 'both', cls: 'mf-conflict-btn-both' },
    ];

    actions.forEach((act, idx) => {
      if (idx > 0) {
        const sep = document.createElement('span');
        sep.className = 'mf-conflict-btn-sep';
        sep.textContent = '|';
        bar.appendChild(sep);
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `mf-conflict-btn ${act.cls}`;
      btn.textContent = act.label;
      btn.addEventListener('mousedown', (ev) => apply(act.choice, ev));
      bar.appendChild(btn);
    });

    if (this.total > 1) {
      const badge = document.createElement('span');
      badge.className = 'mf-conflict-count';
      badge.textContent = `${this.index + 1}/${this.total}`;
      bar.appendChild(badge);
    }

    return bar;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

function buildConflictDecorations(doc: Text): DecorationSet {
  const full = doc.toString();
  const blocks = findMergeConflicts(full);
  if (blocks.length === 0) return Decoration.none;

  const builder = new RangeSetBuilder<Decoration>();
  blocks.forEach((block, idx) => {
    const startInfo = doc.line(block.startLine);
    builder.add(
      startInfo.from,
      startInfo.from,
      Decoration.widget({ widget: new ConflictActionWidget(block, idx, blocks.length), side: -1, block: true })
    );
    builder.add(startInfo.from, startInfo.from, currentHeaderDeco);

    const curEnd = (block.baseLine ?? block.sepLine) - 1;
    for (let ln = block.startLine + 1; ln <= curEnd; ln++) {
      builder.add(doc.line(ln).from, doc.line(ln).from, currentBodyDeco);
    }

    if (block.baseLine !== undefined) {
      for (let ln = block.baseLine; ln < block.sepLine; ln++) {
        builder.add(doc.line(ln).from, doc.line(ln).from, sepDeco);
      }
    }

    builder.add(doc.line(block.sepLine).from, doc.line(block.sepLine).from, sepDeco);
    for (let ln = block.sepLine + 1; ln < block.endLine; ln++) {
      builder.add(doc.line(ln).from, doc.line(ln).from, incomingBodyDeco);
    }
    builder.add(doc.line(block.endLine).from, doc.line(block.endLine).from, incomingFooterDeco);
  });
  return builder.finish();
}

const mergeConflictStyles = EditorView.baseTheme({
  '.mf-conflict-lens': {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    padding: '2px 10px',
    fontSize: '11px',
    fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
    backgroundColor: 'rgba(148, 163, 184, 0.08)',
    borderTop: '1px solid rgba(148, 163, 184, 0.22)',
  },
  '.mf-conflict-btn': {
    background: 'transparent',
    border: 'none',
    padding: '1px 4px',
    borderRadius: '4px',
    cursor: 'pointer',
    fontSize: '11px',
    fontWeight: '600',
    lineHeight: '1.35',
  },
  '.mf-conflict-btn:hover': {
    backgroundColor: 'rgba(148, 163, 184, 0.16)',
  },
  '.mf-conflict-btn-current': { color: '#34D399' },
  '.mf-conflict-btn-incoming': { color: '#60A5FA' },
  '.mf-conflict-btn-both': { color: '#FBBF24' },
  '.mf-conflict-btn-sep': { opacity: '0.35', fontSize: '10px', userSelect: 'none' },
  '.mf-conflict-count': { marginLeft: 'auto', opacity: '0.6', fontSize: '10px', fontFamily: 'monospace', userSelect: 'none' },
  '.mf-conflict-current-hdr': { backgroundColor: 'rgba(16, 185, 129, 0.18)' },
  '.mf-conflict-current-body': { backgroundColor: 'rgba(16, 185, 129, 0.09)' },
  '.mf-conflict-sep': { backgroundColor: 'rgba(148, 163, 184, 0.12)' },
  '.mf-conflict-incoming-body': { backgroundColor: 'rgba(59, 130, 246, 0.09)' },
  '.mf-conflict-incoming-hdr': { backgroundColor: 'rgba(59, 130, 246, 0.18)' },
});

const mergeConflictField = StateField.define<DecorationSet>({
  create: (state) => buildConflictDecorations(state.doc),
  update: (deco, tr) => (tr.docChanged ? buildConflictDecorations(tr.newDoc) : deco),
  provide: (f) => EditorView.decorations.from(f),
});

export function createMergeConflictExtension(): Extension {
  return [mergeConflictField, mergeConflictStyles];
}
