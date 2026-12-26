/**
 * @file src/features/statusbar/PythonEnvDropdown.tsx
 * @description Clean, borderless upward dropdown anchored to the LunaLine Python
 * environment indicator. Scans Conda, .venv, and system Python interpreters and
 * lets users switch immediately with a single click.
 * @structure feature: statusbar / utils / css
 * @calledBy src/components/LunaLine.tsx
 * @collaborators
 *  - src/utils/tauriBridge.ts (detectPythonEnvs, PythonEnvInfo)
 *  - src/data/themes.ts (hexWithAlpha)
 */
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Loader2, RefreshCw } from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { detectPythonEnvs, PythonEnvInfo } from '../../utils/tauriBridge';

interface PythonEnvDropdownProps {
  open: boolean;
  anchorRef: React.RefObject<HTMLElement | null>;
  workspaceRootPath: string | null;
  activeEnv: PythonEnvInfo | null;
  palette: ThemePalette;
  onSelectEnv: (env: PythonEnvInfo | null) => void;
  onClose: () => void;
}

const KIND_COLOR: Record<PythonEnvInfo['kind'], string> = {
  conda: '#34D399',
  venv: '#38BDF8',
  system: '#A78BFA',
};

export const PythonEnvDropdown: React.FC<PythonEnvDropdownProps> = ({
  open,
  anchorRef,
  workspaceRootPath,
  activeEnv,
  palette,
  onSelectEnv,
  onClose,
}) => {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{ bottom: number; right: number }>({ bottom: 34, right: 12 });
  const [envs, setEnvs] = useState<PythonEnvInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const widthPx = 280;

  const scan = useCallback(async () => {
    setLoading(true);
    try {
      const detected = await detectPythonEnvs(workspaceRootPath);
      setEnvs(detected);
    } finally {
      setLoading(false);
    }
  }, [workspaceRootPath]);

  useEffect(() => {
    if (!open) return;
    void scan();
  }, [open, scan]);

  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      const anchor = anchorRef.current;
      if (!anchor) return;
      const rect = anchor.getBoundingClientRect();
      const right = Math.max(8, Math.min(window.innerWidth - rect.right, window.innerWidth - widthPx - 8));
      const bottom = Math.max(8, window.innerHeight - rect.top + 6);
      setCoords({ bottom, right });
    };
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [open, anchorRef]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target) || anchorRef.current?.contains(target)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open, anchorRef, onClose]);

  if (!open) return null;

  return createPortal(
    <div
      ref={menuRef}
      role="listbox"
      data-no-drag="true"
      data-dropdown="true"
      className="mf-tooltip-pop fixed z-[999] overflow-hidden rounded-xl p-1.5 text-xs"
      style={{
        bottom: coords.bottom,
        right: coords.right,
        width: widthPx,
        backgroundColor: palette.surface,
        boxShadow: `0 18px 42px -10px rgba(0, 0, 0, 0.65)`,
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
    >
      <div className="flex items-center justify-between px-2.5 pt-1 pb-1.5">
        <span
          className="text-[9.5px] font-semibold tracking-wider uppercase"
          style={{ color: hexWithAlpha(palette.muted, 0.72) }}
        >
          Python Environment
        </span>
        <button
          type="button"
          onClick={() => void scan()}
          disabled={loading}
          data-tooltip="Rescan environments"
          className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-md opacity-70 transition-opacity hover:bg-white/8 hover:opacity-100"
          style={{ color: palette.muted }}
        >
          {loading ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
        </button>
      </div>

      <div className="mf-no-scrollbar max-h-60 space-y-0.5 overflow-y-auto">
        <button
          type="button"
          role="option"
          aria-selected={activeEnv === null}
          onClick={() => {
            onSelectEnv(null);
            onClose();
          }}
          className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-white/8"
          style={{
            backgroundColor: activeEnv === null ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
            color: palette.text,
          }}
        >
          <span className="flex min-w-0 items-center gap-2">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: KIND_COLOR.system }} />
            <span className="truncate text-[11.5px] font-medium">System Default</span>
          </span>
          {activeEnv === null && <Check className="h-3.5 w-3.5 shrink-0" style={{ color: palette.accent }} />}
        </button>

        {loading && envs.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-5 text-[11px]" style={{ color: palette.muted }}>
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>Scanning interpreters…</span>
          </div>
        ) : envs.length === 0 ? (
          <div className="px-2.5 py-4 text-center text-[11px]" style={{ color: palette.muted }}>
            No extra Conda or .venv found
          </div>
        ) : (
          envs.map((env) => {
            const active = activeEnv?.path === env.path;
            const dotColor = KIND_COLOR[env.kind] ?? palette.accent;
            return (
              <button
                key={`${env.kind}_${env.path}`}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  onSelectEnv(env);
                  onClose();
                }}
                className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-white/8"
                style={{
                  backgroundColor: active ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                  color: palette.text,
                }}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: dotColor }} />
                  <span className="min-w-0">
                    <span className="block truncate text-[11.5px] font-medium leading-tight">
                      {env.name}
                    </span>
                    <span
                      className="block truncate font-mono text-[9.5px] leading-tight"
                      style={{ color: palette.muted }}
                    >
                      {env.kind}
                      {env.version ? ` · ${env.version}` : ''}
                    </span>
                  </span>
                </span>
                {active && <Check className="h-3.5 w-3.5 shrink-0" style={{ color: palette.accent }} />}
              </button>
            );
          })
        )}
      </div>
    </div>,
    document.body
  );
};
