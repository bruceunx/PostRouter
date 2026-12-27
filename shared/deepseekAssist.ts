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
    suggestedModels: ['deepseek-flash', 'deepseek-chat', 'deepseek-reasoner'],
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
  hashtags: string[];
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

const PLATFORM_GUIDANCE: Record<SupportedPlatform | 'general', string> = {
  general: 'Clear, engaging cross-platform social writing with crisp paragraph spacing.',
  x: 'X (Twitter): punchy hook, concise scannable lines, conversational tone, strictly <= 280 characters unless longer is requested, minimal 1-3 hashtags.',
  linkedin: 'LinkedIn: strong opening hook line, structured readable paragraphs or short bullet points, thoughtful professional takeaway, 3-5 relevant hashtags.',
  facebook: 'Facebook: warm conversational storytelling, clear question or CTA for engagement.',
  instagram: 'Instagram: vivid caption opening, clean line breaks, relatable storytelling, 3-8 hashtags at the end.',
  tiktok: 'TikTok: energetic short caption/hook paired with concise keywords and 3-5 relevant hashtags.',
  reddit: 'Reddit: authentic, non-promotional community voice, concrete insights, zero marketing hype, clean Markdown formatting, no hashtags.',
  xiaohongshu: '小红书 (Xiaohongshu): eye-catching title <= 20 chars, relatable first-person sharing tone, scannable emoji/bullet structure, 3-6 #tags.',
  douyin: '抖音 (Douyin): crisp short hook, conversational spoken rhythm, 2-5 topic tags.',
  bilibili: 'Bilibili (B站): community-native concise title and clear summary/highlights for viewers.',
  wechat_mp: '微信公众号 (WeChat Official Account): well-structured editorial article style with clear subheadings, readable paragraphs, and thoughtful conclusion.',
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
  const targetLanguage =
    typeof obj.targetLanguage === 'string'
      ? obj.targetLanguage.replace(/[\r\n\u0000-\u001f]+/g, ' ').trim().slice(0, 60)
      : '';

  if (action === 'translate' && !targetLanguage) {
    return { ok: false, error: 'targetLanguage is required for translation.' };
  }

  if (action === 'generate') {
    if (!title && !body && !instruction) {
      return { ok: false, error: 'Provide a title, draft text, or prompt instruction to generate content.' };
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
    rawBodyLimit !== null && rawBodyLimit >= 50 && rawBodyLimit <= 70000 ? rawBodyLimit : null;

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
      hashtags,
    },
  };
}

function buildPrompts(input: AiAssistInput): { system: string; user: string } {
  const limitLines: string[] = [];
  if (input.titleLimit !== null) {
    limitLines.push(`- Title character limit: strictly <= ${input.titleLimit} characters.`);
  }
  if (input.bodyLimit !== null) {
    limitLines.push(`- Body character limit: strictly <= ${input.bodyLimit} characters.`);
  }

  const system = [
    'You are an expert multilingual social media editor and translator inside a creator publishing workspace.',
    'Always return a single valid JSON object with exact keys: "title" (string), "body" (string), and "hashtags" (array of strings without # prefix).',
    'Preserve factual details, URLs, numbers, code blocks, and Markdown structure (headings, lists, quotes) unless compressing for a character limit.',
    'Do not wrap the JSON in markdown fences or add commentary outside the JSON object.',
  ].join(' ');

  const taskInstruction = (() => {
    switch (input.action) {
      case 'generate':
        return 'Generate a complete, ready-to-publish post draft tailored to the target platform using the provided topic, source notes, title, or instructions.';
      case 'rewrite':
        return 'Polish and rewrite the draft to improve clarity, hook, structure, and natural flow while preserving the original meaning and language (unless a target language or instruction requests otherwise).';
      case 'shorten':
        return 'Condense the post cleanly so it fits comfortably within the platform character limits while keeping the strongest hook, key insights, and any URL.';
      case 'adapt':
        return 'Adapt the content specifically for the target platform voice, formatting norms, and character limits.';
      case 'translate':
        return `Translate the title, body, and hashtags accurately and naturally into ${input.targetLanguage}. Preserve formatting (paragraphs, headings, bullet lists, blockquotes, code blocks, and URLs).`;
    }
  })();

  const userParts = [
    `Action: ${input.action}`,
    `Task: ${taskInstruction}`,
    `Platform guidance: ${PLATFORM_GUIDANCE[input.platform]}`,
    ...(limitLines.length > 0 ? ['Hard constraints:', ...limitLines] : []),
    ...(input.targetLanguage ? [`Target language: ${input.targetLanguage}`] : []),
    ...(input.instruction ? [`User instruction: ${input.instruction}`] : []),
    `Current title: ${input.title || '(none)'}`,
    `Current hashtags: ${input.hashtags.length > 0 ? input.hashtags.join(', ') : '(none)'}`,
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
  const model = params.model?.trim() || AI_PROVIDER_PRESETS[provider].defaultModel || DEFAULT_DEEPSEEK_MODEL;
  const temperature = params.temperature ?? 0.3;
  const maxTokens = params.maxTokens ?? 2048;
  const timeoutMs = params.timeoutMs ?? 25_000;
  const wantJson = params.jsonMode !== false;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  const invokeCompletion = async (includeResponseFormat: boolean) => {
    if (provider === 'claude') {
      return fetch(endpointUrl, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model,
          max_tokens: maxTokens,
          temperature,
          system: params.system,
          messages: [{ role: 'user', content: params.user }],
        }),
      });
    }
    const bodyPayload: Record<string, unknown> = {
      model,
      temperature,
      max_tokens: maxTokens,
      messages: [
        { role: 'system', content: params.system },
        { role: 'user', content: params.user },
      ],
    };
    if (includeResponseFormat) {
      bodyPayload.response_format = { type: 'json_object' };
    }
    return fetch(endpointUrl, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(bodyPayload),
    });
  };

  try {
    let response = await invokeCompletion(wantJson);

    if (wantJson && provider !== 'claude' && response.status === 400) {
      const errPreview = (await response.clone().text().catch(() => '')).toLowerCase();
      if (errPreview.includes('response_format') || errPreview.includes('json_object')) {
        response = await invokeCompletion(false);
      }
    }

    if (response.status === 429) {
      return {
        ok: false,
        status: 429,
        error: 'AI provider rate limit reached. Please wait a few seconds and try again.',
      };
    }

    if (response.status === 401 || response.status === 403) {
      return {
        ok: false,
        status: 502,
        error: 'AI provider rejected the configured API key. Check your key in Settings → AI Model Setup.',
      };
    }

    const payload = (await response.json().catch(() => ({}))) as {
      choices?: Array<{ message?: { content?: string } }>;
      content?: Array<{ type?: string; text?: string }>;
      error?: { message?: string };
      model?: string;
    };

    if (!response.ok) {
      return {
        ok: false,
        status: response.status >= 400 && response.status < 600 ? response.status : 502,
        error: payload?.error?.message || `AI provider request failed (${response.status}).`,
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
        : payload?.choices?.[0]?.message?.content;

    if (typeof rawText !== 'string' || !rawText.trim()) {
      return {
        ok: false,
        status: 502,
        error: 'AI provider returned an empty response.',
      };
    }

    return {
      ok: true,
      text: rawText,
      model: payload.model || model,
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      status: isAbort ? 504 : 502,
      error: isAbort
        ? 'AI request timed out. Please try again.'
        : 'Unable to reach AI provider from server.',
    };
  } finally {
    clearTimeout(timeoutId);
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
  });

  if (!completed.ok) {
    return completed;
  }

  const parsed = parseJsonResponse(completed.text, params.input);
  const boundedTitle =
    params.input.titleLimit !== null
      ? parsed.title.slice(0, params.input.titleLimit)
      : parsed.title.slice(0, 300);
  const boundedBody =
    params.input.bodyLimit !== null && params.input.action === 'shorten'
      ? parsed.body.slice(0, params.input.bodyLimit)
      : parsed.body.slice(0, 25000);

  return {
    ok: true,
    result: {
      title: boundedTitle,
      body: boundedBody,
      hashtags: parsed.hashtags,
      model: completed.model,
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
  const provider = params.provider ?? DEFAULT_AI_PROVIDER;
  const endpointUrl = resolveEndpointUrl(provider, params.baseUrl);
  const model = params.model?.trim() || AI_PROVIDER_PRESETS[provider].defaultModel || DEFAULT_DEEPSEEK_MODEL;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15_000);

  try {
    const response =
      provider === 'claude'
        ? await fetch(endpointUrl, {
            method: 'POST',
            signal: controller.signal,
            headers: {
              'Content-Type': 'application/json',
              'x-api-key': apiKey,
              'anthropic-version': '2023-06-01',
            },
            body: JSON.stringify({
              model,
              max_tokens: 16,
              messages: [{ role: 'user', content: 'Reply with OK.' }],
            }),
          })
        : await fetch(endpointUrl, {
            method: 'POST',
            signal: controller.signal,
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${apiKey}`,
            },
            body: JSON.stringify({
              model,
              max_tokens: 16,
              messages: [{ role: 'user', content: 'Reply with OK.' }],
            }),
          });

    if (response.status === 401 || response.status === 403) {
      return {
        ok: false,
        status: 502,
        error: 'Authentication failed: the provider rejected this API key.',
      };
    }

    const payload = (await response.json().catch(() => ({}))) as {
      choices?: Array<{ message?: { content?: string } }>;
      content?: Array<{ type?: string; text?: string }>;
      error?: { message?: string };
      model?: string;
    };

    if (!response.ok) {
      return {
        ok: false,
        status: response.status >= 400 && response.status < 600 ? response.status : 502,
        error: payload?.error?.message || `Connection test failed (${response.status}).`,
      };
    }

    const hasValidContent =
      provider === 'claude'
        ? Array.isArray(payload?.content)
        : typeof payload?.choices?.[0]?.message?.content === 'string';

    if (!hasValidContent) {
      return {
        ok: false,
        status: 502,
        error: 'Unexpected response format from endpoint.',
      };
    }

    return { ok: true, model: payload.model || model };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      status: isAbort ? 504 : 502,
      error: isAbort
        ? 'Connection test timed out.'
        : 'Unable to reach the configured AI endpoint from the server.',
    };
  } finally {
    clearTimeout(timeoutId);
  }
}
