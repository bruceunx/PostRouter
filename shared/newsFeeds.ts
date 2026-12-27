export type FeedProvider = 'wsj' | 'bloomberg' | 'hacker_news' | 'google_trends' | 'github_trending';

export interface FeedSubscriptionConfig {
  id: string;
  provider: FeedProvider;
  section: string;
  label: string;
  query?: string;
  minPoints?: number;
  enabled: boolean;
  lastFetchedAt?: string | null;
  lastError?: string | null;
}

export interface FeedArticleItem {
  id: string;
  externalKey: string;
  subscriptionId: string;
  subscriptionLabel: string;
  provider: FeedProvider;
  title: string;
  summary: string;
  url: string;
  discussionUrl?: string;
  author: string;
  sourceName: string;
  thumbnailUrl?: string;
  publishedAt: string;
  fetchedAt: string;
  points?: number;
  commentsCount?: number;
}

export interface FeedSectionPreset {
  provider: FeedProvider;
  section: string;
  labelEn: string;
  labelZh: string;
  url?: string;
  supportsQuery?: boolean;
  /** Kept for backwards compatibility with older saved subscriptions; hidden from add-feed menu. */
  legacy?: boolean;
}

export const FEED_PROVIDER_META: Record<
  FeedProvider,
  {
    nameEn: string;
    nameZh: string;
    shortName: string;
    paywallNoteEn?: string;
    paywallNoteZh?: string;
  }
> = {
  wsj: {
    nameEn: 'Wall Street Journal',
    nameZh: '华尔街日报 (WSJ)',
    shortName: 'WSJ',
    paywallNoteEn: 'Headlines & summaries via official RSS; full text requires WSJ subscription.',
    paywallNoteZh: '通过官方 RSS 获取标题与摘要，阅读全文需 WSJ 订阅。',
  },
  bloomberg: {
    nameEn: 'Bloomberg',
    nameZh: '彭博社 (Bloomberg)',
    shortName: 'Bloomberg',
    paywallNoteEn: 'Headlines & summaries via official RSS; full text requires Bloomberg subscription.',
    paywallNoteZh: '通过官方 RSS 获取标题与摘要，阅读全文需 Bloomberg 订阅。',
  },
  hacker_news: {
    nameEn: 'Hacker News',
    nameZh: 'Hacker News',
    shortName: 'HN',
  },
  google_trends: {
    nameEn: 'Google Trends',
    nameZh: 'Google 热搜趋势',
    shortName: 'Trends',
  },
  github_trending: {
    nameEn: 'GitHub Trending',
    nameZh: 'GitHub 热门仓库',
    shortName: 'GitHub',
  },
};

export const FEED_SECTION_PRESETS: FeedSectionPreset[] = [
  // WSJ (official Dow Jones RSS — focused on Tech & Financial)
  {
    provider: 'wsj',
    section: 'markets',
    labelEn: 'Markets',
    labelZh: '市场与金融',
    url: 'https://feeds.content.dowjones.io/public/rss/RSSMarketsMain',
  },
  {
    provider: 'wsj',
    section: 'technology',
    labelEn: 'Technology',
    labelZh: '科技',
    url: 'https://feeds.content.dowjones.io/public/rss/RSSWSJD',
  },
  {
    provider: 'wsj',
    section: 'business',
    labelEn: 'Business & Finance',
    labelZh: '商业与财经',
    url: 'https://feeds.content.dowjones.io/public/rss/WSJcomUSBusiness',
  },
  {
    provider: 'wsj',
    section: 'economy',
    labelEn: 'Economy',
    labelZh: '宏观经济',
    url: 'https://feeds.content.dowjones.io/public/rss/socialeconomyfeed',
  },
  {
    provider: 'wsj',
    section: 'personal_finance',
    labelEn: 'Personal Finance',
    labelZh: '个人理财',
    url: 'https://feeds.content.dowjones.io/public/rss/RSSPersonalFinance',
  },
  {
    provider: 'wsj',
    section: 'world',
    labelEn: 'World News',
    labelZh: '全球新闻',
    url: 'https://feeds.content.dowjones.io/public/rss/RSSWorldNews',
    legacy: true,
  },
  {
    provider: 'wsj',
    section: 'us',
    labelEn: 'U.S. News',
    labelZh: '美国新闻',
    url: 'https://feeds.content.dowjones.io/public/rss/RSSUSnews',
    legacy: true,
  },
  {
    provider: 'wsj',
    section: 'politics',
    labelEn: 'Politics',
    labelZh: '政治',
    url: 'https://feeds.content.dowjones.io/public/rss/socialpoliticsfeed',
    legacy: true,
  },

  // Bloomberg (official RSS — focused on Tech & Financial)
  {
    provider: 'bloomberg',
    section: 'markets',
    labelEn: 'Markets',
    labelZh: '市场与金融',
    url: 'https://www.bloomberg.com/feeds/markets/news.rss',
  },
  {
    provider: 'bloomberg',
    section: 'technology',
    labelEn: 'Technology',
    labelZh: '科技',
    url: 'https://www.bloomberg.com/feeds/technology/news.rss',
  },
  {
    provider: 'bloomberg',
    section: 'economics',
    labelEn: 'Economics',
    labelZh: '宏观经济',
    url: 'https://www.bloomberg.com/feeds/economics/news.rss',
  },
  {
    provider: 'bloomberg',
    section: 'industries',
    labelEn: 'Industries',
    labelZh: '行业',
    url: 'https://www.bloomberg.com/feeds/industries/news.rss',
  },
  {
    provider: 'bloomberg',
    section: 'crypto',
    labelEn: 'Crypto',
    labelZh: '加密货币',
    url: 'https://www.bloomberg.com/feeds/crypto/news.rss',
  },
  {
    provider: 'bloomberg',
    section: 'politics',
    labelEn: 'Politics',
    labelZh: '政治',
    url: 'https://www.bloomberg.com/feeds/politics/news.rss',
    legacy: true,
  },

  // Hacker News (Algolia API)
  {
    provider: 'hacker_news',
    section: 'front_page',
    labelEn: 'Front Page',
    labelZh: '首页热榜',
  },
  {
    provider: 'hacker_news',
    section: 'show_hn',
    labelEn: 'Show HN',
    labelZh: 'Show HN',
  },
  {
    provider: 'hacker_news',
    section: 'latest',
    labelEn: 'Latest Stories',
    labelZh: '最新帖子',
  },
  {
    provider: 'hacker_news',
    section: 'search',
    labelEn: 'Keyword Search',
    labelZh: '关键词订阅',
    supportsQuery: true,
  },

  // Google Trends (official daily trending RSS)
  {
    provider: 'google_trends',
    section: 'us',
    labelEn: 'United States',
    labelZh: '美国 (US)',
    url: 'https://trends.google.com/trending/rss?geo=US',
  },
  {
    provider: 'google_trends',
    section: 'gb',
    labelEn: 'United Kingdom',
    labelZh: '英国 (UK)',
    url: 'https://trends.google.com/trending/rss?geo=GB',
  },
  {
    provider: 'google_trends',
    section: 'jp',
    labelEn: 'Japan',
    labelZh: '日本 (JP)',
    url: 'https://trends.google.com/trending/rss?geo=JP',
  },
  {
    provider: 'google_trends',
    section: 'tw',
    labelEn: 'Taiwan',
    labelZh: '台湾 (TW)',
    url: 'https://trends.google.com/trending/rss?geo=TW',
  },
  {
    provider: 'google_trends',
    section: 'hk',
    labelEn: 'Hong Kong',
    labelZh: '香港 (HK)',
    url: 'https://trends.google.com/trending/rss?geo=HK',
  },
  {
    provider: 'google_trends',
    section: 'sg',
    labelEn: 'Singapore',
    labelZh: '新加坡 (SG)',
    url: 'https://trends.google.com/trending/rss?geo=SG',
  },
  {
    provider: 'google_trends',
    section: 'ca',
    labelEn: 'Canada',
    labelZh: '加拿大 (CA)',
    url: 'https://trends.google.com/trending/rss?geo=CA',
  },
  {
    provider: 'google_trends',
    section: 'de',
    labelEn: 'Germany',
    labelZh: '德国 (DE)',
    url: 'https://trends.google.com/trending/rss?geo=DE',
  },
  {
    provider: 'google_trends',
    section: 'fr',
    labelEn: 'France',
    labelZh: '法国 (FR)',
    url: 'https://trends.google.com/trending/rss?geo=FR',
  },
  {
    provider: 'google_trends',
    section: 'au',
    labelEn: 'Australia',
    labelZh: '澳大利亚 (AU)',
    url: 'https://trends.google.com/trending/rss?geo=AU',
  },

  // GitHub Trending (official trending HTML pages)
  {
    provider: 'github_trending',
    section: 'daily',
    labelEn: 'All Languages · Today',
    labelZh: '全部语言 · 今日',
    url: 'https://github.com/trending?since=daily',
  },
  {
    provider: 'github_trending',
    section: 'weekly',
    labelEn: 'All Languages · This Week',
    labelZh: '全部语言 · 本周',
    url: 'https://github.com/trending?since=weekly',
  },
  {
    provider: 'github_trending',
    section: 'monthly',
    labelEn: 'All Languages · This Month',
    labelZh: '全部语言 · 本月',
    url: 'https://github.com/trending?since=monthly',
  },
  {
    provider: 'github_trending',
    section: 'typescript',
    labelEn: 'TypeScript · Today',
    labelZh: 'TypeScript · 今日',
    url: 'https://github.com/trending/typescript?since=daily',
  },
  {
    provider: 'github_trending',
    section: 'python',
    labelEn: 'Python · Today',
    labelZh: 'Python · 今日',
    url: 'https://github.com/trending/python?since=daily',
  },
  {
    provider: 'github_trending',
    section: 'rust',
    labelEn: 'Rust · Today',
    labelZh: 'Rust · 今日',
    url: 'https://github.com/trending/rust?since=daily',
  },
  {
    provider: 'github_trending',
    section: 'go',
    labelEn: 'Go · Today',
    labelZh: 'Go · 今日',
    url: 'https://github.com/trending/go?since=daily',
  },
  {
    provider: 'github_trending',
    section: 'javascript',
    labelEn: 'JavaScript · Today',
    labelZh: 'JavaScript · 今日',
    url: 'https://github.com/trending/javascript?since=daily',
  },
];

export const DEFAULT_FEED_SUBSCRIPTIONS: FeedSubscriptionConfig[] = [
  {
    id: 'sub_wsj_markets',
    provider: 'wsj',
    section: 'markets',
    label: 'WSJ · Markets',
    enabled: true,
    lastFetchedAt: null,
    lastError: null,
  },
  {
    id: 'sub_wsj_tech',
    provider: 'wsj',
    section: 'technology',
    label: 'WSJ · Technology',
    enabled: true,
    lastFetchedAt: null,
    lastError: null,
  },
  {
    id: 'sub_wsj_business',
    provider: 'wsj',
    section: 'business',
    label: 'WSJ · Business & Finance',
    enabled: true,
    lastFetchedAt: null,
    lastError: null,
  },
  {
    id: 'sub_bbg_markets',
    provider: 'bloomberg',
    section: 'markets',
    label: 'Bloomberg · Markets',
    enabled: true,
    lastFetchedAt: null,
    lastError: null,
  },
  {
    id: 'sub_bbg_tech',
    provider: 'bloomberg',
    section: 'technology',
    label: 'Bloomberg · Technology',
    enabled: true,
    lastFetchedAt: null,
    lastError: null,
  },
  {
    id: 'sub_bbg_economics',
    provider: 'bloomberg',
    section: 'economics',
    label: 'Bloomberg · Economics',
    enabled: true,
    lastFetchedAt: null,
    lastError: null,
  },
  {
    id: 'sub_hn_front',
    provider: 'hacker_news',
    section: 'front_page',
    label: 'Hacker News · Front Page',
    enabled: true,
    lastFetchedAt: null,
    lastError: null,
  },
  {
    id: 'sub_gtrends_us',
    provider: 'google_trends',
    section: 'us',
    label: 'Trends · United States',
    enabled: true,
    lastFetchedAt: null,
    lastError: null,
  },
  {
    id: 'sub_gh_daily',
    provider: 'github_trending',
    section: 'daily',
    label: 'GitHub · Daily Trending',
    enabled: true,
    lastFetchedAt: null,
    lastError: null,
  },
];

const VALID_PROVIDERS = new Set<FeedProvider>([
  'wsj',
  'bloomberg',
  'hacker_news',
  'google_trends',
  'github_trending',
]);

const ALLOWED_FEED_HOSTS = new Set<string>([
  'feeds.content.dowjones.io',
  'feeds.bloomberg.com',
  'www.bloomberg.com',
  'hn.algolia.com',
  'trends.google.com',
  'github.com',
]);

const MAX_FEED_BYTES = 1_500_000;
const MAX_ITEMS_PER_FEED = 20;
const MAX_SUBSCRIPTIONS_PER_FETCH = 12;
const FETCH_TIMEOUT_MS = 10_000;
const BLOOMBERG_THUMB_TIMEOUT_MS = 4_500;
const BLOOMBERG_THUMB_MAX_PER_SYNC = 12;
const BLOOMBERG_THUMB_BATCH_SIZE = 4;
const BLOOMBERG_THUMB_CACHE_MAX = 200;
const BLOOMBERG_THUMB_HIT_TTL_MS = 24 * 60 * 60 * 1000;
const BLOOMBERG_THUMB_MISS_TTL_MS = 15 * 60 * 1000;
const MICROLINK_COOLDOWN_MS = 30 * 60 * 1000;

const ALLOWED_BLOOMBERG_IMAGE_HOSTS = new Set<string>([
  'assets.bwbx.io',
  'www.bloomberg.com',
  'bloomberg.com',
]);

const bloombergThumbCache = new Map<string, { url: string | null; expiresAt: number }>();
let microlinkCooldownUntil = 0;

export function isValidFeedProvider(val: unknown): val is FeedProvider {
  return typeof val === 'string' && VALID_PROVIDERS.has(val as FeedProvider);
}

export function isAllowedFeedFetchUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    return ALLOWED_FEED_HOSTS.has(host);
  } catch {
    return false;
  }
}

function sanitizeArticleUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1000) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (parsed.username || parsed.password) return null;
    return parsed.toString().slice(0, 1000);
  } catch {
    return null;
  }
}

function sanitizeImageUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1000) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return undefined;
    if (parsed.username || parsed.password) return undefined;
    return parsed.toString().slice(0, 1000);
  } catch {
    return undefined;
  }
}

export function validateFeedFetchRequest(raw: unknown):
  | { ok: true; subscriptions: FeedSubscriptionConfig[] }
  | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Invalid JSON request body.' };
  }
  const list = (raw as { subscriptions?: unknown }).subscriptions;
  if (!Array.isArray(list) || list.length === 0) {
    return { ok: false, error: 'Provide at least one feed subscription to fetch.' };
  }
  if (list.length > MAX_SUBSCRIPTIONS_PER_FETCH) {
    return { ok: false, error: `Maximum ${MAX_SUBSCRIPTIONS_PER_FETCH} feeds can be synced at once.` };
  }

  const out: FeedSubscriptionConfig[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (!isValidFeedProvider(obj.provider)) {
      return { ok: false, error: 'Unsupported feed provider.' };
    }
    const provider = obj.provider;
    const section = typeof obj.section === 'string' ? obj.section.trim() : '';
    const preset = FEED_SECTION_PRESETS.find((p) => p.provider === provider && p.section === section);
    if (!preset) {
      return { ok: false, error: `Unsupported section "${section}" for ${provider}.` };
    }
    const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim().slice(0, 80) : `sub_${provider}_${section}`;
    const label =
      typeof obj.label === 'string' && obj.label.trim()
        ? obj.label.trim().slice(0, 120)
        : `${FEED_PROVIDER_META[provider].shortName} · ${preset.labelEn}`;
    const query =
      typeof obj.query === 'string'
        ? obj.query.replace(/[\r\n\u0000-\u001f]+/g, ' ').trim().slice(0, 120)
        : undefined;
    if (section === 'search' && !query) {
      return { ok: false, error: `Search keyword is required for "${label}".` };
    }
    const rawMinPoints = typeof obj.minPoints === 'number' && Number.isFinite(obj.minPoints)
      ? Math.max(0, Math.min(5000, Math.round(obj.minPoints)))
      : undefined;

    out.push({
      id,
      provider,
      section,
      label,
      query,
      minPoints: rawMinPoints,
      enabled: true,
    });
  }

  if (out.length === 0) {
    return { ok: false, error: 'No valid feed subscriptions provided.' };
  }
  return { ok: true, subscriptions: out };
}

export function buildFeedRequestUrl(sub: FeedSubscriptionConfig): string | null {
  if (
    sub.provider === 'wsj' ||
    sub.provider === 'bloomberg' ||
    sub.provider === 'google_trends' ||
    sub.provider === 'github_trending'
  ) {
    const preset = FEED_SECTION_PRESETS.find(
      (p) => p.provider === sub.provider && p.section === sub.section
    );
    return preset?.url && isAllowedFeedFetchUrl(preset.url) ? preset.url : null;
  }

  if (sub.provider === 'hacker_news') {
    const params = new URLSearchParams({ hitsPerPage: String(MAX_ITEMS_PER_FEED) });
    if (sub.section === 'front_page') {
      params.set('tags', 'front_page');
      if (sub.minPoints && sub.minPoints > 0) {
        params.set('numericFilters', `points>=${sub.minPoints}`);
      }
      return `https://hn.algolia.com/api/v1/search?${params.toString()}`;
    }
    if (sub.section === 'show_hn') {
      params.set('tags', 'show_hn');
      if (sub.minPoints && sub.minPoints > 0) {
        params.set('numericFilters', `points>=${sub.minPoints}`);
      }
      return `https://hn.algolia.com/api/v1/search_by_date?${params.toString()}`;
    }
    if (sub.section === 'latest') {
      params.set('tags', 'story');
      if (sub.minPoints && sub.minPoints > 0) {
        params.set('numericFilters', `points>=${sub.minPoints}`);
      }
      return `https://hn.algolia.com/api/v1/search_by_date?${params.toString()}`;
    }
    if (sub.section === 'search') {
      const q = (sub.query || '').trim();
      if (!q) return null;
      params.set('query', q);
      params.set('tags', 'story');
      if (sub.minPoints && sub.minPoints > 0) {
        params.set('numericFilters', `points>=${sub.minPoints}`);
      }
      return `https://hn.algolia.com/api/v1/search?${params.toString()}`;
    }
  }

  return null;
}

async function readResponseWithLimit(res: Response, maxBytes: number): Promise<string> {
  const contentLength = Number(res.headers.get('content-length') || '0');
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new Error('Feed response exceeded size limit.');
  }
  const reader = res.body?.getReader();
  if (!reader) {
    const text = await res.text();
    if (text.length > maxBytes) {
      throw new Error('Feed response exceeded size limit.');
    }
    return text;
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        void reader.cancel().catch(() => {});
        throw new Error('Feed response exceeded size limit.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(merged);
}

const RETRYABLE_FEED_STATUSES = new Set([429, 502, 503, 504]);
const FEED_USER_AGENTS = [
  'Mozilla/5.0 (compatible; PostRouter/1.0; +https://postrouter.simplecoder.dev)',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
];

function delayMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchAllowlistedFeedBody(
  initialUrl: string,
  expectXml: boolean
): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  let lastError = 'Unable to reach news feed.';

  for (let attempt = 0; attempt < FEED_USER_AGENTS.length; attempt++) {
    if (attempt > 0) {
      await delayMs(600);
    }
    let currentUrl = initialUrl;
    let shouldRetry = false;

    for (let hop = 0; hop < 4; hop++) {
      if (!isAllowedFeedFetchUrl(currentUrl)) {
        let blockedHost = 'unknown';
        try {
          blockedHost = new URL(currentUrl).hostname;
        } catch {
          // ignore invalid URL
        }
        return { ok: false, error: `Blocked redirect outside allowed news hosts (${blockedHost}).` };
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
      let res: Response;
      try {
        res = await fetch(currentUrl, {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            'User-Agent': FEED_USER_AGENTS[attempt],
            Accept: 'application/rss+xml, application/atom+xml, application/xml, application/json, text/xml;q=0.9, */*;q=0.1',
            'Accept-Language': 'en-US,en;q=0.9,zh-CN;q=0.8',
          },
        });
      } catch (err) {
        clearTimeout(timer);
        const isAbort = err instanceof Error && err.name === 'AbortError';
        lastError = isAbort ? 'Feed request timed out.' : 'Unable to reach news feed.';
        shouldRetry = !isAbort && attempt === 0;
        break;
      }
      clearTimeout(timer);

      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) return { ok: false, error: `Feed returned redirect (${res.status}) without location.` };
        try {
          currentUrl = new URL(loc, currentUrl).toString();
        } catch {
          return { ok: false, error: 'Feed returned invalid redirect URL.' };
        }
        continue;
      }

      if (!res.ok) {
        lastError = `Feed responded with HTTP ${res.status}.`;
        shouldRetry = RETRYABLE_FEED_STATUSES.has(res.status) && attempt === 0;
        break;
      }

      try {
        const text = await readResponseWithLimit(res, MAX_FEED_BYTES);
        if (expectXml && !/<(?:rss|feed|channel)\b/i.test(text)) {
          lastError = 'Feed returned an unexpected HTML page instead of RSS XML.';
          shouldRetry = attempt === 0;
          break;
        }
        return { ok: true, text };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Failed reading feed response.' };
      }
    }

    if (!shouldRetry) {
      return { ok: false, error: lastError };
    }
  }
  return { ok: false, error: lastError };
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-fA-F]{1,6});/g, (_m, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#([0-9]{1,7});/g, (_m, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&nbsp;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&');
}

function unwrapCdata(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('<![CDATA[') && trimmed.endsWith(']]>')) {
    return trimmed.slice(9, -3);
  }
  return trimmed;
}

function htmlToPlainText(raw: string): string {
  const decodedOnce = decodeXmlEntities(unwrapCdata(raw));
  // Strip script/style blocks and HTML tags safely
  const stripped = decodedOnce
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  return decodeXmlEntities(stripped)
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}

function extractTagContent(block: string, tagName: string): string {
  const re = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const m = re.exec(block);
  return m ? unwrapCdata(m[1]).trim() : '';
}

function extractTagAttr(block: string, tagName: string, attrName: string): string {
  const re = new RegExp(`<${tagName}\\b[^>]*\\b${attrName}\\s*=\\s*["']([^"']+)["'][^>]*\\/?>`, 'i');
  const m = re.exec(block);
  return m ? decodeXmlEntities(m[1]).trim() : '';
}

function extractAllTagBlocks(xml: string, tagName: string): string[] {
  const blocks: string[] = [];
  const openToken = `<${tagName}`;
  const closeToken = `</${tagName}>`;
  const lower = xml.toLowerCase();
  let pos = 0;

  while (pos < xml.length && blocks.length < MAX_ITEMS_PER_FEED) {
    const start = lower.indexOf(openToken, pos);
    if (start < 0) break;
    const afterOpen = lower[start + openToken.length];
    if (afterOpen !== '>' && afterOpen !== ' ' && afterOpen !== '\n' && afterOpen !== '\r' && afterOpen !== '\t') {
      pos = start + openToken.length;
      continue;
    }
    const end = lower.indexOf(closeToken, start + openToken.length);
    if (end < 0) break;
    blocks.push(xml.slice(start, end + closeToken.length));
    pos = end + closeToken.length;
  }
  return blocks;
}

function parseIsoDate(raw: string): string {
  const cleaned = raw.trim();
  if (cleaned) {
    const ts = Date.parse(cleaned);
    if (Number.isFinite(ts)) {
      return new Date(ts).toISOString();
    }
  }
  return new Date().toISOString();
}

function makeFeedItemId(externalKey: string): string {
  // Deterministic compact hash so repeated refreshes map to the same ID
  let h1 = 0xdeadbeef ^ externalKey.length;
  let h2 = 0x41c6ce57 ^ externalKey.length;
  for (let i = 0; i < externalKey.length; i++) {
    const ch = externalKey.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `fi_${(h2 >>> 0).toString(36)}${(h1 >>> 0).toString(36)}`;
}

function extractInlineImageUrl(rawHtml: string): string {
  if (!rawHtml) return '';
  const decoded = decodeXmlEntities(unwrapCdata(rawHtml));
  const match = /<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/i.exec(decoded);
  return match ? decodeXmlEntities(match[1]).trim() : '';
}

function isAllowedBloombergImageUrl(raw: unknown): string | undefined {
  const safe = sanitizeImageUrl(raw);
  if (!safe) return undefined;
  try {
    const parsed = new URL(safe);
    const host = parsed.hostname.toLowerCase();
    const isAllowedHost =
      ALLOWED_BLOOMBERG_IMAGE_HOSTS.has(host) ||
      host.endsWith('.bbhub.io') ||
      host.endsWith('.bwbx.io');
    if (!isAllowedHost) return undefined;
    const lower = safe.toLowerCase();
    if (lower.includes('favicon') || lower.includes('bloomberg_logo') || lower.endsWith('.ico')) {
      return undefined;
    }
    return safe;
  } catch {
    return undefined;
  }
}

function getCachedBloombergThumb(articleUrl: string): { hit: boolean; url: string | null } {
  const entry = bloombergThumbCache.get(articleUrl);
  if (!entry) return { hit: false, url: null };
  if (entry.expiresAt <= Date.now()) {
    bloombergThumbCache.delete(articleUrl);
    return { hit: false, url: null };
  }
  return { hit: true, url: entry.url };
}

function setCachedBloombergThumb(articleUrl: string, thumbUrl: string | null): void {
  bloombergThumbCache.delete(articleUrl);
  bloombergThumbCache.set(articleUrl, {
    url: thumbUrl,
    expiresAt: Date.now() + (thumbUrl ? BLOOMBERG_THUMB_HIT_TTL_MS : BLOOMBERG_THUMB_MISS_TTL_MS),
  });
  while (bloombergThumbCache.size > BLOOMBERG_THUMB_CACHE_MAX) {
    const oldestKey = bloombergThumbCache.keys().next().value;
    if (oldestKey == null) break;
    bloombergThumbCache.delete(oldestKey);
  }
}

function isEligibleBloombergArticleUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    if (host !== 'www.bloomberg.com' && host !== 'bloomberg.com') return false;
    // Video pages consistently fail metadata extraction on free-tier endpoints
    if (parsed.pathname.startsWith('/news/videos/')) return false;
    return true;
  } catch {
    return false;
  }
}

const TITLE_STOP_WORDS = new Set<string>([
  'the', 'and', 'for', 'with', 'from', 'into', 'over', 'amid', 'after', 'before',
  'says', 'said', 'will', 'that', 'this', 'more', 'than', 'about', 'near', 'plan',
  'plans', 'new', 'how', 'why', 'what', 'when', 'where', 'its', 'his', 'her', 'our',
  'your', 'their', 'are', 'was', 'were', 'has', 'have', 'had', 'not', 'but', 'off',
  'out', 'all', 'top', 'key', 'may', 'can', 'could', 'would', 'should', 'under',
]);

function tokenizeTitle(raw: string): Set<string> {
  const normalized = raw
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’]s\b/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  const tokens = new Set<string>();
  for (const part of normalized.split(' ')) {
    if (part.length < 3 || TITLE_STOP_WORDS.has(part)) continue;
    const stem = part.length > 4 && part.endsWith('s') && !part.endsWith('ss') ? part.slice(0, -1) : part;
    tokens.add(stem);
  }
  return tokens;
}

function scoreTitleMatch(sourceTitle: string, candidateTitle: string): number {
  const srcTokens = tokenizeTitle(sourceTitle);
  const candTokens = tokenizeTitle(candidateTitle);
  if (srcTokens.size === 0 || candTokens.size === 0) return 0;
  let shared = 0;
  for (const tok of srcTokens) {
    if (candTokens.has(tok)) shared++;
  }
  const minShared = Math.min(2, srcTokens.size);
  if (shared < minShared) return 0;
  return shared / srcTokens.size;
}

function sanitizeBingNewsImageUrl(raw: string): string | null {
  const upgraded = decodeXmlEntities(raw).trim().replace(/^http:\/\//i, 'https://');
  const safe = sanitizeImageUrl(upgraded);
  if (!safe) return null;
  try {
    const parsed = new URL(safe);
    const host = parsed.hostname.toLowerCase();
    if (host !== 'www.bing.com' && host !== 'th.bing.com' && !host.endsWith('.bing.com')) {
      return null;
    }
    if (!parsed.searchParams.has('w')) {
      parsed.searchParams.set('w', '480');
      parsed.searchParams.set('h', '320');
      parsed.searchParams.set('c', '14');
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

async function queryBingNewsThumbnail(
  title: string,
  queryText: string,
  useDefaultMarket = false
): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), BLOOMBERG_THUMB_TIMEOUT_MS);
  try {
    const marketParams = useDefaultMarket ? '' : '&mkt=en-US&setlang=en';
    const apiUrl = `https://www.bing.com/news/search?q=${encodeURIComponent(queryText)}&format=rss${marketParams}`;
    const res = await fetch(apiUrl, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.1',
        'User-Agent': FEED_USER_AGENTS[0],
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    if (!res.ok) return null;
    const xml = await readResponseWithLimit(res, 250_000);
    const blocks = extractAllTagBlocks(xml, 'item');
    let bestScore = 0;
    let bestImg: string | null = null;
    for (const block of blocks.slice(0, 8)) {
      const rawImg = extractTagContent(block, 'News:Image');
      if (!rawImg) continue;
      const candTitle = htmlToPlainText(extractTagContent(block, 'title'));
      const score = scoreTitleMatch(title, candTitle);
      if (score >= 0.4 && score > bestScore) {
        const cleanImg = sanitizeBingNewsImageUrl(rawImg);
        if (cleanImg) {
          bestScore = score;
          bestImg = cleanImg;
        }
      }
    }
    return bestImg;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchBloombergHeroThumbnailFromBing(title: string): Promise<string | null> {
  const cleanTitle = title.replace(/\s+/g, ' ').trim();
  if (!cleanTitle) return null;
  // Try en-US with "bloomberg" first, then default market (which includes images for some syndicated stories)
  const first = await queryBingNewsThumbnail(cleanTitle, `${cleanTitle} bloomberg`, false);
  if (first) return first;
  const second = await queryBingNewsThumbnail(cleanTitle, `${cleanTitle} bloomberg`, true);
  if (second) return second;
  return queryBingNewsThumbnail(cleanTitle, cleanTitle, true);
}

async function fetchBloombergHeroThumbnailFromMicrolink(articleUrl: string): Promise<string | null> {
  if (Date.now() < microlinkCooldownUntil) return null;
  if (!isEligibleBloombergArticleUrl(articleUrl)) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), BLOOMBERG_THUMB_TIMEOUT_MS);
  try {
    const apiUrl = `https://api.microlink.io/?url=${encodeURIComponent(articleUrl)}`;
    const res = await fetch(apiUrl, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': FEED_USER_AGENTS[0],
      },
    });
    if (res.status === 429) {
      microlinkCooldownUntil = Date.now() + MICROLINK_COOLDOWN_MS;
      return null;
    }
    if (!res.ok) return null;
    const payload = (await res.json()) as { data?: { image?: { url?: unknown } } };
    return isAllowedBloombergImageUrl(payload?.data?.image?.url) ?? null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function resolveBloombergThumbnail(item: FeedArticleItem): Promise<string | null> {
  const fromBing = await fetchBloombergHeroThumbnailFromBing(item.title);
  if (fromBing) return fromBing;
  return fetchBloombergHeroThumbnailFromMicrolink(item.url);
}

async function enrichBloombergThumbnails(items: FeedArticleItem[]): Promise<void> {
  const toFetch: FeedArticleItem[] = [];
  for (const item of items) {
    if (item.thumbnailUrl) continue;
    const cached = getCachedBloombergThumb(item.url);
    if (cached.hit) {
      if (cached.url) item.thumbnailUrl = cached.url;
      continue;
    }
    if (toFetch.length < BLOOMBERG_THUMB_MAX_PER_SYNC) {
      toFetch.push(item);
    }
  }
  if (toFetch.length === 0) return;

  for (let i = 0; i < toFetch.length; i += BLOOMBERG_THUMB_BATCH_SIZE) {
    const batch = toFetch.slice(i, i + BLOOMBERG_THUMB_BATCH_SIZE);
    await Promise.allSettled(
      batch.map(async (item) => {
        const thumb = await resolveBloombergThumbnail(item);
        setCachedBloombergThumb(item.url, thumb);
        if (thumb) {
          item.thumbnailUrl = thumb;
        }
      })
    );
  }
}

function parseRssOrAtomItems(
  xmlRaw: string,
  sub: FeedSubscriptionConfig,
  fetchedAt: string
): FeedArticleItem[] {
  // Strip DOCTYPE and ENTITY declarations defensively
  const xml = xmlRaw.replace(/<!DOCTYPE[\s\S]*?>/gi, '').replace(/<!ENTITY[\s\S]*?>/gi, '');
  const itemBlocks = extractAllTagBlocks(xml, 'item');
  const isAtom = itemBlocks.length === 0;
  const blocks = isAtom ? extractAllTagBlocks(xml, 'entry') : itemBlocks;
  const defaultSource = FEED_PROVIDER_META[sub.provider].shortName;

  const items: FeedArticleItem[] = [];
  for (const block of blocks) {
    let rawTitle = htmlToPlainText(extractTagContent(block, 'title'));
    let link = isAtom
      ? extractTagAttr(block, 'link', 'href') || extractTagContent(block, 'link')
      : extractTagContent(block, 'link') || extractTagContent(block, 'guid');
    link = decodeXmlEntities(link).trim();
    const safeUrl = sanitizeArticleUrl(link);
    if (!rawTitle || !safeUrl) continue;

    const rawDesc =
      extractTagContent(block, 'description') ||
      extractTagContent(block, 'content:encoded') ||
      extractTagContent(block, 'summary') ||
      extractTagContent(block, 'content');
    let summary = htmlToPlainText(rawDesc);

    const rawSource = htmlToPlainText(extractTagContent(block, 'source'));
    const sourceName = rawSource || defaultSource;

    const author = htmlToPlainText(
      extractTagContent(block, 'dc:creator') ||
        extractTagContent(block, 'author')
    ).slice(0, 120);

    const pubRaw =
      extractTagContent(block, 'pubDate') ||
      extractTagContent(block, 'published') ||
      extractTagContent(block, 'updated') ||
      extractTagContent(block, 'dc:date');
    const publishedAt = parseIsoDate(pubRaw);

    const rawContentEncoded = extractTagContent(block, 'content:encoded');
    const mediaThumb =
      extractTagAttr(block, 'media:thumbnail', 'url') ||
      extractTagAttr(block, 'media:content', 'url') ||
      (extractTagAttr(block, 'enclosure', 'type').toLowerCase().startsWith('image/')
        ? extractTagAttr(block, 'enclosure', 'url')
        : '') ||
      extractInlineImageUrl(rawContentEncoded) ||
      extractInlineImageUrl(rawDesc);
    const thumbnailUrl =
      sub.provider === 'bloomberg'
        ? isAllowedBloombergImageUrl(mediaThumb)
        : sanitizeImageUrl(mediaThumb);

    const guid = htmlToPlainText(extractTagContent(block, isAtom ? 'id' : 'guid'));
    const externalKey = `${sub.provider}:${(guid || safeUrl).slice(0, 500)}`;

    items.push({
      id: makeFeedItemId(externalKey),
      externalKey,
      subscriptionId: sub.id,
      subscriptionLabel: sub.label,
      provider: sub.provider,
      title: rawTitle.slice(0, 240),
      summary: summary.slice(0, 900),
      url: safeUrl,
      author,
      sourceName: sourceName.slice(0, 120),
      thumbnailUrl,
      publishedAt,
      fetchedAt,
    });
  }
  return items;
}

function parseHackerNewsItems(
  jsonText: string,
  sub: FeedSubscriptionConfig,
  fetchedAt: string
): FeedArticleItem[] {
  let parsed: { hits?: unknown[] };
  try {
    parsed = JSON.parse(jsonText) as { hits?: unknown[] };
  } catch {
    return [];
  }
  const hits = Array.isArray(parsed.hits) ? parsed.hits : [];
  const items: FeedArticleItem[] = [];

  for (const rawHit of hits) {
    if (!rawHit || typeof rawHit !== 'object') continue;
    const hit = rawHit as Record<string, unknown>;
    const objectID = typeof hit.objectID === 'string' ? hit.objectID.trim() : '';
    const title = typeof hit.title === 'string' ? hit.title.trim() : '';
    if (!objectID || !title) continue;

    const discussionUrl = `https://news.ycombinator.com/item?id=${encodeURIComponent(objectID)}`;
    const safeUrl = sanitizeArticleUrl(hit.url) ?? discussionUrl;
    const storyText = typeof hit.story_text === 'string' ? htmlToPlainText(hit.story_text) : '';
    const author = typeof hit.author === 'string' ? hit.author.trim().slice(0, 120) : '';
    const publishedAt =
      typeof hit.created_at === 'string' ? parseIsoDate(hit.created_at) : fetchedAt;
    const points = typeof hit.points === 'number' && Number.isFinite(hit.points) ? Math.max(0, Math.round(hit.points)) : undefined;
    const commentsCount =
      typeof hit.num_comments === 'number' && Number.isFinite(hit.num_comments)
        ? Math.max(0, Math.round(hit.num_comments))
        : undefined;

    let sourceName = 'Hacker News';
    try {
      const host = new URL(safeUrl).hostname.toLowerCase().replace(/^www\./, '');
      if (host && host !== 'news.ycombinator.com') {
        sourceName = host;
      }
    } catch {
      // keep default
    }

    const externalKey = `hacker_news:${objectID}`;
    items.push({
      id: makeFeedItemId(externalKey),
      externalKey,
      subscriptionId: sub.id,
      subscriptionLabel: sub.label,
      provider: 'hacker_news',
      title: title.slice(0, 240),
      summary: storyText.slice(0, 900),
      url: safeUrl,
      discussionUrl,
      author,
      sourceName: sourceName.slice(0, 120),
      publishedAt,
      fetchedAt,
      points,
      commentsCount,
    });
    if (items.length >= MAX_ITEMS_PER_FEED) break;
  }

  return items;
}

function parseGoogleTrendsItems(
  xmlRaw: string,
  sub: FeedSubscriptionConfig,
  fetchedAt: string
): FeedArticleItem[] {
  const xml = xmlRaw.replace(/<!DOCTYPE[\s\S]*?>/gi, '').replace(/<!ENTITY[\s\S]*?>/gi, '');
  const blocks = extractAllTagBlocks(xml, 'item');
  const geo = sub.section.toUpperCase();
  const trendsPageUrl = `https://trends.google.com/trending?geo=${encodeURIComponent(geo)}`;
  const items: FeedArticleItem[] = [];

  for (const block of blocks) {
    const topicTitle = htmlToPlainText(extractTagContent(block, 'title'));
    if (!topicTitle) continue;

    const traffic = htmlToPlainText(extractTagContent(block, 'ht:approx_traffic'));
    const pictureSource = htmlToPlainText(extractTagContent(block, 'ht:picture_source'));
    const pubRaw = extractTagContent(block, 'pubDate');
    const publishedAt = parseIsoDate(pubRaw);

    const newsBlocks = extractAllTagBlocks(block, 'ht:news_item');
    let primaryUrl: string | null = null;
    let primarySource = pictureSource;
    let primaryThumb = sanitizeImageUrl(decodeXmlEntities(extractTagContent(block, 'ht:picture')));
    const relatedSummaries: string[] = [];

    for (const nb of newsBlocks) {
      const nTitle = htmlToPlainText(extractTagContent(nb, 'ht:news_item_title'));
      const nSnippet = htmlToPlainText(extractTagContent(nb, 'ht:news_item_snippet'));
      const nUrl = sanitizeArticleUrl(decodeXmlEntities(extractTagContent(nb, 'ht:news_item_url')));
      const nSource = htmlToPlainText(extractTagContent(nb, 'ht:news_item_source'));
      const nPic = sanitizeImageUrl(decodeXmlEntities(extractTagContent(nb, 'ht:news_item_picture')));

      if (!primaryUrl && nUrl) primaryUrl = nUrl;
      if (!primarySource && nSource) primarySource = nSource;
      if (!primaryThumb && nPic) primaryThumb = nPic;

      if (nTitle) {
        const line = nSource ? `${nSource}: ${nTitle}` : nTitle;
        relatedSummaries.push(nSnippet ? `${line} — ${nSnippet}` : line);
      }
    }

    const safeUrl = primaryUrl ?? trendsPageUrl;
    const summaryParts: string[] = [];
    if (traffic) summaryParts.push(`${traffic} searches`);
    if (relatedSummaries.length > 0) summaryParts.push(relatedSummaries.slice(0, 2).join(' · '));

    const externalKey = `google_trends:${geo}:${topicTitle.toLowerCase().slice(0, 200)}`;
    items.push({
      id: makeFeedItemId(externalKey),
      externalKey,
      subscriptionId: sub.id,
      subscriptionLabel: sub.label,
      provider: 'google_trends',
      title: topicTitle.slice(0, 240),
      summary: summaryParts.join(' · ').slice(0, 900),
      url: safeUrl,
      discussionUrl: trendsPageUrl,
      author: '',
      sourceName: (primarySource || `Google Trends (${geo})`).slice(0, 120),
      thumbnailUrl: primaryThumb,
      publishedAt,
      fetchedAt,
    });
  }

  return items;
}

function parseCompactCount(raw: string): number | undefined {
  const cleaned = raw.replace(/,/g, '').trim().toLowerCase();
  const match = /^([0-9]+(?:\.[0-9]+)?)\s*([km]?)$/.exec(cleaned);
  if (!match) return undefined;
  const num = Number(match[1]);
  if (!Number.isFinite(num)) return undefined;
  if (match[2] === 'k') return Math.round(num * 1000);
  if (match[2] === 'm') return Math.round(num * 1_000_000);
  return Math.round(num);
}

function parseGitHubTrendingItems(
  htmlRaw: string,
  sub: FeedSubscriptionConfig,
  fetchedAt: string
): FeedArticleItem[] {
  const articleRegex = /<article\b[^>]*class="[^"]*\bBox-row\b[^"]*"[^>]*>([\s\S]*?)<\/article>/gi;
  const items: FeedArticleItem[] = [];
  let match: RegExpExecArray | null;

  while ((match = articleRegex.exec(htmlRaw)) !== null && items.length < MAX_ITEMS_PER_FEED) {
    const block = match[1];
    const h2Match = /<h2\b[^>]*>[\s\S]*?<a\b[^>]*href="\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)"[^>]*>/i.exec(
      block
    );
    if (!h2Match) continue;
    const owner = h2Match[1];
    const repo = h2Match[2];
    const fullName = `${owner}/${repo}`;
    const repoUrl = `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
    const ogThumb = `https://opengraph.githubassets.com/1/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

    const descMatch = /<p\b[^>]*class="[^"]*\bcol-9\b[^"]*"[^>]*>([\s\S]*?)<\/p>/i.exec(block);
    const description = descMatch ? htmlToPlainText(descMatch[1]) : '';

    const langMatch = /<span\b[^>]*itemprop="programmingLanguage"[^>]*>([\s\S]*?)<\/span>/i.exec(block);
    const language = langMatch ? htmlToPlainText(langMatch[1]) : '';

    const starsMatch = new RegExp(
      `<a\\b[^>]*href="\\/${owner.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\/${repo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\/stargazers"[^>]*>([\\s\\S]*?)<\\/a>`,
      'i'
    ).exec(block);
    const starsText = starsMatch ? htmlToPlainText(starsMatch[1]) : '';
    const totalStars = starsText ? parseCompactCount(starsText) : undefined;

    const forksMatch = new RegExp(
      `<a\\b[^>]*href="\\/${owner.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\/${repo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\/forks"[^>]*>([\\s\\S]*?)<\\/a>`,
      'i'
    ).exec(block);
    const forksText = forksMatch ? htmlToPlainText(forksMatch[1]) : '';

    const periodMatch = /([0-9,]+\s+stars?\s+(?:today|this week|this month))/i.exec(htmlToPlainText(block));
    const periodStarsText = periodMatch ? periodMatch[1].replace(/\s+/g, ' ').trim() : '';

    const metaParts: string[] = [];
    if (periodStarsText) metaParts.push(periodStarsText);
    if (forksText) metaParts.push(`${forksText} forks`);
    const summary =
      description && metaParts.length > 0
        ? `${description}\n${metaParts.join(' · ')}`
        : description || metaParts.join(' · ');

    const windowKey = sub.section;
    const externalKey = `github_trending:${windowKey}:${fullName.toLowerCase()}`;
    items.push({
      id: makeFeedItemId(externalKey),
      externalKey,
      subscriptionId: sub.id,
      subscriptionLabel: sub.label,
      provider: 'github_trending',
      title: fullName.slice(0, 240),
      summary: summary.slice(0, 900),
      url: repoUrl,
      author: owner.slice(0, 120),
      sourceName: (language ? `GitHub · ${language}` : 'GitHub').slice(0, 120),
      thumbnailUrl: ogThumb,
      publishedAt: fetchedAt,
      fetchedAt,
      points: totalStars,
    });
  }

  return items;
}

export interface SingleFeedFetchResult {
  subscriptionId: string;
  provider: FeedProvider;
  ok: boolean;
  items: FeedArticleItem[];
  fetchedAt: string;
  error?: string;
}

export async function fetchNewsFeed(sub: FeedSubscriptionConfig): Promise<SingleFeedFetchResult> {
  const fetchedAt = new Date().toISOString();
  const targetUrl = buildFeedRequestUrl(sub);
  if (!targetUrl) {
    return {
      subscriptionId: sub.id,
      provider: sub.provider,
      ok: false,
      items: [],
      fetchedAt,
      error: 'Invalid feed configuration.',
    };
  }

  const expectXml = sub.provider !== 'hacker_news' && sub.provider !== 'github_trending';
  const res = await fetchAllowlistedFeedBody(targetUrl, expectXml);
  if (!res.ok) {
    return {
      subscriptionId: sub.id,
      provider: sub.provider,
      ok: false,
      items: [],
      fetchedAt,
      error: res.error,
    };
  }

  try {
    const items =
      sub.provider === 'hacker_news'
        ? parseHackerNewsItems(res.text, sub, fetchedAt)
        : sub.provider === 'google_trends'
          ? parseGoogleTrendsItems(res.text, sub, fetchedAt)
          : sub.provider === 'github_trending'
            ? parseGitHubTrendingItems(res.text, sub, fetchedAt)
            : parseRssOrAtomItems(res.text, sub, fetchedAt);

    if (sub.provider === 'bloomberg') {
      await enrichBloombergThumbnails(items);
    }

    return {
      subscriptionId: sub.id,
      provider: sub.provider,
      ok: true,
      items,
      fetchedAt,
    };
  } catch {
    return {
      subscriptionId: sub.id,
      provider: sub.provider,
      ok: false,
      items: [],
      fetchedAt,
      error: 'Failed to parse feed content.',
    };
  }
}
