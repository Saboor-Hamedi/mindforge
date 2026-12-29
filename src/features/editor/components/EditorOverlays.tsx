/**
 * @file src/features/editor/components/EditorOverlays.tsx
 * @description Floating popovers & inline overlays for CodeEditor:
 * Autocomplete popup, Quick Fix menu (Ctrl+.), LSP Hover card, Wikilink preview popover,
 * File History/Diff overlay, Symbol References Peek panel, and Neovim showCmd HUD.
 * @calledBy src/components/CodeEditor.tsx
 */
import React from 'react';
import { X } from 'lucide-react';
import { AppSettings, CompletionItem, FileWithPath, ThemePalette } from '../../../types';
import { hexWithAlpha } from '../../../data/themes';
import { QuickFixAction } from '../../../utils/completionEngine';
import { VimState } from '../../../utils/vimEngine';
import { FileSnapshot } from '../../../utils/fileHistory';
import { SymbolLocation } from '../../../utils/symbolNav';
import { ActivePopoverState, WikilinkPopover } from '../../../components/WikilinkPopover';
import { DiffHistoryPanel } from '../../../components/DiffHistoryPanel';
import {
  AutocompleteState,
  LspHoverCardState,
  QuickFixMenuState,
  RenameSymbolState,
} from '../hooks/useEditorIntelligence';
import { formatKeyComboDisplay } from '../../../utils/vscodeImport';
import { getTokenColor, tokenizeDocument } from '../../../utils/syntaxHighlighter';

interface EditorOverlaysProps {
  file: FileWithPath;
  files: FileWithPath[];
  settings: AppSettings;
  palette: ThemePalette;
  vim: VimState;
  showMinimap: boolean;
  autocomplete: AutocompleteState | null;
  autocompletePos: { left: number; top: number };
  autocompleteItems: CompletionItem[];
  autocompleteListRef: React.MutableRefObject<HTMLDivElement | null>;
  applyAutocompleteItem: (item: CompletionItem) => void;
  quickFixMenu: QuickFixMenuState | null;
  applyQuickFix: (action: QuickFixAction) => void;
  renameState: RenameSymbolState | null;
  onChangeRenameValue: (next: string) => void;
  onSubmitRename: (next: string) => void;
  onCloseRename: () => void;
  lspHoverCard: LspHoverCardState | null;
  onCloseLspHover: () => void;
  popover: ActivePopoverState | null;
  onCancelHidePopover: () => void;
  onScheduleHidePopover: () => void;
  onClosePopover: () => void;
  onOpenWikilink: (target: string) => void;
  onSplitFile: (file: FileWithPath) => void;
  historyOpen: boolean;
  snapshots?: FileSnapshot[];
  onSaveSnapshot?: (label?: string) => void;
  onRestoreSnapshot?: (content: string, label: string) => void;
  onCloseHistory: () => void;
  referencesPeek?: { symbol: string; title: string; items: SymbolLocation[] } | null;
  onJumpToSymbolLocation?: (loc: SymbolLocation) => void;
  onCloseReferencesPeek?: () => void;
  onFocusEditor: () => void;
}

function parseHoverSegments(raw: string): Array<{ kind: 'code' | 'text'; lang?: string; content: string }> {
  const segments: Array<{ kind: 'code' | 'text'; lang?: string; content: string }> = [];
  const fenceRe = /```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  while ((match = fenceRe.exec(raw)) !== null) {
    if (match.index > lastIdx) {
      const prose = raw.slice(lastIdx, match.index).trim();
      if (prose) segments.push({ kind: 'text', content: prose });
    }
    const code = match[2].trim();
    if (code) {
      segments.push({ kind: 'code', lang: match[1] || undefined, content: code });
    }
    lastIdx = match.index + match[0].length;
  }
  if (lastIdx < raw.length) {
    const tail = raw.slice(lastIdx).trim();
    if (tail) segments.push({ kind: 'text', content: tail });
  }
  return segments.length > 0 ? segments : [{ kind: 'code', content: raw.trim() }];
}

const COMPLETION_KIND_META: Record<
  CompletionItem['kind'],
  { badge: string; color: string; label: string }
> = {
  function: { badge: 'fn', color: '#A78BFA', label: 'Function' },
  method: { badge: 'mt', color: '#C084FC', label: 'Method' },
  class: { badge: 'cl', color: '#F59E0B', label: 'Class' },
  module: { badge: 'md', color: '#38BDF8', label: 'Module' },
  keyword: { badge: 'kw', color: '#60A5FA', label: 'Keyword' },
  variable: { badge: 'vr', color: '#2DD4BF', label: 'Variable' },
  type: { badge: 'ty', color: '#4ADE80', label: 'Type' },
  property: { badge: 'pr', color: '#FB923C', label: 'Property' },
  snippet: { badge: 'sn', color: '#F472B6', label: 'Snippet' },
  wikilink: { badge: 'lk', color: '#94A3B8', label: 'Link' },
};

const HEX_COLOR_RE = /#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/;

function extractHexSwatch(item: CompletionItem): string | null {
  const fromLabel = item.label.match(HEX_COLOR_RE);
  if (fromLabel) return fromLabel[0];
  const fromDetail = item.detail?.match(HEX_COLOR_RE);
  if (fromDetail) return fromDetail[0];
  return null;
}

function renderHighlightedLabel(label: string, query: string, accent: string): React.ReactNode {
  const q = query.trim();
  if (!q) return label;
  const idx = label.toLowerCase().indexOf(q.toLowerCase());
  if (idx === -1) return label;
  return (
    <>
      {label.slice(0, idx)}
      <span className="font-semibold" style={{ color: accent }}>
        {label.slice(idx, idx + q.length)}
      </span>
      {label.slice(idx + q.length)}
    </>
  );
}

export const EditorOverlays: React.FC<EditorOverlaysProps> = ({
  file,
  files,
  settings,
  palette,
  vim,
  showMinimap,
  autocomplete,
  autocompletePos,
  autocompleteItems,
  autocompleteListRef,
  applyAutocompleteItem,
  quickFixMenu,
  applyQuickFix,
  renameState,
  onChangeRenameValue,
  onSubmitRename,
  onCloseRename,
  lspHoverCard,
  onCloseLspHover,
  popover,
  onCancelHidePopover,
  onScheduleHidePopover,
  onClosePopover,
  onOpenWikilink,
  onSplitFile,
  historyOpen,
  snapshots,
  onSaveSnapshot,
  onRestoreSnapshot,
  onCloseHistory,
  referencesPeek,
  onJumpToSymbolLocation,
  onCloseReferencesPeek,
  onFocusEditor,
}) => {
  const renameInputRef = React.useRef<HTMLInputElement | null>(null);
  const hoverCardRef = React.useRef<HTMLDivElement | null>(null);
  const renameKeyLabel = React.useMemo(() => {
    const found = settings.keybindings.find((k) => k.id === 'renameSymbol');
    return found?.keys ? formatKeyComboDisplay(found.keys) : 'F2';
  }, [settings.keybindings]);

  // Dismiss LSP hover card cleanly on Escape or clicking anywhere outside the card
  React.useEffect(() => {
    if (!lspHoverCard) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCloseLspHover();
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      if (hoverCardRef.current && !hoverCardRef.current.contains(e.target as Node)) {
        onCloseLspHover();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('mousedown', onMouseDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('mousedown', onMouseDown, true);
    };
  }, [lspHoverCard, onCloseLspHover]);

  React.useEffect(() => {
    if (!renameState) return;
    const raf = window.requestAnimationFrame(() => {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [renameState?.oldName, renameState?.offset]);

  return (
    <>
      {/* Autocomplete Popover (instant local + live native Rust LSP merged) */}
      {autocomplete && autocompleteItems.length > 0 && (() => {
        const clampedIdx = Math.min(autocomplete.selectedIdx, autocompleteItems.length - 1);
        const activeItem = autocompleteItems[clampedIdx];
        const activeMeta = COMPLETION_KIND_META[activeItem.kind] ?? COMPLETION_KIND_META.keyword;
        const activeSwatch = extractHexSwatch(activeItem);
        const showPreview = Boolean(
          activeItem.documentation ||
            activeItem.autoImportText ||
            (activeItem.detail && activeItem.detail.length > 18)
        );
        const isCodeDoc = Boolean(
          activeItem.documentation &&
            (activeItem.kind === 'snippet' ||
              activeItem.documentation.includes('\n') ||
              activeItem.documentation.includes('<!DOCTYPE'))
        );
        return (
          <div
            onMouseDown={(e) => e.preventDefault()}
            className="mf-tooltip-pop absolute z-35 flex flex-col overflow-hidden rounded-[8px]"
            style={{
              left: `${autocompletePos.left}px`,
              top: `${autocompletePos.top}px`,
              backgroundColor: palette.sidebarBg,
              border: `1px solid ${hexWithAlpha(palette.border, 0.78)}`,
              boxShadow: palette.isLight
                ? '0 12px 32px rgba(15, 23, 42, 0.18)'
                : '0 18px 44px rgba(0, 0, 0, 0.6)',
            }}
          >
            <div className="flex">
              {/* Completion list — keep <button> rows as direct children for scrollIntoView */}
              <div ref={autocompleteListRef} className="max-h-60 w-[308px] overflow-y-auto py-1 sm:w-[336px]">
                {autocompleteItems.map((item, idx) => {
                  const selected = idx === clampedIdx;
                  const meta = COMPLETION_KIND_META[item.kind] ?? COMPLETION_KIND_META.keyword;
                  const swatch = extractHexSwatch(item);
                  const detailText = item.detail?.trim() || meta.label;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        applyAutocompleteItem(item);
                      }}
                      className="flex w-full cursor-pointer items-center gap-2 px-2 py-[5px] text-left transition-colors"
                      style={{
                        backgroundColor: selected ? hexWithAlpha(palette.accent, 0.18) : 'transparent',
                        color: selected ? palette.text : hexWithAlpha(palette.text, 0.88),
                        boxShadow: selected ? `inset 2px 0 0 ${palette.accent}` : 'none',
                      }}
                    >
                      {swatch ? (
                        <span
                          aria-hidden="true"
                          className="h-3.5 w-3.5 shrink-0 rounded-[3px]"
                          style={{
                            backgroundColor: swatch,
                            border: `1px solid ${hexWithAlpha(palette.border, 0.8)}`,
                          }}
                        />
                      ) : (
                        <span
                          aria-hidden="true"
                          className="flex h-[18px] w-[20px] shrink-0 items-center justify-center rounded-[4px] font-mono text-[9.5px] font-semibold lowercase"
                          style={{
                            color: meta.color,
                            backgroundColor: hexWithAlpha(meta.color, 0.14),
                          }}
                        >
                          {meta.badge}
                        </span>
                      )}
                      <span className="min-w-0 flex-1 truncate font-mono text-[12px] font-medium">
                        {renderHighlightedLabel(item.label, autocomplete.query, palette.accent)}
                      </span>
                      <span
                        className="max-w-[132px] shrink truncate text-right font-sans text-[10.5px]"
                        style={{ color: selected ? hexWithAlpha(palette.text, 0.72) : hexWithAlpha(palette.muted, 0.78) }}
                      >
                        {detailText}
                      </span>
                    </button>
                  );
                })}
              </div>

              {showPreview && (
                <div
                  className={`hidden max-h-64 flex-col gap-1.5 overflow-y-auto px-3 py-2.5 sm:flex ${isCodeDoc ? 'w-80' : 'w-64'}`}
                  style={{
                    borderLeft: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
                    backgroundColor: hexWithAlpha(palette.bg, palette.isLight ? 0.55 : 0.35),
                  }}
                >
                  <div className="flex items-center gap-1.5">
                    {activeSwatch ? (
                      <span
                        className="h-3 w-3 shrink-0 rounded-[3px]"
                        style={{
                          backgroundColor: activeSwatch,
                          border: `1px solid ${hexWithAlpha(palette.border, 0.8)}`,
                        }}
                      />
                    ) : (
                      <span
                        className="rounded-[4px] px-1.5 py-0.5 font-mono text-[9.5px] font-semibold"
                        style={{
                          color: activeMeta.color,
                          backgroundColor: hexWithAlpha(activeMeta.color, 0.14),
                        }}
                      >
                        {activeMeta.label}
                      </span>
                    )}
                    <span className="truncate font-mono text-[11.5px] font-semibold" style={{ color: palette.text }}>
                      {activeItem.label}
                    </span>
                  </div>
                  {activeItem.detail && (
                    <div className="font-sans text-[11px] leading-snug" style={{ color: hexWithAlpha(palette.text, 0.82) }}>
                      {activeItem.detail}
                    </div>
                  )}
                  {activeItem.documentation && (
                    isCodeDoc ? (
                      <pre
                        className="m-0 overflow-x-auto whitespace-pre bg-transparent p-0 font-mono text-[10.5px] leading-[1.52]"
                        style={{ color: hexWithAlpha(palette.text, 0.9) }}
                      >
                        <code>
                          {(() => {
                            const doc = activeItem.documentation;
                            const inferredLang =
                              doc.includes('<!DOCTYPE') || /^\s*<[a-zA-Z!]/.test(doc)
                                ? 'html'
                                : file.language;
                            const lines = tokenizeDocument(doc, inferredLang, true);
                            return lines.map((lineTokens, lIdx) => (
                              <React.Fragment key={lIdx}>
                                {lineTokens.map((tok, tIdx) => (
                                  <span
                                    key={tIdx}
                                    style={{ color: getTokenColor(tok.kind, palette) }}
                                  >
                                    {tok.value}
                                  </span>
                                ))}
                                {lIdx < lines.length - 1 ? '\n' : ''}
                              </React.Fragment>
                            ));
                          })()}
                        </code>
                      </pre>
                    ) : (
                      <div className="font-sans text-[11px] leading-relaxed" style={{ color: palette.muted }}>
                        {activeItem.documentation}
                      </div>
                    )
                  )}
                  {activeItem.autoImportText && (
                    <div
                      className="mt-0.5 rounded-[4px] px-2 py-1 font-mono text-[10px]"
                      style={{
                        color: palette.accent,
                        backgroundColor: hexWithAlpha(palette.accent, 0.1),
                        border: `1px solid ${hexWithAlpha(palette.accent, 0.25)}`,
                      }}
                    >
                      Auto-import: {activeItem.autoImportText}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Slim keyboard hint footer */}
            <div
              className="flex items-center justify-between px-2.5 py-1 font-sans text-[10px]"
              style={{
                borderTop: `1px solid ${hexWithAlpha(palette.border, 0.42)}`,
                backgroundColor: hexWithAlpha(palette.bg, palette.isLight ? 0.65 : 0.42),
                color: hexWithAlpha(palette.muted, 0.8),
              }}
            >
              <span>↑↓ navigate · Tab/Enter accept · Esc close</span>
              <span className="font-mono tabular-nums opacity-85">
                {clampedIdx + 1}/{autocompleteItems.length}
              </span>
            </div>
          </div>
        );
      })()}

      {/* Quick Fix Menu (Ctrl+.) */}
      {quickFixMenu && quickFixMenu.actions.length > 0 && (
        <div
          onMouseDown={(e) => e.preventDefault()}
          className="mf-tooltip-pop absolute z-35 w-72 overflow-hidden rounded-[6px] py-1"
          style={{
            left: `${quickFixMenu.left}px`,
            top: `${quickFixMenu.top}px`,
            backgroundColor: palette.sidebarBg,
            border: `1px solid ${hexWithAlpha(palette.border, 0.72)}`,
            boxShadow: palette.isLight
              ? '0 10px 28px rgba(15, 23, 42, 0.16)'
              : '0 14px 36px rgba(0, 0, 0, 0.55)',
          }}
        >
          {quickFixMenu.actions.map((action, idx) => (
            <button
              key={action.id}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                applyQuickFix(action);
              }}
              className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-1.5 text-left text-[11.5px]"
              style={{
                backgroundColor: idx === quickFixMenu.selectedIdx ? hexWithAlpha(palette.accent, 0.16) : 'transparent',
                color: palette.text,
              }}
            >
              <span className="truncate">{action.title}</span>
              <span className="shrink-0 font-mono text-[9.5px] uppercase opacity-60" style={{ color: palette.muted }}>
                {action.detail}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Inline Rename Symbol Popover (LSP / dynamic keybinding, default F2) */}
      {renameState && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSubmitRename(renameState.newName);
          }}
          className="mf-tooltip-pop absolute z-40 w-72 rounded-[8px] p-2"
          style={{
            left: `${renameState.left}px`,
            top: `${renameState.top}px`,
            backgroundColor: palette.sidebarBg,
            border: `1px solid ${hexWithAlpha(palette.accent, 0.55)}`,
            boxShadow: palette.isLight
              ? '0 14px 32px rgba(15, 23, 42, 0.16)'
              : '0 18px 40px rgba(0, 0, 0, 0.58)',
          }}
        >
          <div className="mb-1.5 flex items-center justify-between px-0.5 text-[10px]">
            <span className="font-mono uppercase tracking-wider" style={{ color: palette.muted }}>
              Rename <span style={{ color: palette.text }}>{renameState.oldName}</span>
            </span>
            <span className="font-mono opacity-65" style={{ color: palette.muted }}>
              {renameKeyLabel}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <input
              ref={renameInputRef}
              value={renameState.newName}
              disabled={renameState.submitting}
              onChange={(e) => onChangeRenameValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  onCloseRename();
                  onFocusEditor();
                }
              }}
              className="min-w-0 flex-1 rounded-[5px] px-2 py-1 font-mono text-[12px] outline-none"
              style={{
                backgroundColor: palette.bg,
                color: palette.text,
                border: `1px solid ${hexWithAlpha(renameState.error ? '#FB7185' : palette.border, 0.72)}`,
              }}
              placeholder="New symbol name"
              aria-label="New symbol name"
            />
            <button
              type="submit"
              disabled={renameState.submitting}
              className="shrink-0 cursor-pointer rounded-[5px] px-2.5 py-1 text-[11px] font-medium transition-opacity hover:opacity-90 disabled:opacity-50"
              style={{ backgroundColor: palette.accent, color: '#0B0F17' }}
            >
              {renameState.submitting ? '…' : 'Rename'}
            </button>
          </div>
          {renameState.error && (
            <p className="mt-1 px-0.5 text-[10.5px]" style={{ color: '#FB7185' }}>
              {renameState.error}
            </p>
          )}
        </form>
      )}

      {/* Sleek Flat LSP Hover Card (K / mouse hover) */}
      {lspHoverCard && (
        <div
          ref={hoverCardRef}
          data-lsp-hover-card="true"
          className="mf-tooltip-pop absolute z-35 max-h-[210px] max-w-[380px] overflow-y-auto rounded-[6px] px-3 py-2 text-[11.5px] leading-relaxed"
          style={{
            left: `${lspHoverCard.left}px`,
            top: `${lspHoverCard.top}px`,
            backgroundColor: palette.sidebarBg,
            border: `1px solid ${hexWithAlpha(palette.border, 0.72)}`,
            boxShadow: palette.isLight
              ? '0 10px 28px rgba(15, 23, 42, 0.14)'
              : '0 12px 32px rgba(0, 0, 0, 0.5)',
            color: palette.text,
          }}
        >
          <div className="mb-1 flex items-center justify-between gap-3">
            <span className="font-mono text-[9.5px] uppercase tracking-wider" style={{ color: palette.muted }}>
              {lspHoverCard.serverId || 'LSP'}
            </span>
            <button
              type="button"
              onClick={onCloseLspHover}
              className="flex h-4 w-4 cursor-pointer items-center justify-center rounded opacity-60 hover:opacity-100"
              style={{ color: palette.muted }}
              aria-label="Close hover"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
          <div className="space-y-1.5">
            {parseHoverSegments(lspHoverCard.text).map((seg, i) =>
              seg.kind === 'code' ? (
                <pre
                  key={i}
                  className="overflow-x-auto whitespace-pre-wrap break-words rounded-[4px] px-2 py-1.5 font-mono text-[11px] leading-[1.45]"
                  style={{
                    backgroundColor: hexWithAlpha(palette.bg, 0.72),
                    border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
                    color: palette.highlight,
                  }}
                >
                  {seg.content}
                </pre>
              ) : (
                <p
                  key={i}
                  className="whitespace-pre-wrap break-words text-[11.5px] leading-[1.45]"
                  style={{
                    color: hexWithAlpha(palette.text, 0.88),
                    fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
                  }}
                >
                  {seg.content.replace(/`([^`]+)`/g, '$1')}
                </p>
              )
            )}
          </div>
        </div>
      )}

      {/* Floating Comment & Markdown Wikilink Preview Popover */}
      <WikilinkPopover
        popover={popover}
        files={files}
        palette={palette}
        fontFamily={settings.fontFamily}
        onMouseEnter={onCancelHidePopover}
        onMouseLeave={onScheduleHidePopover}
        onOpenTarget={onOpenWikilink}
        onSplitTarget={onSplitFile}
        onClose={onClosePopover}
      />

      {/* Inline File History & Diff Overlay */}
      {historyOpen && onRestoreSnapshot && (
        <DiffHistoryPanel
          fileName={file.name}
          language={file.language}
          currentContent={file.content}
          snapshots={snapshots ?? []}
          palette={palette}
          fontFamily={settings.fontFamily}
          onSaveSnapshot={(label) => onSaveSnapshot?.(label)}
          onRestoreSnapshot={(content, label) => {
            onRestoreSnapshot(content, label);
          }}
          onClose={onCloseHistory}
        />
      )}

      {/* Inline Symbol Definitions & References Peek Panel (F12 / Shift+F12) */}
      {referencesPeek && (
        <div
          className="mf-tooltip-pop absolute right-5 bottom-5 left-5 z-35 flex max-h-64 flex-col overflow-hidden rounded-xl backdrop-blur-md"
          style={{
            backgroundColor: hexWithAlpha(palette.sidebarBg, 0.96),
            border: `1px solid ${hexWithAlpha(palette.border, 0.72)}`,
            boxShadow: palette.isLight
              ? '0 18px 42px rgba(15, 23, 42, 0.18)'
              : '0 22px 52px rgba(0, 0, 0, 0.62)',
            fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
          }}
        >
          <div
            className="flex shrink-0 items-center justify-between gap-2 px-3.5 py-2 text-[11px]"
            style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.45)}` }}
          >
            <div className="flex min-w-0 items-center gap-2">
              <span className="font-semibold" style={{ color: palette.text }}>
                {referencesPeek.title}
              </span>
              <span
                className="rounded px-1.5 py-0.5 font-mono text-[10px] tabular-nums"
                style={{
                  backgroundColor: hexWithAlpha(palette.accent, 0.14),
                  color: palette.accent,
                }}
              >
                {referencesPeek.items.length}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                onCloseReferencesPeek?.();
                onFocusEditor();
              }}
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md opacity-70 transition-opacity hover:opacity-100"
              style={{ color: palette.muted }}
              data-tooltip="Close peek (Esc)"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="overflow-y-auto py-1">
            {referencesPeek.items.map((item, idx) => (
              <button
                key={`${item.fileId}_${item.line}_${item.col}_${idx}`}
                type="button"
                onClick={() => {
                  onJumpToSymbolLocation?.(item);
                  onCloseReferencesPeek?.();
                }}
                className="flex w-full cursor-pointer items-center justify-between gap-3 px-3.5 py-1.5 text-left transition-colors hover:bg-[var(--mf-hover)]"
              >
                <div className="flex min-w-0 items-center gap-2">
                  {item.isDefinition && (
                    <span
                      className="shrink-0 rounded px-1 py-0.5 font-mono text-[9px] font-bold tracking-wide"
                      style={{
                        backgroundColor: hexWithAlpha(palette.accent, 0.18),
                        color: palette.accent,
                      }}
                    >
                      DEF
                    </span>
                  )}
                  <span className="shrink-0 font-mono text-[11px] font-medium" style={{ color: palette.text }}>
                    {item.filePath}:{item.line}
                  </span>
                </div>
                <span className="truncate font-mono text-[11px]" style={{ color: palette.muted }}>
                  {item.preview}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Borderless Neovim showCmd HUD */}
      {settings.showCmdHud && (vim.pending || vim.lastHudKey) && (
        <div
          className="pointer-events-none absolute bottom-4 z-30 flex items-center gap-2 rounded-[5px] px-3 py-1.5 text-xs"
          style={{
            right: showMinimap ? '84px' : '16px',
            backgroundColor: hexWithAlpha(palette.surface, 0.94),
            boxShadow: '0 8px 22px -6px rgba(0, 0, 0, 0.5)',
            color: palette.text,
          }}
        >
          <span className="text-[10.5px] uppercase tracking-wider" style={{ color: palette.muted }}>
            {vim.subMode.replace('_', '-')}
          </span>
          <span className="font-mono text-[12px] font-semibold" style={{ color: palette.accent }}>
            {vim.pending || vim.lastHudKey}
          </span>
        </div>
      )}
    </>
  );
};
