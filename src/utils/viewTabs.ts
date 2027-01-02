/**
 * @file src/utils/viewTabs.ts
 * @description Canonical helpers unifying special workspace views (Project Graph,
 * GitHub Profile, Schema Graph) into the standard OpenTab list so they support
 * drag-to-reorder, automatic index preservation, and split-pane viewing.
 */
import type { AppMode, OpenTab } from '../types';

export type UnifiedViewTabKind = 'graph' | 'stats' | 'schema';

export const VIEW_TAB_IDS: Record<UnifiedViewTabKind, string> = {
  graph: '__view__:graph',
  stats: '__view__:stats',
  schema: '__view__:schema',
};

const ID_TO_KIND: Record<string, UnifiedViewTabKind> = {
  [VIEW_TAB_IDS.graph]: 'graph',
  [VIEW_TAB_IDS.stats]: 'stats',
  [VIEW_TAB_IDS.schema]: 'schema',
};

export function getViewTabKind(
  tabOrId: Pick<OpenTab, 'fileId' | 'kind'> | string | null | undefined
): UnifiedViewTabKind | null {
  if (!tabOrId) return null;
  if (typeof tabOrId === 'string') return ID_TO_KIND[tabOrId] ?? null;
  if (tabOrId.kind && tabOrId.kind !== 'file') return tabOrId.kind;
  return ID_TO_KIND[tabOrId.fileId] ?? null;
}

export function isViewTab(tabOrId: Pick<OpenTab, 'fileId' | 'kind'> | string | null | undefined): boolean {
  return getViewTabKind(tabOrId) !== null;
}

export function makeViewTab(kind: UnifiedViewTabKind, subtitle?: string): OpenTab {
  if (kind === 'graph') {
    return {
      fileId: VIEW_TAB_IDS.graph,
      kind: 'graph',
      title: 'Project Graph',
      path: 'Interactive Architecture Graph',
      isDirty: false,
    };
  }
  if (kind === 'stats') {
    return {
      fileId: VIEW_TAB_IDS.stats,
      kind: 'stats',
      title: 'GitHub Profile',
      path: 'GitHub Profile & Coding Activity',
      isDirty: false,
    };
  }
  return {
    fileId: VIEW_TAB_IDS.schema,
    kind: 'schema',
    title: subtitle ? `${subtitle} Schema` : 'Schema Graph',
    path: 'Database ER Diagram',
    isDirty: false,
  };
}

export function isAppModeMatchingViewTab(appMode: AppMode, tab: OpenTab): boolean {
  const kind = getViewTabKind(tab);
  return kind !== null && appMode === kind;
}

export interface TabCloseResolution {
  nextTabs: OpenTab[];
  adjacentTab: OpenTab | null;
  adjacentViewKind: UnifiedViewTabKind | null;
  fallbackFileTab: OpenTab | null;
  /** View tab to switch back to when the file was opened directly from an open view tab. */
  returnViewKind: UnifiedViewTabKind | null;
}

const originViewByFileId = new Map<string, UnifiedViewTabKind>();

export function recordFileOriginView(fileId: string, viewKind: UnifiedViewTabKind): void {
  if (!fileId) return;
  originViewByFileId.set(fileId, viewKind);
}

export function clearFileOriginView(fileId: string): void {
  if (!fileId) return;
  originViewByFileId.delete(fileId);
}

export function clearAllFileOriginViews(): void {
  originViewByFileId.clear();
}

export function consumeFileOriginView(fileId: string): UnifiedViewTabKind | null {
  if (!fileId) return null;
  const view = originViewByFileId.get(fileId) ?? null;
  originViewByFileId.delete(fileId);
  return view;
}

/** Compute surviving tabs and next active target when closing any tab (file or view). */
export function resolveNextTabAfterClose(
  prevTabs: OpenTab[],
  closingFileId: string,
  originViewKind?: UnifiedViewTabKind | null
): TabCloseResolution {
  const idx = prevTabs.findIndex((t) => t.fileId === closingFileId);
  const nextTabs = prevTabs.filter((t) => t.fileId !== closingFileId);
  if (idx === -1) {
    return {
      nextTabs,
      adjacentTab: null,
      adjacentViewKind: null,
      fallbackFileTab: null,
      returnViewKind: null,
    };
  }
  const clampedIdx = Math.min(idx, nextTabs.length);
  const adjacentTab = nextTabs[Math.min(idx, nextTabs.length - 1)] ?? null;
  const adjacentViewKind = adjacentTab ? getViewTabKind(adjacentTab) : null;
  const fallbackFileTab =
    nextTabs.slice(clampedIdx).find((t) => !isViewTab(t)) ??
    [...nextTabs.slice(0, clampedIdx)].reverse().find((t) => !isViewTab(t)) ??
    null;

  const originStillOpen =
    Boolean(originViewKind) && nextTabs.some((t) => getViewTabKind(t) === originViewKind);
  const returnViewKind = originStillOpen ? (originViewKind ?? null) : adjacentViewKind;

  return {
    nextTabs,
    adjacentTab,
    adjacentViewKind,
    fallbackFileTab,
    returnViewKind,
  };
}


