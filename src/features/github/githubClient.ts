/**
 * @file src/features/github/githubClient.ts
 * @description One-click GitHub OAuth Device Flow client, secure token storage,
 * GraphQL profile fetcher, and contribution streak calculator.
 */
import { getAppConfig, removeAppConfig, setAppConfig } from '../../utils/appConfigStore';
import { isTauriRuntime } from '../../utils/tauriBridge';

/** Public GitHub OAuth App Client ID (Device Flow enabled — no client secret needed). */
export const GITHUB_OAUTH_CLIENT_ID = 'Ov23liKDI1Kdcs5Nl9hh';

const TOKEN_STORAGE_KEY = 'mf_github_oauth_token_v1';
const PROFILE_CACHE_KEY = 'mf_github_profile_cache_v1';
const REPOS_CACHE_KEY = 'mf_github_repos_cache_v1';
const CACHE_TS_STORAGE_KEY = 'mf_github_cache_ts_v1';
const CACHE_TTL_MS = 5 * 60 * 1000;

export function isGitHubCacheFresh(): boolean {
  const ts = getAppConfig<number>(CACHE_TS_STORAGE_KEY, 0);
  return typeof ts === 'number' && ts > 0 && Date.now() - ts < CACHE_TTL_MS;
}

export function loadCachedGitHubProfile(): GitHubProfile | null {
  const raw = getAppConfig<GitHubProfile | null>(PROFILE_CACHE_KEY, null);
  return raw && raw.login ? raw : null;
}

export function saveCachedGitHubProfile(profile: GitHubProfile): void {
  const prev = loadCachedGitHubProfile();
  const identityChanged = !prev || prev.login !== profile.login || prev.avatarUrl !== profile.avatarUrl;
  setAppConfig(PROFILE_CACHE_KEY, profile);
  setAppConfig(CACHE_TS_STORAGE_KEY, Date.now());
  if (identityChanged) {
    notifyGitHubAuthChanged();
  }
}

export function loadCachedGitHubRepos(): GitHubRepo[] {
  const raw = getAppConfig<GitHubRepo[]>(REPOS_CACHE_KEY, []);
  return Array.isArray(raw) ? raw : [];
}

export function saveCachedGitHubRepos(repos: GitHubRepo[]): void {
  setAppConfig(REPOS_CACHE_KEY, repos.slice(0, 30));
}

export interface GitHubDeviceStart {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  expiresIn: number;
  interval: number;
}

export interface GitHubPollResult {
  status: 'pending' | 'slow_down' | 'authorized' | 'expired' | 'denied' | 'error';
  accessToken?: string;
  interval?: number;
  message?: string;
}

export interface GitHubContributionDay {
  date: string;
  count: number;
}

export interface GitHubProfile {
  login: string;
  name?: string | null;
  avatarUrl: string;
  bio?: string | null;
  url: string;
  followers: number;
  following: number;
  publicRepos: number;
  totalContributions: number;
  totalCommits: number;
  totalPrs: number;
  totalIssues: number;
  weeks: GitHubContributionDay[][];
}

export interface ContributionStreaks {
  currentStreak: number;
  longestStreak: number;
  activeDays: number;
}

export function loadGitHubToken(): string | null {
  const tok = getAppConfig<string>(TOKEN_STORAGE_KEY, '');
  return tok && tok.trim() ? tok.trim() : null;
}

export const GITHUB_AUTH_CHANGED_EVENT = 'mindforge:github-auth-changed';

function notifyGitHubAuthChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(GITHUB_AUTH_CHANGED_EVENT));
  }
}

export function saveGitHubToken(token: string): void {
  setAppConfig(TOKEN_STORAGE_KEY, token.trim());
  notifyGitHubAuthChanged();
}

export function clearGitHubToken(): void {
  removeAppConfig(TOKEN_STORAGE_KEY);
  removeAppConfig(PROFILE_CACHE_KEY);
  removeAppConfig(REPOS_CACHE_KEY);
  removeAppConfig(CACHE_TS_STORAGE_KEY);
  notifyGitHubAuthChanged();
}

/** Computes current streak, longest streak, and total active days from a contribution calendar. */
export function computeContributionStreaks(weeks: GitHubContributionDay[][]): ContributionStreaks {
  const days = weeks.flat().filter((d) => Boolean(d.date)).sort((a, b) => a.date.localeCompare(b.date));
  if (days.length === 0) {
    return { currentStreak: 0, longestStreak: 0, activeDays: 0 };
  }

  let longest = 0;
  let running = 0;
  let activeDays = 0;
  for (const d of days) {
    if (d.count > 0) {
      running++;
      activeDays++;
      if (running > longest) longest = running;
    } else {
      running = 0;
    }
  }

  // Current streak counts backwards from today (allowing today to be 0 if user hasn't committed yet)
  let current = 0;
  let i = days.length - 1;
  if (days[i].count === 0 && i > 0) i--;
  while (i >= 0 && days[i].count > 0) {
    current++;
    i--;
  }

  return { currentStreak: current, longestStreak: longest, activeDays };
}

export async function startGitHubDeviceFlow(): Promise<GitHubDeviceStart> {
  if (!isTauriRuntime()) {
    throw new Error('GitHub Device Flow requires the MindForge desktop app.');
  }
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<GitHubDeviceStart>('github_device_start', { clientId: GITHUB_OAUTH_CLIENT_ID });
}

export async function pollGitHubDeviceFlow(deviceCode: string): Promise<GitHubPollResult> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<GitHubPollResult>('github_device_poll', {
    clientId: GITHUB_OAUTH_CLIENT_ID,
    deviceCode,
  });
}

export async function tryGitHubCliToken(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<string | null>('github_try_gh_cli_token');
  } catch {
    return null;
  }
}

export interface GitHubRepo {
  name: string;
  description?: string | null;
  url: string;
  language?: string | null;
  languageColor?: string | null;
  stars: number;
  forks: number;
  updatedAt: string;
  isPrivate: boolean;
}

export async function fetchGitHubRepos(accessToken: string): Promise<GitHubRepo[]> {
  if (!isTauriRuntime()) {
    const resp = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        query: `query { viewer { repositories(first: 30, orderBy: { field: UPDATED_AT, direction: DESC }, ownerAffiliations: [OWNER]) { nodes { name description url stargazerCount forkCount updatedAt isPrivate primaryLanguage { name color } } } } }`,
      }),
    });
    const json = await resp.json();
    const nodes = json?.data?.viewer?.repositories?.nodes ?? [];
    return nodes.map(
      (n: {
        name: string;
        description?: string | null;
        url: string;
        stargazerCount?: number;
        forkCount?: number;
        updatedAt?: string;
        isPrivate?: boolean;
        primaryLanguage?: { name?: string; color?: string } | null;
      }) => ({
        name: n.name,
        description: n.description ?? null,
        url: n.url,
        language: n.primaryLanguage?.name ?? null,
        languageColor: n.primaryLanguage?.color ?? null,
        stars: n.stargazerCount ?? 0,
        forks: n.forkCount ?? 0,
        updatedAt: n.updatedAt ?? '',
        isPrivate: Boolean(n.isPrivate),
      })
    );
  }
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<GitHubRepo[]>('github_list_repos', { accessToken });
}

export async function fetchGitHubProfile(accessToken: string): Promise<GitHubProfile> {
  if (!isTauriRuntime()) {
    const resp = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        query: `query { viewer { login name avatarUrl bio url followers { totalCount } following { totalCount } repositories(privacy: PUBLIC) { totalCount } contributionsCollection { totalCommitContributions totalPullRequestContributions totalIssueContributions contributionCalendar { totalContributions weeks { contributionDays { date contributionCount } } } } } }`,
      }),
    });
    const json = await resp.json();
    if (!resp.ok || !json?.data?.viewer) {
      throw new Error(json?.message || json?.errors?.[0]?.message || 'Failed to fetch GitHub profile');
    }
    const v = json.data.viewer;
    const c = v.contributionsCollection;
    const cal = c.contributionCalendar;
    return {
      login: v.login,
      name: v.name,
      avatarUrl: v.avatarUrl,
      bio: v.bio,
      url: v.url,
      followers: v.followers.totalCount,
      following: v.following.totalCount,
      publicRepos: v.repositories.totalCount,
      totalContributions: cal.totalContributions,
      totalCommits: c.totalCommitContributions,
      totalPrs: c.totalPullRequestContributions,
      totalIssues: c.totalIssueContributions,
      weeks: cal.weeks.map((w: { contributionDays: Array<{ date: string; contributionCount: number }> }) =>
        w.contributionDays.map((d) => ({ date: d.date, count: d.contributionCount }))
      ),
    };
  }
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<GitHubProfile>('github_fetch_profile', { accessToken });
}
