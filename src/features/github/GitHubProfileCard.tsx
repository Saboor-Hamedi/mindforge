/**
 * @file src/features/github/GitHubProfileCard.tsx
 * @description One-click GitHub connect card with Device Flow (opens browser automatically,
 * copies user code, polls silently) plus a theme-harmonized profile card and 365-day
 * contribution heatmap inside Workspace Statistics.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Flame,
  GitBranch,
  GitFork,
  Github,
  LogOut,
  RefreshCw,
  Search,
  Star,
  Terminal,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import type { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { openExternalUrl } from '../../utils/tauriBridge';
import {
  clearGitHubToken,
  computeContributionStreaks,
  fetchGitHubProfile,
  fetchGitHubRepos,
  GitHubDeviceStart,
  GitHubProfile,
  GitHubRepo,
  isGitHubCacheFresh,
  loadCachedGitHubProfile,
  loadCachedGitHubRepos,
  loadGitHubToken,
  pollGitHubDeviceFlow,
  saveCachedGitHubProfile,
  saveCachedGitHubRepos,
  saveGitHubToken,
  startGitHubDeviceFlow,
  tryGitHubCliToken,
} from './githubClient';

interface GitHubProfileCardProps {
  palette: ThemePalette;
}

export const GitHubProfileCard: React.FC<GitHubProfileCardProps> = ({ palette }) => {
  const [token, setToken] = useState<string | null>(() => loadGitHubToken());
  const [profile, setProfile] = useState<GitHubProfile | null>(() => loadCachedGitHubProfile());
  const [repos, setRepos] = useState<GitHubRepo[]>(() => loadCachedGitHubRepos());
  const [repoQuery, setRepoQuery] = useState('');
  const [visibleRepoCount, setVisibleRepoCount] = useState(6);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [device, setDevice] = useState<GitHubDeviceStart | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const pollTimerRef = useRef<number | null>(null);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const loadProfile = useCallback(async (tok: string) => {
    setLoading(true);
    setError(null);
    try {
      const [data, repoList] = await Promise.all([
        fetchGitHubProfile(tok),
        fetchGitHubRepos(tok).catch(() => [] as GitHubRepo[]),
      ]);
      setProfile(data);
      saveCachedGitHubProfile(data);
      if (repoList.length > 0) {
        setRepos(repoList);
        saveCachedGitHubRepos(repoList);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load GitHub profile');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!token) return stopPolling;
    // If cached profile & repos are already fresh (< 5 min), render immediately with zero network/IPC overhead
    if (profile && isGitHubCacheFresh()) {
      return stopPolling;
    }
    // Defer network fetch briefly so the tab transition paints smoothly at 60fps first
    const timer = window.setTimeout(() => {
      void loadProfile(token);
    }, 120);
    return () => {
      window.clearTimeout(timer);
      stopPolling();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const handleStartConnect = async () => {
    setError(null);
    stopPolling();
    try {
      const started = await startGitHubDeviceFlow();
      setDevice(started);
      try {
        await navigator.clipboard?.writeText(started.userCode);
        setCopiedCode(true);
        window.setTimeout(() => setCopiedCode(false), 3000);
      } catch {
        // clipboard may be unavailable in some environments
      }
      await openExternalUrl(started.verificationUri);

      let delayMs = Math.max(5, started.interval) * 1000;
      let transientErrors = 0;
      const tick = async () => {
        try {
          const res = await pollGitHubDeviceFlow(started.deviceCode);
          transientErrors = 0;
          if (res.status === 'authorized' && res.accessToken) {
            saveGitHubToken(res.accessToken);
            setDevice(null);
            setToken(res.accessToken);
            return;
          }
          if (res.status === 'slow_down') {
            delayMs = Math.max(delayMs + 5000, (res.interval ?? 10) * 1000);
          } else if (res.status === 'expired' || res.status === 'denied' || res.status === 'error') {
            setDevice(null);
            setError(res.message || `GitHub authorization ${res.status}`);
            return;
          }
          pollTimerRef.current = window.setTimeout(() => void tick(), delayMs);
        } catch (err) {
          transientErrors++;
          if (transientErrors < 4) {
            pollTimerRef.current = window.setTimeout(() => void tick(), Math.max(delayMs, 5000));
            return;
          }
          setDevice(null);
          setError(err instanceof Error ? err.message : 'Authorization polling failed');
        }
      };
      pollTimerRef.current = window.setTimeout(() => void tick(), delayMs);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not start GitHub sign-in';
      setError(
        /command.*not found/i.test(msg)
          ? 'Desktop backend needs a rebuild — run "npm run tauri:dev" once to activate GitHub sign-in.'
          : msg
      );
    }
  };

  const handleUseGhCli = async () => {
    setError(null);
    setLoading(true);
    const cliTok = await tryGitHubCliToken();
    setLoading(false);
    if (!cliTok) {
      setError('GitHub CLI (gh) is not signed in. Click "Connect GitHub" to authorize in your browser.');
      return;
    }
    saveGitHubToken(cliTok);
    setToken(cliTok);
  };

  const handleDisconnect = () => {
    stopPolling();
    clearGitHubToken();
    setDevice(null);
    setToken(null);
    setProfile(null);
    setError(null);
  };

  const matchingRepos = useMemo(() => {
    const q = repoQuery.trim().toLowerCase();
    if (!q) return repos;
    return repos.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        (r.description ?? '').toLowerCase().includes(q) ||
        (r.language ?? '').toLowerCase().includes(q)
    );
  }, [repos, repoQuery]);

  const filteredRepos = useMemo(
    () => matchingRepos.slice(0, visibleRepoCount),
    [matchingRepos, visibleRepoCount]
  );

  const streaks = useMemo(
    () => (profile ? computeContributionStreaks(profile.weeks) : null),
    [profile]
  );

  const cellColor = (count: number): string => {
    if (count <= 0) return hexWithAlpha(palette.border, palette.isLight ? 0.35 : 0.25);
    if (count <= 2) return hexWithAlpha(palette.accent, 0.28);
    if (count <= 5) return hexWithAlpha(palette.accent, 0.52);
    if (count <= 9) return hexWithAlpha(palette.accent, 0.76);
    return palette.accent;
  };

  if (!token) {
    return (
      <div
        className="rounded-xl p-5"
        style={{
          backgroundColor: palette.surface,
          border: `1px solid ${hexWithAlpha(palette.border, 0.65)}`,
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3.5">
            <div
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
              style={{
                backgroundColor: hexWithAlpha(palette.accent, 0.14),
                border: `1px solid ${hexWithAlpha(palette.accent, 0.3)}`,
                color: palette.accent,
              }}
            >
              <Github className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="text-[14px] font-semibold" style={{ color: palette.text }}>
                Connect GitHub
              </div>
              <div className="mt-0.5 text-[12px]" style={{ color: palette.muted }}>
                One-click browser sign-in to show your profile, streaks, and 365-day contribution consistency.
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleUseGhCli()}
              disabled={loading}
              className="flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-3 text-[11.5px] font-medium transition-all hover:bg-[var(--mf-hover-strong)] active:scale-[0.98] disabled:opacity-50"
              style={{
                backgroundColor: hexWithAlpha(palette.bg, 0.7),
                border: `1px solid ${hexWithAlpha(palette.border, 0.55)}`,
                color: palette.text,
              }}
            >
              <Terminal className="h-3.5 w-3.5" />
              <span>Use gh CLI</span>
            </button>
            <button
              type="button"
              onClick={() => void handleStartConnect()}
              className="flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-3.5 text-[11.5px] font-semibold transition-all hover:brightness-110 active:scale-[0.98]"
              style={{ backgroundColor: palette.accent, color: palette.bg }}
            >
              <Github className="h-3.5 w-3.5" />
              <span>Connect GitHub</span>
            </button>
          </div>
        </div>

        {device && (
          <div
            className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg px-4 py-3 text-[12px]"
            style={{
              backgroundColor: hexWithAlpha(palette.accent, 0.08),
              border: `1px solid ${hexWithAlpha(palette.accent, 0.28)}`,
            }}
          >
            <div className="flex flex-wrap items-center gap-2.5" style={{ color: palette.text }}>
              <span>Enter this code in your browser:</span>
              <code
                className="rounded-md px-2.5 py-1 font-mono text-[14px] font-bold tracking-widest"
                style={{
                  backgroundColor: palette.bg,
                  color: palette.accent,
                  border: `1px solid ${hexWithAlpha(palette.accent, 0.4)}`,
                }}
              >
                {device.userCode}
              </code>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(device.userCode);
                  setCopiedCode(true);
                  window.setTimeout(() => setCopiedCode(false), 1800);
                }}
                className="inline-flex cursor-pointer items-center gap-1 rounded px-2 py-1 text-[11px] font-medium hover:bg-[var(--mf-hover)]"
                style={{ color: palette.muted }}
              >
                {copiedCode ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                <span>{copiedCode ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <button
              type="button"
              onClick={() => void openExternalUrl(device.verificationUri)}
              className="inline-flex cursor-pointer items-center gap-1 text-[11.5px] font-medium hover:underline"
              style={{ color: palette.accent }}
            >
              <span>Open browser</span>
              <ExternalLink className="h-3 w-3" />
            </button>
          </div>
        )}

        {error && (
          <div className="mt-3 text-[11.5px] text-rose-400">
            {error}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className="space-y-4 rounded-xl p-5"
      style={{
        backgroundColor: palette.surface,
        border: `1px solid ${hexWithAlpha(palette.border, 0.65)}`,
      }}
    >
      {/* Profile header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3.5">
          {profile?.avatarUrl ? (
            <img
              src={profile.avatarUrl}
              alt={profile.login}
              className="h-12 w-12 shrink-0 rounded-full object-cover"
              style={{ border: `2px solid ${hexWithAlpha(palette.accent, 0.45)}` }}
            />
          ) : (
            <div
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full"
              style={{ backgroundColor: hexWithAlpha(palette.accent, 0.14), color: palette.accent }}
            >
              <Github className="h-5 w-5" />
            </div>
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="truncate text-[15px] font-bold" style={{ color: palette.text }}>
                {profile?.name || profile?.login || 'GitHub'}
              </span>
              {profile && (
                <button
                  type="button"
                  onClick={() => void openExternalUrl(profile.url)}
                  className="inline-flex cursor-pointer items-center gap-1 font-mono text-[11.5px] hover:underline"
                  style={{ color: palette.accent }}
                >
                  <span>@{profile.login}</span>
                  <ExternalLink className="h-2.5 w-2.5" />
                </button>
              )}
            </div>
            {profile?.bio && (
              <p
                className="mt-1 line-clamp-3 text-[12px] leading-relaxed whitespace-pre-wrap"
                style={{ color: hexWithAlpha(palette.text, 0.78) }}
              >
                {profile.bio}
              </p>
            )}
            {profile && (
              <div className="mt-1 flex items-center gap-3 text-[11px]" style={{ color: palette.muted }}>
                <span className="inline-flex items-center gap-1">
                  <Users className="h-3 w-3" /> {profile.followers} followers
                </span>
                <span className="inline-flex items-center gap-1">
                  <GitBranch className="h-3 w-3" /> {profile.publicRepos} repos
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void loadProfile(token)}
            disabled={loading}
            title="Refresh GitHub profile"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md hover:bg-[var(--mf-hover)] disabled:opacity-40"
            style={{ color: palette.muted }}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={handleDisconnect}
            className="flex h-7 cursor-pointer items-center gap-1 rounded-md px-2.5 text-[11px] font-medium hover:bg-[var(--mf-hover)]"
            style={{ color: palette.muted }}
          >
            <LogOut className="h-3 w-3" />
            <span>Disconnect</span>
          </button>
        </div>
      </div>

      {error && <div className="text-[11.5px] text-rose-400">{error}</div>}

      {/* Stat tiles */}
      {profile && streaks && (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {[
            { label: 'Contributions', value: profile.totalContributions.toLocaleString(), icon: <Github className="h-3.5 w-3.5" /> },
            { label: 'Current Streak', value: `${streaks.currentStreak}d`, icon: <Flame className="h-3.5 w-3.5" /> },
            { label: 'Longest Streak', value: `${streaks.longestStreak}d`, icon: <Trophy className="h-3.5 w-3.5" /> },
            { label: 'PRs & Issues', value: (profile.totalPrs + profile.totalIssues).toLocaleString(), icon: <GitBranch className="h-3.5 w-3.5" /> },
          ].map((s) => (
            <div
              key={s.label}
              className="rounded-lg px-3.5 py-2.5"
              style={{
                backgroundColor: hexWithAlpha(palette.bg, 0.55),
                border: `1px solid ${hexWithAlpha(palette.border, 0.4)}`,
              }}
            >
              <div className="flex items-center justify-between text-[10.5px]" style={{ color: palette.muted }}>
                <span>{s.label}</span>
                <span style={{ color: palette.accent }}>{s.icon}</span>
              </div>
              <div className="mt-1 text-[18px] font-bold tabular-nums" style={{ color: palette.text }}>
                {s.value}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 365-day contribution heatmap (single lightweight SVG — zero DOM layout thrash) */}
      {profile && profile.weeks.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[11px]" style={{ color: palette.muted }}>
            <span>Contribution consistency (last 12 months)</span>
            <span className="tabular-nums">
              {streaks?.activeDays ?? 0} active days · {profile.totalCommits.toLocaleString()} commits
            </span>
          </div>
          <div className="w-full overflow-x-auto pb-1">
            <svg
              viewBox={`0 0 ${profile.weeks.length * 13} ${7 * 13}`}
              className="block h-auto w-full min-w-[520px]"
              role="img"
              aria-label="GitHub 12-month contribution heatmap"
            >
              {profile.weeks.map((week, wIdx) =>
                week.map((day, dIdx) => (
                  <rect
                    key={day.date}
                    x={wIdx * 13}
                    y={dIdx * 13}
                    width={10}
                    height={10}
                    rx={2}
                    fill={cellColor(day.count)}
                  >
                    <title>{`${day.count} contribution${day.count === 1 ? '' : 's'} on ${day.date}`}</title>
                  </rect>
                ))
              )}
            </svg>
          </div>
          <div className="flex items-center justify-end gap-1 text-[10px]" style={{ color: palette.muted }}>
            <span>Less</span>
            {[0, 1, 4, 7, 12].map((n) => (
              <span
                key={n}
                className="h-[9px] w-[9px] rounded-[2px]"
                style={{ backgroundColor: cellColor(n) }}
              />
            ))}
            <span>More</span>
          </div>
        </div>
      )}
      {/* Lightweight searchable repositories */}
      {repos.length > 0 && (
        <div
          className="space-y-2.5 pt-3"
          style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.35)}` }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[12px] font-semibold" style={{ color: palette.text }}>
              Repositories
              <span className="ml-1.5 font-mono text-[10.5px] font-normal" style={{ color: palette.muted }}>
                {repos.length}
              </span>
            </span>
            <div
              className="flex h-7 w-full items-center gap-1.5 rounded-md px-2.5 sm:w-56"
              style={{
                backgroundColor: hexWithAlpha(palette.bg, 0.65),
                border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
              }}
            >
              <Search className="h-3 w-3 shrink-0 opacity-60" style={{ color: palette.muted }} />
              <input
                value={repoQuery}
                onChange={(e) => setRepoQuery(e.target.value)}
                placeholder="Search repos..."
                aria-label="Search GitHub repositories"
                className="min-w-0 flex-1 bg-transparent text-[11.5px] outline-none"
                style={{ color: palette.text }}
              />
              {repoQuery && (
                <button
                  type="button"
                  onClick={() => setRepoQuery('')}
                  className="cursor-pointer opacity-60 hover:opacity-100"
                  style={{ color: palette.muted }}
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>

          {filteredRepos.length === 0 ? (
            <div className="py-3 text-center text-[11.5px]" style={{ color: palette.muted }}>
              No repositories match &ldquo;{repoQuery}&rdquo;
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {filteredRepos.map((repo) => (
                <button
                  key={repo.url}
                  type="button"
                  onClick={() => void openExternalUrl(repo.url)}
                  className="group flex cursor-pointer flex-col gap-1 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-[var(--mf-hover)]"
                  style={{
                    backgroundColor: hexWithAlpha(palette.bg, 0.48),
                    border: `1px solid ${hexWithAlpha(palette.border, 0.38)}`,
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-mono text-[12px] font-semibold" style={{ color: palette.accent }}>
                      {repo.name}
                    </span>
                    <ExternalLink className="h-3 w-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-70" style={{ color: palette.muted }} />
                  </div>
                  {repo.description && (
                    <span className="line-clamp-1 text-[11px]" style={{ color: palette.muted }}>
                      {repo.description}
                    </span>
                  )}
                  <div className="mt-0.5 flex items-center gap-3 text-[10.5px]" style={{ color: palette.muted }}>
                    {repo.language && (
                      <span className="inline-flex items-center gap-1">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: repo.languageColor || palette.accent }}
                        />
                        {repo.language}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-0.5 tabular-nums">
                      <Star className="h-2.5 w-2.5" /> {repo.stars}
                    </span>
                    <span className="inline-flex items-center gap-0.5 tabular-nums">
                      <GitFork className="h-2.5 w-2.5" /> {repo.forks}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
          {matchingRepos.length > filteredRepos.length && (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                onClick={() => setVisibleRepoCount((c) => c + 8)}
                className="cursor-pointer rounded-md px-3 py-1 text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)]"
                style={{
                  backgroundColor: hexWithAlpha(palette.bg, 0.55),
                  border: `1px solid ${hexWithAlpha(palette.border, 0.4)}`,
                  color: palette.muted,
                }}
              >
                Show more ({matchingRepos.length - filteredRepos.length} remaining)
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
