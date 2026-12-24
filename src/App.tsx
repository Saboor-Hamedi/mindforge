import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Columns2,
  Eye,
  Maximize2,
  Minimize2,
  Plus,
  Search,
  Terminal as TerminalIcon,
  X,
} from 'lucide-react';
import {
  AiMessage,
  AppMode,
  AppSettings,
  CaretKind,
  CustomKeymap,
  DailyActivity,
  EditorFont,
  FileWithPath,
  KeybindingActionId,
  LuaDiagnostic,
  LunaStyle,
  OpenTab,
  PluginManifest,
  RightPaneTab,
  ScanResult,
  SidebarView,
  SqlDialect,
  WorkspaceNode,
} from './types';
import { getThemePalette, hexWithAlpha, PACK_THEME_KINDS, parseThemeKind } from './data/themes';
import { MARKETPLACE_PLUGINS, normalizePluginId } from './data/plugins';
import { SEED_WORKSPACE } from './data/seedWorkspace';
import { parseSoundProfile } from './utils/soundEngine';
import { countWords, getRowCol } from './utils/wikilinks';
import {
  buildNodePath,
  collectDescendantIds,
  duplicateNodeSubtree,
  getAllFilesWithPaths,
  getLanguageBadge,
  inferLanguageFromName,
  moveNodesToParent,
  resolveFileWikilink,
} from './utils/workspace';
import { countExcludedNodes, filterVisibleFiles } from './utils/excludeFilter';
import { evaluateLuaConfig, serializeSettingsToLua } from './utils/luaEngine';
import { formatPythonCode, runPythonSnippet } from './utils/pythonEngine';
import { formatSqlCode, runSqlScript } from './utils/sqlEngine';
import { eventToKeyCombo, formatKeyComboDisplay, normalizeKeyCombo } from './utils/vscodeImport';
import { createInitialVimState, VimState } from './utils/vimEngine';
import {
  loadActiveFileId,
  loadActivity,
  loadAiMessages,
  loadCmdHistory,
  loadScans,
  loadSettings,
  loadTabs,
  loadWorkspace,
  saveActiveFileId,
  saveActivity,
  saveAiMessages,
  saveCmdHistory,
  saveScans,
  saveSettings,
  saveTabs,
  saveWorkspace,
  todayKey,
} from './utils/storage';
import { ActivityRail } from './components/ActivityRail';
import { ExplorerSidebar, MINDFORGE_DRAG_MIME } from './components/ExplorerSidebar';
import { CodeEditor } from './components/CodeEditor';
import { RightInspector } from './components/RightInspector';
import { KnowledgeGraphView } from './components/KnowledgeGraphView';
import { MarketplaceView } from './components/MarketplaceView';
import { SettingsSection, SettingsStudio } from './components/SettingsStudio';
import { DocsHubView } from './components/DocsHubView';
import { LunaLine } from './components/LunaLine';
import { WelcomeDashboard } from './components/WelcomeDashboard';
import { HelpView, StatsView, WebScanView } from './components/SecondaryViews';
import { TerminalDrawer } from './components/TerminalDrawer';
import { CommandDock } from './components/CommandDock';
import { GlobalTooltipLayer } from './components/IdeTooltip';
import {
  CreateNodeModal,
  DeleteConfirmModal,
  QuickPaletteModal,
  RenameModal,
} from './components/Modals';

export default function App() {
  const [nodes, setNodes] = useState<WorkspaceNode[]>(() => loadWorkspace());
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [tabs, setTabs] = useState<OpenTab[]>(() => loadTabs(loadWorkspace()));
  const [activeFileId, setActiveFileId] = useState<string | null>(() => loadActiveFileId(loadTabs(loadWorkspace())));
  const [activity, setActivity] = useState<DailyActivity[]>(() => loadActivity());
  const [scans, setScans] = useState<ScanResult[]>(() => loadScans());
  const [activeScan, setActiveScan] = useState<ScanResult | null>(() => loadScans()[0] ?? null);
  const [cmdHistory, setCmdHistory] = useState<string[]>(() => loadCmdHistory());
  const [aiMessages, setAiMessages] = useState<AiMessage[]>(() => loadAiMessages());

  const [appMode, setAppMode] = useState<AppMode>('normal');
  const [sidebarView, setSidebarView] = useState<SidebarView>('explorer');
  const [rightPaneOpen, setRightPaneOpen] = useState(true);
  const [rightPaneTab, setRightPaneTab] = useState<RightPaneTab>('preview');
  const [splitFileId, setSplitFileId] = useState<string | null>(null);
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [terminalOutput, setTerminalOutput] = useState<string | null>(null);
  const [commandDockOpen, setCommandDockOpen] = useState(false);
  const [paletteModal, setPaletteModal] = useState<{
    open: boolean;
    mode: 'files' | 'commands' | 'symbols' | 'line';
  }>({
    open: false,
    mode: 'files',
  });
  const [settingsInitialSection, setSettingsInitialSection] = useState<SettingsSection>('appearance');
  const [createRequest, setCreateRequest] = useState<{
    kind: 'file' | 'folder';
    parentId: string | null;
    parentPath: string;
  } | null>(null);
  const [renameTarget, setRenameTarget] = useState<WorkspaceNode | null>(null);
  const [deleteTargets, setDeleteTargets] = useState<WorkspaceNode[]>([]);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const [savedBaselines, setSavedBaselines] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const n of loadWorkspace()) {
      if (n.kind === 'file') initial[n.id] = n.content ?? '';
    }
    return initial;
  });

  const [cursor, setCursor] = useState(0);
  const [scrollPct, setScrollPct] = useState(0);
  const [vim, setVim] = useState<VimState>(() => createInitialVimState());
  const [customKeymaps, setCustomKeymaps] = useState<CustomKeymap[]>([]);
  const [luaDiagnostics, setLuaDiagnostics] = useState<LuaDiagnostic[]>([]);
  const [statusToast, setStatusToast] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [editorFocusSignal, setEditorFocusSignal] = useState(0);

  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setStatusToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setStatusToast(null), 3000);
  }, []);

  // Persist IDE state
  useEffect(() => saveWorkspace(nodes), [nodes]);
  useEffect(() => saveSettings(settings), [settings]);
  useEffect(() => saveTabs(tabs), [tabs]);
  useEffect(() => saveActiveFileId(activeFileId), [activeFileId]);
  useEffect(() => saveActivity(activity), [activity]);
  useEffect(() => saveScans(scans), [scans]);
  useEffect(() => saveCmdHistory(cmdHistory), [cmdHistory]);
  useEffect(() => saveAiMessages(aiMessages), [aiMessages]);

  const files = useMemo(() => getAllFilesWithPaths(nodes), [nodes]);
  const visibleFiles = useMemo(
    () => filterVisibleFiles(files, settings.excludePatterns),
    [files, settings.excludePatterns]
  );
  const excludedInfo = useMemo(
    () => countExcludedNodes(nodes, settings.excludePatterns),
    [nodes, settings.excludePatterns]
  );
  const activeFile = useMemo(() => files.find((f) => f.id === activeFileId) ?? null, [files, activeFileId]);
  const splitFile = useMemo(() => files.find((f) => f.id === splitFileId) ?? null, [files, splitFileId]);
  const initLuaFile = useMemo(
    () => files.find((f) => f.path.toLowerCase().endsWith('init.lua')) ?? null,
    [files]
  );

  // Initialize Lua keymaps & diagnostics on mount
  useEffect(() => {
    if (!initLuaFile) return;
    const res = evaluateLuaConfig(initLuaFile.content);
    setCustomKeymaps(res.keymaps);
    setLuaDiagnostics(res.diagnostics);
  }, []);

  // Track active seconds every 30s
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      const key = todayKey();
      setActivity((prev) => {
        const exists = prev.some((d) => d.date === key);
        if (!exists) return [...prev, { date: key, activeSeconds: 30, keystrokes: 0, wordsWritten: 0, notesCreated: 0, notesEdited: 0 }];
        return prev.map((d) => (d.date === key ? { ...d, activeSeconds: d.activeSeconds + 30 } : d));
      });
    }, 30000);
    return () => window.clearInterval(id);
  }, []);

  const activePlugins = useMemo(
    () => new Set(settings.installedPlugins.filter((id) => !settings.disabledPlugins.includes(id))),
    [settings.installedPlugins, settings.disabledPlugins]
  );

  // Auto-save plugin (Microsoft Auto Save): silently commit saved baselines after 2.5s idle
  useEffect(() => {
    if (!activePlugins.has('vscode.auto-save') || !activeFile) return;
    const baseline = savedBaselines[activeFile.id];
    if (baseline === activeFile.content) return;
    const timer = window.setTimeout(() => {
      saveWorkspace(nodes);
      setSavedBaselines((prev) => ({ ...prev, [activeFile.id]: activeFile.content }));
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [activePlugins, activeFile, savedBaselines, nodes]);

  const palette = useMemo(
    () => getThemePalette(settings.themeKind, settings.accentOverrides),
    [settings.themeKind, settings.accentOverrides]
  );

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleAdjustZoom = useCallback((deltaOrReset: number | 'reset') => {
    setSettings((prev) => {
      const nextZoom =
        deltaOrReset === 'reset'
          ? 1
          : Math.min(2.0, Math.max(0.7, Math.round((prev.zoomLevel + deltaOrReset) * 10) / 10));
      if (nextZoom === prev.zoomLevel) return prev;
      return { ...prev, zoomLevel: nextZoom };
    });
  }, []);

  const handleInstallPlugin = useCallback(
    (plugin: PluginManifest) => {
      setSettings((prev) => {
        const installed = prev.installedPlugins.includes(plugin.id)
          ? prev.installedPlugins
          : [...prev.installedPlugins, plugin.id];
        const disabled = prev.disabledPlugins.filter((id) => id !== plugin.id);
        return { ...prev, installedPlugins: installed, disabledPlugins: disabled };
      });
      showToast(`Installed & enabled ${plugin.name}`);
    },
    [showToast]
  );

  const handleUninstallPlugin = useCallback(
    (plugin: PluginManifest) => {
      setSettings((prev) => {
        const installed = prev.installedPlugins.filter((id) => id !== plugin.id);
        const disabled = prev.disabledPlugins.filter((id) => id !== plugin.id);
        const fallbackTheme =
          plugin.id === 'folke.tokyonight-pack' && PACK_THEME_KINDS.includes(prev.themeKind)
            ? 'ayu'
            : prev.themeKind;
        return {
          ...prev,
          themeKind: fallbackTheme,
          installedPlugins: installed,
          disabledPlugins: disabled,
        };
      });
      showToast(`Uninstalled ${plugin.name}`);
    },
    [showToast]
  );

  const handleTogglePluginEnabled = useCallback(
    (plugin: PluginManifest) => {
      setSettings((prev) => {
        const isDisabled = prev.disabledPlugins.includes(plugin.id);
        const disabled = isDisabled
          ? prev.disabledPlugins.filter((id) => id !== plugin.id)
          : [...prev.disabledPlugins, plugin.id];
        showToast(`${isDisabled ? 'Enabled' : 'Disabled'} ${plugin.name}`);
        return { ...prev, disabledPlugins: disabled };
      });
    },
    [showToast]
  );

  const applyLuaConfig = useCallback(
    (sourceOverride?: string) => {
      const luaText = sourceOverride ?? initLuaFile?.content;
      if (!luaText) {
        showToast('No .mindforge/init.lua found');
        return;
      }
      const res = evaluateLuaConfig(luaText);
      setCustomKeymaps(res.keymaps);
      setLuaDiagnostics(res.diagnostics);
      const validCatalogIds = new Set(MARKETPLACE_PLUGINS.map((p) => p.id));
      const requestedPlugins = res.plugins
        .map(normalizePluginId)
        .filter((id) => validCatalogIds.has(id));
      setSettings((prev) => {
        const mergedInstalled =
          requestedPlugins.length > 0
            ? Array.from(new Set([...prev.installedPlugins, ...requestedPlugins]))
            : prev.installedPlugins;
        const mergedDisabled =
          requestedPlugins.length > 0
            ? prev.disabledPlugins.filter((id) => !requestedPlugins.includes(id))
            : prev.disabledPlugins;
        return {
          ...prev,
          ...res.settingsPatch,
          installedPlugins: mergedInstalled,
          disabledPlugins: mergedDisabled,
          accentOverrides: {
            ...prev.accentOverrides,
            ...res.accentPatch,
          },
          lunaline: {
            ...prev.lunaline,
            ...res.lunalinePatch,
          },
        };
      });
      showToast(
        res.diagnostics.length > 0
          ? `Applied init.lua (${res.appliedCount} directives, ${res.diagnostics.length} notice)`
          : `Sourced init.lua (${res.appliedCount} directives · ${res.keymaps.length} keymaps${requestedPlugins.length ? ` · ${requestedPlugins.length} plugins` : ''})`
      );
    },
    [initLuaFile, showToast]
  );

  const syncSettingsToLua = useCallback(() => {
    const generated = serializeSettingsToLua(settings, customKeymaps);
    if (initLuaFile) {
      setNodes((prev) =>
        prev.map((n) =>
          n.id === initLuaFile.id ? { ...n, content: generated, updatedAt: new Date().toISOString() } : n
        )
      );
      setSavedBaselines((prev) => ({ ...prev, [initLuaFile.id]: generated }));
      showToast('Synced IDE settings & plugins to .mindforge/init.lua');
    } else {
      const now = new Date().toISOString();
      const id = `file_${Date.now()}`;
      setNodes((prev) => [
        ...prev,
        { id, name: 'init.lua', kind: 'file', parentId: null, language: 'lua', content: generated, createdAt: now, updatedAt: now },
      ]);
      setSavedBaselines((prev) => ({ ...prev, [id]: generated }));
      showToast('Created init.lua from settings');
    }
  }, [settings, customKeymaps, initLuaFile, showToast]);

  const bumpActivity = useCallback((delta: Partial<DailyActivity>) => {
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
  }, []);

  const openFileById = useCallback(
    (id: string, jumpOffset?: number) => {
      const found = files.find((f) => f.id === id);
      if (!found) return;
      setTabs((prev) =>
        prev.some((t) => t.fileId === id)
          ? prev
          : [...prev, { fileId: id, title: found.name, path: found.path, isDirty: false }]
      );
      setActiveFileId(id);
      setAppMode('normal');
      setCursor(jumpOffset ?? 0);
      setScrollPct(0);
      setVim((v) => ({ ...createInitialVimState(), register: v.register, registerLinewise: v.registerLinewise }));
      setEditorFocusSignal((s) => s + 1);
    },
    [files]
  );

  // Create file or directory — supports nested paths like "src/services/api.ts"
  const createNodeByPath = useCallback(
    (kind: 'file' | 'folder', parentId: string | null, rawName: string, initialContent?: string) => {
      const segments = rawName.split('/').map((s) => s.trim()).filter(Boolean);
      if (segments.length === 0) return;

      const now = new Date().toISOString();
      let currentParent = parentId;
      const added: WorkspaceNode[] = [];
      const working = [...nodes];

      const folderSegments = kind === 'folder' ? segments : segments.slice(0, -1);
      for (const seg of folderSegments) {
        const existing = working.find(
          (n) => n.kind === 'folder' && n.parentId === currentParent && n.name.toLowerCase() === seg.toLowerCase()
        );
        if (existing) {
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
          added.push(folderNode);
          currentParent = folderNode.id;
        }
      }

      if (kind === 'folder') {
        setNodes(working);
        showToast(`Created directory "${rawName}"`);
        return;
      }

      const fileName = segments[segments.length - 1];
      const lang = inferLanguageFromName(fileName);
      const starter =
        initialContent ??
        (lang === 'markdown'
          ? `# ${fileName.replace(/\.md$/i, '')}\n\n`
          : lang === 'python'
          ? `# ${fileName} — Linked to [[docs/Architecture]]\n\ndef main() -> None:\n    pass\n`
          : lang === 'sql'
          ? `-- ${fileName} (${settings.sqlDialect.toUpperCase()}) — Linked to [[docs/Architecture]]\n\nSELECT * FROM users LIMIT 10;\n`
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
      setNodes(nextNodes);
      setTabs((prev) => [...prev, { fileId: fileNode.id, title: fileName, path: fullPath, isDirty: false }]);
      setActiveFileId(fileNode.id);
      setAppMode('normal');
      setCursor(starter.length);
      setVim((v) => ({ ...createInitialVimState(), subMode: 'insert', register: v.register }));
      bumpActivity({ notesCreated: 1 });
      showToast(`Created ${fullPath}`);
      setEditorFocusSignal((s) => s + 1);
    },
    [nodes, bumpActivity, showToast]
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

  const closeTab = useCallback(
    (fileId: string) => {
      setTabs((prev) => {
        const idx = prev.findIndex((t) => t.fileId === fileId);
        const next = prev.filter((t) => t.fileId !== fileId);
        if (activeFileId === fileId) {
          setActiveFileId(next[Math.max(0, idx - 1)]?.fileId ?? null);
        }
        return next;
      });
    },
    [activeFileId]
  );

  const handleRenameNode = useCallback(
    (id: string, newName: string) => {
      setNodes((prev) => {
        const next = prev.map((n) =>
          n.id === id
            ? {
                ...n,
                name: newName,
                language: n.kind === 'file' ? inferLanguageFromName(newName) : undefined,
                updatedAt: new Date().toISOString(),
              }
            : n
        );
        setTabs((prevTabs) =>
          prevTabs.map((t) => {
            const path = buildNodePath(t.fileId, next);
            const node = next.find((x) => x.id === t.fileId);
            return node ? { ...t, title: node.name, path } : t;
          })
        );
        return next;
      });
      showToast(`Renamed to "${newName}"`);
    },
    [showToast]
  );

  const handleDeleteNodes = useCallback(
    (ids: string[]) => {
      const toRemove = new Set<string>();
      for (const id of ids) {
        for (const descId of collectDescendantIds(id, nodes)) {
          toRemove.add(descId);
        }
      }
      if (toRemove.size === 0) return;
      setNodes((prev) => prev.filter((n) => !toRemove.has(n.id)));
      setTabs((prev) => {
        const next = prev.filter((t) => !toRemove.has(t.fileId));
        if (activeFileId && toRemove.has(activeFileId)) {
          setActiveFileId(next[0]?.fileId ?? null);
        }
        return next;
      });
      if (splitFileId && toRemove.has(splitFileId)) setSplitFileId(null);
      showToast(
        ids.length > 1
          ? `Deleted ${ids.length} selected items (${toRemove.size} total nodes)`
          : 'Deleted from workspace'
      );
    },
    [nodes, activeFileId, splitFileId, showToast]
  );

  const handleMoveNodes = useCallback(
    (dragIds: string[], targetParentId: string | null) => {
      setNodes((prev) => {
        const next = moveNodesToParent(dragIds, targetParentId, prev);
        if (next === prev) return prev;
        setTabs((prevTabs) =>
          prevTabs.map((t) => {
            const path = buildNodePath(t.fileId, next);
            const node = next.find((x) => x.id === t.fileId);
            return node ? { ...t, title: node.name, path } : t;
          })
        );
        const targetName = targetParentId
          ? next.find((n) => n.id === targetParentId)?.name ?? 'folder'
          : 'workspace root';
        showToast(`Moved ${dragIds.length} item${dragIds.length === 1 ? '' : 's'} to ${targetName}`);
        return next;
      });
    },
    [showToast]
  );

  const handleDuplicateNodes = useCallback(
    (nodeIds: string[]) => {
      let latestCreated: WorkspaceNode | null = null;
      setNodes((prev) => {
        let working = prev;
        for (const id of nodeIds) {
          const res = duplicateNodeSubtree(id, working);
          working = res.nextNodes;
          if (res.createdRoot) latestCreated = res.createdRoot;
        }
        return working;
      });
      if (nodeIds.length === 1 && latestCreated && (latestCreated as WorkspaceNode).kind === 'file') {
        const createdFile = latestCreated as WorkspaceNode;
        setSavedBaselines((prev) => ({ ...prev, [createdFile.id]: createdFile.content ?? '' }));
      }
      showToast(`Duplicated ${nodeIds.length} item${nodeIds.length === 1 ? '' : 's'}`);
    },
    [showToast]
  );

  const handleChangeContent = useCallback(
    (nextContent: string, nextCursor?: number) => {
      if (!activeFileId) return;
      const prevWords = activeFile ? countWords(activeFile.content) : 0;
      const nextWords = countWords(nextContent);
      setNodes((prev) =>
        prev.map((n) =>
          n.id === activeFileId ? { ...n, content: nextContent, updatedAt: new Date().toISOString() } : n
        )
      );
      if (nextCursor !== undefined) setCursor(nextCursor);
      if (nextWords > prevWords) bumpActivity({ wordsWritten: nextWords - prevWords });
    },
    [activeFileId, activeFile, bumpActivity]
  );

  const toggleCheckboxAtLine = useCallback(
    (lineIndex: number) => {
      if (!activeFile) return;
      const lines = activeFile.content.split('\n');
      const line = lines[lineIndex];
      if (line === undefined) return;
      if (/^(\s*[-*+]\s+)\[ \]/.test(line)) lines[lineIndex] = line.replace(/^(\s*[-*+]\s+)\[ \]/, '$1[x]');
      else if (/^(\s*[-*+]\s+)\[[xX]\]/.test(line)) lines[lineIndex] = line.replace(/^(\s*[-*+]\s+)\[[xX]\]/, '$1[ ]');
      else return;
      handleChangeContent(lines.join('\n'));
    },
    [activeFile, handleChangeContent]
  );

  // Unified Python + SQL (PostgreSQL / MySQL / SQLite) + JavaScript + Lua runner
  const runActiveCodeFile = useCallback(() => {
    setTerminalOpen(true);
    if (!activeFile) {
      setTerminalOutput('Open a .py, .sql, .js, or .lua file to run it.');
      return;
    }
    if (activeFile.language === 'python') {
      const result = runPythonSnippet(activeFile.content, activeFile.path);
      const header = result.ok
        ? `▶ python3 ${activeFile.path} (${result.elapsedMs}ms)`
        : `✖ python3 ${activeFile.path} (${result.elapsedMs}ms)`;
      setTerminalOutput(`${header}\n${result.output}`);
      return;
    }
    if (activeFile.language === 'sql') {
      const dialect = settings.sqlDialect ?? 'postgresql';
      const result = runSqlScript(activeFile.content, dialect, activeFile.path);
      const tag = dialect === 'postgresql' ? 'psql' : dialect === 'mysql' ? 'mysql' : 'sqlite3';
      const header = result.ok
        ? `▶ ${tag} ${activeFile.path} (${result.elapsedMs}ms · ${result.rowCount} row${result.rowCount === 1 ? '' : 's'})`
        : `✖ ${tag} ${activeFile.path} (${result.elapsedMs}ms)`;
      setTerminalOutput(`${header}\n${result.output}`);
      return;
    }
    if (activeFile.language === 'lua') {
      applyLuaConfig(activeFile.content);
      setTerminalOutput(`▶ Sourced ${activeFile.path} into live IDE configuration.`);
      return;
    }
    if (activeFile.language !== 'javascript') {
      setTerminalOutput(`Open a .py, .sql, .js, or .lua file to execute it.`);
      return;
    }
    const logs: string[] = [];
    const mockConsole = {
      log: (...args: unknown[]) => logs.push(args.map((a) => (typeof a === 'object' ? JSON.stringify(a, null, 2) : String(a))).join(' ')),
      warn: (...args: unknown[]) => logs.push('[warn] ' + args.map(String).join(' ')),
      error: (...args: unknown[]) => logs.push('[error] ' + args.map(String).join(' ')),
    };
    try {
      const runnable = activeFile.content.replace(/\bexport\s+(default\s+)?/g, '');
      const fn = new Function('console', runnable);
      fn(mockConsole);
      setTerminalOutput(`▶ node ${activeFile.path}\n${logs.length ? logs.join('\n') : '(completed with no console output)'}`);
    } catch (err) {
      setTerminalOutput(`✖ Runtime error in ${activeFile.path}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [activeFile, settings.sqlDialect, applyLuaConfig]);

  const runWebScan = useCallback(
    async (url: string, opts: { full: boolean; probeForms: boolean; note: string }) => {
      setAppMode('scan_report');
      setScanning(true);
      setScanError(null);
      try {
        const res = await fetch('/api/scan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url, ...opts }),
        });
        const data = (await res.json()) as ScanResult & { error?: string };
        if (!res.ok) throw new Error(data.error || 'WebScan failed');
        setActiveScan(data);
        setScans((prev) => [data, ...prev.slice(0, 49)]);
        showToast(`Scan complete: ${data.findings.length} finding(s)`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Scan failed';
        setScanError(msg);
        showToast(msg);
      } finally {
        setScanning(false);
      }
    },
    [showToast]
  );

  const exportActiveFile = useCallback(() => {
    if (!activeFile) return;
    const blob = new Blob([activeFile.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeFile.name;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Exported ${activeFile.name}`);
  }, [activeFile, showToast]);

  const exportVaultJson = useCallback(() => {
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), nodes, scans, settings }, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mindforge-ide-backup-${todayKey()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Downloaded IDE workspace backup');
  }, [nodes, scans, settings, showToast]);

  const importFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const arr = Array.from(fileList);
      if (arr.length === 0) return;
      const now = new Date().toISOString();
      const created: WorkspaceNode[] = [];
      for (const f of arr) {
        const content = await f.text();
        created.push({
          id: `file_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name: f.name,
          kind: 'file',
          parentId: null,
          language: inferLanguageFromName(f.name),
          content,
          createdAt: now,
          updatedAt: now,
        });
      }
      setNodes((prev) => [...prev, ...created]);
      const first = created[0];
      if (first) {
        setTabs((prev) => [...prev, { fileId: first.id, title: first.name, path: first.name, isDirty: false }]);
        setActiveFileId(first.id);
        setAppMode('normal');
      }
      showToast(`Imported ${created.length} file${created.length === 1 ? '' : 's'}`);
    },
    [showToast]
  );

  // Colon command dispatcher
  const executeCommand = useCallback(
    (rawInput: string) => {
      const clean = rawInput.replace(/^:/, '').trim();
      if (!clean) return;
      setCmdHistory((prev) => [clean, ...prev.filter((h) => h !== clean)].slice(0, 200));

      const parts = clean.split(/\s+/);
      const cmd = parts[0].toLowerCase();
      const arg = parts.slice(1).join(' ').trim();

      switch (cmd) {
        case 'w':
        case 'write':
          saveWorkspace(nodes);
          if (activeFile) {
            setSavedBaselines((prev) => ({ ...prev, [activeFile.id]: activeFile.content }));
          }
          if (activeFile?.path.toLowerCase().endsWith('init.lua')) {
            applyLuaConfig(activeFile.content);
          } else {
            showToast(`Saved ${activeFile?.path ?? 'workspace'}`);
          }
          break;
        case 'q':
        case 'quit':
          if (appMode !== 'normal') setAppMode('normal');
          else if (activeFileId) closeTab(activeFileId);
          break;
        case 'wq':
        case 'x':
          saveWorkspace(nodes);
          if (activeFile) {
            setSavedBaselines((prev) => ({ ...prev, [activeFile.id]: activeFile.content }));
          }
          if (activeFile?.path.toLowerCase().endsWith('init.lua')) applyLuaConfig(activeFile.content);
          if (activeFileId) closeTab(activeFileId);
          break;
        case 'new':
          if (arg) createNodeByPath('file', null, arg);
          else setCreateRequest({ kind: 'file', parentId: null, parentPath: '' });
          break;
        case 'mkdir':
          if (arg) createNodeByPath('folder', null, arg);
          else setCreateRequest({ kind: 'folder', parentId: null, parentPath: '' });
          break;
        case 'r':
        case 'rename':
          if (!activeFile) break;
          if (arg) handleRenameNode(activeFile.id, arg);
          else setRenameTarget(activeFile);
          break;
        case 'd':
        case 'delete':
          if (activeFile) setDeleteTargets([activeFile]);
          break;
        case 'lua':
          if (initLuaFile) openFileById(initLuaFile.id);
          else createNodeByPath('file', null, '.mindforge/init.lua', serializeSettingsToLua(settings, customKeymaps));
          break;
        case 'source':
          applyLuaConfig();
          break;
        case 'plugins':
        case 'marketplace':
          setAppMode((m) => (m === 'marketplace' ? 'normal' : 'marketplace'));
          break;
        case 'run':
          runActiveCodeFile();
          break;
        case 'format':
          if (activeFile?.language === 'python') {
            const formatted = formatPythonCode(activeFile.content);
            handleChangeContent(formatted, Math.min(cursor, formatted.length));
            showToast('Formatted Python with Black Formatter (PEP 8)');
          } else if (activeFile?.language === 'sql') {
            const formatted = formatSqlCode(activeFile.content);
            handleChangeContent(formatted, Math.min(cursor, formatted.length));
            showToast(`Formatted SQL (${(settings.sqlDialect ?? 'postgresql').toUpperCase()})`);
          } else {
            showToast('Open a .py or .sql file to format');
          }
          break;
        case 'sql': {
          const low = arg.toLowerCase();
          const map: Record<string, SqlDialect> = {
            pg: 'postgresql',
            postgres: 'postgresql',
            postgresql: 'postgresql',
            mysql: 'mysql',
            mariadb: 'mysql',
            sqlite: 'sqlite',
            sqlite3: 'sqlite',
          };
          const next = map[low];
          if (next) {
            updateSettings({ sqlDialect: next });
            showToast(`SQL Dialect set to ${next.toUpperCase()}`);
          } else {
            const order: SqlDialect[] = ['postgresql', 'mysql', 'sqlite'];
            const idx = order.indexOf(settings.sqlDialect ?? 'postgresql');
            const cycled = order[(idx + 1) % order.length];
            updateSettings({ sqlDialect: cycled });
            showToast(`SQL Dialect switched to ${cycled.toUpperCase()}`);
          }
          break;
        }
        case 'keys':
        case 'keybindings':
          setSettingsInitialSection('keybindings');
          setAppMode('settings');
          break;
        case 'vscode':
        case 'import':
          setSettingsInitialSection('vscode');
          setAppMode('settings');
          break;
        case 'exclude':
        case 'ignore':
        case 'exclusions':
          setSettingsInitialSection('exclusions');
          setAppMode('settings');
          break;
        case 'zoom': {
          const low = arg.toLowerCase();
          if (low === 'in' || low === '+') {
            handleAdjustZoom(0.1);
            showToast('Zoomed in');
          } else if (low === 'out' || low === '-') {
            handleAdjustZoom(-0.1);
            showToast('Zoomed out');
          } else if (low === 'reset' || low === '100' || low === '100%' || !low) {
            handleAdjustZoom('reset');
            showToast('Zoom reset to 100%');
          } else {
            const pct = Number(low.replace('%', ''));
            if (!Number.isNaN(pct) && pct >= 70 && pct <= 200) {
              updateSettings({ zoomLevel: Math.round((pct / 100) * 10) / 10 });
              showToast(`Zoom set to ${Math.round(pct)}%`);
            } else {
              showToast('Usage: :zoom in | out | reset | 70-200');
            }
          }
          break;
        }
        case 'graph':
          setAppMode((m) => (m === 'graph' ? 'normal' : 'graph'));
          break;
        case 'export':
          exportActiveFile();
          break;
        case 'backup':
          exportVaultJson();
          break;
        case 'theme': {
          const parsed = parseThemeKind(arg);
          if (parsed) {
            updateSettings({ themeKind: parsed, accentOverrides: { accent: null, text: null } });
            showToast(`Theme: ${parsed}`);
          } else {
            showToast('Try: ayu, tokyonight, dracula, catppuccin, nord, gruvbox, kanagawa');
          }
          break;
        }
        case 'font': {
          const low = arg.toLowerCase();
          const font: EditorFont | null = low.includes('fira') ? 'Fira Code' : low.includes('victor') ? 'Victor Mono' : low.includes('jet') ? 'JetBrains Mono' : null;
          if (font) { updateSettings({ fontFamily: font }); showToast(`Font: ${font}`); }
          else showToast('Fonts: jetbrains, fira, victor');
          break;
        }
        case 'caret': {
          const valid: CaretKind[] = ['block', 'beam', 'underline', 'candle', 'fire', 'water', 'snow', 'neon', 'rainbow', 'electric', 'comet', 'matrix', 'ice', 'glitch', 'heartbeat'];
          if (valid.includes(arg.toLowerCase() as CaretKind)) {
            updateSettings({ caretKind: arg.toLowerCase() as CaretKind });
            showToast(`Caret: ${arg.toLowerCase()}`);
          }
          break;
        }
        case 'luna': {
          const valid: LunaStyle[] = ['pill', 'powerline', 'floating', 'minimal'];
          if (valid.includes(arg.toLowerCase() as LunaStyle)) {
            updateSettings({ lunaline: { ...settings.lunaline, style: arg.toLowerCase() as LunaStyle } });
            showToast(`LunaLine: ${arg.toLowerCase()}`);
          }
          break;
        }
        case 'sound': {
          const sp = parseSoundProfile(arg);
          if (sp) { updateSettings({ soundProfile: sp }); showToast(`Sound: ${sp}`); }
          break;
        }
        case 'settings':
          setSettingsInitialSection('appearance');
          setAppMode((m) => (m === 'settings' ? 'normal' : 'settings'));
          break;
        case 'preview':
          setSplitFileId(null);
          setRightPaneTab('preview');
          setRightPaneOpen(true);
          break;
        case 'links':
        case 'backlinks':
          setSplitFileId(null);
          setRightPaneTab('links');
          setRightPaneOpen(true);
          break;
        case 'outline':
          setSplitFileId(null);
          setRightPaneTab('outline');
          setRightPaneOpen(true);
          break;
        case 'ai':
          setSplitFileId(null);
          if (rightPaneOpen && rightPaneTab === 'ai') setRightPaneOpen(false);
          else { setRightPaneTab('ai'); setRightPaneOpen(true); }
          break;
        case 'sidebar':
          updateSettings({ sidebarOpen: !settings.sidebarOpen });
          break;
        case 'term':
          setTerminalOpen((v) => !v);
          break;
        case 'doc':
          setAppMode('doc');
          break;
        case 'help':
          setAppMode('help');
          break;
        case 'stats':
          setAppMode('stats');
          break;
        case 'zen':
          updateSettings({ zenMode: !settings.zenMode });
          break;
        case 'live':
          updateSettings({ inlineMode: true });
          showToast('Live Inline Markdown enabled');
          break;
        case 'raw':
          updateSettings({ inlineMode: false });
          showToast('Raw Syntax mode enabled');
          break;
        case 'noh':
          setVim((v) => ({ ...v, searchQuery: '' }));
          showToast('Cleared search');
          break;
        case 'mode':
          if (arg === 'vim' || arg === 'hybrid') {
            updateSettings({ editorInputMode: arg });
            showToast(`Mode: ${arg}`);
          }
          break;
        case 'set':
          if (arg === 'nu' || arg === 'number') updateSettings({ showLineNumbers: true });
          else if (arg === 'nonu') updateSettings({ showLineNumbers: false });
          else if (arg === 'rnu' || arg === 'relativenumber') updateSettings({ relativeLineNumbers: !settings.relativeLineNumbers });
          else if (arg === 'showcmd') updateSettings({ showCmdHud: true });
          else if (arg === 'noshowcmd') updateSettings({ showCmdHud: false });
          break;
        case 'scans':
          setAppMode('scan_history');
          break;
        case 'scan': {
          const tokens = arg.split(/\s+/).filter(Boolean);
          const url = tokens.find((t) => !t.startsWith('--'));
          if (!url) setAppMode('scan_report');
          else void runWebScan(url, { full: tokens.includes('--full'), probeForms: tokens.includes('--probe-forms'), note: '' });
          break;
        }
        default:
          showToast(`Unknown command: :${cmd}`);
      }
    },
    [
      nodes,
      activeFile,
      activeFileId,
      appMode,
      initLuaFile,
      settings,
      customKeymaps,
      rightPaneOpen,
      rightPaneTab,
      applyLuaConfig,
      closeTab,
      createNodeByPath,
      handleRenameNode,
      handleAdjustZoom,
      runActiveCodeFile,
      openFileById,
      exportActiveFile,
      exportVaultJson,
      updateSettings,
      runWebScan,
      showToast,
    ]
  );

  const getShortcutLabel = useCallback(
    (actionId: KeybindingActionId): string | undefined => {
      const found = settings.keybindings.find((k) => k.id === actionId);
      return found?.keys ? formatKeyComboDisplay(found.keys) : undefined;
    },
    [settings.keybindings]
  );

  const cycleSqlDialect = useCallback(() => {
    const order: SqlDialect[] = ['postgresql', 'mysql', 'sqlite'];
    const idx = order.indexOf(settings.sqlDialect ?? 'postgresql');
    const next = order[(idx + 1) % order.length];
    updateSettings({ sqlDialect: next });
    showToast(`SQL Dialect: ${next.toUpperCase()}`);
  }, [settings.sqlDialect, updateSettings, showToast]);

  // Dynamic global IDE keyboard shortcuts (driven by user-customizable settings.keybindings)
  useEffect(() => {
    const comboToAction = new Map<string, KeybindingActionId>();
    for (const kb of settings.keybindings) {
      const norm = normalizeKeyCombo(kb.keys);
      if (norm && !comboToAction.has(norm)) {
        comboToAction.set(norm, kb.id);
      }
    }

    const onKeyDown = (e: KeyboardEvent) => {
      // Respect keybinding recorder or modal handlers that already captured this keystroke
      if (e.defaultPrevented) return;

      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      // Match against customizable keybindings table
      const pressedCombo = eventToKeyCombo(e);
      const matchedAction = pressedCombo ? comboToAction.get(pressedCombo) : undefined;

      if (matchedAction) {
        e.preventDefault();
        switch (matchedAction) {
          case 'quickOpen':
            setPaletteModal({ open: true, mode: 'files' });
            return;
          case 'commandPalette':
            setPaletteModal({ open: true, mode: 'commands' });
            return;
          case 'globalSearch':
            setSidebarView('search');
            updateSettings({ sidebarOpen: true });
            return;
          case 'saveFile':
            saveWorkspace(nodes);
            if (activeFile) {
              setSavedBaselines((prev) => ({ ...prev, [activeFile.id]: activeFile.content }));
            }
            if (activeFile?.path.toLowerCase().endsWith('init.lua')) applyLuaConfig(activeFile.content);
            else showToast(`Saved ${activeFile?.path ?? 'workspace'}`);
            return;
          case 'newFile':
            setCreateRequest({ kind: 'file', parentId: null, parentPath: '' });
            return;
          case 'closeTab':
            if (activeFileId) closeTab(activeFileId);
            return;
          case 'openSettings':
            setSettingsInitialSection('appearance');
            setAppMode((m) => (m === 'settings' ? 'normal' : 'settings'));
            return;
          case 'toggleSidebar':
            updateSettings({ sidebarOpen: !settings.sidebarOpen });
            return;
          case 'toggleInspector':
            setRightPaneOpen((v) => !v);
            return;
          case 'toggleTerminal':
            setTerminalOpen((v) => !v);
            return;
          case 'toggleZen':
            updateSettings({ zenMode: !settings.zenMode });
            return;
          case 'openMarketplace':
            setAppMode((m) => (m === 'marketplace' ? 'normal' : 'marketplace'));
            return;
          case 'toggleInlineMd':
            updateSettings({ inlineMode: !settings.inlineMode });
            return;
          case 'formatCode':
            executeCommand(':format');
            return;
          case 'runCode':
            runActiveCodeFile();
            return;
          case 'zoomIn':
            handleAdjustZoom(0.1);
            return;
          case 'zoomOut':
            handleAdjustZoom(-0.1);
            return;
          case 'zoomReset':
            handleAdjustZoom('reset');
            return;
          case 'openAi':
            setSplitFileId(null);
            setRightPaneTab('ai');
            setRightPaneOpen(true);
            return;
        }
      }

      // Standard secondary shortcuts (Go to Line, Go to Symbol, Plus/Minus Zoom fallback, Tabs 1-9)
      if (mod && !e.shiftKey && key === 'g') {
        e.preventDefault();
        setPaletteModal({ open: true, mode: 'line' });
        return;
      }
      if (mod && e.shiftKey && key === 'o') {
        e.preventDefault();
        setPaletteModal({ open: true, mode: 'symbols' });
        return;
      }
      if (mod && e.key === '+') {
        e.preventDefault();
        handleAdjustZoom(0.1);
        return;
      }
      if (e.key === 'Escape' && (appMode === 'settings' || appMode === 'doc' || appMode === 'marketplace')) {
        const target = e.target as HTMLElement | null;
        if (!target || (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA')) {
          setAppMode('normal');
          return;
        }
      }
      if (mod && !e.shiftKey && key >= '1' && key <= '9') {
        const t = tabs[Number(key) - 1];
        if (t) { e.preventDefault(); openFileById(t.fileId); }
        return;
      }
      if (e.key === 'F1') { e.preventDefault(); setAppMode((m) => (m === 'help' ? 'normal' : 'help')); return; }
      if (e.key === 'F2' && activeFile) {
        const target = e.target as HTMLElement | null;
        if (!target || target.tagName !== 'INPUT') {
          e.preventDefault();
          setRenameTarget(activeFile);
        }
        return;
      }
      if (e.key === ':' && !mod && !e.altKey) {
        const target = e.target as HTMLElement | null;
        if (!target || (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA')) {
          e.preventDefault();
          setCommandDockOpen(true);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    nodes,
    settings,
    appMode,
    activeFile,
    activeFileId,
    tabs,
    applyLuaConfig,
    updateSettings,
    handleAdjustZoom,
    closeTab,
    openFileById,
    executeCommand,
    runActiveCodeFile,
    showToast,
  ]);

  const { row, col } = useMemo(
    () => (activeFile ? getRowCol(activeFile.content, cursor) : { row: 1, col: 1 }),
    [activeFile, cursor]
  );
  const wordCount = useMemo(() => (activeFile ? countWords(activeFile.content) : 0), [activeFile]);
  const charCount = activeFile ? activeFile.content.length : 0;

  return (
    <div
      className="relative flex h-screen w-screen flex-col overflow-hidden"
      style={{
        backgroundColor: palette.bg,
        color: palette.text,
        fontFamily: `"${settings.fontFamily}", monospace`,
      }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes(MINDFORGE_DRAG_MIME)) return;
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setDraggingFiles(true);
        }
      }}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setDraggingFiles(false); }}
      onDrop={(e) => {
        if (e.dataTransfer.types.includes(MINDFORGE_DRAG_MIME)) return;
        e.preventDefault();
        setDraggingFiles(false);
        if (e.dataTransfer.files?.length) void importFiles(e.dataTransfer.files);
      }}
    >
      {/* Top IDE Bar — Zero Bloat, Non-Repeating 3-Zone Header */}
      {settings.showTitlebar && !settings.zenMode && (
        <header
          className="mf-no-scrollbar flex h-10 shrink-0 items-center justify-between gap-4 overflow-hidden px-3.5 text-xs select-none"
          style={{
            backgroundColor: palette.sidebarBg,
            borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.78)}`,
          }}
        >
          {/* Left: Brand Wordmark + Context */}
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setAppMode('normal')}
              data-tooltip="MINDFORGE IDE"
              data-tooltip-sub="Return to active editor"
              className="shrink-0 cursor-pointer font-bold tracking-[0.18em] whitespace-nowrap transition-opacity hover:opacity-85"
              style={{ color: palette.accent }}
            >
              MINDFORGE
            </button>
            {appMode !== 'normal' && (
              <>
                <span style={{ color: hexWithAlpha(palette.muted, 0.5) }}>/</span>
                <span className="truncate text-[11px] font-medium capitalize" style={{ color: palette.muted }}>
                  {appMode === 'marketplace'
                    ? 'Extensions'
                    : appMode === 'doc'
                    ? 'Documentation'
                    : appMode === 'graph'
                    ? 'Knowledge Graph'
                    : appMode === 'scan_report' || appMode === 'scan_history'
                    ? 'Security Scanner'
                    : appMode}
                </span>
              </>
            )}
          </div>

          {/* Center: VS Code-style Interactive Command Palette Bar */}
          <button
            type="button"
            onClick={() => setPaletteModal({ open: true, mode: 'files' })}
            data-tooltip="Open Command Palette"
            data-tooltip-sub="Search files, > commands, @ symbols, or : line"
            data-shortcut={getShortcutLabel('quickOpen') ?? 'Ctrl+P'}
            className="hidden h-7 w-full max-w-md min-w-0 cursor-pointer items-center justify-between gap-2 rounded-md px-3 text-[11.5px] transition-colors sm:flex"
            style={{
              backgroundColor: hexWithAlpha(palette.surface, 0.75),
              border: `1px solid ${hexWithAlpha(palette.border, 0.85)}`,
              color: palette.muted,
            }}
          >
            <span className="flex min-w-0 items-center gap-2 truncate">
              <Search className="h-3.5 w-3.5 shrink-0 opacity-75" />
              <span className="truncate">
                {activeFile ? activeFile.path : 'Search files, > commands, @ symbols...'}
              </span>
            </span>
            <kbd
              className="shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px]"
              style={{
                backgroundColor: hexWithAlpha(palette.bg, 0.7),
                border: `1px solid ${hexWithAlpha(palette.border, 0.7)}`,
                color: palette.muted,
              }}
            >
              {getShortcutLabel('quickOpen') ?? 'Ctrl+P'}
            </kbd>
          </button>

          {/* Right: Minimal Layout Toggles */}
          <div className="flex shrink-0 items-center gap-1">
            {activeFile?.language === 'markdown' && (
              <button
                type="button"
                onClick={() => updateSettings({ inlineMode: !settings.inlineMode })}
                data-tooltip="Toggle Inline / Raw Markdown"
                data-shortcut={getShortcutLabel('toggleInlineMd') ?? 'Ctrl+E'}
                className="flex cursor-pointer items-center gap-1 rounded px-2 py-1 text-[11px] whitespace-nowrap"
                style={{
                  backgroundColor: settings.inlineMode ? hexWithAlpha(palette.accent, 0.16) : 'transparent',
                  color: settings.inlineMode ? palette.accent : palette.muted,
                }}
              >
                <Eye className="h-3.5 w-3.5" />
                <span>{settings.inlineMode ? 'Inline' : 'Raw'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setRightPaneOpen((v) => !v)}
              data-tooltip="Toggle Right Inspector"
              data-tooltip-sub="Preview, Symbols, Backlinks & AI Assistant"
              data-shortcut={getShortcutLabel('toggleInspector') ?? 'Ctrl+\\'}
              className="cursor-pointer rounded p-1.5 transition-colors"
              style={{ color: rightPaneOpen ? palette.accent : palette.muted }}
            >
              <Columns2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setTerminalOpen((v) => !v)}
              data-tooltip="Toggle Terminal"
              data-tooltip-sub="Run Python, SQL, JS & workspace commands"
              data-shortcut={getShortcutLabel('toggleTerminal') ?? 'Ctrl+J'}
              className="cursor-pointer rounded p-1.5 transition-colors"
              style={{ color: terminalOpen ? palette.accent : palette.muted }}
            >
              <TerminalIcon className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => updateSettings({ zenMode: !settings.zenMode })}
              data-tooltip="Toggle Zen Mode"
              data-shortcut={getShortcutLabel('toggleZen') ?? 'Ctrl+.'}
              className="cursor-pointer rounded p-1.5 transition-colors"
              style={{ color: palette.muted }}
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </header>
      )}

      {/* Zen Mode Exit Button */}
      {settings.zenMode && (
        <button
          type="button"
          onClick={() => updateSettings({ zenMode: false })}
          className="fixed top-3 right-4 z-40 flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-[11px] opacity-65 transition-opacity hover:opacity-100"
          style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}`, color: palette.text }}
        >
          <Minimize2 className="h-3 w-3" />
          Exit Zen
        </button>
      )}

      {/* IDE Main Body: Activity Rail + Directory Explorer + Editor Column + Right Inspector */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {!settings.zenMode && (
          <ActivityRail
            appMode={appMode}
            sidebarOpen={settings.sidebarOpen}
            sidebarView={sidebarView}
            isInitLuaActive={Boolean(activeFile?.path.toLowerCase().endsWith('init.lua'))}
            activePluginCount={activePlugins.size}
            palette={palette}
            onSelectExplorer={() => {
              if (settings.sidebarOpen && sidebarView === 'explorer') updateSettings({ sidebarOpen: false });
              else { setSidebarView('explorer'); updateSettings({ sidebarOpen: true }); }
            }}
            onSelectSearch={() => {
              if (settings.sidebarOpen && sidebarView === 'search') updateSettings({ sidebarOpen: false });
              else { setSidebarView('search'); updateSettings({ sidebarOpen: true }); }
            }}
            onToggleGraph={() => setAppMode((m) => (m === 'graph' ? 'normal' : 'graph'))}
            onToggleMarketplace={() => setAppMode((m) => (m === 'marketplace' ? 'normal' : 'marketplace'))}
            onOpenInitLua={() => (initLuaFile ? openFileById(initLuaFile.id) : executeCommand(':lua'))}
            onSetAppMode={setAppMode}
            onOpenSettings={() => setAppMode((m) => (m === 'settings' ? 'normal' : 'settings'))}
          />
        )}

        <ExplorerSidebar
          open={settings.sidebarOpen && !settings.zenMode}
          width={settings.sidebarWidth}
          view={sidebarView}
          nodes={nodes}
          files={files}
          excludePatterns={settings.excludePatterns}
          activeFileId={activeFileId}
          palette={palette}
          fontFamily={settings.fontFamily}
          onResizeWidth={(nextWidth) => updateSettings({ sidebarWidth: nextWidth })}
          onSelectFile={openFileById}
          onCreateNode={(kind, parentId, name) => createNodeByPath(kind, parentId, name)}
          onInlineRename={handleRenameNode}
          onRequestDeleteNodes={setDeleteTargets}
          onMoveNodes={handleMoveNodes}
          onDuplicateNodes={handleDuplicateNodes}
          onOpenInitLua={() => (initLuaFile ? openFileById(initLuaFile.id) : executeCommand(':lua'))}
          onOpenExcludeSettings={() => {
            setSettingsInitialSection('exclusions');
            setAppMode('settings');
          }}
          onStatusToast={showToast}
        />

        {/* Center Editor / Views Column */}
        <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {settings.showTabs && !settings.zenMode && appMode === 'normal' && tabs.length > 0 && (
            <div
              onWheel={(e) => {
                if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                  e.currentTarget.scrollLeft += e.deltaY;
                }
              }}
              className="mf-no-scrollbar flex h-9 shrink-0 items-center gap-0.5 overflow-x-auto px-2 select-none"
              style={{
                backgroundColor: palette.bg,
                borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.7)}`,
              }}
            >
              {tabs.map((tab) => {
                const active = tab.fileId === activeFileId;
                const tabLang = inferLanguageFromName(tab.title);
                const badge = getLanguageBadge(tabLang);
                const tabFile = files.find((f) => f.id === tab.fileId);
                const isTabDirty =
                  tabFile !== undefined &&
                  savedBaselines[tab.fileId] !== undefined &&
                  savedBaselines[tab.fileId] !== tabFile.content;
                return (
                  <div
                    key={tab.fileId}
                    onClick={() => openFileById(tab.fileId)}
                    data-tooltip={tab.path}
                    data-tooltip-sub={isTabDirty ? `${tabLang.toUpperCase()} · Unsaved changes` : tabLang.toUpperCase()}
                    className="group flex h-full max-w-[210px] shrink-0 cursor-pointer items-center gap-2 px-3 text-xs transition-colors"
                    style={{
                      color: active ? palette.text : palette.muted,
                      borderBottom: active ? `2px solid ${palette.accent}` : '2px solid transparent',
                      backgroundColor: active ? hexWithAlpha(palette.surface, 0.55) : 'transparent',
                    }}
                  >
                    <span className="text-[9.5px] font-bold" style={{ color: badge.color }}>
                      {badge.short}
                    </span>
                    <span className="truncate">{tab.title}</span>
                    {isTabDirty && (
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: palette.accent }}
                      />
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        closeTab(tab.fileId);
                      }}
                      data-tooltip="Close Tab"
                      data-shortcut={getShortcutLabel('closeTab') ?? 'Ctrl+W'}
                      className="cursor-pointer rounded p-0.5 opacity-0 transition-opacity hover:opacity-100 group-hover:opacity-75"
                      style={{ color: palette.muted }}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                );
              })}
              <button
                type="button"
                onClick={() => setCreateRequest({ kind: 'file', parentId: null, parentPath: '' })}
                data-tooltip="New File"
                data-shortcut={getShortcutLabel('newFile') ?? 'Ctrl+N'}
                className="ml-1 flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded opacity-70 hover:opacity-100"
                style={{ color: palette.muted }}
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {appMode === 'settings' ? (
            <SettingsStudio
              settings={settings}
              palette={palette}
              initLuaSource={initLuaFile?.content ?? serializeSettingsToLua(settings, customKeymaps)}
              allNodes={nodes}
              initialSection={settingsInitialSection}
              onUpdateSettings={updateSettings}
              onSyncSettingsToLua={syncSettingsToLua}
              onOpenInitLua={() => (initLuaFile ? openFileById(initLuaFile.id) : executeCommand(':lua'))}
              onOpenMarketplace={() => setAppMode('marketplace')}
              onExportVault={exportVaultJson}
              onImportFiles={(fl) => void importFiles(fl)}
              onResetVault={() => {
                setNodes(SEED_WORKSPACE);
                const seededTabs = loadTabs(SEED_WORKSPACE);
                setTabs(seededTabs);
                setActiveFileId(seededTabs[0]?.fileId ?? null);
                setAppMode('normal');
                showToast('Restored starter IDE workspace');
              }}
              onStatusToast={showToast}
              onClose={() => setAppMode('normal')}
            />
          ) : appMode === 'marketplace' ? (
            <MarketplaceView
              installedPlugins={settings.installedPlugins}
              disabledPlugins={settings.disabledPlugins}
              palette={palette}
              fontFamily={settings.fontFamily}
              onInstallPlugin={handleInstallPlugin}
              onUninstallPlugin={handleUninstallPlugin}
              onTogglePluginEnabled={handleTogglePluginEnabled}
              onSyncPluginsToLua={syncSettingsToLua}
              onOpenInitLua={() => (initLuaFile ? openFileById(initLuaFile.id) : executeCommand(':lua'))}
              onClose={() => setAppMode('normal')}
            />
          ) : appMode === 'graph' ? (
            <KnowledgeGraphView
              nodes={nodes}
              files={files}
              activeFileId={activeFileId}
              excludePatterns={settings.excludePatterns}
              palette={palette}
              fontFamily={settings.fontFamily}
              onOpenFile={openFileById}
              onClose={() => setAppMode('normal')}
            />
          ) : appMode === 'stats' ? (
            <StatsView
              files={files}
              activity={activity}
              palette={palette}
              fontFamily={settings.fontFamily}
              onOpenFile={openFileById}
              onClose={() => setAppMode('normal')}
            />
          ) : appMode === 'doc' ? (
            <DocsHubView
              files={files}
              palette={palette}
              onOpenFileById={openFileById}
              onCreatePythonExample={(path, content) => createNodeByPath('file', null, path, content)}
              onOpenInitLua={() => (initLuaFile ? openFileById(initLuaFile.id) : executeCommand(':lua'))}
              onOpenMarketplace={() => setAppMode('marketplace')}
              onOpenGraph={() => setAppMode('graph')}
              onExecuteCommand={(cmd) => {
                executeCommand(cmd);
                setAppMode('normal');
              }}
              onClose={() => setAppMode('normal')}
            />
          ) : appMode === 'help' ? (
            <HelpView palette={palette} fontFamily={settings.fontFamily} onClose={() => setAppMode('normal')} />
          ) : appMode === 'scan_report' || appMode === 'scan_history' ? (
            <WebScanView
              mode={appMode}
              scans={scans}
              activeScan={activeScan}
              scanning={scanning}
              scanError={scanError}
              palette={palette}
              fontFamily={settings.fontFamily}
              onRunScan={(url, opts) => void runWebScan(url, opts)}
              onSelectScan={setActiveScan}
              onDeleteScan={(id) => {
                setScans((prev) => prev.filter((s) => s.id !== id));
                if (activeScan?.id === id) setActiveScan(null);
              }}
              onSwitchMode={setAppMode}
              onClose={() => setAppMode('normal')}
            />
          ) : activeFile ? (
            <CodeEditor
              file={activeFile}
              files={files}
              settings={settings}
              activePlugins={activePlugins}
              palette={palette}
              cursor={cursor}
              vim={vim}
              customKeymaps={customKeymaps}
              luaDiagnostics={luaDiagnostics}
              savedContentBaseline={savedBaselines[activeFile.id] ?? activeFile.content}
              onChangeContent={handleChangeContent}
              onCursorChange={(c, pct) => {
                setCursor(c);
                setScrollPct(pct);
              }}
              onVimChange={setVim}
              onOpenWikilink={openWikilink}
              onSplitFile={(f) => {
                setSplitFileId(f.id);
                setRightPaneOpen(true);
              }}
              onOpenCommandDock={() => setCommandDockOpen(true)}
              onDispatchCommand={executeCommand}
              onApplyLuaConfig={() => applyLuaConfig(activeFile.content)}
              onRunCodeFile={runActiveCodeFile}
              onChangeSqlDialect={(dialect) => {
                updateSettings({ sqlDialect: dialect });
                showToast(`SQL Dialect: ${dialect.toUpperCase()}`);
              }}
              onAdjustZoom={handleAdjustZoom}
              onStatusToast={showToast}
              onRecordKeystroke={() => bumpActivity({ keystrokes: 1 })}
              editorFocusSignal={editorFocusSignal}
            />
          ) : (
            <WelcomeDashboard
              files={files}
              palette={palette}
              fontFamily={settings.fontFamily}
              onNewFile={() => setCreateRequest({ kind: 'file', parentId: null, parentPath: '' })}
              onFindFile={() => setPaletteModal({ open: true, mode: 'files' })}
              onOpenInitLua={() => (initLuaFile ? openFileById(initLuaFile.id) : executeCommand(':lua'))}
              onOpenGraph={() => setAppMode('graph')}
              onToggleTerminal={() => setTerminalOpen((v) => !v)}
              onOpenDocs={() => setAppMode('doc')}
              onOpenSettings={() => setAppMode('settings')}
              onOpenFile={openFileById}
            />
          )}

          <TerminalDrawer
            open={terminalOpen && !settings.zenMode}
            nodes={nodes}
            files={files}
            activeFile={activeFile}
            palette={palette}
            fontFamily={settings.fontFamily}
            externalOutput={terminalOutput}
            onConsumeExternalOutput={() => setTerminalOutput(null)}
            onClose={() => setTerminalOpen(false)}
            onExecuteColonCommand={executeCommand}
            onRunActiveCode={runActiveCodeFile}
          />
        </main>

        {!settings.zenMode && (
          <RightInspector
            open={rightPaneOpen}
            activeTab={rightPaneTab}
            splitFile={splitFile}
            onClearSplit={() => setSplitFileId(null)}
            onSelectTab={setRightPaneTab}
            onClose={() => {
              setSplitFileId(null);
              setRightPaneOpen(false);
            }}
            activeFile={activeFile}
            activeCursorLine={row}
            files={files}
            excludePatterns={settings.excludePatterns}
            hiddenNodeCount={excludedInfo.hiddenFiles + excludedInfo.hiddenFolders}
            sqlDialect={settings.sqlDialect}
            palette={palette}
            fontFamily={settings.fontFamily}
            fontSize={settings.fontSize}
            customKeymaps={customKeymaps}
            luaDiagnostics={luaDiagnostics}
            aiMessages={aiMessages}
            onAiMessagesChange={setAiMessages}
            onOpenWikilink={openWikilink}
            onOpenFileById={openFileById}
            onJumpToOffset={(offset) => {
              setAppMode('normal');
              setCursor(offset);
              setEditorFocusSignal((s) => s + 1);
            }}
            onToggleCheckbox={toggleCheckboxAtLine}
            onApplyLuaConfig={() => applyLuaConfig()}
            onOpenExcludeSettings={() => {
              setSettingsInitialSection('exclusions');
              setAppMode('settings');
            }}
          />
        )}
      </div>

      {!settings.zenMode && (
        <LunaLine
          settings={settings}
          palette={palette}
          vimSubMode={vim.subMode}
          activeTitle={activeFile?.path ?? 'Welcome'}
          activeLanguage={activeFile?.language ?? null}
          isDirty={
            activeFile !== null &&
            savedBaselines[activeFile.id] !== undefined &&
            savedBaselines[activeFile.id] !== activeFile.content
          }
          wordCount={wordCount}
          charCount={charCount}
          row={row}
          col={col}
          scrollPct={scrollPct}
          statusToast={statusToast}
          onClickMode={() => {
            const next = settings.editorInputMode === 'vim' ? 'hybrid' : 'vim';
            updateSettings({ editorInputMode: next });
            showToast(`Switched to ${next.toUpperCase()} mode`);
          }}
          onOpenCommandDock={() => setCommandDockOpen(true)}
          onCycleSqlDialect={cycleSqlDialect}
          onGoToLine={() => setPaletteModal({ open: true, mode: 'line' })}
          onResetZoom={() => {
            handleAdjustZoom('reset');
            showToast('Zoom reset to 100%');
          }}
        />
      )}

      <CommandDock
        open={commandDockOpen}
        history={cmdHistory}
        palette={palette}
        fontFamily={settings.fontFamily}
        onExecute={executeCommand}
        onClose={() => setCommandDockOpen(false)}
      />

      <QuickPaletteModal
        open={paletteModal.open}
        initialMode={paletteModal.mode}
        files={visibleFiles}
        activeFile={activeFile}
        keybindings={settings.keybindings}
        palette={palette}
        fontFamily={settings.fontFamily}
        onSelectFile={openFileById}
        onCreateFileByPath={(path) => createNodeByPath('file', null, path)}
        onRunCommand={executeCommand}
        onClose={() => setPaletteModal((p) => ({ ...p, open: false }))}
      />

      <CreateNodeModal
        request={createRequest}
        palette={palette}
        fontFamily={settings.fontFamily}
        onConfirm={(kind, parentId, name) => createNodeByPath(kind, parentId, name)}
        onClose={() => setCreateRequest(null)}
      />

      <RenameModal
        node={renameTarget}
        palette={palette}
        fontFamily={settings.fontFamily}
        onConfirm={handleRenameNode}
        onClose={() => setRenameTarget(null)}
      />

      <DeleteConfirmModal
        nodes={deleteTargets}
        palette={palette}
        fontFamily={settings.fontFamily}
        onConfirm={handleDeleteNodes}
        onClose={() => setDeleteTargets([])}
      />

      <GlobalTooltipLayer palette={palette} />

      {draggingFiles && (
        <div
          className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center backdrop-blur-xs"
          style={{ backgroundColor: hexWithAlpha(palette.bg, 0.85) }}
        >
          <div className="rounded-xl border-2 border-dashed px-10 py-8 text-center" style={{ borderColor: palette.accent, color: palette.text }}>
            <div className="text-sm font-bold" style={{ color: palette.accent }}>
              Drop Code, SQL, or Markdown Files to Import
            </div>
            <div className="mt-1 text-xs" style={{ color: palette.muted }}>
              Supports Python, SQL (PostgreSQL / MySQL / SQLite), TypeScript, JavaScript, CSS, Lua, Markdown, and JSON
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
