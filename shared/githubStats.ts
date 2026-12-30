// Shared GitHub profile & commit stats fetcher (Node + Cloudflare Workers compatible)

export interface GithubDailyCommit {
  date: string; // YYYY-MM-DD (UTC)
  count: number;
}

export interface GithubTopRepo {
  name: string;
  url: string;
  stars: number;
  language: string | null;
  pushedAt: string | null;
}

export interface GithubStatsPayload {
  username: string;
  name: string | null;
  avatarUrl: string | null;
  profileUrl: string;
  publicRepos: number;
  followers: number;
  following: number;
  totalStars: number;
  recentCommits7d: number;
  recentCommits30d: number;
  recentPrs30d: number;
  recentIssues30d: number;
  lastPushAt: string | null;
  dailyCommits: GithubDailyCommit[];
  topRepos: GithubTopRepo[];
  commitsSource: 'graphql' | 'public_events';
  totalCommitsYear?: number;
  fetchedAt: string;
}

const GITHUB_USERNAME_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const CACHE_TTL_MS = 10 * 60_000;
const MAX_CACHE_ENTRIES = 100;
const FETCH_TIMEOUT_MS = 8_000;

const statsCache = new Map<string, { expiresAt: number; data: GithubStatsPayload }>();

export function normalizeGithubUsername(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let trimmed = raw.trim();
  if (!trimmed) return '';

  // Support pasting full GitHub profile URLs (e.g. https://github.com/octocat)
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
      if (host !== 'github.com') return '';
      const segments = parsed.pathname.split('/').filter(Boolean);
      if (segments.length === 0) return '';
      trimmed = segments[0];
    } catch {
      return '';
    }
  } else if (trimmed.startsWith('github.com/')) {
    const segments = trimmed.slice('github.com/'.length).split('/').filter(Boolean);
    trimmed = segments[0] || '';
  }

  trimmed = trimmed.replace(/^@+/, '').trim();
  if (!GITHUB_USERNAME_RE.test(trimmed)) return '';
  return trimmed;
}

function buildGithubHeaders(token?: string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'PostRouter-App',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  const cleanToken = token?.trim();
  if (cleanToken) {
    headers.Authorization = `Bearer ${cleanToken}`;
  }
  return headers;
}

async function fetchJsonWithTimeout(
  url: string,
  init: RequestInit
): Promise<{ ok: boolean; status: number; data: unknown }> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const data = await res.json().catch(() => null);
    return { ok: res.ok, status: res.status, data };
  } finally {
    clearTimeout(timeoutId);
  }
}

function buildLastNDaysKeys(days: number, nowMs: number): string[] {
  const keys: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(nowMs - i * 86_400_000);
    keys.push(d.toISOString().slice(0, 10));
  }
  return keys;
}

function setCachedStats(key: string, data: GithubStatsPayload) {
  if (statsCache.size >= MAX_CACHE_ENTRIES) {
    const firstKey = statsCache.keys().next().value;
    if (firstKey) statsCache.delete(firstKey);
  }
  statsCache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, data });
}

interface GithubGraphqlContributions {
  totalCommitsYear: number;
  recentCommits7d: number;
  recentCommits30d: number;
  recentPrs30d: number;
  recentIssues30d: number;
  dailyCommits: GithubDailyCommit[];
}

async function fetchGraphqlContributions(
  username: string,
  token: string,
  nowMs: number
): Promise<GithubGraphqlContributions | null> {
  const from30d = new Date(nowMs - 30 * 86_400_000).toISOString();
  const toNow = new Date(nowMs).toISOString();
  const query = `query($login: String!, $from30d: DateTime!, $toNow: DateTime!) {
    user(login: $login) {
      year: contributionsCollection {
        totalCommitContributions
        contributionCalendar {
          weeks {
            contributionDays {
              date
              contributionCount
            }
          }
        }
      }
      month: contributionsCollection(from: $from30d, to: $toNow) {
        totalCommitContributions
        totalPullRequestContributions
        totalIssueContributions
      }
    }
  }`;

  try {
    const res = await fetchJsonWithTimeout('https://api.github.com/graphql', {
      method: 'POST',
      headers: {
        ...buildGithubHeaders(token),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        query,
        variables: { login: username, from30d, toNow },
      }),
    });
    if (!res.ok || !res.data || typeof res.data !== 'object') return null;
    const root = res.data as {
      data?: {
        user?: {
          year?: {
            totalCommitContributions?: number;
            contributionCalendar?: {
              weeks?: Array<{
                contributionDays?: Array<{ date: string; contributionCount: number }>;
              }>;
            };
          };
          month?: {
            totalCommitContributions?: number;
            totalPullRequestContributions?: number;
            totalIssueContributions?: number;
          };
        };
      };
    };
    const userNode = root.data?.user;
    if (!userNode?.year || !userNode?.month) return null;

    const dayMap = new Map<string, number>();
    for (const week of userNode.year.contributionCalendar?.weeks ?? []) {
      for (const day of week.contributionDays ?? []) {
        if (day?.date) {
          dayMap.set(day.date, Math.max(0, Number(day.contributionCount) || 0));
        }
      }
    }

    const last14Keys = buildLastNDaysKeys(14, nowMs);
    const last7Keys = last14Keys.slice(-7);
    const dailyCommits = last14Keys.map((date) => ({
      date,
      count: dayMap.get(date) ?? 0,
    }));
    const recentCommits7d = last7Keys.reduce((sum, date) => sum + (dayMap.get(date) ?? 0), 0);

    return {
      totalCommitsYear: Math.max(0, Number(userNode.year.totalCommitContributions) || 0),
      recentCommits7d,
      recentCommits30d: Math.max(0, Number(userNode.month.totalCommitContributions) || 0),
      recentPrs30d: Math.max(0, Number(userNode.month.totalPullRequestContributions) || 0),
      recentIssues30d: Math.max(0, Number(userNode.month.totalIssueContributions) || 0),
      dailyCommits,
    };
  } catch {
    return null;
  }
}

export async function fetchGithubStats(
  rawUsername: string,
  options?: { token?: string; force?: boolean }
): Promise<{ ok: true; stats: GithubStatsPayload } | { ok: false; status: number; error: string }> {
  const username = normalizeGithubUsername(rawUsername);
  if (!username) {
    return { ok: false, status: 400, error: 'Enter a valid GitHub username or profile URL.' };
  }

  const cacheKey = `${username.toLowerCase()}:${options?.token ? 'auth' : 'pub'}`;
  const cached = statsCache.get(cacheKey);
  if (!options?.force && cached && cached.expiresAt > Date.now()) {
    return { ok: true, stats: cached.data };
  }

  const headers = buildGithubHeaders(options?.token);
  const encodedUser = encodeURIComponent(username);
  const nowMs = Date.now();

  try {
    const [userRes, reposRes, eventsRes, graphqlRes] = await Promise.all([
      fetchJsonWithTimeout(`https://api.github.com/users/${encodedUser}`, { headers }),
      fetchJsonWithTimeout(
        `https://api.github.com/users/${encodedUser}/repos?per_page=100&sort=updated`,
        { headers }
      ),
      fetchJsonWithTimeout(
        `https://api.github.com/users/${encodedUser}/events/public?per_page=100`,
        { headers }
      ),
      options?.token
        ? fetchGraphqlContributions(username, options.token, nowMs)
        : Promise.resolve(null),
    ]);

    if (!userRes.ok) {
      if (userRes.status === 404) {
        return { ok: false, status: 404, error: `GitHub user "${username}" was not found.` };
      }
      if (userRes.status === 403 || userRes.status === 429) {
        return {
          ok: false,
          status: 429,
          error: 'GitHub API rate limit reached. Please try again in a few minutes.',
        };
      }
      return { ok: false, status: 502, error: 'Could not load GitHub profile.' };
    }

    const userObj = (userRes.data && typeof userRes.data === 'object'
      ? userRes.data
      : {}) as Record<string, unknown>;
    const reposList = Array.isArray(reposRes.data)
      ? (reposRes.data as Array<Record<string, unknown>>)
      : [];
    const eventsList = Array.isArray(eventsRes.data)
      ? (eventsRes.data as Array<Record<string, unknown>>)
      : [];

    let totalStars = 0;
    const normalizedRepos: GithubTopRepo[] = [];
    for (const repo of reposList) {
      if (!repo || repo.fork === true) continue;
      const stars = Math.max(0, Number(repo.stargazers_count) || 0);
      totalStars += stars;
      const name = typeof repo.name === 'string' ? repo.name : '';
      const url =
        typeof repo.html_url === 'string' && repo.html_url.startsWith('https://github.com/')
          ? repo.html_url
          : '';
      if (name && url) {
        normalizedRepos.push({
          name,
          url,
          stars,
          language: typeof repo.language === 'string' ? repo.language : null,
          pushedAt: typeof repo.pushed_at === 'string' ? repo.pushed_at : null,
        });
      }
    }
    normalizedRepos.sort((a, b) => b.stars - a.stars || (b.pushedAt || '').localeCompare(a.pushedAt || ''));
    const topRepos = normalizedRepos.slice(0, 3);

    // Aggregate public push events, PRs, and issues
    const dayKeys = buildLastNDaysKeys(14, nowMs);
    const dayCounts = new Map<string, number>(dayKeys.map((k) => [k, 0]));
    const cutoff7d = nowMs - 7 * 86_400_000;
    const cutoff30d = nowMs - 30 * 86_400_000;
    let commits7d = 0;
    let commits30d = 0;
    let prs30d = 0;
    let issues30d = 0;
    let lastPushAt: string | null = null;

    for (const ev of eventsList) {
      if (!ev || typeof ev !== 'object') continue;
      const type = typeof ev.type === 'string' ? ev.type : '';
      const createdAt = typeof ev.created_at === 'string' ? ev.created_at : '';
      const evMs = createdAt ? Date.parse(createdAt) : 0;
      if (!evMs || !Number.isFinite(evMs)) continue;

      if (type === 'PushEvent') {
        if (!lastPushAt || createdAt > lastPushAt) {
          lastPushAt = createdAt;
        }
        const payload = (ev.payload && typeof ev.payload === 'object'
          ? ev.payload
          : {}) as Record<string, unknown>;
        const rawCount =
          typeof payload.size === 'number' && Number.isFinite(payload.size)
            ? payload.size
            : Array.isArray(payload.commits)
              ? payload.commits.length
              : 1;
        const commitCount = Math.max(1, Math.round(rawCount));
        if (evMs >= cutoff30d) commits30d += commitCount;
        if (evMs >= cutoff7d) commits7d += commitCount;
        const dateKey = new Date(evMs).toISOString().slice(0, 10);
        if (dayCounts.has(dateKey)) {
          dayCounts.set(dateKey, (dayCounts.get(dateKey) ?? 0) + commitCount);
        }
      } else if (type === 'PullRequestEvent' && evMs >= cutoff30d) {
        const payload = (ev.payload && typeof ev.payload === 'object'
          ? ev.payload
          : {}) as Record<string, unknown>;
        if (payload.action === 'opened') prs30d += 1;
      } else if (type === 'IssuesEvent' && evMs >= cutoff30d) {
        const payload = (ev.payload && typeof ev.payload === 'object'
          ? ev.payload
          : {}) as Record<string, unknown>;
        if (payload.action === 'opened') issues30d += 1;
      }
    }

    // Fallback lastPushAt from newest pushed repo if events list had no push
    if (!lastPushAt && normalizedRepos.length > 0) {
      const newest = [...normalizedRepos].sort((a, b) =>
        (b.pushedAt || '').localeCompare(a.pushedAt || '')
      )[0];
      lastPushAt = newest?.pushedAt ?? null;
    }

    const dailyCommits = graphqlRes
      ? graphqlRes.dailyCommits
      : dayKeys.map((date) => ({ date, count: dayCounts.get(date) ?? 0 }));

    const login = typeof userObj.login === 'string' ? userObj.login : username;
    const stats: GithubStatsPayload = {
      username: login,
      name: typeof userObj.name === 'string' && userObj.name.trim() ? userObj.name.trim() : null,
      avatarUrl:
        typeof userObj.avatar_url === 'string' && userObj.avatar_url.startsWith('https://')
          ? userObj.avatar_url
          : null,
      profileUrl:
        typeof userObj.html_url === 'string' && userObj.html_url.startsWith('https://github.com/')
          ? userObj.html_url
          : `https://github.com/${encodeURIComponent(login)}`,
      publicRepos: Math.max(0, Number(userObj.public_repos) || 0),
      followers: Math.max(0, Number(userObj.followers) || 0),
      following: Math.max(0, Number(userObj.following) || 0),
      totalStars,
      recentCommits7d: graphqlRes ? graphqlRes.recentCommits7d : commits7d,
      recentCommits30d: graphqlRes ? graphqlRes.recentCommits30d : commits30d,
      recentPrs30d: graphqlRes ? graphqlRes.recentPrs30d : prs30d,
      recentIssues30d: graphqlRes ? graphqlRes.recentIssues30d : issues30d,
      lastPushAt,
      dailyCommits,
      topRepos,
      commitsSource: graphqlRes ? 'graphql' : 'public_events',
      ...(graphqlRes ? { totalCommitsYear: graphqlRes.totalCommitsYear } : {}),
      fetchedAt: new Date(nowMs).toISOString(),
    };

    setCachedStats(cacheKey, stats);
    return { ok: true, stats };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      status: isAbort ? 504 : 502,
      error: isAbort
        ? 'Timed out while reaching GitHub API.'
        : 'Unable to reach GitHub API right now.',
    };
  }
}
