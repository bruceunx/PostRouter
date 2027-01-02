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
  commitsSource: 'graphql' | 'public_events' | 'github_web';
  starsSource?: 'all_repos' | 'pinned_repos';
  totalCommitsYear?: number;
  fetchedAt: string;
}

const GITHUB_USERNAME_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const CACHE_TTL_MS = 10 * 60_000;
const STALE_TTL_MS = 24 * 60 * 60_000;
const MAX_CACHE_ENTRIES = 100;
const FETCH_TIMEOUT_MS = 8_000;
const DEFAULT_RATE_LIMIT_COOLDOWN_MS = 5 * 60_000;
const MAX_RATE_LIMIT_COOLDOWN_MS = 15 * 60_000;

interface CacheEntry {
  expiresAt: number;
  staleUntil: number;
  data: GithubStatsPayload;
}

const statsCache = new Map<string, CacheEntry>();
const inFlightRequests = new Map<
  string,
  Promise<{ ok: true; stats: GithubStatsPayload } | { ok: false; status: number; error: string }>
>();
// Backoff window per auth mode ('pub' vs 'auth') when api.github.com returns 403/429
const apiRateLimitedUntil = new Map<string, number>();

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
): Promise<{ ok: boolean; status: number; headers: Headers; data: unknown }> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const data = await res.json().catch(() => null);
    return { ok: res.ok, status: res.status, headers: res.headers, data };
  } finally {
    clearTimeout(timeoutId);
  }
}

async function fetchTextWithTimeout(
  url: string,
  init: RequestInit
): Promise<{ ok: boolean; status: number; text: string }> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const text = res.ok ? await res.text() : '';
    return { ok: res.ok, status: res.status, text };
  } finally {
    clearTimeout(timeoutId);
  }
}

function noteApiRateLimit(modeKey: string, headers: Headers) {
  const resetHeader = headers.get('x-ratelimit-reset');
  const now = Date.now();
  let until = now + DEFAULT_RATE_LIMIT_COOLDOWN_MS;
  if (resetHeader) {
    const resetMs = Number(resetHeader) * 1000;
    if (Number.isFinite(resetMs) && resetMs > now) {
      until = Math.min(resetMs, now + MAX_RATE_LIMIT_COOLDOWN_MS);
    }
  }
  apiRateLimitedUntil.set(modeKey, until);
}

function isApiRateLimited(modeKey: string): boolean {
  const until = apiRateLimitedUntil.get(modeKey) ?? 0;
  return until > Date.now();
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
  const now = Date.now();
  statsCache.set(key, {
    expiresAt: now + CACHE_TTL_MS,
    staleUntil: now + STALE_TTL_MS,
    data,
  });
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .trim();
}

function parseCompactCount(raw?: string | null): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/,/g, '').trim().toLowerCase();
  const match = cleaned.match(/^(\d+(?:\.\d+)?)([km])?$/);
  if (!match) return 0;
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value < 0) return 0;
  const suffix = match[2];
  if (suffix === 'k') return Math.round(value * 1_000);
  if (suffix === 'm') return Math.round(value * 1_000_000);
  return Math.round(value);
}

interface ParsedContributionsCalendar {
  totalCommitsYear: number;
  recentCommits7d: number;
  recentCommits30d: number;
  lastActiveDate: string | null;
  dailyCommits: GithubDailyCommit[];
}

function parseContributionsHtml(html: string, nowMs: number): ParsedContributionsCalendar | null {
  if (!html) return null;
  const headingMatch = html.match(
    /<h2[^>]*id="js-contribution-activity-description"[^>]*>([\s\S]*?)<\/h2>/i
  );
  const yearMatch = headingMatch?.[1]?.replace(/\s+/g, ' ').match(/([\d,]+)\s+contribution/i);
  const totalCommitsYear = yearMatch ? parseCompactCount(yearMatch[1]) : 0;

  // Map tooltip element id ("contribution-day-component-X-Y") -> count
  const tipCountByDayId = new Map<string, number>();
  const tipRe = /<tool-tip[^>]*for="(contribution-day-component-[^"]+)"[^>]*>([^<]+)<\/tool-tip>/gi;
  let tipMatch: RegExpExecArray | null;
  while ((tipMatch = tipRe.exec(html)) !== null) {
    const id = tipMatch[1];
    const text = tipMatch[2].trim();
    if (/^No contributions/i.test(text)) {
      tipCountByDayId.set(id, 0);
    } else {
      const countMatch = text.match(/([\d,]+)\s+contribution/i);
      if (countMatch) {
        tipCountByDayId.set(id, parseCompactCount(countMatch[1]));
      }
    }
  }

  const dayMap = new Map<string, number>();
  const tdRe =
    /<td[^>]*data-date="(\d{4}-\d{2}-\d{2})"[^>]*id="(contribution-day-component-[^"]+)"[^>]*>/gi;
  let tdMatch: RegExpExecArray | null;
  let lastActiveDate: string | null = null;
  let maxCalendarDate: string | null = null;
  while ((tdMatch = tdRe.exec(html)) !== null) {
    const date = tdMatch[1];
    const id = tdMatch[2];
    const count = tipCountByDayId.get(id) ?? 0;
    dayMap.set(date, count);
    if (!maxCalendarDate || date > maxCalendarDate) maxCalendarDate = date;
    if (count > 0 && (!lastActiveDate || date > lastActiveDate)) {
      lastActiveDate = date;
    }
  }

  // Fallback attribute ordering (in case GitHub renders id before data-date)
  if (dayMap.size === 0) {
    const tdAltRe =
      /<td[^>]*id="(contribution-day-component-[^"]+)"[^>]*data-date="(\d{4}-\d{2}-\d{2})"[^>]*>/gi;
    while ((tdMatch = tdAltRe.exec(html)) !== null) {
      const id = tdMatch[1];
      const date = tdMatch[2];
      const count = tipCountByDayId.get(id) ?? 0;
      dayMap.set(date, count);
      if (!maxCalendarDate || date > maxCalendarDate) maxCalendarDate = date;
      if (count > 0 && (!lastActiveDate || date > lastActiveDate)) {
        lastActiveDate = date;
      }
    }
  }

  if (dayMap.size === 0 && !headingMatch) return null;

  // Anchor window to GitHub's latest rendered calendar date if it's within 2 days of server UTC clock
  // so timezone differences never drop today's bar to a false 0.
  let anchorMs = nowMs;
  if (maxCalendarDate) {
    const parsedMax = Date.parse(`${maxCalendarDate}T00:00:00Z`);
    if (Number.isFinite(parsedMax) && Math.abs(nowMs - parsedMax) <= 2 * 86_400_000) {
      anchorMs = parsedMax;
    }
  }
  const last30Keys = buildLastNDaysKeys(30, anchorMs);
  const last14Keys = last30Keys.slice(-14);
  const last7Keys = last30Keys.slice(-7);

  return {
    totalCommitsYear,
    recentCommits7d: last7Keys.reduce((sum, date) => sum + (dayMap.get(date) ?? 0), 0),
    recentCommits30d: last30Keys.reduce((sum, date) => sum + (dayMap.get(date) ?? 0), 0),
    lastActiveDate,
    dailyCommits: last14Keys.map((date) => ({
      date,
      count: dayMap.get(date) ?? 0,
    })),
  };
}

async function fetchGithubContributionsFallback(
  username: string,
  nowMs: number
): Promise<ParsedContributionsCalendar | null> {
  try {
    const encodedUser = encodeURIComponent(username);
    const res = await fetchTextWithTimeout(
      `https://github.com/users/${encodedUser}/contributions`,
      {
        headers: {
          Accept: 'text/html',
          'User-Agent': 'PostRouter-App',
          'X-Requested-With': 'XMLHttpRequest',
        },
      }
    );
    if (!res.ok) return null;
    return parseContributionsHtml(res.text, nowMs);
  } catch {
    return null;
  }
}

async function fetchGithubWebFallback(
  username: string,
  nowMs: number
): Promise<{ ok: true; stats: GithubStatsPayload } | { ok: false; status: number; error: string }> {
  const encodedUser = encodeURIComponent(username);
  const [profileRes, contrib] = await Promise.all([
    fetchTextWithTimeout(`https://github.com/${encodedUser}`, {
      headers: {
        Accept: 'text/html',
        'User-Agent': 'PostRouter-App',
      },
    }),
    fetchGithubContributionsFallback(username, nowMs),
  ]);

  if (!profileRes.ok) {
    if (profileRes.status === 404) {
      return { ok: false, status: 404, error: `GitHub user "${username}" was not found.` };
    }
    return {
      ok: false,
      status: 429,
      error: 'GitHub API rate limit reached. Please try again in a few minutes.',
    };
  }

  const html = profileRes.text;

  // Avatar & display name
  const avatarMatch = html.match(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/i);
  const rawAvatar = avatarMatch?.[1] ? decodeHtmlEntities(avatarMatch[1]) : '';
  const avatarUrl = rawAvatar.startsWith('https://') ? rawAvatar : null;

  const nameMatch = html.match(/itemprop="name"[^>]*>([\s\S]*?)<\/span>/i);
  const parsedName = nameMatch?.[1] ? decodeHtmlEntities(nameMatch[1]) : '';

  // Login casing from profile canonical link / og:url
  const canonicalMatch = html.match(/<meta[^>]+property="og:url"[^>]+content="https:\/\/github\.com\/([^"/?#]+)"/i);
  const canonicalLogin = canonicalMatch?.[1] ? normalizeGithubUsername(canonicalMatch[1]) : '';
  const login = canonicalLogin || username;

  // Profile counts
  const followersBlock = html.match(/<a[^>]*tab=followers[^>]*>([\s\S]*?)<\/a>/i)?.[1] ?? '';
  const followersText = followersBlock
    .replace(/<svg[\s\S]*?<\/svg>/gi, '')
    .match(/<span[^>]*>([\d,.kKmM]+)<\/span>/i)?.[1];
  const followers = parseCompactCount(followersText);

  const followingBlock = html.match(/<a[^>]*tab=following[^>]*>([\s\S]*?)<\/a>/i)?.[1] ?? '';
  const followingText = followingBlock
    .replace(/<svg[\s\S]*?<\/svg>/gi, '')
    .match(/<span[^>]*>([\d,.kKmM]+)<\/span>/i)?.[1];
  const following = parseCompactCount(followingText);

  const reposBlock = html.match(/<a[^>]*data-tab-item="repositories"[^>]*>([\s\S]*?)<\/a>/i)?.[1] ?? '';
  const reposTitle = reposBlock.match(/class="Counter"[^>]*title="([\d,]+)"/i)?.[1]
    ?? reposBlock.match(/title="([\d,]+)"[^>]*class="Counter"/i)?.[1]
    ?? reposBlock.match(/<span[^>]*class="Counter[^"]*"[^>]*>([\d,.kKmM]+)<\/span>/i)?.[1];
  const publicRepos = parseCompactCount(reposTitle);

  // Pinned / popular repositories shown on the user's profile page
  const pinnedBlocks = html.split('pinned-item-list-item-content').slice(1, 7);
  const parsedRepos: GithubTopRepo[] = [];
  let totalStars = 0;

  for (const rawBlock of pinnedBlocks) {
    const endIdx = rawBlock.indexOf('</li>');
    const bounded = endIdx !== -1 ? rawBlock.slice(0, endIdx) : rawBlock.slice(0, 8000);
    const snippet = bounded.replace(/<svg[\s\S]*?<\/svg>/gi, '[SVG]').replace(/\s+/g, ' ');
    const repoMatch = snippet.match(
      /href="(\/[^"/]+\/[^"/]+)"[^>]*>\s*<span class="repo"[^>]*>([^<]+)<\/span>/i
    );
    if (!repoMatch) continue;
    const relPath = repoMatch[1].trim();
    const repoName = decodeHtmlEntities(repoMatch[2]);
    const url = `https://github.com${relPath}`;
    if (!repoName || !url.startsWith('https://github.com/')) continue;

    const langMatch = snippet.match(/itemprop="programmingLanguage">([^<]+)</i);
    const starsMatch =
      snippet.match(/pinned-item-meta[^>]*>\s*\[SVG\]\s*([\d,.kKmM]+)/i) ??
      snippet.match(/\/stargazers"[^>]*>\s*\[SVG\]\s*([\d,.kKmM]+)/i);
    const stars = parseCompactCount(starsMatch?.[1]);
    totalStars += stars;

    parsedRepos.push({
      name: repoName,
      url,
      stars,
      language: langMatch?.[1] ? decodeHtmlEntities(langMatch[1]) : null,
      pushedAt: null,
    });
  }

  parsedRepos.sort((a, b) => b.stars - a.stars);
  const dayKeys = buildLastNDaysKeys(14, nowMs);

  const stats: GithubStatsPayload = {
    username: login,
    name: parsedName || null,
    avatarUrl,
    profileUrl: `https://github.com/${encodeURIComponent(login)}`,
    publicRepos,
    followers,
    following,
    totalStars,
    recentCommits7d: contrib?.recentCommits7d ?? 0,
    recentCommits30d: contrib?.recentCommits30d ?? 0,
    recentPrs30d: 0,
    recentIssues30d: 0,
    lastPushAt: contrib?.lastActiveDate ?? null,
    dailyCommits: contrib?.dailyCommits ?? dayKeys.map((date) => ({ date, count: 0 })),
    topRepos: parsedRepos.slice(0, 3),
    commitsSource: 'github_web',
    starsSource: 'pinned_repos',
    ...(contrib ? { totalCommitsYear: contrib.totalCommitsYear } : {}),
    fetchedAt: new Date(nowMs).toISOString(),
  };

  return { ok: true, stats };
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
          totalContributions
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
              totalContributions?: number;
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

    // Derive ALL contribution counts (7d, 30d, 14d bars, year) from the single contributionCalendar
    // source of truth so 7d <= 30d <= year is always mathematically consistent.
    const dayMap = new Map<string, number>();
    let calendarSum = 0;
    let maxCalendarDate: string | null = null;
    for (const week of userNode.year.contributionCalendar?.weeks ?? []) {
      for (const day of week.contributionDays ?? []) {
        if (day?.date) {
          const count = Math.max(0, Number(day.contributionCount) || 0);
          dayMap.set(day.date, count);
          calendarSum += count;
          if (!maxCalendarDate || day.date > maxCalendarDate) maxCalendarDate = day.date;
        }
      }
    }

    let anchorMs = nowMs;
    if (maxCalendarDate) {
      const parsedMax = Date.parse(`${maxCalendarDate}T00:00:00Z`);
      if (Number.isFinite(parsedMax) && Math.abs(nowMs - parsedMax) <= 2 * 86_400_000) {
        anchorMs = parsedMax;
      }
    }
    const last30Keys = buildLastNDaysKeys(30, anchorMs);
    const last14Keys = last30Keys.slice(-14);
    const last7Keys = last30Keys.slice(-7);
    const dailyCommits = last14Keys.map((date) => ({
      date,
      count: dayMap.get(date) ?? 0,
    }));
    const recentCommits7d = last7Keys.reduce((sum, date) => sum + (dayMap.get(date) ?? 0), 0);
    const recentCommits30d = last30Keys.reduce((sum, date) => sum + (dayMap.get(date) ?? 0), 0);
    const totalFromCalendar = Number(userNode.year.contributionCalendar?.totalContributions);
    const totalCommitsYear = Number.isFinite(totalFromCalendar) && totalFromCalendar >= 0
      ? totalFromCalendar
      : calendarSum;

    return {
      totalCommitsYear,
      recentCommits7d,
      recentCommits30d,
      recentPrs30d: Math.max(0, Number(userNode.month.totalPullRequestContributions) || 0),
      recentIssues30d: Math.max(0, Number(userNode.month.totalIssueContributions) || 0),
      dailyCommits,
    };
  } catch {
    return null;
  }
}

async function loadGithubStatsFresh(
  username: string,
  token: string | undefined,
  modeKey: string,
  cacheKey: string
): Promise<{ ok: true; stats: GithubStatsPayload } | { ok: false; status: number; error: string }> {
  const nowMs = Date.now();
  const headers = buildGithubHeaders(token);
  const encodedUser = encodeURIComponent(username);
  const stale = statsCache.get(cacheKey);
  const hasValidStale = Boolean(stale && stale.staleUntil > nowMs);

  const tryWebFallback = async (): Promise<
    { ok: true; stats: GithubStatsPayload } | { ok: false; status: number; error: string }
  > => {
    try {
      const webRes = await fetchGithubWebFallback(username, nowMs);
      if (webRes.ok) {
        setCachedStats(cacheKey, webRes.stats);
        return webRes;
      }
      if (webRes.status === 404) return webRes;
      if (hasValidStale && stale) {
        return { ok: true, stats: stale.data };
      }
      return webRes;
    } catch {
      if (hasValidStale && stale) {
        return { ok: true, stats: stale.data };
      }
      return {
        ok: false,
        status: 429,
        error: 'GitHub API rate limit reached. Please try again in a few minutes.',
      };
    }
  };

  // If api.github.com is currently cooling down from a 403/429, skip straight to github.com fallback
  if (isApiRateLimited(modeKey)) {
    return tryWebFallback();
  }

  try {
    // Check /users/{u} first so a 403/429 costs only 1 request instead of 3
    const userRes = await fetchJsonWithTimeout(`https://api.github.com/users/${encodedUser}`, {
      headers,
    });

    if (!userRes.ok) {
      if (userRes.status === 404) {
        return { ok: false, status: 404, error: `GitHub user "${username}" was not found.` };
      }
      if (userRes.status === 403 || userRes.status === 429) {
        noteApiRateLimit(modeKey, userRes.headers);
        return tryWebFallback();
      }
      return tryWebFallback();
    }

    const [reposRes, eventsRes, graphqlRes, webContribInitial] = await Promise.all([
      fetchJsonWithTimeout(
        `https://api.github.com/users/${encodedUser}/repos?per_page=100&sort=updated`,
        { headers }
      ),
      fetchJsonWithTimeout(
        `https://api.github.com/users/${encodedUser}/events/public?per_page=100`,
        { headers }
      ),
      token ? fetchGraphqlContributions(username, token, nowMs) : Promise.resolve(null),
      // Always fetch the public contributions calendar when no GraphQL token is configured so counts
      // never flip-flop between incomplete public PushEvents and the full contribution calendar.
      token ? Promise.resolve(null) : fetchGithubContributionsFallback(username, nowMs),
    ]);

    if (reposRes.status === 403 || reposRes.status === 429) {
      noteApiRateLimit(modeKey, reposRes.headers);
    } else if (eventsRes.status === 403 || eventsRes.status === 429) {
      noteApiRateLimit(modeKey, eventsRes.headers);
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
    normalizedRepos.sort(
      (a, b) => b.stars - a.stars || (b.pushedAt || '').localeCompare(a.pushedAt || '')
    );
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
              : 0;
        const commitCount = Math.max(0, Math.round(rawCount));
        if (commitCount > 0) {
          if (evMs >= cutoff30d) commits30d += commitCount;
          if (evMs >= cutoff7d) commits7d += commitCount;
          const dateKey = new Date(evMs).toISOString().slice(0, 10);
          if (dayCounts.has(dateKey)) {
            dayCounts.set(dateKey, (dayCounts.get(dateKey) ?? 0) + commitCount);
          }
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

    // Use the public contributions calendar whenever GraphQL isn't available (falling back to public PushEvents only if HTML parse fails).
    const webContrib =
      webContribInitial ??
      (token && !graphqlRes ? await fetchGithubContributionsFallback(username, nowMs) : null);

    // Keep whichever last-activity timestamp is newest (never show an older push date when calendar is fresher).
    const resolvedLastPushAt = (() => {
      const candidates = [lastPushAt, webContrib?.lastActiveDate ?? null].filter(
        (v): v is string => Boolean(v)
      );
      if (candidates.length === 0) return null;
      candidates.sort((a, b) => {
        const ta = Date.parse(a.length === 10 ? `${a}T00:00:00Z` : a) || 0;
        const tb = Date.parse(b.length === 10 ? `${b}T00:00:00Z` : b) || 0;
        return tb - ta;
      });
      return candidates[0];
    })();

    const useStaleRepos = !reposRes.ok && hasValidStale && Boolean(stale);
    const resolvedTotalStars = reposRes.ok
      ? totalStars
      : useStaleRepos && stale
        ? stale.data.totalStars
        : totalStars;
    const resolvedTopRepos = reposRes.ok
      ? topRepos
      : useStaleRepos && stale
        ? stale.data.topRepos
        : topRepos;
    const resolvedStarsSource: 'all_repos' | 'pinned_repos' = reposRes.ok
      ? 'all_repos'
      : useStaleRepos && stale?.data.starsSource
        ? stale.data.starsSource
        : 'pinned_repos';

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
      totalStars: resolvedTotalStars,
      recentCommits7d: graphqlRes
        ? graphqlRes.recentCommits7d
        : webContrib
          ? webContrib.recentCommits7d
          : commits7d,
      recentCommits30d: graphqlRes
        ? graphqlRes.recentCommits30d
        : webContrib
          ? webContrib.recentCommits30d
          : commits30d,
      recentPrs30d: graphqlRes ? graphqlRes.recentPrs30d : prs30d,
      recentIssues30d: graphqlRes ? graphqlRes.recentIssues30d : issues30d,
      lastPushAt: resolvedLastPushAt,
      dailyCommits: graphqlRes
        ? graphqlRes.dailyCommits
        : webContrib
          ? webContrib.dailyCommits
          : dayKeys.map((date) => ({ date, count: dayCounts.get(date) ?? 0 })),
      topRepos: resolvedTopRepos,
      commitsSource: graphqlRes ? 'graphql' : webContrib ? 'github_web' : 'public_events',
      starsSource: resolvedStarsSource,
      ...(graphqlRes
        ? { totalCommitsYear: graphqlRes.totalCommitsYear }
        : webContrib
          ? { totalCommitsYear: webContrib.totalCommitsYear }
          : {}),
      fetchedAt: new Date(nowMs).toISOString(),
    };

    setCachedStats(cacheKey, stats);
    return { ok: true, stats };
  } catch (err) {
    // Fall back to github.com HTML profile or stale cache before failing
    const fallback = await tryWebFallback();
    if (fallback.ok) return fallback;
    if (hasValidStale && stale) {
      return { ok: true, stats: stale.data };
    }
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

export async function fetchGithubStats(
  rawUsername: string,
  options?: { token?: string; force?: boolean }
): Promise<{ ok: true; stats: GithubStatsPayload } | { ok: false; status: number; error: string }> {
  const username = normalizeGithubUsername(rawUsername);
  if (!username) {
    return { ok: false, status: 400, error: 'Enter a valid GitHub username or profile URL.' };
  }

  const modeKey = options?.token ? 'auth' : 'pub';
  const cacheKey = `${username.toLowerCase()}:${modeKey}`;
  const cached = statsCache.get(cacheKey);
  if (!options?.force && cached && cached.expiresAt > Date.now()) {
    return { ok: true, stats: cached.data };
  }

  const existingFlight = inFlightRequests.get(cacheKey);
  if (existingFlight) {
    return existingFlight;
  }

  const promise = loadGithubStatsFresh(username, options?.token, modeKey, cacheKey).finally(() => {
    inFlightRequests.delete(cacheKey);
  });
  inFlightRequests.set(cacheKey, promise);
  return promise;
}
