import { getSessionToken } from './auth';
import type { AnalyticsSite, AnalyticsStatsResponse } from '@/shared/analytics';

export type {
  AnalyticsBreakdownItem,
  AnalyticsSeriesPoint,
  AnalyticsSite,
  AnalyticsStatsResponse,
  AnalyticsSummary,
} from '@/shared/analytics';

function buildAnalyticsHeaders(includeJsonContentType = false): Headers {
  const headers = new Headers({
    'X-Requested-With': 'PostRouter',
  });
  if (includeJsonContentType) {
    headers.set('Content-Type', 'application/json');
  }
  const token = getSessionToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  return headers;
}

async function parseJson<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data?.error || `Request failed (HTTP ${res.status})`);
  }
  return data;
}

export async function listAnalyticsSites(): Promise<AnalyticsSite[]> {
  const res = await fetch('/api/analytics/sites', {
    credentials: 'include',
    headers: buildAnalyticsHeaders(),
  });
  const data = await parseJson<{ sites: AnalyticsSite[] }>(res);
  return Array.isArray(data.sites) ? data.sites : [];
}

export async function createAnalyticsSite(input: {
  name: string;
  domain: string;
}): Promise<AnalyticsSite> {
  const res = await fetch('/api/analytics/sites', {
    method: 'POST',
    credentials: 'include',
    headers: buildAnalyticsHeaders(true),
    body: JSON.stringify(input),
  });
  const data = await parseJson<{ site: AnalyticsSite }>(res);
  return data.site;
}

export async function deleteAnalyticsSite(siteId: string): Promise<void> {
  const res = await fetch(`/api/analytics/sites/${encodeURIComponent(siteId)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: buildAnalyticsHeaders(),
  });
  await parseJson<{ ok: boolean }>(res);
}

export async function fetchAnalyticsStats(params: {
  siteId: string;
  start: string;
  end: string;
}): Promise<AnalyticsStatsResponse> {
  const qs = new URLSearchParams({
    siteId: params.siteId,
    start: params.start,
    end: params.end,
  });
  const res = await fetch(`/api/analytics/stats?${qs.toString()}`, {
    credentials: 'include',
    headers: buildAnalyticsHeaders(),
  });
  return parseJson<AnalyticsStatsResponse>(res);
}

export function buildAnalyticsSnippet(siteKey: string, origin = window.location.origin): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  return `<script defer src="${cleanOrigin}/analytics.js" data-site="${siteKey}"></script>`;
}
