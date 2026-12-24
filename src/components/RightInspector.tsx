import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUp,
  CheckCircle2,
  Code2,
  Eye,
  Link2,
  ListTree,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  AiMessage,
  CustomKeymap,
  FileWithPath,
  LuaDiagnostic,
  RightPaneTab,
  ThemePalette,
} from '../types';
import { hexWithAlpha } from '../data/themes';
import { MarkdownRenderer } from '../utils/markdown';
import {
  extractFileSymbols,
  extractFileWikilinks,
  findWorkspaceBacklinks,
  getLanguageBadge,
  resolveFileWikilink,
} from '../utils/workspace';
import { getTokenColor, tokenizeDocument } from '../utils/syntaxHighlighter';

interface RightInspectorProps {
  open: boolean;
  activeTab: RightPaneTab;
  splitFile: FileWithPath | null;
  onClearSplit: () => void;
  onSelectTab: (tab: RightPaneTab) => void;
  onClose: () => void;
  activeFile: FileWithPath | null;
  files: FileWithPath[];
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
}

export const RightInspector: React.FC<RightInspectorProps> = ({
  open,
  activeTab,
  splitFile,
  onClearSplit,
  onSelectTab,
  onClose,
  activeFile,
  files,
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
}) => {
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const backlinks = useMemo(
    () => (activeFile ? findWorkspaceBacklinks(activeFile, files, true) : []),
    [activeFile, files]
  );

  const outgoing = useMemo(() => {
    if (!activeFile) return [];
    const seen = new Set<string>();
    return extractFileWikilinks(activeFile.content, activeFile.language, true).filter((w) => {
      const k = w.target.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }, [activeFile]);

  const outline = useMemo(
    () => (activeFile ? extractFileSymbols(activeFile.content, activeFile.language) : []),
    [activeFile]
  );

  useEffect(() => {
    if (activeTab === 'ai') chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [aiMessages, activeTab, loading]);

  if (!open) return null;

  const totalLinks = backlinks.length + outgoing.length;

  const sendAiPrompt = async () => {
    const trimmed = prompt.trim();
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
    setPrompt('');
    setLoading(true);
    try {
      const res = await fetch('/api/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: trimmed,
          messages: nextHistory.map((m) => ({ role: m.role, content: m.content })),
          activeNote: activeFile ? { title: activeFile.path, body: activeFile.content } : null,
          notes: files.map((f) => ({ title: f.path, body: f.content })),
        }),
      });
      const data = (await res.json()) as { reply?: string; error?: string };
      if (!res.ok || !data.reply) throw new Error(data.error || 'AI companion request failed');
      onAiMessagesChange([
        ...nextHistory,
        { id: `a_${Date.now()}`, role: 'assistant', content: data.reply, timestamp: new Date().toISOString() },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach AI endpoint');
    } finally {
      setLoading(false);
    }
  };

  // Dedicated Split File Viewer when triggered from a comment wikilink popover!
  if (splitFile) {
    const badge = getLanguageBadge(splitFile.language);
    return (
      <aside
        className="flex h-full w-[420px] shrink-0 flex-col xl:w-[480px]"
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
              className="cursor-pointer text-[11px] underline"
              style={{ color: palette.accent }}
            >
              Edit
            </button>
            <button type="button" onClick={onClearSplit} className="cursor-pointer p-1" style={{ color: palette.muted }}>
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto px-4 py-4">
          {splitFile.language === 'markdown' ? (
            <MarkdownRenderer
              content={splitFile.content}
              palette={palette}
              files={files}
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
    { id: 'links', label: `Links (${totalLinks})`, icon: <Link2 className="h-3.5 w-3.5" /> },
    { id: 'outline', label: 'Outline', icon: <ListTree className="h-3.5 w-3.5" /> },
    { id: 'ai', label: 'AI Agent', icon: <Sparkles className="h-3.5 w-3.5" /> },
  ];

  return (
    <aside
      className="flex h-full w-[380px] shrink-0 flex-col xl:w-[430px]"
      style={{
        backgroundColor: palette.sidebarBg,
        borderLeft: `1px solid ${hexWithAlpha(palette.border, 0.8)}`,
        fontFamily: `"${fontFamily}", monospace`,
      }}
    >
      {/* Inspector Tab Bar */}
      <div
        className="flex items-center justify-between px-2 pt-1.5"
        style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.7)}` }}
      >
        <div className="flex items-center gap-1 overflow-x-auto">
          {tabs.map((t) => {
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onSelectTab(t.id)}
                className="flex cursor-pointer items-center gap-1.5 px-2.5 py-2 text-xs whitespace-nowrap transition-colors"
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
        <button type="button" onClick={onClose} className="cursor-pointer rounded p-1.5 hover:opacity-100" style={{ color: palette.muted }}>
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* PREVIEW TAB (Adaptive to Markdown / Lua / Code Comment Wikilinks) */}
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
              files={files}
              onOpenWikilink={onOpenWikilink}
              onToggleCheckbox={onToggleCheckbox}
              fontSize={Math.max(13, fontSize - 1)}
            />
          ) : activeFile.path.toLowerCase().endsWith('init.lua') ? (
            /* Live Lua Configuration Inspector */
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-semibold" style={{ color: palette.text }}>
                    Live Neovim Lua Runtime
                  </div>
                  <div className="mt-0.5 text-[11px]" style={{ color: palette.muted }}>
                    Edits to init.lua apply directly on save (Ctrl+S / :source)
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onApplyLuaConfig}
                  className="flex cursor-pointer items-center gap-1.5 rounded px-2.5 py-1.5 text-[11px] font-semibold whitespace-nowrap"
                  style={{ backgroundColor: palette.accent, color: palette.bg }}
                >
                  <RefreshCw className="h-3 w-3" />
                  Reload
                </button>
              </div>

              {luaDiagnostics.length === 0 ? (
                <div
                  className="flex items-center gap-2 rounded-lg p-3"
                  style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}`, color: '#10B981' }}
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
                      style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}`, color: '#F59E0B' }}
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
                      className="flex items-center justify-between rounded-md px-3 py-2"
                      style={{ backgroundColor: palette.surface, border: `1px solid ${hexWithAlpha(palette.border, 0.7)}` }}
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
                        <span className="ml-2 truncate text-[10px]" style={{ color: palette.muted }}>
                          {km.desc}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            /* Code File Live Comment-Wikilink Preview Deck */
            <div className="space-y-4">
              <div>
                <div className="flex items-center gap-2 font-semibold" style={{ color: palette.text }}>
                  <Code2 className="h-4 w-4" style={{ color: palette.accent }} />
                  <span>Comment Wikilink Previews</span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed" style={{ color: palette.muted }}>
                  Every <code>[[wikilink]]</code> written inside comments in <strong>{activeFile.name}</strong> is
                  resolved and previewed live below (or hover directly on the comment in the editor).
                </p>
              </div>

              {outgoing.length === 0 ? (
                <div className="rounded-lg p-4 text-[11px]" style={{ backgroundColor: palette.surface, color: palette.muted }}>
                  Add a comment like <code>// See [[docs/Architecture]]</code> to preview linked specs or code right alongside this file.
                </div>
              ) : (
                <div className="space-y-3">
                  {outgoing.map((link) => {
                    const targetFile = resolveFileWikilink(link.target, files);
                    return (
                      <div
                        key={link.target}
                        className="overflow-hidden rounded-lg"
                        style={{
                          backgroundColor: palette.surface,
                          border: `1px solid ${hexWithAlpha(palette.border, 0.85)}`,
                        }}
                      >
                        <div
                          className="flex items-center justify-between px-3 py-2"
                          style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.6)}` }}
                        >
                          <button
                            type="button"
                            onClick={() => onOpenWikilink(link.target)}
                            className="cursor-pointer truncate font-semibold hover:underline"
                            style={{ color: palette.accent }}
                          >
                            [[{link.alias || link.target}]]
                          </button>
                          <span className="text-[10px] tabular-nums" style={{ color: palette.muted }}>
                            Line {link.lineIndex + 1}
                          </span>
                        </div>
                        <div className="max-h-44 overflow-y-auto px-3 py-2.5">
                          {targetFile ? (
                            targetFile.language === 'markdown' ? (
                              <MarkdownRenderer
                                content={targetFile.content.slice(0, 650)}
                                palette={palette}
                                files={files}
                                onOpenWikilink={onOpenWikilink}
                                fontSize={12}
                              />
                            ) : (
                              <pre className="m-0 overflow-x-auto text-[11px] leading-relaxed" style={{ color: palette.text }}>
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

      {/* LINKS TAB (Bi-Directional Comment & Doc Links) */}
      {activeTab === 'links' && (
        <div className="flex-1 space-y-5 overflow-y-auto p-4 text-xs">
          <div>
            <div className="mb-2 text-[11px] font-semibold" style={{ color: palette.muted }}>
              Incoming Backlinks ({backlinks.length})
            </div>
            {backlinks.length === 0 ? (
              <div className="rounded p-3 text-[11px]" style={{ backgroundColor: palette.surface, color: palette.muted }}>
                No other files link here yet.
              </div>
            ) : (
              <div className="space-y-2">
                {backlinks.map((bl, idx) => (
                  <button
                    key={`${bl.fileId}_${idx}`}
                    type="button"
                    onClick={() => onOpenFileById(bl.fileId, bl.charOffset)}
                    className="block w-full cursor-pointer rounded-md p-2.5 text-left transition-colors"
                    style={{
                      backgroundColor: palette.surface,
                      border: `1px solid ${hexWithAlpha(palette.border, 0.7)}`,
                    }}
                  >
                    <div className="flex items-center justify-between gap-2 font-medium">
                      <span className="truncate" style={{ color: palette.accent }}>
                        {bl.filePath}
                      </span>
                      <span className="shrink-0 text-[10px] tabular-nums" style={{ color: palette.muted }}>
                        {bl.inComment ? 'Comment' : 'Markdown'} · L{bl.lineNumber}
                      </span>
                    </div>
                    <div className="mt-1 line-clamp-2 text-[11px]" style={{ color: palette.text }}>
                      {bl.snippet}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div>
            <div className="mb-2 text-[11px] font-semibold" style={{ color: palette.muted }}>
              Outgoing Links ({outgoing.length})
            </div>
            {outgoing.length === 0 ? (
              <div className="rounded p-3 text-[11px]" style={{ backgroundColor: palette.surface, color: palette.muted }}>
                Type <code>[[</code> inside Markdown or any code comment to connect files.
              </div>
            ) : (
              <div className="space-y-1.5">
                {outgoing.map((link) => {
                  const resolved = resolveFileWikilink(link.target, files);
                  return (
                    <button
                      key={link.target}
                      type="button"
                      onClick={() => onOpenWikilink(link.target)}
                      className="flex w-full cursor-pointer items-center justify-between rounded-md px-3 py-2 text-left transition-opacity hover:opacity-90"
                      style={{
                        backgroundColor: palette.surface,
                        border: `1px solid ${hexWithAlpha(palette.border, 0.7)}`,
                      }}
                    >
                      <span className="truncate font-medium" style={{ color: resolved ? palette.accent : palette.muted }}>
                        [[{link.alias || link.target}]]
                      </span>
                      <span className="ml-2 shrink-0 text-[10px] tabular-nums" style={{ color: palette.muted }}>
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

      {/* OUTLINE TAB (Multi-language Symbols + Headings) */}
      {activeTab === 'outline' && (
        <div className="flex-1 overflow-y-auto p-4 text-xs">
          <div className="mb-3 text-[11px] font-semibold" style={{ color: palette.muted }}>
            Symbols &amp; Structure ({outline.length})
          </div>
          {outline.length === 0 ? (
            <div className="rounded p-3 text-[11px]" style={{ backgroundColor: palette.surface, color: palette.muted }}>
              No functions, classes, selectors, or headings found in this file.
            </div>
          ) : (
            <div className="space-y-1">
              {outline.map((sym, idx) => (
                <button
                  key={`${sym.lineIndex}_${idx}`}
                  type="button"
                  onClick={() => onJumpToOffset(sym.charOffset)}
                  className="flex w-full cursor-pointer items-center justify-between rounded px-2.5 py-1.5 text-left transition-colors hover:opacity-90"
                  style={{
                    paddingLeft: `${(sym.level - 1) * 14 + 10}px`,
                    backgroundColor: hexWithAlpha(palette.surface, 0.45),
                  }}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="text-[10px]" style={{ color: palette.highlight }}>
                      {sym.kind.slice(0, 3)}
                    </span>
                    <span className="truncate" style={{ color: sym.level === 1 ? palette.accent : palette.text }}>
                      {sym.text}
                    </span>
                  </div>
                  <span className="ml-2 shrink-0 text-[10px] tabular-nums" style={{ color: palette.muted }}>
                    L{sym.lineIndex + 1}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* AI AGENT TAB */}
      {activeTab === 'ai' && (
        <div className="flex min-h-0 flex-1 flex-col">
          <div
            className="flex items-center justify-between px-4 py-2 text-[11px]"
            style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.5)}` }}
          >
            <span className="truncate" style={{ color: palette.accent }}>
              Context: {activeFile ? activeFile.path : 'Workspace'}
            </span>
            <button
              type="button"
              onClick={() => onAiMessagesChange([])}
              className="flex cursor-pointer items-center gap-1 opacity-75 hover:opacity-100"
              style={{ color: palette.muted }}
            >
              <Trash2 className="h-3 w-3" />
              Clear
            </button>
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
            {aiMessages.length === 0 ? (
              <div className="space-y-3 text-xs leading-relaxed" style={{ color: palette.text }}>
                <p>
                  Ask questions across your <strong style={{ color: palette.accent }}>{files.length} workspace files</strong>,
                  trace comment wikilinks, or summarize the active module.
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {['Summarize active file', 'Show links and backlinks', 'Find python or lua references'].map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => setPrompt(chip)}
                      className="cursor-pointer rounded px-2.5 py-1 text-[11px]"
                      style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}`, color: palette.text }}
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              aiMessages.map((msg) => (
                <div key={msg.id} className={msg.role === 'user' ? 'flex justify-end' : 'space-y-1'}>
                  <div
                    className={msg.role === 'user' ? 'max-w-[85%] rounded-lg px-3 py-2 text-xs' : 'text-xs'}
                    style={{
                      backgroundColor: msg.role === 'user' ? palette.surface : 'transparent',
                      border: msg.role === 'user' ? `1px solid ${palette.border}` : undefined,
                      color: palette.text,
                    }}
                  >
                    {msg.role === 'assistant' ? (
                      <MarkdownRenderer
                        content={msg.content}
                        palette={palette}
                        files={files}
                        onOpenWikilink={onOpenWikilink}
                        fontSize={12.5}
                      />
                    ) : (
                      msg.content
                    )}
                  </div>
                </div>
              ))
            )}
            {loading && (
              <div className="text-xs" style={{ color: palette.muted }}>
                Analyzing workspace...
              </div>
            )}
            {error && <div className="text-xs text-rose-400">{error}</div>}
            <div ref={chatEndRef} />
          </div>

          <div className="p-3" style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.7)}` }}>
            <div className="flex items-end gap-2 rounded-lg p-2" style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}` }}>
              <textarea
                rows={2}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void sendAiPrompt();
                  }
                }}
                placeholder="Ask about code, Lua config, or docs..."
                className="max-h-28 flex-1 resize-none bg-transparent text-xs outline-none"
                style={{ color: palette.text }}
              />
              <button
                type="button"
                disabled={loading || !prompt.trim()}
                onClick={() => void sendAiPrompt()}
                className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md disabled:opacity-40"
                style={{ backgroundColor: palette.accent, color: palette.bg }}
              >
                <ArrowUp className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
};
