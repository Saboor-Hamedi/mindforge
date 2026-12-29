/**
 * @file src/features/github/GitHubAvatarButton.tsx
 * @description VS Code-style profile avatar button for the IDE title bar.
 * Displays the connected user's circular GitHub avatar (or a subtle GitHub icon
 * when disconnected) so GitHub Profile, contributions, and repos are always 1 click away.
 */
import React, { useEffect, useState } from 'react';
import { Github } from 'lucide-react';
import type { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import {
  fetchGitHubProfile,
  GITHUB_AUTH_CHANGED_EVENT,
  loadCachedGitHubProfile,
  loadGitHubToken,
} from './githubClient';

interface GitHubAvatarButtonProps {
  palette: ThemePalette;
  active?: boolean;
  onClick: () => void;
}

export const GitHubAvatarButton: React.FC<GitHubAvatarButtonProps> = React.memo(
  ({ palette, active = false, onClick }) => {
    const [avatarUrl, setAvatarUrl] = useState<string | null>(() => loadCachedGitHubProfile()?.avatarUrl ?? null);
    const [login, setLogin] = useState<string | null>(() => loadCachedGitHubProfile()?.login ?? null);

    useEffect(() => {
      let alive = true;
      const sync = () => {
        const tok = loadGitHubToken();
        if (!tok) {
          setAvatarUrl(null);
          setLogin(null);
          return;
        }
        void fetchGitHubProfile(tok)
          .then((profile) => {
            if (!alive) return;
            setAvatarUrl(profile.avatarUrl || null);
            setLogin(profile.login || null);
          })
          .catch(() => {
            if (!alive) return;
            setAvatarUrl(null);
            setLogin(null);
          });
      };
      sync();
      window.addEventListener(GITHUB_AUTH_CHANGED_EVENT, sync);
      return () => {
        alive = false;
        window.removeEventListener(GITHUB_AUTH_CHANGED_EVENT, sync);
      };
    }, []);

    return (
      <button
        type="button"
        onClick={onClick}
        data-tooltip={login ? `@${login} · Git & Profile` : 'Connect GitHub · Git & Profile'}
        aria-label={login ? `Open GitHub profile for ${login}` : 'Connect GitHub account'}
        className="mf-menu-row flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] transition-opacity hover:opacity-100"
        style={{
          backgroundColor: active ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
          color: active ? palette.accent : hexWithAlpha(palette.muted, 0.8),
        }}
      >
        {avatarUrl ? (
          <img
            src={avatarUrl}
            alt={login ?? 'GitHub profile'}
            className="h-[18px] w-[18px] rounded-full object-cover"
            style={{
              border: `1.5px solid ${active ? palette.accent : hexWithAlpha(palette.border, 0.7)}`,
            }}
          />
        ) : (
          <Github className="h-3.5 w-3.5" />
        )}
      </button>
    );
  }
);

GitHubAvatarButton.displayName = 'GitHubAvatarButton';
