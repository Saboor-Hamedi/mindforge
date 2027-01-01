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
import React, { useCallback, useEffect, useState } from 'react';
import { Check, Loader2, RefreshCw } from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { detectPythonEnvs, PythonEnvInfo } from '../../utils/tauriBridge';
import { DropdownContainer } from '../../components/ui';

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
  conda: '#68B09A',
  venv: '#6CA6CD',
  system: '#A799CE',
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
  const [envs, setEnvs] = useState<PythonEnvInfo[]>([]);
  const [loading, setLoading] = useState(false);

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

  return (
    <DropdownContainer
      open={open}
      anchorRef={anchorRef}
      palette={palette}
      placement="top-end"
      width={248}
      maxHeight={240}
      role="listbox"
      onClose={onClose}
      bodyClassName="p-1.5 space-y-0.5"
      header={
        <div className="flex items-center justify-between px-3 py-2">
          <span
            className="text-[11px] font-medium"
            style={{ color: hexWithAlpha(palette.muted, 0.8) }}
          >
            Python Environment
          </span>
          <button
            type="button"
            onClick={() => void scan()}
            disabled={loading}
            data-tooltip="Rescan environments"
            className="mf-menu-row flex h-5 w-5 cursor-pointer items-center justify-center rounded-[5px] opacity-65 hover:opacity-100"
            style={{ color: palette.muted }}
          >
            {loading ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
          </button>
        </div>
      }
    >
      <button
        type="button"
        role="option"
        aria-selected={activeEnv === null}
        onClick={() => {
          onSelectEnv(null);
          onClose();
        }}
        className="mf-menu-row flex min-h-[30px] w-full cursor-pointer items-center justify-between gap-2 rounded-[6px] px-2.5 py-1.5 text-left"
        style={{
          backgroundColor:
            activeEnv === null
              ? hexWithAlpha(palette.text, palette.isLight ? 0.055 : 0.07)
              : 'transparent',
          color: palette.text,
        }}
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: KIND_COLOR.system }} />
          <span className="truncate text-[12px] font-normal">System Default</span>
        </span>
        {activeEnv === null && <Check className="h-3.5 w-3.5 shrink-0" style={{ color: palette.text }} />}
      </button>

      {loading && envs.length === 0 ? (
        <div className="flex items-center justify-center gap-2 py-4 text-[11px]" style={{ color: palette.muted }}>
          <Loader2 className="h-3 w-3 animate-spin" />
          <span>Scanning interpreters…</span>
        </div>
      ) : envs.length === 0 ? (
        <div className="px-2.5 py-3 text-center text-[11px] opacity-70" style={{ color: palette.muted }}>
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
              className="mf-menu-row flex min-h-[30px] w-full cursor-pointer items-center justify-between gap-2 rounded-[6px] px-2.5 py-1.5 text-left"
              style={{
                backgroundColor: active
                  ? hexWithAlpha(palette.text, palette.isLight ? 0.055 : 0.07)
                  : 'transparent',
                color: palette.text,
              }}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: dotColor }} />
                <span className="min-w-0">
                  <span className="block truncate text-[12px] leading-tight">
                    {env.name}
                  </span>
                  <span
                    className="block truncate font-mono text-[10px] leading-tight opacity-60"
                    style={{ color: palette.muted }}
                  >
                    {env.kind}
                    {env.version ? ` · ${env.version}` : ''}
                  </span>
                </span>
              </span>
              {active && <Check className="h-3.5 w-3.5 shrink-0" style={{ color: palette.text }} />}
            </button>
          );
        })
      )}
    </DropdownContainer>
  );
};

