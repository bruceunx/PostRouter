import { useQuery } from '@tanstack/react-query';
import { getSessionToken } from './auth';
import {
  normalizeGithubUsername,
  type GithubDailyCommit,
  type GithubStatsPayload,
  type GithubTopRepo,
} from '../../shared/githubStats';

export { normalizeGithubUsername };
export type { GithubDailyCommit, GithubStatsPayload, GithubTopRepo };

function buildHeaders(): Headers {
  const headers = new Headers({
    'X-Requested-With': 'PostRouter',
  });
  const token = getSessionToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  return headers;
}

export async function fetchGithubStatsApi(
  username: string,
  options?: { force?: boolean }
): Promise<GithubStatsPayload> {
  const clean = normalizeGithubUsername(username);
  if (!clean) {
    throw new Error('Invalid GitHub username.');
  }
  const params = new URLSearchParams({ username: clean });
  if (options?.force) params.set('refresh', '1');
  const res = await fetch(`/api/github/stats?${params.toString()}`, {
    method: 'GET',
    credentials: 'include',
    headers: buildHeaders(),
  });
  const data = (await res.json().catch(() => ({}))) as {
    stats?: GithubStatsPayload;
    error?: string;
  };
  if (!res.ok || !data.stats) {
    throw new Error(data.error || 'Could not load GitHub stats.');
  }
  return data.stats;
}

export function useGithubStats(rawUsername?: string) {
  const username = normalizeGithubUsername(rawUsername);
  return useQuery({
    queryKey: ['github-stats', username.toLowerCase()],
    enabled: Boolean(username),
    staleTime: 10 * 60_000,
    gcTime: 30 * 60_000,
    refetchOnWindowFocus: false,
    retry: 1,
    queryFn: () => fetchGithubStatsApi(username),
  });
}
