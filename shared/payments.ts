export type PaymentProvider = 'stripe' | 'creem';
export type PaymentMode = 'live' | 'test';

export const DEFAULT_PAYMENT_CACHE_TTL_MINUTES = 120;
export const MIN_PAYMENT_CACHE_TTL_MINUTES = 0;
export const MAX_PAYMENT_CACHE_TTL_MINUTES = 1440;

export const PAYMENT_CACHE_PRESETS: Array<{ minutes: number; labelEn: string; labelZh: string }> = [
  { minutes: 0, labelEn: 'Manual only (no auto refresh)', labelZh: '仅手动刷新（不自动刷新）' },
  { minutes: 15, labelEn: 'Every 15 minutes', labelZh: '每 15 分钟' },
  { minutes: 30, labelEn: 'Every 30 minutes', labelZh: '每 30 分钟' },
  { minutes: 60, labelEn: 'Every 1 hour', labelZh: '每 1 小时' },
  { minutes: 120, labelEn: 'Every 2 hours (default)', labelZh: '每 2 小时（默认）' },
  { minutes: 360, labelEn: 'Every 6 hours', labelZh: '每 6 小时' },
  { minutes: 720, labelEn: 'Every 12 hours', labelZh: '每 12 小时' },
  { minutes: 1440, labelEn: 'Every 24 hours', labelZh: '每 24 小时' },
];

export interface PaymentSettingsPublic {
  cacheTtlMinutes: number;
  updatedAt: string | null;
}

export interface PaymentTransactionItem {
  id: string;
  amountCents: number;
  refundedCents: number;
  currency: string;
  status: 'paid' | 'pending' | 'failed' | 'refunded';
  customerLabel: string;
  productName: string;
  createdAt: string;
}

export interface PaymentMetricsSnapshot {
  mrrCents: number;
  arrCents: number;
  currency: string;
  revenue30dCents: number;
  revenue7dCents: number;
  activeSubscribers: number;
  trialingSubscribers: number;
  pastDueSubscribers: number;
  canceledSubscribers: number;
  paidCount30d: number;
  failedCount30d: number;
  refundedCount30d: number;
  totalSubscriptionsKnown: number;
  mrrSource: 'subscriptions' | 'webhook_subscriptions' | 'transactions_only';
  recentPayments: PaymentTransactionItem[];
  fetchedAt: string;
  note?: string;
}

export interface PaymentConnectionPublic {
  id: string;
  projectId: string | null;
  siteId: string | null;
  provider: PaymentProvider;
  mode: PaymentMode;
  label: string;
  productFilter: string;
  hasApiKey: boolean;
  apiKeyMasked: string | null;
  hasWebhookSecret: boolean;
  webhookSecretMasked: string | null;
  snapshot: PaymentMetricsSnapshot | null;
  lastSyncedAt: string | null;
  nextAutoRefreshAt: string | null;
  fromCache: boolean;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StoredSubscriptionRecord {
  externalSubId: string;
  productId: string;
  productName: string;
  customerEmail: string;
  status: string;
  amountCents: number;
  currency: string;
  intervalUnit: 'day' | 'week' | 'month' | 'year' | 'one_time';
  intervalCount: number;
  currentPeriodEnd: string | null;
  updatedAt: string;
}

const ZERO_DECIMAL_CURRENCIES = new Set([
  'BIF',
  'CLP',
  'DJF',
  'GNF',
  'JPY',
  'KMF',
  'KRW',
  'MGA',
  'PYG',
  'RWF',
  'UGX',
  'VND',
  'VUV',
  'XAF',
  'XOF',
  'XPF',
]);

export function formatCurrencyCents(cents: number, currency = 'USD'): string {
  const code = (currency || 'USD').toUpperCase();
  const isZeroDecimal = ZERO_DECIMAL_CURRENCIES.has(code);
  const amount = isZeroDecimal ? cents : cents / 100;
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: code,
      minimumFractionDigits: isZeroDecimal ? 0 : amount % 1 === 0 ? 0 : 2,
      maximumFractionDigits: isZeroDecimal ? 0 : 2,
    }).format(amount);
  } catch {
    return `${amount.toFixed(isZeroDecimal ? 0 : 2)} ${code}`;
  }
}

export function normalizeCacheTtlMinutes(raw: unknown): number | null {
  const num = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw.trim()) : NaN;
  if (!Number.isFinite(num) || !Number.isInteger(num)) return null;
  if (num < MIN_PAYMENT_CACHE_TTL_MINUTES || num > MAX_PAYMENT_CACHE_TTL_MINUTES) return null;
  return num;
}

export function computeNextAutoRefreshAt(
  lastSyncedAt: string | null,
  cacheTtlMinutes: number
): string | null {
  if (!lastSyncedAt || cacheTtlMinutes <= 0) return null;
  const ms = Date.parse(lastSyncedAt);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms + cacheTtlMinutes * 60_000).toISOString();
}

export function isPaymentSnapshotStale(
  lastSyncedAt: string | null,
  hasSnapshot: boolean,
  cacheTtlMinutes: number,
  nowMs = Date.now()
): boolean {
  if (!hasSnapshot || !lastSyncedAt) return true;
  if (cacheTtlMinutes <= 0) return false; // Manual-only mode never auto-refreshes once cached
  const syncedMs = Date.parse(lastSyncedAt);
  if (!Number.isFinite(syncedMs)) return true;
  return nowMs - syncedMs >= cacheTtlMinutes * 60_000;
}

export function sanitizePaymentId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || !/^[A-Za-z0-9_-]{1,80}$/.test(trimmed)) return null;
  return trimmed;
}

export function maskCustomerEmail(email: string): string {
  const trimmed = email.trim();
  if (!trimmed) return 'Customer';
  const at = trimmed.indexOf('@');
  if (at <= 1) return trimmed.slice(0, 64);
  const local = trimmed.slice(0, at);
  const domain = trimmed.slice(at);
  const visible = local.length <= 2 ? local[0] : local.slice(0, 2);
  return `${visible}***${domain}`.slice(0, 80);
}

export function parseProductFilterSet(raw: string): Set<string> {
  return new Set(
    raw
      .split(/[\s,;]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
}

export function validatePaymentConnectionInput(
  raw: unknown,
  opts: { isCreate: boolean }
):
  | {
      ok: true;
      data: {
        provider: PaymentProvider;
        mode: PaymentMode;
        label: string;
        projectId: string | null;
        siteId: string | null;
        productFilter: string;
        apiKey?: string;
        clearApiKey: boolean;
        webhookSecret?: string;
        clearWebhookSecret: boolean;
      };
    }
  | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Payment configuration payload must be an object.' };
  }
  const input = raw as Record<string, unknown>;
  const providerRaw = typeof input.provider === 'string' ? input.provider.trim().toLowerCase() : '';
  if (providerRaw !== 'stripe' && providerRaw !== 'creem') {
    return { ok: false, error: 'Provider must be either stripe or creem.' };
  }
  const provider: PaymentProvider = providerRaw;

  const modeRaw = typeof input.mode === 'string' ? input.mode.trim().toLowerCase() : 'live';
  let mode: PaymentMode = modeRaw === 'test' ? 'test' : 'live';

  const label =
    typeof input.label === 'string'
      ? input.label.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 80)
      : '';

  const projectId = input.projectId ? sanitizePaymentId(input.projectId) : null;
  if (input.projectId && !projectId) {
    return { ok: false, error: 'Invalid projectId.' };
  }
  const siteId = input.siteId ? sanitizePaymentId(input.siteId) : null;
  if (input.siteId && !siteId) {
    return { ok: false, error: 'Invalid siteId.' };
  }

  const productFilter =
    typeof input.productFilter === 'string'
      ? input.productFilter.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 240)
      : '';

  const clearApiKey = Boolean(input.clearApiKey);
  const apiKeyRaw = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  let apiKey: string | undefined;
  if (apiKeyRaw) {
    if (apiKeyRaw.length < 8 || apiKeyRaw.length > 512) {
      return { ok: false, error: 'API key format looks invalid.' };
    }
    if (provider === 'stripe') {
      if (apiKeyRaw.startsWith('pk_')) {
        return {
          ok: false,
          error: 'Publishable keys (pk_) cannot read billing metrics. Use a Stripe Restricted Key (rk_live_...) or Secret Key.',
        };
      }
      if (!/^(rk|sk)_(live|test)_/i.test(apiKeyRaw)) {
        return {
          ok: false,
          error: 'Stripe API key must start with rk_live_, rk_test_, sk_live_, or sk_test_.',
        };
      }
      if (/^(rk|sk)_test_/i.test(apiKeyRaw)) mode = 'test';
      else if (/^(rk|sk)_live_/i.test(apiKeyRaw)) mode = 'live';
    } else if (provider === 'creem') {
      if (apiKeyRaw.startsWith('creem_test_')) mode = 'test';
      else if (apiKeyRaw.startsWith('creem_')) mode = 'live';
    }
    apiKey = apiKeyRaw;
  } else if (opts.isCreate) {
    return { ok: false, error: 'An API key is required to connect the payment gateway.' };
  }

  const clearWebhookSecret = Boolean(input.clearWebhookSecret);
  const webhookSecretRaw =
    typeof input.webhookSecret === 'string' ? input.webhookSecret.trim() : '';
  let webhookSecret: string | undefined;
  if (webhookSecretRaw) {
    if (webhookSecretRaw.length < 8 || webhookSecretRaw.length > 512) {
      return { ok: false, error: 'Webhook signing secret looks invalid.' };
    }
    webhookSecret = webhookSecretRaw;
  }

  return {
    ok: true,
    data: {
      provider,
      mode,
      label: label || (provider === 'stripe' ? 'Stripe' : 'Creem'),
      projectId,
      siteId,
      productFilter,
      apiKey,
      clearApiKey,
      webhookSecret,
      clearWebhookSecret,
    },
  };
}

function normalizeMonthlyAmountCents(
  unitAmountCents: number,
  quantity: number,
  intervalUnit: string,
  intervalCount: number
): number {
  const safeQty = Number.isFinite(quantity) && quantity > 0 ? quantity : 1;
  const safeCount = Number.isFinite(intervalCount) && intervalCount > 0 ? intervalCount : 1;
  const total = unitAmountCents * safeQty;
  switch (intervalUnit) {
    case 'year':
    case 'annual':
    case 'every-year':
      return total / (12 * safeCount);
    case 'week':
    case 'every-week':
      return (total * 52) / (12 * safeCount);
    case 'day':
    case 'every-day':
      return (total * 30.4375) / safeCount;
    case 'month':
    case 'every-month':
      return total / safeCount;
    case 'three-months':
      return total / 3;
    case 'six-months':
      return total / 6;
    default:
      return 0;
  }
}

export function mapCreemBillingPeriod(
  raw: unknown
): { unit: StoredSubscriptionRecord['intervalUnit']; count: number } {
  const val = String(raw || '').toLowerCase();
  if (val.includes('year') || val.includes('annual')) return { unit: 'year', count: 1 };
  if (val.includes('six')) return { unit: 'month', count: 6 };
  if (val.includes('three') || val.includes('quarter')) return { unit: 'month', count: 3 };
  if (val.includes('week')) return { unit: 'week', count: 1 };
  if (val.includes('day')) return { unit: 'day', count: 1 };
  if (val.includes('month')) return { unit: 'month', count: 1 };
  return { unit: 'one_time', count: 1 };
}

export async function fetchStripeMetricsSnapshot(params: {
  apiKey: string;
  productFilter: string;
}): Promise<
  | { ok: true; snapshot: PaymentMetricsSnapshot }
  | { ok: false; error: string }
> {
  const filterSet = parseProductFilterSet(params.productFilter);
  const hasFilter = filterSet.size > 0;
  const headers = {
    Authorization: `Bearer ${params.apiKey}`,
  };

  try {
    const productNames = new Map<string, string>();
    const prodRes = await fetch('https://api.stripe.com/v1/products?limit=100', { headers });
    if (prodRes.status === 401 || prodRes.status === 403) {
      const errData = (await prodRes.json().catch(() => ({}))) as { error?: { message?: string } };
      return {
        ok: false,
        error: errData?.error?.message || 'Stripe rejected the API key or lacks required read permissions.',
      };
    }
    if (prodRes.ok) {
      const prodJson = (await prodRes.json().catch(() => ({}))) as {
        data?: Array<{ id?: string; name?: string }>;
      };
      for (const p of prodJson.data ?? []) {
        if (p.id && p.name) productNames.set(p.id, p.name);
      }
    }

    // Fetch subscriptions across relevant statuses
    const subStatuses = ['active', 'trialing', 'past_due', 'unpaid', 'canceled'] as const;
    const subLists = await Promise.all(
      subStatuses.map(async (st) => {
        const res = await fetch(
          `https://api.stripe.com/v1/subscriptions?status=${st}&limit=100&expand[]=data.items.data.price`,
          { headers }
        );
        if (res.status === 403) {
          return [];
        }
        if (!res.ok) {
          const errData = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
          throw new Error(
            errData?.error?.message || `Stripe subscriptions API returned HTTP ${res.status}.`
          );
        }
        const body = (await res.json()) as {
          data?: Array<{
            id: string;
            status: string;
            currency?: string;
            items?: {
              data?: Array<{
                quantity?: number;
                price?: {
                  id?: string;
                  product?: string | { id?: string; name?: string };
                  unit_amount?: number | null;
                  currency?: string;
                  recurring?: { interval?: string; interval_count?: number } | null;
                };
              }>;
            };
          }>;
        };
        return body.data ?? [];
      })
    );

    let mrrFloat = 0;
    let primaryCurrency = '';
    let activeSubscribers = 0;
    let trialingSubscribers = 0;
    let pastDueSubscribers = 0;
    let canceledSubscribers = 0;

    const matchPriceOrProduct = (priceId?: string, prodId?: string): boolean => {
      if (!hasFilter) return true;
      return Boolean(
        (priceId && filterSet.has(priceId.toLowerCase())) ||
          (prodId && filterSet.has(prodId.toLowerCase()))
      );
    };

    for (const list of subLists) {
      for (const sub of list) {
        const items = sub.items?.data ?? [];
        const matchedItems = items.filter((item) => {
          const price = item.price;
          const prodId =
            typeof price?.product === 'string'
              ? price.product
              : price?.product?.id;
          return matchPriceOrProduct(price?.id, prodId);
        });
        if (hasFilter && matchedItems.length === 0) continue;

        if (sub.status === 'active') activeSubscribers += 1;
        else if (sub.status === 'trialing') trialingSubscribers += 1;
        else if (sub.status === 'past_due' || sub.status === 'unpaid') pastDueSubscribers += 1;
        else if (sub.status === 'canceled') canceledSubscribers += 1;

        if (sub.status === 'active') {
          for (const item of matchedItems) {
            const price = item.price;
            if (!price || typeof price.unit_amount !== 'number' || !price.recurring?.interval) {
              continue;
            }
            const curr = (price.currency || sub.currency || 'usd').toUpperCase();
            if (!primaryCurrency) primaryCurrency = curr;
            if (curr === primaryCurrency) {
              mrrFloat += normalizeMonthlyAmountCents(
                price.unit_amount,
                item.quantity ?? 1,
                price.recurring.interval,
                price.recurring.interval_count ?? 1
              );
            }
          }
        }
      }
    }

    // Fetch recent charges + invoices (for product/email enrichment)
    const [chargesRes, invoicesRes] = await Promise.all([
      fetch('https://api.stripe.com/v1/charges?limit=60', { headers }),
      fetch('https://api.stripe.com/v1/invoices?limit=60', { headers }),
    ]);

    const invoiceMetaMap = new Map<
      string,
      { email?: string; productId?: string; priceId?: string; productName?: string }
    >();
    if (invoicesRes.ok) {
      const invJson = (await invoicesRes.json().catch(() => ({}))) as {
        data?: Array<{
          id?: string;
          customer_email?: string | null;
          lines?: {
            data?: Array<{
              description?: string | null;
              price?: { id?: string; product?: string | null } | null;
            }>;
          };
        }>;
      };
      for (const inv of invJson.data ?? []) {
        if (!inv.id) continue;
        const firstLine = inv.lines?.data?.[0];
        const prodId = firstLine?.price?.product ?? undefined;
        invoiceMetaMap.set(inv.id, {
          email: inv.customer_email ?? undefined,
          priceId: firstLine?.price?.id,
          productId: prodId,
          productName:
            (prodId ? productNames.get(prodId) : undefined) ||
            firstLine?.description ||
            undefined,
        });
      }
    }

    let revenue30dCents = 0;
    let revenue7dCents = 0;
    let paidCount30d = 0;
    let failedCount30d = 0;
    let refundedCount30d = 0;
    const recentPayments: PaymentTransactionItem[] = [];

    if (chargesRes.status === 401 || chargesRes.status === 403) {
      const errData = (await chargesRes.json().catch(() => ({}))) as { error?: { message?: string } };
      return {
        ok: false,
        error:
          errData?.error?.message ||
          'Stripe rejected the API key or lacks Charges read permission.',
      };
    }

    if (chargesRes.ok) {
      const chargesJson = (await chargesRes.json().catch(() => ({}))) as {
        data?: Array<{
          id: string;
          amount: number;
          amount_refunded?: number;
          currency?: string;
          status?: string;
          paid?: boolean;
          refunded?: boolean;
          created: number;
          description?: string | null;
          receipt_email?: string | null;
          billing_details?: { email?: string | null; name?: string | null } | null;
          invoice?: string | null;
          metadata?: Record<string, string>;
        }>;
      };
      const nowSec = Math.floor(Date.now() / 1000);
      const cutoff30d = nowSec - 30 * 86400;
      const cutoff7d = nowSec - 7 * 86400;

      for (const ch of chargesJson.data ?? []) {
        const invMeta = ch.invoice ? invoiceMetaMap.get(ch.invoice) : undefined;
        const metaProd = ch.metadata?.product_id || invMeta?.productId;
        const metaPrice = ch.metadata?.price_id || invMeta?.priceId;
        if (hasFilter && !matchPriceOrProduct(metaPrice, metaProd)) {
          continue;
        }
        const curr = (ch.currency || primaryCurrency || 'usd').toUpperCase();
        if (!primaryCurrency) primaryCurrency = curr;

        const refundedCents = ch.amount_refunded ?? 0;
        const netCents = Math.max(0, (ch.amount ?? 0) - refundedCents);
        const mappedStatus: PaymentTransactionItem['status'] =
          ch.refunded || (refundedCents > 0 && refundedCents >= (ch.amount ?? 0))
            ? 'refunded'
            : ch.status === 'failed'
              ? 'failed'
              : ch.status === 'pending'
                ? 'pending'
                : 'paid';

        if (ch.created >= cutoff30d) {
          if (mappedStatus === 'paid' && curr === primaryCurrency) {
            revenue30dCents += netCents;
            paidCount30d += 1;
            if (ch.created >= cutoff7d) {
              revenue7dCents += netCents;
            }
          } else if (mappedStatus === 'refunded') {
            refundedCount30d += 1;
          } else if (mappedStatus === 'failed') {
            failedCount30d += 1;
          }
        }

        if (recentPayments.length < 15) {
          const email =
            ch.billing_details?.email ||
            ch.receipt_email ||
            invMeta?.email ||
            ch.billing_details?.name ||
            '';
          recentPayments.push({
            id: ch.id,
            amountCents: ch.amount ?? 0,
            refundedCents,
            currency: curr,
            status: mappedStatus,
            customerLabel: email ? maskCustomerEmail(email) : 'Stripe Customer',
            productName:
              invMeta?.productName ||
              ch.description ||
              'Subscription / Charge',
            createdAt: new Date(ch.created * 1000).toISOString(),
          });
        }
      }
    }

    const mrrCents = Math.round(mrrFloat);
    const totalSubscriptionsKnown =
      activeSubscribers + trialingSubscribers + pastDueSubscribers + canceledSubscribers;

    return {
      ok: true,
      snapshot: {
        mrrCents,
        arrCents: mrrCents * 12,
        currency: primaryCurrency || 'USD',
        revenue30dCents,
        revenue7dCents,
        activeSubscribers,
        trialingSubscribers,
        pastDueSubscribers,
        canceledSubscribers,
        paidCount30d,
        failedCount30d,
        refundedCount30d,
        totalSubscriptionsKnown,
        mrrSource: 'subscriptions',
        recentPayments,
        fetchedAt: new Date().toISOString(),
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to reach Stripe API.',
    };
  }
}

interface CreemTransactionRaw {
  id?: string;
  amount?: number;
  amount_paid?: number;
  refunded_amount?: number;
  currency?: string;
  status?: string;
  type?: string;
  product?: string | { id?: string; name?: string };
  product_id?: string;
  subscription?: string | { id?: string };
  subscription_id?: string;
  customer?: string | { id?: string; email?: string; name?: string };
  created_at?: number | string;
}

export async function fetchCreemMetricsSnapshot(params: {
  apiKey: string;
  mode: PaymentMode;
  productFilter: string;
  storedSubscriptions: StoredSubscriptionRecord[];
}): Promise<
  | {
      ok: true;
      snapshot: PaymentMetricsSnapshot;
      discoveredSubscriptions: StoredSubscriptionRecord[];
    }
  | { ok: false; error: string }
> {
  const filterSet = parseProductFilterSet(params.productFilter);
  const hasFilter = filterSet.size > 0;
  const isTest = params.mode === 'test' || params.apiKey.startsWith('creem_test_');
  const baseUrl = isTest ? 'https://test-api.creem.io/v1' : 'https://api.creem.io/v1';
  const headers = {
    'x-api-key': params.apiKey,
  };

  try {
    const formatCreemErr = (errBody: { message?: string | string[]; error?: string }): string | undefined => {
      if (Array.isArray(errBody?.message)) return errBody.message.filter(Boolean).join('; ');
      if (typeof errBody?.message === 'string' && errBody.message) return errBody.message;
      if (typeof errBody?.error === 'string' && errBody.error) return errBody.error;
      return undefined;
    };

    const allTx: CreemTransactionRaw[] = [];
    for (let page = 1; page <= 2; page += 1) {
      const res = await fetch(
        `${baseUrl}/transactions/search?page_number=${page}&page_size=50`,
        { headers }
      );
      if (res.status === 401 || res.status === 403) {
        const errBody = (await res.json().catch(() => ({}))) as { message?: string | string[]; error?: string };
        return {
          ok: false,
          error:
            formatCreemErr(errBody) ||
            'Creem rejected the API key. Check that the key matches Live vs Test mode.',
        };
      }
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { message?: string | string[]; error?: string };
        return {
          ok: false,
          error: formatCreemErr(errBody) || `Creem API returned HTTP ${res.status}.`,
        };
      }
      const data = (await res.json().catch(() => ({}))) as {
        items?: CreemTransactionRaw[];
        data?: CreemTransactionRaw[];
      };
      const items = Array.isArray(data.items)
        ? data.items
        : Array.isArray(data.data)
          ? data.data
          : [];
      allTx.push(...items);
      if (items.length < 50) break;
    }

    // Discover subscription IDs from transactions to sync current subscription states via GET /subscriptions/{id}
    const txSubIds = new Set<string>();
    for (const tx of allTx) {
      const subId =
        typeof tx.subscription === 'string'
          ? tx.subscription
          : tx.subscription?.id || tx.subscription_id;
      if (subId && txSubIds.size < 25) {
        txSubIds.add(subId);
      }
    }
    // Also include previously known active/trialing/past_due webhook subscriptions (up to 10 more)
    for (const sub of params.storedSubscriptions) {
      if (txSubIds.size >= 30) break;
      if (sub.status === 'active' || sub.status === 'trialing' || sub.status === 'past_due') {
        txSubIds.add(sub.externalSubId);
      }
    }

    const discoveredMap = new Map<string, StoredSubscriptionRecord>();
    for (const existing of params.storedSubscriptions) {
      discoveredMap.set(existing.externalSubId, existing);
    }

    const subIdsToFetch = Array.from(txSubIds).slice(0, 20);
    if (subIdsToFetch.length > 0) {
      const results = await Promise.all(
        subIdsToFetch.map(async (subId) => {
          try {
            const subRes = await fetch(
              `${baseUrl}/subscriptions/${encodeURIComponent(subId)}`,
              { headers }
            );
            if (!subRes.ok) return null;
            return (await subRes.json().catch(() => null)) as {
              id?: string;
              status?: string;
              product?: {
                id?: string;
                name?: string;
                price?: number;
                currency?: string;
                billing_period?: string;
              };
              customer?: { email?: string };
              current_period_end_date?: string;
            } | null;
          } catch {
            return null;
          }
        })
      );
      const nowIso = new Date().toISOString();
      for (const sub of results) {
        if (!sub?.id) continue;
        const period = mapCreemBillingPeriod(sub.product?.billing_period);
        discoveredMap.set(sub.id, {
          externalSubId: sub.id,
          productId: sub.product?.id || '',
          productName: sub.product?.name || 'Creem Subscription',
          customerEmail: sub.customer?.email || '',
          status: (sub.status || 'active').toLowerCase(),
          amountCents: Number(sub.product?.price ?? 0) || 0,
          currency: (sub.product?.currency || 'USD').toUpperCase(),
          intervalUnit: period.unit,
          intervalCount: period.count,
          currentPeriodEnd: sub.current_period_end_date || null,
          updatedAt: nowIso,
        });
      }
    }

    const allKnownSubs = Array.from(discoveredMap.values());
    const matchProd = (prodId?: string): boolean => {
      if (!hasFilter) return true;
      return Boolean(prodId && filterSet.has(prodId.toLowerCase()));
    };

    let mrrFloat = 0;
    let primaryCurrency = '';
    let activeSubscribers = 0;
    let trialingSubscribers = 0;
    let pastDueSubscribers = 0;
    let canceledSubscribers = 0;
    let matchedKnownSubs = 0;

    for (const sub of allKnownSubs) {
      if (!matchProd(sub.productId)) continue;
      matchedKnownSubs += 1;
      const st = sub.status.toLowerCase();
      if (st === 'active' || st === 'scheduled_cancel') activeSubscribers += 1;
      else if (st === 'trialing') trialingSubscribers += 1;
      else if (st === 'past_due' || st === 'unpaid' || st === 'incomplete') pastDueSubscribers += 1;
      else if (st === 'canceled' || st === 'paused') canceledSubscribers += 1;

      if (st === 'active' || st === 'scheduled_cancel') {
        const curr = (sub.currency || 'USD').toUpperCase();
        if (!primaryCurrency) primaryCurrency = curr;
        if (curr === primaryCurrency && sub.amountCents > 0 && sub.intervalUnit !== 'one_time') {
          mrrFloat += normalizeMonthlyAmountCents(
            sub.amountCents,
            1,
            sub.intervalUnit,
            sub.intervalCount
          );
        }
      }
    }

    const nowMs = Date.now();
    const cutoff30dMs = nowMs - 30 * 86_400_000;
    const cutoff7dMs = nowMs - 7 * 86_400_000;
    let revenue30dCents = 0;
    let revenue7dCents = 0;
    let paidCount30d = 0;
    let failedCount30d = 0;
    let refundedCount30d = 0;
    const recentPayments: PaymentTransactionItem[] = [];

    for (const tx of allTx) {
      const prodObj = typeof tx.product === 'object' && tx.product ? tx.product : null;
      const prodId = prodObj?.id || (typeof tx.product === 'string' ? tx.product : tx.product_id);
      if (!matchProd(prodId)) continue;

      const curr = (tx.currency || primaryCurrency || 'USD').toUpperCase();
      if (!primaryCurrency) primaryCurrency = curr;

      const createdMs =
        typeof tx.created_at === 'number'
          ? tx.created_at > 1e12
            ? tx.created_at
            : tx.created_at * 1000
          : typeof tx.created_at === 'string'
            ? Date.parse(tx.created_at)
            : nowMs;
      const safeMs = Number.isFinite(createdMs) ? createdMs : nowMs;
      const rawAmount = Number(tx.amount_paid ?? tx.amount ?? 0) || 0;
      const refundedCents = Number(tx.refunded_amount ?? 0) || 0;
      const stRaw = String(tx.status || '').toLowerCase();

      const mappedStatus: PaymentTransactionItem['status'] =
        stRaw.includes('refund') || (refundedCents > 0 && refundedCents >= rawAmount && rawAmount > 0)
          ? 'refunded'
          : stRaw.includes('fail') || stRaw.includes('decline')
            ? 'failed'
            : stRaw.includes('pend')
              ? 'pending'
              : 'paid';

      if (safeMs >= cutoff30dMs) {
        if (mappedStatus === 'paid' && curr === primaryCurrency) {
          const net = Math.max(0, rawAmount - refundedCents);
          revenue30dCents += net;
          paidCount30d += 1;
          if (safeMs >= cutoff7dMs) {
            revenue7dCents += net;
          }
        } else if (mappedStatus === 'refunded') {
          refundedCount30d += 1;
        } else if (mappedStatus === 'failed') {
          failedCount30d += 1;
        }
      }

      if (recentPayments.length < 15) {
        const custEmail =
          typeof tx.customer === 'object' && tx.customer ? tx.customer.email || tx.customer.name || '' : '';
        recentPayments.push({
          id: tx.id || `tx_${recentPayments.length}`,
          amountCents: rawAmount,
          refundedCents,
          currency: curr,
          status: mappedStatus,
          customerLabel: custEmail ? maskCustomerEmail(custEmail) : 'Creem Customer',
          productName: prodObj?.name || 'Creem Payment',
          createdAt: new Date(safeMs).toISOString(),
        });
      }
    }

    const mrrCents = Math.round(mrrFloat);
    const mrrSource: PaymentMetricsSnapshot['mrrSource'] =
      matchedKnownSubs > 0 ? 'webhook_subscriptions' : 'transactions_only';

    return {
      ok: true,
      discoveredSubscriptions: Array.from(discoveredMap.values()),
      snapshot: {
        mrrCents,
        arrCents: mrrCents * 12,
        currency: primaryCurrency || 'USD',
        revenue30dCents,
        revenue7dCents,
        activeSubscribers,
        trialingSubscribers,
        pastDueSubscribers,
        canceledSubscribers,
        paidCount30d,
        failedCount30d,
        refundedCount30d,
        totalSubscriptionsKnown: matchedKnownSubs,
        mrrSource,
        recentPayments,
        fetchedAt: new Date().toISOString(),
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to reach Creem API.',
    };
  }
}

export async function verifyCreemWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  webhookSecret: string
): Promise<boolean> {
  if (!signatureHeader || !webhookSecret) return false;
  const cleanSig = signatureHeader.trim().replace(/^sha256=/i, '').toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(cleanSig)) return false;

  try {
    const enc = new TextEncoder();
    const key = await globalThis.crypto.subtle.importKey(
      'raw',
      enc.encode(webhookSecret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    );
    const mac = new Uint8Array(
      await globalThis.crypto.subtle.sign('HMAC', key, enc.encode(rawBody))
    );
    let expected = '';
    for (let i = 0; i < mac.length; i += 1) {
      expected += mac[i].toString(16).padStart(2, '0');
    }
    if (expected.length !== cleanSig.length) return false;
    let diff = 0;
    for (let i = 0; i < expected.length; i += 1) {
      diff |= expected.charCodeAt(i) ^ cleanSig.charCodeAt(i);
    }
    return diff === 0;
  } catch {
    return false;
  }
}

export function extractCreemWebhookSubscription(
  rawPayload: unknown
): StoredSubscriptionRecord | null {
  if (!rawPayload || typeof rawPayload !== 'object') return null;
  const payload = rawPayload as {
    eventType?: string;
    type?: string;
    object?: Record<string, unknown>;
    data?: Record<string, unknown>;
  };
  const eventType = String(payload.eventType || payload.type || '').toLowerCase();
  const obj = (payload.object || payload.data || {}) as Record<string, unknown>;
  const subObj =
    obj.subscription && typeof obj.subscription === 'object'
      ? (obj.subscription as Record<string, unknown>)
      : eventType.startsWith('subscription.')
        ? obj
        : null;
  if (!subObj || typeof subObj.id !== 'string') return null;

  const prod =
    (subObj.product && typeof subObj.product === 'object'
      ? (subObj.product as Record<string, unknown>)
      : obj.product && typeof obj.product === 'object'
        ? (obj.product as Record<string, unknown>)
        : {}) as Record<string, unknown>;
  const cust =
    (subObj.customer && typeof subObj.customer === 'object'
      ? (subObj.customer as Record<string, unknown>)
      : obj.customer && typeof obj.customer === 'object'
        ? (obj.customer as Record<string, unknown>)
        : {}) as Record<string, unknown>;

  const period = mapCreemBillingPeriod(prod.billing_period);
  let status = typeof subObj.status === 'string' ? subObj.status.toLowerCase() : 'active';
  if (eventType === 'subscription.canceled' || eventType === 'subscription.expired') {
    status = 'canceled';
  } else if (eventType === 'subscription.paused') {
    status = 'paused';
  } else if (eventType === 'subscription.past_due') {
    status = 'past_due';
  } else if (eventType === 'subscription.trialing') {
    status = 'trialing';
  } else if (eventType === 'subscription.active' || eventType === 'subscription.paid') {
    status = 'active';
  }

  return {
    externalSubId: subObj.id,
    productId: typeof prod.id === 'string' ? prod.id : '',
    productName: typeof prod.name === 'string' ? prod.name : 'Creem Subscription',
    customerEmail: typeof cust.email === 'string' ? cust.email : '',
    status,
    amountCents: Number(prod.price ?? 0) || 0,
    currency: typeof prod.currency === 'string' ? prod.currency.toUpperCase() : 'USD',
    intervalUnit: period.unit,
    intervalCount: period.count,
    currentPeriodEnd:
      typeof subObj.current_period_end_date === 'string' ? subObj.current_period_end_date : null,
    updatedAt: new Date().toISOString(),
  };
}
