import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, Bell, Check, Copy, Trash2 } from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';

export interface AppErrorEntry {
  id: string;
  timestamp: string;
  kind: 'runtime' | 'promise' | 'render';
  message: string;
  file?: string;
  line?: number;
  column?: number;
  symbol?: string;
  stack?: string;
}

const errorListeners = new Set<(entries: AppErrorEntry[]) => void>();
let errorStore: AppErrorEntry[] = [];

function extractSymbolFromMessage(msg: string): string | undefined {
  const m =
    msg.match(/(?:ReferenceError:\s*)?([A-Za-z_$][A-Za-z0-9_$]*)\s+is not defined/i) ??
    msg.match(/Cannot read propert(?:y|ies) of (?:undefined|null) \(reading ['"]([^'"]+)['"]\)/i) ??
    msg.match(/([A-Za-z_$][A-Za-z0-9_$]*)\s+is not a function/i);
  return m?.[1];
}

function parseLocationFromStack(stack?: string): { file?: string; line?: number; column?: number } {
  if (!stack) return {};
  const match = stack.match(/(?:at\s+.*?\()?(https?:\/\/[^\s)]+|[^\s():]+\.[a-z]+):(\d+):(\d+)\)?/i);
  if (!match) return {};
  const rawFile = match[1].replace(/^https?:\/\/[^/]+\//, '');
  return {
    file: rawFile,
    line: Number(match[2]),
    column: Number(match[3]),
  };
}

export function reportAppError(entry: Omit<AppErrorEntry, 'id' | 'timestamp'>): void {
  const next: AppErrorEntry = {
    id: `err_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toLocaleTimeString(),
    symbol: entry.symbol ?? extractSymbolFromMessage(entry.message),
    ...entry,
  };
  errorStore = [next, ...errorStore].slice(0, 40);
  errorListeners.forEach((fn) => fn(errorStore));
}

export function clearAppErrors(): void {
  errorStore = [];
  errorListeners.forEach((fn) => fn(errorStore));
}

let globalHandlersInstalled = false;
export function installGlobalErrorHandlers(): void {
  if (globalHandlersInstalled || typeof window === 'undefined') return;
  globalHandlersInstalled = true;

  window.addEventListener('error', (ev) => {
    const err = ev.error as Error | undefined;
    const msg = ev.message || err?.message || 'Unexpected runtime error';
    const file = ev.filename ? ev.filename.replace(/^https?:\/\/[^/]+\//, '') : undefined;
    reportAppError({
      kind: 'runtime',
      message: msg,
      file: file || parseLocationFromStack(err?.stack).file,
      line: ev.lineno || parseLocationFromStack(err?.stack).line,
      column: ev.colno || parseLocationFromStack(err?.stack).column,
      stack: err?.stack,
    });
  });

  window.addEventListener('unhandledrejection', (ev) => {
    const reason = ev.reason;
    const err = reason instanceof Error ? reason : null;
    const msg = err?.message || (typeof reason === 'string' ? reason : JSON.stringify(reason));
    const loc = parseLocationFromStack(err?.stack);
    reportAppError({
      kind: 'promise',
      message: msg || 'Unhandled promise rejection',
      ...loc,
      stack: err?.stack,
    });
  });
}

interface GlobalErrorBellProps {
  palette: ThemePalette;
}

export const GlobalErrorBell: React.FC<GlobalErrorBellProps> = ({ palette }) => {
  const [errors, setErrors] = useState<AppErrorEntry[]>(errorStore);
  const [open, setOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 44, left: 0 });
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const widthPx = 384;

  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      const anchor = wrapRef.current;
      if (!anchor) return;
      const rect = anchor.getBoundingClientRect();
      const actualW = Math.min(widthPx, window.innerWidth - 20);
      const left = Math.max(10, Math.min(rect.right - actualW, window.innerWidth - actualW - 10));
      setCoords({ top: Math.min(rect.bottom + 6, window.innerHeight - 160), left });
    };
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [open]);

  useEffect(() => {
    installGlobalErrorHandlers();
    errorListeners.add(setErrors);
    return () => {
      errorListeners.delete(setErrors);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      const t = e.target as Node;
      if (wrapRef.current?.contains(t) || panelRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onOutside, true);
    window.addEventListener('keydown', onEsc, true);
    return () => {
      window.removeEventListener('mousedown', onOutside, true);
      window.removeEventListener('keydown', onEsc, true);
    };
  }, [open]);

  const copyEntry = (err: AppErrorEntry) => {
    const loc = err.file ? `${err.file}${err.line ? `:${err.line}` : ''}${err.column ? `:${err.column}` : ''}` : 'unknown';
    const text = [
      `[${err.timestamp}] ${err.kind.toUpperCase()} ERROR`,
      `Message: ${err.message}`,
      err.symbol ? `Symbol: ${err.symbol}` : '',
      `Location: ${loc}`,
      err.stack ? `\nStack:\n${err.stack}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    void navigator.clipboard?.writeText(text);
    setCopiedId(err.id);
    window.setTimeout(() => setCopiedId(null), 1400);
  };

  const count = errors.length;

  return (
    <div ref={wrapRef} className="relative" data-no-drag="true">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        data-tooltip={count > 0 ? `${count} app notification${count === 1 ? '' : 's'}` : 'No errors'}
        className="relative flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition-all hover:opacity-100"
        style={{
          backgroundColor: open ? hexWithAlpha(palette.bg, 0.78) : 'transparent',
          color: count > 0 ? '#FB7185' : hexWithAlpha(palette.muted, 0.78),
        }}
      >
        <Bell className="h-3.5 w-3.5" />
        {count > 0 && (
          <span
            className="absolute -top-0.5 -right-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full px-1 font-mono text-[8.5px] font-bold text-white"
            style={{ backgroundColor: '#E11D48' }}
          >
            {count > 9 ? '9+' : count}
          </span>
        )}
      </button>

      {open &&
        createPortal(
          <div
            ref={panelRef}
            data-no-drag="true"
            data-dropdown="true"
            onMouseDown={(e) => e.stopPropagation()}
            className="mf-tooltip-pop fixed z-[999] max-w-[calc(100vw-20px)] overflow-hidden rounded-xl shadow-2xl"
            style={{
              top: coords.top,
              left: coords.left,
              width: widthPx,
              backgroundColor: palette.surface,
              border: `1px solid ${hexWithAlpha(palette.border, 0.7)}`,
              fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
            }}
          >
          <div
            className="flex items-center justify-between px-3.5 py-2.5"
            style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.4)}` }}
          >
            <span className="text-xs font-semibold" style={{ color: palette.text }}>
              Notifications {count > 0 ? `(${count})` : ''}
            </span>
            {count > 0 && (
              <button
                type="button"
                onClick={clearAppErrors}
                className="flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 text-[10.5px] opacity-75 hover:opacity-100"
                style={{ color: palette.muted }}
              >
                <Trash2 className="h-3 w-3" />
                <span>Clear</span>
              </button>
            )}
          </div>

          <div className="mf-no-scrollbar max-h-80 overflow-y-auto p-1.5">
            {count === 0 ? (
              <div className="px-3 py-6 text-center text-xs" style={{ color: palette.muted }}>
                Everything is running cleanly — no errors reported.
              </div>
            ) : (
              errors.map((err) => (
                <div
                  key={err.id}
                  className="mb-1.5 space-y-1.5 rounded-lg p-2.5 text-xs"
                  style={{
                    backgroundColor: hexWithAlpha(palette.bg, 0.65),
                    border: `1px solid ${hexWithAlpha('#F43F5E', 0.25)}`,
                  }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-start gap-1.5">
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                      <div className="min-w-0">
                        <div className="break-words font-medium leading-snug" style={{ color: palette.text }}>
                          {err.message}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[10px]" style={{ color: palette.muted }}>
                          {err.file && (
                            <span style={{ color: palette.accent }}>
                              {err.file}
                              {err.line ? `:${err.line}` : ''}
                              {err.column ? `:${err.column}` : ''}
                            </span>
                          )}
                          {err.symbol && <span>var: {err.symbol}</span>}
                          <span className="opacity-65">{err.timestamp}</span>
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyEntry(err)}
                      data-tooltip="Copy error details"
                      className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded opacity-75 hover:bg-white/5 hover:opacity-100"
                      style={{ color: copiedId === err.id ? '#34D399' : palette.muted }}
                    >
                      {copiedId === err.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

interface AppErrorBoundaryState {
  hasError: boolean;
  lastError: string | null;
}

export class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  AppErrorBoundaryState
> {
  state: AppErrorBoundaryState = { hasError: false, lastError: null };

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return { hasError: true, lastError: error.message };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    const loc = parseLocationFromStack(error.stack || info.componentStack || undefined);
    reportAppError({
      kind: 'render',
      message: error.message || 'UI render error',
      ...loc,
      stack: `${error.stack ?? ''}\n${info.componentStack ?? ''}`.trim(),
    });
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-screen flex-col items-center justify-center gap-3 bg-[#0d1117] p-6 text-center text-slate-200">
          <AlertCircle className="h-7 w-7 text-rose-400" />
          <div className="text-sm font-semibold">Recovered from a render error</div>
          <div className="max-w-md font-mono text-xs text-slate-400">{this.state.lastError}</div>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, lastError: null })}
            className="cursor-pointer rounded-lg bg-rose-500 px-4 py-1.5 text-xs font-semibold text-white"
          >
            Continue
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
