import { useCallback } from 'react';
import {
  AppMode,
  AppSettings,
  CaretKind,
  CustomKeymap,
  EditorFont,
  FileWithPath,
  LunaStyle,
  RightPaneTab,
  SidebarView,
  SqlDialect,
  WorkspaceNode,
} from '../types';
import { SettingsSection } from '../components/SettingsStudio';
import { parseThemeKind } from '../data/themes';
import { parseSoundProfile } from '../utils/soundEngine';
import { serializeSettingsToLua } from '../utils/luaEngine';
import { formatPythonCode } from '../utils/pythonEngine';
import { formatSqlCode } from '../utils/sqlEngine';
import { formatCss, formatHtml, formatJson } from '../features/editor/utils/webFormatter';
import { createNewWindowUrl, saveSettings, saveWorkspace } from '../utils/storage';
import { popPreviousAppMode } from '../utils/appModeHistory';
import { openNewIdeWindow } from '../utils/tauriBridge';
import { fsPickFolder, fsWriteTextFile, joinDiskPath } from '../utils/tauriBridge';
import { VimState } from '../utils/vimEngine';
import { NVIM_CONFIG_FILES } from '../features/nvim/nvimConfigScaffold';
import { importVsCodeSettingsJson } from '../utils/vscodeImport';

interface UseCommandExecutorOptions {
  nodes: WorkspaceNode[];
  files: FileWithPath[];
  activeFile: FileWithPath | null;
  activeFileId: string | null;
  appMode: AppMode;
  workspaceRootPath: string | null;
  initLuaFile: FileWithPath | null;
  settings: AppSettings;
  customKeymaps: CustomKeymap[];
  cursor: number;
  rightPaneOpen: boolean;
  rightPaneTab: RightPaneTab;
  setCmdHistory: React.Dispatch<React.SetStateAction<string[]>>;
  setSavedBaselines: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  setAppMode: React.Dispatch<React.SetStateAction<AppMode>>;
  setCreateRequest: React.Dispatch<
    React.SetStateAction<{ kind: 'file' | 'folder'; parentId: string | null; parentPath: string } | null>
  >;
  setRenameTarget: React.Dispatch<React.SetStateAction<WorkspaceNode | null>>;
  setDeleteTargets: React.Dispatch<React.SetStateAction<WorkspaceNode[]>>;
  setPythonEnvPickerOpen?: React.Dispatch<React.SetStateAction<boolean>>;
  setSidebarView: React.Dispatch<React.SetStateAction<SidebarView>>;
  setSplitFileId: React.Dispatch<React.SetStateAction<string | null>>;
  setRightPaneTab: React.Dispatch<React.SetStateAction<RightPaneTab>>;
  setRightPaneOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setTerminalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setSettingsInitialSection: React.Dispatch<React.SetStateAction<SettingsSection>>;
  setVim: React.Dispatch<React.SetStateAction<VimState>>;
  loadDiskWorkspaceFromRoot: (rootPath: string) => Promise<WorkspaceNode[]>;
  applyLuaConfig: (source?: string, silent?: boolean, isPartialModule?: boolean) => void;
  syncLuaBoolOption?: (optKey: string, enabled: boolean) => void;
  closeTab: (fileId: string) => void;
  createNodeByPath: (kind: 'file' | 'folder', parentId: string | null, rawName: string, initialContent?: string) => void;
  handleRenameNode: (id: string, rawNewName: string) => void;
  handleAdjustZoom: (deltaOrReset: number | 'reset') => void;
  handleChangeContent: (next: string, nextCursor?: number) => void;
  runActiveCodeFile: () => void;
  startPythonDebug: (targetFile?: FileWithPath | null) => void;
  openFileById: (fileId: string) => void;
  exportActiveFile: () => void;
  exportVaultJson: () => void;
  updateSettings: (patch: Partial<AppSettings>) => void;
  runWebScan: (url: string, opts: { full: boolean; probeForms: boolean; note: string }) => Promise<void>;
  showToast: (msg: string) => void;
}

export function useCommandExecutor({
  nodes,
  files,
  activeFile,
  activeFileId,
  appMode,
  workspaceRootPath,
  initLuaFile,
  settings,
  customKeymaps,
  cursor,
  rightPaneOpen,
  rightPaneTab,
  setCmdHistory,
  setSavedBaselines,
  setAppMode,
  setCreateRequest,
  setRenameTarget,
  setDeleteTargets,
  setPythonEnvPickerOpen,
  setSidebarView,
  setSplitFileId,
  setRightPaneTab,
  setRightPaneOpen,
  setTerminalOpen,
  setSettingsInitialSection,
  setVim,
  loadDiskWorkspaceFromRoot,
  applyLuaConfig,
  syncLuaBoolOption,
  closeTab,
  createNodeByPath,
  handleRenameNode,
  handleAdjustZoom,
  handleChangeContent,
  runActiveCodeFile,
  startPythonDebug,
  openFileById,
  exportActiveFile,
  exportVaultJson,
  updateSettings,
  runWebScan,
  showToast,
}: UseCommandExecutorOptions) {
  const persistAllWorkspaceFiles = () => {
    saveWorkspace(nodes);
    const nextBaselines: Record<string, string> = {};
    for (const f of files) {
      nextBaselines[f.id] = f.content;
      if (workspaceRootPath && !f.path.startsWith('.mindforge/')) {
        void fsWriteTextFile(joinDiskPath(workspaceRootPath, f.path), f.content);
      }
    }
    setSavedBaselines((prev) => ({ ...prev, ...nextBaselines }));
  };

  const persistActiveFile = () => {
    saveWorkspace(nodes);
    if (activeFile) {
      setSavedBaselines((prev) => ({ ...prev, [activeFile.id]: activeFile.content }));
      if (workspaceRootPath && !activeFile.path.startsWith('.mindforge/')) {
        void fsWriteTextFile(joinDiskPath(workspaceRootPath, activeFile.path), activeFile.content);
      }
    }
    if (activeFile?.path.toLowerCase().endsWith('init.lua')) {
      applyLuaConfig(activeFile.content);
    } else if (
      activeFile &&
      activeFile.path.toLowerCase().endsWith('.lua') &&
      /\b(?:mindforge|vim)\./.test(activeFile.content)
    ) {
      applyLuaConfig(activeFile.content, false, true);
    } else if (activeFile?.path.toLowerCase().endsWith('settings.json')) {
      const res = importVsCodeSettingsJson(activeFile.content, settings);
      if (res.ok && Object.keys(res.patch).length > 0) updateSettings(res.patch);
      return res;
    }
    return null;
  };

  return useCallback(
    (rawInput: string) => {
      const clean = rawInput.replace(/^:/, '').trim();
      if (!clean) return;
      setCmdHistory((prev) => [clean, ...prev.filter((h) => h !== clean)].slice(0, 200));

      const parts = clean.split(/\s+/);
      const cmd = parts[0].toLowerCase();
      const arg = parts.slice(1).join(' ').trim();

      switch (cmd) {
        case 'w':
        case 'write': {
          const settingsRes = persistActiveFile();
          if (settingsRes) {
            showToast(
              settingsRes.ok
                ? settingsRes.appliedKeys.length > 0
                  ? `✓ Applied ${settingsRes.appliedKeys.length} setting${settingsRes.appliedKeys.length === 1 ? '' : 's'} from ${activeFile!.name}`
                  : `Saved ${activeFile!.name}`
                : `✗ settings.json error: ${settingsRes.error ?? 'Invalid JSON'}`
            );
          } else {
            showToast(
              activeFile && workspaceRootPath && !activeFile.path.startsWith('.mindforge/')
                ? `Saved to disk: ${joinDiskPath(workspaceRootPath, activeFile.path)}`
                : `Saved ${activeFile?.path ?? 'workspace'}`
            );
          }
          break;
        }
        case 'open':
        case 'project':
          void fsPickFolder().then(async (picked) => {
            if (!picked) return;
            try {
              await loadDiskWorkspaceFromRoot(picked);
              showToast(`Opened folder: ${picked}`);
            } catch (err) {
              showToast(err instanceof Error ? err.message : 'Failed to open project folder');
            }
          });
          break;
        case 'q':
        case 'quit':
          if (appMode !== 'normal') setAppMode('normal');
          else if (activeFileId) closeTab(activeFileId);
          break;
        case 'wq':
        case 'x':
          persistActiveFile();
          if (activeFileId) closeTab(activeFileId);
          break;
        case 'wa':
          persistAllWorkspaceFiles();
          showToast(`Saved all files (${files.length})`);
          break;
        case 'wqa':
        case 'xa':
          persistAllWorkspaceFiles();
          setSplitFileId(null);
          for (const f of files) closeTab(f.id);
          setAppMode('normal');
          showToast(`Saved all files (${files.length}) & closed tabs`);
          break;
        case 'qa':
          setSplitFileId(null);
          for (const f of files) closeTab(f.id);
          setAppMode('normal');
          break;
        case 'new':
        case 'create':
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
        case 'rn':
        case 'renamesymbol':
          if (!activeFile) break;
          window.dispatchEvent(new CustomEvent('mindforge:rename-symbol'));
          break;
        case 'd':
        case 'delete':
          if (activeFile) setDeleteTargets([activeFile]);
          break;
        case 'lua':
          if (initLuaFile) openFileById(initLuaFile.id);
          else createNodeByPath('file', null, '.mindforge/init.lua', serializeSettingsToLua(settings, customKeymaps));
          break;
        case 'newwin':
        case 'new-window': {
          const ok = openNewIdeWindow(createNewWindowUrl());
          showToast(ok ? '✓ Opened new window' : 'Popup blocked — allow popups for this site');
          break;
        }
        case 'reload':
        case 'refresh':
          saveWorkspace(nodes);
          saveSettings(settings);
          showToast('Reloading MF IDE…');
          window.setTimeout(() => window.location.reload(), 80);
          break;
        case 'update':
        case 'updates':
          void import('../features/updater/releaseClient').then(async ({ detectHostPlatform, fetchLiveReleaseInfo }) => {
            const info = await fetchLiveReleaseInfo();
            if (!info.hasUpdate) {
              showToast(`MF IDE v${info.currentVersion} is already up to date`);
              return;
            }
            const platform = detectHostPlatform();
            const asset = info.assets.find((a) => a.platform === platform) ?? info.assets[0];
            const url = asset?.url ?? info.releaseUrl;
            window.open(url, '_blank', 'noopener,noreferrer');
            showToast(`Downloading MF IDE v${info.version}…`);
          });
          break;
        case 'source':
          applyLuaConfig();
          break;
        case 'tutor': {
          showToast('Loading official Neovim :Tutor…');
          void import('../features/tutorials/tutorialFetcher').then(async ({ fetchNeovimTutorBuffer }) => {
            const { content, source } = await fetchNeovimTutorBuffer();
            const existing = files.find((f) => f.path === 'tutorials/neovim-tutor.txt');
            if (existing) {
              openFileById(existing.id);
            } else {
              createNodeByPath('file', null, 'tutorials/neovim-tutor.txt', content);
            }
            showToast(`Neovim :Tutor ready (${source}) — press Esc & practice!`);
          });
          break;
        }
        case 'doc':
        case 'docs':
        case 'brain': {
          setAppMode('doc');
          if (arg) {
            window.setTimeout(() => {
              window.dispatchEvent(new CustomEvent('mf:open-doc', { detail: arg }));
            }, 30);
          }
          break;
        }
        case 'learn':
        case 'tutorial':
        case 'tutorials':
        case 'python.doc':
        case 'sqlite.doc':
        case 'postgresql.doc':
        case 'postgres.doc':
        case 'sql.doc':
        case 'neovim.doc':
        case 'nvim.doc': {
          const targetDoc =
            cmd.endsWith('.doc')
              ? cmd === 'postgres.doc'
                ? 'postgresql.doc'
                : cmd === 'nvim.doc'
                  ? 'neovim.doc'
                  : cmd
              : arg || 'python.doc';
          setAppMode('official_docs');
          window.setTimeout(() => {
            window.dispatchEvent(new CustomEvent('mf:open-official-doc', { detail: targetDoc }));
          }, 30);
          break;
        }
        case 'plugins':
        case 'extension':
        case 'extensions':
        case 'marketplace':
        case 'mason':
          setAppMode((m) => (m === 'marketplace' ? popPreviousAppMode('marketplace') : 'marketplace'));
          break;
        case 'live':
        case 'liveserver':
          window.dispatchEvent(new CustomEvent('mindforge:toggle-live-preview'));
          break;
        case 'record':
        case 'rec':
        case 'recorder':
          window.dispatchEvent(new CustomEvent('mindforge:toggle-recorder'));
          break;
        case 'icontheme': {
          void import('../features/explorer/iconThemeStore').then(({ getAllIconThemes, getActiveIconTheme, setActiveIconTheme }) => {
            const all = getAllIconThemes();
            const requested = arg.trim().toLowerCase();
            const matched = all.find((t) => t.id === requested || t.label.toLowerCase().includes(requested));
            if (requested && matched) {
              setActiveIconTheme(matched.id, { recordHistory: true });
              showToast(`✓ Icon Theme: ${matched.label}`);
            } else {
              const cur = getActiveIconTheme();
              const idx = all.findIndex((t) => t.id === cur);
              const next = all[(idx + 1) % all.length];
              setActiveIconTheme(next.id, { recordHistory: true });
              showToast(`✓ Icon Theme: ${next.label}`);
            }
          });
          break;
        }
        case 'lspinfo':
        case 'lsp': {
          void import('../features/lsp/lspClient').then(async ({ fetchLspStatus, fetchLspSessions }) => {
            const [st, sessions] = await Promise.all([fetchLspStatus(), fetchLspSessions()]);
            const installed = st.servers.filter((s) => s.installed);
            const active = sessions.filter((s) => s.running);
            if (active.length > 0) {
              const summary = active.map((s) => `${s.serverId} (pid ${s.pid})`).join(', ');
              showToast(`● LSP running: ${summary}`);
            } else if (installed.length === 0) {
              showToast('No LSP installed — run :MasonInstall <pkg>');
            } else {
              const names = installed.map((s) => s.id).join(', ');
              showToast(`✓ ${installed.length} LSP installed (idle): ${names}`);
            }
          });
          break;
        }
        case 'lspinstall':
        case 'masoninstall': {
          const rawTokens = arg.split(/\s+/).map((t) => t.trim()).filter(Boolean);
          if (rawTokens.length === 0) {
            showToast('Usage: :MasonInstall <pkg1> [pkg2...]');
            break;
          }
          void Promise.all([
            import('../features/lsp/lspRegistry'),
            import('../features/lsp/lspClient'),
          ]).then(async ([{ findLspServerByQuery }, { installLspServer }]) => {
            // Resolve known aliases & deduplicate shared bundles, while allowing ANY dynamic npm package!
            const seen = new Set<string>();
            const targets: Array<{ id: string; label: string }> = [];
            for (const tok of rawTokens) {
              const matched = findLspServerByQuery(tok);
              const id = matched ? matched.id : tok.toLowerCase();
              if (seen.has(id)) continue;
              seen.add(id);
              targets.push({ id, label: matched ? matched.name : tok });
            }
            const okList: string[] = [];
            const errList: string[] = [];
            for (let idx = 0; idx < targets.length; idx++) {
              const t = targets[idx];
              showToast(`Installing ${t.label} (${idx + 1}/${targets.length})…`);
              const res = await installLspServer(t.id);
              if (res.ok) okList.push(t.label);
              else errList.push(`${t.label}: ${res.message}`);
            }
            if (errList.length === 0) {
              showToast(
                okList.length === 1
                  ? `✓ ${okList[0]} installed`
                  : `✓ Installed: ${okList.join(', ')}`
              );
            } else if (okList.length > 0) {
              showToast(`✓ ${okList.length} installed · ✗ ${errList[0]}`);
            } else {
              showToast(`✗ ${errList[0]}`);
            }
          });
          break;
        }
        case 'masonuninstall':
        case 'lspuninstall': {
          const rawTokens = arg.split(/\s+/).map((t) => t.trim()).filter(Boolean);
          if (rawTokens.length === 0) {
            showToast('Usage: :MasonUninstall <pkg1> [pkg2...]');
            break;
          }
          void Promise.all([
            import('../features/lsp/lspRegistry'),
            import('../features/lsp/lspClient'),
          ]).then(async ([{ findLspServerByQuery }, { uninstallLspServer }]) => {
            const removed: string[] = [];
            for (const tok of rawTokens) {
              const matched = findLspServerByQuery(tok);
              const id = matched ? matched.id : tok.toLowerCase();
              const res = await uninstallLspServer(id);
              if (res.ok) removed.push(matched ? matched.name : id);
            }
            showToast(removed.length ? `✓ Uninstalled: ${removed.join(', ')}` : 'Nothing uninstalled');
          });
          break;
        }
        case 'masonlog': {
          void import('../features/lsp/lspClient').then(async ({ fetchMasonLog }) => {
            const logText = await fetchMasonLog();
            const existing = files.find((f) => f.path === '.mindforge/mason.log');
            if (existing) {
              handleChangeContent(logText);
              openFileById(existing.id);
            } else {
              createNodeByPath('file', null, '.mindforge/mason.log', logText);
            }
            showToast('Opened :MasonLog');
          });
          break;
        }
        case 'checkhealth':
        case 'health': {
          void import('../features/lsp/lspClient').then(async ({ fetchCheckHealth }) => {
            const report = await fetchCheckHealth();
            const existing = files.find((f) => f.path === '.mindforge/checkhealth.txt');
            if (existing) {
              openFileById(existing.id);
            } else {
              createNodeByPath('file', null, '.mindforge/checkhealth.txt', report);
            }
            showToast('Opened :checkhealth report');
          });
          break;
        }
        case 'lsprestart': {
          void import('../features/lsp/lspClient').then(async ({ restartLspServers }) => {
            const res = await restartLspServers();
            showToast(res.message);
          });
          break;
        }
        case 'run':
          runActiveCodeFile();
          break;
        case 'env':
        case 'python-env':
        case 'conda':
        case 'venv':
          if (setPythonEnvPickerOpen) setPythonEnvPickerOpen(true);
          else showToast('Use terminal: conda env list / conda activate <name>');
          break;
        case 'nvim-init':
          for (const item of NVIM_CONFIG_FILES) {
            createNodeByPath('file', null, item.path, item.content);
          }
          showToast('Created .mindforge/nvim/ config folder (init.lua + lua/)');
          break;
        case 'twilight': {
          const next = arg === 'on' ? true : arg === 'off' ? false : !settings.dimInactiveLines;
          updateSettings({ dimInactiveLines: next });
          syncLuaBoolOption?.('twilight', next);
          showToast(`Twilight (dim inactive lines): ${next ? 'ON' : 'OFF'}`);
          break;
        }
        case 'minimap': {
          const cur = settings.showMinimap ?? true;
          const next = arg === 'on' ? true : arg === 'off' ? false : !cur;
          updateSettings({ showMinimap: next });
          showToast(`✓ Minimap: ${next ? 'ON' : 'OFF'}`);
          break;
        }
        case 'debug':
          if (activeFile?.language === 'python') {
            startPythonDebug(activeFile);
          } else {
            showToast('Open a .py file to launch the Python debugger');
          }
          break;
        case 'gitignore': {
          const hasPlugin =
            settings.installedPlugins.includes('mindforge.gitignore') &&
            !settings.disabledPlugins.includes('mindforge.gitignore');
          if (!hasPlugin) {
            setAppMode('marketplace');
            showToast('Install ".gitignore Assistant" in Extensions to enable :gitignore');
            break;
          }
          const existing = files.find((f) => f.path === '.gitignore' || f.name === '.gitignore');
          if (existing && !arg) {
            openFileById(existing.id);
            showToast('Opened .gitignore');
            break;
          }
          const kind = arg.toLowerCase();
          const sections: string[] = ['# Generated by MindForge .gitignore Assistant', '.DS_Store', 'Thumbs.db', '.env', '.env.local'];
          if (!kind || kind === 'all' || kind === 'node') {
            sections.push('', '# Node / TypeScript', 'node_modules/', 'dist/', 'build/', '.vite/', '*.log');
          }
          if (!kind || kind === 'all' || kind === 'python') {
            sections.push('', '# Python', '__pycache__/', '*.py[cod]', '.venv/', 'venv/', '.pytest_cache/');
          }
          if (!kind || kind === 'all' || kind === 'rust' || kind === 'tauri') {
            sections.push('', '# Rust / Tauri', 'target/', 'src-tauri/target/', 'Cargo.lock');
          }
          createNodeByPath('file', null, '.gitignore', sections.join('\n') + '\n');
          showToast(`Created .gitignore (${kind || 'all'})`);
          break;
        }
        case 'github': {
          const hasPlugin =
            settings.installedPlugins.includes('github.vscode-pull-request-github') &&
            !settings.disabledPlugins.includes('github.vscode-pull-request-github');
          if (!hasPlugin) {
            setAppMode('marketplace');
            showToast('Install "GitHub" in Extensions to enable GitHub workflow');
            break;
          }
          updateSettings({ sidebarOpen: true });
          setSidebarView('git');
          showToast('Opened Git & GitHub Source Control');
          break;
        }
        case 'md':
        case 'markdown': {
          const sub = arg.toLowerCase();
          if (sub === 'raw') {
            updateSettings({ inlineMode: false });
            showToast('Markdown raw syntax mode enabled');
          } else if (sub === 'new') {
            createNodeByPath('file', null, `notes/note-${Date.now().toString(36).slice(-4)}.md`, '# Untitled Note\n\n');
          } else {
            updateSettings({ inlineMode: true });
            setSplitFileId(null);
            setRightPaneTab('preview');
            setRightPaneOpen(true);
            showToast('Markdown (.md) live preview enabled');
          }
          break;
        }
        case 'format': {
          let formatted: string | null = null;
          let label = '';
          if (activeFile?.language === 'python') {
            formatted = formatPythonCode(activeFile.content);
            label = 'Formatted Python (PEP 8)';
          } else if (activeFile?.language === 'sql') {
            formatted = formatSqlCode(activeFile.content, settings.sqlFormatUppercase ?? true);
            label = `Formatted SQL (${(settings.sqlDialect ?? 'postgresql').toUpperCase()})`;
          } else if (activeFile?.language === 'html') {
            formatted = formatHtml(activeFile.content, settings.tabSize || 2);
            label = 'Formatted HTML';
          } else if (activeFile?.language === 'css') {
            formatted = formatCss(activeFile.content, settings.tabSize || 2);
            label = 'Formatted CSS';
          } else if (activeFile?.language === 'json') {
            formatted = formatJson(activeFile.content, settings.tabSize || 2);
            label = 'Formatted JSON';
          }

          if (formatted !== null && activeFile) {
            const prevContent = activeFile.content;
            handleChangeContent(formatted, Math.min(cursor, formatted.length));
            if (settings.autoSave && workspaceRootPath && !activeFile.path.startsWith('.mindforge/')) {
              void fsWriteTextFile(joinDiskPath(workspaceRootPath, activeFile.path), formatted);
              setSavedBaselines((prev) => ({ ...prev, [activeFile.id]: formatted! }));
            } else {
              // Ensure baseline exists so the live disk sync poll recognizes the buffer as dirty
              // and never reverts the formatted content back to the unformatted disk file.
              setSavedBaselines((prev) =>
                prev[activeFile.id] === undefined ? { ...prev, [activeFile.id]: prevContent } : prev
              );
            }
            showToast(label);
          } else {
            showToast('Built-in format supports HTML, CSS, JSON, Python & SQL');
          }
          break;
        }
        case 'db':
        case 'database':
        case 'databases':
          setSettingsInitialSection('databases');
          setAppMode('settings');
          break;
        case 'sql': {
          const low = arg.toLowerCase();
          const map: Record<string, SqlDialect> = {
            pg: 'postgresql',
            postgres: 'postgresql',
            postgresql: 'postgresql',
            maria: 'mariadb',
            mariadb: 'mariadb',
            mysql: 'mysql',
            sqlite: 'sqlite',
            sqlite3: 'sqlite',
          };
          const next = map[low];
          if (next) {
            updateSettings({ sqlDialect: next });
            showToast(`SQL Dialect set to ${next.toUpperCase()}`);
          } else {
            const order: SqlDialect[] = ['postgresql', 'mariadb', 'mysql', 'sqlite'];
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
          const font: EditorFont | null = low.includes('fira')
            ? 'Fira Code'
            : low.includes('victor')
              ? 'Victor Mono'
              : low.includes('jet')
                ? 'JetBrains Mono'
                : null;
          if (font) {
            updateSettings({ fontFamily: font });
            showToast(`Font: ${font}`);
          } else {
            showToast('Fonts: jetbrains, fira, victor');
          }
          break;
        }
        case 'caret': {
          const valid: CaretKind[] = [
            'block', 'beam', 'underline', 'candle', 'fire', 'water', 'snow', 'neon',
            'rainbow', 'electric', 'comet', 'matrix', 'ice', 'glitch', 'heartbeat',
          ];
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
          if (sp) {
            updateSettings({ soundProfile: sp });
            showToast(`Sound: ${sp}`);
          }
          break;
        }
        case 'setting':
        case 'settings':
          setSettingsInitialSection('appearance');
          setAppMode((m) => (m === 'settings' ? popPreviousAppMode('settings') : 'settings'));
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
          else {
            setRightPaneTab('ai');
            setRightPaneOpen(true);
          }
          break;
        case 'sidebar':
          updateSettings({ sidebarOpen: !settings.sidebarOpen });
          break;
        case 'term':
          setTerminalOpen((v) => !v);
          break;
        case 'term-open':
          setTerminalOpen(true);
          break;
        case 'help':
          setAppMode('help');
          break;
        case 'stats':
          setAppMode('stats');
          break;
        case 'zen':
          updateSettings(!settings.zenMode ? { zenMode: true, sidebarOpen: false } : { zenMode: false });
          break;
        case 'raw':
          updateSettings({ inlineMode: false });
          showToast('Raw Syntax mode enabled');
          break;
        case 'noh':
          setVim((v) => ({ ...v, searchQuery: '' }));
          showToast('Cleared search');
          break;
        case 'set':
          if (arg === 'nu' || arg === 'number') {
            updateSettings({ showLineNumbers: true });
            syncLuaBoolOption?.('number', true);
            showToast('Line numbers: ON');
          } else if (arg === 'nonu' || arg === 'nonumber') {
            updateSettings({ showLineNumbers: false });
            syncLuaBoolOption?.('number', false);
            showToast('Line numbers: OFF');
          } else if (arg === 'rnu' || arg === 'relativenumber') {
            const nextRnu = !settings.relativeLineNumbers;
            updateSettings({ relativeLineNumbers: nextRnu });
            syncLuaBoolOption?.('relativenumber', nextRnu);
            showToast(`Relative line numbers: ${nextRnu ? 'ON' : 'OFF'}`);
          } else if (arg === 'nornu' || arg === 'norelativenumber') {
            updateSettings({ relativeLineNumbers: false });
            syncLuaBoolOption?.('relativenumber', false);
            showToast('Relative line numbers: OFF');
          } else if (arg === 'wrap' || arg === 'wrap!') {
            const nextWrap = !settings.wordWrap;
            updateSettings({ wordWrap: nextWrap });
            syncLuaBoolOption?.('wrap', nextWrap);
            showToast(`Word wrap: ${nextWrap ? 'ON' : 'OFF'}`);
          } else if (arg === 'nowrap') {
            updateSettings({ wordWrap: false });
            syncLuaBoolOption?.('wrap', false);
            showToast('Word wrap: OFF');
          } else if (arg === 'showcmd') {
            const nextHud = !settings.showCmdHud;
            updateSettings({ showCmdHud: nextHud });
            syncLuaBoolOption?.('showcmd', nextHud);
            showToast(
              nextHud
                ? 'Vim Keystroke HUD (showcmd): ON'
                : 'Vim Keystroke HUD (showcmd): OFF (commented in init.lua)'
            );
          } else if (arg === 'noshowcmd') {
            updateSettings({ showCmdHud: false });
            syncLuaBoolOption?.('showcmd', false);
            showToast('Vim Keystroke HUD (showcmd): OFF (commented in init.lua)');
          } else {
            showToast('Usage: :set nu | nonu | rnu | nornu | wrap | nowrap | showcmd | noshowcmd');
          }
          break;
        case 'changelog':
        case 'release':
        case 'whatsnew':
        case 'notes':
          setAppMode('changelog');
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
      files,
      activeFile,
      activeFileId,
      appMode,
      workspaceRootPath,
      initLuaFile,
      settings,
      customKeymaps,
      cursor,
      rightPaneOpen,
      rightPaneTab,
      setCmdHistory,
      setSavedBaselines,
      setAppMode,
      setCreateRequest,
      setRenameTarget,
      setDeleteTargets,
      setSidebarView,
      setSplitFileId,
      setRightPaneTab,
      setRightPaneOpen,
      setTerminalOpen,
      setSettingsInitialSection,
      setVim,
      loadDiskWorkspaceFromRoot,
      applyLuaConfig,
      syncLuaBoolOption,
      closeTab,
      createNodeByPath,
      handleRenameNode,
      handleAdjustZoom,
      handleChangeContent,
      runActiveCodeFile,
      startPythonDebug,
      openFileById,
      exportActiveFile,
      exportVaultJson,
      updateSettings,
      runWebScan,
      showToast,
    ]
  );
}
