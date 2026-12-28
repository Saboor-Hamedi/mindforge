import React, { useMemo, useState } from 'react';
import {
  Bug,
  Play,
  StepForward,
  StepBack,
  ArrowDownToLine,
  ArrowUpFromLine,
  RotateCcw,
  Square,
  X,
  Plus,
  Trash2,
  ChevronDown,
  ChevronRight,
  AlertCircle,
} from 'lucide-react';
import { ThemePalette } from '../types';
import { hexWithAlpha } from '../data/themes';
import {
  PythonDebugTrace,
  evaluateDebugWatch,
} from '../utils/pythonEngine';

interface PythonDebugPaneProps {
  fileName: string;
  trace: PythonDebugTrace | null;
  stepIndex: number;
  breakpoints: number[];
  palette: ThemePalette;
  fontFamily: string;
  onContinue: () => void;
  onStepOver: () => void;
  onStepInto: () => void;
  onStepOut: () => void;
  onStepBack: () => void;
  onRestart: () => void;
  onStop: () => void;
  onJumpToLine: (line1Based: number) => void;
  onToggleBreakpoint: (line1Based: number) => void;
  onClearBreakpoints: () => void;
}

export const PythonDebugPane: React.FC<PythonDebugPaneProps> = ({
  fileName,
  trace,
  stepIndex,
  breakpoints,
  palette,
  fontFamily,
  onContinue,
  onStepOver,
  onStepInto,
  onStepOut,
  onStepBack,
  onRestart,
  onStop,
  onJumpToLine,
  onToggleBreakpoint,
  onClearBreakpoints,
}) => {
  const [watches, setWatches] = useState<string[]>([]);
  const [watchDraft, setWatchDraft] = useState('');
  const [openSections, setOpenSections] = useState({
    variables: true,
    watch: true,
    stack: true,
    breakpoints: true,
    console: true,
  });

  const toggleSection = (key: keyof typeof openSections) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const totalSteps = trace?.steps.length ?? 0;
  const clampedIdx = totalSteps > 0 ? Math.max(0, Math.min(stepIndex, totalSteps - 1)) : 0;
  const currentStep = totalSteps > 0 ? trace!.steps[clampedIdx] : null;
  const atEnd = totalSteps === 0 || clampedIdx >= totalSteps - 1;
  const atStart = clampedIdx <= 0;

  const evaluatedWatches = useMemo(() => {
    const rawLocals = currentStep?.rawLocals ?? {};
    return watches.map((expr) => ({
      expr,
      ...evaluateDebugWatch(expr, rawLocals),
    }));
  }, [watches, currentStep]);

  const addWatch = () => {
    const cleaned = watchDraft.trim();
    if (!cleaned) return;
    if (!watches.includes(cleaned)) {
      setWatches((prev) => [...prev, cleaned]);
    }
    setWatchDraft('');
  };

  const borderCol = hexWithAlpha(palette.border, 0.45);
  const monoFont = `"${fontFamily}", monospace`;

  return (
    <aside
      className="shrink-0 h-full flex flex-col overflow-hidden select-none"
      style={{
        width: '304px',
        backgroundColor: palette.sidebarBg,
        color: palette.text,
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
    >
      {/* Header */}
      <div
        className="h-9 px-3 border-b flex items-center justify-between gap-2 shrink-0"
        style={{ borderColor: borderCol }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <Bug className="w-3.5 h-3.5 shrink-0 text-amber-400" />
          <span className="text-[12px] font-medium truncate">Debug · {fileName}</span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {totalSteps > 0 && (
            <span
              className="text-[10.5px] font-mono tabular-nums"
              style={{ color: palette.muted }}
            >
              {clampedIdx + 1}/{totalSteps}
            </span>
          )}
          <button
            type="button"
            onClick={onStop}
            className="cursor-pointer p-1 rounded opacity-70 hover:opacity-100 transition-opacity"
            style={{ color: palette.muted }}
            title="Close Debugger"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Step Transport Bar */}
      <div
        className="px-2 py-1.5 border-b flex items-center justify-between gap-1 shrink-0"
        style={{
          borderColor: borderCol,
          backgroundColor: palette.bg,
        }}
      >
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={onContinue}
            disabled={atEnd}
            title="Continue to next breakpoint (F5)"
            className="cursor-pointer p-1.5 rounded hover:bg-[var(--mf-hover)] disabled:cursor-default disabled:opacity-35 transition-colors text-emerald-400"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
          </button>
          <button
            type="button"
            onClick={onStepOver}
            disabled={atEnd}
            title="Step Over (F10)"
            className="cursor-pointer p-1.5 rounded hover:bg-[var(--mf-hover)] disabled:cursor-default disabled:opacity-35 transition-colors"
          >
            <StepForward className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onStepInto}
            disabled={atEnd}
            title="Step Into (F11)"
            className="cursor-pointer p-1.5 rounded hover:bg-[var(--mf-hover)] disabled:cursor-default disabled:opacity-35 transition-colors"
          >
            <ArrowDownToLine className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onStepOut}
            disabled={atEnd}
            title="Step Out (Shift+F11)"
            className="cursor-pointer p-1.5 rounded hover:bg-[var(--mf-hover)] disabled:cursor-default disabled:opacity-35 transition-colors"
          >
            <ArrowUpFromLine className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onStepBack}
            disabled={atStart}
            title="Step Back"
            className="cursor-pointer p-1.5 rounded hover:bg-[var(--mf-hover)] disabled:cursor-default disabled:opacity-35 transition-colors"
          >
            <StepBack className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={onRestart}
            title="Restart Debug Session"
            className="cursor-pointer p-1.5 rounded hover:bg-[var(--mf-hover)] transition-colors"
            style={{ color: palette.muted }}
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onStop}
            title="Stop Debugging"
            className="cursor-pointer p-1.5 rounded hover:bg-[var(--mf-hover)] transition-colors text-rose-400"
          >
            <Square className="w-3 h-3 fill-current" />
          </button>
        </div>
      </div>

      {/* Paused Status Strip */}
      {currentStep && (
        <div
          className="px-3 py-1.5 border-b flex items-center justify-between text-[11px] shrink-0"
          style={{ borderColor: borderCol }}
        >
          <span className="truncate" style={{ color: palette.muted, fontFamily: monoFont }}>
            {atEnd ? 'Completed' : 'Paused'} in <span style={{ color: palette.text }}>{currentStep.funcName}</span>
          </span>
          <button
            type="button"
            onClick={() => onJumpToLine(currentStep.line)}
            className="cursor-pointer font-mono tabular-nums text-[10.5px] shrink-0 hover:underline text-amber-400"
          >
            Ln {currentStep.line}
          </button>
        </div>
      )}

      {/* Error Banner */}
      {trace?.error && (
        <button
          type="button"
          onClick={() => onJumpToLine(trace.error!.line)}
          className="w-full cursor-pointer text-left px-3 py-2 border-b flex items-start gap-2 text-[11px] shrink-0"
          style={{
            borderColor: borderCol,
            backgroundColor: 'rgba(244, 63, 94, 0.12)',
            color: palette.isLight ? '#be123c' : '#fda4af',
          }}
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-rose-400" />
          <div className="min-w-0">
            <div className="font-medium font-mono">
              {trace.error.kind} · Ln {trace.error.line}
            </div>
            <div className="truncate opacity-85">{trace.error.message}</div>
          </div>
        </button>
      )}

      {/* Scrollable Inspector Sections */}
      <div className="flex-1 overflow-y-auto mf-no-scrollbar">
        {/* Variables */}
        <div className="border-b" style={{ borderColor: hexWithAlpha(palette.border, 0.35) }}>
          <button
            type="button"
            onClick={() => toggleSection('variables')}
            className="w-full cursor-pointer px-3 py-1.5 flex items-center justify-between text-[10.5px] font-medium tracking-wide uppercase"
            style={{ color: palette.muted }}
          >
            <span className="flex items-center gap-1">
              {openSections.variables ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
              Variables
            </span>
            <span className="font-mono tabular-nums text-[10px]">{currentStep?.locals.length ?? 0}</span>
          </button>
          {openSections.variables && (
            <div className="px-3 pb-2.5 space-y-1 text-[11.5px]" style={{ fontFamily: monoFont }}>
              {!currentStep || currentStep.locals.length === 0 ? (
                <div className="text-[11px] font-sans py-1" style={{ color: palette.muted }}>
                  No local variables in scope yet.
                </div>
              ) : (
                currentStep.locals.map((v) => (
                  <div
                    key={v.name}
                    className="flex items-baseline justify-between gap-2 py-0.5 px-1.5 rounded"
                    style={{
                      backgroundColor: v.changed ? 'rgba(245, 158, 11, 0.12)' : 'transparent',
                    }}
                  >
                    <div className="min-w-0 flex items-baseline gap-1.5 truncate">
                      <span style={{ color: palette.accent }}>{v.name}</span>
                      <span className="opacity-40">=</span>
                      <span
                        className="truncate"
                        style={{ color: v.changed ? '#f59e0b' : palette.text }}
                        title={v.value}
                      >
                        {v.value}
                      </span>
                    </div>
                    <span
                      className="text-[10px] shrink-0 opacity-65"
                      style={{ color: palette.muted }}
                    >
                      {v.type}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* Watch Expressions */}
        <div className="border-b" style={{ borderColor: hexWithAlpha(palette.border, 0.35) }}>
          <button
            type="button"
            onClick={() => toggleSection('watch')}
            className="w-full cursor-pointer px-3 py-1.5 flex items-center justify-between text-[10.5px] font-medium tracking-wide uppercase"
            style={{ color: palette.muted }}
          >
            <span className="flex items-center gap-1">
              {openSections.watch ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
              Watch
            </span>
            <span className="font-mono tabular-nums text-[10px]">{watches.length}</span>
          </button>
          {openSections.watch && (
            <div className="px-3 pb-2.5 space-y-1.5">
              <div className="flex items-center gap-1">
                <input
                  type="text"
                  value={watchDraft}
                  onChange={(e) => setWatchDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') addWatch();
                  }}
                  placeholder="Expression (e.g. len(items))"
                  className="flex-1 min-w-0 px-2 py-1 text-[11px] rounded border outline-none"
                  style={{
                    fontFamily: monoFont,
                    backgroundColor: palette.bg,
                    borderColor: borderCol,
                    color: palette.text,
                  }}
                />
                <button
                  type="button"
                  onClick={addWatch}
                  className="cursor-pointer p-1 rounded border transition-colors"
                  style={{ borderColor: borderCol, color: palette.muted }}
                  title="Add Watch Expression"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>
              {evaluatedWatches.map((w) => (
                <div
                  key={w.expr}
                  className="group flex items-baseline justify-between gap-2 py-0.5 px-1.5 rounded text-[11px]"
                  style={{ fontFamily: monoFont }}
                >
                  <div className="min-w-0 truncate">
                    <span style={{ color: palette.muted }}>{w.expr}</span>
                    <span className="mx-1 opacity-40">:</span>
                    {w.error ? (
                      <span className="text-rose-400" title={w.error}>
                        unavailable
                      </span>
                    ) : (
                      <span title={w.value}>{w.value}</span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setWatches((prev) => prev.filter((item) => item !== w.expr))}
                    className="cursor-pointer opacity-0 group-hover:opacity-75 hover:!opacity-100 shrink-0"
                    style={{ color: palette.muted }}
                    title="Remove watch"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Call Stack */}
        <div className="border-b" style={{ borderColor: hexWithAlpha(palette.border, 0.35) }}>
          <button
            type="button"
            onClick={() => toggleSection('stack')}
            className="w-full cursor-pointer px-3 py-1.5 flex items-center justify-between text-[10.5px] font-medium tracking-wide uppercase"
            style={{ color: palette.muted }}
          >
            <span className="flex items-center gap-1">
              {openSections.stack ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
              Call Stack
            </span>
            <span className="font-mono tabular-nums text-[10px]">
              {currentStep?.callStack.length ?? 0}
            </span>
          </button>
          {openSections.stack && (
            <div className="px-3 pb-2.5 space-y-0.5 text-[11.5px]" style={{ fontFamily: monoFont }}>
              {!currentStep || currentStep.callStack.length === 0 ? (
                <div className="text-[11px] font-sans py-1" style={{ color: palette.muted }}>
                  No active stack frames.
                </div>
              ) : (
                currentStep.callStack.map((frame, i) => (
                  <button
                    key={`${frame.name}-${i}`}
                    type="button"
                    onClick={() => onJumpToLine(frame.line)}
                    className="w-full cursor-pointer flex items-center justify-between px-1.5 py-1 rounded text-left transition-colors"
                    style={{
                      backgroundColor: i === 0 ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                    }}
                  >
                    <span className="truncate">{frame.name}</span>
                    <span
                      className="text-[10.5px] tabular-nums shrink-0"
                      style={{ color: palette.muted }}
                    >
                      :{frame.line}
                    </span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        {/* Breakpoints */}
        <div className="border-b" style={{ borderColor: hexWithAlpha(palette.border, 0.35) }}>
          <div className="px-3 py-1.5 flex items-center justify-between">
            <button
              type="button"
              onClick={() => toggleSection('breakpoints')}
              className="cursor-pointer flex items-center gap-1 text-[10.5px] font-medium tracking-wide uppercase"
              style={{ color: palette.muted }}
            >
              {openSections.breakpoints ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
              Breakpoints
              <span className="ml-1 font-mono tabular-nums text-[10px]">{breakpoints.length}</span>
            </button>
            {breakpoints.length > 0 && (
              <button
                type="button"
                onClick={onClearBreakpoints}
                className="cursor-pointer text-[10.5px] hover:underline"
                style={{ color: palette.muted }}
              >
                Clear
              </button>
            )}
          </div>
          {openSections.breakpoints && (
            <div className="px-3 pb-2.5 space-y-0.5 text-[11.5px]" style={{ fontFamily: monoFont }}>
              {breakpoints.length === 0 ? (
                <div className="text-[11px] font-sans py-1" style={{ color: palette.muted }}>
                  Click the editor gutter beside any line number to toggle a breakpoint.
                </div>
              ) : (
                breakpoints.map((ln) => (
                  <div
                    key={ln}
                    className="group flex items-center justify-between px-1.5 py-1 rounded"
                  >
                    <button
                      type="button"
                      onClick={() => onJumpToLine(ln)}
                      className="cursor-pointer flex items-center gap-2 min-w-0 text-left flex-1"
                    >
                      <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
                      <span className="truncate">{fileName}</span>
                      <span className="tabular-nums text-[10.5px]" style={{ color: palette.muted }}>
                        Ln {ln}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleBreakpoint(ln)}
                      className="cursor-pointer opacity-0 group-hover:opacity-75 hover:!opacity-100"
                      style={{ color: palette.muted }}
                      title="Remove breakpoint"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* Step-synced Console Output */}
        <div>
          <button
            type="button"
            onClick={() => toggleSection('console')}
            className="w-full cursor-pointer px-3 py-1.5 flex items-center justify-between text-[10.5px] font-medium tracking-wide uppercase"
            style={{ color: palette.muted }}
          >
            <span className="flex items-center gap-1">
              {openSections.console ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
              Debug Console
            </span>
          </button>
          {openSections.console && (
            <pre
              className="mx-3 mb-3 p-2 rounded border text-[11px] leading-relaxed whitespace-pre-wrap break-words max-h-44 overflow-y-auto mf-no-scrollbar"
              style={{
                fontFamily: monoFont,
                backgroundColor: palette.bg,
                borderColor: borderCol,
                color: currentStep?.stdout ? palette.text : palette.muted,
              }}
            >
              {currentStep?.stdout
                ? currentStep.stdout.replace(/\n$/, '')
                : '(no stdout yet at this step)'}
            </pre>
          )}
        </div>
      </div>
    </aside>
  );
};
