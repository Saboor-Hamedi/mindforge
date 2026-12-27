/**
 * @file src/features/explorer/FileTypeIcon.tsx
 * @description Compact, subtle VS Code / Seti-style SVG file and folder icons (13px).
 * Replaces oversized boxy monograms with clean borderless vector glyphs.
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
        <svg
          viewBox="0 0 16 16"
          className="h-[13px] w-[13px] shrink-0 opacity-80"
          fill="none"
          stroke={color}
          strokeWidth="1.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {isOpen ? (
            <path d="M1.5 4.25A1 1 0 0 1 2.5 3.25h3.1l1.2 1.25H13a1 1 0 0 1 1 1v.75H2.9L1.5 12.25v-8Zm0 8L2.9 6.25h11.6l-1.4 6H1.5Z" />
          ) : (
            <path d="M1.5 4.25A1 1 0 0 1 2.5 3.25h3.1l1.2 1.25H13a1 1 0 0 1 1 1v6.25a1 1 0 0 1-1 1H2.5a1 1 0 0 1-1-1v-7.5Z" />
          )}
        </svg>
      );
    }

    // Refined VS Code Codicon-proportioned folder icon
    if (theme === 'vscode') {
      return (
        <svg viewBox="0 0 16 16" className="h-[13px] w-[13px] shrink-0" fill="none">
          {isOpen ? (
            <>
              <path
                d="M1.5 3.6c0-.6.5-1.1 1.1-1.1h3.05l1.25 1.3h6.0c.6 0 1.1.5 1.1 1.1v1.1H3.2L1.5 11.7V3.6Z"
                fill={color}
                fillOpacity="0.45"
              />
              <path
                d="M2.65 6.4h11.8c.42 0 .73.4.62.8l-1.3 4.85c-.1.36-.42.6-.8.6H2.27a.64.64 0 0 1-.62-.8L2.65 6.4Z"
                fill={color}
                fillOpacity="0.82"
              />
            </>
          ) : (
            <>
              <path
                d="M1.5 3.7c0-.66.54-1.2 1.2-1.2h2.95l1.3 1.35h6.35c.66 0 1.2.54 1.2 1.2v6.75c0 .66-.54 1.2-1.2 1.2H2.7c-.66 0-1.2-.54-1.2-1.2V3.7Z"
                fill={color}
                fillOpacity="0.72"
              />
              <path
                d="M1.5 5.6h13"
                stroke="#000000"
                strokeOpacity="0.16"
                strokeWidth="0.75"
              />
            </>
          )}
        </svg>
      );
    }

    // Subtle Material-style filled folder with clean VS Code proportions
    return (
      <svg viewBox="0 0 16 16" className="h-[13px] w-[13px] shrink-0" fill="none">
        {isOpen ? (
          <>
            <path
              d="M1.5 3.75A1.1 1.1 0 0 1 2.6 2.65h2.95l1.2 1.25h6.15a1.1 1.1 0 0 1 1.1 1.1V6H2.95L1.5 11.75v-8Z"
              fill={color}
              fillOpacity="0.5"
            />
            <path
              d="M1.65 12.1 2.9 6.5h11.6l-1.25 5.6a.85.85 0 0 1-.83.65H2.48a.85.85 0 0 1-.83-.65Z"
              fill={color}
              fillOpacity="0.88"
            />
          </>
        ) : (
          <path
            d="M1.5 3.85A1.1 1.1 0 0 1 2.6 2.75h2.95l1.2 1.25h6.65a1.1 1.1 0 0 1 1.1 1.1v6.9a1.1 1.1 0 0 1-1.1 1.1H2.6a1.1 1.1 0 0 1-1.1-1.1v-8.15Z"
            fill={color}
            fillOpacity="0.82"
          />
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

/** Borderless Seti/VS Code typographic glyph — no heavy square background block. */
function renderGlyph(text: string, color: string, size = 8.5, weight = 700, mono = false) {
  return (
    <span
      className="inline-flex h-[13px] w-[13px] shrink-0 items-center justify-center leading-none select-none"
      style={{
        color,
        fontSize: `${size}px`,
        fontWeight: weight,
        fontFamily: mono ? 'ui-monospace, SFMono-Regular, Menlo, monospace' : 'system-ui, -apple-system, sans-serif',
        letterSpacing: '-0.04em',
      }}
    >
      {text}
    </span>
  );
}

export const FileTypeIcon: React.FC<FileTypeIconProps> = React.memo(({ name, theme, mutedColor }) => {
  const lower = name.toLowerCase();
  const ext = lower.includes('.') ? lower.slice(lower.lastIndexOf('.') + 1) : '';
  const isMono = theme === 'minimal';

  if (isMono) {
    return (
      <svg
        viewBox="0 0 16 16"
        className="h-[13px] w-[13px] shrink-0 opacity-60"
        fill="none"
        stroke={mutedColor}
        strokeWidth="1.2"
        strokeLinejoin="round"
      >
        <path d="M3.5 2h5.7L12.5 5.3V14h-9V2Z" />
        <path d="M9 2v3.5h3.5" />
      </svg>
    );
  }

  // Git files (.gitignore, .gitattributes, .gitmodules, .aiexclude)
  if (lower.startsWith('.git') || lower === '.aiexclude') {
    return (
      <svg viewBox="0 0 16 16" className="h-[13px] w-[13px] shrink-0" fill="none">
        <path
          d="M8 1.9 14.1 8 8 14.1 1.9 8 8 1.9Z"
          stroke={lower === '.aiexclude' ? '#8A94A3' : '#CF6E57'}
          strokeWidth="1.2"
          strokeLinejoin="round"
          strokeOpacity="0.88"
        />
        <circle cx="8" cy="5.8" r="1.15" fill={lower === '.aiexclude' ? '#8A94A3' : '#CF6E57'} />
        <circle cx="8" cy="10.4" r="1.15" fill={lower === '.aiexclude' ? '#8A94A3' : '#CF6E57'} />
        <circle cx="10.3" cy="8.1" r="1.05" fill={lower === '.aiexclude' ? '#8A94A3' : '#CF6E57'} />
        <path
          d="M8 6.95v2.3M8.9 6.6l.95.95"
          stroke={lower === '.aiexclude' ? '#8A94A3' : '#CF6E57'}
          strokeWidth="1.05"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  // Lockfiles & license
  if (
    lower === 'package-lock.json' ||
    lower === 'cargo.lock' ||
    lower === 'pnpm-lock.yaml' ||
    lower === 'yarn.lock' ||
    lower === 'bun.lock'
  ) {
    return (
      <svg
        viewBox="0 0 16 16"
        className="h-[13px] w-[13px] shrink-0 opacity-75"
        fill="none"
        stroke="#8C96A5"
        strokeWidth="1.25"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x="3.5" y="7" width="9" height="6.2" rx="1.2" />
        <path d="M5.75 7V5.15a2.25 2.25 0 0 1 4.5 0V7" />
      </svg>
    );
  }

  if (lower === 'license' || lower === 'license.md' || lower === 'license.txt') {
    return (
      <svg
        viewBox="0 0 16 16"
        className="h-[13px] w-[13px] shrink-0 opacity-80"
        fill="none"
        stroke="#C5A96A"
        strokeWidth="1.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle cx="8" cy="6.2" r="3.4" />
        <path d="M6.1 9.3 5.2 14l2.8-1.5 2.8 1.5-.9-4.7" />
      </svg>
    );
  }

  // React TSX / JSX — crisp fine-stroke atom
  if (ext === 'tsx' || ext === 'jsx') {
    const c = ext === 'tsx' ? '#58A6C9' : '#CBB356';
    return (
      <svg viewBox="0 0 16 16" className="h-[13px] w-[13px] shrink-0" fill="none">
        <circle cx="8" cy="8" r="1.25" fill={c} />
        <ellipse cx="8" cy="8" rx="6.1" ry="2.25" stroke={c} strokeWidth="1" />
        <ellipse cx="8" cy="8" rx="6.1" ry="2.25" stroke={c} strokeWidth="1" transform="rotate(60 8 8)" />
        <ellipse cx="8" cy="8" rx="6.1" ry="2.25" stroke={c} strokeWidth="1" transform="rotate(120 8 8)" />
      </svg>
    );
  }

  // TypeScript — clean Seti/VS Code borderless glyph
  if (ext === 'ts' || ext === 'mts' || ext === 'cts' || lower.endsWith('.d.ts')) {
    return renderGlyph('TS', '#519ABA', 8.5, 700);
  }

  // JavaScript — clean borderless glyph
  if (ext === 'js' || ext === 'mjs' || ext === 'cjs') {
    return renderGlyph('JS', '#CBCB41', 8.5, 700);
  }

  // Python — refined softened two-tone glyph
  if (ext === 'py' || ext === 'pyi' || ext === 'pyw') {
    return (
      <svg viewBox="0 0 16 16" className="h-[13px] w-[13px] shrink-0" fill="none">
        <path
          d="M7.9 2.2C5.6 2.2 5.75 3.2 5.75 3.2v1.55h2.7v.45H4.4S2.8 5.1 2.8 7.6s1.4 2.35 1.4 2.35h1V8.75s-.08-1.4 1.4-1.4h2.5s1.3 0 1.3-1.3V3.55S10.6 2.2 7.9 2.2Zm-1 .85a.5.5 0 1 1 0 1 .5.5 0 0 1 0-1Z"
          fill="#519ABA"
        />
        <path
          d="M8.1 13.8c2.3 0 2.15-1 2.15-1v-1.55h-2.7v-.45h4.05s1.6.1 1.6-2.4-1.4-2.35-1.4-2.35h-1v1.2s.08 1.4-1.4 1.4H6.9s-1.3 0-1.3 1.3v2.5s-.2 1.35 2.5 1.35Zm1-.85a.5.5 0 1 1 0-1 .5.5 0 0 1 0 1Z"
          fill="#D4B85D"
        />
      </svg>
    );
  }

  // Rust
  if (ext === 'rs') {
    return (
      <svg viewBox="0 0 16 16" className="h-[13px] w-[13px] shrink-0" fill="none" stroke="#C98A68" strokeWidth="1.2">
        <circle cx="8" cy="8" r="4.3" />
        <path d="M8 2v1.5M8 12.5V14M2 8h1.5M12.5 8H14M3.7 3.7l1.1 1.1M11.2 11.2l1.1 1.1M12.3 3.7l-1.1 1.1M4.8 11.2l-1.1 1.1" strokeLinecap="round" />
        <circle cx="8" cy="8" r="1.4" fill="#C98A68" stroke="none" />
      </svg>
    );
  }

  // Ruby / Cask
  if (ext === 'rb') {
    return (
      <svg viewBox="0 0 16 16" className="h-[13px] w-[13px] shrink-0" fill="none" stroke="#C96F78" strokeWidth="1.2" strokeLinejoin="round">
        <path d="M4.2 3h7.6l2.3 3.4L8 13.3 1.9 6.4 4.2 3Z" />
        <path d="M1.9 6.4h12.2M5.5 3 8 13.3 10.5 3" strokeOpacity="0.55" />
      </svg>
    );
  }

  // Java
  if (ext === 'java' || ext === 'jar' || ext === 'class') {
    return renderGlyph('Jv', '#CC6E6E', 8.5, 700);
  }

  // SQL / DB
  if (ext === 'sql' || ext === 'psql' || ext === 'sqlite' || ext === 'db') {
    const c = lower.includes('pg') || lower.includes('postgres') ? '#58A6C9' : '#64B2A9';
    return (
      <svg viewBox="0 0 16 16" className="h-[13px] w-[13px] shrink-0" fill="none" stroke={c} strokeWidth="1.15">
        <ellipse cx="8" cy="4" rx="4.7" ry="1.8" />
        <path d="M3.3 4v8c0 1 2.1 1.8 4.7 1.8s4.7-.8 4.7-1.8V4" />
        <path d="M3.3 8c0 1 2.1 1.8 4.7 1.8s4.7-.8 4.7-1.8" />
      </svg>
    );
  }

  // HTML
  if (ext === 'html' || ext === 'htm') {
    return (
      <svg
        viewBox="0 0 16 16"
        className="h-[13px] w-[13px] shrink-0"
        fill="none"
        stroke="#CF7758"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M5.4 4.4 2.2 8l3.2 3.6M10.6 4.4 13.8 8l-3.2 3.6M8.9 3.4 7.1 12.6" />
      </svg>
    );
  }

  // CSS / SCSS
  if (ext === 'css' || ext === 'scss' || ext === 'sass' || ext === 'less') {
    const c = ext === 'scss' || ext === 'sass' ? '#C47BA0' : '#58A6C9';
    return renderGlyph('#', c, 11, 600, true);
  }

  // JSON
  if (ext === 'json' || ext === 'jsonc') {
    return renderGlyph('{}', '#CBCB41', 9.5, 600, true);
  }

  // Markdown
  if (ext === 'md' || ext === 'mdx') {
    return (
      <svg
        viewBox="0 0 16 16"
        className="h-[13px] w-[13px] shrink-0"
        fill="none"
        stroke="#6B9AC4"
        strokeWidth="1.25"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M1.8 11.4V4.8l2.5 3.1 2.5-3.1v6.6" />
        <path d="M11.8 4.8v6.6m0 0-2-2.1m2 2.1 2-2.1" />
      </svg>
    );
  }

  // Lua
  if (ext === 'lua') {
    return (
      <svg viewBox="0 0 16 16" className="h-[13px] w-[13px] shrink-0" fill="none">
        <circle cx="7.6" cy="8.6" r="4.6" fill="#6F7EC9" fillOpacity="0.88" />
        <circle cx="9.3" cy="7" r="1.15" fill="#0D1117" fillOpacity="0.65" />
        <circle cx="12.7" cy="3.6" r="1.1" fill="#8C97D6" />
      </svg>
    );
  }

  // TOML / YAML / INI / ENV / Config
  if (
    ext === 'toml' ||
    ext === 'yaml' ||
    ext === 'yml' ||
    ext === 'ini' ||
    ext === 'env' ||
    lower.startsWith('.env')
  ) {
    return (
      <svg
        viewBox="0 0 16 16"
        className="h-[13px] w-[13px] shrink-0"
        fill="none"
        stroke="#C5A263"
        strokeWidth="1.2"
        strokeLinecap="round"
      >
        <circle cx="8" cy="8" r="2.1" />
        <path d="M8 2.4v1.4M8 12.2v1.4M2.4 8h1.4M12.2 8h1.4M4 4l1 1M11 11l1 1M12 4l-1 1M5 11l-1 1" />
      </svg>
    );
  }

  // Shell / Bash / PowerShell
  if (ext === 'sh' || ext === 'bash' || ext === 'zsh' || ext === 'ps1' || ext === 'bat' || ext === 'cmd') {
    return (
      <svg
        viewBox="0 0 16 16"
        className="h-[13px] w-[13px] shrink-0"
        fill="none"
        stroke="#6DB08E"
        strokeWidth="1.25"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M3 4.8 6.8 8 3 11.2M8.2 11.5h4.8" />
      </svg>
    );
  }

  // Images & Icons
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'ico', 'icns', 'bmp'].includes(ext)) {
    const c = ext === 'svg' ? '#C9A25B' : '#9B89C4';
    return (
      <svg
        viewBox="0 0 16 16"
        className="h-[13px] w-[13px] shrink-0"
        fill="none"
        stroke={c}
        strokeWidth="1.15"
        strokeLinejoin="round"
      >
        <rect x="2" y="2.6" width="12" height="10.8" rx="1.4" />
        <circle cx="5.5" cy="6" r="1" fill={c} stroke="none" />
        <path d="M2.5 11.4 6 8.1l2.4 2.2 1.7-1.5 3.4 2.8" />
      </svg>
    );
  }

  // Docker
  if (lower === 'dockerfile' || lower.startsWith('docker-compose')) {
    return (
      <svg
        viewBox="0 0 16 16"
        className="h-[13px] w-[13px] shrink-0"
        fill="none"
        stroke="#58A6C9"
        strokeWidth="1.15"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M3 6.5h2.2v2H3zM5.6 6.5h2.2v2H5.6zM8.2 6.5h2.2v2H8.2zM5.6 4h2.2v2H5.6zM2 9.2h10.5c-.4 2.2-1.9 3.6-4.6 3.6-2.9 0-5.1-1.3-5.9-3.6Z" />
      </svg>
    );
  }

  // Default generic file icon (crisp VS Code document outline)
  return (
    <svg
      viewBox="0 0 16 16"
      className="h-[13px] w-[13px] shrink-0 opacity-60"
      fill="none"
      stroke={mutedColor}
      strokeWidth="1.15"
      strokeLinejoin="round"
    >
      <path d="M3.5 2h5.7L12.5 5.3V14h-9V2Z" />
      <path d="M9 2v3.5h3.5" />
    </svg>
  );
});

FileTypeIcon.displayName = 'FileTypeIcon';
