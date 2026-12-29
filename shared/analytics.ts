export type AnalyticsDeviceType = 'desktop' | 'mobile' | 'tablet';

export interface AnalyticsSite {
  id: string;
  name: string;
  domain: string;
  siteKey: string;
  createdAt: string;
  updatedAt: string;
  visitors24h?: number;
  pageviews24h?: number;
}

export interface AnalyticsSummary {
  visitors: number;
  pageviews: number;
  avgDurationSec: number;
  bounceRate: number; // 0..100 integer percentage
}

export interface AnalyticsSeriesPoint {
  date: string; // YYYY-MM-DD
  visitors: number;
  pageviews: number;
}

export interface AnalyticsBreakdownItem {
  name: string;
  visitors: number;
  pageviews: number;
  country?: string;
  avgDurationSec?: number;
}

export interface AnalyticsStatsResponse {
  site: AnalyticsSite;
  range: { start: string; end: string };
  summary: AnalyticsSummary;
  series: AnalyticsSeriesPoint[];
  countries: AnalyticsBreakdownItem[];
  regions: AnalyticsBreakdownItem[];
  devices: AnalyticsBreakdownItem[];
  browsers: AnalyticsBreakdownItem[];
  oses: AnalyticsBreakdownItem[];
  pages: AnalyticsBreakdownItem[];
  referrers: AnalyticsBreakdownItem[];
}

export interface ValidatedBeacon {
  type: 'pageview' | 'duration';
  siteKey: string;
  eventId: string;
  sessionId: string;
  path: string;
  referrerHost: string;
  durationSec: number;
  screenWidth: number | null;
}

export const ANALYTICS_MAX_DURATION_SEC = 7200; // cap at 2h per pageview
export const ANALYTICS_RETENTION_DAYS = 90;

export function generateSiteKey(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `pr_${hex}`;
}

export function normalizeSiteDomain(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let value = raw.trim().toLowerCase();
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) {
    try {
      value = new URL(value).hostname.toLowerCase();
    } catch {
      return null;
    }
  } else {
    value = value.split('/')[0].split('?')[0].split('#')[0].split(':')[0];
  }
  value = value.replace(/\.+$/, '');
  if (value.startsWith('www.')) {
    value = value.slice(4);
  }
  if (value === 'localhost' || value === '127.0.0.1') {
    return value;
  }
  // Require a valid public-looking hostname (at least one dot, RFC-safe labels)
  if (
    value.length > 253 ||
    !value.includes('.') ||
    !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(value)
  ) {
    return null;
  }
  return value;
}

export function isOriginAllowedForSite(originHeader: string | null | undefined, siteDomain: string): boolean {
  if (!originHeader || typeof originHeader !== 'string') return false;
  let parsed: URL;
  try {
    parsed = new URL(originHeader.trim());
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
  const host = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  const cleanDomain = siteDomain.toLowerCase().replace(/\.+$/, '');
  if (cleanDomain === 'localhost' || cleanDomain === '127.0.0.1') {
    return host === 'localhost' || host === '127.0.0.1';
  }
  return host === cleanDomain || host.endsWith(`.${cleanDomain}`);
}

export function sanitizeSiteName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (clean.length < 1 || clean.length > 80) return null;
  return clean;
}

export function sanitizePath(raw: unknown): string {
  if (typeof raw !== 'string') return '/';
  let value = raw.trim();
  if (!value) return '/';
  try {
    if (/^https?:\/\//i.test(value)) {
      value = new URL(value).pathname;
    }
  } catch {
    // keep raw path cleanup below
  }
  value = value.split('?')[0].split('#')[0];
  if (!value.startsWith('/')) value = `/${value}`;
  value = value.replace(/\/{2,}/g, '/');
  if (value.length > 1) value = value.replace(/\/+$/, '');
  return value.slice(0, 200) || '/';
}

export function sanitizeReferrerHost(raw: unknown, siteDomain: string): string {
  if (typeof raw !== 'string' || !raw.trim()) return '';
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    return '';
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '').replace(/\.+$/, '');
  const cleanSite = siteDomain.toLowerCase().replace(/^www\./, '').replace(/\.+$/, '');
  if (!host || host === cleanSite || host.endsWith(`.${cleanSite}`)) return '';
  return host.slice(0, 120);
}

function sanitizeTrackingId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const clean = raw.trim();
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(clean)) return null;
  return clean;
}

export function validateBeaconPayload(raw: unknown): { ok: true; data: ValidatedBeacon } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Invalid beacon payload.' };
  }
  const obj = raw as Record<string, unknown>;
  const type = obj.t === 'd' || obj.type === 'duration' ? 'duration' : obj.t === 'p' || obj.type === 'pageview' ? 'pageview' : null;
  if (!type) {
    return { ok: false, error: 'Invalid beacon type.' };
  }
  const siteKey = typeof obj.k === 'string' ? obj.k.trim() : typeof obj.siteKey === 'string' ? obj.siteKey.trim() : '';
  if (!/^pr_[a-f0-9]{12,32}$/.test(siteKey)) {
    return { ok: false, error: 'Invalid site key.' };
  }
  const eventId = sanitizeTrackingId(obj.e ?? obj.eventId);
  const sessionId = sanitizeTrackingId(obj.s ?? obj.sessionId);
  if (!eventId || !sessionId) {
    return { ok: false, error: 'Invalid tracking IDs.' };
  }
  const rawDuration = Number(obj.d ?? obj.durationSec ?? 0);
  const durationSec = Number.isFinite(rawDuration)
    ? Math.max(0, Math.min(ANALYTICS_MAX_DURATION_SEC, Math.round(rawDuration)))
    : 0;
  const rawScreen = Number(obj.w ?? obj.screenWidth);
  const screenWidth = Number.isFinite(rawScreen) && rawScreen > 0 && rawScreen < 20000 ? Math.round(rawScreen) : null;

  return {
    ok: true,
    data: {
      type,
      siteKey,
      eventId,
      sessionId,
      path: sanitizePath(obj.p ?? obj.path),
      referrerHost: typeof (obj.r ?? obj.referrer) === 'string' ? String(obj.r ?? obj.referrer).slice(0, 500) : '',
      durationSec,
      screenWidth,
    },
  };
}

export function isBotUserAgent(ua: string): boolean {
  if (!ua) return true;
  return /bot|crawler|spider|slurp|bingpreview|mediapartners|facebookexternalhit|whatsapp|telegrambot|slackbot|discordbot|headlesschrome|lighthouse|pingdom|uptimerobot|curl\/|wget\/|python-requests|go-http-client|axios\//i.test(
    ua
  );
}

export function parseUserAgent(
  ua: string,
  screenWidth?: number | null
): { deviceType: AnalyticsDeviceType; browser: string; os: string } {
  const s = ua || '';
  let deviceType: AnalyticsDeviceType = 'desktop';
  if (/ipad|tablet|playbook|silk|(android(?!.*mobile))/i.test(s)) {
    deviceType = 'tablet';
  } else if (/mobile|iphone|ipod|android|blackberry|iemobile|opera mini|windows phone/i.test(s)) {
    deviceType = 'mobile';
  } else if (screenWidth != null) {
    if (screenWidth < 640) deviceType = 'mobile';
    else if (screenWidth < 1024) deviceType = 'tablet';
  }

  let browser = 'Other';
  if (/MicroMessenger/i.test(s)) browser = 'WeChat';
  else if (/Edg\//i.test(s)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(s)) browser = 'Opera';
  else if (/SamsungBrowser/i.test(s)) browser = 'Samsung';
  else if (/Firefox\/|FxiOS/i.test(s)) browser = 'Firefox';
  else if (/Chrome\/|CriOS/i.test(s)) browser = 'Chrome';
  else if (/Safari\//i.test(s)) browser = 'Safari';

  let os = 'Other';
  if (/iPhone|iPad|iPod/i.test(s)) os = 'iOS';
  else if (/Android/i.test(s)) os = 'Android';
  else if (/Windows/i.test(s)) os = 'Windows';
  else if (/CrOS/i.test(s)) os = 'ChromeOS';
  else if (/Mac OS X|Macintosh/i.test(s)) os = 'macOS';
  else if (/Linux/i.test(s)) os = 'Linux';

  return { deviceType, browser, os };
}

export function resolveGeoFromRequest(
  cf: { country?: unknown; region?: unknown; city?: unknown } | undefined | null,
  headerGetter: (name: string) => string | null | undefined
): { country: string; region: string; city: string } {
  const rawCountry = String(cf?.country || headerGetter('cf-ipcountry') || 'XX').trim().toUpperCase();
  const country = /^[A-Z]{2}$/.test(rawCountry) ? rawCountry : 'XX';
  const rawRegion = String(cf?.region || headerGetter('cf-region') || '').trim().slice(0, 80);
  const rawCity = String(cf?.city || headerGetter('cf-ipcity') || '').trim().slice(0, 80);
  return { country, region: rawRegion, city: rawCity };
}

function isValidDateKey(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00.000Z`));
}

export function normalizeAnalyticsRange(
  startParam: string | null | undefined,
  endParam: string | null | undefined
): { start: string; end: string; startIso: string; endIsoExclusive: string; days: string[] } {
  const now = new Date();
  const todayKey = now.toISOString().slice(0, 10);
  const defaultStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 6))
    .toISOString()
    .slice(0, 10);

  let start = startParam && isValidDateKey(startParam) ? startParam : defaultStart;
  let end = endParam && isValidDateKey(endParam) ? endParam : todayKey;
  if (start > end) {
    [start, end] = [end, start];
  }

  const startMs = Date.parse(`${start}T00:00:00.000Z`);
  let endMs = Date.parse(`${end}T00:00:00.000Z`);
  const maxSpanMs = 365 * 86_400_000;
  if (endMs - startMs > maxSpanMs) {
    endMs = startMs + maxSpanMs;
    end = new Date(endMs).toISOString().slice(0, 10);
  }

  const days: string[] = [];
  for (let ms = startMs; ms <= endMs; ms += 86_400_000) {
    days.push(new Date(ms).toISOString().slice(0, 10));
  }
  return {
    start,
    end,
    startIso: `${start}T00:00:00.000Z`,
    endIsoExclusive: new Date(endMs + 86_400_000).toISOString(),
    days,
  };
}

export interface AnalyticsEventRow {
  session_id: string;
  path: string;
  referrer_host: string;
  country: string;
  region: string;
  city: string;
  device_type: string;
  browser: string;
  os: string;
  duration_sec: number;
  created_at: string;
}

export function buildAnalyticsStats(
  site: AnalyticsSite,
  range: { start: string; end: string; days: string[] },
  rows: AnalyticsEventRow[]
): AnalyticsStatsResponse {
  const uniqueSessions = new Set<string>();
  const sessionPageCount = new Map<string, number>();
  const sessionDurationSum = new Map<string, number>();

  const dayMap = new Map<string, { visitors: Set<string>; pageviews: number }>();
  for (const d of range.days) {
    dayMap.set(d, { visitors: new Set(), pageviews: 0 });
  }

  const countryMap = new Map<string, { visitors: Set<string>; pageviews: number }>();
  const regionMap = new Map<string, { country: string; visitors: Set<string>; pageviews: number }>();
  const deviceMap = new Map<string, { visitors: Set<string>; pageviews: number }>();
  const browserMap = new Map<string, { visitors: Set<string>; pageviews: number }>();
  const osMap = new Map<string, { visitors: Set<string>; pageviews: number }>();
  const pageMap = new Map<string, { visitors: Set<string>; pageviews: number; durationSum: number }>();
  const referrerMap = new Map<string, { visitors: Set<string>; pageviews: number }>();

  const bump = (map: Map<string, { visitors: Set<string>; pageviews: number }>, key: string, sid: string) => {
    let entry = map.get(key);
    if (!entry) {
      entry = { visitors: new Set(), pageviews: 0 };
      map.set(key, entry);
    }
    entry.visitors.add(sid);
    entry.pageviews += 1;
  };

  for (const row of rows) {
    const sid = row.session_id;
    const dur = Math.max(0, Math.min(ANALYTICS_MAX_DURATION_SEC, Math.round(Number(row.duration_sec) || 0)));
    uniqueSessions.add(sid);
    sessionPageCount.set(sid, (sessionPageCount.get(sid) || 0) + 1);
    sessionDurationSum.set(sid, (sessionDurationSum.get(sid) || 0) + dur);

    const dayKey = String(row.created_at || '').slice(0, 10);
    const dayBucket = dayMap.get(dayKey);
    if (dayBucket) {
      dayBucket.visitors.add(sid);
      dayBucket.pageviews += 1;
    }

    const country = row.country || 'XX';
    bump(countryMap, country, sid);

    const regionLabel = row.region || row.city || (country === 'XX' ? 'Unknown' : country);
    const regionKey = `${country}::${regionLabel}`;
    let rEntry = regionMap.get(regionKey);
    if (!rEntry) {
      rEntry = { country, visitors: new Set(), pageviews: 0 };
      regionMap.set(regionKey, rEntry);
    }
    rEntry.visitors.add(sid);
    rEntry.pageviews += 1;

    bump(deviceMap, row.device_type || 'desktop', sid);
    bump(browserMap, row.browser || 'Other', sid);
    bump(osMap, row.os || 'Other', sid);

    const pagePath = row.path || '/';
    let pEntry = pageMap.get(pagePath);
    if (!pEntry) {
      pEntry = { visitors: new Set(), pageviews: 0, durationSum: 0 };
      pageMap.set(pagePath, pEntry);
    }
    pEntry.visitors.add(sid);
    pEntry.pageviews += 1;
    pEntry.durationSum += dur;

    bump(referrerMap, row.referrer_host || 'Direct', sid);
  }

  const totalVisitors = uniqueSessions.size;
  const totalPageviews = rows.length;
  let bounced = 0;
  let totalSessionDuration = 0;
  for (const sid of uniqueSessions) {
    const pages = sessionPageCount.get(sid) || 0;
    const dur = sessionDurationSum.get(sid) || 0;
    totalSessionDuration += dur;
    if (pages <= 1 && dur < 10) {
      bounced += 1;
    }
  }

  const toSortedList = (
    map: Map<string, { visitors: Set<string>; pageviews: number }>,
    limit: number
  ): AnalyticsBreakdownItem[] =>
    Array.from(map.entries())
      .map(([name, v]) => ({ name, visitors: v.visitors.size, pageviews: v.pageviews }))
      .sort((a, b) => b.visitors - a.visitors || b.pageviews - a.pageviews)
      .slice(0, limit);

  return {
    site,
    range: { start: range.start, end: range.end },
    summary: {
      visitors: totalVisitors,
      pageviews: totalPageviews,
      avgDurationSec: totalVisitors > 0 ? Math.round(totalSessionDuration / totalVisitors) : 0,
      bounceRate: totalVisitors > 0 ? Math.round((bounced / totalVisitors) * 100) : 0,
    },
    series: range.days.map((date) => {
      const entry = dayMap.get(date);
      return {
        date,
        visitors: entry ? entry.visitors.size : 0,
        pageviews: entry ? entry.pageviews : 0,
      };
    }),
    countries: toSortedList(countryMap, 12),
    regions: Array.from(regionMap.entries())
      .map(([key, v]) => ({
        name: key.slice(key.indexOf('::') + 2),
        country: v.country,
        visitors: v.visitors.size,
        pageviews: v.pageviews,
      }))
      .sort((a, b) => b.visitors - a.visitors || b.pageviews - a.pageviews)
      .slice(0, 12),
    devices: toSortedList(deviceMap, 6),
    browsers: toSortedList(browserMap, 8),
    oses: toSortedList(osMap, 8),
    pages: Array.from(pageMap.entries())
      .map(([name, v]) => ({
        name,
        visitors: v.visitors.size,
        pageviews: v.pageviews,
        avgDurationSec: v.pageviews > 0 ? Math.round(v.durationSum / v.pageviews) : 0,
      }))
      .sort((a, b) => b.pageviews - a.pageviews || b.visitors - a.visitors)
      .slice(0, 12),
    referrers: toSortedList(referrerMap, 12),
  };
}

