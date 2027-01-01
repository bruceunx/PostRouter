import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getSessionToken, useAuth } from './auth';
import type { Platform } from './schemas';
import {
  AI_PROVIDER_IDS,
  AI_PROVIDER_PRESETS,
  defaultAiSettingsPublic,
  type AiAssistAction,
  type AiProviderId,
  type AiSettingsPublic,
} from '../../shared/deepseekAssist';

export { AI_PROVIDER_IDS, AI_PROVIDER_PRESETS, defaultAiSettingsPublic };
export type { AiAssistAction, AiProviderId, AiSettingsPublic };

export const AI_SETTINGS_QUERY_KEY = ['ai-settings'] as const;

export interface TargetLanguageOption {
  value: string;
  labelEn: string;
  labelZh: string;
}

export const TARGET_LANGUAGES: TargetLanguageOption[] = [
  { value: 'English', labelEn: 'English', labelZh: '英语 (English)' },
  { value: 'Simplified Chinese (简体中文)', labelEn: 'Simplified Chinese (简体中文)', labelZh: '简体中文' },
  { value: 'Spanish (Español)', labelEn: 'Spanish (Español)', labelZh: '西班牙语 (Español)' },
  { value: 'French (Français)', labelEn: 'French (Français)', labelZh: '法语 (Français)' },
  { value: 'German (Deutsch)', labelEn: 'German (Deutsch)', labelZh: '德语 (Deutsch)' },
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
  totalLimit?: number | null;
  targetUrl?: string;
  hashtags?: string[];
  sourceContext?: string;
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

export interface SaveAiSettingsPayload {
  provider: AiProviderId;
  baseUrl?: string;
  model: string;
  apiKey?: string;
  clearApiKey?: boolean;
}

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

export async function fetchAiSettings(): Promise<AiSettingsPublic> {
  const res = await fetch('/api/ai/settings', {
    method: 'GET',
    credentials: 'include',
    cache: 'no-store',
    headers: buildAiHeaders(),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'Failed to load AI settings.');
  }
  return (await res.json()) as AiSettingsPublic;
}

export async function saveAiSettings(
  payload: SaveAiSettingsPayload
): Promise<{ ok: true; settings: AiSettingsPublic } | { ok: false; error: string }> {
  try {
    const res = await fetch('/api/ai/settings', {
      method: 'PUT',
      credentials: 'include',
      headers: buildAiHeaders(),
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      settings?: AiSettingsPublic;
      error?: string;
    };
    if (!res.ok || !data.ok || !data.settings) {
      return { ok: false, error: data.error || 'Could not save AI model settings.' };
    }
    return { ok: true, settings: data.settings };
  } catch {
    return { ok: false, error: 'Unable to reach server.' };
  }
}

export async function testAiSettings(
  payload: SaveAiSettingsPayload
): Promise<{ ok: true; model: string } | { ok: false; error: string }> {
  try {
    const res = await fetch('/api/ai/settings/test', {
      method: 'POST',
      credentials: 'include',
      headers: buildAiHeaders(),
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      model?: string;
      error?: string;
    };
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || 'Connection test failed.' };
    }
    return { ok: true, model: data.model || payload.model };
  } catch {
    return { ok: false, error: 'Unable to reach server.' };
  }
}

export async function resetAiSettings(): Promise<
  { ok: true; settings: AiSettingsPublic } | { ok: false; error: string }
> {
  try {
    const res = await fetch('/api/ai/settings', {
      method: 'DELETE',
      credentials: 'include',
      headers: buildAiHeaders(),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      settings?: AiSettingsPublic;
      error?: string;
    };
    if (!res.ok || !data.ok || !data.settings) {
      return { ok: false, error: data.error || 'Could not clear AI settings.' };
    }
    return { ok: true, settings: data.settings };
  } catch {
    return { ok: false, error: 'Unable to reach server.' };
  }
}

export function useAiSettings() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const userId = user?.id ?? null;
  const queryKey = [...AI_SETTINGS_QUERY_KEY, userId ?? 'anon'] as const;

  const query = useQuery({
    queryKey,
    enabled: Boolean(userId),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    queryFn: fetchAiSettings,
  });

  const setCachedSettings = (next: AiSettingsPublic) => {
    queryClient.setQueryData(queryKey, next);
  };

  return {
    settings: query.data ?? defaultAiSettingsPublic(),
    isLoading: Boolean(userId) && query.isLoading,
    isError: query.isError,
    setCachedSettings,
    refetch: query.refetch,
  };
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
      model: typeof data.model === 'string' ? data.model : '',
    };
  } catch {
    return {
      ok: false,
      error: 'Unable to reach AI server.',
      status: 0,
    };
  }
}
