import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  Pencil,
  Plus,
  RotateCcw,
  Send,
  SkipForward,
  Trash2,
} from 'lucide-react';
import { DateTimePicker } from '@/src/components/DateTimePicker';
import { Button, Input, Modal, Select, Surface, Textarea } from '@/src/components/ui';
import { useI18n } from '@/src/lib/i18n';
import {
  ALL_LAUNCH_CATEGORIES,
  ALL_LAUNCH_STATUSES,
  DEFAULT_LAUNCH_TEMPLATES,
  SUGGESTED_LAUNCH_TEMPLATES,
  createChannelFromTemplate,
  getChannelMonogram,
  getDisplayHost,
  normalizePlatformKey,
  resolveProjectLaunchChannels,
  type LaunchPlatformTemplate,
} from '@/src/lib/launchChannels';
import {
  sanitizeProjectUrl,
  type LaunchChannelCategory,
  type LaunchChannelStatus,
  type ProjectItem,
  type ProjectLaunchChannel,
} from '@/src/lib/schemas';
import { cn, formatDateTimeInTz } from '@/src/lib/utils';

interface ProjectLaunchTabProps {
  project: ProjectItem;
  timezone: string;
  onUpdateChannels: (nextChannels: ProjectLaunchChannel[]) => void;
  onNotify: (msg: string, tone?: 'neutral' | 'success' | 'warning' | 'error') => void;
}

const STATUS_SELECT_STYLES: Record<LaunchChannelStatus, string> = {
  planned: 'text-[#52525B] dark:text-[#D4D4D8]',
  submitted: 'text-[#B45309] dark:text-[#FBBF24]',
  live: 'text-[#027A48] dark:text-[#34D399]',
  skipped: 'text-[#71717A] dark:text-[#71717A]',
};

const MONOGRAM_STYLES: Record<LaunchChannelCategory, string> = {
  directory: 'bg-[#FDF1EC] text-[#B03E1E] border-[#F5D6CA] dark:bg-[#431A0F]/45 dark:text-[#F6A082] dark:border-[#7C2D12]/60',
  review: 'bg-[#EEF2FF] text-[#3730A3] border-[#DCE4FF] dark:bg-[#1E1B4B]/50 dark:text-[#A5B4FC] dark:border-[#3730A3]/50',
  community: 'bg-[#ECFDF3] text-[#027A48] border-[#D1FADF] dark:bg-[#064E3B]/45 dark:text-[#6EE7B7] dark:border-[#047857]/50',
  marketplace: 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A] dark:bg-[#451A03]/45 dark:text-[#FCD34D] dark:border-[#92400E]/50',
  china: 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA] dark:bg-[#450A0A]/45 dark:text-[#FCA5A5] dark:border-[#991B1B]/50',
  custom: 'bg-[#F4F3F1] text-[#3F3F46] border-[#E6E4E0] dark:bg-[#27272A] dark:text-[#D4D4D8] dark:border-[#3F3F46]',
};

function renderStatusIcon(status: LaunchChannelStatus) {
  switch (status) {
    case 'live':
      return <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#027A48] dark:text-[#34D399]" />;
    case 'submitted':
      return <Send className="h-3.5 w-3.5 shrink-0 text-[#B45309] dark:text-[#FBBF24]" />;
    case 'skipped':
      return <SkipForward className="h-3.5 w-3.5 shrink-0 text-[#71717A] dark:text-[#71717A]" />;
    default:
      return <Clock className="h-3.5 w-3.5 shrink-0 text-[#71717A] dark:text-[#A1A1AA]" />;
  }
}

export function ProjectLaunchTab({
  project,
  timezone,
  onUpdateChannels,
  onNotify,
}: ProjectLaunchTabProps) {
  const { lang, t } = useI18n();
  const channels = useMemo(() => resolveProjectLaunchChannels(project), [project]);

  const [statusFilter, setStatusFilter] = useState<LaunchChannelStatus | 'all'>('all');
  const [categoryFilter, setCategoryFilter] = useState<LaunchChannelCategory | 'all'>('all');
  const [suggestedRegion, setSuggestedRegion] = useState<'all' | 'global' | 'china'>('all');

  // Add / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingChannel, setEditingChannel] = useState<ProjectLaunchChannel | null>(null);
  const [formName, setFormName] = useState('');
  const [formCategory, setFormCategory] = useState<LaunchChannelCategory>('custom');
  const [formUrl, setFormUrl] = useState('');
  const [formListingUrl, setFormListingUrl] = useState('');
  const [formStatus, setFormStatus] = useState<LaunchChannelStatus>('planned');
  const [formLaunchedAt, setFormLaunchedAt] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const statusLabel = (s: LaunchChannelStatus): string => {
    switch (s) {
      case 'planned':
        return t.projects.launchStatusPlanned;
      case 'submitted':
        return t.projects.launchStatusSubmitted;
      case 'live':
        return t.projects.launchStatusLive;
      case 'skipped':
        return t.projects.launchStatusSkipped;
    }
  };

  const categoryLabel = (c: LaunchChannelCategory): string => {
    switch (c) {
      case 'directory':
        return t.projects.launchCategoryDirectory;
      case 'review':
        return t.projects.launchCategoryReview;
      case 'community':
        return t.projects.launchCategoryCommunity;
      case 'marketplace':
        return t.projects.launchCategoryMarketplace;
      case 'china':
        return t.projects.launchCategoryChina;
      default:
        return t.projects.launchCategoryCustom;
    }
  };

  const counts = useMemo(() => {
    let live = 0;
    let submitted = 0;
    let planned = 0;
    let skipped = 0;
    for (const ch of channels) {
      if (ch.status === 'live') live += 1;
      else if (ch.status === 'submitted') submitted += 1;
      else if (ch.status === 'skipped') skipped += 1;
      else planned += 1;
    }
    const activeTotal = Math.max(channels.length - skipped, 0);
    const livePct = activeTotal > 0 ? Math.round((live / activeTotal) * 100) : 0;
    const submittedPct = activeTotal > 0 ? Math.round((submitted / activeTotal) * 100) : 0;
    return { live, submitted, planned, skipped, activeTotal, livePct, submittedPct };
  }, [channels]);

  const existingKeys = useMemo(() => {
    const set = new Set<string>();
    for (const ch of channels) {
      set.add(normalizePlatformKey(ch.name));
    }
    return set;
  }, [channels]);

  const missingDefaults = useMemo(
    () =>
      DEFAULT_LAUNCH_TEMPLATES.filter((tpl) => !existingKeys.has(normalizePlatformKey(tpl.name))),
    [existingKeys]
  );

  const filteredChannels = useMemo(() => {
    return channels.filter((ch) => {
      if (statusFilter !== 'all' && ch.status !== statusFilter) return false;
      if (categoryFilter !== 'all' && ch.category !== categoryFilter) return false;
      return true;
    });
  }, [channels, statusFilter, categoryFilter]);

  const availableSuggestions = useMemo(() => {
    return SUGGESTED_LAUNCH_TEMPLATES.filter((tpl) => {
      if (existingKeys.has(normalizePlatformKey(tpl.name))) return false;
      if (suggestedRegion !== 'all' && tpl.region !== suggestedRegion) return false;
      return true;
    });
  }, [existingKeys, suggestedRegion]);

  const openCustomModal = () => {
    setEditingChannel(null);
    setFormName('');
    setFormCategory('custom');
    setFormUrl('');
    setFormListingUrl('');
    setFormStatus('planned');
    setFormLaunchedAt('');
    setFormNotes('');
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (channel: ProjectLaunchChannel) => {
    setEditingChannel(channel);
    setFormName(channel.name);
    setFormCategory(channel.category);
    setFormUrl(channel.url);
    setFormListingUrl(channel.listingUrl ?? '');
    setFormStatus(channel.status);
    const rawDate = channel.launchedAt ?? '';
    setFormLaunchedAt(/^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? `${rawDate}T09:00` : rawDate);
    setFormNotes(channel.notes ?? '');
    setFormError(null);
    setModalOpen(true);
  };

  const handleSaveChannel = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const cleanName = formName.trim();
    if (!cleanName) return;

    let cleanUrl = '';
    if (formUrl.trim()) {
      const parsed = sanitizeProjectUrl(formUrl);
      if (!parsed) {
        setFormError(t.projects.invalidUrl);
        return;
      }
      cleanUrl = parsed;
    }

    let cleanListingUrl = '';
    if (formListingUrl.trim()) {
      const parsed = sanitizeProjectUrl(formListingUrl);
      if (!parsed) {
        setFormError(t.projects.invalidUrl);
        return;
      }
      cleanListingUrl = parsed;
    }

    const launchedAt =
      formLaunchedAt || (formStatus === 'live' && !editingChannel?.launchedAt ? new Date().toISOString() : null);

    if (editingChannel) {
      const next = channels.map((ch) =>
        ch.id === editingChannel.id
          ? {
              ...ch,
              name: cleanName,
              category: formCategory,
              url: cleanUrl,
              listingUrl: cleanListingUrl,
              status: formStatus,
              launchedAt,
              notes: formNotes.trim(),
            }
          : ch
      );
      onUpdateChannels(next);
      onNotify(t.projects.launchSaveBtn, 'success');
    } else {
      const created: ProjectLaunchChannel = {
        id: `lc_custom_${Date.now().toString(36)}`,
        name: cleanName,
        category: formCategory,
        url: cleanUrl,
        listingUrl: cleanListingUrl,
        status: formStatus,
        launchedAt,
        notes: formNotes.trim(),
        isDefault: false,
        isCustom: true,
      };
      onUpdateChannels([...channels, created]);
      onNotify(t.projects.launchChannelAdded.replace('{name}', cleanName), 'success');
    }
    setModalOpen(false);
  };

  const handleStatusChange = (channelId: string, nextStatus: LaunchChannelStatus) => {
    const next = channels.map((ch) => {
      if (ch.id !== channelId) return ch;
      const shouldStamp = nextStatus === 'live' && !ch.launchedAt;
      return {
        ...ch,
        status: nextStatus,
        launchedAt: shouldStamp ? new Date().toISOString() : ch.launchedAt ?? null,
      };
    });
    onUpdateChannels(next);
  };

  const handleRemoveChannel = (channel: ProjectLaunchChannel) => {
    const next = channels.filter((ch) => ch.id !== channel.id);
    onUpdateChannels(next);
    onNotify(t.projects.launchChannelRemoved.replace('{name}', channel.name), 'neutral');
  };

  const handleAddSuggestion = (tpl: LaunchPlatformTemplate) => {
    const next = [...channels, createChannelFromTemplate(tpl)];
    onUpdateChannels(next);
    onNotify(t.projects.launchChannelAdded.replace('{name}', tpl.name), 'success');
  };

  const handleRestoreDefaults = () => {
    if (missingDefaults.length === 0) return;
    const restored = missingDefaults.map((tpl) => createChannelFromTemplate(tpl));
    onUpdateChannels([...channels, ...restored]);
    onNotify(t.projects.launchDefaultsRestored, 'success');
  };

  return (
    <div className="space-y-4">
      {/* Main Launch Checklist Surface */}
      <Surface className="overflow-hidden">
        <div className="space-y-4 border-b border-[#E6E4E0] p-5 dark:border-[#27272A]">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-[#18181B] dark:text-[#FAFAFA]">
                {t.projects.launchChecklistTitle}
              </h2>
              <p className="mt-0.5 text-xs text-[#71717A] dark:text-[#A1A1AA]">
                {t.projects.launchChecklistSubtitle}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {missingDefaults.length > 0 && (
                <Button variant="secondary" size="sm" onClick={handleRestoreDefaults}>
                  <RotateCcw className="h-3.5 w-3.5" />
                  {t.projects.launchRestoreDefaults}
                </Button>
              )}
              <Button variant="primary" size="sm" onClick={openCustomModal}>
                <Plus className="h-3.5 w-3.5" />
                {t.projects.launchAddCustom}
              </Button>
            </div>
          </div>

          {/* Progress bar + summary */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="tabular-nums text-[#52525B] dark:text-[#D4D4D8]">
                {t.projects.launchSummaryCounts
                  .replace('{live}', String(counts.live))
                  .replace('{submitted}', String(counts.submitted))
                  .replace('{planned}', String(counts.planned))}
              </span>
              <span className="tabular-nums font-semibold text-[#18181B] dark:text-[#FAFAFA]">
                {counts.live}/{counts.activeTotal} {t.projects.launchStatusLive.toLowerCase()}
              </span>
            </div>
            <div className="flex h-2 w-full overflow-hidden rounded-full bg-[#F0EEEA] dark:bg-[#27272A]">
              {counts.livePct > 0 && (
                <div
                  className="h-full bg-[#027A48] transition-all dark:bg-[#34D399]"
                  style={{ width: `${counts.livePct}%` }}
                />
              )}
              {counts.submittedPct > 0 && (
                <div
                  className="h-full bg-[#D97706] transition-all dark:bg-[#FBBF24]"
                  style={{ width: `${counts.submittedPct}%` }}
                />
              )}
            </div>
          </div>

          {/* Filters */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#F4F3F1] p-1 dark:bg-[#0C0C0E]">
              {(
                [
                  { id: 'all', label: t.projects.launchFilterAll, count: channels.length },
                  { id: 'planned', label: t.projects.launchStatusPlanned, count: counts.planned },
                  { id: 'submitted', label: t.projects.launchStatusSubmitted, count: counts.submitted },
                  { id: 'live', label: t.projects.launchStatusLive, count: counts.live },
                  { id: 'skipped', label: t.projects.launchStatusSkipped, count: counts.skipped },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setStatusFilter(item.id)}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums',
                    statusFilter === item.id
                      ? 'bg-white text-[#18181B] shadow-xs dark:bg-[#27272A] dark:text-[#FAFAFA]'
                      : 'text-[#71717A] hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]'
                  )}
                >
                  {item.label} ({item.count})
                </button>
              ))}
            </div>

            <Select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as LaunchChannelCategory | 'all')}
              className="h-8 py-1 text-xs"
              aria-label={t.projects.launchFieldCategory}
            >
              <option value="all">{t.projects.launchCategoryAll}</option>
              {ALL_LAUNCH_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {categoryLabel(cat)}
                </option>
              ))}
            </Select>
          </div>
        </div>

        {/* Channel Rows */}
        {filteredChannels.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <p className="text-sm text-[#71717A] dark:text-[#A1A1AA]">
              {t.projects.launchEmptyFilter}
            </p>
            {(statusFilter !== 'all' || categoryFilter !== 'all') && (
              <Button
                variant="secondary"
                size="sm"
                className="mt-3"
                onClick={() => {
                  setStatusFilter('all');
                  setCategoryFilter('all');
                }}
              >
                {t.projects.launchFilterAll}
              </Button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-[#E6E4E0] dark:divide-[#27272A]">
            {filteredChannels.map((channel) => {
              const safeSubmitUrl = sanitizeProjectUrl(channel.url);
              const safeListingUrl = sanitizeProjectUrl(channel.listingUrl);
              const host = getDisplayHost(channel.url);
              const formattedDate = channel.launchedAt
                ? formatDateTimeInTz(channel.launchedAt, timezone)
                : '';

              return (
                <div
                  key={channel.id}
                  className={cn(
                    'flex flex-col gap-3 px-5 py-3.5 transition-colors hover:bg-[#FAF9F7] sm:flex-row sm:items-center sm:justify-between dark:hover:bg-[#1E1E22]',
                    channel.status === 'skipped' && 'opacity-70'
                  )}
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <div
                      className={cn(
                        'mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border text-xs font-semibold tracking-tight select-none',
                        MONOGRAM_STYLES[channel.category]
                      )}
                      aria-hidden="true"
                    >
                      {getChannelMonogram(channel.name)}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {safeSubmitUrl ? (
                          <a
                            href={safeSubmitUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={cn(
                              'truncate text-sm font-semibold hover:text-[#C94B26] hover:underline dark:hover:text-[#F6A082]',
                              channel.status === 'skipped'
                                ? 'text-[#71717A] line-through dark:text-[#71717A]'
                                : 'text-[#18181B] dark:text-[#FAFAFA]'
                            )}
                          >
                            {channel.name}
                          </a>
                        ) : (
                          <span
                            className={cn(
                              'truncate text-sm font-semibold',
                              channel.status === 'skipped'
                                ? 'text-[#71717A] line-through dark:text-[#71717A]'
                                : 'text-[#18181B] dark:text-[#FAFAFA]'
                            )}
                          >
                            {channel.name}
                          </span>
                        )}
                        {safeListingUrl && (
                          <a
                            href={safeListingUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-medium text-[#027A48] hover:underline whitespace-nowrap shrink-0 dark:text-[#34D399]"
                          >
                            {t.projects.launchOpenListing}
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>

                      <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-[#71717A] dark:text-[#A1A1AA]">
                        <span>{categoryLabel(channel.category)}</span>
                        {host && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="truncate font-mono text-[11.5px]">{host}</span>
                          </>
                        )}
                        {formattedDate && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">{formattedDate}</span>
                          </>
                        )}
                        {channel.isCustom && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{t.projects.launchCategoryCustom}</span>
                          </>
                        )}
                      </div>

                      {channel.notes && (
                        <p className="mt-1 line-clamp-2 text-xs text-[#52525B] dark:text-[#A1A1AA]">
                          {channel.notes}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 pl-12 sm:pl-0 shrink-0">
                    <div className="flex items-center gap-1.5">
                      {renderStatusIcon(channel.status)}
                      <Select
                        value={channel.status}
                        onChange={(e) =>
                          handleStatusChange(channel.id, e.target.value as LaunchChannelStatus)
                        }
                        aria-label={`${channel.name} ${t.projects.launchFieldStatus}`}
                        className={cn(
                          'h-8 min-w-[108px] py-1 text-xs font-medium',
                          STATUS_SELECT_STYLES[channel.status]
                        )}
                      >
                        {ALL_LAUNCH_STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {statusLabel(s)}
                          </option>
                        ))}
                      </Select>
                    </div>

                    {safeSubmitUrl && (
                      <a
                        href={safeSubmitUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-lg p-1.5 text-[#71717A] hover:bg-[#F0EEEA] hover:text-[#C94B26] dark:text-[#A1A1AA] dark:hover:bg-[#27272A]"
                        title={t.projects.launchOpenSubmit}
                        aria-label={`${t.projects.launchOpenSubmit} ${channel.name}`}
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}

                    <button
                      type="button"
                      onClick={() => openEditModal(channel)}
                      className="rounded-lg p-1.5 text-[#71717A] hover:bg-[#F0EEEA] hover:text-[#18181B] cursor-pointer dark:text-[#A1A1AA] dark:hover:bg-[#27272A] dark:hover:text-[#FAFAFA]"
                      title={t.projects.launchEditChannel}
                      aria-label={`${t.projects.launchEditChannel} ${channel.name}`}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleRemoveChannel(channel)}
                      className="rounded-lg p-1.5 text-[#71717A] hover:bg-[#FEF2F2] hover:text-[#B91C1C] cursor-pointer dark:text-[#A1A1AA] dark:hover:bg-[#450A0A]/40"
                      title={t.projects.delete}
                      aria-label={`${t.projects.delete} ${channel.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Surface>

      {/* Suggested Platforms Surface */}
      <Surface className="p-5 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-[#18181B] dark:text-[#FAFAFA]">
              {t.projects.launchSuggestedTitle}
            </h2>
            <p className="mt-0.5 text-xs text-[#71717A] dark:text-[#A1A1AA]">
              {t.projects.launchSuggestedSubtitle}
            </p>
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-[#F4F3F1] p-1 shrink-0 dark:bg-[#0C0C0E]">
            {(
              [
                { id: 'all', label: t.projects.launchSuggestedAll },
                { id: 'global', label: t.projects.launchSuggestedGlobal },
                { id: 'china', label: t.projects.launchSuggestedChina },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSuggestedRegion(item.id)}
                className={cn(
                  'rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                  suggestedRegion === item.id
                    ? 'bg-white text-[#18181B] shadow-xs dark:bg-[#27272A] dark:text-[#FAFAFA]'
                    : 'text-[#71717A] hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]'
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {availableSuggestions.length === 0 ? (
          <p className="py-4 text-center text-xs text-[#71717A] dark:text-[#A1A1AA]">
            {t.projects.launchSuggestedAddedAll}
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-x-6 divide-y divide-[#E6E4E0] sm:grid-cols-2 lg:grid-cols-3 dark:divide-[#27272A]">
            {availableSuggestions.map((tpl) => (
              <div
                key={tpl.key}
                className="flex items-start justify-between gap-3 py-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <a
                      href={tpl.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="truncate text-sm font-medium text-[#18181B] hover:text-[#C94B26] hover:underline dark:text-[#F4F4F5] dark:hover:text-[#F6A082]"
                    >
                      {tpl.name}
                    </a>
                    <ExternalLink className="h-3 w-3 shrink-0 text-[#A1A1AA]" />
                  </div>
                  <div className="mt-0.5 text-[11.5px] text-[#71717A] dark:text-[#A1A1AA]">
                    {categoryLabel(tpl.category)} · {getDisplayHost(tpl.url)}
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs text-[#52525B] dark:text-[#A1A1AA]">
                    {lang === 'zh' ? tpl.noteZh : tpl.noteEn}
                  </p>
                </div>

                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => handleAddSuggestion(tpl)}
                  className="shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {t.projects.launchAddBtn}
                </Button>
              </div>
            ))}
          </div>
        )}
      </Surface>

      {/* Add Custom / Edit Channel Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingChannel ? t.projects.launchEditChannel : t.projects.launchAddCustom}
      >
        <form onSubmit={handleSaveChannel} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#D4D4D8]">
              {t.projects.launchFieldName} *
            </label>
            <Input
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
              placeholder={t.projects.launchFieldNamePlaceholder}
              required
              maxLength={80}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#D4D4D8]">
                {t.projects.launchFieldCategory}
              </label>
              <Select
                value={formCategory}
                onChange={(e) => setFormCategory(e.target.value as LaunchChannelCategory)}
                className="w-full"
              >
                {ALL_LAUNCH_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {categoryLabel(cat)}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#D4D4D8]">
                {t.projects.launchFieldStatus}
              </label>
              <Select
                value={formStatus}
                onChange={(e) => setFormStatus(e.target.value as LaunchChannelStatus)}
                className="w-full"
              >
                {ALL_LAUNCH_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {statusLabel(s)}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#D4D4D8]">
              {t.projects.launchFieldUrl}
            </label>
            <Input
              value={formUrl}
              onChange={(e) => setFormUrl(e.target.value)}
              placeholder={t.projects.launchFieldUrlPlaceholder}
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#D4D4D8]">
              {t.projects.launchFieldListingUrl}
            </label>
            <Input
              value={formListingUrl}
              onChange={(e) => setFormListingUrl(e.target.value)}
              placeholder={t.projects.launchFieldListingUrlPlaceholder}
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#D4D4D8]">
              {t.projects.launchFieldDate}
            </label>
            <DateTimePicker
              value={formLaunchedAt}
              onChange={setFormLaunchedAt}
              allowClear
              ariaLabel={t.projects.launchFieldDate}
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#D4D4D8]">
              {t.projects.launchFieldNotes}
            </label>
            <Textarea
              rows={3}
              value={formNotes}
              onChange={(e) => setFormNotes(e.target.value)}
              placeholder={t.projects.launchFieldNotesPlaceholder}
              maxLength={600}
            />
          </div>

          {formError && <p className="text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{formError}</p>}

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => setModalOpen(false)}>
              {t.projects.cancel}
            </Button>
            <Button type="submit" variant="primary" size="sm">
              {t.projects.launchSaveBtn}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
