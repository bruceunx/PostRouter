import { useEffect, useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Eye,
  EyeOff,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Settings,
  Trash2,
  TrendingUp,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import { ConfirmModal } from '@/src/components/ConfirmModal';
import { Button, Input, Modal, Select, Surface } from '@/src/components/ui';
import type { AnalyticsSite } from '@/src/lib/analyticsApi';
import { useI18n } from '@/src/lib/i18n';
import {
  DEFAULT_PAYMENT_CACHE_TTL_MINUTES,
  buildCreemWebhookUrl,
  createPaymentConnection,
  deletePaymentConnection,
  formatCurrencyCents,
  listPaymentConnections,
  refreshPaymentConnection,
  updatePaymentConnection,
  type PaymentConnectionPublic,
  type PaymentMode,
  type PaymentProvider,
  type PaymentTransactionItem,
} from '@/src/lib/paymentsApi';
import type { ProjectItem } from '@/src/lib/schemas';
import { cn, formatDateTimeInTz } from '@/src/lib/utils';

interface PaymentRevenueSectionProps {
  projectId?: string | null;
  siteId?: string | null;
  projects?: ProjectItem[];
  analyticsSites?: AnalyticsSite[];
  visitorsPeriodCount?: number;
  defaultLabel?: string;
  timezone: string;
  onNotify: (message: string, tone?: 'neutral' | 'success' | 'warning' | 'error') => void;
}

function formatCacheIntervalLabel(minutes: number, lang: 'en' | 'zh'): string {
  if (minutes <= 0) return lang === 'zh' ? '仅手动刷新' : 'manual only';
  if (minutes % 60 === 0) {
    const hrs = minutes / 60;
    return lang === 'zh' ? `${hrs} 小时` : hrs === 1 ? '1h' : `${hrs}h`;
  }
  return lang === 'zh' ? `${minutes} 分钟` : `${minutes}m`;
}

export function PaymentRevenueSection({
  projectId = null,
  siteId = null,
  projects = [],
  analyticsSites = [],
  visitorsPeriodCount,
  defaultLabel = '',
  timezone,
  onNotify,
}: PaymentRevenueSectionProps) {
  const { lang, t } = useI18n();
  const queryClient = useQueryClient();

  const connectionsQuery = useQuery({
    queryKey: ['payment-connections', projectId ?? '', siteId ?? ''],
    queryFn: () =>
      listPaymentConnections({
        projectId,
        siteId,
        autoRefresh: true,
      }),
    staleTime: 60_000,
    retry: false,
  });

  const connections = connectionsQuery.data?.connections ?? [];
  const cacheTtlMinutes =
    connectionsQuery.data?.settings?.cacheTtlMinutes ?? DEFAULT_PAYMENT_CACHE_TTL_MINUTES;

  const [selectedConnId, setSelectedConnId] = useState<string | null>(null);
  const activeConn = useMemo(() => {
    if (!connections.length) return null;
    if (selectedConnId) {
      const found = connections.find((c) => c.id === selectedConnId);
      if (found) return found;
    }
    return connections[0];
  }, [connections, selectedConnId]);

  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const [copiedWebhookId, setCopiedWebhookId] = useState<string | null>(null);

  // Modal state for connect / edit
  const [modalOpen, setModalOpen] = useState(false);
  const [editingConn, setEditingConn] = useState<PaymentConnectionPublic | null>(null);
  const [formProvider, setFormProvider] = useState<PaymentProvider>('stripe');
  const [formMode, setFormMode] = useState<PaymentMode>('live');
  const [formLabel, setFormLabel] = useState('');
  const [formProjectId, setFormProjectId] = useState<string>('');
  const [formSiteId, setFormSiteId] = useState<string>('');
  const [formApiKey, setFormApiKey] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [formProductFilter, setFormProductFilter] = useState('');
  const [formWebhookSecret, setFormWebhookSecret] = useState('');
  const [showWebhookSecret, setShowWebhookSecret] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<PaymentConnectionPublic | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (activeConn && selectedConnId !== activeConn.id) {
      setSelectedConnId(activeConn.id);
    }
  }, [activeConn, selectedConnId]);

  const openCreateModal = () => {
    setEditingConn(null);
    setFormProvider('stripe');
    setFormMode('live');
    setFormLabel(defaultLabel || '');
    setFormProjectId(projectId ?? '');
    setFormSiteId(siteId ?? '');
    setFormApiKey('');
    setShowApiKey(false);
    setFormProductFilter('');
    setFormWebhookSecret('');
    setShowWebhookSecret(false);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (conn: PaymentConnectionPublic) => {
    setEditingConn(conn);
    setFormProvider(conn.provider);
    setFormMode(conn.mode);
    setFormLabel(conn.label);
    setFormProjectId(conn.projectId ?? '');
    setFormSiteId(conn.siteId ?? '');
    setFormApiKey('');
    setShowApiKey(false);
    setFormProductFilter(conn.productFilter || '');
    setFormWebhookSecret('');
    setShowWebhookSecret(false);
    setFormError(null);
    setModalOpen(true);
  };

  const invalidatePaymentQueries = async () => {
    await queryClient.invalidateQueries({ queryKey: ['payment-connections'] });
  };

  const handleSaveConnection = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSaving(true);
    try {
      const payload = {
        provider: formProvider,
        mode: formMode,
        label: formLabel.trim() || defaultLabel || undefined,
        projectId: formProjectId || null,
        siteId: formSiteId || null,
        productFilter: formProductFilter.trim(),
        ...(formApiKey.trim() ? { apiKey: formApiKey.trim() } : {}),
        ...(formWebhookSecret.trim() ? { webhookSecret: formWebhookSecret.trim() } : {}),
      };

      if (editingConn) {
        const updated = await updatePaymentConnection(editingConn.id, payload);
        setSelectedConnId(updated.id);
        onNotify(t.payments.updatedNotice, 'success');
      } else {
        const created = await createPaymentConnection(payload);
        setSelectedConnId(created.id);
        onNotify(t.payments.connectedNotice, 'success');
      }
      await invalidatePaymentQueries();
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save payment gateway.');
    } finally {
      setSaving(false);
    }
  };

  const handleManualRefresh = async (conn: PaymentConnectionPublic) => {
    setRefreshingId(conn.id);
    try {
      const res = await refreshPaymentConnection(conn.id);
      await invalidatePaymentQueries();
      if (res.ok) {
        onNotify(t.payments.refreshedNotice, 'success');
      } else {
        onNotify(res.error || 'Sync failed.', 'error');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Sync failed.', 'error');
    } finally {
      setRefreshingId(null);
    }
  };

  const handleDeleteConnection = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deletePaymentConnection(deleteTarget.id);
      await invalidatePaymentQueries();
      onNotify(t.payments.disconnectedNotice, 'neutral');
      setDeleteTarget(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to disconnect.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handleCopyWebhook = async (connId: string) => {
    try {
      await navigator.clipboard.writeText(buildCreemWebhookUrl(connId));
      setCopiedWebhookId(connId);
      setTimeout(() => setCopiedWebhookId(null), 1800);
      onNotify(t.payments.copiedWebhookUrl, 'success');
    } catch {
      onNotify(lang === 'zh' ? '复制失败，请手动复制' : 'Could not copy — copy manually.', 'warning');
    }
  };

  const renderPaymentStatus = (status: PaymentTransactionItem['status']) => {
    switch (status) {
      case 'paid':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-[#027A48] dark:text-[#4ADE80]">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            {t.payments.statusPaid}
          </span>
        );
      case 'pending':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-[#B45309] dark:text-[#FCD34D]">
            <Clock className="h-3.5 w-3.5 shrink-0" />
            {t.payments.statusPending}
          </span>
        );
      case 'failed':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-[#B91C1C] dark:text-[#FCA5A5]">
            <XCircle className="h-3.5 w-3.5 shrink-0" />
            {t.payments.statusFailed}
          </span>
        );
      case 'refunded':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-[#71717A] dark:text-[#A1A1AA]">
            <RefreshCw className="h-3.5 w-3.5 shrink-0" />
            {t.payments.statusRefunded}
          </span>
        );
    }
  };

  const intervalText = formatCacheIntervalLabel(cacheTtlMinutes, lang);
  const snap = activeConn?.snapshot ?? null;
  const revPerVisitorCents =
    snap && typeof visitorsPeriodCount === 'number' && visitorsPeriodCount > 0
      ? Math.round(snap.revenue30dCents / visitorsPeriodCount)
      : null;

  return (
    <Surface className="p-5 space-y-5">
      {/* Header Row */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <CreditCard className="h-4 w-4 text-[#C94B26] dark:text-[#F07C56]" />
            <h2 className="text-base font-semibold text-[#18181B] dark:text-[#FAFAFA]">
              {t.payments.sectionTitle}
            </h2>
            <span className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
              ·{' '}
              {cacheTtlMinutes <= 0
                ? t.payments.manualOnlyLabel
                : t.payments.cacheIntervalHint.replace('{interval}', intervalText)}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-[#71717A] dark:text-[#A1A1AA]">
            {t.payments.sectionDesc}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Link
            to="/settings"
            className="inline-flex items-center gap-1 rounded-lg border border-[#E6E4E0] bg-[#FAF9F7] px-2.5 py-1.5 text-xs font-medium text-[#52525B] transition-colors hover:border-[#D8D5CF] hover:text-[#18181B] whitespace-nowrap dark:border-[#27272A] dark:bg-[#121215] dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]"
          >
            <Settings className="h-3.5 w-3.5" />
            {t.payments.configureCacheInSettings}
          </Link>
          <Button
            variant={connections.length ? 'secondary' : 'primary'}
            size="sm"
            onClick={openCreateModal}
          >
            <Plus className="h-3.5 w-3.5" />
            {connections.length ? t.payments.addAnotherBtn : t.payments.connectBtn}
          </Button>
        </div>
      </div>

      {/* Body States */}
      {connectionsQuery.isLoading ? (
        <div className="flex items-center justify-center py-10 text-xs text-[#71717A] dark:text-[#A1A1AA]">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          {lang === 'zh' ? '正在检查收入快照…' : 'Checking payment snapshots…'}
        </div>
      ) : connections.length === 0 ? (
        <div className="flex flex-col items-start justify-between gap-4 rounded-xl border border-dashed border-[#D8D5CF] bg-[#FAF9F7] p-5 sm:flex-row sm:items-center dark:border-[#27272A] dark:bg-[#121215]/70">
          <div className="max-w-xl space-y-1">
            <div className="text-sm font-medium text-[#18181B] dark:text-[#FAFAFA]">
              {t.payments.emptyTitle}
            </div>
            <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
              {t.payments.emptyDesc}
            </p>
          </div>
          <Button variant="primary" size="sm" onClick={openCreateModal} className="shrink-0">
            <Plus className="h-3.5 w-3.5" />
            {t.payments.connectBtn}
          </Button>
        </div>
      ) : activeConn ? (
        <div className="space-y-4">
          {/* Switcher when multiple payment gateways are attached */}
          {connections.length > 1 && (
            <div className="flex flex-wrap items-center gap-1 border-b border-[#E6E4E0] dark:border-[#27272A]">
              {connections.map((conn) => {
                const isActive = conn.id === activeConn.id;
                return (
                  <button
                    key={conn.id}
                    type="button"
                    onClick={() => setSelectedConnId(conn.id)}
                    className={cn(
                      '-mb-px border-b-2 px-3 py-2 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer',
                      isActive
                        ? 'border-[#C94B26] text-[#C94B26] dark:border-[#F07C56] dark:text-[#F6A082]'
                        : 'border-transparent text-[#71717A] hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]'
                    )}
                  >
                    {conn.label || (conn.provider === 'stripe' ? t.payments.providerStripe : t.payments.providerCreem)}{' '}
                    <span className="opacity-65">
                      ({conn.provider === 'stripe' ? t.payments.providerStripe : t.payments.providerCreem})
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Active Gateway Metadata & Controls */}
          <div className="flex flex-col gap-3 rounded-xl border border-[#E6E4E0] bg-[#FAF9F7] px-4 py-3 sm:flex-row sm:items-center sm:justify-between dark:border-[#27272A] dark:bg-[#121215]/70">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold text-[#18181B] dark:text-[#FAFAFA]">
                  {activeConn.label ||
                    (activeConn.provider === 'stripe'
                      ? t.payments.providerStripe
                      : t.payments.providerCreem)}
                </span>
                <span className="text-[#71717A] dark:text-[#A1A1AA]">·</span>
                <span className="font-medium text-[#C94B26] dark:text-[#F6A082]">
                  {activeConn.provider === 'stripe' ? t.payments.providerStripe : t.payments.providerCreem} (
                  {activeConn.mode === 'test' ? t.payments.modeTest : t.payments.modeLive})
                </span>
                {activeConn.apiKeyMasked && (
                  <>
                    <span className="text-[#71717A] dark:text-[#A1A1AA]">·</span>
                    <code className="font-mono text-[#71717A] dark:text-[#A1A1AA]">
                      {activeConn.apiKeyMasked}
                    </code>
                  </>
                )}
                {activeConn.productFilter && (
                  <>
                    <span className="text-[#71717A] dark:text-[#A1A1AA]">·</span>
                    <code className="font-mono text-[11px] text-[#52525B] dark:text-[#D4D4D8]">
                      {activeConn.productFilter}
                    </code>
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[#71717A] tabular-nums dark:text-[#A1A1AA]">
                <span>
                  {activeConn.fromCache ? t.payments.cachedLabel : t.payments.liveLabel}
                </span>
                <span>
                  · {t.payments.lastSyncedLabel}:{' '}
                  {activeConn.lastSyncedAt
                    ? formatDateTimeInTz(activeConn.lastSyncedAt, timezone)
                    : t.payments.neverSynced}
                </span>
                {activeConn.nextAutoRefreshAt && (
                  <span>
                    · {t.payments.nextRefreshLabel}:{' '}
                    {formatDateTimeInTz(activeConn.nextAutoRefreshAt, timezone)}
                  </span>
                )}
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={refreshingId === activeConn.id}
                onClick={() => void handleManualRefresh(activeConn)}
              >
                <RefreshCw
                  className={cn('h-3.5 w-3.5', refreshingId === activeConn.id && 'animate-spin')}
                />
                {refreshingId === activeConn.id ? t.payments.refreshingBtn : t.payments.refreshBtn}
              </Button>
              <Button variant="secondary" size="sm" onClick={() => openEditModal(activeConn)}>
                <Pencil className="h-3.5 w-3.5" />
                {t.payments.editBtn}
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick={() => setDeleteTarget(activeConn)}
                aria-label={t.payments.disconnectBtn}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>

          {activeConn.lastError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2.5 text-xs text-[#991B1B] dark:border-[#7F1D1D] dark:bg-[#450A0A]/40 dark:text-[#FCA5A5]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{activeConn.lastError}</span>
            </div>
          )}

          {activeConn.provider === 'creem' && snap?.note && (
            <div className="flex flex-col gap-2 rounded-lg border border-[#E6E4E0] bg-[#FAF9F7] px-3 py-2.5 text-xs text-[#52525B] sm:flex-row sm:items-center sm:justify-between dark:border-[#27272A] dark:bg-[#121215] dark:text-[#A1A1AA]">
              <span>{snap.note}</span>
              <button
                type="button"
                onClick={() => void handleCopyWebhook(activeConn.id)}
                className="inline-flex shrink-0 items-center gap-1 font-medium text-[#C94B26] hover:underline cursor-pointer dark:text-[#F6A082]"
              >
                {copiedWebhookId === activeConn.id ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedWebhookId === activeConn.id
                  ? t.payments.copiedWebhookUrl
                  : t.payments.copyWebhookUrl}
              </button>
            </div>
          )}

          {/* Revenue & Payment State KPI Grid */}
          {snap && (() => {
            const hasSubscriptions = snap.totalSubscriptionsKnown > 0 || snap.mrrCents > 0;
            const avgOrderCents =
              snap.paidCount30d > 0 ? Math.round(snap.revenue30dCents / snap.paidCount30d) : 0;

            return (
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {hasSubscriptions ? (
                  <>
                    <div className="rounded-xl border border-[#E6E4E0] bg-[#FFFFFF] p-3.5 dark:border-[#27272A] dark:bg-[#161619]">
                      <div className="flex items-center justify-between text-xs font-medium text-[#71717A] dark:text-[#A1A1AA]">
                        <span>{t.payments.mrrLabel}</span>
                        <TrendingUp className="h-3.5 w-3.5 text-[#C94B26] dark:text-[#F07C56]" />
                      </div>
                      <div className="mt-1.5 text-xl font-semibold tabular-nums text-[#18181B] dark:text-[#FAFAFA]">
                        {formatCurrencyCents(snap.mrrCents, snap.currency)}
                      </div>
                      <div className="mt-0.5 text-xs tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
                        {t.payments.arrSuffix}: {formatCurrencyCents(snap.arrCents, snap.currency)}
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#E6E4E0] bg-[#FFFFFF] p-3.5 dark:border-[#27272A] dark:bg-[#161619]">
                      <div className="flex items-center justify-between text-xs font-medium text-[#71717A] dark:text-[#A1A1AA]">
                        <span>{t.payments.revenue30dLabel}</span>
                        <Wallet className="h-3.5 w-3.5 text-[#A1A1AA]" />
                      </div>
                      <div className="mt-1.5 text-xl font-semibold tabular-nums text-[#18181B] dark:text-[#FAFAFA]">
                        {formatCurrencyCents(snap.revenue30dCents, snap.currency)}
                      </div>
                      <div className="mt-0.5 text-xs tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
                        {t.payments.revenue7dLabel}: {formatCurrencyCents(snap.revenue7dCents, snap.currency)}
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#E6E4E0] bg-[#FFFFFF] p-3.5 dark:border-[#27272A] dark:bg-[#161619]">
                      <div className="flex items-center justify-between text-xs font-medium text-[#71717A] dark:text-[#A1A1AA]">
                        <span>{t.payments.activeSubsLabel}</span>
                        <Users className="h-3.5 w-3.5 text-[#A1A1AA]" />
                      </div>
                      <div className="mt-1.5 text-xl font-semibold tabular-nums text-[#18181B] dark:text-[#FAFAFA]">
                        {snap.activeSubscribers.toLocaleString()}
                      </div>
                      <div className="mt-0.5 text-xs tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
                        {snap.trialingSubscribers} {t.payments.trialingSuffix} · {snap.pastDueSubscribers}{' '}
                        {t.payments.pastDueShort}
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="rounded-xl border border-[#E6E4E0] bg-[#FFFFFF] p-3.5 dark:border-[#27272A] dark:bg-[#161619]">
                      <div className="flex items-center justify-between text-xs font-medium text-[#71717A] dark:text-[#A1A1AA]">
                        <span>{t.payments.revenue30dLabel}</span>
                        <TrendingUp className="h-3.5 w-3.5 text-[#C94B26] dark:text-[#F07C56]" />
                      </div>
                      <div className="mt-1.5 text-xl font-semibold tabular-nums text-[#18181B] dark:text-[#FAFAFA]">
                        {formatCurrencyCents(snap.revenue30dCents, snap.currency)}
                      </div>
                      <div className="mt-0.5 text-xs tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
                        {snap.paidCount30d} {t.payments.salesShort}
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#E6E4E0] bg-[#FFFFFF] p-3.5 dark:border-[#27272A] dark:bg-[#161619]">
                      <div className="flex items-center justify-between text-xs font-medium text-[#71717A] dark:text-[#A1A1AA]">
                        <span>{t.payments.revenue7dLabel}</span>
                        <Wallet className="h-3.5 w-3.5 text-[#A1A1AA]" />
                      </div>
                      <div className="mt-1.5 text-xl font-semibold tabular-nums text-[#18181B] dark:text-[#FAFAFA]">
                        {formatCurrencyCents(snap.revenue7dCents, snap.currency)}
                      </div>
                      <div className="mt-0.5 text-xs tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
                        {t.payments.sales30dLabel}: {snap.paidCount30d}
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#E6E4E0] bg-[#FFFFFF] p-3.5 dark:border-[#27272A] dark:bg-[#161619]">
                      <div className="flex items-center justify-between text-xs font-medium text-[#71717A] dark:text-[#A1A1AA]">
                        <span>{t.payments.aovLabel}</span>
                        <CreditCard className="h-3.5 w-3.5 text-[#A1A1AA]" />
                      </div>
                      <div className="mt-1.5 text-xl font-semibold tabular-nums text-[#18181B] dark:text-[#FAFAFA]">
                        {formatCurrencyCents(avgOrderCents, snap.currency)}
                      </div>
                      <div className="mt-0.5 text-xs tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
                        {snap.paidCount30d} {t.payments.paidShort}
                      </div>
                    </div>
                  </>
                )}

                {revPerVisitorCents !== null ? (
                  <div className="rounded-xl border border-[#E6E4E0] bg-[#FFFFFF] p-3.5 dark:border-[#27272A] dark:bg-[#161619]">
                    <div className="flex items-center justify-between text-xs font-medium text-[#71717A] dark:text-[#A1A1AA]">
                      <span>{t.payments.revPerVisitorLabel}</span>
                      <CreditCard className="h-3.5 w-3.5 text-[#A1A1AA]" />
                    </div>
                    <div className="mt-1.5 text-xl font-semibold tabular-nums text-[#18181B] dark:text-[#FAFAFA]">
                      {formatCurrencyCents(revPerVisitorCents, snap.currency)}
                    </div>
                    <div className="mt-0.5 text-xs tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
                      {snap.paidCount30d} {t.payments.paidShort} · {snap.failedCount30d}{' '}
                      {t.payments.failedShort}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl border border-[#E6E4E0] bg-[#FFFFFF] p-3.5 dark:border-[#27272A] dark:bg-[#161619]">
                    <div className="flex items-center justify-between text-xs font-medium text-[#71717A] dark:text-[#A1A1AA]">
                      <span>{t.payments.paymentStatesLabel}</span>
                      <CreditCard className="h-3.5 w-3.5 text-[#A1A1AA]" />
                    </div>
                    <div className="mt-1.5 text-xl font-semibold tabular-nums text-[#18181B] dark:text-[#FAFAFA]">
                      {snap.paidCount30d} {t.payments.paidShort}
                    </div>
                    <div className="mt-0.5 text-xs tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
                      {snap.failedCount30d} {t.payments.failedShort} · {snap.refundedCount30d}{' '}
                      {t.payments.refundedShort}
                      {hasSubscriptions
                        ? ` · ${snap.canceledSubscribers} ${t.payments.canceledShort}`
                        : ''}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Recent Payments List */}
          {snap && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[#71717A] dark:text-[#A1A1AA]">
                  {t.payments.recentPaymentsTitle}
                </h3>
                <span className="text-xs tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
                  {snap.recentPayments.length}
                </span>
              </div>

              {snap.recentPayments.length === 0 ? (
                <div className="rounded-lg border border-[#E6E4E0] px-4 py-6 text-center text-xs text-[#71717A] dark:border-[#27272A] dark:text-[#A1A1AA]">
                  {t.payments.noRecentPayments}
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-[#E6E4E0] dark:border-[#27272A]">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#E6E4E0] bg-[#FAF9F7] text-[#71717A] dark:border-[#27272A] dark:bg-[#121215] dark:text-[#A1A1AA]">
                      <tr>
                        <th className="px-3.5 py-2.5 font-medium">{t.payments.colCustomer}</th>
                        <th className="px-3.5 py-2.5 font-medium">{t.payments.colProduct}</th>
                        <th className="px-3.5 py-2.5 font-medium">{t.payments.colStatus}</th>
                        <th className="px-3.5 py-2.5 text-right font-medium">{t.payments.colAmount}</th>
                        <th className="px-3.5 py-2.5 text-right font-medium">{t.payments.colDate}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E6E4E0] bg-white dark:divide-[#27272A] dark:bg-[#161619]">
                      {snap.recentPayments.map((tx) => (
                        <tr key={tx.id}>
                          <td className="max-w-[160px] truncate px-3.5 py-2.5 font-medium text-[#18181B] dark:text-[#F4F4F5]">
                            {tx.customerLabel}
                          </td>
                          <td className="max-w-[180px] truncate px-3.5 py-2.5 text-[#52525B] dark:text-[#D4D4D8]">
                            {tx.productName}
                          </td>
                          <td className="px-3.5 py-2.5 whitespace-nowrap">
                            {renderPaymentStatus(tx.status)}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-semibold tabular-nums whitespace-nowrap text-[#18181B] dark:text-[#FAFAFA]">
                            {formatCurrencyCents(tx.amountCents, tx.currency)}
                          </td>
                          <td className="px-3.5 py-2.5 text-right tabular-nums whitespace-nowrap text-[#71717A] dark:text-[#A1A1AA]">
                            {formatDateTimeInTz(tx.createdAt, timezone)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      ) : null}

      {/* Connect / Edit Payment Gateway Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingConn ? t.payments.modalEditTitle : t.payments.modalAddTitle}
        wide
      >
        <form onSubmit={handleSaveConnection} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#3F3F46] dark:text-[#D4D4D8]">
                {t.payments.fieldProvider}
              </label>
              <Select
                value={formProvider}
                onChange={(e) => setFormProvider(e.target.value as PaymentProvider)}
                className="w-full"
              >
                <option value="stripe">{t.payments.providerStripe}</option>
                <option value="creem">{t.payments.providerCreem}</option>
              </Select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#3F3F46] dark:text-[#D4D4D8]">
                {t.payments.fieldMode}
              </label>
              <Select
                value={formMode}
                onChange={(e) => setFormMode(e.target.value as PaymentMode)}
                className="w-full"
                disabled={formProvider === 'stripe'}
              >
                <option value="live">{t.payments.modeLive}</option>
                <option value="test">{t.payments.modeTest}</option>
              </Select>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#3F3F46] dark:text-[#D4D4D8]">
              {t.payments.fieldLabel}
            </label>
            <Input
              value={formLabel}
              onChange={(e) => setFormLabel(e.target.value)}
              placeholder={t.payments.fieldLabelPlaceholder}
              maxLength={80}
            />
          </div>

          {(projects.length > 0 || analyticsSites.length > 0) && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {projects.length > 0 && (
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#3F3F46] dark:text-[#D4D4D8]">
                    {t.payments.fieldProject}
                  </label>
                  <Select
                    value={formProjectId}
                    onChange={(e) => setFormProjectId(e.target.value)}
                    className="w-full"
                  >
                    <option value="">{t.payments.fieldNone}</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </Select>
                </div>
              )}

              {analyticsSites.length > 0 && (
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#3F3F46] dark:text-[#D4D4D8]">
                    {t.payments.fieldSite}
                  </label>
                  <Select
                    value={formSiteId}
                    onChange={(e) => setFormSiteId(e.target.value)}
                    className="w-full"
                  >
                    <option value="">{t.payments.fieldNone}</option>
                    {analyticsSites.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.domain})
                      </option>
                    ))}
                  </Select>
                </div>
              )}
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#3F3F46] dark:text-[#D4D4D8]">
              {t.payments.fieldApiKey}
            </label>
            <div className="relative">
              <Input
                type={showApiKey ? 'text' : 'password'}
                autoComplete="off"
                value={formApiKey}
                onChange={(e) => setFormApiKey(e.target.value)}
                placeholder={
                  editingConn?.hasApiKey && editingConn.apiKeyMasked
                    ? t.payments.fieldApiKeySavedPlaceholder.replace('{masked}', editingConn.apiKeyMasked)
                    : formProvider === 'stripe'
                      ? t.payments.fieldApiKeyStripePlaceholder
                      : t.payments.fieldApiKeyCreemPlaceholder
                }
                className="pr-10 font-mono text-xs"
                required={!editingConn}
                maxLength={512}
              />
              <button
                type="button"
                onClick={() => setShowApiKey((v) => !v)}
                aria-label={showApiKey ? 'Hide key' : 'Show key'}
                className="absolute inset-y-0 right-2 flex items-center px-1.5 text-[#71717A] hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5] cursor-pointer"
              >
                {showApiKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <p className="mt-1 text-[12px] text-[#71717A] dark:text-[#A1A1AA]">
              {formProvider === 'stripe' ? t.payments.stripeKeyHint : t.payments.creemKeyHint}
            </p>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#3F3F46] dark:text-[#D4D4D8]">
              {t.payments.fieldProductFilter}
            </label>
            <Input
              value={formProductFilter}
              onChange={(e) => setFormProductFilter(e.target.value)}
              placeholder={t.payments.fieldProductFilterPlaceholder}
              className="font-mono text-xs"
              maxLength={240}
            />
            <p className="mt-1 text-[12px] text-[#71717A] dark:text-[#A1A1AA]">
              {t.payments.fieldProductFilterHint}
            </p>
          </div>

          {formProvider === 'creem' && (
            <div className="space-y-3 rounded-xl border border-[#E6E4E0] bg-[#FAF9F7] p-3.5 dark:border-[#27272A] dark:bg-[#121215]">
              {editingConn && (
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#18181B] dark:text-[#FAFAFA]">
                      {t.payments.creemWebhookTitle}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyWebhook(editingConn.id)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#C94B26] hover:underline cursor-pointer dark:text-[#F6A082]"
                    >
                      <Copy className="h-3 w-3" />
                      {copiedWebhookId === editingConn.id
                        ? t.payments.copiedWebhookUrl
                        : t.payments.copyWebhookUrl}
                    </button>
                  </div>
                  <p className="mt-0.5 text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                    {t.payments.creemWebhookDesc}
                  </p>
                  <code className="mt-1.5 block break-all rounded border border-[#E6E4E0] bg-white px-2.5 py-1.5 font-mono text-[11px] text-[#3F3F46] dark:border-[#27272A] dark:bg-[#161619] dark:text-[#D4D4D8]">
                    {buildCreemWebhookUrl(editingConn.id)}
                  </code>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-[#3F3F46] dark:text-[#D4D4D8]">
                  {t.payments.fieldWebhookSecret}
                </label>
                <div className="relative">
                  <Input
                    type={showWebhookSecret ? 'text' : 'password'}
                    autoComplete="off"
                    value={formWebhookSecret}
                    onChange={(e) => setFormWebhookSecret(e.target.value)}
                    placeholder={
                      editingConn?.hasWebhookSecret && editingConn.webhookSecretMasked
                        ? t.payments.fieldApiKeySavedPlaceholder.replace(
                            '{masked}',
                            editingConn.webhookSecretMasked
                          )
                        : t.payments.fieldWebhookSecretPlaceholder
                    }
                    className="pr-10 font-mono text-xs"
                    maxLength={512}
                  />
                  <button
                    type="button"
                    onClick={() => setShowWebhookSecret((v) => !v)}
                    aria-label={showWebhookSecret ? 'Hide webhook secret' : 'Show webhook secret'}
                    className="absolute inset-y-0 right-2 flex items-center px-1.5 text-[#71717A] hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5] cursor-pointer"
                  >
                    {showWebhookSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            </div>
          )}

          {formError && (
            <div
              role="alert"
              className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B] dark:border-[#7F1D1D] dark:bg-[#450A0A]/40 dark:text-[#FCA5A5]"
            >
              {formError}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-[#E6E4E0] pt-3 dark:border-[#27272A]">
            <Button type="button" variant="secondary" size="sm" onClick={() => setModalOpen(false)}>
              {t.common.cancel}
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={saving}>
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {saving ? t.payments.savingBtn : t.payments.saveAndVerifyBtn}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          void handleDeleteConnection();
        }}
        title={t.payments.disconnectConfirmTitle}
        description={t.payments.disconnectConfirmDesc}
        details={
          deleteTarget ? (
            <div className="rounded-lg bg-[#FAF9F7] px-3 py-2 text-xs font-medium text-[#3F3F46] dark:bg-[#121215] dark:text-[#D4D4D8]">
              {deleteTarget.label || deleteTarget.provider.toUpperCase()} ({deleteTarget.apiKeyMasked || deleteTarget.provider})
            </div>
          ) : undefined
        }
        confirmLabel={t.payments.disconnectBtn}
        cancelLabel={t.common.cancel}
        loading={deleting}
      />
    </Surface>
  );
}
