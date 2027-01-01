import { isSupportedPlatform, type SupportedPlatform } from './defaultSelectors';

export type AiAssistAction = 'generate' | 'rewrite' | 'shorten' | 'adapt' | 'translate';
export type AiProviderId = 'deepseek' | 'openai' | 'claude' | 'gemini' | 'custom';

export const AI_PROVIDER_IDS: AiProviderId[] = ['deepseek', 'openai', 'claude', 'gemini', 'custom'];

export const AI_PROVIDER_PRESETS: Record<
  AiProviderId,
  {
    label: string;
    defaultModel: string;
    endpointUrl: string;
    suggestedModels: string[];
  }
> = {
  deepseek: {
    label: 'DeepSeek',
    defaultModel: 'deepseek-flash',
    endpointUrl: 'https://api.deepseek.com/chat/completions',
    suggestedModels: ['deepseek-flash', 'deepseek-chat'],
  },
  openai: {
    label: 'OpenAI',
    defaultModel: 'gpt-4o-mini',
    endpointUrl: 'https://api.openai.com/v1/chat/completions',
    suggestedModels: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1'],
  },
  claude: {
    label: 'Anthropic Claude',
    defaultModel: 'claude-sonnet-4-5',
    endpointUrl: 'https://api.anthropic.com/v1/messages',
    suggestedModels: [
      'claude-sonnet-4-5',
      'claude-haiku-4-5',
      'claude-opus-4-5',
      'claude-3-7-sonnet-latest',
    ],
  },
  gemini: {
    label: 'Google Gemini',
    defaultModel: 'gemini-2.5-flash',
    endpointUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    suggestedModels: ['gemini-2.5-flash', 'gemini-2.5-pro'],
  },
  custom: {
    label: 'Custom (OpenAI-Compatible)',
    defaultModel: 'deepseek-chat',
    endpointUrl: '',
    suggestedModels: [],
  },
};

export interface AiSettingsPublic {
  configured: boolean;
  provider: AiProviderId;
  baseUrl: string;
  model: string;
  hasApiKey: boolean;
  apiKeyMasked: string | null;
  updatedAt: string | null;
}

export interface ValidatedAiSettingsInput {
  provider: AiProviderId;
  baseUrl: string;
  model: string;
  apiKey?: string;
  clearApiKey: boolean;
}

export interface AiAssistInput {
  action: AiAssistAction;
  title: string;
  body: string;
  instruction: string;
  targetLanguage: string;
  platform: SupportedPlatform | 'general';
  titleLimit: number | null;
  bodyLimit: number | null;
  totalLimit?: number | null;
  targetUrl?: string;
  hashtags: string[];
  sourceContext?: string;
}

export interface AiAssistOutput {
  title: string;
  body: string;
  hashtags: string[];
  model: string;
}

export const DEFAULT_DEEPSEEK_MODEL = AI_PROVIDER_PRESETS.deepseek.defaultModel;
export const DEFAULT_AI_PROVIDER: AiProviderId = 'deepseek';
export const DEFAULT_AI_ENDPOINT_URL = AI_PROVIDER_PRESETS.deepseek.endpointUrl;

export function isAiProviderId(value: unknown): value is AiProviderId {
  return typeof value === 'string' && AI_PROVIDER_IDS.includes(value as AiProviderId);
}

export function defaultAiSettingsPublic(): AiSettingsPublic {
  return {
    configured: false,
    provider: DEFAULT_AI_PROVIDER,
    baseUrl: DEFAULT_AI_ENDPOINT_URL,
    model: DEFAULT_DEEPSEEK_MODEL,
    hasApiKey: false,
    apiKeyMasked: null,
    updatedAt: null,
  };
}

function isDisallowedIpv4(host: string): boolean {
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
  if (a >= 224) return true;
  return false;
}

function isDisallowedHostname(rawHost: string): boolean {
  const host = rawHost.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.home.arpa') ||
    host === 'metadata.google.internal'
  ) {
    return true;
  }
  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) {
    return true;
  }
  if (isDisallowedIpv4(host)) {
    return true;
  }
  if (host.includes(':')) {
    // Reject all literal IPv6 endpoints for custom AI URLs (loopback ::1, ULA fc00::/7, link-local fe80::/10, mapped IPv4)
    return true;
  }
  if (!host.includes('.')) {
    return true;
  }
  return false;
}

export function validateCustomAiEndpointUrl(
  raw: unknown
): { ok: true; url: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Custom endpoint URL is required.' };
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) {
    return { ok: false, error: 'Custom endpoint URL must be between 1 and 500 characters.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Enter a valid https:// endpoint URL.' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Custom AI endpoint URL must use https://.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Endpoint URL must not embed credentials.' };
  }
  if (isDisallowedHostname(parsed.hostname)) {
    return { ok: false, error: 'Endpoint host must be a public domain name.' };
  }
  return { ok: true, url: parsed.toString() };
}

export function validateAiSettingsInput(
  raw: unknown
): { ok: true; data: ValidatedAiSettingsInput } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Invalid JSON request body.' };
  }
  const obj = raw as Record<string, unknown>;
  const provider: AiProviderId = isAiProviderId(obj.provider) ? obj.provider : 'deepseek';
  if (obj.provider !== undefined && !isAiProviderId(obj.provider)) {
    return { ok: false, error: 'Unsupported AI provider.' };
  }

  const rawModel = typeof obj.model === 'string' ? obj.model.replace(/[\u0000-\u001f\u007f]+/g, '').trim() : '';
  if (!rawModel || rawModel.length > 120) {
    return { ok: false, error: 'Model ID must be between 1 and 120 characters.' };
  }
  if (/\s/.test(rawModel)) {
    return { ok: false, error: 'Model ID must not contain spaces.' };
  }

  let baseUrl = AI_PROVIDER_PRESETS[provider].endpointUrl;
  if (provider === 'custom') {
    const validatedUrl = validateCustomAiEndpointUrl(obj.baseUrl);
    if (!validatedUrl.ok) {
      return { ok: false, error: validatedUrl.error };
    }
    baseUrl = validatedUrl.url;
  }

  let apiKey: string | undefined;
  if (typeof obj.apiKey === 'string') {
    const trimmedKey = obj.apiKey.trim();
    if (trimmedKey.length > 0) {
      if (trimmedKey.length > 500 || /[\u0000-\u001f\u007f\s]/.test(trimmedKey)) {
        return { ok: false, error: 'API key format is invalid.' };
      }
      apiKey = trimmedKey;
    }
  } else if (obj.apiKey !== undefined && obj.apiKey !== null) {
    return { ok: false, error: 'API key must be a string.' };
  }

  const clearApiKey = obj.clearApiKey === true;

  return {
    ok: true,
    data: {
      provider,
      baseUrl,
      model: rawModel,
      apiKey,
      clearApiKey,
    },
  };
}

const VALID_ACTIONS = new Set<AiAssistAction>([
  'generate',
  'rewrite',
  'shorten',
  'adapt',
  'translate',
]);

export const NO_TITLE_PLATFORMS = new Set<SupportedPlatform>([
  'x',
  'facebook',
  'instagram',
  'tiktok',
]);

export function platformUsesTitle(platform: SupportedPlatform | 'general'): boolean {
  return platform === 'general' || !NO_TITLE_PLATFORMS.has(platform);
}

const PLATFORM_GUIDANCE: Record<SupportedPlatform | 'general', string> = {
  general: 'Clear, engaging cross-platform social writing with crisp paragraph spacing and a standalone title.',
  x: 'X (Twitter): NO separate title field (always return "title": ""). Punchy hook at the start of "body", concise scannable lines, conversational tone, strictly <= 280 weighted units TOTAL (body + appended URL + appended #hashtags + blank lines; ASCII = 1, CJK/emoji = 2, each URL = 23 via t.co), 1-3 concise hashtags.',
  linkedin: 'LinkedIn: crisp standalone headline/title plus strong opening hook line in "body", structured readable paragraphs or short bullet points, thoughtful professional takeaway, 3-5 relevant hashtags.',
  facebook: 'Facebook: NO separate title field (always return "title": ""). Warm conversational storytelling inside "body", clear question or CTA for engagement.',
  instagram: 'Instagram: NO separate title field (always return "title": ""). Vivid caption opening inside "body", clean line breaks, relatable storytelling, 3-8 hashtags at the end.',
  tiktok: 'TikTok: NO separate title field (always return "title": ""). Energetic short caption/hook paired with concise keywords and 3-5 relevant hashtags.',
  reddit: 'Reddit: authentic, non-promotional community title (specific, factual, zero clickbait) plus concrete body insights in clean Markdown, no hashtags.',
  xiaohongshu: '小红书 (Xiaohongshu): punchy, curiosity-sparking standalone title <= 20 chars, relatable first-person sharing tone in "body", scannable emoji/bullet structure, 3-6 #tags.',
  douyin: '抖音 (Douyin): crisp short standalone title <= 30 chars, conversational spoken rhythm in "body", 2-5 topic tags.',
  bilibili: 'Bilibili (B站): community-native concise standalone title <= 80 chars and clear summary/highlights in "body" for viewers.',
  wechat_mp: '微信公众号 (WeChat Official Account): compelling standalone editorial article title <= 64 chars (separate from "body") and clean plain-text DOCX-style article body with clear plain section headings, readable paragraph breaks, and thoughtful conclusion. Do NOT use any Markdown syntax (no ##, **, *, backticks, or [text](url) links).',
};

export function validateAiAssistRequest(raw: unknown):
  | { ok: true; data: AiAssistInput }
  | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Invalid JSON request body.' };
  }
  const obj = raw as Record<string, unknown>;
  const action = obj.action;
  if (typeof action !== 'string' || !VALID_ACTIONS.has(action as AiAssistAction)) {
    return { ok: false, error: 'Invalid action. Expected generate, rewrite, shorten, adapt, or translate.' };
  }

  const title = typeof obj.title === 'string' ? obj.title.trim().slice(0, 300) : '';
  const body = typeof obj.body === 'string' ? obj.body.trim().slice(0, 20000) : '';
  const instruction = typeof obj.instruction === 'string' ? obj.instruction.trim().slice(0, 800) : '';
  const sourceContext =
    typeof obj.sourceContext === 'string' ? obj.sourceContext.trim().slice(0, 12000) : '';
  const targetLanguage =
    typeof obj.targetLanguage === 'string'
      ? obj.targetLanguage.replace(/[\r\n\u0000-\u001f]+/g, ' ').trim().slice(0, 60)
      : '';

  if (action === 'translate' && !targetLanguage) {
    return { ok: false, error: 'targetLanguage is required for translation.' };
  }

  if (action === 'generate') {
    if (!title && !body && !instruction && !sourceContext) {
      return {
        ok: false,
        error: 'Provide a title, draft text, source materials/ideas, or prompt instruction to generate content.',
      };
    }
  } else if (!body && !title) {
    return { ok: false, error: 'Provide post text or a title to edit or translate.' };
  }

  const platform: SupportedPlatform | 'general' = isSupportedPlatform(obj.platform)
    ? obj.platform
    : 'general';

  const rawTitleLimit = typeof obj.titleLimit === 'number' && Number.isFinite(obj.titleLimit)
    ? Math.round(obj.titleLimit)
    : null;
  const titleLimit =
    rawTitleLimit !== null && rawTitleLimit >= 5 && rawTitleLimit <= 500 ? rawTitleLimit : null;

  const rawBodyLimit = typeof obj.bodyLimit === 'number' && Number.isFinite(obj.bodyLimit)
    ? Math.round(obj.bodyLimit)
    : null;
  const bodyLimit =
    rawBodyLimit !== null && rawBodyLimit >= 20 && rawBodyLimit <= 70000 ? rawBodyLimit : null;

  const rawTotalLimit = typeof obj.totalLimit === 'number' && Number.isFinite(obj.totalLimit)
    ? Math.round(obj.totalLimit)
    : null;
  const totalLimit =
    rawTotalLimit !== null && rawTotalLimit >= 20 && rawTotalLimit <= 70000 ? rawTotalLimit : null;

  const targetUrl =
    typeof obj.targetUrl === 'string' ? obj.targetUrl.trim().slice(0, 2000) : '';

  const hashtags = Array.isArray(obj.hashtags)
    ? obj.hashtags
        .filter((h): h is string => typeof h === 'string')
        .map((h) => h.trim().replace(/^#/, '').slice(0, 40))
        .filter(Boolean)
        .slice(0, 12)
    : [];

  return {
    ok: true,
    data: {
      action: action as AiAssistAction,
      title,
      body,
      instruction,
      targetLanguage,
      platform,
      titleLimit,
      bodyLimit,
      totalLimit,
      targetUrl,
      hashtags,
      sourceContext,
    },
  };
}

const AI_X_TCO_URL_LENGTH = 23;
const AI_URL_TOKEN_REGEX = /https?:\/\/[^\s)）\]】>"'，。！？；：、]+/gi;
const AI_COMBINED_EXTRAS_PLATFORMS = new Set<SupportedPlatform>([
  'x',
  'linkedin',
  'facebook',
  'instagram',
  'tiktok',
  'xiaohongshu',
  'douyin',
]);

function countPlainChars(text: string): number {
  return Array.from(text).length;
}

function getXWeightForCodePoint(codePoint: number): number {
  if (
    (codePoint >= 0x0000 && codePoint <= 0x10ff) ||
    (codePoint >= 0x2000 && codePoint <= 0x200d) ||
    (codePoint >= 0x2010 && codePoint <= 0x201f) ||
    (codePoint >= 0x2032 && codePoint <= 0x2037)
  ) {
    return 1;
  }
  return 2;
}

function countXWeightedText(text: string): number {
  if (!text) return 0;
  let total = 0;
  let lastIndex = 0;
  AI_URL_TOKEN_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = AI_URL_TOKEN_REGEX.exec(text)) !== null) {
    const before = text.slice(lastIndex, match.index);
    for (const ch of before) {
      total += getXWeightForCodePoint(ch.codePointAt(0) ?? 0);
    }
    total += AI_X_TCO_URL_LENGTH;
    lastIndex = match.index + match[0].length;
  }
  const rest = text.slice(lastIndex);
  for (const ch of rest) {
    total += getXWeightForCodePoint(ch.codePointAt(0) ?? 0);
  }
  return total;
}

function formatTagsForCount(hashtags: string[]): string {
  return hashtags
    .map((h) => String(h).replace(/^#/, '').trim())
    .filter(Boolean)
    .map((h) => `#${h}`)
    .join(' ');
}

function combinesExtras(platform: SupportedPlatform | 'general'): boolean {
  return platform !== 'general' && AI_COMBINED_EXTRAS_PLATFORMS.has(platform);
}

interface CombinedPostCount {
  totalCount: number;
  bodyCount: number;
  linkCount: number;
  hashtagCount: number;
  spacingCount: number;
  hasLinkAdded: boolean;
  hasHashtagsAdded: boolean;
  usesXCounting: boolean;
}

function measureCombinedPost(
  platform: SupportedPlatform | 'general',
  body: string,
  hashtags: string[],
  targetUrl?: string
): CombinedPostCount {
  const usesXCounting = platform === 'x';
  const countFn = usesXCounting ? countXWeightedText : countPlainChars;
  const trimmedBody = body.trim();
  if (!combinesExtras(platform)) {
    const bodyCount = countFn(trimmedBody);
    return {
      totalCount: bodyCount,
      bodyCount,
      linkCount: 0,
      hashtagCount: 0,
      spacingCount: 0,
      hasLinkAdded: false,
      hasHashtagsAdded: false,
      usesXCounting,
    };
  }
  const trimmedUrl = (targetUrl || '').trim();
  const hasLinkAdded = Boolean(trimmedUrl && !trimmedBody.includes(trimmedUrl));
  const tagLine = formatTagsForCount(hashtags);
  const hasHashtagsAdded = Boolean(tagLine);
  const parts: string[] = [];
  if (trimmedBody) parts.push(trimmedBody);
  if (hasLinkAdded) parts.push(trimmedUrl);
  if (hasHashtagsAdded) parts.push(tagLine);
  const combined = parts.join('\n\n');
  const bodyCount = countFn(trimmedBody);
  const linkCount = hasLinkAdded ? (usesXCounting ? AI_X_TCO_URL_LENGTH : countPlainChars(trimmedUrl)) : 0;
  const hashtagCount = hasHashtagsAdded ? countFn(tagLine) : 0;
  const totalCount = countFn(combined);
  const spacingCount = Math.max(0, totalCount - bodyCount - linkCount - hashtagCount);
  return {
    totalCount,
    bodyCount,
    linkCount,
    hashtagCount,
    spacingCount,
    hasLinkAdded,
    hasHashtagsAdded,
    usesXCounting,
  };
}

function trimToMaxCountCleanly(
  text: string,
  maxUnits: number,
  usesXCounting: boolean
): string {
  const trimmed = text.trim();
  if (!trimmed || maxUnits <= 0) return '';
  const countFn = usesXCounting ? countXWeightedText : countPlainChars;
  if (countFn(trimmed) <= maxUnits) return trimmed;

  // Walk to the hard character index that stays <= maxUnits without cutting inside a URL
  const chars = Array.from(trimmed);
  let cutIdx = chars.length;
  for (let i = chars.length; i >= 0; i -= 1) {
    const candidate = chars.slice(0, i).join('');
    if (countFn(candidate) <= maxUnits) {
      cutIdx = i;
      break;
    }
  }
  let rawSlice = chars.slice(0, cutIdx).join('');

  // Never leave a half-cut https:// URL at the tail
  const partialUrlMatch = /\s*https?:\/\/\S*$/.exec(rawSlice);
  if (partialUrlMatch && partialUrlMatch.index !== undefined) {
    const fullAtSamePos = trimmed.slice(partialUrlMatch.index).match(/^\s*(https?:\/\/\S+)/);
    if (fullAtSamePos && !rawSlice.endsWith(fullAtSamePos[1])) {
      rawSlice = rawSlice.slice(0, partialUrlMatch.index);
    }
  }

  const minAcceptable = Math.floor(rawSlice.length * 0.45);
  // 1. Prefer last complete sentence boundary
  const sentenceRe = /[.!?。！？…]+["'”’)\]]*(?=\s|$)|\n+/g;
  let bestSentenceEnd = -1;
  let sm: RegExpExecArray | null;
  while ((sm = sentenceRe.exec(rawSlice)) !== null) {
    const end = sm.index + sm[0].length;
    if (end >= minAcceptable) bestSentenceEnd = end;
  }
  if (bestSentenceEnd > 0) {
    return rawSlice.slice(0, bestSentenceEnd).trim();
  }

  // 2. Otherwise cut at last clause/word boundary (never mid-word)
  const boundaryRe = /[\s,;:，；：、]/g;
  let bestBoundary = -1;
  let bm: RegExpExecArray | null;
  while ((bm = boundaryRe.exec(rawSlice)) !== null) {
    if (bm.index >= minAcceptable) bestBoundary = bm.index;
  }
  const base = (bestBoundary > 0 ? rawSlice.slice(0, bestBoundary) : rawSlice)
    .replace(/[\s,;:，；：、\-—]+$/, '')
    .trim();
  if (!base) return '';
  const ellipsis = '…';
  if (countFn(`${base}${ellipsis}`) <= maxUnits) {
    return `${base}${ellipsis}`;
  }
  return base;
}

function fitOutputToLimits(
  input: AiAssistInput,
  output: { title: string; body: string; hashtags: string[] }
): { title: string; body: string; hashtags: string[] } {
  const usesTitle = platformUsesTitle(input.platform);
  const usesX = input.platform === 'x';
  const title = !usesTitle
    ? ''
    : input.titleLimit !== null
      ? trimToMaxCountCleanly(output.title, input.titleLimit, false)
      : output.title.slice(0, 300).trim();

  let body = output.body.trim();
  let hashtags = input.platform === 'reddit' ? [] : [...output.hashtags];

  const effectiveTotalLimit = combinesExtras(input.platform)
    ? input.totalLimit ?? input.bodyLimit
    : null;

  if (effectiveTotalLimit !== null) {
    let measured = measureCombinedPost(input.platform, body, hashtags, input.targetUrl);
    // Drop trailing hashtags one by one before ever truncating the body text
    while (measured.totalCount > effectiveTotalLimit && hashtags.length > 0) {
      hashtags.pop();
      measured = measureCombinedPost(input.platform, body, hashtags, input.targetUrl);
    }
    if (measured.totalCount > effectiveTotalLimit) {
      const overhead = measured.totalCount - measured.bodyCount;
      const availableBodyUnits = Math.max(0, effectiveTotalLimit - overhead);
      body = trimToMaxCountCleanly(body, availableBodyUnits, usesX);
    }
  } else if (input.bodyLimit !== null) {
    body = trimToMaxCountCleanly(body, input.bodyLimit, usesX);
  } else {
    body = body.slice(0, 25000);
  }

  return { title, body, hashtags };
}

function buildPrompts(input: AiAssistInput): { system: string; user: string } {
  const usesTitle = platformUsesTitle(input.platform);
  const includesExtras = combinesExtras(input.platform);
  const effectiveTotalLimit = includesExtras ? input.totalLimit ?? input.bodyLimit : null;
  const trimmedUrl = (input.targetUrl || '').trim();
  const usesX = input.platform === 'x';
  const urlWeight =
    trimmedUrl && includesExtras
      ? usesX
        ? AI_X_TCO_URL_LENGTH
        : countPlainChars(trimmedUrl)
      : 0;
  const limitLines: string[] = [];
  if (!usesTitle) {
    limitLines.push(
      `- This platform (${input.platform}) does NOT use a separate title: always return "title": "" (empty string) and put the opening hook directly inside "body".`
    );
  } else {
    limitLines.push(
      '- Craft, edit, and polish a separate platform-native "title" distinct from the body opening — do NOT copy the title verbatim as the first line of "body".'
    );
    if (input.titleLimit !== null) {
      limitLines.push(`- Title character limit: strictly <= ${input.titleLimit} characters.`);
    }
  }
  if (effectiveTotalLimit !== null) {
    const unitLabel = usesX ? 'weighted characters (ASCII/spaces = 1, CJK/emoji = 2, each URL = 23)' : 'characters';
    limitLines.push(
      `- COMBINED total limit: strictly <= ${effectiveTotalLimit} ${unitLabel} including "body", the appended link (if any), the appended "#hashtags" line, and blank-line separators ("\\n\\n"). Aim ~5-10% below the limit so sentences finish naturally without truncation.`
    );
    if (trimmedUrl) {
      limitLines.push(
        `- Separate Target URL that will be automatically appended to the final post (do NOT repeat it inside "body" unless placing it inline): ${trimmedUrl} (reserves ${urlWeight} ${usesX ? 'weighted chars via t.co' : 'chars'} + 2 newlines).`
      );
    }
    if (input.platform !== 'reddit') {
      limitLines.push(
        '- Separate "hashtags" array will be appended as "#tag1 #tag2" at the end of the post and COUNTS toward the combined limit. Keep hashtags concise (1-3 short tags on X) so the body stays strong and complete.'
      );
    }
    limitLines.push(
      '- Do NOT include #hashtags at the end of "body" — return them ONLY in the "hashtags" array so they are not duplicated.'
    );
  } else if (input.bodyLimit !== null) {
    limitLines.push(`- Body character limit: strictly <= ${input.bodyLimit} characters.`);
  }

  const system = [
    'You are an expert multilingual social media editor and translator inside a creator publishing workspace.',
    'Always return a single valid JSON object with exact keys: "title" (string), "body" (string), and "hashtags" (array of strings without # prefix).',
    'Preserve factual details, URLs, numbers, code blocks, and Markdown structure (headings, lists, quotes) unless compressing for a character limit.',
    'Every sentence in your output must end cleanly and naturally — never trail off mid-thought or exceed the limit.',
    'Do not wrap the JSON in markdown fences or add commentary outside the JSON object.',
  ].join(' ');

  const taskInstruction = (() => {
    switch (input.action) {
      case 'generate': {
        const langNote = input.targetLanguage
          ? ` Write the entire post (title, body, and hashtags) in ${input.targetLanguage}.`
          : '';
        return usesTitle
          ? `Generate a complete, ready-to-publish post draft with a tailored standalone title and body adapted to the target platform voice, formatting norms, and strictly within all character limits using the provided topic, source notes, title, or instructions.${langNote}`
          : `Generate a complete, ready-to-publish post draft adapted to the target platform voice, formatting norms, and strictly within the combined character limit using the provided topic, source notes, or instructions. Return "title": "" since this platform has no separate title field.${langNote}`;
      }
      case 'rewrite': {
        const langNote = input.targetLanguage
          ? ` Write and output the entire polished post (${usesTitle ? 'title, body, and hashtags' : 'body and hashtags'}) naturally in ${input.targetLanguage}.`
          : ' Preserve the original language unless a target language or instruction requests otherwise.';
        const tagNote =
          input.platform === 'reddit'
            ? ' Return "hashtags": [] for Reddit.'
            : ' Refine and return concise, relevant platform-native "hashtags" (without # prefix) that fit together with the body and Target URL inside the combined limit.';
        return usesTitle
          ? `Polish, adapt, and tighten the separate "title", "body", and "hashtags" for the target platform voice and formatting norms while strictly fitting within all character limits. Improve clarity, hook, structure, and natural flow while preserving the core meaning.${langNote}${tagNote}`
          : `Polish, adapt, and tighten the "body" and "hashtags" for the target platform voice and formatting norms while strictly fitting within the combined character limit (including Target URL and hashtags). Improve clarity, hook, structure, and natural flow while preserving the core meaning. Return "title": "".${langNote}${tagNote}`;
      }
      case 'shorten':
        return usesTitle
          ? 'Condense BOTH the title and body cleanly so the combined post (including Target URL and hashtags) fits comfortably within the platform character limits with complete sentences while keeping the strongest hook and key insights.'
          : 'Condense the post body (and trim/shorten hashtags if needed) cleanly so the combined post (including Target URL and hashtags) fits comfortably within the platform character limit with complete sentences while keeping the strongest hook and key insights. Return "title": "".';
      case 'adapt':
        return usesTitle
          ? 'Adapt BOTH a separate platform-native title and body specifically for the target platform voice, formatting norms, and strictly within character limits.'
          : 'Adapt the content specifically for the target platform voice, formatting norms, and strictly within the combined character limit. Return "title": "".';
      case 'translate':
        return usesTitle
          ? `Translate the title, body, and hashtags accurately and naturally into ${input.targetLanguage}, adapted for the target platform and strictly within all character limits. Preserve formatting (paragraphs, headings, bullet lists, blockquotes, code blocks, and URLs).`
          : `Translate the body and hashtags accurately and naturally into ${input.targetLanguage}, adapted for the target platform and strictly within the combined character limit. Preserve formatting (paragraphs, headings, bullet lists, blockquotes, code blocks, and URLs). Return "title": "".`;
    }
  })();

  const userParts = [
    `Action: ${input.action}`,
    `Task: ${taskInstruction}`,
    `Platform guidance: ${PLATFORM_GUIDANCE[input.platform]}`,
    ...(limitLines.length > 0 ? ['Hard constraints:', ...limitLines] : []),
    ...(input.targetLanguage ? [`Target language: ${input.targetLanguage}`] : []),
    ...(input.instruction ? [`User instruction: ${input.instruction}`] : []),
    ...(usesTitle
      ? [`Current title: ${input.title || '(none)'}`]
      : input.title
        ? [`Topic context (do NOT output as a separate title): ${input.title}`]
        : ['Current title: (not used on this platform)']),
    ...(trimmedUrl ? [`Separate Target URL (appended automatically if omitted from body): ${trimmedUrl}`] : []),
    `Current hashtags: ${input.hashtags.length > 0 ? input.hashtags.join(', ') : '(none)'}`,
    ...(input.sourceContext
      ? [
          'Source materials, feed highlights & ideas (synthesize accurately and preserve relevant facts and URLs):',
          input.sourceContext,
        ]
      : []),
    'Current body:',
    input.body || '(empty)',
  ];

  return { system, user: userParts.join('\n') };
}

function parseJsonResponse(
  rawContent: string,
  fallback: AiAssistInput
): { title: string; body: string; hashtags: string[] } {
  const trimmed = rawContent.trim();
  const candidates = [trimmed];
  const fencedMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fencedMatch?.[1]) {
    candidates.unshift(fencedMatch[1].trim());
  } else {
    const firstBrace = trimmed.indexOf('{');
    const lastBrace = trimmed.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
    }
  }

  for (const cand of candidates) {
    try {
      const parsed = JSON.parse(cand) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object') {
        const title =
          typeof parsed.title === 'string' && parsed.title.trim()
            ? parsed.title.trim()
            : fallback.title;
        const body =
          typeof parsed.body === 'string'
            ? parsed.body.trim()
            : fallback.body;
        const hashtags = Array.isArray(parsed.hashtags)
          ? parsed.hashtags
              .filter((h): h is string => typeof h === 'string')
              .map((h) => h.trim().replace(/^#/, '').slice(0, 40))
              .filter(Boolean)
              .slice(0, 12)
          : fallback.hashtags;
        if (body || title) {
          return { title, body, hashtags };
        }
      }
    } catch {
      // try next candidate
    }
  }

  return {
    title: fallback.title,
    body: trimmed || fallback.body,
    hashtags: fallback.hashtags,
  };
}

function resolveEndpointUrl(provider?: AiProviderId, baseUrl?: string): string {
  if (provider && provider !== 'custom') {
    return AI_PROVIDER_PRESETS[provider].endpointUrl;
  }
  const trimmed = baseUrl?.trim();
  if (trimmed) return trimmed;
  return DEFAULT_AI_ENDPOINT_URL;
}

const TRANSIENT_HTTP_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504, 520, 521, 522, 524]);

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sanitizeUpstreamError(raw: string, apiKey: string): string {
  let msg = raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (apiKey) {
    msg = msg.split(apiKey).join('[redacted]');
  }
  msg = msg
    .replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, 'Bearer [redacted]')
    .replace(/\bsk-[A-Za-z0-9_\-]{12,}\b/g, '[redacted]');
  return msg.slice(0, 260);
}

function extractOpenAiContent(choice: { message?: { content?: unknown } } | undefined): string {
  const content = choice?.message?.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && 'text' in part && typeof (part as { text?: unknown }).text === 'string') {
          return (part as { text: string }).text;
        }
        return '';
      })
      .join('');
  }
  return '';
}

function parseRetryAfterMs(headerVal: string | null): number | null {
  if (!headerVal) return null;
  const trimmed = headerVal.trim();
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(4_000, Math.round(seconds * 1_000));
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    const diff = dateMs - Date.now();
    if (diff > 0) return Math.min(4_000, diff);
  }
  return null;
}

function isRetryableNetworkError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  // Never retry request timeouts (AbortError) so slow endpoints fail fast instead of stacking waits.
  if (err.name === 'AbortError') return false;
  const msg = err.message.toLowerCase();
  return (
    msg.includes('fetch failed') ||
    msg.includes('network') ||
    msg.includes('econnreset') ||
    msg.includes('etimedout') ||
    msg.includes('socket') ||
    msg.includes('und_err') ||
    msg.includes('connection')
  );
}

function getEndpointHost(endpointUrl: string): string {
  try {
    return new URL(endpointUrl).hostname;
  } catch {
    return endpointUrl.slice(0, 80);
  }
}

interface ParsedProviderPayload {
  choices?: Array<{ message?: { content?: unknown; reasoning_content?: string }; finish_reason?: string }>;
  content?: Array<{ type?: string; text?: string }>;
  error?: { message?: string; type?: string; code?: string };
  message?: string;
  model?: string;
}

async function readProviderResponse(response: Response, apiKey: string): Promise<{
  payload: ParsedProviderPayload;
  rawText: string;
}> {
  const rawText = await response.text().catch(() => '');
  let payload: ParsedProviderPayload = {};
  if (rawText) {
    try {
      const parsed = JSON.parse(rawText) as unknown;
      if (parsed && typeof parsed === 'object') {
        payload = parsed as ParsedProviderPayload;
      }
    } catch {
      // Non-JSON response body (e.g. gateway HTML or plain text error)
    }
  }
  if (!payload.error?.message && !response.ok && rawText) {
    const snippet = sanitizeUpstreamError(rawText, apiKey);
    if (snippet) {
      payload.error = { message: snippet };
    }
  }
  return { payload, rawText };
}

export async function completeWithConfiguredAi(params: {
  apiKey?: string;
  model?: string;
  baseUrl?: string;
  provider?: AiProviderId;
  system: string;
  user: string;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  jsonMode?: boolean;
  maxRetries?: number;
}): Promise<
  | { ok: true; text: string; model: string }
  | { ok: false; status: number; error: string }
> {
  const apiKey = params.apiKey?.trim();
  if (!apiKey) {
    return {
      ok: false,
      status: 503,
      error: 'AI model API key is not configured. Open Settings → AI Model Setup to add your model and API key.',
    };
  }

  const provider = params.provider ?? DEFAULT_AI_PROVIDER;
  const endpointUrl = resolveEndpointUrl(provider, params.baseUrl);
  const endpointHost = getEndpointHost(endpointUrl);
  const model = params.model?.trim() || AI_PROVIDER_PRESETS[provider].defaultModel || DEFAULT_DEEPSEEK_MODEL;
  const contextTag = `${provider}/${model} @ ${endpointHost}`;
  const baseTemperature = params.temperature ?? 0.3;
  const timeoutMs = params.timeoutMs ?? 25_000;
  const maxRetries = Math.max(0, Math.min(1, params.maxRetries ?? 1));

  const lowerModel = model.toLowerCase();
  const isDeepSeekTarget =
    provider === 'deepseek' ||
    (provider === 'custom' &&
      (endpointUrl.toLowerCase().includes('deepseek') || lowerModel.includes('deepseek')));
  let includeDisableThinking = isDeepSeekTarget && !lowerModel.includes('reasoner');
  let includeReasoningEffortNone = provider === 'gemini' && lowerModel.includes('gemini-2.5-flash');
  let includeResponseFormat = params.jsonMode !== false && provider !== 'claude';
  let includeTemperature = true;
  let useMaxCompletionTokens = false;
  let currentMaxTokens = params.maxTokens ?? 2048;
  let paramFallbackAttempts = 0;

  const sendSingleRequest = async (): Promise<{
    response: Response;
    payload: ParsedProviderPayload;
    rawText: string;
  }> => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    try {
      let response: Response;
      if (provider === 'claude') {
        const claudeBody: Record<string, unknown> = {
          model,
          max_tokens: currentMaxTokens,
          system: params.system,
          messages: [{ role: 'user', content: params.user }],
        };
        if (includeTemperature) {
          claudeBody.temperature = baseTemperature;
        }
        response = await fetch(endpointUrl, {
          method: 'POST',
          signal: controller.signal,
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify(claudeBody),
        });
      } else {
        const bodyPayload: Record<string, unknown> = {
          model,
          messages: [
            { role: 'system', content: params.system },
            { role: 'user', content: params.user },
          ],
        };
        if (useMaxCompletionTokens) {
          bodyPayload.max_completion_tokens = currentMaxTokens;
        } else {
          bodyPayload.max_tokens = currentMaxTokens;
        }
        if (includeTemperature) {
          bodyPayload.temperature = baseTemperature;
        }
        if (includeResponseFormat) {
          bodyPayload.response_format = { type: 'json_object' };
        }
        if (includeDisableThinking) {
          bodyPayload.thinking = { type: 'disabled' };
        } else if (includeReasoningEffortNone) {
          bodyPayload.reasoning_effort = 'none';
        }

        response = await fetch(endpointUrl, {
          method: 'POST',
          signal: controller.signal,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify(bodyPayload),
        });
      }

      const { payload, rawText } = await readProviderResponse(response, apiKey);
      return { response, payload, rawText };
    } finally {
      clearTimeout(timeoutId);
    }
  };

  let retryAttempt = 0;
  let emptyLengthRetried = false;

  while (true) {
    try {
      const { response, payload, rawText: httpBodyText } = await sendSingleRequest();

      if (response.status === 401 || response.status === 403) {
        const reason = sanitizeUpstreamError(payload?.error?.message || payload?.message || '', apiKey);
        return {
          ok: false,
          status: 502,
          error: `AI authentication failed [HTTP ${response.status} · ${contextTag}]${reason ? `: ${reason}` : ' — check your API key in Settings.'}`,
        };
      }

      // Handle parameter incompatibilities (e.g. response_format, thinking, reasoning_effort, max_tokens vs max_completion_tokens, temperature)
      if ((response.status === 400 || response.status === 422) && paramFallbackAttempts < 4) {
        const errLower = String(payload?.error?.message || payload?.message || '').toLowerCase();
        let adjusted = false;
        if (
          includeDisableThinking &&
          (errLower.includes('thinking') || errLower.includes('unknown field') || errLower.includes('unrecognized'))
        ) {
          includeDisableThinking = false;
          adjusted = true;
        } else if (
          includeReasoningEffortNone &&
          (errLower.includes('reasoning_effort') || errLower.includes('reasoning') || errLower.includes('unknown field'))
        ) {
          includeReasoningEffortNone = false;
          adjusted = true;
        } else if (
          includeResponseFormat &&
          (errLower.includes('response_format') ||
            errLower.includes('json_object') ||
            errLower.includes('json mode') ||
            errLower.includes('structured output'))
        ) {
          includeResponseFormat = false;
          adjusted = true;
        } else if (
          provider !== 'claude' &&
          !useMaxCompletionTokens &&
          errLower.includes('max_completion_tokens')
        ) {
          useMaxCompletionTokens = true;
          adjusted = true;
        } else if (
          includeTemperature &&
          errLower.includes('temperature') &&
          (errLower.includes('unsupported') ||
            errLower.includes('not support') ||
            errLower.includes('only the default') ||
            errLower.includes('invalid'))
        ) {
          includeTemperature = false;
          adjusted = true;
        }
        if (adjusted) {
          paramFallbackAttempts += 1;
          continue;
        }
      }

      if (TRANSIENT_HTTP_STATUSES.has(response.status) && retryAttempt < maxRetries) {
        const retryAfter = parseRetryAfterMs(response.headers.get('retry-after'));
        const delayMs = Math.min(2_000, retryAfter ?? Math.round(600 + Math.random() * 250));
        retryAttempt += 1;
        await sleep(delayMs);
        continue;
      }

      if (response.status === 429) {
        const reason = sanitizeUpstreamError(payload?.error?.message || payload?.message || '', apiKey);
        return {
          ok: false,
          status: 429,
          error: `AI rate limit [HTTP 429 · ${contextTag}]${reason ? `: ${reason}` : ' — wait a few seconds and try again.'}`,
        };
      }

      if (!response.ok) {
        const detail = sanitizeUpstreamError(
          payload?.error?.message || payload?.message || httpBodyText || '',
          apiKey
        );
        return {
          ok: false,
          status: response.status >= 400 && response.status < 600 ? response.status : 502,
          error: `AI request failed [HTTP ${response.status} · ${contextTag}]${detail ? `: ${detail}` : ''}`,
        };
      }

      const rawText =
        provider === 'claude'
          ? Array.isArray(payload?.content)
            ? payload.content
                .filter((block) => block?.type === 'text' && typeof block.text === 'string')
                .map((block) => block.text)
                .join('')
            : ''
          : extractOpenAiContent(payload?.choices?.[0]);

      if (typeof rawText !== 'string' || !rawText.trim()) {
        const choice = payload?.choices?.[0];
        const finishReason = choice?.finish_reason || 'unknown';
        const hasReasoningOnly = Boolean(
          typeof choice?.message?.reasoning_content === 'string' &&
            choice.message.reasoning_content.trim()
        );
        if (finishReason === 'length' && !emptyLengthRetried && currentMaxTokens < 4096) {
          emptyLengthRetried = true;
          currentMaxTokens = Math.min(4096, currentMaxTokens * 2);
          continue;
        }
        const bodyHint =
          !payload.choices && !payload.content && httpBodyText
            ? `; raw: ${sanitizeUpstreamError(httpBodyText, apiKey).slice(0, 120)}`
            : '';
        return {
          ok: false,
          status: 502,
          error: `AI returned empty output [HTTP ${response.status} · ${contextTag} · finish_reason: ${finishReason}${hasReasoningOnly ? ' · reasoning_only' : ''}]${bodyHint}`,
        };
      }

      return {
        ok: true,
        text: rawText,
        model: payload.model || model,
      };
    } catch (err) {
      if (retryAttempt < maxRetries && isRetryableNetworkError(err)) {
        retryAttempt += 1;
        await sleep(600);
        continue;
      }
      const isAbort = err instanceof Error && err.name === 'AbortError';
      const detail = err instanceof Error ? sanitizeUpstreamError(err.message, apiKey) : '';
      return {
        ok: false,
        status: isAbort ? 504 : 502,
        error: isAbort
          ? `AI request timed out after ${Math.round(timeoutMs / 1000)}s [${contextTag}]. Try a faster model or shorter text.`
          : `Unable to reach AI provider [${contextTag}]${detail ? `: ${detail}` : ''}`,
      };
    }
  }
}

export async function runDeepSeekAiAssist(params: {
  apiKey?: string;
  model?: string;
  baseUrl?: string;
  provider?: AiProviderId;
  input: AiAssistInput;
}): Promise<
  | { ok: true; result: AiAssistOutput }
  | { ok: false; status: number; error: string }
> {
  const { system, user } = buildPrompts(params.input);
  const completed = await completeWithConfiguredAi({
    apiKey: params.apiKey,
    model: params.model,
    baseUrl: params.baseUrl,
    provider: params.provider,
    system,
    user,
    temperature: params.input.action === 'translate' ? 0.2 : 0.6,
    maxTokens: 2048,
    timeoutMs: 25_000,
    jsonMode: true,
    maxRetries: 1,
  });

  if (!completed.ok) {
    return completed;
  }

  let parsed = parseJsonResponse(completed.text, params.input);
  let activeModel = completed.model;

  // One automatic condense retry when the combined draft (body + URL + hashtags) overflows the limit,
  // preventing abrupt mid-sentence truncation.
  const effectiveTotalLimit = combinesExtras(params.input.platform)
    ? params.input.totalLimit ?? params.input.bodyLimit
    : null;
  const checkLimit = effectiveTotalLimit ?? params.input.bodyLimit;
  const initialMeasured = measureCombinedPost(
    params.input.platform,
    parsed.body,
    params.input.platform === 'reddit' ? [] : parsed.hashtags,
    params.input.targetUrl
  );
  const titleOver =
    platformUsesTitle(params.input.platform) &&
    params.input.titleLimit !== null &&
    countPlainChars(parsed.title) > params.input.titleLimit;

  if ((checkLimit !== null && initialMeasured.totalCount > checkLimit) || titleOver) {
    const overBy = checkLimit !== null ? Math.max(0, initialMeasured.totalCount - checkLimit) : 0;
    const unitName = params.input.platform === 'x' ? 'weighted characters (ASCII=1, CJK/emoji=2, URL=23)' : 'characters';
    const targetBodyUnits =
      checkLimit !== null
        ? Math.max(
            20,
            Math.floor((checkLimit - (initialMeasured.totalCount - initialMeasured.bodyCount)) * 0.9)
          )
        : null;
    const retryUser = [
      `Your previous draft exceeded the platform limit and MUST be rewritten cleanly with complete sentences (never cut off mid-thought).`,
      ...(checkLimit !== null && initialMeasured.totalCount > checkLimit
        ? [
            `Measured length: ${initialMeasured.totalCount} ${unitName} (body: ${initialMeasured.bodyCount}, appended URL: ${initialMeasured.linkCount}, hashtags: ${initialMeasured.hashtagCount}, blank-line spacing: ${initialMeasured.spacingCount}).`,
            `Hard combined limit: ${checkLimit} ${unitName} (OVER by ${overBy}).`,
            ...(targetBodyUnits !== null
              ? [`Target "body" length: <= ${targetBodyUnits} ${unitName} (and shorten or keep only 1-2 short hashtags if needed).`]
              : []),
          ]
        : []),
      ...(titleOver && params.input.titleLimit !== null
        ? [`Previous title was ${countPlainChars(parsed.title)} chars (limit: ${params.input.titleLimit}). Shorten it cleanly.`]
        : []),
      ...(params.input.targetUrl ? [`Appended Target URL (keep separate, do NOT duplicate in body): ${params.input.targetUrl}`] : []),
      ...(params.input.targetLanguage ? [`Keep the exact target language: ${params.input.targetLanguage}`] : []),
      platformUsesTitle(params.input.platform)
        ? `Previous title: ${parsed.title}`
        : 'Do NOT include a separate title ("title": "").',
      `Previous hashtags: ${parsed.hashtags.length > 0 ? parsed.hashtags.join(', ') : '(none)'}`,
      'Previous body to tighten:',
      parsed.body,
    ].join('\n');

    const retried = await completeWithConfiguredAi({
      apiKey: params.apiKey,
      model: params.model,
      baseUrl: params.baseUrl,
      provider: params.provider,
      system,
      user: retryUser,
      temperature: 0.3,
      maxTokens: 2048,
      timeoutMs: 25_000,
      jsonMode: true,
      maxRetries: 0,
    });
    if (retried.ok) {
      const retryParsed = parseJsonResponse(retried.text, {
        ...params.input,
        title: parsed.title,
        body: parsed.body,
        hashtags: parsed.hashtags,
      });
      const retryMeasured = measureCombinedPost(
        params.input.platform,
        retryParsed.body,
        params.input.platform === 'reddit' ? [] : retryParsed.hashtags,
        params.input.targetUrl
      );
      const retryTitleLen = countPlainChars(retryParsed.title);
      const initialTitleLen = countPlainChars(parsed.title);
      const bodyImproved =
        checkLimit !== null &&
        initialMeasured.totalCount > checkLimit &&
        retryMeasured.totalCount < initialMeasured.totalCount;
      const titleImproved =
        titleOver &&
        retryTitleLen < initialTitleLen &&
        (checkLimit === null || retryMeasured.totalCount <= Math.max(checkLimit, initialMeasured.totalCount));
      if (bodyImproved || titleImproved) {
        parsed = retryParsed;
        activeModel = retried.model;
      }
    }
  }

  const fitted = fitOutputToLimits(params.input, parsed);

  return {
    ok: true,
    result: {
      title: fitted.title,
      body: fitted.body,
      hashtags: fitted.hashtags,
      model: activeModel,
    },
  };
}

export async function testAiModelConnection(params: {
  apiKey?: string;
  model?: string;
  baseUrl?: string;
  provider?: AiProviderId;
}): Promise<{ ok: true; model: string } | { ok: false; status: number; error: string }> {
  const apiKey = params.apiKey?.trim();
  if (!apiKey) {
    return {
      ok: false,
      status: 400,
      error: 'Enter an API key (or save one first) before testing the connection.',
    };
  }
  const completed = await completeWithConfiguredAi({
    apiKey,
    provider: params.provider,
    baseUrl: params.baseUrl,
    model: params.model,
    system: 'Reply briefly.',
    user: 'Reply with OK.',
    temperature: 0,
    maxTokens: 64,
    timeoutMs: 15_000,
    jsonMode: false,
    maxRetries: 0,
  });
  if (!completed.ok) {
    return completed;
  }
  return { ok: true, model: completed.model };
}
