export type FeedProvider =
  | 'wsj'
  | 'bloomberg'
  | 'hacker_news'
  | 'google_trends'
  | 'github_trending'
  | 'horizon'
  | 'custom_rss';

export type FeedCurationProfileId = 'ai_creator' | 'tech_news' | 'finance_news';

export interface FeedRelatedLink {
  source: string;
  url: string;
}

export interface FeedSubscriptionConfig {
  id: string;
  provider: FeedProvider;
  section: string;
  label: string;
  feedUrl?: string;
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
  // Horizon-style cross-source & AI curation fields
  mergedSources?: string[];
  relatedUrls?: FeedRelatedLink[];
  score?: number;
  scoreReason?: string;
  aiSummary?: string;
  tags?: string[];
  profileId?: FeedCurationProfileId;
  whyNow?: string;
  contentAngle?: string;
  clusterDuplicateCount?: number;
  curatedAt?: string;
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
  horizon: {
    nameEn: 'Horizon News',
    nameZh: 'Horizon 资讯源',
    shortName: 'Horizon',
  },
  custom_rss: {
    nameEn: 'Custom RSS / Atom',
    nameZh: '自定义 RSS / Atom',
    shortName: 'RSS',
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

  // Horizon Curated News Sources (from Thysrael/Horizon)
  {
    provider: 'horizon',
    section: 'daily_digest',
    labelEn: 'Horizon Daily Digest (Curated)',
    labelZh: 'Horizon 每日精选摘要',
    url: 'https://thysrael.github.io/Horizon/feed.xml',
  },
  {
    provider: 'horizon',
    section: 'simon_willison',
    labelEn: 'Simon Willison (AI Tools)',
    labelZh: 'Simon Willison (AI 工具博客)',
    url: 'https://simonwillison.net/atom/everything/',
  },
  {
    provider: 'horizon',
    section: 'vllm_blog',
    labelEn: 'vLLM Blog (LLM Inference)',
    labelZh: 'vLLM 官方博客 (大模型推理)',
    url: 'https://vllm.ai/blog/rss.xml',
  },
  {
    provider: 'horizon',
    section: 'sean_goedecke',
    labelEn: 'Sean Goedecke (Engineering)',
    labelZh: 'Sean Goedecke (软件工程)',
    url: 'https://www.seangoedecke.com/rss.xml',
  },
  {
    provider: 'horizon',
    section: 'nvidia_cuda',
    labelEn: 'NVIDIA CUDA Technical Blog',
    labelZh: 'NVIDIA CUDA 技术博客',
    url: 'https://developer.nvidia.com/blog/tag/cuda/feed/',
  },
  {
    provider: 'horizon',
    section: 'cnbc_finance',
    labelEn: 'CNBC Finance',
    labelZh: 'CNBC 财经新闻',
    url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=10000664',
  },
  {
    provider: 'horizon',
    section: 'github_releases_uv',
    labelEn: 'GitHub Releases · astral-sh/uv',
    labelZh: 'GitHub Releases · astral-sh/uv',
    url: 'https://github.com/astral-sh/uv/releases.atom',
  },
  {
    provider: 'horizon',
    section: 'telegram_zaihua',
    labelEn: 'Telegram · Zaihua Tech',
    labelZh: 'Telegram · 在花科技频道',
    url: 'https://t.me/s/zaihuapd',
  },

  // Custom RSS / Atom
  {
    provider: 'custom_rss',
    section: 'custom',
    labelEn: 'RSS / Atom Feed URL',
    labelZh: 'RSS / Atom 订阅链接',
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
  {
    id: 'sub_horizon_daily',
    provider: 'horizon',
    section: 'daily_digest',
    label: 'Horizon · Daily Digest',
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
  'horizon',
  'custom_rss',
]);

const ALLOWED_FEED_HOSTS = new Set<string>([
  'feeds.content.dowjones.io',
  'feeds.bloomberg.com',
  'www.bloomberg.com',
  'hn.algolia.com',
  'trends.google.com',
  'github.com',
  'thysrael.github.io',
  'simonwillison.net',
  'vllm.ai',
  'www.seangoedecke.com',
  'search.cnbc.com',
  'developer.nvidia.com',
  't.me',
]);

const MAX_FEED_BYTES = 1_500_000;
const MAX_CUSTOM_FEED_BYTES = 2_000_000;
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

const TRACKING_QUERY_PARAMS = new Set<string>([
  '_ga',
  'dclid',
  'fbclid',
  'gclid',
  'igshid',
  'li_fat_id',
  'mc_cid',
  'mc_eid',
  'msclkid',
  'ref',
  'ttclid',
  'twclid',
  'vero_id',
]);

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

function isDisallowedFeedIpv4(host: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const octets = m.slice(1).map((part) => Number(part));
  if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = octets;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 192 && b === 0) return true;
  if (a >= 224) return true;
  return false;
}

function isDisallowedPublicFeedHostname(rawHost: string): boolean {
  const host = rawHost.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.home.arpa') ||
    host.endsWith('.arpa') ||
    host === 'metadata.google.internal'
  ) {
    return true;
  }
  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) {
    return true;
  }
  if (isDisallowedFeedIpv4(host)) {
    return true;
  }
  if (host.includes(':')) {
    // Reject literal IPv6 endpoints (loopback ::1, ULA fc00::/7, link-local fe80::/10, IPv4-mapped)
    return true;
  }
  if (!host.includes('.')) {
    return true;
  }
  return false;
}

export function validatePublicFeedUrl(
  raw: unknown
): { ok: true; url: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Custom RSS feed URL is required.' };
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 800) {
    return { ok: false, error: 'Custom RSS feed URL must be between 1 and 800 characters.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Enter a valid http:// or https:// RSS feed URL.' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'Feed URL must use http:// or https://.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Feed URL must not contain embedded credentials.' };
  }
  if (parsed.port) {
    const portNum = Number(parsed.port);
    if (!Number.isInteger(portNum) || (portNum !== 80 && portNum !== 443)) {
      return { ok: false, error: 'Custom feed URL must use standard port 80 or 443.' };
    }
  }
  if (isDisallowedPublicFeedHostname(parsed.hostname)) {
    return { ok: false, error: 'Custom feed host must be a public domain name.' };
  }
  return { ok: true, url: parsed.toString() };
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

export function canonicalizeFeedUrlKey(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    const scheme = parsed.protocol.toLowerCase();
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const port =
      (scheme === 'http:' && parsed.port === '80') ||
      (scheme === 'https:' && parsed.port === '443')
        ? ''
        : parsed.port;
    const pathname = parsed.pathname.replace(/\/+$/, '') || '/';
    const keptParams: Array<[string, string]> = [];
    for (const [key, val] of parsed.searchParams.entries()) {
      const lowerKey = key.toLowerCase();
      if (lowerKey.startsWith('utm_') || TRACKING_QUERY_PARAMS.has(lowerKey)) {
        continue;
      }
      keptParams.push([key, val]);
    }
    keptParams.sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));
    const queryStr = keptParams.length > 0
      ? `?${keptParams.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&')}`
      : '';
    const portPart = port ? `:${port}` : '';
    return `${scheme}//${host}${portPart}${pathname}${queryStr}`;
  } catch {
    return trimmed.toLowerCase().replace(/#.*$/, '').replace(/\/+$/, '');
  }
}

function getSourceDisplayTag(item: FeedArticleItem): string {
  const short = FEED_PROVIDER_META[item.provider].shortName;
  if (item.provider === 'custom_rss') {
    return (item.sourceName || item.subscriptionLabel || short).slice(0, 60);
  }
  return short;
}

export function mergeCrossSourceFeedItems(items: FeedArticleItem[]): {
  items: FeedArticleItem[];
  mergedCount: number;
} {
  const byCanonicalUrl = new Map<string, FeedArticleItem[]>();
  const passthrough: FeedArticleItem[] = [];

  for (const item of items) {
    const key = canonicalizeFeedUrlKey(item.url);
    if (!key) {
      passthrough.push(item);
      continue;
    }
    const existingGroup = byCanonicalUrl.get(key);
    if (existingGroup) {
      existingGroup.push(item);
    } else {
      byCanonicalUrl.set(key, [item]);
    }
  }

  let mergedCount = 0;
  const mergedItems: FeedArticleItem[] = [...passthrough];

  for (const group of byCanonicalUrl.values()) {
    if (group.length === 1) {
      mergedItems.push(group[0]);
      continue;
    }
    mergedCount += group.length - 1;
    // Choose primary: scored item first, then richer summary + discussion + engagement, then recency
    const sorted = [...group].sort((a, b) => {
      const aScore = typeof a.score === 'number' ? a.score : -1;
      const bScore = typeof b.score === 'number' ? b.score : -1;
      if (aScore !== bScore) return bScore - aScore;
      const aRichness =
        (a.summary?.length || 0) +
        (a.discussionUrl ? 220 : 0) +
        (typeof a.points === 'number' ? 120 : 0) +
        (a.thumbnailUrl ? 60 : 0);
      const bRichness =
        (b.summary?.length || 0) +
        (b.discussionUrl ? 220 : 0) +
        (typeof b.points === 'number' ? 120 : 0) +
        (b.thumbnailUrl ? 60 : 0);
      if (aRichness !== bRichness) return bRichness - aRichness;
      return Date.parse(b.publishedAt) - Date.parse(a.publishedAt);
    });

    const primary: FeedArticleItem = { ...sorted[0] };
    const sourceSet = new Set<string>([
      getSourceDisplayTag(primary),
      ...(primary.mergedSources ?? []),
    ]);
    const relatedMap = new Map<string, FeedRelatedLink>();
    for (const rel of primary.relatedUrls ?? []) {
      const k = canonicalizeFeedUrlKey(rel.url);
      if (k) relatedMap.set(k, rel);
    }

    for (const dup of sorted.slice(1)) {
      sourceSet.add(getSourceDisplayTag(dup));
      for (const s of dup.mergedSources ?? []) {
        sourceSet.add(s);
      }
      if (!primary.summary && dup.summary) primary.summary = dup.summary;
      else if (dup.summary && dup.summary.length > primary.summary.length + 40) {
        primary.summary = dup.summary;
      }
      if (!primary.thumbnailUrl && dup.thumbnailUrl) primary.thumbnailUrl = dup.thumbnailUrl;
      if (!primary.discussionUrl && dup.discussionUrl) primary.discussionUrl = dup.discussionUrl;
      if (primary.points === undefined && dup.points !== undefined) primary.points = dup.points;
      if (primary.commentsCount === undefined && dup.commentsCount !== undefined) {
        primary.commentsCount = dup.commentsCount;
      }
      if (!primary.author && dup.author) primary.author = dup.author;
      if (typeof primary.score !== 'number' && typeof dup.score === 'number') {
        primary.score = dup.score;
        primary.scoreReason = dup.scoreReason;
        primary.aiSummary = dup.aiSummary;
        primary.tags = dup.tags;
        primary.profileId = dup.profileId;
        primary.whyNow = dup.whyNow;
        primary.contentAngle = dup.contentAngle;
        primary.curatedAt = dup.curatedAt;
      }
      const dupLink = dup.discussionUrl || dup.url;
      const dupKey = canonicalizeFeedUrlKey(dupLink);
      if (dupKey && dupKey !== canonicalizeFeedUrlKey(primary.url) && !relatedMap.has(dupKey)) {
        relatedMap.set(dupKey, {
          source: getSourceDisplayTag(dup),
          url: dupLink,
        });
      }
      for (const rel of dup.relatedUrls ?? []) {
        const rk = canonicalizeFeedUrlKey(rel.url);
        if (rk && rk !== canonicalizeFeedUrlKey(primary.url) && !relatedMap.has(rk)) {
          relatedMap.set(rk, rel);
        }
      }
    }

    primary.mergedSources = Array.from(sourceSet).slice(0, 6);
    if (relatedMap.size > 0) {
      primary.relatedUrls = Array.from(relatedMap.values()).slice(0, 4);
    }
    mergedItems.push(primary);
  }

  return { items: mergedItems, mergedCount };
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

    if (provider === 'custom_rss') {
      const checkedUrl = validatePublicFeedUrl(obj.feedUrl);
      if (!checkedUrl.ok) {
        return { ok: false, error: checkedUrl.error };
      }
      let hostLabel = 'Custom RSS';
      try {
        hostLabel = new URL(checkedUrl.url).hostname.replace(/^www\./, '');
      } catch {
        // ignore
      }
      const id =
        typeof obj.id === 'string' && obj.id.trim()
          ? obj.id.trim().slice(0, 80)
          : makeFeedItemId(`custom_rss:${checkedUrl.url}`);
      const label =
        typeof obj.label === 'string' && obj.label.trim()
          ? obj.label.trim().slice(0, 120)
          : `RSS · ${hostLabel}`.slice(0, 120);
      out.push({
        id,
        provider: 'custom_rss',
        section: 'custom',
        label,
        feedUrl: checkedUrl.url,
        enabled: true,
      });
      continue;
    }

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
  if (sub.provider === 'custom_rss') {
    const checked = validatePublicFeedUrl(sub.feedUrl);
    return checked.ok ? checked.url : null;
  }

  if (
    sub.provider === 'wsj' ||
    sub.provider === 'bloomberg' ||
    sub.provider === 'google_trends' ||
    sub.provider === 'github_trending' ||
    sub.provider === 'horizon'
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

async function fetchFeedBody(
  initialUrl: string,
  expectXml: boolean,
  isCustomPublicFeed: boolean
): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  let lastError = 'Unable to reach news feed.';
  const maxHops = isCustomPublicFeed ? 5 : 4;
  const maxBytes = isCustomPublicFeed ? MAX_CUSTOM_FEED_BYTES : MAX_FEED_BYTES;

  for (let attempt = 0; attempt < FEED_USER_AGENTS.length; attempt++) {
    if (attempt > 0) {
      await delayMs(600);
    }
    let currentUrl = initialUrl;
    let shouldRetry = false;

    for (let hop = 0; hop <= maxHops; hop++) {
      if (isCustomPublicFeed) {
        const publicCheck = validatePublicFeedUrl(currentUrl);
        if (!publicCheck.ok) {
          return { ok: false, error: `Blocked custom RSS destination: ${publicCheck.error}` };
        }
      } else if (!isAllowedFeedFetchUrl(currentUrl)) {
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
        if (hop === maxHops) {
          return { ok: false, error: 'Feed exceeded maximum redirect hops.' };
        }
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
        const text = await readResponseWithLimit(res, maxBytes);
        if (expectXml && !/<(?:rss|feed|channel|rdf:RDF)\b/i.test(text)) {
          lastError = 'Feed returned an unexpected HTML page instead of RSS/Atom XML.';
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

function extractAtomArticleLink(block: string): string {
  const linkTags = block.match(/<link\b[^>]*>/gi) ?? [];
  let fallbackHref = '';
  for (const tag of linkTags) {
    const hrefMatch = /\bhref\s*=\s*["']([^"']+)["']/i.exec(tag);
    if (!hrefMatch) continue;
    const href = decodeXmlEntities(hrefMatch[1]).trim();
    if (!href) continue;
    const relMatch = /\brel\s*=\s*["']([^"']+)["']/i.exec(tag);
    const rel = relMatch ? relMatch[1].trim().toLowerCase() : 'alternate';
    if (rel === 'alternate') return href;
    if (!fallbackHref && rel !== 'self' && rel !== 'enclosure' && rel !== 'replies') {
      fallbackHref = href;
    }
  }
  return fallbackHref || extractTagAttr(block, 'link', 'href') || extractTagContent(block, 'link');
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
  let feedLevelTitle = '';
  if (sub.provider === 'custom_rss' || sub.provider === 'horizon') {
    const firstItemMarker = xml.toLowerCase().indexOf(isAtom ? '<entry' : '<item');
    const headerSlice = firstItemMarker > 0 ? xml.slice(0, firstItemMarker) : xml.slice(0, 2000);
    feedLevelTitle = htmlToPlainText(extractTagContent(headerSlice, 'title')).slice(0, 80);
  }
  const defaultSource =
    sub.provider === 'custom_rss' || sub.provider === 'horizon'
      ? feedLevelTitle || sub.label || FEED_PROVIDER_META[sub.provider].shortName
      : FEED_PROVIDER_META[sub.provider].shortName;

  const items: FeedArticleItem[] = [];
  for (const block of blocks) {
    let rawTitle = htmlToPlainText(extractTagContent(block, 'title'));
    let link = isAtom
      ? extractAtomArticleLink(block)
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
    const customScope = sub.provider === 'custom_rss' ? `${sub.id}:` : '';
    const externalKey = `${sub.provider}:${customScope}${(guid || safeUrl).slice(0, 500)}`;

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

function parseHorizonDailyAtomItems(
  xmlRaw: string,
  sub: FeedSubscriptionConfig,
  fetchedAt: string
): FeedArticleItem[] {
  const xml = xmlRaw.replace(/<!DOCTYPE[\s\S]*?>/gi, '').replace(/<!ENTITY[\s\S]*?>/gi, '');
  const entries = extractAllTagBlocks(xml, 'entry');
  const items: FeedArticleItem[] = [];
  const seenKeys = new Set<string>();

  for (const entry of entries.slice(0, 5)) {
    const publishedRaw =
      extractTagContent(entry, 'published') || extractTagContent(entry, 'updated');
    const entryPublishedAt = parseIsoDate(publishedRaw);
    const digestUrl = sanitizeArticleUrl(decodeXmlEntities(extractAtomArticleLink(entry)).trim());
    const contentRaw = extractTagContent(entry, 'content') || extractTagContent(entry, 'summary');
    const html = unwrapCdata(contentRaw);
    if (!html) continue;

    // Split Horizon daily digest HTML into individual <h3 ...>...</h3> curated story blocks
    const h3Parts = html.split(/<h3\b[^>]*>/i).slice(1);
    for (const part of h3Parts) {
      const endH3Idx = part.toLowerCase().indexOf('</h3>');
      if (endH3Idx < 0) continue;
      const headingHtml = part.slice(0, endH3Idx);
      const bodyHtml = part.slice(endH3Idx + 5);

      const linkMatch = /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i.exec(headingHtml);
      const rawUrl = linkMatch ? decodeXmlEntities(linkMatch[1]).trim() : '';
      const safeUrl = sanitizeArticleUrl(rawUrl) ?? digestUrl;
      if (!safeUrl) continue;

      const rawTitle = htmlToPlainText(linkMatch ? linkMatch[2] : headingHtml)
        .replace(/[⭐️★]+\s*\d+(?:\.\d+)?\/10/g, '')
        .trim();
      if (!rawTitle) continue;

      const scoreMatch = /(\d+(?:\.\d+)?)\/10/.exec(htmlToPlainText(headingHtml));
      const parsedScore = scoreMatch ? Number.parseFloat(scoreMatch[1]) : Number.NaN;
      const score = Number.isFinite(parsedScore)
        ? Math.round(Math.max(0, Math.min(10, parsedScore)) * 10) / 10
        : undefined;

      // Extract paragraphs before next <h2> or <hr>
      const trimmedBody = bodyHtml.split(/<hr\s*\/?>|<h2\b/i)[0] || bodyHtml;
      const pBlocks = trimmedBody.match(/<p\b[^>]*>[\s\S]*?<\/p>/gi) ?? [];

      let summary = '';
      let sourceAttr = 'Horizon Daily';
      let discussionUrl: string | undefined;
      const whyNowParts: string[] = [];
      let tags: string[] | undefined;

      for (const pHtml of pBlocks) {
        const plain = htmlToPlainText(pHtml);
        if (!plain) continue;
        if (plain.startsWith('「背景」') || /^Background[:：]/i.test(plain)) {
          whyNowParts.push(plain.replace(/^「背景」\s*|^Background[:：]\s*/i, '').trim());
          continue;
        }
        if (plain.startsWith('「影响」') || /^Impact[:：]/i.test(plain)) {
          whyNowParts.push(plain.replace(/^「影响」\s*|^Impact[:：]\s*/i, '').trim());
          continue;
        }
        if (plain.startsWith('「社区讨论」') || /^Community[:：]/i.test(plain)) {
          continue;
        }
        if (/^(?:标签|Tags)[:：]/i.test(plain)) {
          const parsedTags = plain
            .replace(/^(?:标签|Tags)[:：]\s*/i, '')
            .split(/[,，]/)
            .map((tg) => tg.trim().replace(/^#/, ''))
            .filter(Boolean)
            .slice(0, 4);
          if (parsedTags.length > 0) tags = parsedTags;
          continue;
        }
        if (pHtml.includes('·') && (pHtml.includes('社区讨论') || pHtml.includes('Discussion') || pHtml.includes('hackernews') || pHtml.includes('reddit') || pHtml.includes('rss'))) {
          const parts = plain.split('·').map((s) => s.trim()).filter(Boolean);
          if (parts[0]) sourceAttr = `Horizon · ${parts[0]}`.slice(0, 120);
          const hnMatch = /href\s*=\s*["'](https:\/\/news\.ycombinator\.com\/item\?id=\d+)["']/i.exec(pHtml);
          if (hnMatch) {
            discussionUrl = sanitizeArticleUrl(hnMatch[1]) ?? undefined;
          }
          continue;
        }
        if (!summary) {
          summary = plain;
        }
      }

      const externalKey = `horizon:daily:${canonicalizeFeedUrlKey(safeUrl) || safeUrl.slice(0, 300)}`;
      if (seenKeys.has(externalKey)) continue;
      seenKeys.add(externalKey);

      items.push({
        id: makeFeedItemId(externalKey),
        externalKey,
        subscriptionId: sub.id,
        subscriptionLabel: sub.label,
        provider: 'horizon',
        title: rawTitle.slice(0, 240),
        summary: summary.slice(0, 900),
        url: safeUrl,
        discussionUrl: discussionUrl ?? (digestUrl !== safeUrl ? digestUrl ?? undefined : undefined),
        author: '',
        sourceName: sourceAttr,
        publishedAt: entryPublishedAt,
        fetchedAt,
        score,
        whyNow: whyNowParts.length > 0 ? whyNowParts.join(' ').slice(0, 600) : undefined,
        tags,
        profileId: score !== undefined ? 'ai_creator' : undefined,
      });

      if (items.length >= MAX_ITEMS_PER_FEED) {
        return items;
      }
    }
  }

  return items;
}

function parseTelegramChannelHtml(
  htmlRaw: string,
  sub: FeedSubscriptionConfig,
  fetchedAt: string
): FeedArticleItem[] {
  const wraps = htmlRaw.split(/<div class="tgme_widget_message_wrap\b[^>]*>/i).slice(1);
  const channelTitleRaw = /<div class="tgme_channel_info_header_title"[^>]*>([\s\S]*?)<\/div>/i.exec(htmlRaw);
  const channelTitle = channelTitleRaw ? htmlToPlainText(channelTitleRaw[1]).slice(0, 80) : 'Telegram';
  const items: FeedArticleItem[] = [];

  for (const wrap of wraps.reverse()) {
    const postMatch = /\bdata-post\s*=\s*["']([^"']+)["']/i.exec(wrap);
    if (!postMatch) continue;
    const postSlug = postMatch[1].trim(); // e.g. zaihuapd/46030
    const tgPermalink = sanitizeArticleUrl(`https://t.me/${postSlug}`);
    if (!tgPermalink) continue;

    const timeMatch = /<time\b[^>]*datetime\s*=\s*["']([^"']+)["']/i.exec(wrap);
    const publishedAt = parseIsoDate(timeMatch ? timeMatch[1] : '');

    const textBlockMatch = /<div class="tgme_widget_message_text\b[^"]*"[^>]*>([\s\S]*?)<\/div>/i.exec(wrap);
    const msgHtml = textBlockMatch ? textBlockMatch[1] : '';
    const plain = htmlToPlainText(msgHtml);
    if (!plain) continue;

    // Extract first external non-Telegram link inside message if present
    let firstExternalUrl: string | null = null;
    const linkMatches = msgHtml.matchAll(/<a\b[^>]*href\s*=\s*["'](https?:\/\/[^"']+)["']/gi);
    for (const lm of linkMatches) {
      const candidate = sanitizeArticleUrl(decodeXmlEntities(lm[1]));
      if (!candidate) continue;
      try {
        const host = new URL(candidate).hostname.toLowerCase();
        if (host !== 't.me' && host !== 'telegram.me') {
          firstExternalUrl = candidate;
          break;
        }
      } catch {
        // ignore
      }
    }

    const lines = plain.split('\n').map((l) => l.trim()).filter(Boolean);
    const firstLine = (lines[0] || plain).replace(/^#+\s*/, '');
    const title = firstLine.length > 140 ? `${firstLine.slice(0, 137)}...` : firstLine;
    const summary = plain.slice(0, 900);
    const primaryUrl = firstExternalUrl ?? tgPermalink;
    const externalKey = `horizon:tg:${postSlug}`;

    items.push({
      id: makeFeedItemId(externalKey),
      externalKey,
      subscriptionId: sub.id,
      subscriptionLabel: sub.label,
      provider: 'horizon',
      title: title.slice(0, 240),
      summary,
      url: primaryUrl,
      discussionUrl: firstExternalUrl ? tgPermalink : undefined,
      author: '',
      sourceName: (channelTitle || 'Telegram · Zaihua').slice(0, 120),
      publishedAt,
      fetchedAt,
    });

    if (items.length >= MAX_ITEMS_PER_FEED) break;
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

  const expectXml =
    sub.provider !== 'hacker_news' &&
    sub.provider !== 'github_trending' &&
    !(sub.provider === 'horizon' && sub.section === 'telegram_zaihua');
  const res = await fetchFeedBody(targetUrl, expectXml, sub.provider === 'custom_rss');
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
            : sub.provider === 'horizon' && sub.section === 'daily_digest'
              ? parseHorizonDailyAtomItems(res.text, sub, fetchedAt)
              : sub.provider === 'horizon' && sub.section === 'telegram_zaihua'
                ? parseTelegramChannelHtml(res.text, sub, fetchedAt)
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
