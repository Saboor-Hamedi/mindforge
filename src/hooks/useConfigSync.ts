import { useCallback } from 'react';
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
import { evaluateLuaConfig, serializeSettingsToLua } from '../utils/luaEngine';
import {
  importVsCodeSettingsJson,
  serializeSettingsToVsCodeJson,
} from '../utils/vscodeImport';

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
  const updateSettings = useCallback(
    (patch: Partial<AppSettings>) => {
      setSettings((prev) => ({ ...prev, ...patch }));
    },
    [setSettings]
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
          : `Sourced init.lua (${res.appliedCount} directives · ${res.keymaps.length} keymaps${
              requestedPlugins.length ? ` · ${requestedPlugins.length} plugins` : ''
            })`
      );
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
    (sourceOverride?: string) => {
      const jsonText = sourceOverride ?? settingsJsonFile?.content;
      if (!jsonText) {
        showToast('No .mindforge/settings.json found');
        return;
      }
      const res = importVsCodeSettingsJson(jsonText, settings);
      if (!res.ok) {
        showToast(res.error ?? 'Invalid settings.json syntax');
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
        return {
          ...prev,
          ...res.patch,
          installedPlugins: Array.from(installedSet),
          disabledPlugins: Array.from(disabledSet),
        };
      });
      const compatNote =
        res.unsupportedKeys.length > 0
          ? ` · ${res.unsupportedKeys.length} VS Code compat key${res.unsupportedKeys.length === 1 ? '' : 's'} preserved`
          : '';
      showToast(
        `Applied settings.json (${res.appliedKeys.length} setting${res.appliedKeys.length === 1 ? '' : 's'}${compatNote})`
      );
    },
    [settingsJsonFile, settings, setSettings, showToast]
  );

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
