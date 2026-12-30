/**
 * @file src/features/explorer/FileTypeIcon.tsx
 * @description Authentic VS Code Material Icon Theme & vscode-icons vector SVG file and folder icons.
 * Crisp 24x24 geometric silhouettes engineered to stay razor-sharp at 13px–20px.
 */
import React from 'react';
import {
  FileIconThemeId,
  FolderBadgeKind,
  getFolderBadge,
  getFolderIconColor,
  resolveIconStyle,
} from './iconThemeStore';

interface FolderTypeIconProps {
  name: string;
  isOpen: boolean;
  theme: FileIconThemeId;
  fallbackColor: string;
  mutedColor: string;
  size?: number;
}

/**
 * Clean, high-legibility Material Icon Theme bottom-right micro-emblem.
 * Uses a single crisp white-knockout dark badge or pure silhouette so icons stay
 * unmistakable at 14px–16px instead of turning muddy.
 */
function renderFolderEmblem(badge: FolderBadgeKind) {
  switch (badge) {
    case 'src':
      return (
        <g transform="translate(11.2, 10.6)">
          <path d="M5.6 1.8 2 5.4l3.6 3.6" stroke="#1B4332" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <path d="M5.6 1.8 2 5.4l3.6 3.6" stroke="#E8F5E9" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <path d="M8.8 1.8 12.4 5.4 8.8 9" stroke="#1B4332" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <path d="M8.8 1.8 12.4 5.4 8.8 9" stroke="#E8F5E9" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </g>
      );
    case 'components':
      return (
        <g transform="translate(11.6, 10.8)">
          <rect x="0.8" y="0.8" width="4.4" height="4.4" rx="1" fill="#004D40" fillOpacity="0.45" />
          <rect x="6.4" y="0.8" width="4.4" height="4.4" rx="1" fill="#004D40" fillOpacity="0.45" />
          <rect x="0.8" y="6.4" width="4.4" height="4.4" rx="1" fill="#004D40" fillOpacity="0.45" />
          <rect x="6.4" y="6.4" width="4.4" height="4.4" rx="1" fill="#004D40" fillOpacity="0.45" />
          <rect x="1.2" y="1.2" width="3.6" height="3.6" rx="0.7" fill="#E0F7FA" />
          <rect x="6.8" y="1.2" width="3.6" height="3.6" rx="0.7" fill="#80DEEA" />
          <rect x="1.2" y="6.8" width="3.6" height="3.6" rx="0.7" fill="#80DEEA" />
          <rect x="6.8" y="6.8" width="3.6" height="3.6" rx="0.7" fill="#E0F7FA" />
        </g>
      );
    case 'hooks':
      return (
        <g transform="translate(12, 11)">
          <path
            d="M4.5 9.2V4.5a3 3 0 0 1 6 0v.9M4.5 6.8h4.2"
            stroke="#311B92"
            strokeWidth="2.1"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="M4.5 9.2V4.5a3 3 0 0 1 6 0v.9M4.5 6.8h4.2"
            stroke="#EDE7F6"
            strokeWidth="1.25"
            strokeLinecap="round"
            fill="none"
          />
          <circle cx="4.5" cy="9.4" r="1.5" fill="#EDE7F6" />
        </g>
      );
    case 'utils':
      return (
        <g transform="translate(11.6, 10.6)">
          <path
            d="M9.6 2.2a2.6 2.6 0 0 0-3.2 3.2L2.1 9.7a1.1 1.1 0 0 0 1.5 1.5l4.3-4.3a2.6 2.6 0 0 0 3.2-3.2L9.5 5.3 8 3.8l1.6-1.6Z"
            fill="#E0F2F1"
            stroke="#004D40"
            strokeWidth="0.8"
            strokeLinejoin="round"
          />
        </g>
      );
    case 'features':
      return (
        <g transform="translate(11.6, 10.6)">
          <path
            d="M6 1.1 7.5 4.2l3.4.5-2.5 2.4.6 3.4L6 8.9 3 10.5l.6-3.4-2.5-2.4 3.4-.5L6 1.1Z"
            fill="#E8EAF6"
            stroke="#1A237E"
            strokeWidth="0.8"
            strokeLinejoin="round"
          />
        </g>
      );
    case 'tests':
      return (
        <g transform="translate(12, 10.5)">
          <path
            d="M3.2 1.2h4.2M4 1.2v3L1.5 8.8a1 1 0 0 0 .9 1.5h5.8a1 1 0 0 0 .9-1.5L6.6 4.2v-3"
            stroke="#E8F5E9"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="#1B5E20"
            fillOpacity="0.45"
          />
        </g>
      );
    case 'media':
      return (
        <g transform="translate(11.5, 11)">
          <rect x="0.8" y="0.8" width="10.8" height="8.8" rx="1.6" fill="#FCE4EC" fillOpacity="0.92" />
          <circle cx="4" cy="3.7" r="1.15" fill="#AD1457" />
          <path d="M2 8.2 4.8 5.2l2 2 1.6-1.5 2 2.5H2Z" fill="#AD1457" />
        </g>
      );
    case 'styles':
      return (
        <g transform="translate(11.6, 10.8)">
          <path
            d="M6 1C3 1 .8 3 .8 5.6c0 1.8 1.2 2.8 2.5 2.8h1c.6 0 .9.3.9.8 0 .8.6 1.4 1.5 1.4 2.4 0 4.3-2 4.3-4.6C11 3.1 8.8 1 6 1Z"
            fill="#E1F5FE"
          />
          <circle cx="3.8" cy="4.8" r="0.9" fill="#0277BD" />
          <circle cx="5.9" cy="3.1" r="0.9" fill="#0277BD" />
          <circle cx="8.2" cy="4.4" r="0.9" fill="#0277BD" />
        </g>
      );
    case 'docs':
      return (
        <g transform="translate(12, 10.6)">
          <rect x="1.2" y="0.8" width="8.8" height="10" rx="1.5" fill="#E3F2FD" />
          <path d="M3.2 3.8h4.8M3.2 6h4.8M3.2 8.2h3.1" stroke="#1565C0" strokeWidth="1.15" strokeLinecap="round" />
        </g>
      );
    case 'data':
      return (
        <g transform="translate(12, 10.6)">
          <ellipse cx="5.5" cy="2.6" rx="4.2" ry="1.8" fill="#FFF8E1" />
          <path d="M1.3 2.6v3.1c0 1 1.9 1.8 4.2 1.8s4.2-.8 4.2-1.8V2.6" fill="#FFE082" fillOpacity="0.88" />
          <path d="M1.3 5.7v3c0 1 1.9 1.8 4.2 1.8s4.2-.8 4.2-1.8v-3" fill="#FFCA28" fillOpacity="0.95" />
          <path d="M1.3 5.7c0 1 1.9 1.8 4.2 1.8s4.2-.8 4.2-1.8" stroke="#E65100" strokeOpacity="0.45" strokeWidth="0.9" fill="none" />
        </g>
      );
    case 'scripts':
      return (
        <g transform="translate(11.4, 11)">
          <rect x="0.8" y="0.8" width="10.8" height="8.8" rx="1.6" fill="#263238" fillOpacity="0.85" />
          <path d="M3.1 3.4 5.4 5.2 3.1 7M6.3 7.2h2.9" stroke="#FFCC80" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </g>
      );
    case 'tauri':
      return (
        <g transform="translate(11.6, 10.6)">
          <circle cx="4.6" cy="4.2" r="2.8" stroke="#24C8DB" strokeWidth="1.5" fill="none" />
          <circle cx="7.4" cy="7.2" r="2.4" stroke="#FFC131" strokeWidth="1.5" fill="none" />
        </g>
      );
    case 'server':
      return (
        <g transform="translate(11.6, 10.8)">
          <rect x="0.8" y="0.8" width="10.4" height="3.8" rx="1" fill="#E8F5E9" />
          <rect x="0.8" y="5.8" width="10.4" height="3.8" rx="1" fill="#C8E6C9" />
          <circle cx="3" cy="2.7" r="0.85" fill="#2E7D32" />
          <circle cx="3" cy="7.7" r="0.85" fill="#2E7D32" />
        </g>
      );
    case 'config':
      return (
        <g transform="translate(11.8, 10.8)">
          <circle cx="5.5" cy="5.2" r="4.1" stroke="#ECEFF1" strokeWidth="1.4" fill="#37474F" fillOpacity="0.55" />
          <circle cx="5.5" cy="5.2" r="1.5" fill="#ECEFF1" />
          <path d="M5.5 0.5v1.5M5.5 8.4v1.5M0.8 5.2h1.5M8.7 5.2h1.5" stroke="#ECEFF1" strokeWidth="1.35" strokeLinecap="round" />
        </g>
      );
    case 'github':
      return (
        <g transform="translate(11.8, 10.8)">
          <circle cx="5.5" cy="5.2" r="4.5" fill="#ECEFF1" />
          <path
            d="M3.4 4.1c0-.9.5-1.5.5-1.5s.6.2 1 .6c.4-.1.8-.1 1.2 0 .4-.4 1-.6 1-.6s.5.6.5 1.5c.3.4.5.9.5 1.5 0 1.4-.9 2-2 2.2.2.2.3.5.3.9v1.1H4.6V8.7c0-.4.1-.7.3-.9-1.1-.2-2-.8-2-2.2 0-.6.2-1.1.5-1.5Z"
            fill="#263238"
          />
        </g>
      );
    case 'mindforge':
      return (
        <g transform="translate(11.8, 10.8)">
          <path d="M5.5.6 10 3.2v5.1L5.5 10.9 1 8.3V3.2L5.5.6Z" fill="#EDE7F6" />
          <path d="M5.5 2.7 8 4.1v2.9L5.5 8.4 3 7V4.1l2.5-1.4Z" fill="#673AB7" />
        </g>
      );
    case 'node':
      return (
        <g transform="translate(11.8, 10.6)">
          <path d="M5.5.5 10 3.1v5.2L5.5 10.9 1 8.3V3.1L5.5.5Z" fill="#E8F5E9" />
          <path d="M5.5 2.6 8.1 4.1v3L5.5 8.6 2.9 7.1v-3l2.6-1.5Z" fill="#558B2F" />
        </g>
      );
    default:
      return null;
  }
}

export const FolderTypeIcon: React.FC<FolderTypeIconProps> = React.memo(
  ({ name, isOpen, theme, fallbackColor, mutedColor, size = 15 }) => {
    const style = resolveIconStyle(theme);
    const color = getFolderIconColor(name, theme, fallbackColor, mutedColor);
    const badge = style === 'material' ? getFolderBadge(name) : undefined;

    if (style === 'symbols' || style === 'minimal') {
      return (
        <svg
          viewBox="0 0 24 24"
          width={size}
          height={size}
          className="shrink-0"
          fill="none"
          stroke={color}
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {isOpen ? (
            <>
              <path d="M3 19V6a2 2 0 0 1 2-2h4.2l2 2H19a2 2 0 0 1 2 2v1.5" />
              <path d="M3 19h15.2a2 2 0 0 0 1.9-1.4l1.7-5.6A1.5 1.5 0 0 0 20.4 10H6.6a2 2 0 0 0-1.9 1.4L3 19Z" />
            </>
          ) : (
            <path d="M3 18V6a2 2 0 0 1 2-2h4.2l2 2H19a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
          )}
        </svg>
      );
    }

    if (style === 'seti') {
      // Seti (UI) uses clean minimal chevron-like open/closed folder silhouettes
      return (
        <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
          {isOpen ? (
            <>
              <path d="M2.6 7a1.6 1.6 0 0 1 1.6-1.6h4.6l1.7 1.8h9.3a1.6 1.6 0 0 1 1.6 1.6v1H5.1L2.6 18.2V7Z" fill={color} fillOpacity="0.45" />
              <path d="M2.5 18.5 5 10.6h16.4l-2.3 7.3a1.2 1.2 0 0 1-1.14.84H3.6a1.1 1.1 0 0 1-1.1-.24Z" fill={color} fillOpacity="0.88" />
            </>
          ) : (
            <path d="M2.6 6.8A1.6 1.6 0 0 1 4.2 5.2h4.8l1.7 1.9h9.1a1.6 1.6 0 0 1 1.6 1.6v8.9a1.6 1.6 0 0 1-1.6 1.6H4.2a1.6 1.6 0 0 1-1.6-1.6V6.8Z" fill={color} fillOpacity="0.72" />
          )}
        </svg>
      );
    }

    if (style === 'catppuccin') {
      // Catppuccin Mocha rounded pastel folders with soft sheen
      return (
        <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
          {isOpen ? (
            <>
              <path
                d="M2.4 6.5A2.8 2.8 0 0 1 5.2 3.7h4.3l2 2.2h7.3a2.8 2.8 0 0 1 2.8 2.8v1.1H5.4L2.4 18.4V6.5Z"
                fill={color}
                fillOpacity="0.58"
              />
              <path
                d="M2.2 18.6 5.1 9.9h16.4a1.3 1.3 0 0 1 1.24 1.66l-1.9 6.5a2.4 2.4 0 0 1-2.3 1.72H3.9a1.75 1.75 0 0 1-1.7-1.18Z"
                fill={color}
              />
              <path d="M5.6 10.6h15.6" stroke="#FFFFFF" strokeOpacity="0.32" strokeWidth="1" strokeLinecap="round" />
            </>
          ) : (
            <>
              <path
                d="M2.2 6.8A2.8 2.8 0 0 1 5 4h4.5l2 2.2H19A2.8 2.8 0 0 1 21.8 9v8.2A2.8 2.8 0 0 1 19 20H5a2.8 2.8 0 0 1-2.8-2.8V6.8Z"
                fill={color}
                fillOpacity="0.62"
              />
              <path
                d="M2.2 8.7h19.6v8.5A2.8 2.8 0 0 1 19 20H5a2.8 2.8 0 0 1-2.8-2.8V8.7Z"
                fill={color}
              />
              <path d="M2.6 8.8h18.8" stroke="#FFFFFF" strokeOpacity="0.28" strokeWidth="0.95" strokeLinecap="round" />
            </>
          )}
        </svg>
      );
    }

    if (style === 'vscode') {
      return (
        <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
          {isOpen ? (
            <>
              <path
                d="M2.5 6.2A2.2 2.2 0 0 1 4.7 4h4.7l2 2.1h7.9a2.2 2.2 0 0 1 2.2 2.2v1.3H5.2L2.5 18.6V6.2Z"
                fill="#607D8B"
              />
              <path
                d="M2.3 18.6 5.1 9.8h16.6a1.1 1.1 0 0 1 1.05 1.4l-2 6.8a2 2 0 0 1-1.92 1.44H4a1.7 1.7 0 0 1-1.7-0.84Z"
                fill="#90A4AE"
              />
              <path d="M5.4 10.4h16" stroke="#FFFFFF" strokeOpacity="0.22" strokeWidth="0.9" />
            </>
          ) : (
            <>
              <path
                d="M2.2 6.2A2.2 2.2 0 0 1 4.4 4h4.9l2 2.2h8.3a2.2 2.2 0 0 1 2.2 2.2v9.4a2.2 2.2 0 0 1-2.2 2.2H4.4a2.2 2.2 0 0 1-2.2-2.2V6.2Z"
                fill="#607D8B"
              />
              <path
                d="M2.2 8.6h19.6v9.2a2.2 2.2 0 0 1-2.2 2.2H4.4a2.2 2.2 0 0 1-2.2-2.2V8.6Z"
                fill="#90A4AE"
              />
              <path d="M2.2 8.6h19.6" stroke="#FFFFFF" strokeOpacity="0.18" strokeWidth="0.9" />
            </>
          )}
        </svg>
      );
    }

    // Authentic Material Icon Theme 24x24 folder silhouette + crisp micro-emblem
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        {isOpen ? (
          <>
            <path
              d="M2.2 6.3A2.3 2.3 0 0 1 4.5 4h4.8l2 2.1h8.1a2.3 2.3 0 0 1 2.3 2.3v1.4H5.3L2.2 18.8V6.3Z"
              fill={color}
              fillOpacity="0.68"
            />
            <path
              d="M2.1 19 4.9 9.7h16.9a1.15 1.15 0 0 1 1.1 1.46l-2 6.85a2 2 0 0 1-1.92 1.44H3.8a1.7 1.7 0 0 1-1.7-0.45Z"
              fill={color}
            />
            <path d="M5.3 10.3h16.1" stroke="#FFFFFF" strokeOpacity="0.24" strokeWidth="0.85" />
          </>
        ) : (
          <>
            <path
              d="M2 6.4A2.4 2.4 0 0 1 4.4 4h4.9l2 2.2h8.3A2.4 2.4 0 0 1 22 8.6v9a2.4 2.4 0 0 1-2.4 2.4H4.4A2.4 2.4 0 0 1 2 17.6V6.4Z"
              fill={color}
              fillOpacity="0.72"
            />
            <path
              d="M2 8.5h20v9.1a2.4 2.4 0 0 1-2.4 2.4H4.4A2.4 2.4 0 0 1 2 17.6V8.5Z"
              fill={color}
            />
            <path d="M2 8.5h20" stroke="#FFFFFF" strokeOpacity="0.2" strokeWidth="0.85" />
          </>
        )}
        {badge ? renderFolderEmblem(badge) : null}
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
  const style = resolveIconStyle(theme);
  const lower = name.toLowerCase();
  const ext = lower.includes('.') ? lower.slice(lower.lastIndexOf('.') + 1) : '';

  if (style === 'minimal') {
    return (
      <svg
        viewBox="0 0 24 24"
        width={size}
        height={size}
        className="shrink-0 opacity-65"
        fill="none"
        stroke={mutedColor}
        strokeWidth="1.75"
        strokeLinejoin="round"
      >
        <path d="M6 3h8l5 5v13H6V3Z" />
        <path d="M14 3v5h5" />
      </svg>
    );
  }

  // package.json — authentic Node/npm green hexagon
  if (lower === 'package.json') {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <path d="M12 2 20.6 7v10L12 22l-8.6-5V7L12 2Z" fill="#68A063" />
        <path d="M12 2v20l8.6-5V7L12 2Z" fill="#8CC84B" fillOpacity="0.34" />
        <path d="M8.5 15V9l7 6V9" stroke="#FFFFFF" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  // Lockfiles — crisp Material padlock
  if (
    lower === 'package-lock.json' ||
    lower === 'cargo.lock' ||
    lower === 'pnpm-lock.yaml' ||
    lower === 'yarn.lock' ||
    lower === 'bun.lock' ||
    lower === 'bun.lockb'
  ) {
    const body = lower === 'package-lock.json' ? '#CB3837' : lower === 'cargo.lock' ? '#E4723C' : '#FBC02D';
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <path d="M7.5 10.5V7.8a4.5 4.5 0 0 1 9 0v2.7" stroke="#90A4AE" strokeWidth="2.2" strokeLinecap="round" />
        <rect x="4.5" y="10" width="15" height="11" rx="2.5" fill={body} />
        <circle cx="12" cy="14.8" r="1.5" fill="#FFFFFF" fillOpacity="0.92" />
        <path d="M12 16v2.1" stroke="#FFFFFF" strokeOpacity="0.92" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }

  // tsconfig.json / jsconfig.json
  if ((lower.startsWith('tsconfig') || lower.startsWith('jsconfig')) && ext === 'json') {
    const isJs = lower.startsWith('jsconfig');
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <rect x="2.5" y="2.5" width="19" height="19" rx="3" fill={isJs ? '#F7DF1E' : '#3178C6'} />
        <path
          d={isJs ? 'M8.5 10.5v5.2c0 1.3-.7 2-1.9 2-.8 0-1.4-.3-1.8-.9' : 'M5.5 10.5h6M8.5 10.5v7'}
          stroke={isJs ? '#1E1E1E' : '#FFFFFF'}
          strokeWidth="2.1"
          strokeLinecap="round"
        />
        <circle cx="16.8" cy="16.8" r="3.6" fill={isJs ? '#B45309' : '#1E4D84'} />
        <circle cx="16.8" cy="16.8" r="1.4" fill="#FFFFFF" />
      </svg>
    );
  }

  // vite.config.*
  if (lower.startsWith('vite.config.')) {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <path d="M21.4 4.8 12.6 20.6a.7.7 0 0 1-1.22 0L2.6 4.8a.7.7 0 0 1 .76-1.02L12 5.3l8.64-1.52a.7.7 0 0 1 .76 1.02Z" fill="#646CFF" />
        <path d="M15.8 2.6 9.5 3.8l-.4 6.5 3-.6-.7 4.2 2-.6-.9 5.3 4.9-8.2-2.8.5 1.2-8.3Z" fill="#FFD62E" />
      </svg>
    );
  }

  // tailwind.config.*
  if (lower.startsWith('tailwind.config.')) {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <path
          d="M12 6c-2.67 0-4.33 1.33-5 4 1-1.33 2.17-1.83 3.5-1.5.76.19 1.31.74 1.91 1.35.98 1 2.09 2.15 4.59 2.15 2.67 0 4.33-1.33 5-4-1 1.33-2.17 1.83-3.5 1.5-.76-.19-1.3-.74-1.91-1.35C15.61 7.15 14.5 6 12 6ZM7 12c-2.67 0-4.33 1.33-5 4 1-1.33 2.17-1.83 3.5-1.5.76.19 1.3.74 1.91 1.35C8.39 16.85 9.5 18 12 18c2.67 0 4.33-1.33 5-4-1 1.33-2.17 1.83-3.5 1.5-.76-.19-1.3-.74-1.91-1.35C10.61 13.15 9.5 12 7 12Z"
          fill="#38BDF8"
        />
      </svg>
    );
  }

  // next.config.*
  if (lower.startsWith('next.config.')) {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <circle cx="12" cy="12" r="9.5" fill="#18181B" stroke="#71717A" strokeWidth="1.2" />
        <path d="M8.5 16V8.2l9.2 11.4M15.5 8.2v5.4" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  // eslint / prettier configs
  if (lower.includes('eslint')) {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <path d="M12 2.2 20.5 7v10L12 21.8 3.5 17V7L12 2.2Z" stroke="#8080F2" strokeWidth="2.1" />
        <path d="M12 7.2 16 9.5v4.6L12 16.4l-4-2.3V9.5l4-2.3Z" fill="#4B32C3" />
      </svg>
    );
  }
  if (lower.includes('prettier')) {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <rect x="3" y="4" width="12" height="2.4" rx="1.2" fill="#56B3B4" />
        <rect x="3" y="8.4" width="17" height="2.4" rx="1.2" fill="#F7B93E" />
        <rect x="3" y="12.8" width="9" height="2.4" rx="1.2" fill="#EA5E5E" />
        <rect x="13.5" y="12.8" width="6.5" height="2.4" rx="1.2" fill="#BF85BF" />
        <rect x="3" y="17.2" width="14" height="2.4" rx="1.2" fill="#56B3B4" />
      </svg>
    );
  }

  // tauri.conf.json
  if (lower.startsWith('tauri.conf')) {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <circle cx="9.8" cy="9.6" r="5" stroke="#24C8DB" strokeWidth="2.4" />
        <circle cx="14.2" cy="14.8" r="4.4" stroke="#FFC131" strokeWidth="2.4" />
        <circle cx="9.8" cy="9.6" r="1.4" fill="#24C8DB" />
        <circle cx="14.2" cy="14.8" r="1.3" fill="#FFC131" />
      </svg>
    );
  }

  // Cargo.toml
  if (lower === 'cargo.toml') {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <rect x="3" y="6.5" width="18" height="14" rx="2" fill="#E4723C" />
        <path d="M6.5 6.5V4h11v2.5" stroke="#C2410C" strokeWidth="2" />
        <path d="M3 11.2h18M9 11.2v9.3M15 11.2v9.3" stroke="#FFF7ED" strokeOpacity="0.65" strokeWidth="1.3" />
      </svg>
    );
  }

  // README.md
  if (lower === 'readme.md' || lower === 'readme') {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <circle cx="12" cy="12" r="9.5" fill="#42A5F5" />
        <circle cx="12" cy="7.4" r="1.45" fill="#FFFFFF" />
        <rect x="10.65" y="10.2" width="2.7" height="7" rx="1.35" fill="#FFFFFF" />
      </svg>
    );
  }

  // CHANGELOG.md
  if (lower === 'changelog.md') {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <circle cx="12" cy="12" r="9.5" fill="#8BC34A" />
        <path d="M12 6.6v5.8l3.8 2.4" stroke="#FFFFFF" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  // LICENSE
  if (lower === 'license' || lower === 'license.md' || lower === 'license.txt') {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <path d="M8.6 14.2 7 22l5-2.6L17 22l-1.6-7.8" fill="#F59E0B" />
        <circle cx="12" cy="9.5" r="6" fill="#FACC15" />
        <circle cx="12" cy="9.5" r="3.2" fill="#FEF9C3" fillOpacity="0.65" />
      </svg>
    );
  }

  // Git files & .aiexclude
  if (lower.startsWith('.git') || lower === '.aiexclude') {
    const bg = lower === '.aiexclude' ? '#607D8B' : '#F05032';
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <path
          d="M21.6 10.9 13.1 2.4a1.55 1.55 0 0 0-2.2 0L9.1 4.2l2.2 2.2a1.85 1.85 0 0 1 2.34 2.36l2.14 2.14a1.85 1.85 0 1 1-1.1 1.04l-2-2v5.26a1.85 1.85 0 1 1-1.52-.06V9.8a1.85 1.85 0 0 1-1-2.42L8 5.2 2.4 10.9a1.55 1.55 0 0 0 0 2.2l8.5 8.5a1.55 1.55 0 0 0 2.2 0l8.5-8.5a1.55 1.55 0 0 0 0-2.2Z"
          fill={bg}
        />
      </svg>
    );
  }

  // .env* — iconic yellow key
  if (ext === 'env' || lower.startsWith('.env')) {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <circle cx="8" cy="12" r="4.8" stroke="#ECD53F" strokeWidth="2.4" />
        <path d="M12.8 12h8.6M17.8 12v3.6M20.6 12v2.7" stroke="#ECD53F" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    );
  }

  // React TSX / JSX — crisp triple-orbit atom
  if (ext === 'tsx' || ext === 'jsx') {
    const c = ext === 'tsx' ? '#00D8FF' : '#FFCA28';
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <circle cx="12" cy="12" r="2.1" fill={c} />
        <ellipse cx="12" cy="12" rx="9.8" ry="3.75" stroke={c} strokeWidth="1.5" />
        <ellipse cx="12" cy="12" rx="9.8" ry="3.75" stroke={c} strokeWidth="1.5" transform="rotate(60 12 12)" />
        <ellipse cx="12" cy="12" rx="9.8" ry="3.75" stroke={c} strokeWidth="1.5" transform="rotate(120 12 12)" />
      </svg>
    );
  }

  // TypeScript definition (.d.ts)
  if (lower.endsWith('.d.ts')) {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <rect x="2.2" y="2.2" width="19.6" height="19.6" rx="2.6" fill="#1E3A5F" stroke="#42A5F5" strokeWidth="1.5" />
        <path
          d="M6.4 10.6h5M8.9 10.6v7.6M18.3 12c-.55-.8-1.45-1.2-2.6-1.1-1.35.12-2.1.85-2.1 1.75 0 1 .85 1.48 2.25 1.75 1.45.28 2.65.78 2.65 2.08 0 1.28-1.1 2.15-2.75 2.15-1.48 0-2.5-.58-3.05-1.42"
          stroke="#90CAF9"
          strokeWidth="1.95"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  // TypeScript — authentic #3178C6 square badge with exact white TS proportions
  if (ext === 'ts' || ext === 'mts' || ext === 'cts') {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <rect x="2" y="2" width="20" height="20" rx="2.4" fill="#3178C6" />
        <path d="M5.6 10.9h6.3M8.75 10.9v8.1" stroke="#FFFFFF" strokeWidth="2.15" strokeLinecap="square" />
        <path
          d="M19.2 12.2c-.55-.78-1.48-1.18-2.62-1.08-1.32.12-2.12.82-2.12 1.72 0 .96.82 1.46 2.25 1.75 1.48.3 2.66.78 2.66 2.06 0 1.3-1.1 2.18-2.82 2.18-1.5 0-2.52-.56-3.08-1.42"
          stroke="#FFFFFF"
          strokeWidth="2.05"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  // JavaScript — authentic #F7DF1E square badge with exact dark JS proportions
  if (ext === 'js' || ext === 'mjs' || ext === 'cjs') {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <rect x="2" y="2" width="20" height="20" rx="2.4" fill="#F7DF1E" />
        <path d="M10.4 10.8v5.95c0 1.48-.8 2.3-2.2 2.3-.9 0-1.58-.42-1.98-1.08" stroke="#1E1E1E" strokeWidth="2.2" strokeLinecap="round" />
        <path
          d="M19.1 12.2c-.55-.78-1.48-1.18-2.62-1.08-1.32.12-2.12.82-2.12 1.72 0 .96.82 1.46 2.25 1.75 1.48.3 2.66.78 2.66 2.06 0 1.3-1.1 2.18-2.82 2.18-1.5 0-2.52-.56-3.08-1.42"
          stroke="#1E1E1E"
          strokeWidth="2.05"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  // Python — official dual-tone interlocking serpents
  if (ext === 'py' || ext === 'pyi' || ext === 'pyw') {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <path
          d="M11.9 2.2c-4.3 0-4 1.86-4 1.86v2.76h4.6v.82H5.8S2.9 7.3 2.9 11.7s2.36 4.2 2.36 4.2h1.6v-2.14s-.1-2.46 2.4-2.46h4.34s2.3-.04 2.3-2.28V4.48S16.25 2.2 11.9 2.2ZM9.85 3.8a.86.86 0 1 1 0 1.72.86.86 0 0 1 0-1.72Z"
          fill="#3776AB"
        />
        <path
          d="M12.1 21.8c4.3 0 4-1.86 4-1.86v-2.76h-4.6v-.82h6.7s2.9.34 2.9-4.06-2.36-4.2-2.36-4.2h-1.6v2.14s.1 2.46-2.4 2.46h-4.34s-2.3.04-2.3 2.28v4.54s-.35 2.28 4 2.28Zm2.05-1.6a.86.86 0 1 1 0-1.72.86.86 0 0 1 0 1.72Z"
          fill="#FFD43B"
        />
      </svg>
    );
  }

  // HTML5 — exact shield
  if (ext === 'html' || ext === 'htm') {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <path d="M3.2 2.4h17.6l-1.6 17L12 21.6l-7.2-2.2-1.6-17Z" fill="#E44D26" />
        <path d="M12 3.9v16.1l5.8-1.7 1.3-14.4H12Z" fill="#F16529" />
        <path d="M16.9 7.5H7.2l.3 3.9h9l-.35 4.2L12 16.9l-4-1.2-.22-2.4" stroke="#FFFFFF" strokeWidth="1.95" strokeLinecap="square" strokeLinejoin="miter" />
      </svg>
    );
  }

  // CSS3 — exact shield
  if (ext === 'css') {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <path d="M3.2 2.4h17.6l-1.6 17L12 21.6l-7.2-2.2-1.6-17Z" fill="#264DE4" />
        <path d="M12 3.9v16.1l5.8-1.7 1.3-14.4H12Z" fill="#2965F1" />
        <path d="M7.2 7.5h9.6l-.4 4.1H9.1m7.3 0-.45 4.2L12 16.9l-4-1.2-.22-2.1" stroke="#FFFFFF" strokeWidth="1.95" strokeLinecap="square" strokeLinejoin="miter" />
      </svg>
    );
  }

  // SCSS / SASS / LESS
  if (ext === 'scss' || ext === 'sass' || ext === 'less') {
    const bg = ext === 'less' ? '#1D365D' : '#CD6799';
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <rect x="2.4" y="2.4" width="19.2" height="19.2" rx="3.4" fill={bg} />
        <path d="M16 8.3c-.6-1.1-2-1.7-3.9-1.5-2 .15-3.4 1.2-3.4 2.7 0 1.5 1.4 2.1 3.4 2.6 2.1.45 3.6 1.2 3.6 3 0 1.8-1.5 3-3.9 3-2 0-3.5-.8-4.2-2" stroke="#FFFFFF" strokeWidth="2.1" strokeLinecap="round" />
      </svg>
    );
  }

  // JSON / JSONC — Material amber braces
  if (ext === 'json' || ext === 'jsonc') {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <path
          d="M8.8 4C6.8 4 5.7 5 5.7 6.9v2.7c0 1.2-.6 2-1.8 2.4 1.2.4 1.8 1.2 1.8 2.4v2.7c0 1.9 1.1 2.9 3.1 2.9"
          stroke="#FBC02D"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M15.2 4c2 0 3.1 1 3.1 2.9v2.7c0 1.2.6 2 1.8 2.4-1.2.4-1.8 1.2-1.8 2.4v2.7c0 1.9-1.1 2.9-3.1 2.9"
          stroke="#FBC02D"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="12" cy="12" r="1.45" fill="#FBC02D" />
      </svg>
    );
  }

  // Markdown / MDX — clean card
  if (ext === 'md' || ext === 'mdx') {
    const c = ext === 'mdx' ? '#FFB300' : '#42A5F5';
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <rect x="1.8" y="4.8" width="20.4" height="14.4" rx="2.4" fill={c} />
        <path d="M5 15.6V8.4l2.9 3.5 2.9-3.5v7.2" stroke="#FFFFFF" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M16.8 8.4v6.8m0 0-2.4-2.5m2.4 2.5 2.4-2.5" stroke="#FFFFFF" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  // Rust — crisp copper cogwheel
  if (ext === 'rs') {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <circle cx="12" cy="12" r="7" stroke="#DE753F" strokeWidth="3.1" />
        <path
          d="M12 1.9v2.4M12 19.7v2.4M1.9 12h2.4M19.7 12h2.4M4.8 4.8l1.8 1.8M17.4 17.4l1.8 1.8M19.2 4.8l-1.8 1.8M6.6 17.4l-1.8 1.8"
          stroke="#DE753F"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
        <path d="M9.6 15V9.3h3.2c1.1 0 1.8.65 1.8 1.65 0 .9-.58 1.5-1.4 1.65l1.65 2.4" stroke="#F8FAFC" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  // Ruby / Cask
  if (ext === 'rb' || ext === 'cask') {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <path d="M6.3 3.5h11.4l4 5.5L12 20.8 2.3 9 6.3 3.5Z" fill="#E53935" />
        <path d="M6.3 3.5 12 9H2.3l4-5.5ZM17.7 3.5 21.7 9H12l5.7-5.5Z" fill="#FF8A80" fillOpacity="0.45" />
        <path d="M2.3 9h19.4L12 20.8 2.3 9Z" fill="#B71C1C" fillOpacity="0.28" />
      </svg>
    );
  }

  // Lua — deep indigo planet + crater + satellite
  if (ext === 'lua') {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <circle cx="11" cy="13.2" r="7.5" fill="#3F51B5" />
        <circle cx="13.8" cy="10.2" r="2.2" fill="#FFFFFF" />
        <circle cx="19.6" cy="4.6" r="2.1" fill="#5C6BC0" />
      </svg>
    );
  }

  // SQL / Postgres / SQLite / DB — clean 3-tier cylinder
  if (ext === 'sql' || ext === 'psql' || ext === 'sqlite' || ext === 'db') {
    const main = lower.includes('pg') || lower.includes('postgres') ? '#336791' : ext === 'sqlite' ? '#42A5F5' : '#FFCA28';
    const top = lower.includes('pg') || lower.includes('postgres') ? '#64B5F6' : ext === 'sqlite' ? '#90CAF9' : '#FFE082';
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <path d="M4 6.2v11.6c0 1.8 3.6 3.2 8 3.2s8-1.4 8-3.2V6.2H4Z" fill={main} />
        <ellipse cx="12" cy="6.2" rx="8" ry="3.1" fill={top} />
        <path d="M4 10.1c0 1.65 3.6 3 8 3s8-1.35 8-3M4 14c0 1.65 3.6 3 8 3s8-1.35 8-3" stroke="#1E1E1E" strokeOpacity="0.28" strokeWidth="1.2" />
      </svg>
    );
  }

  // Shell / Bash / Zsh / PowerShell
  if (
    ['sh', 'bash', 'zsh', 'ps1', 'bat', 'cmd'].includes(ext) ||
    lower === '.bashrc' ||
    lower === '.bash_profile' ||
    lower === '.zshrc'
  ) {
    const accent = ext === 'ps1' ? '#42A5F5' : '#4ADE80';
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <rect x="2" y="3.8" width="20" height="16.4" rx="2.8" fill="#1E293B" stroke="#475569" strokeWidth="1.2" />
        <path d="M6.3 9l4.2 3.2-4.2 3.2M12.2 15.8h5.4" stroke={accent} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  // YAML / YML
  if (ext === 'yaml' || ext === 'yml') {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <rect x="2.6" y="3.2" width="18.8" height="17.6" rx="2.8" fill="#EF5350" />
        <path d="M6.4 8h3.2L12 11.8 14.4 8h3.2M12 11.8v5.1" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  // TOML / INI / CONF
  if (ext === 'toml' || ext === 'ini' || ext === 'conf' || ext === 'cfg') {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <path d="M6.8 3.6H3.6v16.8h3.2M17.2 3.6h3.2v16.8h-3.2" stroke="#90A4AE" strokeWidth="2.2" strokeLinecap="square" />
        <path d="M8.1 7.8h7.8M12 7.8v8.8" stroke="#EF5350" strokeWidth="2.3" strokeLinecap="round" />
      </svg>
    );
  }

  // Vue / Svelte / Astro
  if (ext === 'vue') {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <path d="M2 4h4l6 10.4L18 4h4L12 21.3 2 4Z" fill="#41B883" />
        <path d="M6 4h4l2 3.5L14 4h4l-6 10.4L6 4Z" fill="#35495E" />
      </svg>
    );
  }
  if (ext === 'svelte') {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <path d="M18.3 5.2c-1.8-2.5-5.3-3.2-7.8-1.5L6.1 6.6a5.4 5.4 0 0 0-2 6.8l.4.9-.5.9a5.4 5.4 0 0 0 1.6 6.1c1.9 1.6 4.7 1.8 6.9.4l4.4-2.8a5.4 5.4 0 0 0 2-6.8l-.4-.9.5-.9a5.4 5.4 0 0 0-.7-5.1Z" fill="#FF3E00" />
        <path d="M10.4 17.6a3 3 0 0 1-3.1-1.3 2.7 2.7 0 0 1 .7-3.6l.6-.4 1.1 1.6-.6.4a.8.8 0 0 0-.2 1.1c.3.4.9.5 1.3.2l4.4-2.8a.8.8 0 0 0 .2-1.1.8.8 0 0 0-1.1-.2l-.6.4-1.1-1.6.6-.4a2.8 2.8 0 0 1 3.8.7 2.7 2.7 0 0 1-.7 3.6l-4.4 2.8c-.3.1-.6.2-.9.2Z" fill="#FFFFFF" />
      </svg>
    );
  }
  if (ext === 'astro') {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <path d="M8 17.5 11.4 5.6a.7.7 0 0 1 1.34 0L16 17.5l-2.6-1.4-1.4-5.2-1.4 5.2L8 17.5Z" fill="#FFFFFF" />
        <path d="M9.6 17.2c.6 1.8 1.9 3 3.7 3.3-1-1.1-1.2-2.2-.8-3.4-.9.4-2 .4-2.9.1Z" fill="#FF5D01" />
      </svg>
    );
  }

  // SVG
  if (ext === 'svg') {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <path d="M12 3.2 20.6 12 12 20.8 3.4 12 12 3.2Z" fill="#FFB300" fillOpacity="0.2" stroke="#FFB300" strokeWidth="1.8" />
        <circle cx="12" cy="3.5" r="1.8" fill="#FFB300" />
        <circle cx="20.4" cy="12" r="1.8" fill="#FFB300" />
        <circle cx="12" cy="20.5" r="1.8" fill="#FFB300" />
        <circle cx="3.6" cy="12" r="1.8" fill="#FFB300" />
      </svg>
    );
  }

  // Images & Icons
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'icns', 'bmp'].includes(ext)) {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <rect x="2.2" y="3.6" width="19.6" height="16.8" rx="2.6" fill="#26A69A" />
        <circle cx="7.8" cy="8.8" r="1.9" fill="#FFE082" />
        <path d="M3.4 18.8 8.8 12.2l3.9 4.2 2.8-3 5.1 5.4H3.4Z" fill="#E0F2F1" />
      </svg>
    );
  }

  // Docker
  if (lower === 'dockerfile' || lower.startsWith('docker-compose') || lower === '.dockerignore') {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <rect x="4.8" y="9.1" width="3.2" height="3" rx="0.3" fill="#2496ED" />
        <rect x="8.8" y="9.1" width="3.2" height="3" rx="0.3" fill="#2496ED" />
        <rect x="12.8" y="9.1" width="3.2" height="3" rx="0.3" fill="#2496ED" />
        <rect x="8.8" y="5.5" width="3.2" height="3" rx="0.3" fill="#2496ED" />
        <path d="M2 13.4h17c.9-.3 1.8-.9 2.4-1.8-.4 4.3-3.3 8.1-9.2 8.1-5.6 0-9.1-2.4-10.2-6.3Z" fill="#2496ED" />
      </svg>
    );
  }

  // Go
  if (ext === 'go') {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <rect x="2" y="4.5" width="20" height="15" rx="3" fill="#00ADD8" />
        <path d="M10.7 11.4H8.4M10.8 10.2a3 3 0 1 0 .1 3.3M16.2 9.8a2.4 2.4 0 1 0 0 4.8 2.4 2.4 0 0 0 0-4.8Z" stroke="#FFFFFF" strokeWidth="1.9" strokeLinecap="round" />
      </svg>
    );
  }

  // C / C++ / Headers
  if (['c', 'h', 'cpp', 'cc', 'cxx', 'hpp'].includes(ext)) {
    const isCpp = ext === 'cpp' || ext === 'cc' || ext === 'cxx' || ext === 'hpp';
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <path d="M12 2.2 20.6 7.2v9.6L12 21.8 3.4 16.8V7.2L12 2.2Z" fill={isCpp ? '#00599C' : '#5C6BC0'} />
        <path d="M14.4 9.3a3.9 3.9 0 1 0 0 5.4" stroke="#FFFFFF" strokeWidth="2.1" strokeLinecap="round" />
        {isCpp && <path d="M16.2 12h3M17.7 10.5v3" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" />}
      </svg>
    );
  }

  // Java / Kotlin / Swift / PHP / Dart / Prisma
  if (ext === 'java' || ext === 'jar' || ext === 'class') {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <path d="M5.2 11.4h10.8v4.3a4.6 4.6 0 0 1-4.6 4.6H9.8a4.6 4.6 0 0 1-4.6-4.6v-4.3Z" fill="#5382A1" />
        <path d="M16 12.4h1.6a2.2 2.2 0 0 1 0 4.4H16" stroke="#5382A1" strokeWidth="1.9" />
        <path d="M8.4 8.6c0-1.5 1.5-1.9 1.5-3.4M12.3 8.6c0-1.5 1.5-1.9 1.5-3.4" stroke="#E76F00" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  }
  if (ext === 'kt' || ext === 'kts') {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <path d="M3 3h18l-9 9 9 9H3V3Z" fill="#7F52FF" />
      </svg>
    );
  }
  if (ext === 'prisma') {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <path d="M12.2 2.5 4.2 16.8l4.8 4.6 10.9-3.6L12.2 2.5Zm0 4.1 4.6 9.3-6.7 2.2 2.1-11.5Z" fill="#5A67D8" />
      </svg>
    );
  }

  // XML
  if (ext === 'xml' || ext === 'plist') {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <path d="M7.5 6.6 2.4 12l5.1 5.4M16.5 6.6 21.6 12l-5.1 5.4M13.6 4.5l-3.2 15" stroke="#8BC34A" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  // GraphQL
  if (ext === 'graphql' || ext === 'gql') {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <path d="M12 3.3 19.5 7.6v8.8L12 20.7 4.5 16.4V7.6L12 3.3Z" stroke="#E10098" strokeWidth="1.6" />
        <path d="M12 3.3 19.5 16.4H4.5L12 3.3Z" stroke="#E10098" strokeWidth="1.4" />
        <circle cx="12" cy="3.3" r="1.6" fill="#E10098" />
        <circle cx="19.5" cy="7.6" r="1.6" fill="#E10098" />
        <circle cx="19.5" cy="16.4" r="1.6" fill="#E10098" />
        <circle cx="12" cy="20.7" r="1.6" fill="#E10098" />
        <circle cx="4.5" cy="16.4" r="1.6" fill="#E10098" />
        <circle cx="4.5" cy="7.6" r="1.6" fill="#E10098" />
      </svg>
    );
  }

  // CSV / TSV
  if (ext === 'csv' || ext === 'tsv') {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <rect x="3" y="4" width="18" height="16" rx="2.4" fill="#2E7D32" />
        <path d="M3 9.5h18M3 14.5h18M9 9.5v10.5M15 9.5v10.5" stroke="#E8F5E9" strokeWidth="1.4" strokeOpacity="0.85" />
      </svg>
    );
  }

  // PDF
  if (ext === 'pdf') {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <path d="M4.5 2.6h9.4L19.5 8.2v13.2h-15V2.6Z" fill="#EF5350" />
        <path d="M13.9 2.6v5.6h5.6" fill="#FFCDD2" />
        <path d="M7.5 15.3h9M7.5 18h6.2" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }

  // Archives
  if (['zip', 'tar', 'gz', 'tgz', '7z', 'rar'].includes(ext)) {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <rect x="4" y="3" width="16" height="18" rx="2.4" fill="#8D6E63" />
        <path d="M12 3v2M12 7v2M12 11v2" stroke="#FFF8E1" strokeWidth="2.2" strokeLinecap="square" />
        <rect x="9.5" y="14.5" width="5" height="4" rx="1" fill="#FFF8E1" />
      </svg>
    );
  }

  // Plain text / Logs
  if (ext === 'txt' || ext === 'log') {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
        <path d="M4.8 2.6h9.2L19.4 8v13.4H4.8V2.6Z" fill="#90A4AE" fillOpacity="0.22" stroke="#90A4AE" strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M14 2.6V8h5.4" fill="#90A4AE" fillOpacity="0.32" stroke="#90A4AE" strokeWidth="1.4" strokeLinejoin="round" />
        <path d="M8 12h8M8 15.2h8M8 18.2h5" stroke="#90A4AE" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }

  // Default crisp Material folded document icon
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" fill="none">
      <path d="M4.8 2.6h9.2L19.4 8v13.4H4.8V2.6Z" fill="#90A4AE" fillOpacity="0.22" stroke="#90A4AE" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M14 2.6V8h5.4" fill="#90A4AE" fillOpacity="0.35" stroke="#90A4AE" strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  );
});

FileTypeIcon.displayName = 'FileTypeIcon';
