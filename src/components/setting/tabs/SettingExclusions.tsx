/**
 * @file src/components/setting/tabs/SettingExclusions.tsx
 * @description Exclusions tab inside SettingPanel: .gitignore auto-sync toggle, presets,
 * custom patterns, and direct workspace file/folder Hide/Show parity matching Explorer & Graph.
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
import { SettingGroup, SettingRow, SettingSwitch, settingButtonStyle } from '../SettingPrimitives';

interface SettingExclusionsProps {
  settings: AppSettings;
  allNodes?: WorkspaceNode[];
  effectiveExcludePatterns: string[];
  gitignorePatterns: string[];
  hiddenCount: number;
  customExcludeDraft: string;
  palette: ThemePalette;
  onCustomDraftChange: (next: string) => void;
  onToggleRespectGitignore: (next: boolean) => void;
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
  effectiveExcludePatterns,
  gitignorePatterns,
  hiddenCount,
  customExcludeDraft,
  palette,
  onCustomDraftChange,
  onToggleRespectGitignore,
  onTogglePattern,
  onToggleWorkspacePath,
  onAddCustomPattern,
  onResetDefaults,
}) => {
  const [nodeFilter, setNodeFilter] = useState('');
  const [onlyHidden, setOnlyHidden] = useState(false);

  const excludePatterns = settings.excludePatterns ?? [];
  const respectGitignore = settings.respectGitignore ?? true;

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
        const excluded = isPathExcluded(relPath, effectiveExcludePatterns);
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
  }, [allNodes, effectiveExcludePatterns, nodeFilter, onlyHidden]);

  const gitignoreHint =
    gitignorePatterns.length > 0
      ? `Automatically imports ${gitignorePatterns.length} rule${gitignorePatterns.length === 1 ? '' : 's'} from workspace .gitignore files into Graph, Search & AI.`
      : 'Automatically syncs workspace .gitignore rules into Graph, Search & AI whenever a .gitignore file is present.';

  return (
    <div>
      <div
        className="mb-2 flex items-center justify-between gap-3 py-1 text-[12px]"
        style={{ color: palette.muted }}
      >
        <span>Hidden files and folders are dimmed in Explorer and skipped by Search, Graph, and AI.</span>
        <span className="shrink-0 font-mono text-[11px] tabular-nums opacity-80">
          {hiddenCount} hidden
        </span>
      </div>

      <SettingGroup label="Gitignore Sync" palette={palette}>
        <SettingRow label="Respect .gitignore" hint={gitignoreHint} palette={palette} last>
          <SettingSwitch
            checked={respectGitignore}
            ariaLabel="Respect .gitignore"
            palette={palette}
            onChange={onToggleRespectGitignore}
          />
        </SettingRow>
      </SettingGroup>

      <SettingGroup label="Common Presets" palette={palette}>
        <div className="flex flex-wrap gap-1.5 py-3.5">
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
                className="flex cursor-pointer items-center gap-1.5 rounded-[5px] px-2.5 py-1 text-[11.5px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)]"
                style={{
                  backgroundColor: active
                    ? hexWithAlpha(palette.text, palette.isLight ? 0.08 : 0.09)
                    : 'transparent',
                  border: `1px solid ${hexWithAlpha(palette.border, active ? 0.34 : 0.24)}`,
                  color: active ? palette.text : palette.muted,
                }}
              >
                {active && <Check className="h-3 w-3 opacity-80" />}
                <span>{preset.pattern}</span>
              </button>
            );
          })}
        </div>
      </SettingGroup>

      <SettingGroup label="Custom Patterns" palette={palette}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onAddCustomPattern();
          }}
          className="flex items-center gap-2 py-3.5"
        >
          <input
            value={customExcludeDraft}
            onChange={(e) => onCustomDraftChange(e.target.value)}
            placeholder="e.g. *.log, .cache, src/secrets.ts"
            className="flex-1 rounded-[6px] px-3 py-1.5 font-mono text-[12px] outline-none"
            style={{
              backgroundColor: hexWithAlpha(palette.text, palette.isLight ? 0.035 : 0.045),
              border: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.36 : 0.24)}`,
              color: palette.text,
            }}
          />
          <button
            type="submit"
            className="cursor-pointer rounded-[6px] px-3.5 py-1.5 text-[12px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)]"
            style={settingButtonStyle(palette)}
          >
            Add
          </button>
          <button
            type="button"
            onClick={() => onResetDefaults(DEFAULT_EXCLUDE_PATTERNS)}
            className="cursor-pointer rounded-[6px] px-2.5 py-1.5 text-[12px] font-normal transition-colors hover:bg-[var(--mf-hover)]"
            style={{ color: palette.muted }}
          >
            Defaults
          </button>
        </form>

        {customPatterns.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pb-3.5">
            {customPatterns.map((custom) => (
              <button
                key={custom}
                type="button"
                onClick={() => onTogglePattern(custom)}
                title="Click to remove exclusion"
                className="flex cursor-pointer items-center gap-1.5 rounded-[5px] px-2.5 py-1 font-mono text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)]"
                style={{
                  backgroundColor: hexWithAlpha(palette.text, palette.isLight ? 0.05 : 0.06),
                  color: palette.text,
                }}
              >
                <span>{custom}</span>
                <X className="h-3 w-3 opacity-60" />
              </button>
            ))}
          </div>
        )}
      </SettingGroup>

      {allNodes.length > 0 && (
        <SettingGroup label="Project Files & Folders" palette={palette}>
          <div className="flex items-center gap-2 py-3">
            <div
              className="flex flex-1 items-center gap-2 rounded-[6px] px-2.5 py-1.5"
              style={{
                backgroundColor: hexWithAlpha(palette.text, palette.isLight ? 0.035 : 0.045),
                border: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.36 : 0.24)}`,
              }}
            >
              <Search className="h-3.5 w-3.5 shrink-0 opacity-55" style={{ color: palette.muted }} />
              <input
                value={nodeFilter}
                onChange={(e) => setNodeFilter(e.target.value)}
                placeholder="Filter project files or folders…"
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
              className="flex cursor-pointer items-center gap-1.5 rounded-[6px] px-2.5 py-1.5 text-[11.5px] font-medium transition-colors hover:bg-[var(--mf-hover)]"
              style={{
                backgroundColor: onlyHidden
                  ? hexWithAlpha(palette.text, palette.isLight ? 0.08 : 0.09)
                  : 'transparent',
                color: onlyHidden ? palette.text : palette.muted,
              }}
            >
              <EyeOff className="h-3 w-3" />
              <span>Hidden only</span>
            </button>
          </div>

          <div
            className="mf-no-scrollbar max-h-[280px] overflow-y-auto divide-y"
            style={{ borderColor: hexWithAlpha(palette.border, 0.14) }}
          >
            {workspaceEntries.length === 0 ? (
              <div className="py-6 text-center text-[12px]" style={{ color: palette.muted }}>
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
                  className="flex items-center justify-between gap-3 py-2 px-1 -mx-1 rounded-[4px] transition-colors hover:bg-[var(--mf-hover)]"
                  style={{ opacity: item.excluded ? 0.58 : 1 }}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    {item.kind === 'folder' ? (
                      <Folder className="h-3.5 w-3.5 shrink-0 opacity-70" style={{ color: palette.muted }} />
                    ) : (
                      <FileText className="h-3.5 w-3.5 shrink-0 opacity-60" style={{ color: palette.muted }} />
                    )}
                    <span
                      className="truncate font-mono text-[11.5px]"
                      style={{ color: item.excluded ? palette.muted : palette.text }}
                    >
                      {item.relPath}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onToggleWorkspacePath(item.relPath, item.excluded)}
                    className="flex shrink-0 cursor-pointer items-center gap-1 rounded-[4px] bg-transparent px-2 py-0.5 text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)]"
                    style={{ color: palette.muted }}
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
