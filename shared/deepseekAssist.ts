import { isSupportedPlatform, type SupportedPlatform } from './defaultSelectors';

export type AiAssistAction = 'generate' | 'rewrite' | 'shorten' | 'adapt' | 'translate';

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

export const DEFAULT_DEEPSEEK_MODEL = 'deepseek-flash';
const DEEPSEEK_API_URL = 'https://api.deepseek.com/chat/completions';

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

export async function runDeepSeekAiAssist(params: {
  apiKey?: string;
  model?: string;
  input: AiAssistInput;
}): Promise<
  | { ok: true; result: AiAssistOutput }
  | { ok: false; status: number; error: string }
> {
  const apiKey = params.apiKey?.trim();
  if (!apiKey) {
    return {
      ok: false,
      status: 503,
      error: 'DEEPSEEK_API_KEY is not configured on the server.',
    };
  }

  const model = params.model?.trim() || DEFAULT_DEEPSEEK_MODEL;
  const { system, user } = buildPrompts(params.input);

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 25_000);

  try {
    const response = await fetch(DEEPSEEK_API_URL, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: params.input.action === 'translate' ? 0.2 : 0.6,
        max_tokens: 2048,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
    });

    if (response.status === 429) {
      return {
        ok: false,
        status: 429,
        error: 'DeepSeek API rate limit reached. Please wait a few seconds and try again.',
      };
    }

    if (response.status === 401 || response.status === 403) {
      return {
        ok: false,
        status: 502,
        error: 'DeepSeek API rejected the configured server DEEPSEEK_API_KEY.',
      };
    }

    const payload = (await response.json().catch(() => ({}))) as {
      choices?: Array<{ message?: { content?: string } }>;
      error?: { message?: string };
      model?: string;
    };

    if (!response.ok) {
      return {
        ok: false,
        status: response.status >= 400 && response.status < 600 ? response.status : 502,
        error: payload?.error?.message || `DeepSeek API request failed (${response.status}).`,
      };
    }

    const rawText = payload?.choices?.[0]?.message?.content;
    if (typeof rawText !== 'string' || !rawText.trim()) {
      return {
        ok: false,
        status: 502,
        error: 'DeepSeek returned an empty response.',
      };
    }

    const parsed = parseJsonResponse(rawText, params.input);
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
        model: payload.model || model,
      },
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      status: isAbort ? 504 : 502,
      error: isAbort
        ? 'DeepSeek request timed out. Please try again.'
        : 'Unable to reach DeepSeek API from server.',
    };
  } finally {
    clearTimeout(timeoutId);
  }
}
