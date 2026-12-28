/**
 * @file src/components/setting/tabs/SettingExclusions.tsx
 * @description Exclusions tab inside SettingPanel: dimmed hidden files/folders excluded from Search & AI,
 * with direct workspace file/folder Hide/Show parity (click or right-click) matching Explorer.
 */
import React, { useMemo, useState } from 'react';
import { Check, Eye, EyeOff, FileText, Folder, Search, X } from 'lucide-react';
import { AppSettings, ThemePalette, WorkspaceNode } from '../../../types';
import { hexWithAlpha } from '../../../data/themes';
import {
  DEFAULT_EXCLUDE_PATTERNS,
  filterWorkspaceUserNodes,
  isPathExcluded,
  PRESET_EXCLUDE_PATTERNS,
} from '../../../utils/excludeFilter';
import { buildNodePathMap } from '../../../utils/workspace';
import { SettingGroup, settingButtonStyle } from '../SettingPrimitives';

interface SettingExclusionsProps {
  settings: AppSettings;
  allNodes?: WorkspaceNode[];
  hiddenCount: number;
  customExcludeDraft: string;
  palette: ThemePalette;
  onCustomDraftChange: (next: string) => void;
  onTogglePattern: (pattern: string) => void;
  onToggleWorkspacePath: (relPath: string, isCurrentlyExcluded: boolean) => void;
  onAddCustomPattern: () => void;
  onResetDefaults: (defaults: string[]) => void;
}

const normalizeRule = (raw: string) =>
  raw.trim().replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '').toLowerCase();

export const SettingExclusions: React.FC<SettingExclusionsProps> = ({
  settings,
  allNodes = [],
  hiddenCount,
  customExcludeDraft,
  palette,
  onCustomDraftChange,
  onTogglePattern,
  onToggleWorkspacePath,
  onAddCustomPattern,
  onResetDefaults,
}) => {
  const [nodeFilter, setNodeFilter] = useState('');
  const [onlyHidden, setOnlyHidden] = useState(false);

  const excludePatterns = settings.excludePatterns ?? [];

  const customPatterns = excludePatterns.filter(
    (p) => !PRESET_EXCLUDE_PATTERNS.some((pr) => normalizeRule(pr.pattern) === normalizeRule(p))
  );

  const workspaceEntries = useMemo(() => {
    if (allNodes.length === 0) return [];
    const pathMap = buildNodePathMap(allNodes);
    const userNodes = filterWorkspaceUserNodes(allNodes, pathMap);
    const q = nodeFilter.trim().toLowerCase();
    const mapped = userNodes
      .map((node) => {
        const relPath = (pathMap.get(node.id) ?? node.name).replace(/\\/g, '/');
        const excluded = isPathExcluded(relPath, excludePatterns);
        return {
          id: node.id,
          name: node.name,
          kind: node.kind,
          relPath,
          excluded,
        };
      })
      .filter((item) => {
        if (onlyHidden && !item.excluded) return false;
        if (!q) return true;
        return item.relPath.toLowerCase().includes(q) || item.name.toLowerCase().includes(q);
      });

    mapped.sort((a, b) => {
      if (a.excluded !== b.excluded) return a.excluded ? -1 : 1;
      if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
      return a.relPath.localeCompare(b.relPath);
    });
    return mapped.slice(0, 120);
  }, [allNodes, excludePatterns, nodeFilter, onlyHidden]);

  return (
    <div>
      <div
        className="mb-3 flex items-center justify-between gap-3 rounded-[5px] px-4 py-3 text-[12px]"
        style={{
          backgroundColor: hexWithAlpha(palette.surface, 0.36),
          border: `1px solid ${hexWithAlpha(palette.border, 0.3)}`,
          color: hexWithAlpha(palette.text, 0.72),
        }}
      >
        <div className="flex items-center gap-2">
          <EyeOff className="h-3.5 w-3.5 shrink-0 opacity-65" style={{ color: palette.muted }} />
          <span>
            Click or right-click any file or folder below (or in Explorer) to dim &amp; hide it from Search, Graph, and AI.
          </span>
        </div>
        <span className="shrink-0 font-mono text-[11.5px] font-semibold tabular-nums opacity-75" style={{ color: palette.muted }}>
          {hiddenCount} hidden
        </span>
      </div>

      <SettingGroup label="Common Presets" palette={palette}>
        <div className="flex flex-wrap gap-2 p-4">
          {PRESET_EXCLUDE_PATTERNS.map((preset) => {
            const active = excludePatterns.some(
              (p) => normalizeRule(p) === normalizeRule(preset.pattern)
            );
            return (
              <button
                key={preset.pattern}
                type="button"
                onClick={() => onTogglePattern(preset.pattern)}
                title={preset.description}
                className="flex cursor-pointer items-center gap-1.5 rounded-[5px] px-2.5 py-1.5 text-[11.5px] font-medium transition-all hover:bg-[var(--mf-hover-strong)]"
                style={{
                  backgroundColor: active
                    ? hexWithAlpha(palette.surface, 0.42)
                    : palette.bg,
                  border: `1px solid ${
                    active
                      ? hexWithAlpha(palette.border, 0.28)
                      : hexWithAlpha(palette.border, 0.34)
                  }`,
                  color: active ? hexWithAlpha(palette.text, 0.68) : hexWithAlpha(palette.text, 0.8),
                  opacity: active ? 0.72 : 1,
                }}
              >
                {active && <Check className="h-3 w-3 opacity-70" style={{ color: palette.muted }} />}
                <span>{preset.pattern}</span>
              </button>
            );
          })}
        </div>
      </SettingGroup>

      <SettingGroup label="Custom Patterns & Hidden Paths" palette={palette}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onAddCustomPattern();
          }}
          className="flex items-center gap-2 p-4"
        >
          <input
            value={customExcludeDraft}
            onChange={(e) => onCustomDraftChange(e.target.value)}
            placeholder="e.g. *.log, .cache, src/secrets.ts"
            className="flex-1 rounded-[5px] px-3 py-1.5 font-mono text-[12px] outline-none"
            style={{
              backgroundColor: palette.bg,
              border: `1px solid ${hexWithAlpha(palette.border, 0.42)}`,
              color: palette.text,
            }}
          />
          <button
            type="submit"
            className="cursor-pointer rounded-[5px] px-3.5 py-1.5 text-[12px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)]"
            style={{
              backgroundColor: hexWithAlpha(palette.surface, 0.72),
              border: `1px solid ${hexWithAlpha(palette.border, 0.42)}`,
              color: hexWithAlpha(palette.text, 0.88),
            }}
          >
            Add
          </button>
          <button
            type="button"
            onClick={() => onResetDefaults(DEFAULT_EXCLUDE_PATTERNS)}
            className="cursor-pointer rounded-[5px] px-3 py-1.5 text-[12px] font-medium"
            style={settingButtonStyle(palette)}
          >
            Defaults
          </button>
        </form>

        {customPatterns.length > 0 && (
          <div
            className="flex flex-wrap gap-1.5 px-4 pb-4 pt-2"
            style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.28)}` }}
          >
            {customPatterns.map((custom) => (
              <button
                key={custom}
                type="button"
                onClick={() => onTogglePattern(custom)}
                title="Click to remove exclusion"
                className="flex cursor-pointer items-center gap-1.5 rounded-[5px] px-2.5 py-1 font-mono text-[11px] font-medium transition-opacity hover:opacity-100"
                style={{
                  backgroundColor: hexWithAlpha(palette.surface, 0.44),
                  border: `1px solid ${hexWithAlpha(palette.border, 0.34)}`,
                  color: hexWithAlpha(palette.text, 0.72),
                  opacity: 0.78,
                }}
              >
                <span>{custom}</span>
                <X className="h-3 w-3 opacity-70" />
              </button>
            ))}
          </div>
        )}
      </SettingGroup>

      {allNodes.length > 0 && (
        <SettingGroup label="Project Files & Folders" palette={palette}>
          <div
            className="flex items-center gap-2 px-4 py-3"
            style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.26)}` }}
          >
            <div
              className="flex flex-1 items-center gap-2 rounded-[5px] px-2.5 py-1.5"
              style={{
                backgroundColor: palette.bg,
                border: `1px solid ${hexWithAlpha(palette.border, 0.38)}`,
              }}
            >
              <Search className="h-3.5 w-3.5 shrink-0 opacity-60" style={{ color: palette.muted }} />
              <input
                value={nodeFilter}
                onChange={(e) => setNodeFilter(e.target.value)}
                placeholder="Filter project files or folders to hide/show…"
                className="w-full bg-transparent text-[12px] outline-none"
                style={{ color: palette.text }}
              />
              {nodeFilter && (
                <button
                  type="button"
                  onClick={() => setNodeFilter('')}
                  className="cursor-pointer opacity-60 hover:opacity-100"
                  style={{ color: palette.muted }}
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => setOnlyHidden((v) => !v)}
              className="flex cursor-pointer items-center gap-1.5 rounded-[5px] px-2.5 py-1.5 text-[11.5px] font-medium transition-all hover:bg-[var(--mf-hover)]"
              style={{
                backgroundColor: onlyHidden ? hexWithAlpha(palette.surface, 0.44) : palette.bg,
                border: `1px solid ${onlyHidden ? hexWithAlpha(palette.border, 0.28) : hexWithAlpha(palette.border, 0.36)}`,
                color: onlyHidden ? hexWithAlpha(palette.text, 0.72) : hexWithAlpha(palette.text, 0.74),
                opacity: onlyHidden ? 0.78 : 1,
              }}
            >
              <EyeOff className="h-3 w-3" />
              <span>Hidden only</span>
            </button>
          </div>

          <div className="mf-no-scrollbar max-h-[280px] overflow-y-auto divide-y" style={{ borderColor: hexWithAlpha(palette.border, 0.16) }}>
            {workspaceEntries.length === 0 ? (
              <div className="px-4 py-6 text-center text-[12px]" style={{ color: palette.muted }}>
                {onlyHidden ? 'No hidden files or folders match this filter.' : 'No workspace files match this filter.'}
              </div>
            ) : (
              workspaceEntries.map((item) => (
                <div
                  key={item.id}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    onToggleWorkspacePath(item.relPath, item.excluded);
                  }}
                  title="Click button or right-click row to hide/show"
                  className="flex items-center justify-between gap-3 px-4 py-2 transition-colors hover:bg-[var(--mf-hover)]"
                  style={{ opacity: item.excluded ? 0.56 : 1 }}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    {item.kind === 'folder' ? (
                      <Folder className="h-3.5 w-3.5 shrink-0" style={{ color: item.excluded ? palette.muted : hexWithAlpha(palette.text, 0.68) }} />
                    ) : (
                      <FileText className="h-3.5 w-3.5 shrink-0" style={{ color: palette.muted }} />
                    )}
                    <span
                      className="truncate font-mono text-[11.5px]"
                      style={{ color: item.excluded ? palette.muted : palette.text }}
                    >
                      {item.relPath}
                    </span>
                    {item.excluded && (
                      <EyeOff className="h-3 w-3 shrink-0" style={{ color: palette.muted }} />
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onToggleWorkspacePath(item.relPath, item.excluded)}
                    className="flex shrink-0 cursor-pointer items-center gap-1 rounded-[5px] px-2 py-1 text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)]"
                    style={{
                      backgroundColor: item.excluded
                        ? hexWithAlpha(palette.surface, 0.44)
                        : 'transparent',
                      border: `1px solid ${
                        item.excluded
                          ? hexWithAlpha(palette.border, 0.32)
                          : hexWithAlpha(palette.border, 0.36)
                      }`,
                      color: item.excluded ? hexWithAlpha(palette.text, 0.65) : hexWithAlpha(palette.text, 0.78),
                    }}
                  >
                    {item.excluded ? (
                      <>
                        <Eye className="h-3 w-3" />
                        <span>Show</span>
                      </>
                    ) : (
                      <>
                        <EyeOff className="h-3 w-3" />
                        <span>Hide</span>
                      </>
                    )}
                  </button>
                </div>
              ))
            )}
          </div>
        </SettingGroup>
      )}
    </div>
  );
};
