/**
 * @file src/features/editor/cm6/gitGutterExtension.ts
 * @description Lightweight inline Git/baseline diff gutter for CodeMirror 6.
 * Shows crisp 3px added (green), modified (amber), and deleted (rose) bars compared
 * against the saved file baseline.
 */
import { StateEffect, StateField } from '@codemirror/state';
import { gutter, GutterMarker } from '@codemirror/view';

export type GitGutterStatus = 'added' | 'modified' | 'deleted';

export interface GitGutterDiff {
  /** Map from 1-based line number to change status */
  lines: Map<number, GitGutterStatus>;
  added: number;
  modified: number;
  deleted: number;
}

/**
 * Pure line-level diff comparing `current` against `baseline` using a fast
 * prefix/suffix trim + line-index comparison (O(N), zero lag on real files).
 */
export function computeGitGutterDiff(baseline: string, current: string): GitGutterDiff {
  const lines = new Map<number, GitGutterStatus>();
  if (baseline === current) return { lines, added: 0, modified: 0, deleted: 0 };

  const oldArr = baseline.split('\n');
  const newArr = current.split('\n');

  let prefix = 0;
  const minLen = Math.min(oldArr.length, newArr.length);
  while (prefix < minLen && oldArr[prefix] === newArr[prefix]) prefix++;

  let suffix = 0;
  while (
    suffix < minLen - prefix &&
    oldArr[oldArr.length - 1 - suffix] === newArr[newArr.length - 1 - suffix]
  ) {
    suffix++;
  }

  const oldMidEnd = oldArr.length - suffix;
  const newMidEnd = newArr.length - suffix;
  const oldMidLen = oldMidEnd - prefix;
  const newMidLen = newMidEnd - prefix;

  let added = 0;
  let modified = 0;
  let deleted = 0;

  if (newMidLen === 0 && oldMidLen > 0) {
    const markerLine = Math.max(1, Math.min(newArr.length, prefix + 1));
    lines.set(markerLine, 'deleted');
    deleted = oldMidLen;
  } else {
    const overlap = Math.min(oldMidLen, newMidLen);
    for (let i = 0; i < overlap; i++) {
      if (oldArr[prefix + i] !== newArr[prefix + i]) {
        lines.set(prefix + i + 1, 'modified');
        modified++;
      }
    }
    for (let i = overlap; i < newMidLen; i++) {
      lines.set(prefix + i + 1, 'added');
      added++;
    }
    if (oldMidLen > newMidLen) {
      deleted = oldMidLen - newMidLen;
    }
  }

  return { lines, added, modified, deleted };
}

export const setGitBaselineEffect = StateEffect.define<string>();

class DiffBarMarker extends GutterMarker {
  constructor(readonly status: GitGutterStatus) {
    super();
  }
  toDOM() {
    const el = document.createElement('div');
    el.className = 'mf-git-gutter-bar';
    if (this.status === 'added') {
      el.style.cssText = 'width:2.5px;height:100%;margin:0 auto;border-radius:2px;background:#34D399;opacity:0.85;';
      el.title = 'Added since save';
    } else if (this.status === 'modified') {
      el.style.cssText = 'width:2.5px;height:100%;margin:0 auto;border-radius:2px;background:#FBBF24;opacity:0.85;';
      el.title = 'Modified since save';
    } else {
      el.style.cssText = 'width:0;height:0;margin:0 auto;border-top:4px solid transparent;border-bottom:4px solid transparent;border-left:5px solid #FB7185;opacity:0.9;';
      el.title = 'Lines deleted here since save';
    }
    return el;
  }
  eq(other: DiffBarMarker) {
    return other.status === this.status;
  }
}

const ADDED_MARKER = new DiffBarMarker('added');
const MODIFIED_MARKER = new DiffBarMarker('modified');
const DELETED_MARKER = new DiffBarMarker('deleted');

const gitBaselineField = StateField.define<string>({
  create: () => '',
  update(value, tr) {
    for (const eff of tr.effects) {
      if (eff.is(setGitBaselineEffect)) return eff.value;
    }
    return value;
  },
});

const gitDiffField = StateField.define<Map<number, GitGutterStatus>>({
  create: () => new Map(),
  update(prev, tr) {
    const baselineChanged = tr.effects.some((e) => e.is(setGitBaselineEffect));
    if (!baselineChanged && !tr.docChanged) return prev;
    const baseline = tr.state.field(gitBaselineField);
    if (!baseline) return new Map();
    return computeGitGutterDiff(baseline, tr.state.doc.toString()).lines;
  },
});

export function createGitDiffGutter(enabled: boolean) {
  if (!enabled) return [];
  return [
    gitBaselineField,
    gitDiffField,
    gutter({
      class: 'mf-git-gutter',
      lineMarker(view, line) {
        const map = view.state.field(gitDiffField, false);
        if (!map || map.size === 0) return null;
        const ln = view.state.doc.lineAt(line.from).number;
        const status = map.get(ln);
        if (status === 'added') return ADDED_MARKER;
        if (status === 'modified') return MODIFIED_MARKER;
        if (status === 'deleted') return DELETED_MARKER;
        return null;
      },
      initialSpacer: () => MODIFIED_MARKER,
    }),
  ];
}
