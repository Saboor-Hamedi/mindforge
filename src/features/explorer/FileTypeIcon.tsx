/**
 * @file src/features/explorer/FileTypeIcon.tsx
 * @description VS Code & Material Icon Theme-grade SVG file and folder icons for ExplorerSidebar.
 * Adapts cleanly across `material`, `vscode`, `symbols`, and `minimal` icon themes.
 */
import React from 'react';
import { FileIconThemeId, getFolderIconColor } from './iconThemeStore';

interface FolderTypeIconProps {
  name: string;
  isOpen: boolean;
  theme: FileIconThemeId;
  fallbackColor: string;
  mutedColor: string;
}

export const FolderTypeIcon: React.FC<FolderTypeIconProps> = React.memo(
  ({ name, isOpen, theme, fallbackColor, mutedColor }) => {
    const color = getFolderIconColor(name, theme, fallbackColor, mutedColor);

    if (theme === 'symbols' || theme === 'minimal') {
      return (
        <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0" fill="none" stroke={color} strokeWidth="1.35">
          {isOpen ? (
            <path d="M1.75 4.25A1.25 1.25 0 0 1 3 3h3l1.3 1.4H13a1.25 1.25 0 0 1 1.25 1.25v.6H3.3L1.75 12.25V4.25Zm0 8L3.3 6.25h11l-1.55 6H1.75Z" strokeLinejoin="round" />
          ) : (
            <path d="M1.75 4.25A1.25 1.25 0 0 1 3 3h3l1.3 1.4H13a1.25 1.25 0 0 1 1.25 1.25v6.1A1.25 1.25 0 0 1 13 13H3a1.25 1.25 0 0 1-1.25-1.25v-7.5Z" strokeLinejoin="round" />
          )}
        </svg>
      );
    }

    // Solid Material / VS Code style filled folder icon
    return (
      <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0" fill={color}>
        {isOpen ? (
          <>
            <path opacity="0.65" d="M1.5 3.75A1.25 1.25 0 0 1 2.75 2.5h3.1l1.35 1.4h6.05A1.25 1.25 0 0 1 14.5 5.15V6H2.7L1.5 11.5v-7.75Z" />
            <path d="M1.6 12.2 2.9 6.5h11.7l-1.3 5.7a1 1 0 0 1-.97.8H2.57a1 1 0 0 1-.97-.8Z" />
          </>
        ) : (
          <path d="M1.5 3.75A1.25 1.25 0 0 1 2.75 2.5h3.1l1.35 1.4h6.05A1.25 1.25 0 0 1 14.5 5.15v7.1a1.25 1.25 0 0 1-1.25 1.25H2.75A1.25 1.25 0 0 1 1.5 12.25v-8.5Z" />
        )}
      </svg>
    );
  }
);

FolderTypeIcon.displayName = 'FolderTypeIcon';

interface FileTypeIconProps {
  name: string;
  theme: FileIconThemeId;
  mutedColor: string;
}

function renderMonogram(text: string, bg: string, fg: string, mono = false) {
  return (
    <span
      className="inline-flex h-[15px] w-[15px] shrink-0 items-center justify-center rounded-[3px] leading-none font-bold select-none"
      style={{
        backgroundColor: bg,
        color: fg,
        fontSize: text.length > 2 ? '6.5px' : '7.5px',
        fontFamily: mono ? 'ui-monospace, monospace' : 'system-ui, sans-serif',
        letterSpacing: '-0.03em',
      }}
    >
      {text}
    </span>
  );
}

export const FileTypeIcon: React.FC<FileTypeIconProps> = React.memo(({ name, theme, mutedColor }) => {
  const lower = name.toLowerCase();
  const ext = lower.includes('.') ? lower.slice(lower.lastIndexOf('.') + 1) : '';

  if (theme === 'minimal') {
    return (
      <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0 opacity-70" fill="none" stroke={mutedColor} strokeWidth="1.3">
        <path d="M3.5 2h5.8L12.5 5.2V14h-9V2Z" strokeLinejoin="round" />
        <path d="M9 2v3.5h3.5" strokeLinejoin="round" />
      </svg>
    );
  }

  // Git files (.gitignore, .gitattributes, .gitmodules)
  if (lower.startsWith('.git')) {
    return (
      <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0" fill="none">
        <rect x="1.5" y="1.5" width="13" height="13" rx="3" fill="#F05032" fillOpacity="0.18" />
        <circle cx="5.5" cy="5" r="1.4" fill="#F05032" />
        <circle cx="5.5" cy="11" r="1.4" fill="#F05032" />
        <circle cx="10.5" cy="7.5" r="1.4" fill="#F05032" />
        <path d="M5.5 6.4V9.6M6.7 5.7 9.4 7" stroke="#F05032" strokeWidth="1.25" strokeLinecap="round" />
      </svg>
    );
  }

  // Lockfiles
  if (lower === 'package-lock.json' || lower === 'cargo.lock' || lower === 'pnpm-lock.yaml' || lower === 'yarn.lock') {
    return (
      <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0" fill="none" stroke="#94A3B8" strokeWidth="1.35">
        <rect x="3.25" y="7" width="9.5" height="6.5" rx="1.4" />
        <path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7" />
      </svg>
    );
  }

  // React TSX / JSX
  if (ext === 'tsx' || ext === 'jsx') {
    const c = ext === 'tsx' ? '#38BDF8' : '#FACC15';
    return (
      <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0" fill="none">
        <circle cx="8" cy="8" r="1.4" fill={c} />
        <ellipse cx="8" cy="8" rx="6.2" ry="2.4" stroke={c} strokeWidth="1.15" />
        <ellipse cx="8" cy="8" rx="6.2" ry="2.4" stroke={c} strokeWidth="1.15" transform="rotate(60 8 8)" />
        <ellipse cx="8" cy="8" rx="6.2" ry="2.4" stroke={c} strokeWidth="1.15" transform="rotate(120 8 8)" />
      </svg>
    );
  }

  // TypeScript
  if (ext === 'ts' || ext === 'mts' || ext === 'cts' || ext === 'd.ts') {
    return renderMonogram('TS', '#3178C6', '#FFFFFF');
  }

  // JavaScript
  if (ext === 'js' || ext === 'mjs' || ext === 'cjs') {
    return renderMonogram('JS', '#F7DF1E', '#111827');
  }

  // Python
  if (ext === 'py' || ext === 'pyi' || ext === 'pyw') {
    return (
      <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0" fill="none">
        <path d="M7.9 2C5.4 2 5.6 3.1 5.6 3.1v1.7h2.9v.5H4.2S2.5 5.1 2.5 7.7c0 2.6 1.5 2.5 1.5 2.5h1.1V8.8s-.1-1.5 1.5-1.5h2.6s1.4 0 1.4-1.4V3.5S10.8 2 7.9 2Zm-1.1.9a.55.55 0 1 1 0 1.1.55.55 0 0 1 0-1.1Z" fill="#3B82F6" />
        <path d="M8.1 14c2.5 0 2.3-1.1 2.3-1.1v-1.7H7.5v-.5h4.3s1.7.2 1.7-2.4c0-2.6-1.5-2.5-1.5-2.5h-1.1v1.4s.1 1.5-1.5 1.5H6.8s-1.4 0-1.4 1.4v2.4S5.2 14 8.1 14Zm1.1-.9a.55.55 0 1 1 0-1.1.55.55 0 0 1 0 1.1Z" fill="#FACC15" />
      </svg>
    );
  }

  // Rust
  if (ext === 'rs') {
    return renderMonogram('Rs', '#EA580C', '#FFF7ED');
  }

  // Java
  if (ext === 'java' || ext === 'jar' || ext === 'class') {
    return renderMonogram('Jv', '#DC2626', '#FEF2F2');
  }

  // SQL / PostgreSQL / SQLite / DB
  if (ext === 'sql' || ext === 'psql' || ext === 'sqlite' || ext === 'db') {
    const c = lower.includes('pg') || lower.includes('postgres') ? '#38BDF8' : '#2DD4BF';
    return (
      <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0" fill="none" stroke={c} strokeWidth="1.3">
        <ellipse cx="8" cy="4" rx="5" ry="2" />
        <path d="M3 4v8c0 1.1 2.24 2 5 2s5-.9 5-2V4" />
        <path d="M3 8c0 1.1 2.24 2 5 2s5-.9 5-2" />
      </svg>
    );
  }

  // HTML
  if (ext === 'html' || ext === 'htm') {
    return (
      <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0" fill="none" stroke="#E34F26" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M5.5 4.2 2 8l3.5 3.8M10.5 4.2 14 8l-3.5 3.8M9 3.2 7 12.8" />
      </svg>
    );
  }

  // CSS / SCSS
  if (ext === 'css' || ext === 'scss' || ext === 'sass' || ext === 'less') {
    const c = ext === 'scss' || ext === 'sass' ? '#EC4899' : '#38BDF8';
    return renderMonogram('#', c, '#0F172A', true);
  }

  // JSON
  if (ext === 'json' || ext === 'jsonc') {
    return renderMonogram('{}', 'rgba(250, 204, 21, 0.16)', '#FACC15', true);
  }

  // Markdown
  if (ext === 'md' || ext === 'mdx') {
    return renderMonogram('M↓', 'rgba(96, 165, 250, 0.16)', '#60A5FA');
  }

  // Lua
  if (ext === 'lua') {
    return (
      <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0" fill="none">
        <circle cx="8" cy="8.5" r="5" fill="#6366F1" />
        <circle cx="9.8" cy="6.8" r="1.3" fill="#EEF2FF" />
        <circle cx="13" cy="3.5" r="1.2" fill="#818CF8" />
      </svg>
    );
  }

  // TOML / YAML / INI / ENV / Config
  if (ext === 'toml' || ext === 'yaml' || ext === 'yml' || ext === 'ini' || ext === 'env' || lower.startsWith('.env')) {
    return (
      <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0" fill="none" stroke="#F59E0B" strokeWidth="1.35">
        <circle cx="8" cy="8" r="2.3" />
        <path d="M8 2.2v1.6M8 12.2v1.6M2.2 8h1.6M12.2 8h1.6M3.9 3.9l1.1 1.1M11 11l1.1 1.1M12.1 3.9 11 5M5 11l-1.1 1.1" strokeLinecap="round" />
      </svg>
    );
  }

  // Shell / Bash / PowerShell
  if (ext === 'sh' || ext === 'bash' || ext === 'zsh' || ext === 'ps1' || ext === 'bat' || ext === 'cmd') {
    return renderMonogram('>_', 'rgba(16, 185, 129, 0.16)', '#34D399', true);
  }

  // Images & Icons (.png, .svg, .ico, .icns, .jpg, .webp, .gif)
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'ico', 'icns', 'bmp'].includes(ext)) {
    const c = ext === 'svg' ? '#F59E0B' : '#A78BFA';
    return (
      <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0" fill="none" stroke={c} strokeWidth="1.3">
        <rect x="2" y="2.5" width="12" height="11" rx="1.6" />
        <circle cx="5.5" cy="6" r="1.1" fill={c} stroke="none" />
        <path d="M2.5 11.5 6.2 8l2.5 2.4 1.8-1.6 3 2.7" strokeLinejoin="round" />
      </svg>
    );
  }

  // Docker
  if (lower === 'dockerfile' || lower.startsWith('docker-compose')) {
    return renderMonogram('Dk', '#0EA5E9', '#FFFFFF');
  }

  // Default generic file icon
  return (
    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0 opacity-75" fill="none" stroke={mutedColor} strokeWidth="1.3">
      <path d="M3.5 2h5.8L12.5 5.2V14h-9V2Z" strokeLinejoin="round" />
      <path d="M9 2v3.5h3.5" strokeLinejoin="round" />
    </svg>
  );
});

FileTypeIcon.displayName = 'FileTypeIcon';
