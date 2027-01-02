/**
 * @file src/hooks/useIdeKeybindings.ts
 * @description Registers global capture-phase keyboard shortcuts and delegates action
 * execution and fallback bindings to `ideKeybindingsDispatch.ts`.
 */
import { useEffect, useMemo, useRef } from 'react';
import { KeybindingActionId, SidebarView } from '../types';
import { eventToKeyCombo, normalizeKeyCombo } from '../utils/vscodeImport';
import { emitAppEvent } from '../utils/appEventBus';
import {
  dispatchMatchedIdeAction,
  handleEscapeZenFallback,
  handleIdeFallbackShortcut,
  type IdeKeybindingsState,
} from './ideKeybindingsDispatch';

export function useIdeKeybindings(options: IdeKeybindingsState) {
  const latestRef = useRef(options);
  latestRef.current = options;

  const { comboToAction, plainSingleKeys } = useMemo(() => {
    const map = new Map<string, KeybindingActionId>();
    const plain = new Set<string>();
    for (const kb of options.settings.keybindings) {
      const norm = normalizeKeyCombo(kb.keys);
      if (norm && !map.has(norm)) {
        map.set(norm, kb.id);
        if (norm.length === 1 && !norm.includes('+')) {
          plain.add(norm);
        }
      }
    }
    return { comboToAction: map, plainSingleKeys: plain };
  }, [options.settings.keybindings]);

  const comboToActionRef = useRef(comboToAction);
  comboToActionRef.current = comboToAction;
  const plainSingleKeysRef = useRef(plainSingleKeys);
  plainSingleKeysRef.current = plainSingleKeys;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Ultra-fast O(1) bailout for normal unmodified typing keys
      if (
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        e.key.length === 1 &&
        e.key !== ':' &&
        !plainSingleKeysRef.current.has(e.key.toLowerCase())
      ) {
        return;
      }

      if (document.querySelector('[data-keybinding-recorder="true"]')) return;

      const ctx = latestRef.current;
      const comboToAction = comboToActionRef.current;

      const focusActiveEditor = () => {
        if (ctx.activePane === 'split' && ctx.splitFile) {
          ctx.setSplitFocusSignal?.((s) => s + 1);
        } else {
          ctx.setEditorFocusSignal?.((s) => s + 1);
        }
      };

      const toggleSidebarView = (view: SidebarView) => {
        if (ctx.appMode === 'normal' && ctx.settings.sidebarOpen && ctx.sidebarView === view) {
          ctx.updateSettings({ sidebarOpen: false });
          focusActiveEditor();
        } else {
          ctx.setAppMode('normal');
          ctx.setSidebarView(view);
          ctx.updateSettings({ sidebarOpen: true });
        }
      };

      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      // Priority capture for Command Palette (Ctrl+Shift+P) & Quick Open (Ctrl+P)
      if (mod && !e.altKey && (key === 'p' || e.code === 'KeyP')) {
        e.preventDefault();
        e.stopPropagation();
        if (e.repeat) return;
        const targetMode = e.shiftKey ? 'commands' : 'files';
        ctx.setPaletteModal((prev) =>
          prev.open && prev.mode === targetMode
            ? { ...prev, open: false }
            : { open: true, mode: targetMode }
        );
        return;
      }

      // Priority capture for Ctrl+? (Ctrl+Shift+/) -> Settings Shortcuts tab
      if (
        mod &&
        !e.altKey &&
        (e.key === '?' || (e.shiftKey && (e.key === '/' || e.code === 'Slash')))
      ) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        if (e.repeat) return;
        ctx.setSettingsInitialSection('keybindings');
        ctx.setAppMode('settings');
        emitAppEvent('mindforge:open-settings-tab', { section: 'keybindings' });
        return;
      }

      // Priority capture for Alt+T Twilight / Telescope
      if (
        e.altKey &&
        !mod &&
        !e.shiftKey &&
        (key === 't' || e.code === 'KeyT') &&
        (!comboToAction.has('alt+t') || comboToAction.get('alt+t') === 'toggleTwilight')
      ) {
        e.preventDefault();
        e.stopPropagation();
        if (e.repeat) return;
        ctx.executeCommand(':twilight');
        return;
      }

      // Priority capture for Alt+M terminal session switcher
      if (
        e.altKey &&
        !mod &&
        !e.shiftKey &&
        (key === 'm' || e.code === 'KeyM') &&
        (!comboToAction.has('alt+m') || comboToAction.get('alt+m') === 'cycleTerminalSession')
      ) {
        e.preventDefault();
        e.stopPropagation();
        if (e.repeat) return;
        ctx.setTerminalOpen(true);
        window.requestAnimationFrame(() => {
          emitAppEvent('mindforge:cycle-terminal-session', { dir: 1 });
        });
        return;
      }

      if (e.defaultPrevented) return;

      const pressedCombo = eventToKeyCombo(e);
      const matchedAction = pressedCombo ? comboToAction.get(pressedCombo) : undefined;

      if (matchedAction) {
        if (matchedAction === 'closeFindBar') {
          if (document.querySelector('[data-mindforge-find-bar="true"]')) {
            e.preventDefault();
            emitAppEvent('mindforge:close-find-bar');
            return;
          }
        } else if (matchedAction === 'quickFix') {
          return;
        } else if (matchedAction === 'renameSymbol') {
          const target = e.target as HTMLElement | null;
          const inEditor = Boolean(
            target && (target.closest('.cm-editor') || target.getAttribute('data-editor-input') === 'true')
          );
          if (inEditor) return;
          if (ctx.activeFile && (!target || target.tagName !== 'INPUT')) {
            e.preventDefault();
            e.stopPropagation();
            ctx.setRenameTarget(ctx.activeFile);
          }
          return;
        } else {
          e.preventDefault();
          e.stopPropagation();
          dispatchMatchedIdeAction(matchedAction, e, ctx, focusActiveEditor, toggleSidebarView);
          return;
        }
      }

      handleIdeFallbackShortcut(e, ctx, comboToAction, toggleSidebarView);
    };

    const onEscapeZenFallback = (e: KeyboardEvent) => handleEscapeZenFallback(e, latestRef.current);

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keydown', onEscapeZenFallback, false);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keydown', onEscapeZenFallback, false);
    };
  }, []);
}
