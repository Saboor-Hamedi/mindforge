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
import React, { useDeferredValue, useEffect, useMemo, useRef } from 'react';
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
  onJumpToOffset: (charOffset: number) => void;
  onToggleCheckbox: (lineIndex: number) => void;
  onApplyLuaConfig: () => void;
  onOpenExcludeSettings?: () => void;
  onOpenAgentSettings?: () => void;
  externalPromptRequest?: { id: number; prompt: string } | null;
  onConsumeExternalPrompt?: () => void;
}

/** Splits streaming text so already-completed paragraphs are parsed once while the active tail stays plain text. */
function splitStreamingMarkdown(text: string): { settled: string; live: string } {
  const len = text.length;
  if (len < 160) return { settled: '', live: text };
  // Scan for the last blank-line break (\n\n) that is NOT inside an open fenced code block.
  let inFence = false;
  let lastSafeBreak = -1;
  let i = 0;
  while (i < len) {
    const lineEnd = text.indexOf('\n', i);
    const end = lineEnd === -1 ? len : lineEnd;
    const line = text.slice(i, end);
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
    } else if (!inFence && line.trim() === '' && i > 0) {
      lastSafeBreak = end + (lineEnd === -1 ? 0 : 1);
    }
    if (lineEnd === -1) break;
    i = lineEnd + 1;
  }
  if (lastSafeBreak <= 0) return { settled: '', live: text };
  return { settled: text.slice(0, lastSafeBreak), live: text.slice(lastSafeBreak) };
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
  hiddenNodeCount = 0,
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

  const starterActions = useMemo(
    () => [
      {
        title: activeFileAccessible ? `Explain ${activeFileAccessible.name}` : 'Map project architecture',
        desc: activeFileAccessible
          ? `Walk through logic, symbols, and edge cases near line ${deferredActiveCursorLine} without rewriting it`
          : `Trace how all ${accessibleFiles.length} project files connect together`,
        prompt: activeFileAccessible
          ? `Walk me through ${activeFileAccessible.path} around line ${deferredActiveCursorLine}, explain how it interacts with the rest of the project, and point out any tricky spots so I can reason about them myself.`
          : 'Give me a clear architecture map of this entire project, explaining how all modules, scripts, and docs connect.',
      },
      {
        title: 'Diagnose bugs & edge cases',
        desc: `Inspect all ${accessibleFiles.length} indexed files for root causes and logic bugs`,
        prompt: 'Audit the project for real bugs, subtle edge cases, or error-handling gaps. Explain the root cause at exact file paths and line numbers, and guide me step-by-step on how to fix them myself without writing the full code for me.',
      },
      {
        title: `Review ${sqlDialect.toUpperCase()} & data layer`,
        desc: 'Analyze queries, schema tradeoffs, and indexing opportunities',
        prompt: `Review the SQL queries and database code in this project for ${sqlDialect.toUpperCase()} compatibility, indexing, and failure modes. Explain what to improve and why.`,
      },
      {
        title: 'Ask about MF IDE docs & workflow',
        desc: 'Search indexed AppData docs, shortcuts, plugins, and DB drivers',
        prompt: 'Using the indexed AppData IDE documentation, explain the key workflows for Python, SQL databases, comment wikilinks, and keyboard shortcuts in this IDE.',
      },
    ],
    [activeFileAccessible, deferredActiveCursorLine, accessibleFiles.length, sqlDialect]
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
            learnerLevel={agent.learnerMemory.level}
            onCycleLearnerLevel={agent.handleCycleLearnerLevel}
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
              <div className="flex min-h-full flex-col justify-between gap-6 py-2">
                <div className="space-y-2.5">
                  <div
                    className="inline-flex h-9 w-9 items-center justify-center rounded-xl"
                    style={{ backgroundColor: hexWithAlpha(palette.accent, 0.14), color: palette.accent }}
                  >
                    <Bot className="h-4.5 w-4.5" />
                  </div>
                  <h3 className="text-[15px] font-semibold tracking-tight" style={{ color: palette.text }}>
                    Engineering Mentor
                  </h3>
                  <p className="text-xs leading-relaxed" style={{ color: palette.muted }}>
                    Checks only the outlines, diagnostics, and lines you need—then guides you step by step with focused snippets so you stay in control.
                    {excludePatterns.length > 0 && (
                      <>
                        {' '}Privacy rules block{' '}
                        <span className="font-mono text-[11px]" style={{ color: palette.text }}>
                          {excludePatterns.slice(0, 3).join(', ')}
                          {excludePatterns.length > 3 ? ` +${excludePatterns.length - 3}` : ''}
                        </span>
                        {hiddenNodeCount > 0 ? ` (${hiddenNodeCount} hidden)` : ''}.{' '}
                        {onOpenExcludeSettings && (
                          <button
                            type="button"
                            onClick={onOpenExcludeSettings}
                            className="cursor-pointer font-medium underline-offset-2 hover:underline"
                            style={{ color: palette.accent }}
                          >
                            Edit exclusions
                          </button>
                        )}
                      </>
                    )}
                  </p>
                </div>

                <div className="space-y-2">
                  <div className="text-[11px] font-medium" style={{ color: palette.muted }}>
                    Suggested for this workspace
                  </div>
                  <div className="grid grid-cols-1 gap-2">
                    {starterActions.map((act) => (
                      <button
                        key={act.title}
                        type="button"
                        onClick={() => void agent.sendAiPrompt(act.prompt)}
                        className="group flex w-full cursor-pointer flex-col gap-0.5 rounded-lg px-3.5 py-2.5 text-left transition-colors"
                        style={{
                          backgroundColor: hexWithAlpha(palette.surface, 0.65),
                          border: `1px solid ${hexWithAlpha(palette.border, 0.65)}`,
                        }}
                      >
                        <span className="text-xs font-semibold transition-colors" style={{ color: palette.text }}>
                          {act.title}
                        </span>
                        <span className="text-[11px] leading-snug" style={{ color: palette.muted }}>
                          {act.desc}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-7 pb-2">
                <AgentMessageList
                  messages={aiMessages}
                  palette={palette}
                  files={accessibleFiles}
                  onOpenWikilink={onOpenWikilink}
                  onAskFollowUp={(p) => void agent.sendAiPrompt(p)}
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
                    <div className="text-[13.5px] leading-[1.7]" style={{ color: hexWithAlpha(palette.text, 0.94) }}>
                      {streamingChunks.settled && (
                        <MarkdownRenderer
                          content={streamingChunks.settled}
                          palette={palette}
                          files={accessibleFiles}
                          onOpenWikilink={onOpenWikilink}
                          onAskFollowUp={(p) => void agent.sendAiPrompt(p)}
                          fontSize={13.5}
                        />
                      )}
                      {streamingChunks.live && (
                        streamingChunks.live.includes('```') ? (
                          <MarkdownRenderer
                            content={streamingChunks.live}
                            palette={palette}
                            files={accessibleFiles}
                            onOpenWikilink={onOpenWikilink}
                            onAskFollowUp={(p) => void agent.sendAiPrompt(p)}
                            fontSize={13.5}
                          />
                        ) : (
                          <div className="mt-2 whitespace-pre-wrap break-words">{streamingChunks.live}</div>
                        )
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
            loading={agent.loading}
            open={open}
            activeTabIsAi={activeTab === 'ai'}
            onSubmitPrompt={agent.handleComposerSubmit}
            onStopStreaming={agent.stopStreaming}
          />
        </div>
      )}
    </aside>
  );
});

RightInspector.displayName = 'RightInspector';
