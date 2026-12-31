/**
 * @file src/appContainer/useWorkspaceNodeActions.ts
 * @description Provides file-navigation and node-creation actions for MindForge IDE: opening
 * files by ID or wikilink, creating nested files/folders without duplicates, opening disk paths
 * returned by LSP/search, copying paths, and installing plugins by canonical ID.
 * @calledBy src/appContainer/AppContainer.tsx
 */
import { useCallback } from 'react';
import type {
  AppMode,
  DailyActivity,
  FileWithPath,
  OpenTab,
  PluginManifest,
  SqlDialect,
  WorkspaceNode,
} from '../types';
import { MARKETPLACE_PLUGINS, normalizePluginId } from '../data/plugins';
import {
  buildNodePath,
  inferLanguageFromName,
  resolveFileWikilink,
  sanitizeNodeName,
} from '../utils/workspace';
import { createInitialVimState, type VimState } from '../utils/vimEngine';
import { appendFileSnapshot, type FileSnapshot } from '../utils/fileHistory';
import { todayKey } from '../utils/storage';
import { fsCreateDir, fsPickFolder, fsWriteTextFile, isTauriRuntime, joinDiskPath, tauriRunShellCommand } from '../utils/tauriBridge';

export interface UseWorkspaceNodeActionsArgs {
  nodes: WorkspaceNode[];
  files: FileWithPath[];
  activeFileId: string | null;
  cursor: number;
  workspaceRootPath: string | null;
  sqlDialect: SqlDialect;
  latestNodesRef: React.MutableRefObject<WorkspaceNode[]>;
  cursorByFileRef: React.MutableRefObject<Record<string, number>>;
  navHistoryRef: React.MutableRefObject<Array<{ fileId: string; offset: number }>>;
  preModalFocusRef: React.MutableRefObject<{
    pane: 'primary' | 'split';
    fileId: string | null;
    cursor: number;
  } | null>;
  setNodes: React.Dispatch<React.SetStateAction<WorkspaceNode[]>>;
  setTabs: React.Dispatch<React.SetStateAction<OpenTab[]>>;
  setActiveFileId: React.Dispatch<React.SetStateAction<string | null>>;
  setAppMode: (mode: AppMode) => void;
  setCursor: React.Dispatch<React.SetStateAction<number>>;
  setScrollPct: React.Dispatch<React.SetStateAction<number>>;
  setVim: React.Dispatch<React.SetStateAction<VimState>>;
  setSavedBaselines: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  setEditorFocusSignal: React.Dispatch<React.SetStateAction<number>>;
  setActivity: React.Dispatch<React.SetStateAction<DailyActivity[]>>;
  setFileHistory: React.Dispatch<React.SetStateAction<Record<string, FileSnapshot[]>>>;
  loadDiskWorkspaceFromRoot: (
    rootPath: string,
    opts?: { restoreSession?: boolean }
  ) => Promise<WorkspaceNode[]>;
  handleInstallPlugin: (plugin: PluginManifest) => void;
  showToast: (msg: string) => void;
}

/**
 * Groups workspace node creation, file/wikilink/disk navigation, activity counters, and
 * snapshot recording into one reusable hook.
 */
export function useWorkspaceNodeActions({
  nodes,
  files,
  activeFileId,
  cursor,
  workspaceRootPath,
  sqlDialect,
  latestNodesRef,
  cursorByFileRef,
  navHistoryRef,
  preModalFocusRef,
  setNodes,
  setTabs,
  setActiveFileId,
  setAppMode,
  setCursor,
  setScrollPct,
  setVim,
  setSavedBaselines,
  setEditorFocusSignal,
  setActivity,
  setFileHistory,
  loadDiskWorkspaceFromRoot,
  handleInstallPlugin,
  showToast,
}: UseWorkspaceNodeActionsArgs) {
  const bumpActivity = useCallback(
    (delta: Partial<DailyActivity>) => {
      const key = todayKey();
      setActivity((prev) => {
        const idx = prev.findIndex((d) => d.date === key);
        if (idx === -1) {
          return [
            ...prev,
            {
              date: key,
              activeSeconds: delta.activeSeconds ?? 0,
              keystrokes: delta.keystrokes ?? 0,
              wordsWritten: delta.wordsWritten ?? 0,
              notesCreated: delta.notesCreated ?? 0,
              notesEdited: delta.notesEdited ?? 0,
            },
          ];
        }
        const next = [...prev];
        const cur = next[idx];
        next[idx] = {
          ...cur,
          activeSeconds: cur.activeSeconds + (delta.activeSeconds ?? 0),
          keystrokes: cur.keystrokes + (delta.keystrokes ?? 0),
          wordsWritten: Math.max(0, cur.wordsWritten + (delta.wordsWritten ?? 0)),
          notesCreated: cur.notesCreated + (delta.notesCreated ?? 0),
          notesEdited: cur.notesEdited + (delta.notesEdited ?? 0),
        };
        return next;
      });
    },
    [setActivity]
  );

  const openFileById = useCallback(
    (id: string, jumpOffset?: number) => {
      const found = files.find((f) => f.id === id);
      if (!found) return;
      if (activeFileId) cursorByFileRef.current[activeFileId] = cursor;
      setTabs((prev) =>
        prev.some((t) => t.fileId === id)
          ? prev
          : [...prev, { fileId: id, title: found.name, path: found.path, isDirty: false }]
      );
      setActiveFileId(id);
      setAppMode('normal');
      const restoredOffset =
        jumpOffset !== undefined
          ? Math.max(0, Math.min(jumpOffset, found.content.length))
          : Math.max(0, Math.min(cursorByFileRef.current[id] ?? 0, found.content.length));
      if (jumpOffset !== undefined) {
        // Explicit jump (Ctrl+G / Ctrl+Shift+O): never let modal-close restore the old cursor
        preModalFocusRef.current = null;
        cursorByFileRef.current[id] = restoredOffset;
      }
      setCursor(restoredOffset);
      setScrollPct(0);
      setVim((v) => ({ ...createInitialVimState(), register: v.register, registerLinewise: v.registerLinewise }));
      setEditorFocusSignal((s) => s + 1);
    },
    [
      files,
      activeFileId,
      cursor,
      cursorByFileRef,
      preModalFocusRef,
      setTabs,
      setActiveFileId,
      setAppMode,
      setCursor,
      setScrollPct,
      setVim,
      setEditorFocusSignal,
    ]
  );

  /** Creates a file or nested directory path while strictly avoiding sibling duplicates. */
  const createNodeByPath = useCallback(
    (
      kind: 'file' | 'folder',
      parentId: string | null,
      rawName: string,
      initialContent?: string,
      overrideRootPath?: string | null,
      overrideNodes?: WorkspaceNode[]
    ) => {
      const effectiveRoot = overrideRootPath !== undefined ? overrideRootPath : workspaceRootPath;
      const isInternalConfig = rawName.trim().startsWith('.mindforge/');

      if (!effectiveRoot && !isInternalConfig) {
        void fsPickFolder().then(async (picked) => {
          if (!picked) return;
          try {
            const loadedNodes = await loadDiskWorkspaceFromRoot(picked);
            showToast(`Opened folder: ${picked}`);
            createNodeByPath(kind, parentId, rawName, initialContent, picked, loadedNodes);
          } catch (err) {
            showToast(err instanceof Error ? err.message : 'Failed to open project folder');
          }
        });
        return;
      }

      const segments = rawName
        .split('/')
        .map((s) => sanitizeNodeName(s))
        .filter(Boolean);
      if (segments.length === 0) {
        showToast('Enter a valid file or folder name');
        return;
      }

      const now = new Date().toISOString();
      let currentParent = parentId;
      let createdAnyFolder = false;
      const working = [...(overrideNodes ?? latestNodesRef.current)];

      const folderSegments = kind === 'folder' ? segments : segments.slice(0, -1);
      for (const seg of folderSegments) {
        const existing = working.find(
          (n) => n.parentId === currentParent && n.name.toLowerCase() === seg.toLowerCase()
        );
        if (existing) {
          if (existing.kind !== 'folder') {
            showToast(`Cannot create folder "${seg}" — a file with that name already exists`);
            return;
          }
          currentParent = existing.id;
        } else {
          const folderNode: WorkspaceNode = {
            id: `dir_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            name: seg,
            kind: 'folder',
            parentId: currentParent,
            createdAt: now,
            updatedAt: now,
          };
          working.push(folderNode);
          createdAnyFolder = true;
          currentParent = folderNode.id;
        }
      }

      if (kind === 'folder') {
        if (!createdAnyFolder) {
          showToast(`Folder "${segments.join('/')}" already exists`);
          setEditorFocusSignal((s) => s + 1);
          return;
        }
        latestNodesRef.current = working;
        setNodes(working);
        if (effectiveRoot && currentParent) {
          const relFolder = buildNodePath(currentParent, working);
          void fsCreateDir(joinDiskPath(effectiveRoot, relFolder));
        }
        showToast(`Created directory "${segments.join('/')}"`);
        setEditorFocusSignal((s) => s + 1);
        return;
      }

      const fileName = segments[segments.length - 1];
      const existingSibling = working.find(
        (n) => n.parentId === currentParent && n.name.toLowerCase() === fileName.toLowerCase()
      );
      if (existingSibling) {
        if (existingSibling.kind === 'file') {
          const existingPath = buildNodePath(existingSibling.id, working);
          setTabs((prev) =>
            prev.some((t) => t.fileId === existingSibling.id)
              ? prev
              : [...prev, { fileId: existingSibling.id, title: existingSibling.name, path: existingPath, isDirty: false }]
          );
          setActiveFileId(existingSibling.id);
          setAppMode('normal');
          showToast(`Already exists — opened ${existingPath}`);
        } else {
          showToast(`A folder named "${fileName}" already exists here`);
        }
        return;
      }

      const lang = inferLanguageFromName(fileName);
      const starter =
        initialContent ??
        (lang === 'markdown'
          ? `# ${fileName.replace(/\.md$/i, '')}\n\n`
          : lang === 'python'
            ? `# ${fileName} — Linked to [[docs/Architecture]]\n\ndef main() -> None:\n    pass\n`
            : lang === 'sql'
              ? `-- ${fileName} (${sqlDialect.toUpperCase()}) — Linked to [[docs/Architecture]]\n\nSELECT * FROM users LIMIT 10;\n`
              : lang === 'typescript' || lang === 'javascript'
                ? `// ${fileName} — Reference: [[docs/Architecture]]\n\nexport function init() {\n  return true;\n}\n`
                : lang === 'css'
                  ? `/* ${fileName} — Tokens from [[.mindforge/init.lua]] */\n\n`
                  : lang === 'lua'
                    ? `-- ${fileName}\n`
                    : '');

      const fileNode: WorkspaceNode = {
        id: `file_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: fileName,
        kind: 'file',
        parentId: currentParent,
        language: lang,
        content: starter,
        createdAt: now,
        updatedAt: now,
      };
      const nextNodes = [...working, fileNode];
      const fullPath = buildNodePath(fileNode.id, nextNodes);
      if (activeFileId) cursorByFileRef.current[activeFileId] = cursor;
      latestNodesRef.current = nextNodes;
      setNodes(nextNodes);
      if (effectiveRoot && !fullPath.startsWith('.mindforge/')) {
        const absTarget = joinDiskPath(effectiveRoot, fullPath);
        if (starter.startsWith('data:image/')) {
          // Never write literal data-URI text to disk as a PNG; decode to real binary bytes in Tauri.
          const commaIdx = starter.indexOf(',');
          const b64 = commaIdx >= 0 ? starter.slice(commaIdx + 1) : '';
          if (b64 && isTauriRuntime()) {
            const safePath = absTarget.replace(/'/g, "''");
            const cmd = `powershell -NoProfile -Command "[IO.File]::WriteAllBytes('${safePath}', [Convert]::FromBase64String('${b64}'))"`;
            void tauriRunShellCommand(cmd, effectiveRoot).catch(() => {});
          }
        } else {
          void fsWriteTextFile(absTarget, starter);
        }
      }
      setTabs((prev) =>
        prev.some((t) => t.fileId === fileNode.id)
          ? prev
          : [...prev, { fileId: fileNode.id, title: fileName, path: fullPath, isDirty: false }]
      );
      setActiveFileId(fileNode.id);
      setAppMode('normal');
      cursorByFileRef.current[fileNode.id] = starter.length;
      setCursor(starter.length);
      setVim((v) => ({ ...createInitialVimState(), subMode: 'insert', register: v.register }));
      bumpActivity({ notesCreated: 1 });
      showToast(
        effectiveRoot && !fullPath.startsWith('.mindforge/')
          ? `Created ${joinDiskPath(effectiveRoot, fullPath)}`
          : `Created ${fullPath}`
      );
      setEditorFocusSignal((s) => s + 1);
    },
    [
      nodes,
      workspaceRootPath,
      sqlDialect,
      activeFileId,
      cursor,
      cursorByFileRef,
      loadDiskWorkspaceFromRoot,
      setNodes,
      setTabs,
      setActiveFileId,
      setAppMode,
      setCursor,
      setVim,
      setEditorFocusSignal,
      bumpActivity,
      showToast,
    ]
  );

  const openWikilink = useCallback(
    (target: string) => {
      const resolved = resolveFileWikilink(target, files);
      if (resolved) {
        openFileById(resolved.id);
      } else {
        const hasExt = /\.[a-z0-9]+$/i.test(target);
        const targetPath = hasExt ? target : target.includes('/') ? `${target}.md` : `docs/${target}.md`;
        createNodeByPath('file', null, targetPath);
      }
    },
    [files, openFileById, createNodeByPath]
  );

  /** Opens an external disk file (e.g., from Go-to-Definition) and jumps to the target line/column. */
  const handleOpenDiskFile = useCallback(
    (_absPath: string, relPath: string, content: string, line1Based: number, col1Based: number) => {
      const normalizedRel = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
      const targetLines = content.split('\n');
      const lineIdx = Math.max(0, Math.min(line1Based - 1, targetLines.length - 1));
      let offset = 0;
      for (let i = 0; i < lineIdx; i++) offset += (targetLines[i]?.length ?? 0) + 1;
      offset += Math.max(0, col1Based - 1);
      const clampedOffset = Math.min(offset, content.length);

      const existing = files.find(
        (f) => f.path.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase() === normalizedRel.toLowerCase()
      );
      if (existing) {
        if (activeFileId) cursorByFileRef.current[activeFileId] = cursor;
        navHistoryRef.current.push({ fileId: activeFileId ?? existing.id, offset: cursor });
        cursorByFileRef.current[existing.id] = clampedOffset;
        openFileById(existing.id);
        setCursor(clampedOffset);
        setEditorFocusSignal((s) => s + 1);
        return;
      }

      const parts = normalizedRel.split('/').filter(Boolean);
      if (parts.length === 0) return;
      const now = new Date().toISOString();
      const working = [...latestNodesRef.current];
      let parentId: string | null = null;
      for (let i = 0; i < parts.length - 1; i++) {
        const seg = parts[i];
        const foundDir = working.find(
          (n) => n.kind === 'folder' && n.parentId === parentId && n.name.toLowerCase() === seg.toLowerCase()
        );
        if (foundDir) {
          parentId = foundDir.id;
        } else {
          const folderNode: WorkspaceNode = {
            id: `dir_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            name: seg,
            kind: 'folder',
            parentId,
            createdAt: now,
            updatedAt: now,
          };
          working.push(folderNode);
          parentId = folderNode.id;
        }
      }
      const fileName = parts[parts.length - 1];
      const fileNode: WorkspaceNode = {
        id: `file_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: fileName,
        kind: 'file',
        parentId,
        language: inferLanguageFromName(fileName),
        content,
        createdAt: now,
        updatedAt: now,
      };
      working.push(fileNode);
      if (activeFileId) {
        cursorByFileRef.current[activeFileId] = cursor;
        navHistoryRef.current.push({ fileId: activeFileId, offset: cursor });
      }
      setNodes(working);
      setSavedBaselines((prev) => ({ ...prev, [fileNode.id]: content }));
      setTabs((prev) =>
        prev.some((t) => t.fileId === fileNode.id)
          ? prev
          : [...prev, { fileId: fileNode.id, title: fileName, path: normalizedRel, isDirty: false }]
      );
      setActiveFileId(fileNode.id);
      setAppMode('normal');
      cursorByFileRef.current[fileNode.id] = clampedOffset;
      setCursor(clampedOffset);
      setEditorFocusSignal((s) => s + 1);
      showToast(`Opened ${normalizedRel}:${line1Based}`);
    },
    [
      files,
      activeFileId,
      cursor,
      latestNodesRef,
      cursorByFileRef,
      navHistoryRef,
      openFileById,
      setNodes,
      setSavedBaselines,
      setTabs,
      setActiveFileId,
      setAppMode,
      setCursor,
      setEditorFocusSignal,
      showToast,
    ]
  );

  const recordFileSnapshot = useCallback(
    (fileId: string, content: string, label: string) => {
      setFileHistory((prev) => appendFileSnapshot(prev, fileId, content, label));
    },
    [setFileHistory]
  );

  const copyPathToClipboard = useCallback(
    (path: string) => {
      if (navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(path);
      }
      showToast(`Copied path: ${path}`);
    },
    [showToast]
  );

  const handleInstallPluginById = useCallback(
    (pluginId: string) => {
      const canonical = normalizePluginId(pluginId);
      const manifest = MARKETPLACE_PLUGINS.find((p) => p.id === canonical);
      if (manifest) {
        handleInstallPlugin(manifest);
      } else {
        setAppMode('marketplace');
      }
    },
    [handleInstallPlugin, setAppMode]
  );

  return {
    bumpActivity,
    openFileById,
    createNodeByPath,
    openWikilink,
    handleOpenDiskFile,
    recordFileSnapshot,
    copyPathToClipboard,
    handleInstallPluginById,
  };
}
