/**
 * @file src/features/explorer/FileTypeIcon.tsx
 * @description Authentic VS Code Material Icon Theme & vscode-icons vector SVG file and folder icons (15px).
 * Pure crisp vector geometry — zero plain-text Arial span fallbacks.
 */
import React from 'react';
import {
  FileIconThemeId,
  FolderBadgeKind,
  getFolderBadge,
  getFolderIconColor,
} from './iconThemeStore';

interface FolderTypeIconProps {
  name: string;
  isOpen: boolean;
  theme: FileIconThemeId;
  fallbackColor: string;
  mutedColor: string;
  size?: number;
}

/** Tiny crisp semantic sub-badge layered in the bottom-right corner of Material folders. */
function renderFolderBadge(badge: FolderBadgeKind) {
  switch (badge) {
    case 'src':
      return (
        <g>
          <rect x="7.5" y="7.8" width="7.8" height="6.8" rx="1.2" fill="#1B5E20" />
          <path d="M9.9 9.8 8.6 11.2l1.3 1.4M12.9 9.8l1.3 1.4-1.3 1.4M11.8 9.4l-.8 3.6" stroke="#A5D6A7" strokeWidth="0.95" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </g>
      );
    case 'components':
      return (
        <g>
          <rect x="8.1" y="8" width="6.9" height="6.6" rx="1.2" fill="#006064" />
          <rect x="9.3" y="9.2" width="1.9" height="1.9" rx="0.3" fill="#80DEEA" />
          <rect x="11.9" y="9.2" width="1.9" height="1.9" rx="0.3" fill="#B2EBF2" />
          <rect x="9.3" y="11.8" width="1.9" height="1.9" rx="0.3" fill="#B2EBF2" />
          <rect x="11.9" y="11.8" width="1.9" height="1.9" rx="0.3" fill="#4DD0E1" />
        </g>
      );
    case 'hooks':
      return (
        <g>
          <circle cx="11.6" cy="11.3" r="3.4" fill="#4527A0" />
          <path d="M10.4 12.1a1.4 1.4 0 0 1 0-2l.9-.9a1.4 1.4 0 0 1 2 2l-.4.4" stroke="#EDE7F6" strokeWidth="1" strokeLinecap="round" fill="none" />
        </g>
      );
    case 'utils':
      return (
        <g>
          <circle cx="11.6" cy="11.3" r="3.4" fill="#00695C" />
          <path d="M10.2 12.6l2.8-2.8M10 10.2l.8.8M12.4 12l.8.8" stroke="#E0F2F1" strokeWidth="1.05" strokeLinecap="round" fill="none" />
        </g>
      );
    case 'features':
      return (
        <g>
          <circle cx="11.6" cy="11.3" r="3.4" fill="#283593" />
          <path d="M11.6 8.9l.7 1.5 1.6.2-1.2 1.1.3 1.6-1.4-.8-1.4.8.3-1.6-1.2-1.1 1.6-.2z" fill="#C5CAE9" />
        </g>
      );
    case 'tests':
      return (
        <g>
          <circle cx="11.6" cy="11.3" r="3.4" fill="#2E7D32" />
          <path d="M10.9 9.2h1.4M11.1 9.2v1.6l-1.5 2.4c-.1.2 0 .5.3.5h3.4c.3 0 .4-.3.3-.5l-1.5-2.4V9.2" stroke="#E8F5E9" strokeWidth="0.95" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </g>
      );
    case 'media':
      return (
        <g>
          <rect x="7.8" y="8.2" width="7.4" height="6.2" rx="1.1" fill="#880E4F" />
          <circle cx="9.8" cy="10.1" r="0.8" fill="#FCE4EC" />
          <path d="M8.5 13.4l2.1-2 1.3 1.2 1.1-1 1.5 1.8z" fill="#F8BBD0" />
        </g>
      );
    case 'styles':
      return (
        <g>
          <circle cx="11.6" cy="11.3" r="3.4" fill="#0277BD" />
          <path d="M11.6 9c-1.5 0-2.5 1-2.5 2.2 0 .9.7 1.4 1.4 1.4h.5c.3 0 .5.2.5.4 0 .5.4.7.9.7 1 0 1.7-.9 1.7-2C14.1 10.1 13.1 9 11.6 9z" fill="#E1F5FE" />
        </g>
      );
    case 'docs':
      return (
        <g>
          <rect x="8.2" y="8" width="6.6" height="6.8" rx="1.1" fill="#1565C0" />
          <path d="M9.6 9.8h3.8M9.6 11.4h3.8M9.6 13h2.4" stroke="#E3F2FD" strokeWidth="0.95" strokeLinecap="round" />
        </g>
      );
    case 'data':
      return (
        <g>
          <rect x="8.2" y="8.1" width="6.6" height="6.6" rx="1.2" fill="#F57F17" />
          <ellipse cx="11.5" cy="9.9" rx="2" ry="0.8" fill="#FFF8E1" />
          <path d="M9.5 10.2v1.3c0 .4.9.8 2 .8s2-.4 2-.8v-1.3" fill="none" stroke="#FFF8E1" strokeWidth="0.85" />
          <path d="M9.5 11.6v1.2c0 .4.9.8 2 .8s2-.4 2-.8v-1.2" fill="none" stroke="#FFF8E1" strokeWidth="0.85" />
        </g>
      );
    case 'scripts':
      return (
        <g>
          <rect x="7.8" y="8.1" width="7.4" height="6.4" rx="1.1" fill="#BF360C" />
          <path d="M9.3 10l1.5 1.3-1.5 1.3M11.6 12.7h2" stroke="#FFE0B2" strokeWidth="0.95" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </g>
      );
    case 'tauri':
      return (
        <g>
          <circle cx="11.6" cy="11.3" r="3.4" fill="#263238" />
          <circle cx="11.2" cy="10.7" r="1.4" stroke="#24C8DB" strokeWidth="0.95" fill="none" />
          <circle cx="12.2" cy="12" r="1.2" stroke="#FFC131" strokeWidth="0.95" fill="none" />
        </g>
      );
    case 'server':
      return (
        <g>
          <rect x="8" y="8.2" width="7" height="6.2" rx="1.1" fill="#1B5E20" />
          <rect x="9.1" y="9.4" width="4.8" height="1.5" rx="0.4" fill="#C8E6C9" />
          <rect x="9.1" y="11.6" width="4.8" height="1.5" rx="0.4" fill="#A5D6A7" />
        </g>
      );
    case 'config':
      return (
        <g>
          <circle cx="11.6" cy="11.3" r="3.3" fill="#37474F" />
          <circle cx="11.6" cy="11.3" r="1.1" fill="#CFD8DC" />
          <path d="M11.6 8.6v.9M11.6 13.1v.9M8.9 11.3h.9M13.4 11.3h.9" stroke="#CFD8DC" strokeWidth="0.95" strokeLinecap="round" />
        </g>
      );
    case 'github':
      return (
        <g>
          <circle cx="11.6" cy="11.3" r="3.4" fill="#263238" />
          <circle cx="11.6" cy="11.3" r="1.6" fill="#ECEFF1" />
          <path d="M10.4 9.7l.6.8M12.8 9.7l-.6.8" stroke="#ECEFF1" strokeWidth="0.9" strokeLinecap="round" />
        </g>
      );
    case 'mindforge':
      return (
        <g>
          <circle cx="11.6" cy="11.3" r="3.4" fill="#4A148C" />
          <path d="M11.6 9l2 1.2v2.2l-2 1.2-2-1.2v-2.2z" fill="#E1BEE7" />
        </g>
      );
    case 'node':
      return (
        <g>
          <path d="M11.6 8l3 1.7v3.3l-3 1.7-3-1.7V9.7z" fill="#33691E" />
          <path d="M11.6 9.3l1.8 1v2l-1.8 1-1.8-1v-2z" fill="#C5E1A5" />
        </g>
      );
    default:
      return null;
  }
}

export const FolderTypeIcon: React.FC<FolderTypeIconProps> = React.memo(
  ({ name, isOpen, theme, fallbackColor, mutedColor, size = 15 }) => {
    const color = getFolderIconColor(name, theme, fallbackColor, mutedColor);
    const badge = theme === 'material' ? getFolderBadge(name) : undefined;

    if (theme === 'symbols' || theme === 'minimal') {
      return (
        <svg
          viewBox="0 0 16 16" width={size} height={size}
          className="shrink-0"
          fill="none"
          stroke={color}
          strokeWidth="1.25"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {isOpen ? (
            <path d="M1.5 4.2A1 1 0 0 1 2.5 3.2h3.2l1.2 1.3H13a1 1 0 0 1 1 1v.75H2.8L1.5 12.3V4.2Zm0 8.1L2.8 6.25h11.7L13.1 12.3H1.5Z" />
          ) : (
            <path d="M1.5 4.2A1 1 0 0 1 2.5 3.2h3.2l1.2 1.3H13a1 1 0 0 1 1 1v6.3a1 1 0 0 1-1 1H2.5a1 1 0 0 1-1-1V4.2Z" />
          )}
        </svg>
      );
    }

    // Authentic classic VS Code two-layer shaded folder
    if (theme === 'vscode') {
      return (
        <svg viewBox="0 0 16 16" width={size} height={size} className="shrink-0" fill="none">
          {isOpen ? (
            <>
              <path
                d="M1.2 3.3c0-.55.45-1 1-1h3.2l1.2 1.3h6.2c.55 0 1 .45 1 1v1.2H2.8L1.2 12V3.3Z"
                fill="#78909C"
              />
              <path
                d="M2.6 6h12.05c.35 0 .6.33.5.67l-1.3 5.1c-.1.32-.39.55-.72.55H1.9c-.35 0-.6-.33-.5-.67L2.6 6Z"
                fill="#B0BEC5"
              />
              <path d="M2.7 6.5h11.6" stroke="#FFFFFF" strokeOpacity="0.28" strokeWidth="0.6" />
            </>
          ) : (
            <>
              <path
                d="M1.2 3.4c0-.6.5-1.1 1.1-1.1h3.15l1.25 1.3h6.8c.6 0 1.1.5 1.1 1.1v7.1c0 .6-.5 1.1-1.1 1.1H2.3c-.6 0-1.1-.5-1.1-1.1V3.4Z"
                fill="#78909C"
              />
              <path
                d="M1.2 5.4h13.4v6.4c0 .6-.5 1.1-1.1 1.1H2.3c-.6 0-1.1-.5-1.1-1.1V5.4Z"
                fill="#90A4AE"
              />
              <path d="M1.2 5.4h13.4" stroke="#FFFFFF" strokeOpacity="0.22" strokeWidth="0.6" />
            </>
          )}
        </svg>
      );
    }

    // Authentic Material Icon Theme two-layer shaded folder + semantic bottom-right sub-badge
    return (
      <svg viewBox="0 0 16 16" width={size} height={size} className="shrink-0" fill="none">
        {isOpen ? (
          <>
            <path
              d="M1.1 3.55c0-.6.48-1.08 1.08-1.08h3.15l1.22 1.28h6.28c.6 0 1.08.48 1.08 1.08v1.15H2.8L1.1 12.1V3.55Z"
              fill={color}
              fillOpacity="0.68"
            />
            <path
              d="M1.35 12.35 2.75 6.15h11.95c.26 0 .45.25.38.5l-1.26 5.25a.75.75 0 0 1-.73.57H2.05a.72.72 0 0 1-.7-.82Z"
              fill={color}
            />
            <path d="M2.9 6.6h11.4" stroke="#FFFFFF" strokeOpacity="0.26" strokeWidth="0.55" />
          </>
        ) : (
          <>
            <path
              d="M1.1 3.6c0-.62.5-1.12 1.12-1.12h3.1l1.25 1.32h6.8c.62 0 1.13.5 1.13 1.12v7.05c0 .62-.5 1.12-1.12 1.12H2.22A1.12 1.12 0 0 1 1.1 11.97V3.6Z"
              fill={color}
              fillOpacity="0.72"
            />
            <path
              d="M1.1 5.5h13.4v6.47c0 .62-.5 1.12-1.12 1.12H2.22A1.12 1.12 0 0 1 1.1 11.97V5.5Z"
              fill={color}
            />
            <path d="M1.1 5.5h13.4" stroke="#FFFFFF" strokeOpacity="0.22" strokeWidth="0.55" />
          </>
        )}
        {badge ? renderFolderBadge(badge) : null}
      </svg>
    );
  }
);

FolderTypeIcon.displayName = 'FolderTypeIcon';

interface FileTypeIconProps {
  name: string;
  theme: FileIconThemeId;
  mutedColor: string;
  size?: number;
}

export const FileTypeIcon: React.FC<FileTypeIconProps> = React.memo(({ name, theme, mutedColor, size = 15 }) => {
  const lower = name.toLowerCase();
  const ext = lower.includes('.') ? lower.slice(lower.lastIndexOf('.') + 1) : '';
  const isMono = theme === 'minimal';

  if (isMono) {
    return (
      <svg
        viewBox="0 0 16 16" width={size} height={size}
        className="shrink-0 opacity-65"
        fill="none"
        stroke={mutedColor}
        strokeWidth="1.2"
        strokeLinejoin="round"
      >
        <path d="M3.5 1.8h5.7L12.7 5.3v8.9h-9.2V1.8Z" />
        <path d="M9 1.8v3.7h3.7" />
      </svg>
    );
  }

  // package.json — authentic Node/npm green hexagon badge
  if (lower === 'package.json') {
    return (
      <svg viewBox="0 0 16 16" width={size} height={size} className="shrink-0" fill="none">
        <path d="M8 1.2 13.8 4.6v6.8L8 14.8 2.2 11.4V4.6L8 1.2Z" fill="#68A063" />
        <path d="M8 1.2v13.6l5.8-3.4V4.6L8 1.2Z" fill="#8CC84B" fillOpacity="0.38" />
        <path d="M5.6 9.8V6.2l4.8 3.6V6.2" stroke="#FFFFFF" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  // Lockfiles — authentic shaded padlock
  if (
    lower === 'package-lock.json' ||
    lower === 'cargo.lock' ||
    lower === 'pnpm-lock.yaml' ||
    lower === 'yarn.lock' ||
    lower === 'bun.lock' ||
    lower === 'bun.lockb'
  ) {
    const bodyColor = lower === 'package-lock.json' ? '#CB3837' : lower === 'cargo.lock' ? '#E4723C' : '#FBC02D';
    return (
      <svg viewBox="0 0 16 16" width={size} height={size} className="shrink-0" fill="none">
        <path d="M5 7V5a3 3 0 0 1 6 0v2" stroke="#90A4AE" strokeWidth="1.6" strokeLinecap="round" />
        <rect x="2.8" y="6.8" width="10.4" height="7.4" rx="1.6" fill={bodyColor} />
        <circle cx="8" cy="10.3" r="1.1" fill="#FFFFFF" fillOpacity="0.9" />
        <path d="M8 11.1v1.4" stroke="#FFFFFF" strokeOpacity="0.9" strokeWidth="1.1" strokeLinecap="round" />
      </svg>
    );
  }

  // tsconfig.json / jsconfig.json
  if (lower.startsWith('tsconfig') && ext === 'json') {
    return (
      <svg viewBox="0 0 16 16" width={size} height={size} className="shrink-0" fill="none">
        <rect x="1.8" y="1.8" width="12.4" height="12.4" rx="2.2" fill="#3178C6" />
        <circle cx="11.2" cy="11.2" r="2.2" fill="#1E4D84" />
        <path d="M4.2 6.2h4.2M6.3 6.2v4.6" stroke="#FFFFFF" strokeWidth="1.35" strokeLinecap="round" />
        <circle cx="11.2" cy="11.2" r="1" fill="#FFFFFF" />
      </svg>
    );
  }

  // vite.config.*
  if (lower.startsWith('vite.config.')) {
    return (
      <svg viewBox="0 0 16 16" width={size} height={size} className="shrink-0" fill="none">
        <path d="M14.2 3.2 8.4 13.7a.5.5 0 0 1-.88 0L1.8 3.2a.5.5 0 0 1 .53-.73L8 3.5l5.67-1.03a.5.5 0 0 1 .53.73Z" fill="#646CFF" />
        <path d="M10.4 1.8 6.4 2.6l-.3 4.3 2-.4-.5 2.7 1.3-.4-.6 3.5 3.2-5.4-1.8.3.7-5.4Z" fill="#FFD62E" />
      </svg>
    );
  }

  // tauri.conf.json
  if (lower.startsWith('tauri.conf')) {
    return (
      <svg viewBox="0 0 16 16" width={size} height={size} className="shrink-0" fill="none">
        <circle cx="6.8" cy="6.6" r="3.4" stroke="#24C8DB" strokeWidth="1.7" />
        <circle cx="9.4" cy="9.7" r="3" stroke="#FFC131" strokeWidth="1.7" />
        <circle cx="6.8" cy="6.6" r="1" fill="#24C8DB" />
        <circle cx="9.4" cy="9.7" r="0.9" fill="#FFC131" />
      </svg>
    );
  }

  // Cargo.toml
  if (lower === 'cargo.toml') {
    return (
      <svg viewBox="0 0 16 16" width={size} height={size} className="shrink-0" fill="none">
        <rect x="2" y="4.2" width="12" height="9.4" rx="1.4" fill="#E4723C" />
        <path d="M4.2 4.2V2.6h7.6v1.6" stroke="#B45309" strokeWidth="1.2" />
        <path d="M2 7.6h12M6 7.6v6M10 7.6v6" stroke="#FFF7ED" strokeOpacity="0.65" strokeWidth="0.9" />
      </svg>
    );
  }

  // README.md
  if (lower === 'readme.md' || lower === 'readme') {
    return (
      <svg viewBox="0 0 16 16" width={size} height={size} className="shrink-0" fill="none">
        <circle cx="8" cy="8" r="6.4" fill="#42A5F5" />
        <circle cx="8" cy="4.9" r="1" fill="#FFFFFF" />
        <rect x="7.05" y="6.8" width="1.9" height="4.8" rx="0.95" fill="#FFFFFF" />
      </svg>
    );
  }

  // CHANGELOG.md
  if (lower === 'changelog.md') {
    return (
      <svg viewBox="0 0 16 16" width={size} height={size} className="shrink-0" fill="none">
        <circle cx="8" cy="8" r="6.3" fill="#8BC34A" />
        <path d="M8 4.4v3.8l2.6 1.6" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  // LICENSE
  if (lower === 'license' || lower === 'license.md' || lower === 'license.txt') {
    return (
      <svg viewBox="0 0 16 16" width={size} height={size} className="shrink-0" fill="none">
        <path d="M5.7 9.4 4.6 14.8l3.4-1.8 3.4 1.8-1.1-5.4" fill="#F9A825" />
        <circle cx="8" cy="6.2" r="4.1" fill="#FFCA28" />
        <circle cx="8" cy="6.2" r="2.2" fill="#FFF8E1" fillOpacity="0.65" />
      </svg>
    );
  }

  // Git files & .aiexclude
  if (lower.startsWith('.git') || lower === '.aiexclude') {
    const bg = lower === '.aiexclude' ? '#607D8B' : '#F05032';
    return (
      <svg viewBox="0 0 16 16" width={size} height={size} className="shrink-0" fill="none">
        <rect
          x="3.1"
          y="3.1"
          width="9.8"
          height="9.8"
          rx="1.8"
          transform="rotate(45 8 8)"
          fill={bg}
        />
        <circle cx="8" cy="5.5" r="1.15" fill="#FFFFFF" />
        <circle cx="8" cy="10.5" r="1.15" fill="#FFFFFF" />
        <circle cx="10.4" cy="8" r="1.1" fill="#FFFFFF" />
        <path d="M8 6.4v3.2M8.7 6.3l1.1 1.1" stroke="#FFFFFF" strokeWidth="1.05" strokeLinecap="round" />
      </svg>
    );
  }

  // .env* — iconic yellow key
  if (ext === 'env' || lower.startsWith('.env')) {
    return (
      <svg viewBox="0 0 16 16" width={size} height={size} className="shrink-0" fill="none">
        <circle cx="5.4" cy="8" r="3.2" fill="#ECD53F" />
        <circle cx="5.4" cy="8" r="1.25" fill="#1E1E1E" fillOpacity="0.55" />
        <path d="M8.3 8h6M12.2 8v2.2M14 8v1.7" stroke="#ECD53F" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }

  // React TSX / JSX — official crisp triple-orbit atom
  if (ext === 'tsx' || ext === 'jsx') {
    const c = ext === 'tsx' ? '#00D8FF' : '#FFCA28';
    return (
      <svg viewBox="0 0 16 16" width={size} height={size} className="shrink-0" fill="none">
        <circle cx="8" cy="8" r="1.35" fill={c} />
        <ellipse cx="8" cy="8" rx="6.4" ry="2.45" stroke={c} strokeWidth="1.08" />
        <ellipse cx="8" cy="8" rx="6.4" ry="2.45" stroke={c} strokeWidth="1.08" transform="rotate(60 8 8)" />
        <ellipse cx="8" cy="8" rx="6.4" ry="2.45" stroke={c} strokeWidth="1.08" transform="rotate(120 8 8)" />
      </svg>
    );
  }

  // TypeScript definition (.d.ts)
  if (lower.endsWith('.d.ts')) {
    return (
      <svg viewBox="0 0 16 16" width={size} height={size} className="shrink-0" fill="none">
        <rect x="1.5" y="1.5" width="13" height="13" rx="2" fill="#1E4D84" stroke="#42A5F5" strokeWidth="1.1" />
        <path d="M3.8 7.2h3.4M5.5 7.2v4.6" stroke="#90CAF9" strokeWidth="1.35" strokeLinecap="round" />
        <path d="M12.2 8c-.4-.6-1.1-.8-1.7-.7-.8.1-1.2.6-1.2 1.1 0 .6.5.9 1.3 1.1.9.2 1.6.5 1.6 1.3 0 .8-.7 1.3-1.7 1.3-.9 0-1.5-.4-1.8-.9" stroke="#90CAF9" strokeWidth="1.25" strokeLinecap="round" />
      </svg>
    );
  }

  // TypeScript — authentic #3178C6 badge with crisp white vector TS
  if (ext === 'ts' || ext === 'mts' || ext === 'cts') {
    return (
      <svg viewBox="0 0 16 16" width={size} height={size} className="shrink-0" fill="none">
        <rect x="1.5" y="1.5" width="13" height="13" rx="2" fill="#3178C6" />
        <path d="M3.7 7.1h3.8M5.6 7.1v5.2" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="square" />
        <path
          d="M12.4 7.9c-.4-.6-1.1-.9-1.9-.8-.9.1-1.4.6-1.4 1.2 0 .7.6 1 1.5 1.2 1 .2 1.8.6 1.8 1.5 0 .9-.8 1.5-1.9 1.5-1 0-1.7-.4-2.1-1"
          stroke="#FFFFFF"
          strokeWidth="1.45"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  // JavaScript — authentic #F7DF1E badge with crisp dark vector JS
  if (ext === 'js' || ext === 'mjs' || ext === 'cjs') {
    return (
      <svg viewBox="0 0 16 16" width={size} height={size} className="shrink-0" fill="none">
        <rect x="1.5" y="1.5" width="13" height="13" rx="2" fill="#F7DF1E" />
        <path d="M6.9 6.9v4c0 1-.55 1.55-1.45 1.55-.6 0-1.05-.28-1.3-.72" stroke="#1E1E1E" strokeWidth="1.55" strokeLinecap="round" />
        <path
          d="M12.4 7.9c-.38-.58-1.08-.88-1.85-.78-.85.1-1.35.58-1.35 1.18 0 .68.58.98 1.45 1.18.95.22 1.75.55 1.75 1.45 0 .9-.78 1.5-1.85 1.5-.98 0-1.68-.4-2.05-.98"
          stroke="#1E1E1E"
          strokeWidth="1.45"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  // Python — official dual-tone #3776AB / #FFD43B snakes
  if (ext === 'py' || ext === 'pyi' || ext === 'pyw') {
    return (
      <svg viewBox="0 0 16 16" width={size} height={size} className="shrink-0" fill="none">
        <path
          d="M7.9 1.6C5.1 1.6 5.3 2.8 5.3 2.8v1.8h3.1v.55H3.9S2.1 4.95 2.1 7.8s1.55 2.75 1.55 2.75h1.05V9.1s-.08-1.65 1.6-1.65h2.9s1.5-.02 1.5-1.5V3.1s.25-1.5-2.8-1.5ZM6.55 2.65a.58.58 0 1 1 0 1.16.58.58 0 0 1 0-1.16Z"
          fill="#3776AB"
        />
        <path
          d="M8.1 14.4c2.8 0 2.6-1.2 2.6-1.2v-1.8H7.6v-.55h4.5s1.8.2 1.8-2.65-1.55-2.75-1.55-2.75H11.3V6.9s.08 1.65-1.6 1.65H6.8s-1.5.02-1.5 1.5v2.85s-.25 1.5 2.8 1.5Zm1.35-1.05a.58.58 0 1 1 0-1.16.58.58 0 0 1 0 1.16Z"
          fill="#FFD43B"
        />
      </svg>
    );
  }

  // HTML5 — official orange shield with white 5
  if (ext === 'html' || ext === 'htm') {
    return (
      <svg viewBox="0 0 16 16" width={size} height={size} className="shrink-0" fill="none">
        <path d="M2.2 1.8h11.6L12.7 13 8 14.4 3.3 13 2.2 1.8Z" fill="#E44D26" />
        <path d="M8 2.8v10.6l3.8-1.1.9-9.5H8Z" fill="#F16529" />
        <path d="M11.3 5.1H4.8l.2 2.6h5.8l-.2 2.8L8 11.3l-2.6-.8-.15-1.6" stroke="#FFFFFF" strokeWidth="1.25" strokeLinecap="square" strokeLinejoin="miter" />
      </svg>
    );
  }

  // CSS3 — official blue shield with white 3
  if (ext === 'css') {
    return (
      <svg viewBox="0 0 16 16" width={size} height={size} className="shrink-0" fill="none">
        <path d="M2.2 1.8h11.6L12.7 13 8 14.4 3.3 13 2.2 1.8Z" fill="#264DE4" />
        <path d="M8 2.8v10.6l3.8-1.1.9-9.5H8Z" fill="#2965F1" />
        <path d="M4.8 5.1h6.4L10.9 7.8H6.1M10.9 7.8l-.3 2.8L8 11.3l-2.6-.8-.15-1.4" stroke="#FFFFFF" strokeWidth="1.25" strokeLinecap="square" strokeLinejoin="miter" />
      </svg>
    );
  }

  // SCSS / SASS / LESS
  if (ext === 'scss' || ext === 'sass' || ext === 'less') {
    const bg = ext === 'less' ? '#1D365D' : '#CD6799';
    return (
      <svg viewBox="0 0 16 16" width={size} height={size} className="shrink-0" fill="none">
        <rect x="1.5" y="1.5" width="13" height="13" rx="2.4" fill={bg} />
        <path d="M10.6 5.6c-.4-.7-1.4-1.1-2.6-1-1.3.1-2.2.8-2.2 1.8 0 1 .9 1.4 2.2 1.7 1.4.3 2.4.8 2.4 2 0 1.2-1 2-2.6 2-1.3 0-2.3-.5-2.8-1.3" stroke="#FFFFFF" strokeWidth="1.45" strokeLinecap="round" />
      </svg>
    );
  }

  // JSON / JSONC — crisp Material amber curly braces
  if (ext === 'json' || ext === 'jsonc') {
    return (
      <svg viewBox="0 0 16 16" width={size} height={size} className="shrink-0" fill="none">
        <path
          d="M5.9 2.6c-1.3 0-2 .65-2 1.9v1.8c0 .8-.4 1.35-1.15 1.7.75.35 1.15.9 1.15 1.7v1.8c0 1.25.7 1.9 2 1.9"
          stroke="#FBC02D"
          strokeWidth="1.55"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M10.1 2.6c1.3 0 2 .65 2 1.9v1.8c0 .8.4 1.35 1.15 1.7-.75.35-1.15.9-1.15 1.7v1.8c0 1.25-.7 1.9-2 1.9"
          stroke="#FBC02D"
          strokeWidth="1.55"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="8" cy="8" r="1" fill="#FBC02D" />
      </svg>
    );
  }

  // Markdown — official #42A5F5 rounded card with white M + down arrow
  if (ext === 'md' || ext === 'mdx') {
    const c = ext === 'mdx' ? '#FFB300' : '#42A5F5';
    return (
      <svg viewBox="0 0 16 16" width={size} height={size} className="shrink-0" fill="none">
        <rect x="1.2" y="3.2" width="13.6" height="9.6" rx="1.6" fill={c} />
        <path d="M3.2 10.4V5.6l1.95 2.4 1.95-2.4v4.8" stroke="#FFFFFF" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M11.1 5.6v4.6m0 0-1.6-1.7m1.6 1.7 1.6-1.7" stroke="#FFFFFF" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  // Rust — copper cogwheel
  if (ext === 'rs') {
    return (
      <svg viewBox="0 0 16 16" width={size} height={size} className="shrink-0" fill="none">
        <circle cx="8" cy="8" r="4.6" stroke="#DE753F" strokeWidth="2.1" />
        <path
          d="M8 1.3v1.6M8 13.1v1.6M1.3 8h1.6M13.1 8h1.6M3.2 3.2l1.2 1.2M11.6 11.6l1.2 1.2M12.8 3.2l-1.2 1.2M4.4 11.6l-1.2 1.2"
          stroke="#DE753F"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        <path d="M6.4 10V6.2h2.1c.7 0 1.2.4 1.2 1.1 0 .6-.4 1-.9 1.1l1.1 1.6" stroke="#FFFFFF" strokeWidth="1.05" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  // Ruby / Cask — faceted crimson gem
  if (ext === 'rb' || ext === 'cask') {
    return (
      <svg viewBox="0 0 16 16" width={size} height={size} className="shrink-0" fill="none">
        <path d="M4.2 2.4h7.6l2.6 3.7L8 13.8 1.6 6.1 4.2 2.4Z" fill="#E53935" />
        <path d="M4.2 2.4 8 6.1 1.6 6.1 4.2 2.4ZM11.8 2.4 14.4 6.1H8l3.8-3.7Z" fill="#FF8A80" fillOpacity="0.45" />
        <path d="M1.6 6.1H14.4L8 13.8 1.6 6.1Z" fill="#B71C1C" fillOpacity="0.28" />
        <path d="M5.5 6.1 8 13.8l2.5-7.7" stroke="#FFCDD2" strokeOpacity="0.55" strokeWidth="0.7" />
      </svg>
    );
  }

  // Lua — authentic deep indigo planet + crater + orbiting satellite
  if (ext === 'lua') {
    return (
      <svg viewBox="0 0 16 16" width={size} height={size} className="shrink-0" fill="none">
        <circle cx="7.4" cy="8.7" r="5" fill="#3F51B5" />
        <circle cx="9.2" cy="6.8" r="1.45" fill="#FFFFFF" />
        <circle cx="13" cy="3.1" r="1.35" fill="#5C6BC0" />
      </svg>
    );
  }

  // SQL / Postgres / SQLite / DB — rich 3-layer database cylinder
  if (ext === 'sql' || ext === 'psql' || ext === 'sqlite' || ext === 'db') {
    const main = lower.includes('pg') || lower.includes('postgres')
      ? '#336791'
      : ext === 'sqlite'
        ? '#42A5F5'
        : '#FFCA28';
    const top = lower.includes('pg') || lower.includes('postgres')
      ? '#64B5F6'
      : ext === 'sqlite'
        ? '#90CAF9'
        : '#FFE082';
    return (
      <svg viewBox="0 0 16 16" width={size} height={size} className="shrink-0" fill="none">
        <path d="M2.6 4.1v7.8c0 1.2 2.4 2.2 5.4 2.2s5.4-1 5.4-2.2V4.1H2.6Z" fill={main} />
        <ellipse cx="8" cy="4.1" rx="5.4" ry="2.1" fill={top} />
        <path d="M2.6 6.7c0 1.1 2.4 2 5.4 2s5.4-.9 5.4-2M2.6 9.3c0 1.1 2.4 2 5.4 2s5.4-.9 5.4-2" stroke="#1E1E1E" strokeOpacity="0.28" strokeWidth="0.9" />
      </svg>
    );
  }

  // Shell / Bash / Zsh / PS1 / Bat / Cmd
  if (
    ext === 'sh' ||
    ext === 'bash' ||
    ext === 'zsh' ||
    ext === 'ps1' ||
    ext === 'bat' ||
    ext === 'cmd' ||
    lower === '.bashrc' ||
    lower === '.bash_profile' ||
    lower === '.zshrc'
  ) {
    const accent = ext === 'ps1' ? '#42A5F5' : '#4EAA25';
    return (
      <svg viewBox="0 0 16 16" width={size} height={size} className="shrink-0" fill="none">
        <rect x="1.5" y="2.5" width="13" height="11" rx="2" fill="#263238" stroke="#455A64" strokeWidth="0.8" />
        <path d="M4.2 6l2.8 2.2-2.8 2.2M8.1 10.6h3.6" stroke={accent} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  // YAML / YML
  if (ext === 'yaml' || ext === 'yml') {
    return (
      <svg viewBox="0 0 16 16" width={size} height={size} className="shrink-0" fill="none">
        <rect x="1.8" y="2.2" width="12.4" height="11.6" rx="2" fill="#EF5350" />
        <path d="M4.3 5.3h2.2l1.5 2.4 1.5-2.4h2.2M8 7.7v3.4" stroke="#FFFFFF" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  // TOML / INI / CONF
  if (ext === 'toml' || ext === 'ini' || ext === 'conf' || ext === 'cfg') {
    return (
      <svg viewBox="0 0 16 16" width={size} height={size} className="shrink-0" fill="none">
        <path d="M4.5 2.4H2.4v11.2h2.1M11.5 2.4h2.1v11.2h-2.1" stroke="#90A4AE" strokeWidth="1.5" strokeLinecap="square" />
        <path d="M5.4 5.2h5.2M8 5.2v5.8" stroke="#EF5350" strokeWidth="1.65" strokeLinecap="round" />
      </svg>
    );
  }

  // SVG — vivid amber vector shape with corner nodes
  if (ext === 'svg') {
    return (
      <svg viewBox="0 0 16 16" width={size} height={size} className="shrink-0" fill="none">
        <path d="M8 2.1 13.7 8 8 13.9 2.3 8 8 2.1Z" fill="#FFB300" fillOpacity="0.22" stroke="#FFB300" strokeWidth="1.25" />
        <circle cx="8" cy="2.3" r="1.2" fill="#FFB300" />
        <circle cx="13.7" cy="8" r="1.2" fill="#FFB300" />
        <circle cx="8" cy="13.7" r="1.2" fill="#FFB300" />
        <circle cx="2.3" cy="8" r="1.2" fill="#FFB300" />
      </svg>
    );
  }

  // Images & Icons — crisp teal photo frame
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'icns', 'bmp'].includes(ext)) {
    return (
      <svg viewBox="0 0 16 16" width={size} height={size} className="shrink-0" fill="none">
        <rect x="1.5" y="2.4" width="13" height="11.2" rx="1.8" fill="#26A69A" />
        <circle cx="5.2" cy="5.8" r="1.25" fill="#FFE082" />
        <path d="M2.2 12.6 5.9 8.2l2.6 2.8 1.9-2 3.4 3.6H2.2Z" fill="#E0F2F1" />
      </svg>
    );
  }

  // Docker
  if (lower === 'dockerfile' || lower.startsWith('docker-compose') || lower === '.dockerignore') {
    return (
      <svg viewBox="0 0 16 16" width={size} height={size} className="shrink-0" fill="none">
        <rect x="3.2" y="6.1" width="2.2" height="2" rx="0.2" fill="#2496ED" />
        <rect x="5.9" y="6.1" width="2.2" height="2" rx="0.2" fill="#2496ED" />
        <rect x="8.6" y="6.1" width="2.2" height="2" rx="0.2" fill="#2496ED" />
        <rect x="5.9" y="3.7" width="2.2" height="2" rx="0.2" fill="#2496ED" />
        <path d="M1.4 8.9h11.3c.6-.2 1.2-.6 1.6-1.2-.3 2.9-2.2 5.4-6.1 5.4-3.7 0-6.1-1.6-6.8-4.2Z" fill="#2496ED" />
      </svg>
    );
  }

  // Go
  if (ext === 'go') {
    return (
      <svg viewBox="0 0 16 16" width={size} height={size} className="shrink-0" fill="none">
        <rect x="1.5" y="3" width="13" height="10" rx="2" fill="#00ADD8" />
        <path d="M7.1 7.6H5.6M7.2 6.8a2 2 0 1 0 .1 2.2M10.8 6.5a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2Z" stroke="#FFFFFF" strokeWidth="1.25" strokeLinecap="round" />
      </svg>
    );
  }

  // C / C++ / Headers
  if (['c', 'h', 'cpp', 'cc', 'cxx', 'hpp'].includes(ext)) {
    const isCpp = ext === 'cpp' || ext === 'cc' || ext === 'cxx' || ext === 'hpp';
    return (
      <svg viewBox="0 0 16 16" width={size} height={size} className="shrink-0" fill="none">
        <path d="M8 1.5 13.8 4.8v6.4L8 14.5 2.2 11.2V4.8L8 1.5Z" fill={isCpp ? '#00599C' : '#5C6BC0'} />
        <path d="M9.6 6.2a2.6 2.6 0 1 0 0 3.6" stroke="#FFFFFF" strokeWidth="1.45" strokeLinecap="round" />
        {isCpp && <path d="M10.8 8h2M11.8 7v2" stroke="#FFFFFF" strokeWidth="1" strokeLinecap="round" />}
      </svg>
    );
  }

  // Java
  if (ext === 'java' || ext === 'jar' || ext === 'class') {
    return (
      <svg viewBox="0 0 16 16" width={size} height={size} className="shrink-0" fill="none">
        <path d="M3.4 7.6h7.2v2.9a3.1 3.1 0 0 1-3.1 3.1H6.5a3.1 3.1 0 0 1-3.1-3.1V7.6Z" fill="#5382A1" />
        <path d="M10.6 8.3h1.1a1.5 1.5 0 0 1 0 3h-1.1" stroke="#5382A1" strokeWidth="1.3" />
        <path d="M5.6 5.8c0-1 1-1.3 1-2.3M8.2 5.8c0-1 1-1.3 1-2.3" stroke="#E76F00" strokeWidth="1.25" strokeLinecap="round" />
      </svg>
    );
  }

  // XML
  if (ext === 'xml' || ext === 'plist') {
    return (
      <svg viewBox="0 0 16 16" width={size} height={size} className="shrink-0" fill="none">
        <path d="M5 4.4 1.6 8 5 11.6M11 4.4 14.4 8 11 11.6M9.1 3 6.9 13" stroke="#8BC34A" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  // GraphQL
  if (ext === 'graphql' || ext === 'gql') {
    return (
      <svg viewBox="0 0 16 16" width={size} height={size} className="shrink-0" fill="none">
        <path d="M8 2.2 13 5.1v5.8L8 13.8 3 10.9V5.1L8 2.2Z" stroke="#E10098" strokeWidth="1.15" />
        <path d="M8 2.2 13 10.9H3L8 2.2Z" stroke="#E10098" strokeWidth="1" />
        <circle cx="8" cy="2.2" r="1.1" fill="#E10098" />
        <circle cx="13" cy="5.1" r="1.1" fill="#E10098" />
        <circle cx="13" cy="10.9" r="1.1" fill="#E10098" />
        <circle cx="8" cy="13.8" r="1.1" fill="#E10098" />
        <circle cx="3" cy="10.9" r="1.1" fill="#E10098" />
        <circle cx="3" cy="5.1" r="1.1" fill="#E10098" />
      </svg>
    );
  }

  // PDF
  if (ext === 'pdf') {
    return (
      <svg viewBox="0 0 16 16" width={size} height={size} className="shrink-0" fill="none">
        <path d="M3 1.8h6.2L13 5.6v8.6H3V1.8Z" fill="#EF5350" />
        <path d="M9.2 1.8v3.8H13" fill="#FFCDD2" />
        <path d="M5 10.2h6M5 12h4.2" stroke="#FFFFFF" strokeWidth="1.1" strokeLinecap="round" />
      </svg>
    );
  }

  // Default crisp VS Code / Material folded document icon
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} className="shrink-0" fill="none">
      <path d="M3.2 1.8h6l3.6 3.6v8.8H3.2V1.8Z" fill="#90A4AE" fillOpacity="0.22" stroke="#90A4AE" strokeWidth="1.1" strokeLinejoin="round" />
      <path d="M9.2 1.8v3.6h3.6" fill="#90A4AE" fillOpacity="0.35" stroke="#90A4AE" strokeWidth="1.05" strokeLinejoin="round" />
    </svg>
  );
});

FileTypeIcon.displayName = 'FileTypeIcon';
