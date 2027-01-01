/**
 * @file src/features/agent/useAgentChatController.ts
 * @description State and streaming controller for the MindForge Engineering Mentor tab.
 * Handles session persistence (SQLite FTS5 with automatic desktop localStorage fallback),
 * throttled SSE streaming inside `React.startTransition`, browser/Tauri direct fallback,
 * inline DSML tool-call stripping, and external "Ask Mentor" prompt triggers.
 * @calledBy src/components/RightInspector.tsx
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AiMessage, AppDataIndexSnapshot, FileWithPath, RightPaneTab, SqlDialect } from '../../types';
import { buildAgentIdeKnowledgeContext } from '../../utils/appDataIndex';
import { isPathExcluded } from '../../utils/excludeFilter';
import { getAppConfig, setAppConfig } from '../../utils/appConfigStore';
import { scanWorkspaceDiagnostics } from '../diagnostics/workspaceDiagnostics';
import { isHtmlResponseText, runDirectAgent } from './directAgentClient';
import { extractInlineToolCalls } from './inlineToolCalls';
import type { AgentToolEvent } from './AgentToolActivity';
import type { AgentMode } from './directAgentTools';
import { buildAttachedContextBlock } from './contextAttachment';
import {
  getEditorSelectionSnapshot,
  subscribeEditorSelection,
  type EditorSelectionSnapshot,
} from './editorSelectionStore';
import {
  getTerminalContextSnapshot,
  subscribeTerminalContext,
  type TerminalContextSnapshot,
} from './terminalContextStore';
import {
  buildDeltaProjectFiles,
  hashFileContent,
  isBinaryOrDataUriFile,
} from './mentorMemory';
import {
  AgentConfigState,
  AgentProviderId,
  fetchAgentConfigFromAppData,
  getProviderMeta,
  loadCachedAgentConfig,
  saveAgentConfigToAppData,
} from './agentConfig';
import {
  AgentSessionMeta,
  createAgentSessionApi,
  deleteAgentSessionApi,
  fetchAgentSessions,
  loadAgentSessionApi,
  patchAgentSessionApi,
  saveAgentMessageApi,
} from './agentSessionsClient';

const STREAM_FLUSH_MS = 64;
const AGENT_MODE_STORAGE_KEY = 'mindforge_agent_mode_v1';

interface UseAgentChatControllerArgs {
  open: boolean;
  activeTab: RightPaneTab;
  accessibleFiles: FileWithPath[];
  activeFileAccessible: FileWithPath | null;
  activeCursorLine: number;
  excludePatterns: string[];
  sqlDialect: SqlDialect;
  appDataIndex: AppDataIndexSnapshot | null;
  aiMessages: AiMessage[];
  onAiMessagesChange: (messages: AiMessage[]) => void;
  externalPromptRequest: { id: number; prompt: string } | null;
  onConsumeExternalPrompt?: () => void;
}

export function useAgentChatController({
  open,
  activeTab,
  accessibleFiles,
  activeFileAccessible,
  activeCursorLine,
  excludePatterns,
  sqlDialect,
  appDataIndex,
  aiMessages,
  onAiMessagesChange,
  externalPromptRequest,
  onConsumeExternalPrompt,
}: UseAgentChatControllerArgs) {
  const [loading, setLoading] = useState(false);
  const [streamingContent, setStreamingContent] = useState<string | null>(null);
  const [activeTools, setActiveTools] = useState<string[]>([]);
  const [toolEvents, setToolEvents] = useState<AgentToolEvent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [contextScope, setContextScope] = useState<'project' | 'active'>('project');
  const [pinnedPaths, setPinnedPaths] = useState<string[]>([]);
  const [includeProblems, setIncludeProblems] = useState(false);
  const [includeTerminal, setIncludeTerminal] = useState(false);
  const [includeSelection, setIncludeSelection] = useState(false);
  const [agentMode, setAgentModeState] = useState<AgentMode>(() =>
    getAppConfig<string>(AGENT_MODE_STORAGE_KEY, 'explain') === 'edit' ? 'edit' : 'explain'
  );
  const [terminalSnapshot, setTerminalSnapshot] = useState<TerminalContextSnapshot>(() =>
    getTerminalContextSnapshot()
  );
  const [selectionSnapshot, setSelectionSnapshot] = useState<EditorSelectionSnapshot | null>(() =>
    getEditorSelectionSnapshot()
  );
  const [agentConfig, setAgentConfig] = useState<AgentConfigState>(() => loadCachedAgentConfig());

  const [sessions, setSessions] = useState<AgentSessionMeta[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [sessionDropdownOpen, setSessionDropdownOpen] = useState(false);
  const [sessionSearchQuery, setSessionSearchQuery] = useState('');
  const [sessionsLoading, setSessionsLoading] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const lastExternalPromptIdRef = useRef<number | null>(null);
  const lastSentFileHashesRef = useRef<Map<string, string>>(new Map());

  useEffect(() => {
    const onWorkspaceSwitched = () => {
      lastSentFileHashesRef.current.clear();
    };
    window.addEventListener('mindforge:workspace-switched', onWorkspaceSwitched);
    return () => window.removeEventListener('mindforge:workspace-switched', onWorkspaceSwitched);
  }, []);

  // Refresh saved provider config once per panel activation without blocking first paint.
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

  // Subscribe to recent terminal output/exit status and editor selection only while Agent tab is open.
  useEffect(() => {
    if (!open || activeTab !== 'ai') return;
    setTerminalSnapshot(getTerminalContextSnapshot());
    setSelectionSnapshot(getEditorSelectionSnapshot());
    const unsubTerm = subscribeTerminalContext(() => {
      setTerminalSnapshot(getTerminalContextSnapshot());
    });
    const unsubSel = subscribeEditorSelection(() => {
      const snap = getEditorSelectionSnapshot();
      setSelectionSnapshot(snap);
      if (!snap) setIncludeSelection(false);
    });
    return () => {
      unsubTerm();
      unsubSel();
    };
  }, [open, activeTab]);

  // Compute live workspace problems lazily when the Agent tab is active.
  const problemsReport = useMemo(() => {
    if (!open || activeTab !== 'ai') return null;
    return scanWorkspaceDiagnostics(accessibleFiles, { sqlDialect });
  }, [open, activeTab, accessibleFiles, sqlDialect]);

  const setAgentMode = useCallback((nextMode: AgentMode) => {
    setAgentModeState(nextMode);
    setAppConfig(AGENT_MODE_STORAGE_KEY, nextMode);
  }, []);

  const switchProviderAndModel = useCallback((providerId: AgentProviderId, model: string) => {
    setAgentConfig((prev) => {
      const next: AgentConfigState = {
        ...prev,
        activeProvider: providerId,
        providers: {
          ...prev.providers,
          [providerId]: {
            ...prev.providers[providerId],
            model,
          },
        },
      };
      void saveAgentConfigToAppData(next);
      return next;
    });
  }, []);

  // Fetch / search persisted sessions when the Agent tab is active.
  useEffect(() => {
    if (!open || activeTab !== 'ai') return;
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
  }, [open, activeTab, sessionSearchQuery]);

  const stopStreaming = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
  }, []);

  const activeSessionMeta = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) ?? null,
    [sessions, activeSessionId]
  );

  const activeProviderMeta = getProviderMeta(agentConfig.activeProvider);
  const activeProviderEntry = agentConfig.providers[agentConfig.activeProvider];
  const hasAgentKey = Boolean(activeProviderEntry?.apiKey?.trim());

  const handleSelectSession = useCallback(async (sessionId: string) => {
    setSessionDropdownOpen(false);
    setError(null);
    const loaded = await loadAgentSessionApi(sessionId);
    if (loaded) {
      setActiveSessionId(loaded.session.id);
      onAiMessagesChange(loaded.messages);
    }
  }, [onAiMessagesChange]);

  const handleNewSession = useCallback(() => {
    stopStreaming();
    setActiveSessionId(null);
    setSessionDropdownOpen(false);
    setError(null);
    setToolEvents([]);
    setActiveTools([]);
    onAiMessagesChange([]);
  }, [stopStreaming, onAiMessagesChange]);

  const handleTogglePinSession = useCallback(async (e: React.MouseEvent, session: AgentSessionMeta) => {
    e.stopPropagation();
    const updated = await patchAgentSessionApi(session.id, { pinned: !session.pinned });
    if (updated) void fetchAgentSessions(sessionSearchQuery).then(setSessions);
  }, [sessionSearchQuery]);

  const handleDeleteSession = useCallback(async (e: React.MouseEvent, sessionId: string) => {
    e.stopPropagation();
    const ok = await deleteAgentSessionApi(sessionId);
    if (ok) {
      if (activeSessionId === sessionId) {
        setActiveSessionId(null);
        onAiMessagesChange([]);
      }
      void fetchAgentSessions(sessionSearchQuery).then(setSessions);
    }
  }, [activeSessionId, onAiMessagesChange, sessionSearchQuery]);

  const togglePinFile = useCallback((filePath: string) => {
    setPinnedPaths((prev) => (prev.includes(filePath) ? prev.filter((p) => p !== filePath) : [...prev, filePath]));
  }, []);

  const removePinnedFile = useCallback((filePath: string) => {
    setPinnedPaths((prev) => prev.filter((x) => x !== filePath));
  }, []);

  const sendAiPrompt = useCallback(async (overridePrompt?: string, baseHistoryOverride?: AiMessage[]) => {
    const trimmed = (overridePrompt ?? '').trim();
    if (!trimmed || loading) return;
    setError(null);
    const userMsg: AiMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: trimmed,
      timestamp: new Date().toISOString(),
    };
    const baseHistory = baseHistoryOverride ?? aiMessages;
    const nextHistory = [...baseHistory, userMsg];
    onAiMessagesChange(nextHistory);
    setLoading(true);
    setStreamingContent('');

    const controller = new AbortController();
    abortControllerRef.current = controller;

    // Launch session creation in parallel so it never stalls time-to-first-token.
    const sessionIdPromise: Promise<string | null> = activeSessionId
      ? Promise.resolve(activeSessionId)
      : createAgentSessionApi({
          title: trimmed.replace(/\s+/g, ' ').slice(0, 64),
          provider: agentConfig.activeProvider,
          model: activeProviderEntry?.model || activeProviderMeta.defaultModel,
        })
          .then((created) => {
            if (created) {
              setActiveSessionId(created.id);
              return created.id;
            }
            return null;
          })
          .catch(() => null);

    void sessionIdPromise.then((sid) => {
      if (!sid) return;
      void saveAgentMessageApi(sid, {
        id: userMsg.id,
        role: 'user',
        content: userMsg.content,
        createdAt: userMsg.timestamp,
      }).then(() => void fetchAgentSessions(sessionSearchQuery).then(setSessions));
    });

    const asksAboutIde =
      /\b(setting|init\.lua|shortcut|keybind|keymap|plugin|extension|theme|marketplace|command|neovim|mindforge|database|lsp|mason|dim|twilight|brain|session|fts|split|emmet|autocomplete|undo|cursor)\b/i.test(
        trimmed
      );
    setActiveTools([]);
    setToolEvents([]);
    const cleanMentions = pinnedPaths.filter((p) => !isPathExcluded(p, excludePatterns));
    const stagedHashes = new Map(lastSentFileHashesRef.current);
    const { payloadFiles: deltaFiles } = buildDeltaProjectFiles({
      files: accessibleFiles,
      activeFilePath: activeFileAccessible?.path ?? null,
      pinnedPaths: cleanMentions,
      lastSentHashes: stagedHashes,
    });
    const workspaceKey = hashFileContent(
      accessibleFiles.map((f) => f.path).sort().join('\0') || 'empty'
    );
    const activeModel = activeProviderEntry?.model || activeProviderMeta.defaultModel;
    const activeBaseUrl = activeProviderEntry?.baseUrl || activeProviderMeta.defaultBaseUrl;
    const attachedContext = buildAttachedContextBlock({
      includeSelection,
      selectionSnapshot,
      includeProblems,
      problemsReport,
      includeTerminal,
      terminalSnapshot,
    });
    const payload = {
      prompt: trimmed,
      provider: agentConfig.activeProvider,
      model: activeModel,
      baseUrl: activeBaseUrl,
      workspaceKey,
      messages: nextHistory.slice(-6).map((m) => ({ role: m.role, content: m.content.slice(0, 1200) })),
      projectFiles: deltaFiles,
      activeFilePath: activeFileAccessible?.path ?? null,
      activeCursorLine,
      mentionedPaths: cleanMentions,
      excludePatterns,
      sqlDialect,
      scope: contextScope,
      agentMode,
      attachedContext: attachedContext || undefined,
      ideKnowledgeContext:
        asksAboutIde && appDataIndex ? buildAgentIdeKnowledgeContext(trimmed, appDataIndex) : undefined,
    };

    let accumulated = '';
    let lastFlushAt = 0;
    let flushTimer: number | null = null;
    let usedDirectFallback = false;
    const savedApiKey = (activeProviderEntry?.apiKey || '').trim();
    const requestHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Agent-Provider': agentConfig.activeProvider,
    };
    if (savedApiKey) requestHeaders['X-Agent-Api-Key'] = savedApiKey;

    const clearFlushTimer = () => {
      if (flushTimer !== null) {
        window.clearTimeout(flushTimer);
        flushTimer = null;
      }
    };

    const flushDelta = (force = false) => {
      const now = performance.now();
      const elapsed = now - lastFlushAt;
      if (!force && elapsed < STREAM_FLUSH_MS) {
        if (flushTimer === null) {
          flushTimer = window.setTimeout(() => {
            flushTimer = null;
            lastFlushAt = performance.now();
            const snap = accumulated;
            React.startTransition(() => setStreamingContent(snap));
          }, Math.max(12, STREAM_FLUSH_MS - elapsed));
        }
        return;
      }
      clearFlushTimer();
      lastFlushAt = now;
      const snap = accumulated;
      React.startTransition(() => setStreamingContent(snap));
    };

    const runDirectFallback = async () => {
      usedDirectFallback = true;
      if (!savedApiKey) {
        throw new Error(`No API key configured for ${activeProviderMeta.label}. Open Settings → AI Agent to add your key.`);
      }
      await runDirectAgent({
        payload: {
          ...payload,
          projectFiles: accessibleFiles
            .filter((f) => !isBinaryOrDataUriFile(f.path, f.content))
            .map((f) => ({ path: f.path, language: f.language, content: f.content })),
        },
        provider: agentConfig.activeProvider,
        apiKey: savedApiKey,
        model: activeModel,
        baseUrl: activeBaseUrl,
        signal: controller.signal,
        onTool: (detail) =>
          React.startTransition(() => {
            setActiveTools((prev) => [...prev.slice(-4), detail]);
            setToolEvents((prev) => [...prev.slice(-19), { detail }]);
          }),
        onDelta: (text) => {
          accumulated += text;
          flushDelta();
        },
      });
      if (accumulated) flushDelta(true);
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
        await runDirectFallback();
      }

      if (res) {
        const contentType = (res.headers.get('content-type') || '').toLowerCase();
        if (res.ok && res.body && contentType.includes('text/event-stream')) {
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          const processFrame = (frame: string) => {
            const line = frame.split('\n').find((l) => l.startsWith('data:'));
            if (!line) return;
            const rawJson = line.slice(5).trim();
            if (!rawJson) return;
            try {
              const evt = JSON.parse(rawJson) as {
                type?: string;
                name?: string;
                text?: string;
                detail?: string;
                error?: string;
              };
              if (evt.type === 'tool' && typeof evt.detail === 'string') {
                const label = evt.detail;
                const toolName = typeof evt.name === 'string' ? evt.name : undefined;
                React.startTransition(() => {
                  setActiveTools((prev) => [...prev.slice(-4), label]);
                  setToolEvents((prev) => [...prev.slice(-19), { name: toolName, detail: label }]);
                });
              } else if (evt.type === 'delta' && typeof evt.text === 'string') {
                accumulated += evt.text;
                flushDelta();
              } else if (evt.type === 'error' && evt.error) {
                throw new Error(evt.error);
              }
            } catch (parseErr) {
              if (parseErr instanceof Error && !(parseErr instanceof SyntaxError)) throw parseErr;
            }
          };
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const frames = buffer.replace(/\r\n/g, '\n').split('\n\n');
            buffer = frames.pop() ?? '';
            for (const frame of frames) processFrame(frame);
          }
          buffer += decoder.decode();
          if (buffer.trim()) processFrame(buffer);
          if (accumulated) flushDelta(true);
        } else {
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
                const fallbackData = (JSON.parse(fallbackText || '{}') as { reply?: string; error?: string });
                if (!fallbackRes.ok || !fallbackData.reply) {
                  throw new Error(fallbackData.error || 'Mentor request failed');
                }
                accumulated = fallbackData.reply;
              }
            }
          }
        }
      }

      const cleanReply = extractInlineToolCalls(accumulated).visibleText.trim();
      if (cleanReply) {
        if (!usedDirectFallback) {
          lastSentFileHashesRef.current = stagedHashes;
        }
        const assistantMsg: AiMessage = {
          id: `a_${Date.now()}`,
          role: 'assistant',
          content: cleanReply,
          timestamp: new Date().toISOString(),
        };
        onAiMessagesChange([...nextHistory, assistantMsg]);
        void sessionIdPromise.then((sid) => {
          if (!sid) return;
          void saveAgentMessageApi(sid, {
            id: assistantMsg.id,
            role: 'assistant',
            content: assistantMsg.content,
            createdAt: assistantMsg.timestamp,
          }).then(() => void fetchAgentSessions(sessionSearchQuery).then(setSessions));
        });
      } else if (!controller.signal.aborted) {
        throw new Error('The AI Mentor returned an empty response. Please try again.');
      }
    } catch (err) {
      if (controller.signal.aborted) {
        const cleanStopped = extractInlineToolCalls(accumulated).visibleText.trim();
        if (cleanStopped) {
          const stoppedMsg: AiMessage = {
            id: `a_${Date.now()}`,
            role: 'assistant',
            content: `${cleanStopped}\n\n*(stopped)*`,
            timestamp: new Date().toISOString(),
          };
          onAiMessagesChange([...nextHistory, stoppedMsg]);
          void sessionIdPromise.then((sid) => {
            if (!sid) return;
            void saveAgentMessageApi(sid, {
              id: stoppedMsg.id,
              role: 'assistant',
              content: stoppedMsg.content,
              createdAt: stoppedMsg.timestamp,
            }).then(() => void fetchAgentSessions(sessionSearchQuery).then(setSessions));
          });
        }
      } else {
        // Clear delta cache so the next attempt resends full file content cleanly.
        lastSentFileHashesRef.current.clear();
        setError(err instanceof Error ? err.message : 'Unable to reach AI Mentor endpoint');
      }
    } finally {
      clearFlushTimer();
      abortControllerRef.current = null;
      setStreamingContent(null);
      setLoading(false);
    }
  }, [
    loading, aiMessages, onAiMessagesChange, activeSessionId, agentConfig, activeProviderEntry,
    activeProviderMeta, sessionSearchQuery, pinnedPaths, excludePatterns, accessibleFiles,
    activeFileAccessible, activeCursorLine, sqlDialect, contextScope, appDataIndex,
    agentMode, includeSelection, selectionSnapshot, includeProblems, problemsReport,
    includeTerminal, terminalSnapshot,
  ]);

  const retryLastPrompt = useCallback(() => {
    if (loading || aiMessages.length === 0) return;
    const last = aiMessages[aiMessages.length - 1];
    if (last?.role !== 'user') return;
    void sendAiPrompt(last.content, aiMessages.slice(0, -1));
  }, [loading, aiMessages, sendAiPrompt]);

  const handleEditAndResend = useCallback(
    (index: number, nextText: string) => {
      if (loading) return;
      const base = aiMessages.slice(0, Math.max(0, index));
      void sendAiPrompt(nextText, base);
    },
    [loading, aiMessages, sendAiPrompt]
  );

  const handleRegenerateTurn = useCallback(
    (assistantIndex: number) => {
      if (loading) return;
      let userIdx = assistantIndex - 1;
      while (userIdx >= 0 && aiMessages[userIdx]?.role !== 'user') userIdx--;
      if (userIdx < 0) return;
      const userPrompt = aiMessages[userIdx].content;
      void sendAiPrompt(userPrompt, aiMessages.slice(0, userIdx));
    },
    [loading, aiMessages, sendAiPrompt]
  );

  const handleForkFromTurn = useCallback(
    async (index: number) => {
      if (loading) return;
      const sliced = aiMessages.slice(0, index + 1);
      if (sliced.length === 0) return;
      const titleSource = sliced.find((m) => m.role === 'user')?.content ?? 'Forked session';
      const created = await createAgentSessionApi({
        title: `Fork: ${titleSource.replace(/\s+/g, ' ').slice(0, 56)}`,
        provider: agentConfig.activeProvider,
        model: activeProviderEntry?.model || activeProviderMeta.defaultModel,
      }).catch(() => null);
      if (created) {
        setActiveSessionId(created.id);
        for (const m of sliced) {
          await saveAgentMessageApi(created.id, {
            id: `${m.id}_f${Date.now().toString(36)}`,
            role: m.role,
            content: m.content,
            createdAt: m.timestamp,
          });
        }
        void fetchAgentSessions(sessionSearchQuery).then(setSessions);
      } else {
        setActiveSessionId(null);
      }
      onAiMessagesChange(sliced);
    },
    [loading, aiMessages, agentConfig.activeProvider, activeProviderEntry, activeProviderMeta, sessionSearchQuery, onAiMessagesChange]
  );

  // Ref wrapper keeps AgentComposer memoized while always invoking the latest sendAiPrompt.
  const sendAiPromptRef = useRef(sendAiPrompt);
  sendAiPromptRef.current = sendAiPrompt;
  const handleComposerSubmit = useCallback((text: string) => {
    void sendAiPromptRef.current(text);
  }, []);

  // Triggered by 1-click "Ask Mentor" on terminal errors or editor selections.
  useEffect(() => {
    if (!open || activeTab !== 'ai' || !externalPromptRequest) return;
    if (lastExternalPromptIdRef.current === externalPromptRequest.id) return;
    lastExternalPromptIdRef.current = externalPromptRequest.id;
    onConsumeExternalPrompt?.();
    void sendAiPromptRef.current(externalPromptRequest.prompt);
  }, [open, activeTab, externalPromptRequest, onConsumeExternalPrompt]);

  return {
    loading, streamingContent, activeTools, toolEvents, error, contextScope, setContextScope,
    pinnedPaths, togglePinFile, removePinnedFile, includeProblems, setIncludeProblems,
    includeTerminal, setIncludeTerminal, includeSelection, setIncludeSelection,
    problemsReport, terminalSnapshot, selectionSnapshot,
    agentMode, setAgentMode, agentConfig, switchProviderAndModel,
    sessions, activeSessionId, activeSessionMeta,
    sessionDropdownOpen, setSessionDropdownOpen, sessionSearchQuery, setSessionSearchQuery,
    sessionsLoading, activeProviderMeta, hasAgentKey,
    handleSelectSession, handleNewSession, handleTogglePinSession, handleDeleteSession,
    handleEditAndResend, handleRegenerateTurn, handleForkFromTurn,
    sendAiPrompt, retryLastPrompt, handleComposerSubmit, stopStreaming,
  };
}
