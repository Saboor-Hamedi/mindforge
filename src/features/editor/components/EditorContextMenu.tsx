/**
 * EditorContextMenu.tsx
 * -----------------------------------------------------------------------------
 * Shared document formatting helper + right-click context menu for CodeEditor.
 * Deduplicates the Python/SQL/HTML/CSS/JSON formatting logic previously repeated
 * between the top Action Bar and the editor right-click menu.
 */

import React, { useMemo } from 'react';
import {
  Code2,
  History,
  Keyboard,
  Play,
  Replace,
  Search,
  Sparkles,
  SplitSquareHorizontal,
  Wand2,
} from 'lucide-react';
import { EditorView } from '@codemirror/view';
import { AppSettings, FileWithPath, ThemePalette } from '../../../types';
import { formatPythonCode } from '../../../utils/pythonEngine';
import { formatSqlCode } from '../../../utils/sqlEngine';
import { formatCss, formatHtml, formatJson } from '../utils/webFormatter';
import { fsWriteTextFile, joinDiskPath } from '../../../utils/tauriBridge';
import { formatKeyComboDisplay } from '../../../utils/vscodeImport';
import { MenuContainer, MenuEntry } from '../../../components/ui';

/**
 * Formats the active buffer using the built-in language formatter, updates
 * React state, persists directly to disk if mounted, and displays a toast.
 */
export function formatAndSaveDocument(params: {
  file: FileWithPath;
  settings: AppSettings;
  cursor: number;
  workspaceRootPath: string | null;
  onChangeContent: (nextContent: string, nextCursor?: number) => void;
  onStatusToast: (msg: string) => void;
}): void {
  const { file, settings, cursor, workspaceRootPath, onChangeContent, onStatusToast } = params;
  const isSqlFile = file.language === 'sql';
  const tabSz = settings.tabSize || 2;
  const formatted = isSqlFile
    ? formatSqlCode(file.content, settings.sqlFormatUppercase ?? true)
    : file.language === 'html'
      ? formatHtml(file.content, tabSz)
      : file.language === 'css'
        ? formatCss(file.content, tabSz)
        : file.language === 'json'
          ? formatJson(file.content, tabSz)
          : formatPythonCode(file.content);

  if (formatted === file.content) {
    onStatusToast('Already formatted');
    return;
  }

  onChangeContent(formatted, Math.min(cursor, formatted.length));
  if (workspaceRootPath && !file.path.startsWith('.mindforge/')) {
    void fsWriteTextFile(joinDiskPath(workspaceRootPath, file.path), formatted);
  }
  onStatusToast(
    isSqlFile
      ? `Formatted & saved SQL (${settings.sqlDialect})`
      : `Formatted & saved ${file.language.toUpperCase()}`
  );
}

interface EditorContextMenuProps {
  point: { x: number; y: number } | null;
  file: FileWithPath;
  settings: AppSettings;
  palette: ThemePalette;
  isHtmlFile: boolean;
  isPythonFile: boolean;
  isSqlFile: boolean;
  viewRef: React.RefObject<EditorView | null>;
  onClose: () => void;
  onRunCodeFile?: () => void;
  onFormatDocument: () => void;
  onOpenFind: (withReplace: boolean) => void;
  onGoToDefinitionAtHead: (pos: number) => void;
  onOpenRename: () => void;
  onOpenHistory: () => void;
  onSplitFile: (file: FileWithPath) => void;
}

export const EditorContextMenu: React.FC<EditorContextMenuProps> = React.memo(({
  point,
  file,
  settings,
  palette,
  isHtmlFile,
  isPythonFile,
  isSqlFile,
  viewRef,
  onClose,
  onRunCodeFile,
  onFormatDocument,
  onOpenFind,
  onGoToDefinitionAtHead,
  onOpenRename,
  onOpenHistory,
  onSplitFile,
}) => {
  const items = useMemo<MenuEntry[]>(() => {
    const kb = (id: string, fallback: string) => {
      const found = settings.keybindings.find((k) => k.id === id);
      return formatKeyComboDisplay(found?.keys || fallback);
    };

    const list: MenuEntry[] = [];
    if (
      isHtmlFile ||
      isPythonFile ||
      isSqlFile ||
      file.language === 'javascript' ||
      file.language === 'typescript'
    ) {
      list.push({
        id: 'ctx_run',
        label: isHtmlFile ? 'Preview in Browser' : 'Run File',
        shortcut: isSqlFile ? kb('runCode', 'ctrl+enter') : 'F5',
        icon: <Play className="h-3.5 w-3.5" />,
        onSelect: () => onRunCodeFile?.(),
      });
    }
    if (
      isPythonFile ||
      isSqlFile ||
      file.language === 'html' ||
      file.language === 'css' ||
      file.language === 'json'
    ) {
      list.push({
        id: 'ctx_format',
        label: 'Format Document',
        shortcut: kb('formatCode', 'ctrl+alt+l'),
        icon: <Wand2 className="h-3.5 w-3.5" />,
        onSelect: onFormatDocument,
      });
    }
    if (list.length > 0) list.push({ kind: 'separator', id: 'ctx_sep_1' });

    list.push(
      {
        id: 'ctx_find',
        label: 'Find in File',
        shortcut: kb('findInFile', 'ctrl+f'),
        icon: <Search className="h-3.5 w-3.5" />,
        onSelect: () => onOpenFind(false),
      },
      {
        id: 'ctx_replace',
        label: 'Replace in File',
        shortcut: kb('replaceInFile', 'ctrl+h'),
        icon: <Replace className="h-3.5 w-3.5" />,
        onSelect: () => onOpenFind(true),
      },
      {
        id: 'ctx_def',
        label: 'Go to Definition',
        shortcut: kb('goToDefinition', 'f12'),
        icon: <Code2 className="h-3.5 w-3.5" />,
        onSelect: () => {
          const view = viewRef.current;
          if (!view) return;
          onGoToDefinitionAtHead(view.state.selection.main.head);
        },
      },
      {
        id: 'ctx_rename',
        label: 'Rename Symbol',
        shortcut: kb('renameSymbol', 'f2'),
        icon: <Sparkles className="h-3.5 w-3.5" />,
        onSelect: onOpenRename,
      },
      { kind: 'separator', id: 'ctx_sep_2' },
      {
        id: 'ctx_history',
        label: 'File History & Diff',
        icon: <History className="h-3.5 w-3.5" />,
        onSelect: onOpenHistory,
      },
      {
        id: 'ctx_split',
        label: 'Split Editor',
        icon: <SplitSquareHorizontal className="h-3.5 w-3.5" />,
        onSelect: () => onSplitFile(file),
      },
      {
        id: 'ctx_shortcuts',
        label: 'Customize Shortcuts…',
        shortcut: kb('openShortcuts', 'ctrl+?'),
        icon: <Keyboard className="h-3.5 w-3.5" />,
        onSelect: () => {
          window.dispatchEvent(
            new CustomEvent('mindforge:open-settings-tab', { detail: { section: 'keybindings' } })
          );
        },
      }
    );
    return list;
  }, [
    file,
    isHtmlFile,
    isPythonFile,
    isSqlFile,
    onFormatDocument,
    onGoToDefinitionAtHead,
    onOpenFind,
    onOpenHistory,
    onOpenRename,
    onRunCodeFile,
    onSplitFile,
    settings.keybindings,
    viewRef,
  ]);

  return (
    <MenuContainer
      open={Boolean(point)}
      point={point}
      palette={palette}
      width={236}
      onClose={onClose}
      items={items}
    />
  );
});
