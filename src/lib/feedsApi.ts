import { getSessionToken } from './auth';
import type { FeedSubscriptionConfig, SingleFeedFetchResult } from '../../shared/newsFeeds';

export type { SingleFeedFetchResult };

function buildFeedsHeaders(): Headers {
  const headers = new Headers({
    'Content-Type': 'application/json',
    'X-Requested-With': 'PostRouter',
  });
  const token = getSessionToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  return headers;
}

export async function fetchFeedsFromServer(
  subscriptions: FeedSubscriptionConfig[]
): Promise<
  | { ok: true; results: SingleFeedFetchResult[] }
  | { ok: false; error: string }
> {
  if (subscriptions.length === 0) {
    return { ok: true, results: [] };
  }
  try {
    const res = await fetch('/api/feeds/fetch', {
      method: 'POST',
      credentials: 'include',
      headers: buildFeedsHeaders(),
      body: JSON.stringify({
        subscriptions: subscriptions.slice(0, 12).map((s) => ({
          id: s.id,
          provider: s.provider,
          section: s.section,
          label: s.label,
          query: s.query,
          edition: s.edition,
          minPoints: s.minPoints,
          enabled: s.enabled,
        })),
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      results?: SingleFeedFetchResult[];
      error?: string;
    };
    if (!res.ok || !data.ok || !Array.isArray(data.results)) {
      return { ok: false, error: data.error || 'Failed to sync news feeds.' };
    }
    return { ok: true, results: data.results };
  } catch {
    return { ok: false, error: 'Unable to reach server to fetch feeds.' };
  }
}
