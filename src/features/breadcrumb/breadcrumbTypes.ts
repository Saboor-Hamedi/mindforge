/**
 * @file src/features/breadcrumb/breadcrumbTypes.ts
 * @description Shared types and pure directory/symbol helpers for the Breadcrumb Bar
 * and UnifiedDropdown system.
 * @calledBy
 *  - src/features/breadcrumb/BreadcrumbBar.tsx
 *  - src/features/breadcrumb/UnifiedDropdown.tsx
 * @collaborators
 *  - src/types.ts (FileWithPath)
 */
import { FileWithPath } from '../../types';

export interface BreadcrumbSymbolItem {
  name: string;
  kind: 'class' | 'fn' | 'type' | 'table' | 'heading';
  line: number; // 0-based
  indent: number;
}

export type BreadcrumbDropdownState =
  | { kind: 'folder'; dirPath: string; anchorIndex: number }
  | { kind: 'symbol'; anchorIndex: number }
  | null;

export interface FolderEntry {
  kind: 'folder' | 'file';
  name: string;
  fullPath: string;
  file?: FileWithPath;
  childCount?: number;
}

/** Return the visual glyph and accent color for a parsed code symbol kind. */
export function getSymbolGlyph(kind: BreadcrumbSymbolItem['kind']): { glyph: string; color: string } {
  switch (kind) {
    case 'class':
      return { glyph: 'C', color: '#F59E0B' };
    case 'fn':
      return { glyph: 'ƒ', color: '#60A5FA' };
    case 'table':
      return { glyph: 'T', color: '#34D399' };
    case 'heading':
      return { glyph: '#', color: '#C084FC' };
    case 'type':
    default:
      return { glyph: 'τ', color: '#2DD4BF' };
  }
}

/** Return the parent POSIX directory path for a normalized relative path. */
export function parentDirOf(p: string): string {
  const clean = p.replace(/^\/+|\/+$/g, '');
  const idx = clean.lastIndexOf('/');
  return idx >= 0 ? clean.slice(0, idx) : '';
}

/** List direct child folders and files inside `dirPath` sorted folders-first. */
export function listDirectoryEntries(files: FileWithPath[], dirPath: string): FolderEntry[] {
  const prefix = dirPath ? `${dirPath}/` : '';
  const folderCounts = new Map<string, number>();
  const directFiles: FolderEntry[] = [];

  for (const f of files) {
    const norm = f.path.replace(/^\/+/, '');
    if (prefix && !norm.startsWith(prefix)) continue;
    const rest = prefix ? norm.slice(prefix.length) : norm;
    if (!rest) continue;
    const slashIdx = rest.indexOf('/');
    if (slashIdx >= 0) {
      const folderName = rest.slice(0, slashIdx);
      folderCounts.set(folderName, (folderCounts.get(folderName) ?? 0) + 1);
    } else {
      directFiles.push({
        kind: 'file',
        name: rest,
        fullPath: norm,
        file: f,
      });
    }
  }

  const folders: FolderEntry[] = Array.from(folderCounts.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, childCount]) => ({
      kind: 'folder',
      name,
      fullPath: prefix ? `${prefix}${name}` : name,
      childCount,
    }));

  directFiles.sort((a, b) => a.name.localeCompare(b.name));
  return [...folders, ...directFiles];
}
