/**
 * @file src/features/github/GitHubAvatarButton.tsx
 * @description VS Code-style profile avatar button for the IDE title bar.
 * Displays the connected user's circular GitHub avatar (hydrating from cache immediately,
 * never wiping cache on transient fetch failures, and gracefully falling back on image errors).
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
  saveCachedGitHubProfile,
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
    const [imgStep, setImgStep] = useState<'primary' | 'fallback' | 'failed'>('primary');

    useEffect(() => {
      let alive = true;
      let fetching = false;

      const hydrateFromCache = () => {
        const cached = loadCachedGitHubProfile();
        if (cached?.login) {
          setLogin(cached.login);
          setAvatarUrl(cached.avatarUrl || `https://github.com/${cached.login}.png?size=64`);
          setImgStep('primary');
        }
      };

      const sync = () => {
        const tok = loadGitHubToken();
        if (!tok) {
          setAvatarUrl(null);
          setLogin(null);
          return;
        }
        hydrateFromCache();
        if (fetching) return;
        fetching = true;
        void fetchGitHubProfile(tok)
          .then((profile) => {
            if (!alive) return;
            const nextLogin = profile.login || null;
            const nextAvatar =
              profile.avatarUrl || (nextLogin ? `https://github.com/${nextLogin}.png?size=64` : null);
            setLogin(nextLogin);
            setAvatarUrl(nextAvatar);
            setImgStep('primary');
            // Avoid infinite dispatch loop: only persist if cache differs
            const existing = loadCachedGitHubProfile();
            if (!existing || existing.login !== profile.login || existing.avatarUrl !== profile.avatarUrl) {
              saveCachedGitHubProfile(profile);
            }
          })
          .catch(() => {
            // Preserve valid cached avatar/login on transient network or rate-limit errors!
            if (!alive) return;
            hydrateFromCache();
          })
          .finally(() => {
            fetching = false;
          });
      };

      sync();
      const onFocus = () => {
        if (!avatarUrl && loadGitHubToken()) sync();
      };
      window.addEventListener(GITHUB_AUTH_CHANGED_EVENT, sync);
      window.addEventListener('focus', onFocus);
      return () => {
        alive = false;
        window.removeEventListener(GITHUB_AUTH_CHANGED_EVENT, sync);
        window.removeEventListener('focus', onFocus);
      };
    }, []);

    const effectiveSrc =
      imgStep === 'primary'
        ? avatarUrl
        : imgStep === 'fallback' && login
          ? `https://github.com/${login}.png?size=64`
          : null;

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
        {effectiveSrc ? (
          <img
            src={effectiveSrc}
            alt={login ?? 'GitHub profile'}
            referrerPolicy="no-referrer"
            onError={() => {
              setImgStep((prev) => (prev === 'primary' && login ? 'fallback' : 'failed'));
            }}
            className="h-[18px] w-[18px] rounded-full object-cover"
            style={{
              border: `1.5px solid ${active ? palette.accent : hexWithAlpha(palette.border, 0.7)}`,
            }}
          />
        ) : login ? (
          <span
            className="flex h-[18px] w-[18px] items-center justify-center rounded-full text-[9px] font-bold uppercase"
            style={{
              backgroundColor: hexWithAlpha(palette.accent, 0.2),
              color: palette.accent,
              border: `1px solid ${hexWithAlpha(palette.accent, 0.45)}`,
            }}
          >
            {login.slice(0, 1)}
          </span>
        ) : (
          <Github className="h-3.5 w-3.5" />
        )}
      </button>
    );
  }
);

GitHubAvatarButton.displayName = 'GitHubAvatarButton';
