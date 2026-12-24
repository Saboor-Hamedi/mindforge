import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Eye, Link2, ListTree, Sparkles, Trash2, X } from 'lucide-react';
import { AiMessage, Note, RightPaneTab, ThemePalette } from '../types';
import { hexWithAlpha } from '../data/themes';
import { MarkdownRenderer } from '../utils/markdown';
import { extractOutlineHeadings, extractWikilinks, findBacklinks } from '../utils/wikilinks';

interface RightPaneProps {
  open: boolean;
  activeTab: RightPaneTab;
  onSelectTab: (tab: RightPaneTab) => void;
  onClose: () => void;
  activeNote: Note | null;
  notes: Note[];
  palette: ThemePalette;
  fontFamily: string;
  fontSize: number;
  aiMessages: AiMessage[];
  onAiMessagesChange: (messages: AiMessage[]) => void;
  onOpenWikilink: (target: string) => void;
  onOpenNoteById: (id: number) => void;
  onJumpToOffset: (charOffset: number) => void;
  onToggleCheckbox: (lineIndex: number) => void;
}

export const RightPane: React.FC<RightPaneProps> = ({
  open,
  activeTab,
  onSelectTab,
  onClose,
  activeNote,
  notes,
  palette,
  fontFamily,
  fontSize,
  aiMessages,
  onAiMessagesChange,
  onOpenWikilink,
  onOpenNoteById,
  onJumpToOffset,
  onToggleCheckbox,
}) => {
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const backlinks = useMemo(
    () => (activeNote ? findBacklinks(activeNote.topic, notes, activeNote.id) : []),
    [activeNote, notes]
  );

  const outgoing = useMemo(() => {
    if (!activeNote) return [];
    const seen = new Set<string>();
    return extractWikilinks(activeNote.body).filter((w) => {
      const k = w.target.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }, [activeNote]);

  const outline = useMemo(
    () => (activeNote ? extractOutlineHeadings(activeNote.body) : []),
    [activeNote]
  );

  useEffect(() => {
    if (activeTab === 'ai') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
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
          activeNote: activeNote ? { title: activeNote.topic, body: activeNote.body } : null,
          notes: notes.map((n) => ({ title: n.topic, body: n.body })),
        }),
      });
      const data = (await res.json()) as { reply?: string; error?: string };
      if (!res.ok || !data.reply) {
        throw new Error(data.error || 'AI companion request failed');
      }
      const aiMsg: AiMessage = {
        id: `a_${Date.now()}`,
        role: 'assistant',
        content: data.reply,
        timestamp: new Date().toISOString(),
      };
      onAiMessagesChange([...nextHistory, aiMsg]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach AI endpoint');
    } finally {
      setLoading(false);
    }
  };

  const tabs: Array<{ id: RightPaneTab; label: string; icon: React.ReactNode }> = [
    { id: 'preview', label: 'Preview', icon: <Eye className="h-3.5 w-3.5" /> },
    { id: 'ai', label: 'AI Agent', icon: <Sparkles className="h-3.5 w-3.5" /> },
    { id: 'backlinks', label: `Links (${totalLinks})`, icon: <Link2 className="h-3.5 w-3.5" /> },
    { id: 'outline', label: 'Outline', icon: <ListTree className="h-3.5 w-3.5" /> },
  ];

  return (
    <aside
      className="flex h-full w-[380px] shrink-0 flex-col xl:w-[440px]"
      style={{
        backgroundColor: palette.sidebarBg,
        borderLeft: `1px solid ${hexWithAlpha(palette.border, 0.8)}`,
        fontFamily: `"${fontFamily}", monospace`,
      }}
    >
      {/* Tab Header */}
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
                className="flex cursor-pointer items-center gap-1.5 px-2.5 py-2 text-xs transition-colors"
                style={{
                  color: active ? palette.text : palette.muted,
                  borderBottom: active ? `2px solid ${palette.accent}` : '2px solid transparent',
                }}
              >
                <span style={{ color: active ? palette.accent : palette.muted }}>{t.icon}</span>
                <span className="whitespace-nowrap">{t.label}</span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={onClose}
          title="Close right pane"
          className="cursor-pointer rounded p-1.5 transition-opacity hover:opacity-100"
          style={{ color: palette.muted }}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* PREVIEW TAB */}
      {activeTab === 'preview' && (
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {activeNote ? (
            <MarkdownRenderer
              content={activeNote.body}
              palette={palette}
              notes={notes}
              onOpenWikilink={onOpenWikilink}
              onToggleCheckbox={onToggleCheckbox}
              fontSize={Math.max(13, fontSize - 1)}
            />
          ) : (
            <div className="py-12 text-center text-xs" style={{ color: palette.muted }}>
              Open a note to see its real-time Markdown preview.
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
              Context: {activeNote ? activeNote.topic : 'Workspace Vault'}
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
                <div className="flex items-start gap-2.5">
                  <span
                    className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full"
                    style={{ backgroundColor: palette.accent, color: palette.bg }}
                  >
                    <Sparkles className="h-3 w-3" />
                  </span>
                  <div className="space-y-2">
                    <p>
                      Hello! I&apos;m <strong style={{ color: palette.accent }}>MindForge</strong>, your knowledge
                      companion. I can see your vault with{' '}
                      <strong style={{ color: palette.accent }}>{notes.length} documents</strong>.
                    </p>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {[
                        'Summarize this note',
                        'Show links and backlinks',
                        'Find notes about SQLite',
                      ].map((chip) => (
                        <button
                          key={chip}
                          type="button"
                          onClick={() => setPrompt(chip)}
                          className="cursor-pointer rounded px-2 py-1 text-[11px] transition-opacity hover:opacity-90"
                          style={{
                            backgroundColor: palette.surface,
                            border: `1px solid ${palette.border}`,
                            color: palette.text,
                          }}
                        >
                          {chip}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              aiMessages.map((msg) => (
                <div key={msg.id} className={msg.role === 'user' ? 'flex justify-end' : 'flex items-start gap-2.5'}>
                  {msg.role === 'assistant' && (
                    <span
                      className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full"
                      style={{ backgroundColor: palette.accent, color: palette.bg }}
                    >
                      <Sparkles className="h-3 w-3" />
                    </span>
                  )}
                  <div
                    className={msg.role === 'user' ? 'max-w-[85%] rounded-lg px-3 py-2 text-xs' : 'min-w-0 flex-1 text-xs'}
                    style={{
                      backgroundColor: msg.role === 'user' ? hexWithAlpha(palette.surface, 0.9) : 'transparent',
                      border: msg.role === 'user' ? `1px solid ${palette.border}` : undefined,
                      color: palette.text,
                    }}
                  >
                    {msg.role === 'assistant' ? (
                      <MarkdownRenderer
                        content={msg.content}
                        palette={palette}
                        notes={notes}
                        onOpenWikilink={onOpenWikilink}
                        fontSize={13}
                      />
                    ) : (
                      msg.content
                    )}
                  </div>
                </div>
              ))
            )}

            {loading && (
              <div className="flex items-center gap-2 text-xs" style={{ color: palette.muted }}>
                <Sparkles className="h-3.5 w-3.5 animate-pulse" style={{ color: palette.accent }} />
                Thinking...
              </div>
            )}
            {error && (
              <div
                className="rounded px-3 py-2 text-xs"
                style={{
                  backgroundColor: hexWithAlpha('#EF4444', 0.14),
                  color: '#FCA5A5',
                  border: '1px solid rgba(239,68,68,0.35)',
                }}
              >
                {error}
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          <div
            className="p-3"
            style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.7)}` }}
          >
            <div
              className="flex items-end gap-2 rounded-lg p-2"
              style={{
                backgroundColor: palette.surface,
                border: `1px solid ${palette.border}`,
              }}
            >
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
                placeholder="Ask anything about your notes..."
                className="max-h-28 flex-1 resize-none bg-transparent text-xs outline-none"
                style={{ color: palette.text }}
              />
              <button
                type="button"
                disabled={loading || !prompt.trim()}
                onClick={() => void sendAiPrompt()}
                className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md transition-opacity disabled:opacity-40"
                style={{ backgroundColor: palette.accent, color: palette.bg }}
              >
                <ArrowUp className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="mt-1.5 text-[10px]" style={{ color: palette.muted }}>
              Enter to send · Shift+Enter for newline
            </div>
          </div>
        </div>
      )}

      {/* BACKLINKS & OUTGOING TAB */}
      {activeTab === 'backlinks' && (
        <div className="flex-1 space-y-5 overflow-y-auto p-4 text-xs">
          <div>
            <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider" style={{ color: palette.muted }}>
              Incoming Backlinks ({backlinks.length})
            </div>
            {backlinks.length === 0 ? (
              <div className="rounded p-3 text-[11px]" style={{ backgroundColor: palette.surface, color: palette.muted }}>
                No other notes reference this document yet.
              </div>
            ) : (
              <div className="space-y-2">
                {backlinks.map((bl, idx) => (
                  <button
                    key={`${bl.noteId}_${idx}`}
                    type="button"
                    onClick={() => onOpenNoteById(bl.noteId)}
                    className="block w-full cursor-pointer rounded-md p-2.5 text-left transition-colors"
                    style={{
                      backgroundColor: palette.surface,
                      border: `1px solid ${hexWithAlpha(palette.border, 0.7)}`,
                    }}
                  >
                    <div className="flex items-center justify-between font-medium" style={{ color: palette.accent }}>
                      <span className="truncate">{bl.noteTitle}</span>
                      <span className="text-[10px]" style={{ color: palette.muted }}>
                        Ln {bl.lineNumber}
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
            <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider" style={{ color: palette.muted }}>
              Outgoing Wikilinks ({outgoing.length})
            </div>
            {outgoing.length === 0 ? (
              <div className="rounded p-3 text-[11px]" style={{ backgroundColor: palette.surface, color: palette.muted }}>
                Type <code>[[</code> inside the editor to link another document.
              </div>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {outgoing.map((link) => (
                  <button
                    key={link.target}
                    type="button"
                    onClick={() => onOpenWikilink(link.target)}
                    className="cursor-pointer rounded px-2.5 py-1 text-[11px] transition-opacity hover:opacity-85"
                    style={{
                      backgroundColor: hexWithAlpha(palette.accent, 0.14),
                      color: palette.accent,
                      border: `1px solid ${hexWithAlpha(palette.accent, 0.35)}`,
                    }}
                  >
                    [[{link.alias || link.target}]]
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* OUTLINE TAB */}
      {activeTab === 'outline' && (
        <div className="flex-1 overflow-y-auto p-4 text-xs">
          <div className="mb-3 text-[11px] font-semibold uppercase tracking-wider" style={{ color: palette.muted }}>
            Document Headings ({outline.length})
          </div>
          {outline.length === 0 ? (
            <div className="rounded p-3 text-[11px]" style={{ backgroundColor: palette.surface, color: palette.muted }}>
              Add Markdown headings (#, ##, ###) to populate the outline.
            </div>
          ) : (
            <div className="space-y-1">
              {outline.map((h, idx) => (
                <button
                  key={`${h.lineIndex}_${idx}`}
                  type="button"
                  onClick={() => onJumpToOffset(h.charOffset)}
                  className="flex w-full cursor-pointer items-center justify-between rounded px-2 py-1.5 text-left transition-colors hover:opacity-90"
                  style={{
                    paddingLeft: `${(h.level - 1) * 14 + 8}px`,
                    color: h.level === 1 ? palette.accent : palette.text,
                    backgroundColor: hexWithAlpha(palette.surface, 0.35),
                  }}
                >
                  <span className="truncate">{h.text}</span>
                  <span className="ml-2 text-[10px]" style={{ color: palette.muted }}>
                    L{h.lineIndex + 1}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </aside>
  );
};
