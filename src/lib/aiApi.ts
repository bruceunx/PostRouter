import { getSessionToken } from './auth';
import type { Platform } from './schemas';
import type { AiAssistAction } from '../../shared/groqAssist';

export type { AiAssistAction };

export interface TargetLanguageOption {
  value: string;
  labelEn: string;
  labelZh: string;
}

export const TARGET_LANGUAGES: TargetLanguageOption[] = [
  { value: 'English', labelEn: 'English', labelZh: '英语 (English)' },
  { value: 'Simplified Chinese (简体中文)', labelEn: 'Simplified Chinese (简体中文)', labelZh: '简体中文' },
  { value: 'Traditional Chinese (繁體中文)', labelEn: 'Traditional Chinese (繁體中文)', labelZh: '繁体中文' },
  { value: 'Japanese (日本語)', labelEn: 'Japanese (日本語)', labelZh: '日语 (日本語)' },
  { value: 'Korean (한국어)', labelEn: 'Korean (한국어)', labelZh: '韩语 (한국어)' },
  { value: 'Spanish (Español)', labelEn: 'Spanish (Español)', labelZh: '西班牙语 (Español)' },
  { value: 'French (Français)', labelEn: 'French (Français)', labelZh: '法语 (Français)' },
  { value: 'German (Deutsch)', labelEn: 'German (Deutsch)', labelZh: '德语 (Deutsch)' },
  { value: 'Portuguese (Português)', labelEn: 'Portuguese (Português)', labelZh: '葡萄牙语 (Português)' },
  { value: 'Arabic (العربية)', labelEn: 'Arabic (العربية)', labelZh: '阿拉伯语 (العربية)' },
  { value: 'Indonesian (Bahasa Indonesia)', labelEn: 'Indonesian (Bahasa Indonesia)', labelZh: '印尼语 (Bahasa Indonesia)' },
  { value: 'Vietnamese (Tiếng Việt)', labelEn: 'Vietnamese (Tiếng Việt)', labelZh: '越南语 (Tiếng Việt)' },
];

export interface AiAssistRequestPayload {
  action: AiAssistAction;
  title?: string;
  body?: string;
  instruction?: string;
  targetLanguage?: string;
  platform?: Platform | 'general';
  titleLimit?: number | null;
  bodyLimit?: number | null;
  hashtags?: string[];
}

export type AiAssistResponse =
  | {
      ok: true;
      title: string;
      body: string;
      hashtags: string[];
      model: string;
    }
  | {
      ok: false;
      error: string;
      status: number;
    };

function buildAiHeaders(): Headers {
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

export async function requestAiAssist(payload: AiAssistRequestPayload): Promise<AiAssistResponse> {
  try {
    const res = await fetch('/api/ai/assist', {
      method: 'POST',
      credentials: 'include',
      headers: buildAiHeaders(),
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      title?: string;
      body?: string;
      hashtags?: string[];
      model?: string;
      error?: string;
    };

    if (!res.ok || !data.ok) {
      return {
        ok: false,
        error: data.error || 'AI assist request failed.',
        status: res.status,
      };
    }

    return {
      ok: true,
      title: typeof data.title === 'string' ? data.title : '',
      body: typeof data.body === 'string' ? data.body : '',
      hashtags: Array.isArray(data.hashtags) ? data.hashtags : [],
      model: typeof data.model === 'string' ? data.model : 'llama-3.3-70b-versatile',
    };
  } catch {
    return {
      ok: false,
      error: 'Unable to reach AI server.',
      status: 0,
    };
  }
}
