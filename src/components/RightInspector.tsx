/**
 * @file src/components/RightInspector.tsx
 * @description Ultra-lightweight, memoized right companion inspector shell hosting:
 *  - `SplitFileViewer` (comment wikilink side-by-side preview)
 *  - `InspectorPreviewTab` (Markdown, `init.lua`, wikilink previews)
 *  - `InspectorLinksTab` / `InspectorOutlineTab` (backlinks, outgoing links, symbols)
 *  - Engineering Mentor Agent (`AgentSessionHeader` + `AgentMessageList` + `AgentComposer`
 *    powered by `useAgentChatController`)
 *
 * Kept strictly modular and memoized so typing or moving the cursor in the editor never
 * freezes or re-renders the Agent transcript.
 */
import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Bot, Eye, Link2, ListTree, RotateCcw, Square, X } from 'lucide-react';
import {
  AiMessage,
  AppDataIndexSnapshot,
  CustomKeymap,
  FileWithPath,
  LuaDiagnostic,
  RightPaneTab,
  SqlDialect,
  ThemePalette,
} from '../types';
import { hexWithAlpha } from '../data/themes';
import { MarkdownRenderer } from '../utils/markdown';
import { extractFileSymbols, extractFileWikilinks, findWorkspaceBacklinks } from '../utils/workspace';
import { filterVisibleFiles, filterWorkspaceUserFiles, isPathExcluded } from '../utils/excludeFilter';
import { AgentComposer } from '../features/agent/AgentComposer';
import { AgentFollowUpBar } from '../features/agent/AgentFollowUpBar';
import { AgentMessageList } from '../features/agent/AgentMessageList';
import { AgentSessionHeader } from '../features/agent/AgentSessionHeader';
import { AgentToolActivity } from '../features/agent/AgentToolActivity';
import type { SuggestEditPayload, SuggestionCardHandlers } from '../features/agent/AgentSuggestionCard';
import {
  applySuggestionToContent,
  findSuggestionTargetFile,
  line1ToCharOffset,
} from '../features/agent/applySuggestion';
import {
  getCheckpointsSnapshot,
  getSuggestionCheckpoint,
  recordSuggestionCheckpoint,
  removeSuggestionCheckpoint,
  type SuggestionDiagnosticDelta,
} from '../features/agent/suggestionCheckpointStore';
import { verifySuggestionPatch } from '../features/agent/verifySuggestionPatch';
import { SuggestionDiffModal } from '../features/agent/SuggestionDiffModal';
import { extractInlineToolCalls } from '../features/agent/inlineToolCalls';
import { useAgentChatController } from '../features/agent/useAgentChatController';
import { SplitFileViewer } from '../features/inspector/SplitFileViewer';
import { InspectorPreviewTab } from '../features/inspector/InspectorPreviewTab';
import { InspectorLinksTab, InspectorOutlineTab } from '../features/inspector/InspectorLinksAndOutline';

interface RightInspectorProps {
  open: boolean;
  activeTab: RightPaneTab;
  splitFile: FileWithPath | null;
  onClearSplit: () => void;
  onSelectTab: (tab: RightPaneTab) => void;
  onClose: () => void;
  activeFile: FileWithPath | null;
  activeCursorLine?: number;
  files: FileWithPath[];
  excludePatterns: string[];
  hiddenNodeCount?: number;
  sqlDialect: SqlDialect;
  appDataIndex?: AppDataIndexSnapshot | null;
  palette: ThemePalette;
  fontFamily: string;
  fontSize: number;
  customKeymaps: CustomKeymap[];
  luaDiagnostics: LuaDiagnostic[];
  aiMessages: AiMessage[];
  onAiMessagesChange: (messages: AiMessage[]) => void;
  onOpenWikilink: (target: string) => void;
  onOpenFileById: (id: string, jumpOffset?: number) => void;
  onApplyFileContent?: (fileId: string, nextContent: string) => void;
  onJumpToOffset: (charOffset: number) => void;
  onToggleCheckbox: (lineIndex: number) => void;
  onApplyLuaConfig: () => void;
  onOpenExcludeSettings?: () => void;
  onOpenAgentSettings?: () => void;
  externalPromptRequest?: { id: number; prompt: string } | null;
  onConsumeExternalPrompt?: () => void;
}

/** Splits streaming text at the last blank-line break outside code fences so settled blocks stay memoized while the active tail still renders live Markdown. */
function splitStreamingMarkdown(text: string): { settled: string; live: string } {
  const cleaned = text.includes('<') ? extractInlineToolCalls(text).visibleText : text;
  const len = cleaned.length;
  if (len === 0) return { settled: '', live: '' };
  let inFence = false;
  let lastSafeBreak = -1;
  let i = 0;
  while (i < len) {
    const lineEnd = cleaned.indexOf('\n', i);
    const end = lineEnd === -1 ? len : lineEnd;
    const line = cleaned.slice(i, end);
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
    } else if (!inFence && line.trim() === '' && i > 0) {
      lastSafeBreak = end + (lineEnd === -1 ? 0 : 1);
    }
    if (lineEnd === -1) break;
    i = lineEnd + 1;
  }
  if (lastSafeBreak <= 0 || lastSafeBreak >= len) {
    return { settled: '', live: cleaned };
  }
  return { settled: cleaned.slice(0, lastSafeBreak), live: cleaned.slice(lastSafeBreak) };
}

export const RightInspector: React.FC<RightInspectorProps> = React.memo(({
  open,
  activeTab,
  splitFile,
  onClearSplit,
  onSelectTab,
  onClose,
  activeFile,
  activeCursorLine = 1,
  files,
  excludePatterns,
  hiddenNodeCount: _hiddenNodeCount = 0,
  sqlDialect,
  appDataIndex = null,
  palette,
  fontFamily,
  fontSize,
  customKeymaps,
  luaDiagnostics,
  aiMessages,
  onAiMessagesChange,
  onOpenWikilink,
  onOpenFileById,
  onApplyFileContent,
  onJumpToOffset,
  onToggleCheckbox,
  onApplyLuaConfig,
  onOpenExcludeSettings,
  onOpenAgentSettings,
  externalPromptRequest = null,
  onConsumeExternalPrompt,
}) => {
  const deferredFiles = useDeferredValue(files);
  const deferredActiveCursorLine = useDeferredValue(activeCursorLine);
  const [appliedSuggestionKeys, setAppliedSuggestionKeys] = useState<Set<string>>(
    () => new Set(getCheckpointsSnapshot().keys())
  );
  const [diagnosticDeltas, setDiagnosticDeltas] = useState<Map<string, SuggestionDiagnosticDelta>>(() => {
    const map = new Map<string, SuggestionDiagnosticDelta>();
    for (const [k, cp] of getCheckpointsSnapshot()) {
      if (cp.diagDelta) map.set(k, cp.diagDelta);
    }
    return map;
  });
  const [diffPreview, setDiffPreview] = useState<{
    key: string;
    suggestion: SuggestEditPayload;
    fileId: string;
    filePath: string;
    currentContent: string;
    proposedContent: string;
    startLine?: number;
  } | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const scrollRafRef = useRef<number | null>(null);
  const savedAgentScrollTopRef = useRef<number>(0);
  const pinnedToBottomRef = useRef<boolean>(true);
  const wasAgentVisibleRef = useRef<boolean>(false);
  const hasEverOpenedRef = useRef<boolean>(open);
  if (open) hasEverOpenedRef.current = true;

  const accessibleFiles = useMemo(
    () => filterVisibleFiles(filterWorkspaceUserFiles(deferredFiles), excludePatterns),
    [deferredFiles, excludePatterns]
  );
  const activeFileAccessible = useMemo(
    () => (activeFile && !isPathExcluded(activeFile.path, excludePatterns) ? activeFile : null),
    [activeFile, excludePatterns]
  );

  // Skip heavy backlink / wikilink / outline scans when the Agent tab is active so typing stays instant.
  const backlinks = useMemo(
    () => (activeTab === 'ai' || !activeFile ? [] : findWorkspaceBacklinks(activeFile, accessibleFiles, true)),
    [activeTab, activeFile, accessibleFiles]
  );
  const outgoing = useMemo(() => {
    if (activeTab === 'ai' || !activeFile) return [];
    const seen = new Set<string>();
    return extractFileWikilinks(activeFile.content, activeFile.language, true).filter((w) => {
      const k = w.target.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }, [activeTab, activeFile]);
  const outline = useMemo(
    () => (activeTab === 'outline' && activeFile ? extractFileSymbols(activeFile.content, activeFile.language) : []),
    [activeTab, activeFile]
  );

  const agent = useAgentChatController({
    open, activeTab, accessibleFiles, activeFileAccessible, activeCursorLine: deferredActiveCursorLine,
    excludePatterns, sqlDialect, appDataIndex, aiMessages, onAiMessagesChange,
    externalPromptRequest, onConsumeExternalPrompt,
  });

  const onToggleProblems = useCallback(() => {
    agent.setIncludeProblems((prev) => !prev);
  }, [agent.setIncludeProblems]);

  const onToggleTerminal = useCallback(() => {
    agent.setIncludeTerminal((prev) => !prev);
  }, [agent.setIncludeTerminal]);

  const onToggleSelection = useCallback(() => {
    agent.setIncludeSelection((prev) => !prev);
  }, [agent.setIncludeSelection]);

  const accessibleFilesRef = useRef(accessibleFiles);
  accessibleFilesRef.current = accessibleFiles;
  const activeFileAccessibleRef = useRef(activeFileAccessible);
  activeFileAccessibleRef.current = activeFileAccessible;
  const onApplyFileContentRef = useRef(onApplyFileContent);
  onApplyFileContentRef.current = onApplyFileContent;
  const onOpenFileByIdRef = useRef(onOpenFileById);
  onOpenFileByIdRef.current = onOpenFileById;
  const sqlDialectRef = useRef(sqlDialect);
  sqlDialectRef.current = sqlDialect;

  const applySuggestionDirect = useCallback((suggestion: SuggestEditPayload, key: string) => {
    const applyFn = onApplyFileContentRef.current;
    if (!applyFn) return { ok: false, reason: 'Direct editing is unavailable in this view.' };
    const target = findSuggestionTargetFile(
      accessibleFilesRef.current,
      suggestion.file,
      activeFileAccessibleRef.current
    );
    if (!target) {
      return {
        ok: false,
        reason: suggestion.file
          ? `Could not find "${suggestion.file}" in the current workspace.`
          : 'Open a target file first to apply this patch.',
      };
    }
    const res = applySuggestionToContent(target.content, suggestion);
    if (!res.applied) return { ok: false, reason: res.reason };

    const diagDelta = verifySuggestionPatch({
      file: target,
      prevContent: target.content,
      nextContent: res.nextContent,
      allFiles: accessibleFilesRef.current,
      sqlDialect: sqlDialectRef.current,
    });

    recordSuggestionCheckpoint({
      key,
      fileId: target.id,
      filePath: target.path,
      title: suggestion.title || 'Suggested change',
      prevContent: target.content,
      nextContent: res.nextContent,
      appliedAt: Date.now(),
      diagDelta,
    });

    applyFn(target.id, res.nextContent);
    const jumpOffset =
      res.startLine && res.startLine >= 1
        ? line1ToCharOffset(res.nextContent, res.startLine)
        : undefined;
    onOpenFileByIdRef.current(target.id, jumpOffset);
    setAppliedSuggestionKeys((prev) => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });
    setDiagnosticDeltas((prev) => {
      const next = new Map(prev);
      next.set(key, diagDelta);
      return next;
    });
    return { ok: true, diagDelta };
  }, []);

  const undoSuggestionDirect = useCallback((_suggestion: SuggestEditPayload, key: string) => {
    const applyFn = onApplyFileContentRef.current;
    const cp = getSuggestionCheckpoint(key);
    if (!applyFn || !cp) return false;
    applyFn(cp.fileId, cp.prevContent);
    removeSuggestionCheckpoint(key);
    setAppliedSuggestionKeys((prev) => {
      if (!prev.has(key)) return prev;
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
    setDiagnosticDeltas((prev) => {
      if (!prev.has(key)) return prev;
      const next = new Map(prev);
      next.delete(key);
      return next;
    });
    return true;
  }, []);

  const suggestionHandlers = useMemo<SuggestionCardHandlers>(
    () => ({
      appliedKeys: appliedSuggestionKeys,
      diagnosticDeltas,
      canApply: (suggestion: SuggestEditPayload) =>
        Boolean(
          onApplyFileContentRef.current &&
            findSuggestionTargetFile(accessibleFilesRef.current, suggestion.file, activeFileAccessibleRef.current)
        ),
      onPreview: (suggestion: SuggestEditPayload, key: string) => {
        const target = findSuggestionTargetFile(
          accessibleFilesRef.current,
          suggestion.file,
          activeFileAccessibleRef.current
        );
        if (!target) return;
        const existingCp = getSuggestionCheckpoint(key);
        if (existingCp) {
          setDiffPreview({
            key,
            suggestion,
            fileId: target.id,
            filePath: target.path,
            currentContent: existingCp.prevContent,
            proposedContent: existingCp.nextContent,
            startLine: suggestion.startLine,
          });
          return;
        }
        const res = applySuggestionToContent(target.content, suggestion);
        if (res.applied) {
          setDiffPreview({
            key,
            suggestion,
            fileId: target.id,
            filePath: target.path,
            currentContent: target.content,
            proposedContent: res.nextContent,
            startLine: res.startLine,
          });
        } else {
          const jumpOffset =
            suggestion.startLine && suggestion.startLine >= 1
              ? line1ToCharOffset(target.content, suggestion.startLine)
              : undefined;
          onOpenFileByIdRef.current(target.id, jumpOffset);
        }
      },
      onApply: applySuggestionDirect,
      onUndo: undoSuggestionDirect,
    }),
    [appliedSuggestionKeys, diagnosticDeltas, applySuggestionDirect, undoSuggestionDirect]
  );

  // Preserve exact scroll position in Agent chat transcript with rAF-throttled auto-scroll.
  useEffect(() => {
    const isVisible = open && activeTab === 'ai';
    const el = chatScrollRef.current;
    if (isVisible && el) {
      if (!wasAgentVisibleRef.current) {
        el.scrollTop = pinnedToBottomRef.current ? el.scrollHeight : savedAgentScrollTopRef.current;
      } else if (pinnedToBottomRef.current && scrollRafRef.current === null) {
        scrollRafRef.current = window.requestAnimationFrame(() => {
          scrollRafRef.current = null;
          const node = chatScrollRef.current;
          if (node && pinnedToBottomRef.current) node.scrollTop = node.scrollHeight;
        });
      }
    }
    wasAgentVisibleRef.current = isVisible;
  }, [open, activeTab, aiMessages, agent.loading, agent.streamingContent]);

  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) window.cancelAnimationFrame(scrollRafRef.current);
    };
  }, []);

  const streamingChunks = useMemo(
    () => (agent.loading && agent.streamingContent ? splitStreamingMarkdown(agent.streamingContent) : null),
    [agent.loading, agent.streamingContent]
  );

  // Early return is placed AFTER every hook call to strictly obey Rules of Hooks.
  // Once opened once, keep the panel mounted in a hidden wrapper so re-opening Agent is instantaneous.
  if (!open && !hasEverOpenedRef.current) return null;

  if (open && splitFile) {
    return (
      <SplitFileViewer
        splitFile={splitFile}
        accessibleFiles={accessibleFiles}
        palette={palette}
        fontFamily={fontFamily}
        fontSize={fontSize}
        onOpenFileById={onOpenFileById}
        onOpenWikilink={onOpenWikilink}
        onClearSplit={onClearSplit}
      />
    );
  }

  const totalLinks = backlinks.length + outgoing.length;
  const tabs: Array<{ id: RightPaneTab; label: string; icon: React.ReactNode }> = [
    { id: 'preview', label: 'Preview', icon: <Eye className="h-3.5 w-3.5" /> },
    { id: 'links', label: totalLinks > 0 ? `Links (${totalLinks})` : 'Links', icon: <Link2 className="h-3.5 w-3.5" /> },
    { id: 'outline', label: 'Outline', icon: <ListTree className="h-3.5 w-3.5" /> },
    { id: 'ai', label: 'Agent', icon: <Bot className="h-3.5 w-3.5" /> },
  ];

  return (
    <aside
      data-right-inspector="true"
      aria-hidden={!open}
      className={open ? 'flex h-full w-full min-w-0 flex-col' : 'hidden'}
      style={{
        backgroundColor: palette.sidebarBg,
        borderLeft: `1px solid ${hexWithAlpha(palette.border, 0.78)}`,
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
    >
      {/* Inspector Tab Bar */}
      <div
        className="flex h-9 shrink-0 items-center justify-between px-2"
        style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.7)}` }}
      >
        <div className="mf-no-scrollbar flex h-full items-center gap-0.5 overflow-x-auto">
          {tabs.map((t) => {
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onSelectTab(t.id)}
                className="flex h-full cursor-pointer items-center gap-1.5 px-2.5 text-xs font-medium whitespace-nowrap transition-colors"
                style={{
                  color: active ? palette.text : palette.muted,
                  borderBottom: active ? `2px solid ${palette.accent}` : '2px solid transparent',
                }}
              >
                <span style={{ color: active ? palette.accent : palette.muted }}>{t.icon}</span>
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={onClose}
          data-tooltip="Close Inspector"
          data-shortcut="Ctrl+\\"
          className="cursor-pointer rounded p-1.5 opacity-75 transition-opacity hover:opacity-100"
          style={{ color: palette.muted }}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {activeTab === 'preview' && (
        <InspectorPreviewTab
          activeFile={activeFile}
          accessibleFiles={accessibleFiles}
          outgoing={outgoing}
          palette={palette}
          fontSize={fontSize}
          customKeymaps={customKeymaps}
          luaDiagnostics={luaDiagnostics}
          onOpenWikilink={onOpenWikilink}
          onToggleCheckbox={onToggleCheckbox}
          onApplyLuaConfig={onApplyLuaConfig}
        />
      )}

      {activeTab === 'links' && (
        <InspectorLinksTab
          backlinks={backlinks}
          outgoing={outgoing}
          accessibleFiles={accessibleFiles}
          palette={palette}
          onOpenFileById={onOpenFileById}
          onOpenWikilink={onOpenWikilink}
        />
      )}

      {activeTab === 'outline' && (
        <InspectorOutlineTab outline={outline} palette={palette} onJumpToOffset={onJumpToOffset} />
      )}

      {activeTab === 'ai' && (
        <div
          className="flex min-h-0 flex-1 flex-col"
          style={{ fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif" }}
        >
          <AgentSessionHeader
            palette={palette}
            sessions={agent.sessions}
            activeSessionId={agent.activeSessionId}
            activeSessionMeta={agent.activeSessionMeta}
            sessionsLoading={agent.sessionsLoading}
            sessionSearchQuery={agent.sessionSearchQuery}
            onSessionSearchChange={agent.setSessionSearchQuery}
            sessionDropdownOpen={agent.sessionDropdownOpen}
            onSetSessionDropdownOpen={agent.setSessionDropdownOpen}
            onSelectSession={(id) => void agent.handleSelectSession(id)}
            onNewSession={agent.handleNewSession}
            onTogglePinSession={(e, s) => void agent.handleTogglePinSession(e, s)}
            onDeleteSession={(e, id) => void agent.handleDeleteSession(e, id)}
            hasMessages={aiMessages.length > 0}
            accessibleFileCount={accessibleFiles.length}
            excludePatterns={excludePatterns}
            providerLabel={agent.activeProviderMeta.shortLabel}
            hasAgentKey={agent.hasAgentKey}
            onOpenExcludeSettings={onOpenExcludeSettings}
            onOpenAgentSettings={onOpenAgentSettings}
          />

          <div
            ref={chatScrollRef}
            onScroll={(e) => {
              const el = e.currentTarget;
              savedAgentScrollTopRef.current = el.scrollTop;
              pinnedToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
            }}
            className="flex-1 overflow-y-auto px-4 py-4"
          >
            {aiMessages.length === 0 ? (
              <div className="flex h-full min-h-[200px] items-center justify-center px-4">
                <p
                  className="text-center text-[14px] font-medium tracking-[-0.01em]"
                  style={{ color: hexWithAlpha(palette.muted, 0.78) }}
                >
                  What can I do for you?
                </p>
              </div>
            ) : (
              <div className="space-y-7 pb-2">
                <AgentMessageList
                  messages={aiMessages}
                  loading={agent.loading}
                  palette={palette}
                  files={accessibleFiles}
                  onOpenWikilink={onOpenWikilink}
                  onAskFollowUp={(p) => void agent.sendAiPrompt(p)}
                  suggestionHandlers={suggestionHandlers}
                  onEditAndResend={agent.handleEditAndResend}
                  onRegenerate={agent.handleRegenerateTurn}
                  onForkFrom={(idx) => void agent.handleForkFromTurn(idx)}
                />

                {agent.toolEvents.length > 0 && (
                  <AgentToolActivity
                    events={agent.toolEvents}
                    loading={agent.loading && !streamingChunks}
                    palette={palette}
                    onStop={agent.stopStreaming}
                  />
                )}

                {agent.loading && streamingChunks ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="flex items-center gap-2 font-medium" style={{ color: palette.accent }}>
                        <span
                          aria-hidden="true"
                          className="mf-thinking-dot h-1.5 w-1.5 rounded-full"
                          style={{ backgroundColor: palette.accent }}
                        />
                        <span className="mf-thinking-text">Mentor · responding</span>
                      </span>
                      <button
                        type="button"
                        onClick={agent.stopStreaming}
                        className="flex cursor-pointer items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-[10.5px] font-medium text-rose-400 hover:bg-rose-500/15"
                      >
                        <Square className="h-2.5 w-2.5 fill-current" />
                        <span>Stop</span>
                      </button>
                    </div>
                    <div className="space-y-0.5 text-[13.5px] leading-[1.7]" style={{ color: hexWithAlpha(palette.text, 0.94) }}>
                      {streamingChunks.settled && (
                        <MarkdownRenderer
                          content={streamingChunks.settled}
                          palette={palette}
                          files={accessibleFiles}
                          onOpenWikilink={onOpenWikilink}
                          onAskFollowUp={(p) => void agent.sendAiPrompt(p)}
                          suggestionHandlers={suggestionHandlers}
                          fontSize={13.5}
                        />
                      )}
                      {streamingChunks.live && (
                        <MarkdownRenderer
                          content={streamingChunks.live}
                          palette={palette}
                          files={accessibleFiles}
                          onOpenWikilink={onOpenWikilink}
                          onAskFollowUp={(p) => void agent.sendAiPrompt(p)}
                          suggestionHandlers={suggestionHandlers}
                          fontSize={13.5}
                        />
                      )}
                    </div>
                  </div>
                ) : agent.loading && agent.toolEvents.length === 0 ? (
                  <div className="space-y-2 py-1">
                    <div className="flex items-center justify-between gap-2 text-[12px]" style={{ color: palette.muted }}>
                      <div className="flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          className="mf-thinking-dot h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: palette.accent }}
                        />
                        <span className="mf-thinking-text font-medium" style={{ color: hexWithAlpha(palette.text, 0.88) }}>
                          Thinking…
                        </span>
                        <span aria-hidden="true" className="opacity-35">·</span>
                        <span className="truncate text-[11px] opacity-75">
                          {agent.contextScope === 'project' ? `${accessibleFiles.length} workspace files` : activeFileAccessible?.name ?? 'context'}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={agent.stopStreaming}
                        className="cursor-pointer rounded-[4px] px-1.5 py-0.5 text-[10.5px] font-medium text-rose-400 hover:bg-rose-500/15"
                      >
                        Stop
                      </button>
                    </div>
                    <div
                      className="mf-thinking-bar"
                      style={{
                        backgroundColor: hexWithAlpha(palette.border, 0.2),
                        color: hexWithAlpha(palette.accent, 0.78),
                      }}
                    />
                  </div>
                ) : !agent.loading && aiMessages.length > 0 && aiMessages[aiMessages.length - 1]?.role === 'assistant' ? (
                  <AgentFollowUpBar
                    palette={palette}
                    activeFileName={activeFileAccessible?.path ?? null}
                    onSelectPrompt={(p) => void agent.sendAiPrompt(p)}
                  />
                ) : null}

                {agent.error && (
                  <div
                    className="flex items-start justify-between gap-2 rounded-lg p-3 text-xs"
                    style={{
                      backgroundColor: hexWithAlpha('#F43F5E', 0.1),
                      border: `1px solid ${hexWithAlpha('#F43F5E', 0.35)}`,
                      color: '#FDA4AF',
                    }}
                  >
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                      <span className="leading-relaxed">{agent.error}</span>
                    </div>
                    {aiMessages.length > 0 && aiMessages[aiMessages.length - 1]?.role === 'user' && (
                      <button
                        type="button"
                        onClick={agent.retryLastPrompt}
                        className="flex shrink-0 cursor-pointer items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-rose-200 hover:underline"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Retry
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          <AgentComposer
            palette={palette}
            activeFileAccessible={activeFileAccessible}
            accessibleFiles={accessibleFiles}
            pinnedPaths={agent.pinnedPaths}
            onTogglePinFile={agent.togglePinFile}
            onRemovePinnedFile={agent.removePinnedFile}
            contextScope={agent.contextScope}
            onChangeContextScope={agent.setContextScope}
            includeSelection={agent.includeSelection}
            onToggleSelection={onToggleSelection}
            selectionSnapshot={agent.selectionSnapshot}
            includeProblems={agent.includeProblems}
            onToggleProblems={onToggleProblems}
            problemsReport={agent.problemsReport}
            includeTerminal={agent.includeTerminal}
            onToggleTerminal={onToggleTerminal}
            terminalSnapshot={agent.terminalSnapshot}
            agentMode={agent.agentMode}
            onChangeAgentMode={agent.setAgentMode}
            agentConfig={agent.agentConfig}
            onSelectModel={agent.switchProviderAndModel}
            onOpenAgentSettings={onOpenAgentSettings}
            onNewSession={agent.handleNewSession}
            loading={agent.loading}
            open={open}
            activeTabIsAi={activeTab === 'ai'}
            onSubmitPrompt={agent.handleComposerSubmit}
            onStopStreaming={agent.stopStreaming}
          />
          {diffPreview && (
            <SuggestionDiffModal
              suggestion={diffPreview.suggestion}
              filePath={diffPreview.filePath}
              currentContent={diffPreview.currentContent}
              proposedContent={diffPreview.proposedContent}
              isApplied={appliedSuggestionKeys.has(diffPreview.key)}
              palette={palette}
              fontFamily={fontFamily}
              onClose={() => setDiffPreview(null)}
              onOpenFile={() => {
                const jumpOffset =
                  diffPreview.startLine && diffPreview.startLine >= 1
                    ? line1ToCharOffset(diffPreview.currentContent, diffPreview.startLine)
                    : undefined;
                onOpenFileById(diffPreview.fileId, jumpOffset);
              }}
              onApply={() => {
                applySuggestionDirect(diffPreview.suggestion, diffPreview.key);
              }}
              onUndo={() => {
                undoSuggestionDirect(diffPreview.suggestion, diffPreview.key);
              }}
            />
          )}
        </div>
      )}
    </aside>
  );
});

RightInspector.displayName = 'RightInspector';
