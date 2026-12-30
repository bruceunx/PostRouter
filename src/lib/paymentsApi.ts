import { getSessionToken } from './auth';
import {
  DEFAULT_PAYMENT_CACHE_TTL_MINUTES,
  MAX_PAYMENT_CACHE_TTL_MINUTES,
  MIN_PAYMENT_CACHE_TTL_MINUTES,
  PAYMENT_CACHE_PRESETS,
  formatCurrencyCents,
  type PaymentConnectionPublic,
  type PaymentMetricsSnapshot,
  type PaymentMode,
  type PaymentProvider,
  type PaymentSettingsPublic,
  type PaymentTransactionItem,
} from '@/shared/payments';

export {
  DEFAULT_PAYMENT_CACHE_TTL_MINUTES,
  MAX_PAYMENT_CACHE_TTL_MINUTES,
  MIN_PAYMENT_CACHE_TTL_MINUTES,
  PAYMENT_CACHE_PRESETS,
  formatCurrencyCents,
  type PaymentConnectionPublic,
  type PaymentMetricsSnapshot,
  type PaymentMode,
  type PaymentProvider,
  type PaymentSettingsPublic,
  type PaymentTransactionItem,
};

function buildPaymentHeaders(includeJsonContentType = false): Headers {
  const headers = new Headers({
    'X-Requested-With': 'PostRouter',
  });
  if (includeJsonContentType) {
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

export async function fetchPaymentSettings(): Promise<PaymentSettingsPublic> {
  const res = await fetch('/api/payments/settings', {
    credentials: 'include',
    headers: buildPaymentHeaders(),
  });
  const data = await parseJson<{ settings: PaymentSettingsPublic }>(res);
  return data.settings;
}

export async function updatePaymentSettings(input: {
  cacheTtlMinutes: number;
}): Promise<PaymentSettingsPublic> {
  const res = await fetch('/api/payments/settings', {
    method: 'PUT',
    credentials: 'include',
    headers: buildPaymentHeaders(true),
    body: JSON.stringify(input),
  });
  const data = await parseJson<{ ok: boolean; settings: PaymentSettingsPublic }>(res);
  return data.settings;
}

export async function listPaymentConnections(params?: {
  projectId?: string | null;
  siteId?: string | null;
  autoRefresh?: boolean;
}): Promise<{ connections: PaymentConnectionPublic[]; settings: PaymentSettingsPublic }> {
  const qs = new URLSearchParams();
  if (params?.projectId) qs.set('projectId', params.projectId);
  if (params?.siteId) qs.set('siteId', params.siteId);
  if (params?.autoRefresh === false) qs.set('autoRefresh', '0');
  const query = qs.toString();
  const res = await fetch(`/api/payments/connections${query ? `?${query}` : ''}`, {
    credentials: 'include',
    headers: buildPaymentHeaders(),
  });
  return parseJson<{ connections: PaymentConnectionPublic[]; settings: PaymentSettingsPublic }>(res);
}

export interface UpsertPaymentConnectionInput {
  provider: PaymentProvider;
  mode: PaymentMode;
  label?: string;
  projectId?: string | null;
  siteId?: string | null;
  productFilter?: string;
  apiKey?: string;
  clearApiKey?: boolean;
  webhookSecret?: string;
  clearWebhookSecret?: boolean;
}

export async function createPaymentConnection(
  input: UpsertPaymentConnectionInput
): Promise<PaymentConnectionPublic> {
  const res = await fetch('/api/payments/connections', {
    method: 'POST',
    credentials: 'include',
    headers: buildPaymentHeaders(true),
    body: JSON.stringify(input),
  });
  const data = await parseJson<{ connection: PaymentConnectionPublic }>(res);
  return data.connection;
}

export async function updatePaymentConnection(
  id: string,
  input: UpsertPaymentConnectionInput
): Promise<PaymentConnectionPublic> {
  const res = await fetch(`/api/payments/connections/${encodeURIComponent(id)}`, {
    method: 'PUT',
    credentials: 'include',
    headers: buildPaymentHeaders(true),
    body: JSON.stringify(input),
  });
  const data = await parseJson<{ connection: PaymentConnectionPublic }>(res);
  return data.connection;
}

export async function refreshPaymentConnection(id: string): Promise<{
  ok: boolean;
  error: string | null;
  connection: PaymentConnectionPublic;
}> {
  const res = await fetch(`/api/payments/connections/${encodeURIComponent(id)}/refresh`, {
    method: 'POST',
    credentials: 'include',
    headers: buildPaymentHeaders(true),
    body: JSON.stringify({}),
  });
  return parseJson<{ ok: boolean; error: string | null; connection: PaymentConnectionPublic }>(res);
}

export async function deletePaymentConnection(id: string): Promise<void> {
  const res = await fetch(`/api/payments/connections/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: buildPaymentHeaders(),
  });
  await parseJson<{ ok: boolean }>(res);
}

export function buildCreemWebhookUrl(connectionId: string, origin = window.location.origin): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  return `${cleanOrigin}/api/payments/webhook/creem/${encodeURIComponent(connectionId)}`;
}
