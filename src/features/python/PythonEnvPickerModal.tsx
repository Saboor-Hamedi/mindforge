import React, { useEffect, useMemo, useState } from 'react';
import { Check, Loader2, RefreshCw, Search, Terminal, X } from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { detectPythonEnvs, PythonEnvInfo } from '../../utils/tauriBridge';

interface PythonEnvPickerModalProps {
  open: boolean;
  workspaceRootPath: string | null;
  activeEnv: PythonEnvInfo | null;
  palette: ThemePalette;
  onSelectEnv: (env: PythonEnvInfo | null) => void;
  onRunTerminalCommand?: (cmd: string) => void;
  onClose: () => void;
}

const KIND_COLOR: Record<PythonEnvInfo['kind'], string> = {
  conda: '#34D399',
  venv: '#38BDF8',
  system: '#A78BFA',
};

export const PythonEnvPickerModal: React.FC<PythonEnvPickerModalProps> = ({
  open,
  workspaceRootPath,
  activeEnv,
  palette,
  onSelectEnv,
  onRunTerminalCommand,
  onClose,
}) => {
  const [envs, setEnvs] = useState<PythonEnvInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');

  const scan = async () => {
    setLoading(true);
    try {
      const detected = await detectPythonEnvs(workspaceRootPath);
      setEnvs(detected);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setQuery('');
    void scan();
  }, [open, workspaceRootPath]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return envs;
    return envs.filter(
      (e) =>
        e.name.toLowerCase().includes(q) ||
        e.kind.toLowerCase().includes(q) ||
        e.path.toLowerCase().includes(q) ||
        (e.version ?? '').toLowerCase().includes(q)
    );
  }, [envs, query]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 pt-20 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-[92%] max-w-xl overflow-hidden rounded-xl shadow-2xl"
        style={{
          backgroundColor: palette.surface,
          border: `1px solid ${hexWithAlpha(palette.border, 0.7)}`,
          color: palette.text,
          fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
        }}
      >
        <div
          className="flex items-center gap-2.5 px-3.5 py-2.5"
          style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.45)}` }}
        >
          <Search className="h-4 w-4 shrink-0 opacity-60" style={{ color: palette.muted }} />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
            }}
            placeholder="Select Python interpreter (Conda, .venv, system)..."
            className="min-w-0 flex-1 bg-transparent text-xs outline-none"
            style={{ color: palette.text }}
          />
          <button
            type="button"
            onClick={() => void scan()}
            disabled={loading}
            data-tooltip="Rescan Conda & venv environments"
            className="cursor-pointer rounded p-1 opacity-75 hover:opacity-100"
            style={{ color: palette.muted }}
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded p-1 opacity-75 hover:opacity-100"
            style={{ color: palette.muted }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="mf-no-scrollbar max-h-80 overflow-y-auto p-1.5">
          {loading && envs.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-8 text-xs" style={{ color: palette.muted }}>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Scanning Anaconda, Miniconda, .venv, and system Python…</span>
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-8 text-center text-xs" style={{ color: palette.muted }}>
              No matching Python environments found.
            </div>
          ) : (
            filtered.map((env) => {
              const selected = activeEnv?.path.toLowerCase() === env.path.toLowerCase();
              const color = KIND_COLOR[env.kind];
              return (
                <button
                  key={`${env.id}:${env.path}`}
                  type="button"
                  onClick={() => {
                    onSelectEnv(env);
                    onClose();
                  }}
                  className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-left transition-colors hover:bg-[var(--mf-hover)]"
                  style={{
                    backgroundColor: selected ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                  }}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Terminal className="h-3.5 w-3.5 shrink-0" style={{ color }} />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-xs font-semibold" style={{ color: palette.text }}>
                          {env.name}
                        </span>
                        <span
                          className="rounded px-1.5 py-0.5 font-mono text-[9.5px] font-medium uppercase"
                          style={{
                            backgroundColor: hexWithAlpha(color, 0.14),
                            color,
                          }}
                        >
                          {env.kind}
                        </span>
                        {env.version && (
                          <span className="font-mono text-[10px]" style={{ color: palette.muted }}>
                            {env.version}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[10px] opacity-70" style={{ color: palette.muted }}>
                        {env.path}
                      </div>
                    </div>
                  </div>
                  {selected && <Check className="h-4 w-4 shrink-0" style={{ color: palette.accent }} />}
                </button>
              );
            })
          )}
        </div>

        <div
          className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 text-[10.5px]"
          style={{
            borderTop: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
            color: palette.muted,
          }}
        >
          <span>{envs.length} environment{envs.length === 1 ? '' : 's'} detected</span>
          <div className="flex items-center gap-1.5">
            {onRunTerminalCommand && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onRunTerminalCommand('python -m venv .venv');
                    onClose();
                  }}
                  className="cursor-pointer rounded px-2 py-0.5 font-medium hover:bg-[var(--mf-hover)]"
                  style={{ color: palette.text }}
                >
                  + Create .venv
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onRunTerminalCommand('pip install -r requirements.txt');
                    onClose();
                  }}
                  className="cursor-pointer rounded px-2 py-0.5 font-medium hover:bg-[var(--mf-hover)]"
                  style={{ color: palette.text }}
                >
                  Install requirements.txt
                </button>
              </>
            )}
            {activeEnv && (
              <button
                type="button"
                onClick={() => {
                  onSelectEnv(null);
                  onClose();
                }}
                className="cursor-pointer rounded px-2 py-0.5 hover:bg-[var(--mf-hover)]"
                style={{ color: palette.accent }}
              >
                Reset
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
