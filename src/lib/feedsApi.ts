import { getSessionToken } from './auth';
import type { FeedSubscriptionConfig, SingleFeedFetchResult } from '../../shared/newsFeeds';
import type { FeedCurateResult, ValidatedFeedCurateInput } from '../../shared/feedCuration';

export type { FeedCurateResult, SingleFeedFetchResult };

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
  const capped = subscriptions.slice(0, 36);
  const allResults: SingleFeedFetchResult[] = [];
  try {
    for (let i = 0; i < capped.length; i += 12) {
      const batch = capped.slice(i, i + 12);
      const res = await fetch('/api/feeds/fetch', {
        method: 'POST',
        credentials: 'include',
        headers: buildFeedsHeaders(),
        body: JSON.stringify({
          subscriptions: batch.map((s) => ({
            id: s.id,
            provider: s.provider,
            section: s.section,
            label: s.label,
            feedUrl: s.feedUrl,
            query: s.query,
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
      allResults.push(...data.results);
    }
    return { ok: true, results: allResults };
  } catch {
    return { ok: false, error: 'Unable to reach server to fetch feeds.' };
  }
}

export async function curateFeedsOnServer(
  input: ValidatedFeedCurateInput
): Promise<
  | { ok: true; result: FeedCurateResult }
  | { ok: false; status?: number; error: string }
> {
  try {
    const res = await fetch('/api/feeds/curate', {
      method: 'POST',
      credentials: 'include',
      headers: buildFeedsHeaders(),
      body: JSON.stringify(input),
    });
    const data = (await res.json().catch(() => ({}))) as Partial<FeedCurateResult> & {
      ok?: boolean;
      error?: string;
    };
    if (!res.ok || !data.ok || !Array.isArray(data.curatedItems) || !data.briefing) {
      return {
        ok: false,
        status: res.status,
        error: data.error || 'Failed to curate news feeds with AI.',
      };
    }
    return {
      ok: true,
      result: {
        model: data.model || data.briefing.model || 'configured-ai',
        curatedItems: data.curatedItems,
        droppedDuplicateMap: data.droppedDuplicateMap ?? {},
        briefing: data.briefing,
      },
    };
  } catch {
    return { ok: false, error: 'Unable to reach server to curate feeds.' };
  }
}
