/**
 * @file src/utils/vimPersistence.ts
 * @description Persistent Vim registers, marks, macros, and cross-file jump list
 * supporting Ctrl+O (jump back) and Ctrl+I (jump forward) across sessions.
 */

export interface VimJumpEntry {
  fileId: string;
  path: string;
  offset: number;
  timestamp: number;
}

export interface PersistedVimData {
  registers: Record<string, string>;
  marks: Record<string, { fileId: string; offset: number }>;
  macros: Record<string, string>;
  jumpList: VimJumpEntry[];
  jumpIndex: number;
}

const STORAGE_KEY = 'mindforge_vim_state_v1';
const MAX_JUMPS = 40;

export const EMPTY_PERSISTED_VIM: PersistedVimData = {
  registers: {},
  marks: {},
  macros: {},
  jumpList: [],
  jumpIndex: -1,
};

export function loadPersistedVimData(): PersistedVimData {
  if (typeof window === 'undefined') return { ...EMPTY_PERSISTED_VIM };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...EMPTY_PERSISTED_VIM };
    const parsed = JSON.parse(raw) as Partial<PersistedVimData>;
    const jumpList = Array.isArray(parsed.jumpList)
      ? parsed.jumpList
          .filter(
            (e): e is VimJumpEntry =>
              Boolean(e) &&
              typeof e.fileId === 'string' &&
              typeof e.path === 'string' &&
              typeof e.offset === 'number'
          )
          .slice(-MAX_JUMPS)
      : [];
    const jumpIndex =
      typeof parsed.jumpIndex === 'number'
        ? Math.min(Math.max(parsed.jumpIndex, -1), jumpList.length - 1)
        : jumpList.length - 1;
    return {
      registers: parsed.registers && typeof parsed.registers === 'object' ? parsed.registers : {},
      marks: parsed.marks && typeof parsed.marks === 'object' ? parsed.marks : {},
      macros: parsed.macros && typeof parsed.macros === 'object' ? parsed.macros : {},
      jumpList,
      jumpIndex,
    };
  } catch {
    return { ...EMPTY_PERSISTED_VIM };
  }
}

let saveTimer: number | null = null;
let pendingSaveData: PersistedVimData | null = null;

function flushPersistedVimData(): void {
  if (saveTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(saveTimer);
    saveTimer = null;
  }
  if (!pendingSaveData || typeof window === 'undefined') return;
  const data = pendingSaveData;
  pendingSaveData = null;
  try {
    const trimmed: PersistedVimData = {
      registers: data.registers,
      marks: data.marks,
      macros: data.macros,
      jumpList: data.jumpList.slice(-MAX_JUMPS),
      jumpIndex: Math.min(Math.max(data.jumpIndex, -1), Math.min(data.jumpList.length, MAX_JUMPS) - 1),
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage errors
  }
}

export function savePersistedVimData(data: PersistedVimData): void {
  if (typeof window === 'undefined') return;
  pendingSaveData = data;
  if (saveTimer !== null) return;
  saveTimer = window.setTimeout(flushPersistedVimData, 500);
}

/**
 * Records a jump location when moving between files or jumping > 120 chars away.
 */
export function pushVimJump(
  data: PersistedVimData,
  entry: Omit<VimJumpEntry, 'timestamp'>
): PersistedVimData {
  const base = data.jumpIndex >= 0 ? data.jumpList.slice(0, data.jumpIndex + 1) : [];
  const last = base[base.length - 1];
  if (last && last.fileId === entry.fileId && Math.abs(last.offset - entry.offset) < 120) {
    return data;
  }
  const nextList = [...base, { ...entry, timestamp: Date.now() }].slice(-MAX_JUMPS);
  return {
    ...data,
    jumpList: nextList,
    jumpIndex: nextList.length - 1,
  };
}

export function stepVimJump(
  data: PersistedVimData,
  direction: 'back' | 'forward'
): { next: PersistedVimData; target: VimJumpEntry | null } {
  if (data.jumpList.length === 0) return { next: data, target: null };
  const targetIdx =
    direction === 'back'
      ? Math.max(0, (data.jumpIndex >= 0 ? data.jumpIndex : data.jumpList.length - 1) - 1)
      : Math.min(data.jumpList.length - 1, (data.jumpIndex >= 0 ? data.jumpIndex : -1) + 1);
  if (targetIdx === data.jumpIndex) return { next: data, target: null };
  return {
    next: { ...data, jumpIndex: targetIdx },
    target: data.jumpList[targetIdx] ?? null,
  };
}
