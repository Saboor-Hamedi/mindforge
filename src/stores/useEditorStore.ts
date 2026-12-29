/**
 * @file src/stores/useEditorStore.ts
 * @description Zustand store for high-frequency live editor telemetry (cursor position,
 * row/col, scroll percentage, line/char counts, Vim mode/HUD, and dirty state).
 * Keeping these fast-changing values outside `AppContainer` lets CodeMirror 6 and
 * `LunaLine` stay at 120fps without re-rendering the entire workbench on every keystroke.
 */
import { create } from 'zustand';
import type { VimSubMode } from '../types';

export interface EditorCursorMetrics {
  cursorOffset: number;
  row: number;
  col: number;
  scrollPct: number;
  lineCount: number;
  charCount: number;
}

export interface EditorVimStatus {
  vimSubMode: VimSubMode;
  vimPending: string;
  vimLastHudKey: string;
}

export interface EditorStoreState extends EditorCursorMetrics, EditorVimStatus {
  activeFileId: string | null;
  isDirty: boolean;
  setActiveFileId: (fileId: string | null) => void;
  setCursorMetrics: (metrics: Partial<EditorCursorMetrics>) => void;
  setVimStatus: (status: Partial<EditorVimStatus>) => void;
  setDirty: (isDirty: boolean) => void;
  reset: () => void;
}

const INITIAL_METRICS: EditorCursorMetrics = {
  cursorOffset: 0,
  row: 1,
  col: 1,
  scrollPct: 0,
  lineCount: 1,
  charCount: 0,
};

const INITIAL_VIM_STATUS: EditorVimStatus = {
  vimSubMode: 'normal',
  vimPending: '',
  vimLastHudKey: '',
};

export const useEditorStore = create<EditorStoreState>((set) => ({
  activeFileId: null,
  isDirty: false,
  ...INITIAL_METRICS,
  ...INITIAL_VIM_STATUS,

  setActiveFileId: (activeFileId) => set({ activeFileId }),

  setCursorMetrics: (metrics) =>
    set((state) => {
      const next = {
        cursorOffset: metrics.cursorOffset ?? state.cursorOffset,
        row: metrics.row ?? state.row,
        col: metrics.col ?? state.col,
        scrollPct: metrics.scrollPct ?? state.scrollPct,
        lineCount: metrics.lineCount ?? state.lineCount,
        charCount: metrics.charCount ?? state.charCount,
      };
      if (
        next.cursorOffset === state.cursorOffset &&
        next.row === state.row &&
        next.col === state.col &&
        next.scrollPct === state.scrollPct &&
        next.lineCount === state.lineCount &&
        next.charCount === state.charCount
      ) {
        return state;
      }
      return next;
    }),

  setVimStatus: (status) =>
    set((state) => {
      const next = {
        vimSubMode: status.vimSubMode ?? state.vimSubMode,
        vimPending: status.vimPending ?? state.vimPending,
        vimLastHudKey: status.vimLastHudKey ?? state.vimLastHudKey,
      };
      if (
        next.vimSubMode === state.vimSubMode &&
        next.vimPending === state.vimPending &&
        next.vimLastHudKey === state.vimLastHudKey
      ) {
        return state;
      }
      return next;
    }),

  setDirty: (isDirty) => set((state) => (state.isDirty === isDirty ? state : { isDirty })),

  reset: () => set({ activeFileId: null, isDirty: false, ...INITIAL_METRICS, ...INITIAL_VIM_STATUS }),
}));
