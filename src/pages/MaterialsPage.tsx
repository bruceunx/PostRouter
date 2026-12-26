import { useMemo, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import {
  Bookmark,
  ClipboardCopy,
  ExternalLink,
  Eye,
  FilePlus2,
  Globe,
  Heart,
  MessageCircle,
  Play,
  Plus,
  Repeat2,
  Search,
  Trash2,
} from 'lucide-react';
import { PLATFORM_SPECS, type Platform, type SavedMaterial } from '@/src/lib/schemas';
import { useI18n } from '@/src/lib/i18n';
import { useWorkspace } from '@/src/lib/workspaceStore';
import { cn, copyToClipboard, formatDateTimeInTz, formatNumber } from '@/src/lib/utils';
import { Button, EmptyState, Input, Modal, PageHeader, SafeImage, Surface, Textarea } from '@/src/components/ui';

function safeExternalUrl(raw?: string | null): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function safeMediaUrl(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (trimmed.startsWith('/src/assets/images/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function getMaterialImages(item: SavedMaterial): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const rawList = [...(item.imageUrls ?? []), ...(item.thumbnailUrl ? [item.thumbnailUrl] : [])];
  for (const raw of rawList) {
    const safe = safeMediaUrl(raw);
    if (safe && !seen.has(safe)) {
      seen.add(safe);
      out.push(safe);
    }
  }
  return out;
}

function detectPlatformFromUrl(rawUrl: string): { platform?: Platform; siteName: string } {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, '');
    if (host === 'x.com' || host === 'twitter.com' || host.endsWith('.x.com')) return { platform: 'x', siteName: 'X' };
    if (host.endsWith('linkedin.com')) return { platform: 'linkedin', siteName: 'LinkedIn' };
    if (host.endsWith('facebook.com')) return { platform: 'facebook', siteName: 'Facebook' };
    if (host.endsWith('instagram.com')) return { platform: 'instagram', siteName: 'Instagram' };
    if (host.endsWith('tiktok.com')) return { platform: 'tiktok', siteName: 'TikTok' };
    if (host.endsWith('reddit.com')) return { platform: 'reddit', siteName: 'Reddit' };
    if (host.endsWith('xiaohongshu.com') || host.endsWith('rednote.com')) {
      return { platform: 'xiaohongshu', siteName: 'Xiaohongshu' };
    }
    if (host.endsWith('douyin.com')) return { platform: 'douyin', siteName: 'Douyin' };
    if (host.endsWith('bilibili.com')) return { platform: 'bilibili', siteName: 'Bilibili' };
    if (host.endsWith('mp.weixin.qq.com')) return { platform: 'wechat_mp', siteName: 'WeChat MP' };
    return { siteName: host };
  } catch {
    return { siteName: '' };
  }
}

function MaterialVideoPlayer({
  videoUrl,
  posterUrl,
  title,
  sourceHref,
  videoNotice,
  compact,
}: {
  videoUrl: string;
  posterUrl?: string | null;
  title: string;
  sourceHref: string | null;
  videoNotice: string;
  compact?: boolean;
}) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div className={cn('relative overflow-hidden rounded-lg border border-[#E4E7EC] dark:border-[#334155]', compact ? 'h-48' : 'h-64')}>
        <SafeImage src={posterUrl} alt={title} className="h-full w-full object-cover" />
        <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-black/80 via-black/45 to-transparent px-3 py-2.5 text-xs text-white">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <Play className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{videoNotice}</span>
          </span>
          {sourceHref && (
            <a
              href={sourceHref}
              target="_blank"
              rel="noopener noreferrer"
              className="shrink-0 font-medium underline underline-offset-2 hover:text-blue-200"
            >
              Open
            </a>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-lg border border-[#E4E7EC] bg-black dark:border-[#334155]">
      <video
        src={videoUrl}
        poster={posterUrl || undefined}
        controls
        playsInline
        preload="metadata"
        onError={() => setFailed(true)}
        className={cn('w-full bg-black object-contain', compact ? 'max-h-56' : 'max-h-80')}
      />
    </div>
  );
}

export function MaterialsPage() {
  const navigate = useNavigate();
  const { data, addMaterial, updateMaterial, deleteMaterial, notify } = useWorkspace();
  const { lang, t } = useI18n();

  const materials = data.materials ?? [];
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'platform' | 'blog'>('all');

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedMaterial = useMemo(
    () => (selectedId ? materials.find((m) => m.id === selectedId) ?? null : null),
    [materials, selectedId]
  );
  const [editNotes, setEditNotes] = useState('');
  const [editTagsText, setEditTagsText] = useState('');

  const [addOpen, setAddOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [newContent, setNewContent] = useState('');
  const [newSiteName, setNewSiteName] = useState('');
  const [newAuthor, setNewAuthor] = useState('');
  const [newImageUrl, setNewImageUrl] = useState('');
  const [newVideoUrl, setNewVideoUrl] = useState('');
  const [newTagsText, setNewTagsText] = useState('');
  const [newNotes, setNewNotes] = useState('');

  const filteredMaterials = useMemo(() => {
    const q = search.trim().toLowerCase();
    return materials.filter((item) => {
      if (sourceFilter !== 'all' && item.sourceType !== sourceFilter) return false;
      if (q) {
        const hay = `${item.title} ${item.content} ${item.excerpt} ${item.author} ${item.siteName} ${item.notes} ${item.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [materials, search, sourceFilter]);

  const openDetailModal = (item: SavedMaterial) => {
    setSelectedId(item.id);
    setEditNotes(item.notes || '');
    setEditTagsText((item.tags || []).join(', '));
  };

  const handleSaveDetail = () => {
    if (!selectedMaterial) return;
    const tags = editTagsText
      .split(',')
      .map((tag) => tag.trim().replace(/^#/, '').slice(0, 40))
      .filter(Boolean)
      .slice(0, 12);
    updateMaterial(selectedMaterial.id, {
      notes: editNotes.trim().slice(0, 2000),
      tags,
    });
    notify(t.materials.savedNotice, 'success');
    setSelectedId(null);
  };

  const handleCopy = async (item: SavedMaterial) => {
    const parts = [item.title];
    if (item.author || item.siteName) {
      parts.push([item.author, item.siteName].filter(Boolean).join(' · '));
    }
    const body = item.content || item.excerpt;
    if (body) parts.push('', body);
    if (item.notes) parts.push('', `Notes: ${item.notes}`);
    parts.push('', item.sourceUrl);
    await copyToClipboard(parts.join('\n'));
    notify(t.materials.copiedContent, 'success');
  };

  const handleCreatePostFromMaterial = (item: SavedMaterial) => {
    navigate({ to: '/posts/new', search: { materialId: item.id } });
  };

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUrl = safeExternalUrl(newUrl);
    if (!newTitle.trim()) {
      notify(lang === 'zh' ? '请填写标题' : 'Please enter a title', 'error');
      return;
    }
    if (!cleanUrl) {
      notify(lang === 'zh' ? '请输入有效的 http/https 链接' : 'Please enter a valid http or https URL', 'error');
      return;
    }
    const safeThumb = safeMediaUrl(newImageUrl);
    const safeVideo = safeMediaUrl(newVideoUrl);
    const detected = detectPlatformFromUrl(cleanUrl);
    const cleanContent = newContent.trim().slice(0, 15000);
    const tags = newTagsText
      .split(',')
      .map((tag) => tag.trim().replace(/^#/, '').slice(0, 40))
      .filter(Boolean)
      .slice(0, 12);

    addMaterial({
      title: newTitle.trim().slice(0, 200),
      content: cleanContent,
      excerpt: cleanContent.slice(0, 400),
      sourceUrl: cleanUrl.slice(0, 1000),
      sourceType: detected.platform ? 'platform' : 'blog',
      platform: detected.platform,
      siteName: (newSiteName.trim() || detected.siteName).slice(0, 120),
      author: newAuthor.trim().slice(0, 120),
      thumbnailUrl: safeThumb ?? undefined,
      imageUrls: safeThumb ? [safeThumb] : undefined,
      videoUrl: safeVideo ?? undefined,
      mediaType: safeVideo ? 'video' : safeThumb ? 'image' : 'text',
      tags,
      notes: newNotes.trim().slice(0, 2000),
    });

    setNewTitle('');
    setNewUrl('');
    setNewContent('');
    setNewSiteName('');
    setNewAuthor('');
    setNewImageUrl('');
    setNewVideoUrl('');
    setNewTagsText('');
    setNewNotes('');
    setAddOpen(false);
  };

  const sourceLabel = (item: SavedMaterial) => {
    if (item.platform) {
      const spec = PLATFORM_SPECS[item.platform];
      return lang === 'zh' ? spec.nativeName : spec.shortName;
    }
    return item.siteName || t.materials.sourceBlog;
  };

  const renderMetricsRow = (item: SavedMaterial, showLabels = false) => {
    const m = item.metrics;
    if (!m) return null;
    const entries = [
      { key: 'views', value: m.views, label: t.materials.views, icon: Eye },
      { key: 'likes', value: m.likes, label: t.materials.likes, icon: Heart },
      { key: 'reposts', value: m.reposts, label: t.materials.reposts, icon: Repeat2 },
      { key: 'comments', value: m.comments, label: t.materials.comments, icon: MessageCircle },
      { key: 'bookmarks', value: m.bookmarks, label: t.materials.bookmarks, icon: Bookmark },
    ].filter((entry): entry is typeof entry & { value: number } => typeof entry.value === 'number' && entry.value > 0);

    if (entries.length === 0) return null;

    return (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#475467] dark:text-[#94A3B8]">
        {entries.map((entry) => {
          const Icon = entry.icon;
          return (
            <span
              key={entry.key}
              title={entry.label}
              className="inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Icon className="h-3.5 w-3.5 text-[#667085] dark:text-[#64748B]" aria-hidden="true" />
              <span className="font-mono tabular-nums font-medium text-[#101828] dark:text-[#E2E8F0]">
                {formatNumber(entry.value)}
              </span>
              {showLabels && <span className="text-[#667085] dark:text-[#94A3B8]">{entry.label}</span>}
              {!showLabels && <span className="sr-only">{entry.label}</span>}
            </span>
          );
        })}
      </div>
    );
  };

  const selectedImages = selectedMaterial ? getMaterialImages(selectedMaterial) : [];
  const selectedVideoUrl = selectedMaterial ? safeMediaUrl(selectedMaterial.videoUrl) : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title={t.materials.title}
        description={t.materials.desc}
        actions={
          <Button variant="primary" onClick={() => setAddOpen(true)}>
            <Plus className="h-4 w-4" />
            {t.materials.addMaterial}
          </Button>
        }
      />

      {/* Search & Source Filter Bar */}
      <Surface className="p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#667085]" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.materials.searchPlaceholder}
              className="pl-9"
            />
          </div>
          <div className="flex items-center gap-1 rounded-lg border border-[#E4E7EC] bg-[#F9FAFB] p-1 dark:border-[#334155] dark:bg-[#0B0F17]">
            {(['all', 'platform', 'blog'] as const).map((key) => {
              const active = sourceFilter === key;
              const label =
                key === 'all'
                  ? t.materials.allSources
                  : key === 'platform'
                    ? t.materials.platformsOnly
                    : t.materials.blogsOnly;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSourceFilter(key)}
                  className={cn(
                    'rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap',
                    active
                      ? 'bg-white text-[#101828] shadow-xs dark:bg-[#1E293B] dark:text-[#F8FAFC]'
                      : 'text-[#667085] hover:text-[#101828] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
                  )}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      </Surface>

      {/* Materials Grid */}
      {filteredMaterials.length === 0 ? (
        <Surface>
          <EmptyState
            title={t.materials.emptyTitle}
            description={t.materials.emptyDesc}
            action={
              <Button variant="primary" onClick={() => setAddOpen(true)}>
                <Plus className="h-4 w-4" />
                {t.materials.addMaterial}
              </Button>
            }
          />
        </Surface>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {filteredMaterials.map((item) => {
            const href = safeExternalUrl(item.sourceUrl);
            const previewText = item.excerpt || item.content;
            const images = getMaterialImages(item);
            const videoUrl = safeMediaUrl(item.videoUrl);
            const posterUrl = images[0] || safeMediaUrl(item.thumbnailUrl);
            const isVideoPost = Boolean(videoUrl || item.mediaType === 'video');

            return (
              <Surface key={item.id} className="flex flex-col justify-between p-5">
                <div className="space-y-3">
                  {/* Quiet 1-line unboxed metadata */}
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#667085] dark:text-[#94A3B8]">
                    <span className="inline-flex items-center gap-1 font-medium text-[#1D4ED8] dark:text-[#60A5FA]">
                      {item.sourceType === 'platform' ? (
                        <Bookmark className="h-3.5 w-3.5" />
                      ) : (
                        <Globe className="h-3.5 w-3.5" />
                      )}
                      {sourceLabel(item)}
                    </span>
                    {item.siteName && item.platform && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{item.siteName}</span>
                      </>
                    )}
                    {item.author && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="truncate max-w-[160px]">{item.author}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-[11px] tabular-nums">
                      {item.publishedAt
                        ? `${t.materials.publishedAt} ${formatDateTimeInTz(item.publishedAt, data.timezone)}`
                        : `${t.materials.savedAt} ${formatDateTimeInTz(item.savedAt, data.timezone)}`}
                    </span>
                  </div>

                  {/* Primary Title & Text */}
                  <div className="space-y-1.5">
                    <button
                      type="button"
                      onClick={() => openDetailModal(item)}
                      className="text-left font-display text-base font-semibold leading-snug text-[#101828] hover:text-[#1D4ED8] cursor-pointer dark:text-[#F8FAFC] dark:hover:text-[#60A5FA]"
                    >
                      {item.title}
                    </button>
                    {previewText && (
                      <p className="line-clamp-3 text-sm leading-relaxed text-[#475467] dark:text-[#CBD5E1]">
                        {previewText}
                      </p>
                    )}
                  </div>

                  {/* Rendered Media (Video Player or Image Gallery) */}
                  {videoUrl ? (
                    <MaterialVideoPlayer
                      videoUrl={videoUrl}
                      posterUrl={posterUrl}
                      title={item.title}
                      sourceHref={href}
                      videoNotice={t.materials.videoNotice}
                      compact
                    />
                  ) : images.length === 1 ? (
                    <button
                      type="button"
                      onClick={() => openDetailModal(item)}
                      className="relative block w-full overflow-hidden rounded-lg border border-[#E4E7EC] cursor-pointer dark:border-[#334155]"
                    >
                      <SafeImage
                        src={images[0]}
                        alt={item.title}
                        className="h-48 w-full object-cover"
                      />
                      {isVideoPost && (
                        <div className="absolute inset-x-0 bottom-0 flex items-center gap-1.5 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-3 py-2 text-xs font-medium text-white">
                          <Play className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{t.materials.videoNotice}</span>
                        </div>
                      )}
                    </button>
                  ) : images.length > 1 ? (
                    <div
                      className={cn(
                        'grid gap-2',
                        images.length === 2 ? 'grid-cols-2' : 'grid-cols-3'
                      )}
                    >
                      {images.slice(0, 3).map((imgUrl, idx) => {
                        const extraCount = idx === 2 && images.length > 3 ? images.length - 3 : 0;
                        return (
                          <button
                            key={imgUrl}
                            type="button"
                            onClick={() => openDetailModal(item)}
                            className="relative overflow-hidden rounded-lg border border-[#E4E7EC] cursor-pointer dark:border-[#334155]"
                          >
                            <SafeImage
                              src={imgUrl}
                              alt={`${item.title} (${idx + 1})`}
                              className="h-32 w-full object-cover"
                            />
                            {extraCount > 0 && (
                              <div className="absolute inset-0 flex items-center justify-center bg-black/55 font-mono text-sm font-semibold text-white tabular-nums">
                                +{extraCount}
                              </div>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  ) : isVideoPost ? (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-[#E4E7EC] bg-[#F9FAFB] px-3 py-2.5 text-xs text-[#475467] dark:border-[#334155] dark:bg-[#0B0F17] dark:text-[#CBD5E1]">
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <Play className="h-3.5 w-3.5 shrink-0 text-[#1D4ED8] dark:text-[#60A5FA]" />
                        <span>{t.materials.videoNotice}</span>
                      </span>
                      {href && (
                        <a
                          href={href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="shrink-0 font-medium text-[#1D4ED8] hover:underline dark:text-[#60A5FA]"
                        >
                          {t.materials.openSource}
                        </a>
                      )}
                    </div>
                  ) : null}

                  {/* Engagement Metrics Strip */}
                  {renderMetricsRow(item)}

                  {item.notes && (
                    <div className="rounded-lg border border-[#E4E7EC] bg-[#F9FAFB] px-3 py-2 text-xs text-[#344054] dark:border-[#334155] dark:bg-[#0B0F17] dark:text-[#CBD5E1]">
                      {item.notes}
                    </div>
                  )}

                  {item.tags.length > 0 && (
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#667085] dark:text-[#94A3B8]">
                      {item.tags.map((tag) => (
                        <span key={tag} className="font-mono">
                          #{tag}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#E4E7EC] pt-3 dark:border-[#1E293B]">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => handleCreatePostFromMaterial(item)}
                    >
                      <FilePlus2 className="h-3.5 w-3.5" />
                      {t.materials.createPost}
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => void handleCopy(item)}>
                      <ClipboardCopy className="h-3.5 w-3.5" />
                      {t.materials.copyContent}
                    </Button>
                    {href && (
                      <a
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-2.5 text-xs font-medium text-[#344054] hover:bg-[#F9FAFB] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#E2E8F0] dark:hover:bg-[#1E293B]"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        {t.materials.openSource}
                      </a>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      deleteMaterial(item.id);
                      if (selectedId === item.id) setSelectedId(null);
                    }}
                    className="rounded-lg p-1.5 text-[#667085] hover:bg-[#FEF2F2] hover:text-[#B91C1C] cursor-pointer dark:hover:bg-[#450A0A]/40"
                    aria-label={t.common.delete}
                    title={t.common.delete}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </Surface>
            );
          })}
        </div>
      )}

      {/* Detail / Media / Notes Modal */}
      <Modal
        open={Boolean(selectedMaterial)}
        onClose={() => setSelectedId(null)}
        title={selectedMaterial?.title ?? ''}
        description={
          selectedMaterial
            ? [
                sourceLabel(selectedMaterial),
                selectedMaterial.author,
                selectedMaterial.publishedAt
                  ? `${t.materials.publishedAt} ${formatDateTimeInTz(selectedMaterial.publishedAt, data.timezone)}`
                  : null,
                `${t.materials.savedAt} ${formatDateTimeInTz(selectedMaterial.savedAt, data.timezone)}`,
              ]
                .filter(Boolean)
                .join(' · ')
            : undefined
        }
        wide
      >
        {selectedMaterial && (
          <div className="space-y-4">
            {renderMetricsRow(selectedMaterial, true)}

            {selectedVideoUrl && (
              <MaterialVideoPlayer
                videoUrl={selectedVideoUrl}
                posterUrl={selectedImages[0] || safeMediaUrl(selectedMaterial.thumbnailUrl)}
                title={selectedMaterial.title}
                sourceHref={safeExternalUrl(selectedMaterial.sourceUrl)}
                videoNotice={t.materials.videoNotice}
              />
            )}

            {selectedImages.length > 0 && (
              <div
                className={cn(
                  'grid gap-2.5',
                  selectedImages.length === 1 ? 'grid-cols-1' : 'grid-cols-2 sm:grid-cols-3'
                )}
              >
                {selectedImages.map((imgUrl, idx) => (
                  <a
                    key={imgUrl}
                    href={imgUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block overflow-hidden rounded-lg border border-[#E4E7EC] dark:border-[#334155]"
                  >
                    <SafeImage
                      src={imgUrl}
                      alt={`${selectedMaterial.title} (${idx + 1})`}
                      className={cn(
                        'w-full object-cover',
                        selectedImages.length === 1 ? 'max-h-72' : 'h-36'
                      )}
                    />
                  </a>
                ))}
              </div>
            )}

            {selectedMaterial.content && (
              <div className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded-lg border border-[#E4E7EC] bg-[#F9FAFB] p-3.5 text-sm leading-relaxed text-[#344054] dark:border-[#334155] dark:bg-[#0B0F17] dark:text-[#E2E8F0]">
                {selectedMaterial.content}
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
                {lang === 'zh' ? '个人笔记 / 创作角度' : 'Notes / Angle'}
              </label>
              <Textarea
                rows={3}
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                placeholder={t.materials.notesPlaceholder}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
                {t.materials.tagsLabel}
              </label>
              <Input
                value={editTagsText}
                onChange={(e) => setEditTagsText(e.target.value)}
                placeholder="growth, writing, workflow"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E4E7EC] pt-4 dark:border-[#1E293B]">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => handleCreatePostFromMaterial(selectedMaterial)}
                >
                  <FilePlus2 className="h-3.5 w-3.5" />
                  {t.materials.createPost}
                </Button>
                {safeExternalUrl(selectedMaterial.sourceUrl) && (
                  <a
                    href={safeExternalUrl(selectedMaterial.sourceUrl) || '#'}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-2.5 text-xs font-medium text-[#344054] hover:bg-[#F9FAFB] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#E2E8F0] dark:hover:bg-[#1E293B]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    {t.materials.openSource}
                  </a>
                )}
              </div>
              <div className="flex items-center gap-2">
                <Button variant="secondary" size="sm" onClick={() => setSelectedId(null)}>
                  {t.common.cancel}
                </Button>
                <Button variant="primary" size="sm" onClick={handleSaveDetail}>
                  {t.materials.saveNotes}
                </Button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Manual Add Material Modal */}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title={t.materials.addModalTitle}
        description={t.materials.addModalDesc}
      >
        <form onSubmit={handleAddSubmit} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
              {t.materials.titleLabel}
            </label>
            <Input
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder={lang === 'zh' ? '例如：关于创作者留存率的深度长文' : 'e.g. Deep dive on creator retention'}
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
              {t.materials.urlLabel}
            </label>
            <Input
              type="url"
              value={newUrl}
              onChange={(e) => setNewUrl(e.target.value)}
              placeholder="https://..."
              required
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
                {t.materials.siteLabel}
              </label>
              <Input
                value={newSiteName}
                onChange={(e) => setNewSiteName(e.target.value)}
                placeholder="Substack, X, Blog..."
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
                {t.materials.authorLabel}
              </label>
              <Input
                value={newAuthor}
                onChange={(e) => setNewAuthor(e.target.value)}
                placeholder="@handle or name"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
                {t.materials.imageUrlLabel}
              </label>
              <Input
                type="url"
                value={newImageUrl}
                onChange={(e) => setNewImageUrl(e.target.value)}
                placeholder="https://..."
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
                {t.materials.videoUrlLabel}
              </label>
              <Input
                type="url"
                value={newVideoUrl}
                onChange={(e) => setNewVideoUrl(e.target.value)}
                placeholder="https://.../video.mp4"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
              {t.materials.contentLabel}
            </label>
            <Textarea
              rows={4}
              value={newContent}
              onChange={(e) => setNewContent(e.target.value)}
              placeholder={lang === 'zh' ? '粘贴核心段落、观点或摘要...' : 'Paste key quote, excerpt, or article text...'}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
              {t.materials.tagsLabel}
            </label>
            <Input
              value={newTagsText}
              onChange={(e) => setNewTagsText(e.target.value)}
              placeholder="inspiration, distribution, product"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
              {lang === 'zh' ? '个人笔记（可选）' : 'Notes (optional)'}
            </label>
            <Textarea
              rows={2}
              value={newNotes}
              onChange={(e) => setNewNotes(e.target.value)}
              placeholder={t.materials.notesPlaceholder}
            />
          </div>
          <div className="flex items-center justify-end gap-2 border-t border-[#E4E7EC] pt-4 dark:border-[#1E293B]">
            <Button type="button" variant="secondary" onClick={() => setAddOpen(false)}>
              {t.common.cancel}
            </Button>
            <Button type="submit" variant="primary">
              {t.common.save}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
