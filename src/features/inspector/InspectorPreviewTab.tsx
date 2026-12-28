/**
 * @file src/features/inspector/InspectorPreviewTab.tsx
 * @description Preview tab for RightInspector supporting Markdown documents, live `init.lua`
 * diagnostics/keymaps inspection, and comment `[[wikilink]]` previews.
 * @calledBy src/components/RightInspector.tsx
 */
import React from 'react';
import { AlertTriangle, CheckCircle2, Code2, RefreshCw } from 'lucide-react';
import { CustomKeymap, FileWithPath, LuaDiagnostic, ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { MarkdownRenderer } from '../../utils/markdown';
import { extractFileWikilinks, resolveFileWikilink } from '../../utils/workspace';

type ExtractedWikilink = ReturnType<typeof extractFileWikilinks>[number];

interface InspectorPreviewTabProps {
  activeFile: FileWithPath | null;
  accessibleFiles: FileWithPath[];
  outgoing: ExtractedWikilink[];
  palette: ThemePalette;
  fontSize: number;
  customKeymaps: CustomKeymap[];
  luaDiagnostics: LuaDiagnostic[];
  onOpenWikilink: (target: string) => void;
  onToggleCheckbox: (lineIndex: number) => void;
  onApplyLuaConfig: () => void;
}

export const InspectorPreviewTab: React.FC<InspectorPreviewTabProps> = React.memo(({
  activeFile,
  accessibleFiles,
  outgoing,
  palette,
  fontSize,
  customKeymaps,
  luaDiagnostics,
  onOpenWikilink,
  onToggleCheckbox,
  onApplyLuaConfig,
}) => {
  return (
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
              style={{
                backgroundColor: palette.surface,
                border: `1px solid ${hexWithAlpha(palette.border, 0.7)}`,
                color: '#10B981',
              }}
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
                  style={{
                    backgroundColor: palette.surface,
                    border: `1px solid ${hexWithAlpha(palette.border, 0.7)}`,
                    color: '#F59E0B',
                  }}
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
                  style={{
                    backgroundColor: palette.surface,
                    border: `1px solid ${hexWithAlpha(palette.border, 0.6)}`,
                  }}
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
                          <pre
                            className="m-0 overflow-x-auto font-mono text-[11px] leading-relaxed"
                            style={{ color: palette.text }}
                          >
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
  );
});
InspectorPreviewTab.displayName = 'InspectorPreviewTab';
