import { completeWithConfiguredAi, type AiProviderId } from './deepseekAssist';

export type RedditSearchProvider = 'tavily' | 'exa';
export type RedditPromoPolicy = 'promo_friendly' | 'moderate' | 'strict' | 'unknown';
export type RedditTimeRange = 'day' | 'week' | 'month' | 'year';
export type RedditOpportunityStatus =
  | 'new'
  | 'shortlisted'
  | 'deep_read'
  | 'drafted'
  | 'filled'
  | 'published'
  | 'skipped';
export type RedditLeadStatus = 'discovered' | 'queued' | 'contacted' | 'replied' | 'ignored';
export type RedditReplySurface = 'comment' | 'dm';
export type RedditReplyTone = 'helpful_peer' | 'transparent_founder' | 'technical_answer';

export const REDDIT_SEARCH_PROVIDERS: RedditSearchProvider[] = ['tavily', 'exa'];
export const REDDIT_PROMO_POLICIES: RedditPromoPolicy[] = [
  'promo_friendly',
  'moderate',
  'strict',
  'unknown',
];
export const REDDIT_TIME_RANGES: RedditTimeRange[] = ['day', 'week', 'month', 'year'];
export const REDDIT_SOFT_DAILY_LIMIT = 3;
export const REDDIT_SOFT_SUBREDDIT_LIMIT = 1;

export const REDDIT_SEARCH_PROVIDER_META: Record<
  RedditSearchProvider,
  {
    name: string;
    freeTierNoteEn: string;
    freeTierNoteZh: string;
    signupUrl: string;
    keyPlaceholder: string;
    monthlySoftQuota: number;
  }
> = {
  tavily: {
    name: 'Tavily Search',
    freeTierNoteEn: '1,000 free credits / month · no card required',
    freeTierNoteZh: '每月 1,000 免费额度 · 无需绑卡',
    signupUrl: 'https://app.tavily.com/',
    keyPlaceholder: 'tvly-...',
    monthlySoftQuota: 1000,
  },
  exa: {
    name: 'Exa AI Search',
    freeTierNoteEn: '$10 free credit / month (~2,500 lite) · no card required',
    freeTierNoteZh: '每月 $10 免费额度（约 2,500 次轻量搜索）· 无需绑卡',
    signupUrl: 'https://dashboard.exa.ai/',
    keyPlaceholder: 'exa-...',
    monthlySoftQuota: 1400,
  },
};

export interface RedditSubredditConfig {
  name: string;
  promoPolicy: RedditPromoPolicy;
}

export interface RedditSearchKeyPublic {
  provider: RedditSearchProvider;
  hasApiKey: boolean;
  apiKeyMasked: string | null;
  monthlySearchesUsed: number;
  usageMonth: string;
  lastTestedAt: string | null;
  lastError: string | null;
  updatedAt: string | null;
}

export interface RedditCampaign {
  id: string;
  projectId: string | null;
  name: string;
  productSummary: string;
  productUrl: string;
  targetAudience: string;
  keywords: string[];
  competitors: string[];
  subreddits: RedditSubredditConfig[];
  timeRange: RedditTimeRange;
  minMetaScore: number;
  createdAt: string;
  updatedAt: string;
}

export interface RedditOpportunity {
  id: string;
  campaignId: string | null;
  canonicalPostId: string;
  url: string;
  subreddit: string;
  promoPolicy: RedditPromoPolicy;
  sourceEngine: RedditSearchProvider | 'google' | 'manual';
  hitType: 'thread' | 'comment';
  targetCommentId: string | null;
  title: string;
  snippet: string;
  authorHandle: string;
  publishedAt: string | null;
  metaScore: number | null;
  metaVerdict: 'keep' | 'skip' | null;
  metaReason: string;
  intentTags: string[];
  deepFetchedAt: string | null;
  deepBody: string;
  deepScore: number | null;
  deepVerdict: 'keep' | 'skip' | null;
  deepSummary: string;
  promoWarning: string;
  recommendedAngle: string;
  subredditRules: string;
  upvotes: number | null;
  commentCount: number | null;
  isLocked: boolean;
  isArchived: boolean;
  status: RedditOpportunityStatus;
  createdAt: string;
  updatedAt: string;
}

export interface RedditCommentItem {
  id: string;
  opportunityId: string;
  commentId: string;
  authorHandle: string;
  body: string;
  score: number | null;
  permalink: string;
  intentScore: number | null;
  intentReason: string;
  isHighlighted: boolean;
  createdAt: string;
}

export interface RedditLead {
  id: string;
  authorHandle: string;
  seenCount: number;
  topIntentScore: number | null;
  painSummary: string;
  lastOpportunityId: string | null;
  notes: string;
  status: RedditLeadStatus;
  updatedAt: string;
}

export interface RedditReplyDraft {
  id: string;
  opportunityId: string | null;
  commentId: string | null;
  leadHandle: string;
  surface: RedditReplySurface;
  tone: RedditReplyTone;
  body: string;
  targetUrl: string;
  subreddit: string;
  filledAt: string | null;
  publishedAt: string | null;
  publishedUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RedditPacingStats {
  replies24h: number;
  filled24h: number;
  perSubreddit24h: Record<string, number>;
  dailySoftLimit: number;
  subredditSoftLimit: number;
}

export interface RedditOverviewResponse {
  searchKeys: RedditSearchKeyPublic[];
  campaigns: RedditCampaign[];
  opportunities: RedditOpportunity[];
  comments: RedditCommentItem[];
  leads: RedditLead[];
  drafts: RedditReplyDraft[];
  pacing: RedditPacingStats;
}

export interface RawRedditSearchCandidate {
  canonicalPostId: string;
  url: string;
  subreddit: string;
  sourceEngine: RedditSearchProvider;
  hitType: 'thread' | 'comment';
  targetCommentId: string | null;
  title: string;
  snippet: string;
  publishedAt: string | null;
}

export interface RedditSearchProviderDiagnostic {
  provider: RedditSearchProvider | 'google';
  timeRange?: RedditTimeRange;
  queriesRun: number;
  rawCount: number;
  keptCount: number;
  droppedCount: number;
  duplicateCount: number;
  addedCount: number;
  usedQuery: string;
  sampleDroppedUrls: string[];
  notes?: string[];
  error: string | null;
}

export function currentUsageMonth(now = new Date()): string {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function sanitizeRedditId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || !/^[A-Za-z0-9_-]{1,80}$/.test(trimmed)) return null;
  return trimmed;
}

export function isRedditSearchProvider(value: unknown): value is RedditSearchProvider {
  return value === 'tavily' || value === 'exa';
}

export function normalizeSubredditName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .trim()
    .replace(/^https?:\/\/(?:www|old|new|m)?\.?reddit\.com\/r\//i, '')
    .replace(/^\/?r\//i, '')
    .replace(/\/.*$/, '')
    .replace(/[^A-Za-z0-9_]/g, '')
    .slice(0, 40);
}

export function normalizeRedditHandle(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw
    .trim()
    .replace(/^https?:\/\/(?:www|old|new|m)?\.?reddit\.com\/u(?:ser)?\//i, '')
    .replace(/^\/?u(?:ser)?\//i, '')
    .replace(/^@+/, '')
    .replace(/\/.*$/, '')
    .replace(/[^A-Za-z0-9_-]/g, '')
    .slice(0, 40);
  if (!cleaned || /^(deleted|removed|automoderator|\[deleted\]|\[removed\])$/i.test(cleaned)) {
    return '';
  }
  return cleaned;
}

export function sanitizeSafeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let value = raw.trim();
  if (!value) return null;
  if (!/^https?:\/\//i.test(value)) {
    value = `https://${value}`;
  }
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function sanitizeRedditThreadUrl(raw: unknown): {
  url: string;
  canonicalPostId: string;
  subreddit: string;
  targetCommentId: string | null;
  hitType: 'thread' | 'comment';
} | null {
  const safe = sanitizeSafeHttpUrl(raw);
  if (!safe) return null;
  try {
    const parsed = new URL(safe);
    const host = parsed.hostname.toLowerCase();
    if (host !== 'reddit.com' && !host.endsWith('.reddit.com')) return null;
    const m = /^\/r\/([A-Za-z0-9_]+)\/comments\/([A-Za-z0-9]+)(?:\/([^/]*))?(?:\/([A-Za-z0-9]+))?/i.exec(
      parsed.pathname
    );
    if (m) {
      const subreddit = m[1];
      const canonicalPostId = m[2].toLowerCase();
      const maybeCommentId =
        m[4] && /^[A-Za-z0-9]{5,12}$/i.test(m[4]) && m[4].toLowerCase() !== 'comment'
          ? m[4].toLowerCase()
          : null;
      const cleanPath = maybeCommentId
        ? `/r/${subreddit}/comments/${canonicalPostId}/${m[3] || '_'}/${maybeCommentId}/`
        : m[3]
          ? `/r/${subreddit}/comments/${canonicalPostId}/${m[3]}/`
          : `/r/${subreddit}/comments/${canonicalPostId}/`;
      return {
        url: `https://www.reddit.com${cleanPath}`,
        canonicalPostId,
        subreddit,
        targetCommentId: maybeCommentId,
        hitType: maybeCommentId ? 'comment' : 'thread',
      };
    }
    const shortMatch = /^\/comments\/([A-Za-z0-9]+)(?:\/([^/]*))?/i.exec(parsed.pathname);
    if (shortMatch) {
      const canonicalPostId = shortMatch[1].toLowerCase();
      const cleanPath = shortMatch[2]
        ? `/comments/${canonicalPostId}/${shortMatch[2]}/`
        : `/comments/${canonicalPostId}/`;
      return {
        url: `https://www.reddit.com${cleanPath}`,
        canonicalPostId,
        subreddit: 'reddit',
        targetCommentId: null,
        hitType: 'thread',
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function buildRedditDmUrl(handle: string, body = '', subject = ''): string {
  const cleanHandle = normalizeRedditHandle(handle);
  if (!cleanHandle) return 'https://www.reddit.com/message/compose/';
  const params = new URLSearchParams();
  params.set('to', cleanHandle);
  if (subject.trim()) params.set('subject', subject.trim().slice(0, 100));
  if (body.trim()) params.set('message', body.trim().slice(0, 8000));
  return `https://www.reddit.com/message/compose/?${params.toString()}`;
}

export interface CampaignSearchQuerySpec {
  query: string;
  term: string;
  intent: 'keyword' | 'competitor' | 'subreddit';
  subreddit?: string;
}

export function buildCampaignSearchQueries(campaign: {
  keywords: string[];
  competitors: string[];
  subreddits: RedditSubredditConfig[];
}): CampaignSearchQuerySpec[] {
  const queries: CampaignSearchQuerySpec[] = [];
  const cleanKeywords = campaign.keywords.map((k) => k.trim()).filter(Boolean).slice(0, 6);
  const cleanCompetitors = campaign.competitors.map((c) => c.trim()).filter(Boolean).slice(0, 4);
  const cleanSubs = campaign.subreddits
    .map((s) => normalizeSubredditName(s.name))
    .filter(Boolean)
    .slice(0, 4);

  for (const kw of cleanKeywords.slice(0, 3)) {
    queries.push({
      query: `best ${kw} recommend`,
      term: kw,
      intent: 'keyword',
    });
  }
  for (const comp of cleanCompetitors.slice(0, 2)) {
    queries.push({
      query: `${comp} alternative`,
      term: comp,
      intent: 'competitor',
    });
  }
  if (cleanSubs.length > 0 && cleanKeywords.length > 0) {
    const primaryKw = cleanKeywords[0];
    for (const sub of cleanSubs.slice(0, 2)) {
      queries.push({
        query: `r/${sub} ${primaryKw}`,
        term: primaryKw,
        intent: 'subreddit',
        subreddit: sub,
      });
    }
  }
  if (queries.length === 0 && cleanKeywords.length === 0 && cleanSubs.length > 0) {
    queries.push({
      query: `r/${cleanSubs[0]} recommendation`,
      term: cleanSubs[0],
      intent: 'subreddit',
      subreddit: cleanSubs[0],
    });
  }
  return queries.slice(0, 5);
}

export function buildGoogleRedditSearchUrls(campaign: {
  keywords: string[];
  competitors: string[];
  subreddits: RedditSubredditConfig[];
  timeRange: RedditTimeRange;
}): Array<{ query: string; url: string }> {
  const cleanKeywords = campaign.keywords.map((k) => k.trim()).filter(Boolean).slice(0, 4);
  const cleanCompetitors = campaign.competitors.map((c) => c.trim()).filter(Boolean).slice(0, 2);
  const cleanSubs = campaign.subreddits
    .map((s) => normalizeSubredditName(s.name))
    .filter(Boolean)
    .slice(0, 2);
  const tbs =
    campaign.timeRange === 'day'
      ? 'qdr:d'
      : campaign.timeRange === 'week'
        ? 'qdr:w'
        : campaign.timeRange === 'month'
          ? 'qdr:m'
          : 'qdr:y';

  const specs: string[] = [];
  if (cleanSubs.length > 0 && cleanKeywords.length > 0) {
    specs.push(`site:reddit.com/r/${cleanSubs[0]} ${cleanKeywords[0]}`);
  }
  for (const kw of cleanKeywords.slice(0, 2)) {
    const q = `site:reddit.com ${kw}`;
    if (!specs.includes(q)) specs.push(q);
  }
  if (cleanCompetitors.length > 0) {
    specs.push(`site:reddit.com ${cleanCompetitors[0]} alternative`);
  }
  if (specs.length === 0 && cleanSubs.length > 0) {
    specs.push(`site:reddit.com/r/${cleanSubs[0]} recommend`);
  }

  return specs.slice(0, 3).map((query) => {
    const params = new URLSearchParams({ q: query, tbs, num: '20' });
    return { query, url: `https://www.google.com/search?${params.toString()}` };
  });
}

function cleanSnippet(raw: unknown, maxLen = 600): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function computeStartIsoDateForRange(timeRange: RedditTimeRange): string {
  const days = timeRange === 'day' ? 1 : timeRange === 'week' ? 7 : timeRange === 'month' ? 30 : 365;
  return new Date(Date.now() - days * 86_400_000).toISOString();
}

function formatQueryForProvider(
  query: string,
  provider: RedditSearchProvider
): string {
  const stripped = query
    .replace(/\bsite:reddit\.com\/r\/([A-Za-z0-9_]+)\s*/gi, 'r/$1 ')
    .replace(/\bsite:reddit\.com\s*/gi, '')
    .replace(/[()]/g, ' ')
    .replace(/\bOR\b/g, ' ')
    .replace(/"/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const base = stripped || query.trim();
  if (provider === 'exa') {
    return /^reddit\b/i.test(base) ? base : `Reddit discussion: ${base}`;
  }
  return base;
}

function summarizeHosts(urls: string[]): string {
  const hosts: string[] = [];
  for (const u of urls) {
    try {
      const h = new URL(u).hostname.replace(/^www\./i, '');
      if (h && !hosts.includes(h)) hosts.push(h);
    } catch {
      // ignore malformed URL
    }
    if (hosts.length >= 3) break;
  }
  return hosts.join(', ');
}

export type RedditSearchRunResult =
  | {
      ok: true;
      candidates: RawRedditSearchCandidate[];
      rawCount: number;
      droppedCount: number;
      sampleDroppedUrls: string[];
      usedQuery: string;
      httpStatus: number;
      responseKeys: string[];
      callsMade: number;
      notes: string[];
    }
  | { ok: false; error: string; callsMade?: number; notes?: string[] };

async function callTavilyOnce(params: {
  apiKey: string;
  query: string;
  timeRange?: RedditTimeRange;
  searchDepth?: 'basic' | 'advanced';
  useIncludeDomains?: boolean;
  maxResults: number;
}): Promise<RedditSearchRunResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 18_000);
  try {
    const useIncludeDomains = params.useIncludeDomains !== false;
    const payload: Record<string, unknown> = {
      query: params.query,
      search_depth: params.searchDepth || 'basic',
      topic: 'general',
      max_results: Math.max(1, Math.min(15, params.maxResults)),
      include_answer: false,
      include_raw_content: false,
    };
    if (useIncludeDomains) {
      payload.include_domains = ['reddit.com'];
    }
    if (params.timeRange) {
      payload.time_range = params.timeRange;
    }
    const res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.apiKey}`,
      },
      body: JSON.stringify(payload),
    });
    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        callsMade: 1,
        error: `Tavily rejected the API key (HTTP ${res.status}). Check your key in Campaign Settings.`,
      };
    }
    if (res.status === 429) {
      return { ok: false, callsMade: 1, error: 'Tavily monthly quota or rate limit reached (HTTP 429).' };
    }
    if (!res.ok) {
      const errBody = (await res.json().catch(() => ({}))) as { detail?: { error?: string } | string; error?: string };
      const detail =
        typeof errBody?.detail === 'string'
          ? errBody.detail
          : errBody?.detail?.error || errBody?.error;
      return {
        ok: false,
        callsMade: 1,
        error: detail || `Tavily API returned HTTP ${res.status}.`,
      };
    }
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const responseKeys = Object.keys(json).slice(0, 8);
    if (!Array.isArray(json.results) && (typeof json.error === 'string' || json.detail)) {
      const msg = typeof json.error === 'string' ? json.error : String(json.detail);
      return { ok: false, callsMade: 1, error: `Tavily HTTP ${res.status}: ${msg}` };
    }
    const rawResults = Array.isArray(json.results)
      ? (json.results as Array<{
          title?: string;
          url?: string;
          content?: string;
          published_date?: string;
        }>)
      : [];
    const candidates: RawRedditSearchCandidate[] = [];
    const sampleDroppedUrls: string[] = [];
    let droppedCount = 0;
    for (const r of rawResults) {
      const parsed = sanitizeRedditThreadUrl(r.url);
      if (!parsed) {
        droppedCount += 1;
        if (typeof r.url === 'string' && sampleDroppedUrls.length < 3) {
          sampleDroppedUrls.push(r.url.slice(0, 120));
        }
        continue;
      }
      candidates.push({
        canonicalPostId: parsed.canonicalPostId,
        url: parsed.url,
        subreddit: parsed.subreddit,
        sourceEngine: 'tavily',
        hitType: parsed.hitType,
        targetCommentId: parsed.targetCommentId,
        title: cleanSnippet(r.title, 280) || `r/${parsed.subreddit} thread`,
        snippet: cleanSnippet(r.content, 650),
        publishedAt:
          typeof r.published_date === 'string' && !Number.isNaN(Date.parse(r.published_date))
            ? new Date(r.published_date).toISOString()
            : null,
      });
    }
    return {
      ok: true,
      candidates,
      rawCount: rawResults.length,
      droppedCount,
      sampleDroppedUrls,
      usedQuery: params.query,
      httpStatus: res.status,
      responseKeys,
      callsMade: 1,
      notes: [],
    };
  } catch (err) {
    return {
      ok: false,
      callsMade: 1,
      error: err instanceof Error && err.name === 'AbortError'
        ? 'Tavily search timed out.'
        : 'Unable to reach Tavily API.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function runTavilyRedditSearch(params: {
  apiKey: string;
  query: string;
  timeRange: RedditTimeRange;
  maxResults?: number;
  allowFallbackProbes?: boolean;
}): Promise<RedditSearchRunResult> {
  const apiKey = params.apiKey.trim();
  if (!apiKey) return { ok: false, error: 'Tavily API key is missing.', callsMade: 0 };
  const baseQuery = formatQueryForProvider(params.query, 'tavily');
  const maxResults = params.maxResults ?? 10;
  const allowProbes = params.allowFallbackProbes !== false;
  const notes: string[] = [];
  let callsMade = 0;

  const first = await callTavilyOnce({
    apiKey,
    query: baseQuery,
    timeRange: params.timeRange,
    searchDepth: 'basic',
    useIncludeDomains: true,
    maxResults,
  });
  callsMade += first.callsMade ?? 1;
  if (!first.ok) return { ...first, callsMade, notes };
  notes.push(`basic+${params.timeRange}: HTTP ${first.httpStatus}, ${first.rawCount} raw, ${first.candidates.length} reddit`);
  if (first.candidates.length > 0) {
    return { ...first, callsMade, notes };
  }

  // Retry 1: Drop time_range when rawCount is 0 (Reddit threads frequently lack indexed dates).
  const noDate = await callTavilyOnce({
    apiKey,
    query: baseQuery,
    timeRange: undefined,
    searchDepth: 'basic',
    useIncludeDomains: true,
    maxResults,
  });
  callsMade += noDate.callsMade ?? 1;
  if (!noDate.ok) {
    notes.push(`basic(no-date) err: ${noDate.error}`);
    return { ...first, callsMade, notes };
  }
  notes.push(`basic(no-date): HTTP ${noDate.httpStatus}, ${noDate.rawCount} raw, ${noDate.candidates.length} reddit`);
  if (noDate.candidates.length > 0) {
    return { ...noDate, callsMade, notes };
  }

  if (!allowProbes) {
    return { ...noDate, callsMade, notes };
  }

  // Retry 2 (diagnostic probe on 1st query only): search_depth=advanced with include_domains.
  const adv = await callTavilyOnce({
    apiKey,
    query: baseQuery,
    timeRange: undefined,
    searchDepth: 'advanced',
    useIncludeDomains: true,
    maxResults,
  });
  callsMade += adv.callsMade ?? 1;
  if (adv.ok) {
    notes.push(`advanced(no-date): HTTP ${adv.httpStatus}, ${adv.rawCount} raw, ${adv.candidates.length} reddit`);
    if (adv.candidates.length > 0) {
      return { ...adv, callsMade, notes };
    }
  } else {
    notes.push(`advanced(no-date) err: ${adv.error}`);
  }

  // Retry 3 (diagnostic probe on 1st query only): drop include_domains to verify key & index reachability.
  const webProbe = await callTavilyOnce({
    apiKey,
    query: `${baseQuery} reddit`,
    timeRange: undefined,
    searchDepth: 'basic',
    useIncludeDomains: false,
    maxResults: 5,
  });
  callsMade += webProbe.callsMade ?? 1;
  if (webProbe.ok) {
    const hosts = summarizeHosts(webProbe.sampleDroppedUrls);
    notes.push(
      `web-probe(no-domain): HTTP ${webProbe.httpStatus}, ${webProbe.rawCount} raw, ${webProbe.candidates.length} reddit` +
        (hosts ? ` [hosts: ${hosts}]` : '')
    );
    if (webProbe.candidates.length > 0) {
      return { ...webProbe, callsMade, notes };
    }
    if (webProbe.rawCount === 0 && webProbe.responseKeys.length > 0) {
      notes.push(`keys: ${webProbe.responseKeys.join(',')}`);
    }
  } else {
    notes.push(`web-probe err: ${webProbe.error}`);
  }

  return { ...noDate, callsMade, notes };
}

async function callExaOnce(params: {
  apiKey: string;
  query: string;
  startPublishedDate?: string;
  useIncludeDomains?: boolean;
  includeContents?: boolean;
  maxResults: number;
}): Promise<RedditSearchRunResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 18_000);
  try {
    const useIncludeDomains = params.useIncludeDomains !== false;
    const includeContents = params.includeContents !== false;
    const payload: Record<string, unknown> = {
      query: params.query,
      type: 'auto',
      numResults: Math.max(1, Math.min(15, params.maxResults)),
    };
    if (useIncludeDomains) {
      payload.includeDomains = ['reddit.com'];
    }
    if (includeContents) {
      payload.contents = { highlights: true };
    }
    if (params.startPublishedDate) {
      payload.startPublishedDate = params.startPublishedDate;
    }
    const res = await fetch('https://api.exa.ai/search', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': params.apiKey,
      },
      body: JSON.stringify(payload),
    });
    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        callsMade: 1,
        error: `Exa rejected the API key (HTTP ${res.status}). Check your key in Campaign Settings.`,
      };
    }
    if (res.status === 429) {
      return { ok: false, callsMade: 1, error: 'Exa credit quota or rate limit reached (HTTP 429).' };
    }
    if (!res.ok) {
      const errBody = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
      return {
        ok: false,
        callsMade: 1,
        error: errBody?.error || errBody?.message || `Exa API returned HTTP ${res.status}.`,
      };
    }
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const responseKeys = Object.keys(json).slice(0, 8);
    if (!Array.isArray(json.results) && (typeof json.error === 'string' || typeof json.message === 'string')) {
      return {
        ok: false,
        callsMade: 1,
        error: `Exa HTTP ${res.status}: ${String(json.error || json.message)}`,
      };
    }
    const rawResults = Array.isArray(json.results)
      ? (json.results as Array<{
          title?: string;
          url?: string;
          publishedDate?: string;
          text?: string;
          highlights?: string[];
        }>)
      : [];
    const candidates: RawRedditSearchCandidate[] = [];
    const sampleDroppedUrls: string[] = [];
    let droppedCount = 0;
    for (const r of rawResults) {
      const parsed = sanitizeRedditThreadUrl(r.url);
      if (!parsed) {
        droppedCount += 1;
        if (typeof r.url === 'string' && sampleDroppedUrls.length < 3) {
          sampleDroppedUrls.push(r.url.slice(0, 120));
        }
        continue;
      }
      const highlightText = Array.isArray(r.highlights) ? r.highlights.join(' ... ') : '';
      candidates.push({
        canonicalPostId: parsed.canonicalPostId,
        url: parsed.url,
        subreddit: parsed.subreddit,
        sourceEngine: 'exa',
        hitType: parsed.hitType,
        targetCommentId: parsed.targetCommentId,
        title: cleanSnippet(r.title, 280) || `r/${parsed.subreddit} thread`,
        snippet: cleanSnippet(highlightText || r.text || '', 650),
        publishedAt:
          typeof r.publishedDate === 'string' && !Number.isNaN(Date.parse(r.publishedDate))
            ? new Date(r.publishedDate).toISOString()
            : null,
      });
    }
    return {
      ok: true,
      candidates,
      rawCount: rawResults.length,
      droppedCount,
      sampleDroppedUrls,
      usedQuery: params.query,
      httpStatus: res.status,
      responseKeys,
      callsMade: 1,
      notes: [],
    };
  } catch (err) {
    return {
      ok: false,
      callsMade: 1,
      error: err instanceof Error && err.name === 'AbortError'
        ? 'Exa search timed out.'
        : 'Unable to reach Exa API.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function runExaRedditSearch(params: {
  apiKey: string;
  query: string;
  timeRange: RedditTimeRange;
  maxResults?: number;
  allowFallbackProbes?: boolean;
}): Promise<RedditSearchRunResult> {
  const apiKey = params.apiKey.trim();
  if (!apiKey) return { ok: false, error: 'Exa API key is missing.', callsMade: 0 };
  const usedQuery = formatQueryForProvider(params.query, 'exa');
  const plainQuery = formatQueryForProvider(params.query, 'tavily');
  const maxResults = params.maxResults ?? 10;
  const allowProbes = params.allowFallbackProbes !== false;
  const notes: string[] = [];
  let callsMade = 0;

  const first = await callExaOnce({
    apiKey,
    query: usedQuery,
    startPublishedDate: computeStartIsoDateForRange(params.timeRange),
    useIncludeDomains: true,
    includeContents: true,
    maxResults,
  });
  callsMade += first.callsMade ?? 1;
  if (!first.ok) return { ...first, callsMade, notes };
  notes.push(`auto+${params.timeRange}: HTTP ${first.httpStatus}, ${first.rawCount} raw, ${first.candidates.length} reddit`);
  if (first.candidates.length > 0) {
    return { ...first, callsMade, notes };
  }

  // Retry 1: Drop startPublishedDate (Exa often misses Reddit threads with unparsed dates).
  const noDate = await callExaOnce({
    apiKey,
    query: usedQuery,
    startPublishedDate: undefined,
    useIncludeDomains: true,
    includeContents: true,
    maxResults,
  });
  callsMade += noDate.callsMade ?? 1;
  if (!noDate.ok) {
    notes.push(`auto(no-date) err: ${noDate.error}`);
    return { ...first, callsMade, notes };
  }
  notes.push(`auto(no-date): HTTP ${noDate.httpStatus}, ${noDate.rawCount} raw, ${noDate.candidates.length} reddit`);
  if (noDate.candidates.length > 0) {
    return { ...noDate, callsMade, notes };
  }

  if (!allowProbes) {
    return { ...noDate, callsMade, notes };
  }

  // Retry 2 (diagnostic probe on 1st query only): drop includeDomains & contents to check index reachability.
  const webProbe = await callExaOnce({
    apiKey,
    query: `${plainQuery} reddit.com`,
    startPublishedDate: undefined,
    useIncludeDomains: false,
    includeContents: false,
    maxResults: 8,
  });
  callsMade += webProbe.callsMade ?? 1;
  if (webProbe.ok) {
    const hosts = summarizeHosts(webProbe.sampleDroppedUrls);
    notes.push(
      `web-probe(no-domain): HTTP ${webProbe.httpStatus}, ${webProbe.rawCount} raw, ${webProbe.candidates.length} reddit` +
        (hosts ? ` [hosts: ${hosts}]` : '')
    );
    if (webProbe.candidates.length > 0) {
      return { ...webProbe, callsMade, notes };
    }
    if (webProbe.rawCount === 0 && webProbe.responseKeys.length > 0) {
      notes.push(`keys: ${webProbe.responseKeys.join(',')}`);
    }
  } else {
    notes.push(`web-probe err: ${webProbe.error}`);
  }

  return { ...noDate, callsMade, notes };
}

export async function testRedditSearchApiKey(
  provider: RedditSearchProvider,
  apiKey: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const result =
    provider === 'tavily'
      ? await runTavilyRedditSearch({
          apiKey,
          query: 'best productivity tool',
          timeRange: 'month',
          maxResults: 1,
        })
      : await runExaRedditSearch({
          apiKey,
          query: 'best productivity tool',
          timeRange: 'month',
          maxResults: 1,
        });
  if (!result.ok) return result;
  return { ok: true };
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    const parsed = JSON.parse(candidate);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        const parsed = JSON.parse(candidate.slice(start, end + 1));
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
          ? (parsed as Record<string, unknown>)
          : null;
      } catch {
        return null;
      }
    }
    return null;
  }
}

export interface MetaScoreResult {
  id: string;
  metaScore: number;
  metaVerdict: 'keep' | 'skip';
  metaReason: string;
  intentTags: string[];
}

export async function scoreRedditMetadataWithAi(params: {
  apiKey?: string;
  provider?: AiProviderId;
  baseUrl?: string;
  model?: string;
  campaign: {
    name: string;
    productSummary: string;
    targetAudience: string;
    keywords: string[];
    competitors: string[];
    minMetaScore: number;
  };
  items: Array<{
    id: string;
    subreddit: string;
    title: string;
    snippet: string;
    url: string;
    publishedAt: string | null;
  }>;
}): Promise<{ ok: true; scores: MetaScoreResult[]; model: string } | { ok: false; status: number; error: string }> {
  if (params.items.length === 0) {
    return { ok: true, scores: [], model: params.model || 'none' };
  }
  const capped = params.items.slice(0, 20);
  const system = [
    'You are a strict Reddit buyer-intent triage assistant.',
    'Evaluate search-engine metadata ONLY (do not assume unseen body text).',
    'Score each Reddit item from 0 to 100 on real buying/problem intent relevant to the product:',
    '- 80-100: Active recommendation ask, competitor switch, or urgent workflow pain directly solved by the product.',
    '- 60-79: Relevant problem/discussion where a helpful peer comment adds genuine value.',
    '- 30-59: Broad industry chatter, tangentially related, or mild curiosity.',
    '- 0-29: Memes, news articles, self-promo spam, hiring, unrelated meaning, or completely off-topic.',
    'Return strict JSON: {"items":[{"id":"...","score":0,"verdict":"keep","reason":"<=18 words","tags":["recommendation_ask"]}]}',
    'Allowed tags: recommendation_ask, competitor_switch, pain_point, comparison, feedback_request, discussion, noise, off_topic.',
  ].join('\n');

  const user = JSON.stringify({
    product: {
      name: params.campaign.name,
      summary: params.campaign.productSummary,
      audience: params.campaign.targetAudience,
      keywords: params.campaign.keywords,
      competitors: params.campaign.competitors,
      minKeepScore: params.campaign.minMetaScore,
    },
    candidates: capped.map((item) => ({
      id: item.id,
      subreddit: `r/${item.subreddit}`,
      title: item.title,
      snippet: item.snippet,
      publishedAt: item.publishedAt,
      url: item.url,
    })),
  });

  const completed = await completeWithConfiguredAi({
    apiKey: params.apiKey,
    provider: params.provider,
    baseUrl: params.baseUrl,
    model: params.model,
    system,
    user,
    temperature: 0.2,
    maxTokens: 2048,
    jsonMode: true,
  });
  if (!completed.ok) return completed;

  const obj = extractJsonObject(completed.text);
  const rawList = Array.isArray(obj?.items) ? obj.items : [];
  const validIds = new Set(capped.map((i) => i.id));
  const scores: MetaScoreResult[] = [];
  for (const row of rawList) {
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    const id = typeof r.id === 'string' ? r.id : '';
    if (!validIds.has(id)) continue;
    const numScore = Math.max(0, Math.min(100, Math.round(Number(r.score ?? 0) || 0)));
    const verdict: 'keep' | 'skip' =
      r.verdict === 'skip' || numScore < params.campaign.minMetaScore ? 'skip' : 'keep';
    const reason = cleanSnippet(r.reason, 220);
    const intentTags = Array.isArray(r.tags)
      ? r.tags
          .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
          .map((t) => t.trim().slice(0, 32))
          .slice(0, 4)
      : [];
    scores.push({ id, metaScore: numScore, metaVerdict: verdict, metaReason: reason, intentTags });
  }
  return { ok: true, scores, model: completed.model };
}

export interface DeepAnalysisResult {
  deepScore: number;
  deepVerdict: 'keep' | 'skip';
  deepSummary: string;
  promoWarning: string;
  recommendedAngle: string;
  painSummaryForAuthor: string;
  commentHighlights: Array<{
    commentId: string;
    intentScore: number;
    intentReason: string;
    isHighlighted: boolean;
  }>;
}

export async function analyzeRedditThreadWithAi(params: {
  apiKey?: string;
  provider?: AiProviderId;
  baseUrl?: string;
  model?: string;
  campaign: {
    name: string;
    productSummary: string;
    targetAudience: string;
    competitors: string[];
  };
  thread: {
    subreddit: string;
    promoPolicy: RedditPromoPolicy;
    title: string;
    body: string;
    authorHandle: string;
    subredditRules: string;
    isLocked: boolean;
    isArchived: boolean;
  };
  comments: Array<{
    commentId: string;
    authorHandle: string;
    body: string;
    score: number | null;
  }>;
}): Promise<{ ok: true; analysis: DeepAnalysisResult; model: string } | { ok: false; status: number; error: string }> {
  const system = [
    'You are an honest Reddit community strategist analyzing a FULL thread and its comments.',
    'Judge whether a genuinely helpful human reply mentioning our product (or simply helping without pitching) fits this thread.',
    'Inspect the subreddit rules text closely for bans on self-promotion, links, or AI-generated comments.',
    'Identify specific comments where the commenter expresses pain, asks for alternatives, or shows buyer intent.',
    'Return strict JSON:',
    '{"deepScore":0,"verdict":"keep","summary":"<=40 words","promoWarning":"<=25 words","recommendedAngle":"<=35 words","painSummaryForAuthor":"<=25 words","commentHighlights":[{"commentId":"...","intentScore":0,"reason":"<=18 words","highlighted":true}]}',
  ].join('\n');

  const user = JSON.stringify({
    product: params.campaign,
    thread: {
      subreddit: `r/${params.thread.subreddit}`,
      configuredPromoPolicy: params.thread.promoPolicy,
      title: params.thread.title,
      author: params.thread.authorHandle,
      locked: params.thread.isLocked,
      archived: params.thread.isArchived,
      rulesSnippet: params.thread.subredditRules.slice(0, 1200),
      body: params.thread.body.slice(0, 4500),
    },
    comments: params.comments.slice(0, 30).map((c) => ({
      commentId: c.commentId,
      author: c.authorHandle,
      score: c.score,
      body: c.body.slice(0, 600),
    })),
  });

  const completed = await completeWithConfiguredAi({
    apiKey: params.apiKey,
    provider: params.provider,
    baseUrl: params.baseUrl,
    model: params.model,
    system,
    user,
    temperature: 0.2,
    maxTokens: 2048,
    jsonMode: true,
  });
  if (!completed.ok) return completed;

  const obj = extractJsonObject(completed.text);
  const deepScore = Math.max(0, Math.min(100, Math.round(Number(obj?.deepScore ?? 0) || 0)));
  const deepVerdict: 'keep' | 'skip' =
    params.thread.isLocked || params.thread.isArchived || obj?.verdict === 'skip' || deepScore < 45
      ? 'skip'
      : 'keep';

  const validCommentIds = new Set(params.comments.map((c) => c.commentId));
  const rawHighlights = Array.isArray(obj?.commentHighlights) ? obj.commentHighlights : [];
  const commentHighlights: DeepAnalysisResult['commentHighlights'] = [];
  for (const row of rawHighlights) {
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    const commentId = typeof r.commentId === 'string' ? r.commentId : '';
    if (!validCommentIds.has(commentId)) continue;
    const intentScore = Math.max(0, Math.min(100, Math.round(Number(r.intentScore ?? 0) || 0)));
    commentHighlights.push({
      commentId,
      intentScore,
      intentReason: cleanSnippet(r.reason, 220),
      isHighlighted: Boolean(r.highlighted ?? intentScore >= 70),
    });
  }

  return {
    ok: true,
    model: completed.model,
    analysis: {
      deepScore,
      deepVerdict,
      deepSummary: cleanSnippet(obj?.summary, 420),
      promoWarning: cleanSnippet(obj?.promoWarning, 260),
      recommendedAngle: cleanSnippet(obj?.recommendedAngle, 360),
      painSummaryForAuthor: cleanSnippet(obj?.painSummaryForAuthor, 260),
      commentHighlights,
    },
  };
}

export async function draftRedditReplyWithAi(params: {
  apiKey?: string;
  provider?: AiProviderId;
  baseUrl?: string;
  model?: string;
  surface: RedditReplySurface;
  tone: RedditReplyTone;
  language: 'en' | 'zh';
  campaign: {
    name: string;
    productSummary: string;
    productUrl: string;
  };
  context: {
    subreddit: string;
    promoPolicy: RedditPromoPolicy;
    promoWarning: string;
    recommendedAngle: string;
    threadTitle: string;
    threadBody: string;
    targetCommentBody?: string;
    targetAuthor?: string;
  };
}): Promise<{ ok: true; draft: string; model: string } | { ok: false; status: number; error: string }> {
  const toneGuide: Record<RedditReplyTone, string> = {
    helpful_peer:
      'Sound like a thoughtful, experienced Redditor. Give practical value first. Only mention the product casually at the end if truly relevant, and avoid raw promo links if the subreddit is strict.',
    transparent_founder:
      'Be openly transparent ("I actually built X because of this exact headache..."). Keep it humble, concise, specific to their problem, and zero corporate marketing buzzwords.',
    technical_answer:
      'Lead with a clear, concrete technical breakdown or steps. Keep paragraphs short and grounded. Mention the tool briefly as one option among others.',
  };

  const system = [
    params.surface === 'dm'
      ? 'Write a brief, respectful, non-spammy Reddit DM draft replying to someone who publicly mentioned a specific problem.'
      : 'Write a concise, authentic Reddit comment draft (under 140 words unless technical detail truly helps).',
    toneGuide[params.tone],
    'Never use sales hype, emojis, hashtags, bullet walls, or AI clichés ("game-changer", "delve", "unleash", "elevate").',
    params.context.promoPolicy === 'strict'
      ? 'CRITICAL: This subreddit is STRICT on self-promotion. Do NOT drop a raw URL; focus purely on helpful advice or subtle transparent context.'
      : '',
    `Respond in ${params.language === 'zh' ? 'Simplified Chinese' : 'natural English'}.`,
    'Return strict JSON: {"draft":"..."}',
  ]
    .filter(Boolean)
    .join('\n');

  const user = JSON.stringify({
    product: params.campaign,
    subreddit: `r/${params.context.subreddit}`,
    promoPolicy: params.context.promoPolicy,
    promoWarning: params.context.promoWarning,
    recommendedAngle: params.context.recommendedAngle,
    threadTitle: params.context.threadTitle,
    threadBody: params.context.threadBody.slice(0, 3200),
    replyingToComment: params.context.targetCommentBody
      ? {
          author: params.context.targetAuthor || '',
          body: params.context.targetCommentBody.slice(0, 1200),
        }
      : null,
  });

  const completed = await completeWithConfiguredAi({
    apiKey: params.apiKey,
    provider: params.provider,
    baseUrl: params.baseUrl,
    model: params.model,
    system,
    user,
    temperature: 0.45,
    maxTokens: 1024,
    jsonMode: true,
  });
  if (!completed.ok) return completed;

  const obj = extractJsonObject(completed.text);
  const draft = typeof obj?.draft === 'string' && obj.draft.trim()
    ? obj.draft.trim()
    : completed.text.trim();
  return { ok: true, draft: draft.slice(0, 4000), model: completed.model };
}

export function validateCampaignInput(raw: unknown):
  | {
      ok: true;
      data: {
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
      };
    }
  | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Campaign payload must be an object.' };
  }
  const input = raw as Record<string, unknown>;
  const name = cleanSnippet(input.name, 80);
  if (!name) return { ok: false, error: 'Campaign name is required.' };

  const projectId = input.projectId ? sanitizeRedditId(input.projectId) : null;
  const productSummary = cleanSnippet(input.productSummary, 600);
  const productUrl = input.productUrl ? sanitizeSafeHttpUrl(input.productUrl) || '' : '';
  const targetAudience = cleanSnippet(input.targetAudience, 300);

  const parseStringList = (val: unknown, maxItems: number, maxLen: number): string[] => {
    const arr = Array.isArray(val)
      ? val
      : typeof val === 'string'
        ? val.split(/[\n,;]+/)
        : [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const entry of arr) {
      if (typeof entry !== 'string') continue;
      const cleaned = entry.trim().slice(0, maxLen);
      const key = cleaned.toLowerCase();
      if (!cleaned || seen.has(key)) continue;
      seen.add(key);
      out.push(cleaned);
      if (out.length >= maxItems) break;
    }
    return out;
  };

  const keywords = parseStringList(input.keywords, 12, 60);
  const competitors = parseStringList(input.competitors, 8, 60);

  const rawSubs = Array.isArray(input.subreddits) ? input.subreddits : [];
  const subSeen = new Set<string>();
  const subreddits: RedditSubredditConfig[] = [];
  for (const s of rawSubs) {
    let subName = '';
    let promoPolicy: RedditPromoPolicy = 'moderate';
    if (typeof s === 'string') {
      subName = normalizeSubredditName(s);
    } else if (s && typeof s === 'object') {
      const obj = s as Record<string, unknown>;
      subName = normalizeSubredditName(obj.name);
      if (
        obj.promoPolicy === 'promo_friendly' ||
        obj.promoPolicy === 'moderate' ||
        obj.promoPolicy === 'strict' ||
        obj.promoPolicy === 'unknown'
      ) {
        promoPolicy = obj.promoPolicy;
      }
    }
    const key = subName.toLowerCase();
    if (!subName || subSeen.has(key)) continue;
    subSeen.add(key);
    subreddits.push({ name: subName, promoPolicy });
    if (subreddits.length >= 16) break;
  }

  const timeRange: RedditTimeRange =
    input.timeRange === 'day' ||
    input.timeRange === 'week' ||
    input.timeRange === 'month' ||
    input.timeRange === 'year'
      ? input.timeRange
      : 'month';

  const rawMin = Number(input.minMetaScore ?? 60);
  const minMetaScore = Number.isFinite(rawMin) ? Math.max(0, Math.min(100, Math.round(rawMin))) : 60;

  return {
    ok: true,
    data: {
      name,
      projectId,
      productSummary,
      productUrl,
      targetAudience,
      keywords,
      competitors,
      subreddits,
      timeRange,
      minMetaScore,
    },
  };
}

export function validateThreadSnapshotInput(raw: unknown):
  | {
      ok: true;
      data: {
        title?: string;
        body: string;
        authorHandle: string;
        subredditRules: string;
        upvotes: number | null;
        commentCount: number | null;
        isLocked: boolean;
        isArchived: boolean;
        comments: Array<{
          commentId: string;
          authorHandle: string;
          body: string;
          score: number | null;
          permalink: string;
        }>;
      };
    }
  | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Snapshot payload must be an object.' };
  }
  const input = raw as Record<string, unknown>;
  const body = typeof input.body === 'string' ? input.body.trim().slice(0, 20000) : '';
  const title = typeof input.title === 'string' ? cleanSnippet(input.title, 300) : undefined;
  const authorHandle = normalizeRedditHandle(input.authorHandle ?? input.author);
  const subredditRules = typeof input.subredditRules === 'string'
    ? input.subredditRules.trim().slice(0, 4000)
    : '';
  const upvotes = Number.isFinite(Number(input.upvotes)) ? Math.round(Number(input.upvotes)) : null;
  const commentCount = Number.isFinite(Number(input.commentCount))
    ? Math.round(Number(input.commentCount))
    : null;
  const isLocked = Boolean(input.isLocked);
  const isArchived = Boolean(input.isArchived);

  const rawComments = Array.isArray(input.comments) ? input.comments : [];
  const comments: Array<{
    commentId: string;
    authorHandle: string;
    body: string;
    score: number | null;
    permalink: string;
  }> = [];
  const seen = new Set<string>();
  for (let i = 0; i < rawComments.length && comments.length < 40; i += 1) {
    const c = rawComments[i];
    if (!c || typeof c !== 'object') continue;
    const obj = c as Record<string, unknown>;
    const cBody = typeof obj.body === 'string' ? obj.body.trim().slice(0, 2500) : '';
    if (!cBody) continue;
    const rawId = typeof obj.commentId === 'string' ? obj.commentId.replace(/^t1_/i, '').trim() : '';
    const commentId = /^[A-Za-z0-9_-]{3,40}$/.test(rawId) ? rawId.toLowerCase() : `c_${i + 1}`;
    if (seen.has(commentId)) continue;
    seen.add(commentId);
    const parsedLink = sanitizeRedditThreadUrl(obj.permalink);
    comments.push({
      commentId,
      authorHandle: normalizeRedditHandle(obj.authorHandle ?? obj.author),
      body: cBody,
      score: Number.isFinite(Number(obj.score)) ? Math.round(Number(obj.score)) : null,
      permalink: parsedLink ? parsedLink.url : '',
    });
  }

  return {
    ok: true,
    data: {
      title,
      body,
      authorHandle,
      subredditRules,
      upvotes,
      commentCount,
      isLocked,
      isArchived,
      comments,
    },
  };
}
