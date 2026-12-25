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
import { serializeSettingsToLua } from '../utils/luaEngine';
import {
  importVsCodeSettingsJson,
  serializeSettingsToVsCodeJson,
} from '../utils/vscodeImport';
import {
  TrackedLuaBoolMap,
  extractTrackedLuaBools,
  filterSettingsJsonPatchForMode,
  resolveLuaPatchWithReverts,
  resolveModeSwitch,
} from '../features/config/modeConfigController';

interface UseConfigSyncOptions {
  nodes: WorkspaceNode[];
  settings: AppSettings;
  customKeymaps: CustomKeymap[];
  initLuaFile: FileWithPath | null;
  settingsJsonFile: FileWithPath | null;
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
  settingsJsonFile,
  setNodes,
  setSettings,
  setCustomKeymaps,
  setLuaDiagnostics,
  setSavedBaselines,
  showToast,
}: UseConfigSyncOptions) {
  // Track boolean directives previously set by init.lua so commenting them out reverts them cleanly
  const prevLuaBoolKeysRef = useRef<TrackedLuaBoolMap | null>(null);

  // Seed initial Lua bool keys once on mount from existing init.lua
  useEffect(() => {
    if (prevLuaBoolKeysRef.current !== null || !initLuaFile?.content) return;
    const initial = resolveLuaPatchWithReverts(initLuaFile.content, null);
    prevLuaBoolKeysRef.current = extractTrackedLuaBools(initial.patch);
  }, [initLuaFile?.content]);

  // Single atomic mode-switch handler delegated to modeConfigController.ts
  const updateSettings = useCallback(
    (patch: Partial<AppSettings>) => {
      if (patch.editorInputMode && patch.editorInputMode !== settings.editorInputMode) {
        const res = resolveModeSwitch({
          nextMode: patch.editorInputMode,
          currentSettings: settings,
          initLuaContent: initLuaFile?.content,
          settingsJsonContent: settingsJsonFile?.content,
        });
        if (res.keymaps) setCustomKeymaps(res.keymaps);
        if (res.diagnostics) setLuaDiagnostics(res.diagnostics);
        if (res.nextTrackedBools) prevLuaBoolKeysRef.current = res.nextTrackedBools;
        setSettings((prev) => ({
          ...prev,
          ...res.settingsPatch,
          ...patch,
          ...(patch.themeKind && patch.customThemeId === undefined ? { customThemeId: null } : {}),
          accentOverrides: { ...prev.accentOverrides, ...(res.accentPatch ?? {}) },
          lunaline: { ...prev.lunaline, ...(res.lunalinePatch ?? {}) },
        }));
        showToast(res.toastMessage);
        return;
      }
      setSettings((prev) => ({
        ...prev,
        ...patch,
        // Switching to a built-in theme clears any active Open VSX custom theme override
        ...(patch.themeKind && patch.customThemeId === undefined ? { customThemeId: null } : {}),
      }));
    },
    [
      settings,
      initLuaFile?.content,
      settingsJsonFile?.content,
      setCustomKeymaps,
      setLuaDiagnostics,
      setSettings,
      showToast,
    ]
  );

  const handleAdjustZoom = useCallback(
    (deltaOrReset: number | 'reset') => {
      setSettings((prev) => {
        const nextZoom =
          deltaOrReset === 'reset'
            ? 1
            : Math.min(2.0, Math.max(0.7, Math.round((prev.zoomLevel + deltaOrReset) * 10) / 10));
        if (nextZoom === prev.zoomLevel) return prev;
        return { ...prev, zoomLevel: nextZoom };
      });
    },
    [setSettings]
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
    (sourceOverride?: string, silent = false) => {
      const luaText = sourceOverride ?? initLuaFile?.content;
      if (!luaText) {
        if (!silent) showToast('No .mindforge/init.lua found');
        return;
      }
      const res = resolveLuaPatchWithReverts(luaText, prevLuaBoolKeysRef.current);
      prevLuaBoolKeysRef.current = res.nextTracked;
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
          ...res.patch,
          ...(res.patch.themeKind ? { customThemeId: null } : {}),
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
    [initLuaFile, setCustomKeymaps, setLuaDiagnostics, setSettings, showToast]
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

  const applySettingsJsonConfig = useCallback(
    (sourceOverride?: string, silent = false) => {
      const jsonText = sourceOverride ?? settingsJsonFile?.content;
      if (!jsonText) {
        if (!silent) showToast('No .mindforge/settings.json found');
        return;
      }
      const res = importVsCodeSettingsJson(jsonText, settings);
      if (!res.ok) {
        if (!silent) showToast(res.error ?? 'Invalid settings.json syntax');
        return;
      }
      setSettings((prev) => {
        const installedSet = new Set(prev.installedPlugins);
        const disabledSet = new Set(prev.disabledPlugins);
        res.pluginAdditions.forEach((id) => {
          installedSet.add(id);
          disabledSet.delete(id);
        });
        res.pluginDisables.forEach((id) => disabledSet.add(id));

        // In Neovim (vim) mode, settings.json owns Themes & shared UI but NEVER overwrites
        // Neovim-owned editor options (enforced by modeConfigController).
        const nextMode = res.patch.editorInputMode ?? prev.editorInputMode;
        const filteredPatch = filterSettingsJsonPatchForMode(res.patch, nextMode);

        return {
          ...prev,
          ...filteredPatch,
          ...(filteredPatch.themeKind ? { customThemeId: null } : {}),
          installedPlugins: Array.from(installedSet),
          disabledPlugins: Array.from(disabledSet),
        };
      });
      if (!silent) {
        const compatNote =
          res.unsupportedKeys.length > 0
            ? ` · ${res.unsupportedKeys.length} VS Code compat key${res.unsupportedKeys.length === 1 ? '' : 's'} preserved`
            : '';
        showToast(
          `Applied settings.json (${res.appliedKeys.length} setting${res.appliedKeys.length === 1 ? '' : 's'}${compatNote})`
        );
      }
    },
    [settingsJsonFile, settings, setSettings, showToast]
  );

  // Instant live hot-reload respecting clean mode ownership from modeConfigController
  const lastJsonContentRef = useRef<string | undefined>(settingsJsonFile?.content);
  const lastLuaContentRef = useRef<string | undefined>(initLuaFile?.content);

  useEffect(() => {
    const content = settingsJsonFile?.content;
    if (!content || content === lastJsonContentRef.current) return;
    lastJsonContentRef.current = content;
    const timer = window.setTimeout(() => applySettingsJsonConfig(content, true), 320);
    return () => window.clearTimeout(timer);
  }, [settingsJsonFile?.content, applySettingsJsonConfig]);

  useEffect(() => {
    const content = initLuaFile?.content;
    if (!content || content === lastLuaContentRef.current) return;
    lastLuaContentRef.current = content;
    if (settings.editorInputMode !== 'vim') return;
    const timer = window.setTimeout(() => applyLuaConfig(content, true), 320);
    return () => window.clearTimeout(timer);
  }, [initLuaFile?.content, settings.editorInputMode, applyLuaConfig]);

  const syncSettingsToJson = useCallback(() => {
    const generated = serializeSettingsToVsCodeJson(settings);
    if (settingsJsonFile) {
      setNodes((prev) =>
        prev.map((n) =>
          n.id === settingsJsonFile.id ? { ...n, content: generated, updatedAt: new Date().toISOString() } : n
        )
      );
      setSavedBaselines((prev) => ({ ...prev, [settingsJsonFile.id]: generated }));
      showToast('Synced IDE settings to .mindforge/settings.json');
    } else {
      const now = new Date().toISOString();
      const mindforgeDir = nodes.find(
        (n) => n.kind === 'folder' && n.name === '.mindforge' && n.parentId === null
      );
      const id = `file_settings_${Date.now()}`;
      setNodes((prev) => [
        ...prev,
        {
          id,
          name: 'settings.json',
          kind: 'file',
          parentId: mindforgeDir?.id ?? null,
          language: 'json',
          content: generated,
          createdAt: now,
          updatedAt: now,
        },
      ]);
      setSavedBaselines((prev) => ({ ...prev, [id]: generated }));
      showToast('Created .mindforge/settings.json');
    }
  }, [settings, settingsJsonFile, nodes, setNodes, setSavedBaselines, showToast]);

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

  return {
    updateSettings,
    handleAdjustZoom,
    handleInstallPlugin,
    handleUninstallPlugin,
    handleTogglePluginEnabled,
    applyLuaConfig,
    syncSettingsToLua,
    applySettingsJsonConfig,
    syncSettingsToJson,
    importInitLuaSource,
  };
}
