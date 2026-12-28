import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronDown,
  Code2,
  Eye,
  EyeOff,
  FolderKanban,
  History,
  KeyRound,
  Link2,
  ListTree,
  Loader2,
  Pin,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings2,
  ShieldCheck,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { AgentHeaderMenu } from '../features/agent/AgentHeaderMenu';
import { AgentComposer } from '../features/agent/AgentComposer';
import { AgentMessageList } from '../features/agent/AgentMessageList';
import { extractInlineToolCalls } from '../features/agent/inlineToolCalls';
import { DropdownContainer } from './ui';
import {
  AgentSessionMeta,
  createAgentSessionApi,
  deleteAgentSessionApi,
  fetchAgentSessions,
  loadAgentSessionApi,
  patchAgentSessionApi,
  saveAgentMessageApi,
} from '../features/agent/agentSessionsClient';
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
import { buildAgentIdeKnowledgeContext } from '../utils/appDataIndex';
import { isHtmlResponseText, runDirectAgent } from '../features/agent/directAgentClient';
import {
  buildDeltaProjectFiles,
  formatLearnerMemoryForPrompt,
  LearnerLevel,
  loadMentorMemory,
  saveMentorMemory,
} from '../features/agent/mentorMemory';
import {
  AGENT_PROVIDERS,
  AgentConfigState,
  fetchAgentConfigFromAppData,
  getProviderMeta,
  loadCachedAgentConfig,
} from '../features/agent/agentConfig';
import { hexWithAlpha } from '../data/themes';
import { MarkdownRenderer } from '../utils/markdown';
import {
  extractFileSymbols,
  extractFileWikilinks,
  findWorkspaceBacklinks,
  getLanguageBadge,
  resolveFileWikilink,
} from '../utils/workspace';
import { filterVisibleFiles, filterWorkspaceUserFiles, isPathExcluded } from '../utils/excludeFilter';
import { getTokenColor, tokenizeDocument } from '../utils/syntaxHighlighter';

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
  const [loading, setLoading] = useState(false);
  const [streamingContent, setStreamingContent] = useState<string | null>(null);
  const [activeTools, setActiveTools] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [contextScope, setContextScope] = useState<'project' | 'active'>('project');
  const [pinnedPaths, setPinnedPaths] = useState<string[]>([]);
  const [agentMenuOpen, setAgentMenuOpen] = useState(false);
  const [agentConfig, setAgentConfig] = useState<AgentConfigState>(() => loadCachedAgentConfig());
  const agentMenuBtnRef = useRef<HTMLButtonElement | null>(null);

  // Defer workspace file updates so typing in the code editor stays 60fps while the Agent is open
  const deferredFiles = useDeferredValue(files);
  const deferredActiveCursorLine = useDeferredValue(activeCursorLine);

  // SQLite FTS5-backed persistent Agent sessions
  const [sessions, setSessions] = useState<AgentSessionMeta[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [sessionDropdownOpen, setSessionDropdownOpen] = useState(false);
  const [sessionSearchQuery, setSessionSearchQuery] = useState('');
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const sessionDropdownRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open || activeTab !== 'ai') return;
    let alive = true;
    const raf = window.requestAnimationFrame(() => {
      void fetchAgentConfigFromAppData().then(({ config }) => {
        if (alive) setAgentConfig(config);
      });
    });
    return () => {
      alive = false;
      window.cancelAnimationFrame(raf);
    };
  }, [open, activeTab]);

  // Fetch / FTS5-search sessions when Agent tab is open or search query changes
  useEffect(() => {
    if (activeTab !== 'ai') return;
    let alive = true;
    const delay = sessionSearchQuery.trim() ? 140 : 0;
    const timer = window.setTimeout(() => {
      setSessionsLoading(true);
      void fetchAgentSessions(sessionSearchQuery)
        .then((list) => {
          if (alive) setSessions(list);
        })
        .finally(() => {
          if (alive) setSessionsLoading(false);
        });
    }, delay);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [activeTab, sessionSearchQuery]);

  // DropdownContainer handles outside-click and Escape dismissal automatically.

  const activeSessionMeta = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) ?? null,
    [sessions, activeSessionId]
  );

  const handleSelectSession = async (sessionId: string) => {
    setSessionDropdownOpen(false);
    setError(null);
    const loaded = await loadAgentSessionApi(sessionId);
    if (loaded) {
      setActiveSessionId(loaded.session.id);
      onAiMessagesChange(loaded.messages);
    }
  };

  const handleNewSession = () => {
    stopStreaming();
    setActiveSessionId(null);
    setSessionDropdownOpen(false);
    setError(null);
    onAiMessagesChange([]);
  };

  const handleTogglePinSession = async (e: React.MouseEvent, session: AgentSessionMeta) => {
    e.stopPropagation();
    const updated = await patchAgentSessionApi(session.id, { pinned: !session.pinned });
    if (updated) {
      void fetchAgentSessions(sessionSearchQuery).then(setSessions);
    }
  };

  const handleDeleteSession = async (e: React.MouseEvent, sessionId: string) => {
    e.stopPropagation();
    const ok = await deleteAgentSessionApi(sessionId);
    if (ok) {
      if (activeSessionId === sessionId) {
        setActiveSessionId(null);
        onAiMessagesChange([]);
      }
      void fetchAgentSessions(sessionSearchQuery).then(setSessions);
    }
  };

  const activeProviderMeta = getProviderMeta(agentConfig.activeProvider);
  const activeProviderEntry = agentConfig.providers[agentConfig.activeProvider];
  const hasAgentKey = Boolean(activeProviderEntry?.apiKey?.trim());

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const savedAgentScrollTopRef = useRef<number>(0);
  const pinnedToBottomRef = useRef<boolean>(true);
  const wasAgentVisibleRef = useRef<boolean>(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const lastExternalPromptIdRef = useRef<number | null>(null);
  const lastSentFileHashesRef = useRef<Map<string, string>>(new Map());
  const [learnerMemory, setLearnerMemory] = useState(() => loadMentorMemory('default'));

  const handleCycleLearnerLevel = () => {
    const order: LearnerLevel[] = ['beginner', 'intermediate', 'advanced'];
    const nextLevel = order[(order.indexOf(learnerMemory.level) + 1) % order.length];
    const next = { ...learnerMemory, level: nextLevel, updatedAt: Date.now() };
    setLearnerMemory(next);
    saveMentorMemory('default', next);
  };

  // Strictly enforce exclusion patterns & internal IDE config isolation using deferred files
  const accessibleFiles = useMemo(
    () => filterVisibleFiles(filterWorkspaceUserFiles(deferredFiles), excludePatterns),
    [deferredFiles, excludePatterns]
  );

  const activeFileAccessible = useMemo(
    () => (activeFile && !isPathExcluded(activeFile.path, excludePatterns) ? activeFile : null),
    [activeFile, excludePatterns]
  );

  // Skip heavy backlink / wikilink / outline scans when the Agent tab is active so typing stays instant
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

  // Preserve exact scroll position in Agent chat transcript
  useEffect(() => {
    const isVisible = open && activeTab === 'ai';
    const el = chatScrollRef.current;
    if (isVisible && el) {
      if (!wasAgentVisibleRef.current) {
        if (pinnedToBottomRef.current) {
          el.scrollTop = el.scrollHeight;
        } else {
          el.scrollTop = savedAgentScrollTopRef.current;
        }
      } else if (pinnedToBottomRef.current) {
        el.scrollTop = el.scrollHeight;
      }
    }
    wasAgentVisibleRef.current = isVisible;
  }, [open, activeTab, aiMessages, loading, streamingContent]);

  const stopStreaming = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
  }, []);

  const sendAiPrompt = async (overridePrompt?: string) => {
    const trimmed = (overridePrompt ?? '').trim();
    if (!trimmed || loading) return;
    setError(null);
    const userMsg: AiMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: trimmed,
      timestamp: new Date().toISOString(),
    };
    const nextHistory = [...aiMessages, userMsg];
    onAiMessagesChange(nextHistory);
    setLoading(true);
    setStreamingContent('');

    const controller = new AbortController();
    abortControllerRef.current = controller;

    // Persist user message to SQLite FTS5 session (auto-creating session if new)
    let sessionId = activeSessionId;
    if (!sessionId) {
      const created = await createAgentSessionApi({
        title: trimmed.replace(/\s+/g, ' ').slice(0, 64),
        provider: agentConfig.activeProvider,
        model: activeProviderEntry?.model || activeProviderMeta.defaultModel,
      });
      if (created) {
        sessionId = created.id;
        setActiveSessionId(created.id);
      }
    }
    if (sessionId) {
      void saveAgentMessageApi(sessionId, {
        id: userMsg.id,
        role: 'user',
        content: userMsg.content,
        createdAt: userMsg.timestamp,
      }).then(() => {
        void fetchAgentSessions(sessionSearchQuery).then(setSessions);
      });
    }

    const asksAboutIde =
      /\b(setting|init\.lua|shortcut|keybind|plugin|extension|theme|marketplace|command|neovim|mindforge|database|lsp|mason|dim|twilight|brain|session|fts|split|emmet|autocomplete|undo|cursor)\b/i.test(
        trimmed
      );
    setActiveTools([]);
    const cleanMentions = pinnedPaths.filter((p) => !isPathExcluded(p, excludePatterns));
    const { payloadFiles: deltaFiles } = buildDeltaProjectFiles({
      files: accessibleFiles,
      activeFilePath: activeFileAccessible?.path ?? null,
      pinnedPaths: cleanMentions,
      lastSentHashes: lastSentFileHashesRef.current,
    });
    const learnerContext = formatLearnerMemoryForPrompt(learnerMemory);
    const payload = {
      prompt: trimmed,
      provider: agentConfig.activeProvider,
      model: activeProviderEntry?.model || activeProviderMeta.defaultModel,
      baseUrl: activeProviderEntry?.baseUrl || activeProviderMeta.defaultBaseUrl,
      messages: nextHistory.slice(-6).map((m) => ({ role: m.role, content: m.content.slice(0, 1200) })),
      projectFiles: deltaFiles,
      activeFilePath: activeFileAccessible?.path ?? null,
      activeCursorLine: deferredActiveCursorLine,
      mentionedPaths: cleanMentions,
      excludePatterns,
      sqlDialect,
      scope: contextScope,
      ideKnowledgeContext:
        asksAboutIde && appDataIndex ? buildAgentIdeKnowledgeContext(trimmed, appDataIndex) : undefined,
      learnerContext,
    };

    let accumulated = '';
    let lastFlushAt = 0;
    const savedApiKey = (activeProviderEntry?.apiKey || '').trim();
    const requestHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Agent-Provider': agentConfig.activeProvider,
    };
    if (savedApiKey) requestHeaders['X-Agent-Api-Key'] = savedApiKey;
    const activeModel = activeProviderEntry?.model || activeProviderMeta.defaultModel;
    const activeBaseUrl = activeProviderEntry?.baseUrl || activeProviderMeta.defaultBaseUrl;

    const runDirectFallback = async () => {
      if (!savedApiKey) {
        throw new Error(
          `No API key configured for ${activeProviderMeta.label}. Open Settings → AI Agent to add your key.`
        );
      }
      await runDirectAgent({
        payload: {
          ...payload,
          // Direct browser/desktop fallback has no server delta cache, so supply full contents
          projectFiles: accessibleFiles.map((f) => ({
            path: f.path,
            language: f.language,
            content: f.content,
          })),
        },
        provider: agentConfig.activeProvider,
        apiKey: savedApiKey,
        model: activeModel,
        baseUrl: activeBaseUrl,
        signal: controller.signal,
        onTool: (detail) => {
          React.startTransition(() => {
            setActiveTools((prev) => [...prev.slice(-4), detail]);
          });
        },
        onDelta: (text) => {
          accumulated += text;
          const now = performance.now();
          if (now - lastFlushAt >= 90) {
            lastFlushAt = now;
            const snap = accumulated;
            React.startTransition(() => {
              setStreamingContent(snap);
            });
          }
        },
      });
      if (accumulated) {
        const finalSnap = accumulated;
        React.startTransition(() => setStreamingContent(finalSnap));
      }
    };

    try {
      let res: Response | null = null;
      try {
        res = await fetch('/api/ai/stream', {
          method: 'POST',
          headers: requestHeaders,
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
      } catch (fetchErr) {
        if (controller.signal.aborted) throw fetchErr;
        // Server unreachable (e.g. packaged desktop runtime): talk to provider directly.
        await runDirectFallback();
      }

      if (res) {
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (res.ok && res.body && contentType.includes('text/event-stream')) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';

          for (const frame of frames) {
            const line = frame
              .split('\n')
              .find((l) => l.startsWith('data:'));
            if (!line) continue;
            const rawJson = line.slice(5).trim();
            if (!rawJson) continue;
            try {
              const evt = JSON.parse(rawJson) as {
                type?: string;
                text?: string;
                detail?: string;
                error?: string;
              };
              if (evt.type === 'tool' && typeof evt.detail === 'string') {
                const label = evt.detail;
                React.startTransition(() => {
                  setActiveTools((prev) => [...prev.slice(-4), label]);
                });
              } else if (evt.type === 'delta' && typeof evt.text === 'string') {
                accumulated += evt.text;
                const now = performance.now();
                // Throttle Markdown re-renders to ~11fps inside startTransition so typing & navigation stay 60Hz
                if (now - lastFlushAt >= 90) {
                  lastFlushAt = now;
                  const snap = accumulated;
                  React.startTransition(() => {
                    setStreamingContent(snap);
                  });
                }
              } else if (evt.type === 'error' && evt.error) {
                throw new Error(evt.error);
              }
            } catch (parseErr) {
              if (parseErr instanceof Error && !parseErr.message.includes('JSON')) {
                throw parseErr;
              }
            }
          }
        }
        if (accumulated) {
          const finalSnap = accumulated;
          React.startTransition(() => setStreamingContent(finalSnap));
        }
      } else {
        // Read the body as text first: packaged Tauri builds return index.html for /api/*
        // instead of JSON, so parsing blindly could throw "Unexpected token '<'".
        const rawText = await res.text().catch(() => '');
        const backendMissing = res.status === 404 || res.status === 405;
        if (contentType.includes('text/html') || isHtmlResponseText(rawText) || backendMissing) {
          await runDirectFallback();
        } else if (!res.ok) {
          let message = `Mentor request failed (HTTP ${res.status})`;
          try {
            const parsed = JSON.parse(rawText) as { error?: string };
            if (parsed.error) message = parsed.error;
          } catch {
            if (rawText.trim() && rawText.length < 300) message = rawText.trim();
          }
          throw new Error(message);
        } else {
          let handled = false;
          if (rawText.trim()) {
            try {
              const parsed = JSON.parse(rawText) as { reply?: string; error?: string };
              if (parsed.error) throw new Error(parsed.error);
              if (typeof parsed.reply === 'string') {
                accumulated = parsed.reply;
                handled = true;
              }
            } catch (parseErr) {
              if (parseErr instanceof Error && !(parseErr instanceof SyntaxError)) throw parseErr;
            }
          }
          if (!handled) {
            const fallbackRes = await fetch('/api/ai', {
              method: 'POST',
              headers: requestHeaders,
              body: JSON.stringify(payload),
              signal: controller.signal,
            });
            const fallbackType = (fallbackRes.headers.get('content-type') || '').toLowerCase();
            const fallbackText = await fallbackRes.text().catch(() => '');
            if (fallbackType.includes('text/html') || isHtmlResponseText(fallbackText)) {
              await runDirectFallback();
            } else {
              let fallbackData: { reply?: string; error?: string } = {};
              try {
                fallbackData = JSON.parse(fallbackText) as { reply?: string; error?: string };
              } catch {
                fallbackData = {};
              }
              if (!fallbackRes.ok || !fallbackData.reply) {
                throw new Error(fallbackData.error || 'Mentor request failed');
              }
              accumulated = fallbackData.reply;
            }
          }
        }
      }
      }

      // Defensively strip any residual DSML/XML tool-call markup before finalizing
      const cleanReply = extractInlineToolCalls(accumulated).visibleText || accumulated.trim();
      if (cleanReply) {
        const assistantMsg: AiMessage = {
          id: `a_${Date.now()}`,
          role: 'assistant',
          content: cleanReply,
          timestamp: new Date().toISOString(),
        };
        onAiMessagesChange([...nextHistory, assistantMsg]);
        if (sessionId) {
          void saveAgentMessageApi(sessionId, {
            id: assistantMsg.id,
            role: 'assistant',
            content: assistantMsg.content,
            createdAt: assistantMsg.timestamp,
          }).then(() => {
            void fetchAgentSessions(sessionSearchQuery).then(setSessions);
          });
        }
      } else if (!controller.signal.aborted) {
        throw new Error('The AI Mentor returned an empty response. Please try again.');
      }
    } catch (err) {
      if (controller.signal.aborted) {
        if (accumulated.trim()) {
          const stoppedMsg: AiMessage = {
            id: `a_${Date.now()}`,
            role: 'assistant',
            content: `${accumulated.trim()}\n\n*(stopped)*`,
            timestamp: new Date().toISOString(),
          };
          onAiMessagesChange([...nextHistory, stoppedMsg]);
          if (sessionId) {
            void saveAgentMessageApi(sessionId, {
              id: stoppedMsg.id,
              role: 'assistant',
              content: stoppedMsg.content,
              createdAt: stoppedMsg.timestamp,
            }).then(() => {
              void fetchAgentSessions(sessionSearchQuery).then(setSessions);
            });
          }
        }
      } else {
        setError(err instanceof Error ? err.message : 'Unable to reach AI Mentor endpoint');
      }
    } finally {
      abortControllerRef.current = null;
      setStreamingContent(null);
      setLoading(false);
    }
  };

  // Triggered by 1-click "Ask Mentor" on terminal errors or editor selections
  useEffect(() => {
    if (!open || activeTab !== 'ai' || !externalPromptRequest) return;
    if (lastExternalPromptIdRef.current === externalPromptRequest.id) return;
    lastExternalPromptIdRef.current = externalPromptRequest.id;
    onConsumeExternalPrompt?.();
    void sendAiPrompt(externalPromptRequest.prompt);
  }, [open, activeTab, externalPromptRequest]);

  if (!open) return null;

  const totalLinks = backlinks.length + outgoing.length;

  const togglePinFile = useCallback((filePath: string) => {
    setPinnedPaths((prev) =>
      prev.includes(filePath) ? prev.filter((p) => p !== filePath) : [...prev, filePath]
    );
  }, []);

  const removePinnedFile = useCallback((filePath: string) => {
    setPinnedPaths((prev) => prev.filter((x) => x !== filePath));
  }, []);

  const sendAiPromptRef = useRef(sendAiPrompt);
  sendAiPromptRef.current = sendAiPrompt;
  const handleComposerSubmit = useCallback((text: string) => {
    void sendAiPromptRef.current(text);
  }, []);

  const starterActions = [
    {
      title: activeFileAccessible ? `Explain ${activeFileAccessible.name}` : 'Map project architecture',
      desc: activeFileAccessible
        ? `Walk through logic, symbols, and edge cases near line ${activeCursorLine} without rewriting it`
        : `Trace how all ${accessibleFiles.length} project files connect together`,
      prompt: activeFileAccessible
        ? `Walk me through ${activeFileAccessible.path} around line ${activeCursorLine}, explain how it interacts with the rest of the project, and point out any tricky spots so I can reason about them myself.`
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
  ];

  // Dedicated Split File Viewer when triggered from a comment wikilink popover
  if (splitFile) {
    const badge = getLanguageBadge(splitFile.language);
    return (
      <aside
        className="flex h-full w-full min-w-0 flex-col"
        style={{
          backgroundColor: palette.sidebarBg,
          borderLeft: `1px solid ${hexWithAlpha(palette.border, 0.85)}`,
          fontFamily: `"${fontFamily}", monospace`,
        }}
      >
        <div
          className="flex items-center justify-between gap-2 px-4 py-2.5 text-xs"
          style={{
            backgroundColor: palette.surface,
            borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.75)}`,
          }}
        >
          <div className="flex min-w-0 items-center gap-2">
            <span className="font-bold" style={{ color: badge.color }}>
              {badge.short}
            </span>
            <span className="truncate font-semibold" style={{ color: palette.text }}>
              {splitFile.path}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenFileById(splitFile.id)}
              className="cursor-pointer rounded px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-opacity hover:opacity-90"
              style={{ backgroundColor: hexWithAlpha(palette.accent, 0.16), color: palette.accent }}
            >
              Open in Editor
            </button>
            <button
              type="button"
              onClick={onClearSplit}
              data-tooltip="Close Split View"
              className="cursor-pointer rounded p-1 transition-opacity hover:opacity-100"
              style={{ color: palette.muted }}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto px-4 py-4">
          {splitFile.language === 'markdown' ? (
            <MarkdownRenderer
              content={splitFile.content}
              palette={palette}
              files={accessibleFiles}
              onOpenWikilink={onOpenWikilink}
              fontSize={Math.max(13, fontSize - 1)}
            />
          ) : (
            <pre className="mf-ligatures m-0 overflow-x-auto text-xs leading-relaxed">
              {tokenizeDocument(splitFile.content, splitFile.language, true).map((lineTokens, li) => (
                <div key={li} className="flex min-h-[1.55em]">
                  <span className="w-8 shrink-0 pr-2 text-right tabular-nums select-none" style={{ color: hexWithAlpha(palette.muted, 0.5) }}>
                    {li + 1}
                  </span>
                  <span>
                    {lineTokens.map((tok, ti) =>
                      tok.kind === 'comment-wikilink' && tok.wikiTarget ? (
                        <button
                          key={ti}
                          type="button"
                          onClick={() => onOpenWikilink(tok.wikiTarget!)}
                          className="inline cursor-pointer underline"
                          style={{ color: palette.accent }}
                        >
                          {tok.value}
                        </button>
                      ) : (
                        <span key={ti} className={tok.kind === 'comment' ? 'italic' : undefined} style={{ color: getTokenColor(tok.kind, palette) }}>
                          {tok.value}
                        </span>
                      )
                    )}
                  </span>
                </div>
              ))}
            </pre>
          )}
        </div>
      </aside>
    );
  }

  const tabs: Array<{ id: RightPaneTab; label: string; icon: React.ReactNode }> = [
    { id: 'preview', label: 'Preview', icon: <Eye className="h-3.5 w-3.5" /> },
    { id: 'links', label: totalLinks > 0 ? `Links (${totalLinks})` : 'Links', icon: <Link2 className="h-3.5 w-3.5" /> },
    { id: 'outline', label: 'Outline', icon: <ListTree className="h-3.5 w-3.5" /> },
    { id: 'ai', label: 'Agent', icon: <Bot className="h-3.5 w-3.5" /> },
  ];

  return (
    <aside
      data-right-inspector="true"
      className="flex h-full w-full min-w-0 flex-col"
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

      {/* PREVIEW TAB */}
      {activeTab === 'preview' && (
        <div className="flex-1 overflow-y-auto px-5 py-4 text-xs">
          {!activeFile ? (
            <div className="py-12 text-center" style={{ color: palette.muted }}>
              Open any file to inspect its live preview.
            </div>
          ) : activeFile.language === 'markdown' ? (
            <MarkdownRenderer
              content={activeFile.content}
              palette={palette}
              files={accessibleFiles}
              onOpenWikilink={onOpenWikilink}
              onToggleCheckbox={onToggleCheckbox}
              fontSize={Math.max(13, fontSize - 1)}
            />
          ) : activeFile.path.toLowerCase().endsWith('init.lua') ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-[13px] font-semibold" style={{ color: palette.text }}>
                    Live Neovim Lua Runtime
                  </div>
                  <div className="mt-0.5 text-[11px]" style={{ color: palette.muted }}>
                    Edits to init.lua apply directly on save
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onApplyLuaConfig}
                  className="flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-[11px] font-semibold whitespace-nowrap transition-opacity hover:opacity-90"
                  style={{ backgroundColor: palette.accent, color: palette.bg }}
                >
                  <RefreshCw className="h-3 w-3" />
                  Reload
                </button>
              </div>

              {luaDiagnostics.length === 0 ? (
                <div
                  className="flex items-center gap-2 rounded-lg p-3"
                  style={{ backgroundColor: palette.surface, border: `1px solid ${hexWithAlpha(palette.border, 0.7)}`, color: '#10B981' }}
                >
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>init.lua parsed cleanly with zero diagnostics.</span>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {luaDiagnostics.map((d, i) => (
                    <div
                      key={i}
                      className="flex items-start gap-2 rounded-lg p-2.5 text-[11px]"
                      style={{ backgroundColor: palette.surface, border: `1px solid ${hexWithAlpha(palette.border, 0.7)}`, color: '#F59E0B' }}
                    >
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>
                        Line {d.line}: {d.message}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div>
                <div className="mb-2 text-[11px] font-semibold" style={{ color: palette.muted }}>
                  Active Lua Keymaps ({customKeymaps.length})
                </div>
                <div className="space-y-1.5">
                  {customKeymaps.map((km, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between rounded-md px-3 py-2 font-mono text-[11px]"
                      style={{ backgroundColor: palette.surface, border: `1px solid ${hexWithAlpha(palette.border, 0.6)}` }}
                    >
                      <div>
                        <code className="font-semibold" style={{ color: palette.accent }}>
                          {km.lhs}
                        </code>
                        <span className="mx-2" style={{ color: palette.muted }}>
                          →
                        </span>
                        <code style={{ color: palette.highlight }}>{km.rhs}</code>
                      </div>
                      {km.desc && (
                        <span className="ml-2 truncate font-sans text-[10.5px]" style={{ color: palette.muted }}>
                          {km.desc}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <div className="flex items-center gap-2 text-[13px] font-semibold" style={{ color: palette.text }}>
                  <Code2 className="h-4 w-4" style={{ color: palette.accent }} />
                  <span>Comment Wikilink Previews</span>
                </div>
                <p className="mt-1 text-[11.5px] leading-relaxed" style={{ color: palette.muted }}>
                  Hover any <code className="font-mono">[[wikilink]]</code> inside comments in{' '}
                  <strong style={{ color: palette.text }}>{activeFile.name}</strong> or browse linked files below.
                </p>
              </div>

              {outgoing.length === 0 ? (
                <div
                  className="rounded-lg p-4 text-[11.5px] leading-relaxed"
                  style={{ backgroundColor: hexWithAlpha(palette.surface, 0.65), color: palette.muted }}
                >
                  Add a comment like <code className="font-mono">// See [[docs/Architecture]]</code> to preview linked specs or modules alongside this file.
                </div>
              ) : (
                <div className="space-y-3">
                  {outgoing.map((link) => {
                    const targetFile = resolveFileWikilink(link.target, accessibleFiles);
                    return (
                      <div
                        key={link.target}
                        className="overflow-hidden rounded-lg"
                        style={{
                          backgroundColor: hexWithAlpha(palette.surface, 0.72),
                          border: `1px solid ${hexWithAlpha(palette.border, 0.65)}`,
                        }}
                      >
                        <div
                          className="flex items-center justify-between px-3 py-2"
                          style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.45)}` }}
                        >
                          <button
                            type="button"
                            onClick={() => onOpenWikilink(link.target)}
                            className="cursor-pointer truncate font-mono text-[11.5px] font-semibold hover:underline"
                            style={{ color: palette.accent }}
                          >
                            [[{link.alias || link.target}]]
                          </button>
                          <span className="font-mono text-[10px] tabular-nums" style={{ color: palette.muted }}>
                            L{link.lineIndex + 1}
                          </span>
                        </div>
                        <div className="max-h-44 overflow-y-auto px-3 py-2.5">
                          {targetFile ? (
                            targetFile.language === 'markdown' ? (
                              <MarkdownRenderer
                                content={targetFile.content.slice(0, 650)}
                                palette={palette}
                                files={accessibleFiles}
                                onOpenWikilink={onOpenWikilink}
                                fontSize={12}
                              />
                            ) : (
                              <pre className="m-0 overflow-x-auto font-mono text-[11px] leading-relaxed" style={{ color: palette.text }}>
                                {targetFile.content.split('\n').slice(0, 10).join('\n')}
                              </pre>
                            )
                          ) : (
                            <span style={{ color: palette.muted }}>Uncreated target — click link to create file.</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* LINKS TAB */}
      {activeTab === 'links' && (
        <div className="flex-1 space-y-5 overflow-y-auto p-4 text-xs">
          <div>
            <div className="mb-2 text-[11.5px] font-semibold" style={{ color: palette.muted }}>
              Incoming Backlinks ({backlinks.length})
            </div>
            {backlinks.length === 0 ? (
              <div className="rounded-lg p-3.5 text-[11.5px]" style={{ backgroundColor: hexWithAlpha(palette.surface, 0.6), color: palette.muted }}>
                No other files link here yet.
              </div>
            ) : (
              <div className="space-y-2">
                {backlinks.map((bl, idx) => (
                  <button
                    key={`${bl.fileId}_${idx}`}
                    type="button"
                    onClick={() => onOpenFileById(bl.fileId, bl.charOffset)}
                    className="block w-full cursor-pointer rounded-lg p-2.5 text-left transition-colors hover:opacity-95"
                    style={{
                      backgroundColor: hexWithAlpha(palette.surface, 0.72),
                      border: `1px solid ${hexWithAlpha(palette.border, 0.6)}`,
                    }}
                  >
                    <div className="flex items-center justify-between gap-2 font-medium">
                      <span className="truncate font-mono text-[11.5px]" style={{ color: palette.accent }}>
                        {bl.filePath}
                      </span>
                      <span className="shrink-0 font-mono text-[10px] tabular-nums" style={{ color: palette.muted }}>
                        {bl.inComment ? 'Comment' : 'Markdown'} · L{bl.lineNumber}
                      </span>
                    </div>
                    <div className="mt-1 line-clamp-2 font-mono text-[11px]" style={{ color: palette.text }}>
                      {bl.snippet}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div>
            <div className="mb-2 text-[11.5px] font-semibold" style={{ color: palette.muted }}>
              Outgoing Links ({outgoing.length})
            </div>
            {outgoing.length === 0 ? (
              <div className="rounded-lg p-3.5 text-[11.5px]" style={{ backgroundColor: hexWithAlpha(palette.surface, 0.6), color: palette.muted }}>
                Type <code className="font-mono">[[</code> inside Markdown or any code comment to connect files.
              </div>
            ) : (
              <div className="space-y-1.5">
                {outgoing.map((link) => {
                  const resolved = resolveFileWikilink(link.target, accessibleFiles);
                  return (
                    <button
                      key={link.target}
                      type="button"
                      onClick={() => onOpenWikilink(link.target)}
                      className="flex w-full cursor-pointer items-center justify-between rounded-lg px-3 py-2 text-left transition-opacity hover:opacity-90"
                      style={{
                        backgroundColor: hexWithAlpha(palette.surface, 0.72),
                        border: `1px solid ${hexWithAlpha(palette.border, 0.6)}`,
                      }}
                    >
                      <span className="truncate font-mono text-[11.5px] font-medium" style={{ color: resolved ? palette.accent : palette.muted }}>
                        [[{link.alias || link.target}]]
                      </span>
                      <span className="ml-2 shrink-0 font-mono text-[10px] tabular-nums" style={{ color: palette.muted }}>
                        {link.inComment ? 'Comment' : 'Doc'} · L{link.lineIndex + 1}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* OUTLINE TAB */}
      {activeTab === 'outline' && (
        <div className="flex-1 overflow-y-auto p-4 text-xs">
          <div className="mb-3 text-[11.5px] font-semibold" style={{ color: palette.muted }}>
            Symbols &amp; Structure ({outline.length})
          </div>
          {outline.length === 0 ? (
            <div className="rounded-lg p-3.5 text-[11.5px]" style={{ backgroundColor: hexWithAlpha(palette.surface, 0.6), color: palette.muted }}>
              No functions, classes, queries, or headings found in this file.
            </div>
          ) : (
            <div className="space-y-1">
              {outline.map((sym, idx) => (
                <button
                  key={`${sym.lineIndex}_${idx}`}
                  type="button"
                  onClick={() => onJumpToOffset(sym.charOffset)}
                  className="flex w-full cursor-pointer items-center justify-between rounded-md px-2.5 py-1.5 text-left transition-colors hover:opacity-95"
                  style={{
                    paddingLeft: `${(sym.level - 1) * 14 + 10}px`,
                    backgroundColor: hexWithAlpha(palette.surface, 0.45),
                  }}
                >
                  <div className="flex min-w-0 items-center gap-2 font-mono text-[11.5px]">
                    <span className="text-[10px] font-semibold" style={{ color: palette.highlight }}>
                      {sym.kind.slice(0, 3)}
                    </span>
                    <span className="truncate" style={{ color: sym.level === 1 ? palette.accent : palette.text }}>
                      {sym.text}
                    </span>
                  </div>
                  <span className="ml-2 shrink-0 font-mono text-[10px] tabular-nums" style={{ color: palette.muted }}>
                    L{sym.lineIndex + 1}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* REBUILT FULL-PROJECT AI AGENT COMPOSER TAB */}
      {activeTab === 'ai' && (
        <div
          className="flex min-h-0 flex-1 flex-col"
          style={{ fontFamily: `"${fontFamily}", monospace` }}
        >
          {/* Clean, Borderless Session & Project Context Sub-Header */}
          <div className="relative flex shrink-0 items-center justify-between gap-2 px-3 py-1.5 text-[11px]">
            <div ref={sessionDropdownRef} className="relative flex min-w-0 flex-1 items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSessionDropdownOpen((v) => !v)}
                data-tooltip="Switch or search saved SQLite FTS5 sessions"
                className="flex max-w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-left transition-colors hover:bg-white/6"
                style={{
                  backgroundColor: sessionDropdownOpen ? hexWithAlpha(palette.accent, 0.12) : 'transparent',
                  color: palette.text,
                }}
              >
                <History className="h-3.5 w-3.5 shrink-0" style={{ color: palette.accent }} />
                <span className="truncate font-medium">
                  {activeSessionMeta?.title || (aiMessages.length > 0 ? 'Current session' : 'New session')}
                </span>
                <ChevronDown className="h-3 w-3 shrink-0 opacity-60" />
              </button>

              <DropdownContainer
                open={sessionDropdownOpen}
                anchorRef={sessionDropdownRef}
                palette={palette}
                placement="bottom-start"
                width={284}
                maxHeight={260}
                bodyClassName="py-1"
                onClose={() => setSessionDropdownOpen(false)}
                header={
                  <div className="flex items-center gap-2 px-2.5 py-2">
                    <Search className="h-3 w-3 shrink-0 opacity-55" style={{ color: palette.muted }} />
                    <input
                      autoFocus
                      value={sessionSearchQuery}
                      onChange={(e) => setSessionSearchQuery(e.target.value)}
                      placeholder="Search sessions…"
                      className="w-full bg-transparent text-[11.5px] outline-none placeholder:opacity-55"
                      style={{ color: palette.text }}
                    />
                    {sessionSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setSessionSearchQuery('')}
                        className="cursor-pointer opacity-60 hover:opacity-100"
                        style={{ color: palette.muted }}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                }
              >
                {sessionsLoading && sessions.length === 0 ? (
                  <div className="flex items-center gap-2 px-3 py-3 text-[11px]" style={{ color: palette.muted }}>
                    <Loader2 className="h-3 w-3 animate-spin" />
                    <span>Searching sessions…</span>
                  </div>
                ) : sessions.length === 0 ? (
                  <div className="px-3 py-3 text-[11px] opacity-75" style={{ color: palette.muted }}>
                    {sessionSearchQuery.trim()
                      ? `No sessions matching "${sessionSearchQuery.trim()}"`
                      : 'No saved sessions yet — send a prompt to start one.'}
                  </div>
                ) : (
                  sessions.map((s) => {
                    const isActive = s.id === activeSessionId;
                    return (
                      <div
                        key={s.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => void handleSelectSession(s.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            void handleSelectSession(s.id);
                          }
                        }}
                        className="mf-menu-row group mx-1 flex cursor-pointer items-start justify-between gap-2 rounded-[4px] px-2 py-1.5"
                        style={{
                          backgroundColor: isActive ? hexWithAlpha(palette.accent, 0.12) : 'transparent',
                        }}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            {s.pinned && (
                              <Pin className="h-2.5 w-2.5 shrink-0" style={{ color: palette.accent }} />
                            )}
                            <span
                              className="truncate text-[11.5px] font-medium"
                              style={{ color: isActive ? palette.text : hexWithAlpha(palette.text, 0.88) }}
                            >
                              {s.title}
                            </span>
                          </div>
                          {s.matchSnippet ? (
                            <div
                              className="mt-0.5 line-clamp-2 text-[10px] leading-snug opacity-75"
                              style={{ color: palette.muted }}
                            >
                              {s.matchSnippet.replace(/\[|\]/g, '')}
                            </div>
                          ) : (
                            <div className="mt-0.5 flex items-center gap-1.5 text-[10px] opacity-70" style={{ color: palette.muted }}>
                              <span className="tabular-nums">{s.messageCount} msgs</span>
                              <span>·</span>
                              <span className="truncate">{s.model || s.provider}</span>
                            </div>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                          <button
                            type="button"
                            onClick={(e) => void handleTogglePinSession(e, s)}
                            data-tooltip={s.pinned ? 'Unpin session' : 'Pin session'}
                            className="mf-menu-row flex h-5 w-5 cursor-pointer items-center justify-center rounded-[4px]"
                            style={{ color: s.pinned ? palette.accent : palette.muted }}
                          >
                            <Pin className="h-2.5 w-2.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => void handleDeleteSession(e, s.id)}
                            data-tooltip="Delete session"
                            className="mf-menu-row-danger flex h-5 w-5 cursor-pointer items-center justify-center rounded-[4px]"
                            style={{ color: '#D47B84' }}
                          >
                            <Trash2 className="h-2.5 w-2.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </DropdownContainer>

              <span className="hidden shrink-0 items-center gap-1 text-[10.5px] sm:inline-flex" style={{ color: palette.muted }}>
                <span aria-hidden="true">·</span>
                <FolderKanban className="h-3 w-3 shrink-0" style={{ color: palette.accent }} />
                <span className="tabular-nums">{accessibleFiles.length}f</span>
                <button
                  type="button"
                  onClick={handleCycleLearnerLevel}
                  data-tooltip="Mentor level (click to cycle)"
                  data-tooltip-sub={`Currently: ${learnerMemory.level}`}
                  className="ml-0.5 cursor-pointer rounded px-1 py-0.5 text-[10px] capitalize transition-colors hover:bg-white/8"
                  style={{ color: palette.accent }}
                >
                  {learnerMemory.level}
                </button>
                {excludePatterns.length > 0 && (
                  <button
                    type="button"
                    onClick={onOpenExcludeSettings}
                    data-tooltip="Excluded from Agent & Search"
                    data-tooltip-sub={excludePatterns.join(', ')}
                    className="inline-flex cursor-pointer items-center gap-0.5 transition-colors hover:underline"
                    style={{ color: palette.muted }}
                  >
                    <ShieldCheck className="h-3 w-3 text-emerald-400" />
                    <span className="tabular-nums">{excludePatterns.length}</span>
                  </button>
                )}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={handleNewSession}
                data-tooltip="New session"
                aria-label="New session"
                className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md opacity-75 transition-all hover:bg-white/8 hover:opacity-100"
                style={{ color: palette.text }}
              >
                <Plus className="h-3.5 w-3.5" />
              </button>

              <button
                ref={agentMenuBtnRef}
                type="button"
                onClick={() => setAgentMenuOpen((v) => !v)}
                data-tooltip="Agent settings & session"
                aria-label="Agent settings"
                className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md opacity-75 transition-all hover:bg-white/8 hover:opacity-100"
                style={{
                  color: agentMenuOpen ? palette.accent : hasAgentKey ? palette.text : palette.muted,
                  backgroundColor: agentMenuOpen ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                }}
              >
                <Settings2 className="h-3.5 w-3.5" />
              </button>

              <AgentHeaderMenu
                open={agentMenuOpen}
                anchorRef={agentMenuBtnRef}
                palette={palette}
                providerLabel={activeProviderMeta.shortLabel}
                hasMessages={aiMessages.length > 0}
                onClearSession={handleNewSession}
                onOpenAgentSettings={onOpenAgentSettings}
                onOpenExcludeSettings={onOpenExcludeSettings}
                onClose={() => setAgentMenuOpen(false)}
              />
            </div>
          </div>

          {/* Conversation Viewport or Polished Project-Aware Empty State */}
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
                    style={{
                      backgroundColor: hexWithAlpha(palette.accent, 0.14),
                      color: palette.accent,
                    }}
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
                        {' '}
                        Privacy rules block{' '}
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

                {/* Curated Project-Specific Actions */}
                <div className="space-y-2">
                  <div className="text-[11px] font-medium" style={{ color: palette.muted }}>
                    Suggested for this workspace
                  </div>
                  <div className="grid grid-cols-1 gap-2">
                    {starterActions.map((act) => (
                      <button
                        key={act.title}
                        type="button"
                        onClick={() => void sendAiPrompt(act.prompt)}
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
              <div className="space-y-5">
                <AgentMessageList
                  messages={aiMessages}
                  palette={palette}
                  files={accessibleFiles}
                  onOpenWikilink={onOpenWikilink}
                />

                {loading && activeTools.length > 0 && (
                  <div className="flex flex-wrap gap-x-2.5 gap-y-1 text-[10.5px]" style={{ color: palette.muted }}>
                    {activeTools.map((t, idx) => (
                      <span key={`${t}_${idx}`} className="inline-flex items-center gap-1 font-mono">
                        <Code2 className="h-2.5 w-2.5 shrink-0 opacity-80" style={{ color: palette.accent }} />
                        <span>{t}</span>
                      </span>
                    ))}
                  </div>
                )}

                {loading && streamingContent ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="flex items-center gap-1.5 font-semibold" style={{ color: palette.accent }}>
                        <Loader2 className="h-3 w-3 animate-spin" />
                        <span>Mentor · streaming</span>
                      </span>
                      <button
                        type="button"
                        onClick={stopStreaming}
                        className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-medium text-rose-300 hover:bg-rose-500/15"
                      >
                        <Square className="h-2.5 w-2.5 fill-current" />
                        <span>Stop</span>
                      </button>
                    </div>
                    <div className="text-[12.5px] leading-relaxed" style={{ color: palette.text }}>
                      <MarkdownRenderer
                        content={streamingContent}
                        palette={palette}
                        files={accessibleFiles}
                        onOpenWikilink={onOpenWikilink}
                        fontSize={12.5}
                      />
                    </div>
                  </div>
                ) : loading ? (
                  <div className="flex items-center justify-between gap-2 py-1 text-xs" style={{ color: palette.muted }}>
                    <div className="flex items-center gap-2">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" style={{ color: palette.accent }} />
                      <span>
                        Analyzing {contextScope === 'project' ? `${accessibleFiles.length} workspace files` : activeFileAccessible?.name ?? 'context'}...
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={stopStreaming}
                      className="cursor-pointer rounded px-1.5 py-0.5 text-[10.5px] text-rose-300 hover:bg-rose-500/15"
                    >
                      Stop
                    </button>
                  </div>
                ) : null}

                {error && (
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
                      <span className="leading-relaxed">{error}</span>
                    </div>
                    {aiMessages.length > 0 && aiMessages[aiMessages.length - 1]?.role === 'user' && (
                      <button
                        type="button"
                        onClick={() => {
                          const lastUser = aiMessages[aiMessages.length - 1];
                          onAiMessagesChange(aiMessages.slice(0, -1));
                          void sendAiPrompt(lastUser.content);
                        }}
                        className="flex shrink-0 cursor-pointer items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-rose-200 hover:underline"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Retry
                      </button>
                    )}
                  </div>
                )}
                <div ref={chatEndRef} />
              </div>
            )}
          </div>

          {/* Isolated Lightweight Mentor Composer (zero re-render lag while typing or streaming) */}
          <AgentComposer
            palette={palette}
            activeFileAccessible={activeFileAccessible}
            accessibleFiles={accessibleFiles}
            pinnedPaths={pinnedPaths}
            onTogglePinFile={togglePinFile}
            onRemovePinnedFile={removePinnedFile}
            contextScope={contextScope}
            onChangeContextScope={setContextScope}
            loading={loading}
            open={open}
            activeTabIsAi={activeTab === 'ai'}
            onSubmitPrompt={handleComposerSubmit}
            onStopStreaming={stopStreaming}
          />
        </div>
      )}
    </aside>
  );
});

RightInspector.displayName = 'RightInspector';
