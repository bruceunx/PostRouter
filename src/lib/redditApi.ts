import { getSessionToken } from './auth';
import {
  REDDIT_PROMO_POLICIES,
  REDDIT_SEARCH_PROVIDERS,
  REDDIT_SEARCH_PROVIDER_META,
  REDDIT_SOFT_DAILY_LIMIT,
  REDDIT_SOFT_SUBREDDIT_LIMIT,
  REDDIT_TIME_RANGES,
  buildCampaignSearchQueries,
  buildGoogleRedditSearchUrls,
  buildRedditDmUrl,
  type RedditCampaign,
  type RedditCommentItem,
  type RedditLead,
  type RedditLeadStatus,
  type RedditOpportunity,
  type RedditOpportunityStatus,
  type RedditOverviewResponse,
  type RedditPacingStats,
  type RedditPromoPolicy,
  type RedditReplyDraft,
  type RedditReplySurface,
  type RedditReplyTone,
  type RedditSearchKeyPublic,
  type RedditSearchProvider,
  type RedditSearchProviderDiagnostic,
  type RedditSubredditConfig,
  type RedditTimeRange,
} from '@/shared/redditCampaigns';

export {
  REDDIT_PROMO_POLICIES,
  REDDIT_SEARCH_PROVIDERS,
  REDDIT_SEARCH_PROVIDER_META,
  REDDIT_SOFT_DAILY_LIMIT,
  REDDIT_SOFT_SUBREDDIT_LIMIT,
  REDDIT_TIME_RANGES,
  buildCampaignSearchQueries,
  buildGoogleRedditSearchUrls,
  buildRedditDmUrl,
  type RedditCampaign,
  type RedditCommentItem,
  type RedditLead,
  type RedditLeadStatus,
  type RedditOpportunity,
  type RedditOpportunityStatus,
  type RedditOverviewResponse,
  type RedditPacingStats,
  type RedditPromoPolicy,
  type RedditReplyDraft,
  type RedditReplySurface,
  type RedditReplyTone,
  type RedditSearchKeyPublic,
  type RedditSearchProvider,
  type RedditSearchProviderDiagnostic,
  type RedditSubredditConfig,
  type RedditTimeRange,
};

function buildHeaders(includeJson = false): Headers {
  const headers = new Headers({
    'X-Requested-With': 'PostRouter',
  });
  if (includeJson) {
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

export async function fetchRedditOverview(): Promise<RedditOverviewResponse> {
  const res = await fetch('/api/reddit/overview', {
    credentials: 'include',
    headers: buildHeaders(),
  });
  return parseJson<RedditOverviewResponse>(res);
}

export async function saveRedditSearchKey(
  provider: RedditSearchProvider,
  apiKey: string,
  test = false
): Promise<RedditSearchKeyPublic[]> {
  const res = await fetch(`/api/reddit/keys/${encodeURIComponent(provider)}`, {
    method: 'PUT',
    credentials: 'include',
    headers: buildHeaders(true),
    body: JSON.stringify({ apiKey, test }),
  });
  const data = await parseJson<{ searchKeys: RedditSearchKeyPublic[] }>(res);
  return data.searchKeys;
}

export async function testRedditSearchKey(
  provider: RedditSearchProvider
): Promise<{ ok: boolean; searchKeys: RedditSearchKeyPublic[] }> {
  const res = await fetch(`/api/reddit/keys/${encodeURIComponent(provider)}/test`, {
    method: 'POST',
    credentials: 'include',
    headers: buildHeaders(true),
    body: JSON.stringify({}),
  });
  return parseJson<{ ok: boolean; searchKeys: RedditSearchKeyPublic[] }>(res);
}

export async function deleteRedditSearchKey(
  provider: RedditSearchProvider
): Promise<RedditSearchKeyPublic[]> {
  const res = await fetch(`/api/reddit/keys/${encodeURIComponent(provider)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: buildHeaders(),
  });
  const data = await parseJson<{ searchKeys: RedditSearchKeyPublic[] }>(res);
  return data.searchKeys;
}

export interface UpsertRedditCampaignInput {
  name: string;
  projectId: string | null;
  productSummary: string;
  productUrl: string;
  targetAudience: string;
  keywords: string[];
  competitors: string[];
  subreddits: RedditSubredditConfig[];
  timeRange: RedditTimeRange;
  minMetaScore: number;
}

export async function createRedditCampaign(
  input: UpsertRedditCampaignInput
): Promise<RedditCampaign> {
  const res = await fetch('/api/reddit/campaigns', {
    method: 'POST',
    credentials: 'include',
    headers: buildHeaders(true),
    body: JSON.stringify(input),
  });
  const data = await parseJson<{ campaign: RedditCampaign }>(res);
  return data.campaign;
}

export async function updateRedditCampaign(
  id: string,
  input: UpsertRedditCampaignInput
): Promise<RedditCampaign> {
  const res = await fetch(`/api/reddit/campaigns/${encodeURIComponent(id)}`, {
    method: 'PUT',
    credentials: 'include',
    headers: buildHeaders(true),
    body: JSON.stringify(input),
  });
  const data = await parseJson<{ campaign: RedditCampaign }>(res);
  return data.campaign;
}

export async function deleteRedditCampaign(id: string): Promise<void> {
  const res = await fetch(`/api/reddit/campaigns/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: buildHeaders(),
  });
  await parseJson<{ ok: boolean }>(res);
}

export async function runRedditCampaignSearch(
  campaignId: string,
  providers?: RedditSearchProvider[]
): Promise<{
  addedCount: number;
  duplicateCount: number;
  queriesRun: number;
  errors: string[];
  diagnostics?: RedditSearchProviderDiagnostic[];
  searchKeys: RedditSearchKeyPublic[];
  opportunities: RedditOpportunity[];
}> {
  const res = await fetch(`/api/reddit/campaigns/${encodeURIComponent(campaignId)}/search`, {
    method: 'POST',
    credentials: 'include',
    headers: buildHeaders(true),
    body: JSON.stringify(providers ? { providers } : {}),
  });
  return parseJson(res);
}

export interface GoogleExtensionSearchItem {
  url: string;
  subreddit?: string;
  title?: string;
  snippet?: string;
}

export async function importRedditSearchResults(
  campaignId: string,
  payload: {
    sourceEngine?: 'google';
    query?: string;
    queriesRun?: number;
    rawCount?: number;
    items: GoogleExtensionSearchItem[];
  }
): Promise<{
  ok: boolean;
  addedCount: number;
  duplicateCount: number;
  droppedCount: number;
  diagnostics: RedditSearchProviderDiagnostic[];
  opportunities: RedditOpportunity[];
}> {
  const res = await fetch(
    `/api/reddit/campaigns/${encodeURIComponent(campaignId)}/import-search-results`,
    {
      method: 'POST',
      credentials: 'include',
      headers: buildHeaders(true),
      body: JSON.stringify(payload),
    }
  );
  return parseJson(res);
}

export function searchRedditViaGoogleExtension(
  urls: string[],
  timeoutMs = 45_000
): Promise<
  | { ok: true; queriesRun: number; rawCount: number; results: GoogleExtensionSearchItem[] }
  | { ok: false; captcha?: boolean; error: string }
> {
  return new Promise((resolve) => {
    const requestId = `rg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    let settled = false;
    const finish = (
      res:
        | { ok: true; queriesRun: number; rawCount: number; results: GoogleExtensionSearchItem[] }
        | { ok: false; captcha?: boolean; error: string }
    ) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('message', onMsg);
      window.clearTimeout(timer);
      resolve(res);
    };
    const onMsg = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const d = event.data as Record<string, unknown> | null;
      if (!d || d.type !== 'POSTROUTER_REDDIT_GOOGLE_SEARCH_RESULT' || d.requestId !== requestId) {
        return;
      }
      if (!d.ok) {
        finish({
          ok: false,
          captcha: Boolean(d.captcha),
          error: typeof d.error === 'string' ? d.error : 'Google search discovery failed.',
        });
        return;
      }
      finish({
        ok: true,
        queriesRun: typeof d.queriesRun === 'number' ? d.queriesRun : urls.length,
        rawCount: typeof d.rawCount === 'number' ? d.rawCount : 0,
        results: Array.isArray(d.results) ? (d.results as GoogleExtensionSearchItem[]) : [],
      });
    };
    const timer = window.setTimeout(
      () =>
        finish({
          ok: false,
          error:
            'Extension did not respond. Reload PostRouter Open & Fill to v1.0.69+ and refresh this tab.',
        }),
      timeoutMs
    );
    window.addEventListener('message', onMsg);
    window.postMessage(
      { type: 'POSTROUTER_REDDIT_GOOGLE_SEARCH', requestId, urls, closeTab: true },
      window.location.origin
    );
  });
}

export async function scoreRedditMetadata(params: {
  campaignId?: string | null;
  ids?: string[];
  autoSkip?: boolean;
}): Promise<{
  scoredCount: number;
  model?: string;
  opportunities: RedditOpportunity[];
}> {
  const res = await fetch('/api/reddit/opportunities/score-meta', {
    method: 'POST',
    credentials: 'include',
    headers: buildHeaders(true),
    body: JSON.stringify(params),
  });
  return parseJson(res);
}

export async function clipRedditOpportunity(input: {
  url: string;
  title?: string;
  snippet?: string;
  campaignId?: string | null;
  promoPolicy?: RedditPromoPolicy;
}): Promise<{ opportunity: RedditOpportunity; duplicate: boolean }> {
  const res = await fetch('/api/reddit/opportunities/clip', {
    method: 'POST',
    credentials: 'include',
    headers: buildHeaders(true),
    body: JSON.stringify(input),
  });
  return parseJson(res);
}

export interface RedditSnapshotPayload {
  title?: string;
  body: string;
  authorHandle?: string;
  subredditRules?: string;
  upvotes?: number | null;
  commentCount?: number | null;
  isLocked?: boolean;
  isArchived?: boolean;
  comments?: Array<{
    commentId?: string;
    authorHandle?: string;
    body: string;
    score?: number | null;
    permalink?: string;
  }>;
}

export async function saveRedditOpportunitySnapshot(
  opportunityId: string,
  payload: RedditSnapshotPayload
): Promise<{
  opportunity: RedditOpportunity;
  comments: RedditCommentItem[];
  leads: RedditLead[];
}> {
  const res = await fetch(
    `/api/reddit/opportunities/${encodeURIComponent(opportunityId)}/snapshot`,
    {
      method: 'POST',
      credentials: 'include',
      headers: buildHeaders(true),
      body: JSON.stringify(payload),
    }
  );
  return parseJson(res);
}

export async function analyzeRedditOpportunity(opportunityId: string): Promise<{
  model: string;
  opportunity: RedditOpportunity;
  comments: RedditCommentItem[];
  leads: RedditLead[];
}> {
  const res = await fetch(
    `/api/reddit/opportunities/${encodeURIComponent(opportunityId)}/analyze`,
    {
      method: 'POST',
      credentials: 'include',
      headers: buildHeaders(true),
      body: JSON.stringify({}),
    }
  );
  return parseJson(res);
}

export async function draftRedditReply(
  opportunityId: string,
  params: {
    surface: RedditReplySurface;
    tone: RedditReplyTone;
    language: 'en' | 'zh';
    commentId?: string | null;
  }
): Promise<{
  model: string;
  draft: RedditReplyDraft;
  opportunity: RedditOpportunity;
}> {
  const res = await fetch(
    `/api/reddit/opportunities/${encodeURIComponent(opportunityId)}/draft`,
    {
      method: 'POST',
      credentials: 'include',
      headers: buildHeaders(true),
      body: JSON.stringify(params),
    }
  );
  return parseJson(res);
}

export async function patchRedditOpportunity(
  opportunityId: string,
  patch: { status?: RedditOpportunityStatus; promoPolicy?: RedditPromoPolicy }
): Promise<RedditOpportunity> {
  const res = await fetch(`/api/reddit/opportunities/${encodeURIComponent(opportunityId)}`, {
    method: 'PATCH',
    credentials: 'include',
    headers: buildHeaders(true),
    body: JSON.stringify(patch),
  });
  const data = await parseJson<{ opportunity: RedditOpportunity }>(res);
  return data.opportunity;
}

export async function deleteRedditOpportunity(opportunityId: string): Promise<void> {
  const res = await fetch(`/api/reddit/opportunities/${encodeURIComponent(opportunityId)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: buildHeaders(),
  });
  await parseJson<{ ok: boolean }>(res);
}

export async function createRedditDraft(input: {
  opportunityId?: string | null;
  commentId?: string | null;
  leadHandle?: string;
  surface: RedditReplySurface;
  tone: RedditReplyTone;
  body: string;
  targetUrl?: string;
  subreddit?: string;
}): Promise<RedditReplyDraft> {
  const res = await fetch('/api/reddit/drafts', {
    method: 'POST',
    credentials: 'include',
    headers: buildHeaders(true),
    body: JSON.stringify(input),
  });
  const data = await parseJson<{ draft: RedditReplyDraft }>(res);
  return data.draft;
}

export async function patchRedditDraft(
  draftId: string,
  patch: {
    body?: string;
    markFilled?: boolean;
    markPublished?: boolean;
    publishedUrl?: string;
  }
): Promise<{ draft: RedditReplyDraft; pacing: RedditPacingStats }> {
  const res = await fetch(`/api/reddit/drafts/${encodeURIComponent(draftId)}`, {
    method: 'PATCH',
    credentials: 'include',
    headers: buildHeaders(true),
    body: JSON.stringify(patch),
  });
  return parseJson(res);
}

export async function patchRedditLead(
  leadId: string,
  patch: { status?: RedditLeadStatus; notes?: string }
): Promise<RedditLead> {
  const res = await fetch(`/api/reddit/leads/${encodeURIComponent(leadId)}`, {
    method: 'PATCH',
    credentials: 'include',
    headers: buildHeaders(true),
    body: JSON.stringify(patch),
  });
  const data = await parseJson<{ lead: RedditLead }>(res);
  return data.lead;
}

export function readRedditThreadViaExtension(
  url: string,
  timeoutMs = 25_000
): Promise<{ ok: true; snapshot: RedditSnapshotPayload } | { ok: false; error: string }> {
  return new Promise((resolve) => {
    const requestId = `rr_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    let settled = false;
    const finish = (res: { ok: true; snapshot: RedditSnapshotPayload } | { ok: false; error: string }) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('message', onMsg);
      window.clearTimeout(timer);
      resolve(res);
    };
    const onMsg = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const d = event.data as Record<string, unknown> | null;
      if (!d || d.type !== 'POSTROUTER_REDDIT_READ_RESULT' || d.requestId !== requestId) return;
      if (!d.ok) {
        finish({ ok: false, error: typeof d.error === 'string' ? d.error : 'Failed to read Reddit thread.' });
        return;
      }
      finish({
        ok: true,
        snapshot: {
          title: typeof d.title === 'string' ? d.title : undefined,
          body: typeof d.body === 'string' ? d.body : '',
          authorHandle: typeof d.authorHandle === 'string' ? d.authorHandle : '',
          subredditRules: typeof d.subredditRules === 'string' ? d.subredditRules : '',
          upvotes: typeof d.upvotes === 'number' ? d.upvotes : null,
          commentCount: typeof d.commentCount === 'number' ? d.commentCount : null,
          isLocked: Boolean(d.isLocked),
          isArchived: Boolean(d.isArchived),
          comments: Array.isArray(d.comments) ? (d.comments as RedditSnapshotPayload['comments']) : [],
        },
      });
    };
    const timer = window.setTimeout(
      () => finish({ ok: false, error: 'Extension did not respond. Make sure PostRouter Open & Fill v1.0.68+ is installed and reload this tab.' }),
      timeoutMs
    );
    window.addEventListener('message', onMsg);
    window.postMessage(
      { type: 'POSTROUTER_REDDIT_READ', requestId, url, closeTab: true },
      window.location.origin
    );
  });
}

export function fillRedditDraftViaExtension(params: {
  url: string;
  mode: RedditReplySurface;
  draft: string;
  targetCommentId?: string | null;
  promoPolicy?: string;
  pacingNote?: string;
  timeoutMs?: number;
}): Promise<{ ok: true; filled: boolean } | { ok: false; error: string }> {
  return new Promise((resolve) => {
    const requestId = `rf_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    let settled = false;
    const finish = (res: { ok: true; filled: boolean } | { ok: false; error: string }) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('message', onMsg);
      window.clearTimeout(timer);
      resolve(res);
    };
    const onMsg = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const d = event.data as Record<string, unknown> | null;
      if (!d || d.type !== 'POSTROUTER_REDDIT_FILL_RESULT' || d.requestId !== requestId) return;
      if (!d.ok) {
        finish({ ok: false, error: typeof d.error === 'string' ? d.error : 'Auto-fill failed.' });
        return;
      }
      finish({ ok: true, filled: Boolean(d.filled) });
    };
    const timer = window.setTimeout(
      () => finish({ ok: false, error: 'Extension did not respond. Use Copy Pack or reload PostRouter Open & Fill v1.0.68+.' }),
      params.timeoutMs ?? 25_000
    );
    window.addEventListener('message', onMsg);
    window.postMessage(
      {
        type: 'POSTROUTER_REDDIT_FILL',
        requestId,
        url: params.url,
        mode: params.mode,
        draft: params.draft,
        targetCommentId: params.targetCommentId || '',
        promoPolicy: params.promoPolicy || '',
        pacingNote: params.pacingNote || '',
      },
      window.location.origin
    );
  });
}
