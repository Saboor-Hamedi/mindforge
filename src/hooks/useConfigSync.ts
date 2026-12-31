import { useCallback, useEffect, useRef } from 'react';
import {
  AppSettings,
  CustomKeymap,
  FileWithPath,
  LuaDiagnostic,
  PluginManifest,
  WorkspaceNode,
} from '../types';
import { MARKETPLACE_PLUGINS, normalizePluginId } from '../data/plugins';
import { PACK_THEME_KINDS } from '../data/themes';
import { setAppConfig } from '../utils/appConfigStore';
import { saveDefaultProfileId } from '../features/terminal/terminalProfiles';
import {
  createWorkspaceLuaModuleResolver,
  serializeSettingsToLua,
  syncLuaBoolOptionInSource,
} from '../utils/luaEngine';
import { getAllFilesWithPaths } from '../utils/workspace';
import {
  TrackedLuaBoolMap,
  extractTrackedLuaBools,
  resolveLuaPatchWithReverts,
} from '../features/config/neovimConfigController';

interface UseConfigSyncOptions {
  nodes: WorkspaceNode[];
  settings: AppSettings;
  customKeymaps: CustomKeymap[];
  initLuaFile: FileWithPath | null;
  setNodes: React.Dispatch<React.SetStateAction<WorkspaceNode[]>>;
  setSettings: React.Dispatch<React.SetStateAction<AppSettings>>;
  setCustomKeymaps: React.Dispatch<React.SetStateAction<CustomKeymap[]>>;
  setLuaDiagnostics: React.Dispatch<React.SetStateAction<LuaDiagnostic[]>>;
  setSavedBaselines: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  showToast: (msg: string) => void;
}

export function useConfigSync({
  nodes,
  settings,
  customKeymaps,
  initLuaFile,
  setNodes,
  setSettings,
  setCustomKeymaps,
  setLuaDiagnostics,
  setSavedBaselines,
  showToast,
}: UseConfigSyncOptions) {
  // Track boolean directives previously set by init.lua so commenting them out reverts them cleanly
  const prevLuaBoolKeysRef = useRef<TrackedLuaBoolMap | null>(null);
  // Global `~/.mindforge/lua/` & `~/.mindforge/plugins/` modules so require("plugins.*") works in any project
  const globalLuaModulesRef = useRef<Array<{ path: string; content: string }>>([]);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const { isTauriRuntime } = await import('../utils/tauriBridge');
        if (!isTauriRuntime()) return;
        const { invoke } = await import('@tauri-apps/api/core');
        const mods = await invoke<Array<{ path: string; content?: string | null }>>('read_user_lua_modules');
        if (alive && Array.isArray(mods)) {
          globalLuaModulesRef.current = mods
            .filter((m) => typeof m.content === 'string')
            .map((m) => ({ path: m.path, content: m.content! }));
        }
      } catch {
        // non-fatal
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  // Seed initial Lua bool keys once on mount from existing init.lua (resolving modular require() files)
  useEffect(() => {
    if (prevLuaBoolKeysRef.current !== null || !initLuaFile?.content) return;
    const allLuaFiles = [...getAllFilesWithPaths(nodes), ...globalLuaModulesRef.current];
    const resolveModule = createWorkspaceLuaModuleResolver(allLuaFiles);
    const initial = resolveLuaPatchWithReverts(initLuaFile.content, null, { resolveModule });
    prevLuaBoolKeysRef.current = extractTrackedLuaBools(initial.patch);
  }, [initLuaFile?.content, nodes]);

  // Mirror terminal profile & confirmation settings from init.lua / settings.json into app_config.json & live terminal
  useEffect(() => {
    if (settings.terminalDefaultProfile !== undefined) {
      saveDefaultProfileId(settings.terminalDefaultProfile ?? null);
      window.dispatchEvent(
        new CustomEvent('mindforge:terminal-default-profile-changed', {
          detail: settings.terminalDefaultProfile ?? null,
        })
      );
    }
  }, [settings.terminalDefaultProfile]);

  useEffect(() => {
    if (typeof settings.terminalConfirmKillAll === 'boolean') {
      setAppConfig('mindforge_terminal_skip_kill_all_confirm_v1', !settings.terminalConfirmKillAll);
    }
  }, [settings.terminalConfirmKillAll]);

  const updateSettings = useCallback(
    (patch: Partial<AppSettings>) => {
      setSettings((prev) => ({
        ...prev,
        ...patch,
      }));
    },
    [setSettings]
  );

  const handleAdjustZoom = useCallback(
    (deltaOrReset: number | 'reset') => {
      const nextZoom =
        deltaOrReset === 'reset'
          ? 1
          : Math.min(2.0, Math.max(0.7, Math.round((settings.zoomLevel + deltaOrReset) * 10) / 10));
      if (nextZoom === settings.zoomLevel) return;

      setSettings((prev) => (prev.zoomLevel === nextZoom ? prev : { ...prev, zoomLevel: nextZoom }));

      // Dynamically keep `vim.opt.zoom = <pct>` in .mindforge/init.lua in sync with Ctrl+0 / Ctrl+= / Ctrl+-
      // so saving init.lua later never snaps zoom back to an old hardcoded value.
      if (initLuaFile) {
        const nextPct = Math.round(nextZoom * 100);
        const zoomLineRe = /^([ \t]*(?:vim\.opt|opt)\.zoom\s*=\s*)\d+(.*)$/m;
        if (zoomLineRe.test(initLuaFile.content)) {
          const updatedLua = initLuaFile.content.replace(zoomLineRe, `$1${nextPct}$2`);
          if (updatedLua !== initLuaFile.content) {
            const luaId = initLuaFile.id;
            const prevLua = initLuaFile.content;
            setNodes((prev) =>
              prev.map((n) =>
                n.id === luaId ? { ...n, content: updatedLua, updatedAt: new Date().toISOString() } : n
              )
            );
            setSavedBaselines((prev) =>
              prev[luaId] === undefined || prev[luaId] === prevLua
                ? { ...prev, [luaId]: updatedLua }
                : prev
            );
          }
        }
      }
    },
    [settings.zoomLevel, initLuaFile, setSettings, setNodes, setSavedBaselines]
  );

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
    [setSettings, showToast]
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
    [setSettings, showToast]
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
    [setSettings, showToast]
  );

  const applyLuaConfig = useCallback(
    (sourceOverride?: string, silent = false, isPartialModule = false) => {
      const luaText = sourceOverride ?? initLuaFile?.content;
      if (!luaText) {
        if (!silent) showToast('No .mindforge/init.lua found');
        return;
      }
      const allLuaFiles = [...getAllFilesWithPaths(nodes), ...globalLuaModulesRef.current];
      const resolveModule = createWorkspaceLuaModuleResolver(allLuaFiles);
      const res = resolveLuaPatchWithReverts(
        luaText,
        isPartialModule ? null : prevLuaBoolKeysRef.current,
        { resolveModule }
      );
      setLuaDiagnostics(res.diagnostics);
      const blockingError = res.diagnostics.find((d) => d.severity === 'error');
      if (blockingError) {
        if (!silent) {
          showToast(`init.lua error (line ${blockingError.line}): ${blockingError.message}`);
        }
        return;
      }
      if (!isPartialModule) {
        prevLuaBoolKeysRef.current = res.nextTracked;
      }
      if (!isPartialModule || res.keymaps.length > 0) {
        setCustomKeymaps((prev) => (isPartialModule ? [...prev, ...res.keymaps] : res.keymaps));
      }
      const luaKbOverrides = res.keybindingOverrides ?? {};
      const overrideKeys = Object.keys(luaKbOverrides);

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
        const mergedKeybindings =
          overrideKeys.length > 0
            ? prev.keybindings.map((kb) =>
                Object.prototype.hasOwnProperty.call(luaKbOverrides, kb.id)
                  ? { ...kb, keys: luaKbOverrides[kb.id] }
                  : kb
              )
            : prev.keybindings;
        return {
          ...prev,
          ...res.patch,
          keybindings: mergedKeybindings,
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
      if (!silent) {
        showToast(
          res.diagnostics.length > 0
            ? `Applied init.lua (${res.appliedCount} directives, ${res.diagnostics.length} notice)`
            : `Sourced init.lua (${res.appliedCount} directives · ${res.keymaps.length} keymaps${
                requestedPlugins.length ? ` · ${requestedPlugins.length} plugins` : ''
              })`
        );
      }
    },
    [initLuaFile, nodes, setCustomKeymaps, setLuaDiagnostics, setSettings, showToast]
  );

  // Keep terminal runtime preferences live whenever settings change from init.lua,
  // plugins/*.lua, settings.json, or the Settings UI.
  useEffect(() => {
    if (typeof settings.terminalConfirmKillAll === 'boolean') {
      setAppConfig('mindforge_terminal_skip_kill_all_confirm_v1', !settings.terminalConfirmKillAll);
    }
  }, [settings.terminalConfirmKillAll]);

  useEffect(() => {
    if (settings.terminalDefaultProfile !== undefined) {
      const nextProf = settings.terminalDefaultProfile ?? null;
      saveDefaultProfileId(nextProf);
      window.dispatchEvent(
        new CustomEvent('mindforge:terminal-default-profile-changed', { detail: nextProf })
      );
    }
  }, [settings.terminalDefaultProfile]);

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
        {
          id,
          name: 'init.lua',
          kind: 'file',
          parentId: null,
          language: 'lua',
          content: generated,
          createdAt: now,
          updatedAt: now,
        },
      ]);
      setSavedBaselines((prev) => ({ ...prev, [id]: generated }));
      showToast('Created init.lua from settings');
    }
  }, [settings, customKeymaps, initLuaFile, setNodes, setSavedBaselines, showToast]);

  // Validate init.lua syntax diagnostics in the gutter while typing,
  // but NEVER mutate live IDE settings until the user explicitly saves (Ctrl+S / :w / :source).
  useEffect(() => {
    const content = initLuaFile?.content;
    if (!content) return;
    const timer = window.setTimeout(() => {
      const allLuaFiles = [...getAllFilesWithPaths(nodes), ...globalLuaModulesRef.current];
      const resolveModule = createWorkspaceLuaModuleResolver(allLuaFiles);
      const check = resolveLuaPatchWithReverts(content, prevLuaBoolKeysRef.current, { resolveModule });
      setLuaDiagnostics(check.diagnostics);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [initLuaFile?.content, nodes, setLuaDiagnostics]);

  const importInitLuaSource = useCallback(
    (luaSource: string) => {
      if (initLuaFile) {
        setNodes((prev) =>
          prev.map((n) =>
            n.id === initLuaFile.id ? { ...n, content: luaSource, updatedAt: new Date().toISOString() } : n
          )
        );
        setSavedBaselines((prev) => ({ ...prev, [initLuaFile.id]: luaSource }));
      } else {
        const now = new Date().toISOString();
        const mindforgeDir = nodes.find(
          (n) => n.kind === 'folder' && n.name === '.mindforge' && n.parentId === null
        );
        const id = `file_lua_${Date.now()}`;
        setNodes((prev) => [
          ...prev,
          {
            id,
            name: 'init.lua',
            kind: 'file',
            parentId: mindforgeDir?.id ?? null,
            language: 'lua',
            content: luaSource,
            createdAt: now,
            updatedAt: now,
          },
        ]);
        setSavedBaselines((prev) => ({ ...prev, [id]: luaSource }));
      }
      applyLuaConfig(luaSource);
    },
    [initLuaFile, nodes, setNodes, setSavedBaselines, applyLuaConfig]
  );

  const syncLuaBoolOption = useCallback(
    (optKey: string, enabled: boolean) => {
      if (!initLuaFile) return;
      const updated = syncLuaBoolOptionInSource(initLuaFile.content, optKey, enabled);
      if (updated === initLuaFile.content) return;
      const luaId = initLuaFile.id;
      const prevLua = initLuaFile.content;
      setNodes((prev) =>
        prev.map((n) =>
          n.id === luaId ? { ...n, content: updated, updatedAt: new Date().toISOString() } : n
        )
      );
      setSavedBaselines((prev) =>
        prev[luaId] === undefined || prev[luaId] === prevLua ? { ...prev, [luaId]: updated } : prev
      );
    },
    [initLuaFile, setNodes, setSavedBaselines]
  );

  return {
    updateSettings,
    handleAdjustZoom,
    handleInstallPlugin,
    handleUninstallPlugin,
    handleTogglePluginEnabled,
    applyLuaConfig,
    syncSettingsToLua,
    syncLuaBoolOption,
    importInitLuaSource,
  };
}
