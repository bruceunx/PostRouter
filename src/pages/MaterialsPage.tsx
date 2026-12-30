import { useMemo, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import {
  Bookmark,
  ClipboardCopy,
  Download,
  ExternalLink,
  Eye,
  FilePlus2,
  Globe,
  Heart,
  Languages,
  Loader2,
  MessageCircle,
  Play,
  Plus,
  Repeat2,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { PLATFORM_SPECS, type Platform, type SavedMaterial } from '@/src/lib/schemas';
import { requestAiAssist, TARGET_LANGUAGES } from '@/src/lib/aiApi';
import { useI18n } from '@/src/lib/i18n';
import { extractSvgFromText, isSvgImageUrl } from '@/src/lib/safeSvg';
import { useWorkspace } from '@/src/lib/workspaceStore';
import { cn, copyToClipboard, formatDateTimeInTz, formatNumber } from '@/src/lib/utils';
import { Button, EmptyState, Input, LoadingSkeleton, Modal, PageHeader, SafeImage, Select, Surface, Textarea } from '@/src/components/ui';
import { ConfirmModal } from '@/src/components/ConfirmModal';
import { Pagination, usePagination } from '@/src/components/Pagination';
import { FormattedMaterialContent, FormattedMaterialPreview } from '@/src/components/FormattedMaterialText';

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

interface MaterialVisualItem {
  src: string;
  isSvg: boolean;
  isInlineSvg: boolean;
  rawSanitizedSvg?: string;
}

function getMaterialMedia(item: SavedMaterial): {
  images: MaterialVisualItem[];
  cleanedContent: string;
  cleanedPreviewText: string;
} {
  const seen = new Set<string>();
  const out: MaterialVisualItem[] = [];
  const rawList = [...(item.imageUrls ?? []), ...(item.thumbnailUrl ? [item.thumbnailUrl] : [])];
  for (const raw of rawList) {
    const safe = safeMediaUrl(raw);
    if (safe && !seen.has(safe)) {
      seen.add(safe);
      out.push({
        src: safe,
        isSvg: isSvgImageUrl(safe),
        isInlineSvg: false,
      });
    }
  }

  const rawBody = item.content || item.excerpt || '';
  const bodyExtracted = extractSvgFromText(rawBody);
  const previewRaw = item.excerpt || item.content || '';
  const previewExtracted =
    previewRaw === rawBody ? bodyExtracted : extractSvgFromText(previewRaw);

  for (const svg of bodyExtracted.svgs) {
    if (!seen.has(svg.dataUrl) && out.length < 12) {
      seen.add(svg.dataUrl);
      out.push({
        src: svg.dataUrl,
        isSvg: true,
        isInlineSvg: true,
        rawSanitizedSvg: svg.rawSanitized,
      });
    }
  }

  return {
    images: out,
    cleanedContent: bodyExtracted.cleanedText,
    cleanedPreviewText: previewExtracted.cleanedText,
  };
}

function downloadSanitizedSvg(rawSvg: string, title: string, index: number) {
  const blob = new Blob([rawSvg], { type: 'image/svg+xml;charset=utf-8' });
  const objectUrl = URL.createObjectURL(blob);
  const safeBase =
    title
      .toLowerCase()
      .replace(/[^a-z0-9\u4e00-\u9fa5_-]+/gi, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'material-graphic';
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = `${safeBase}-${index + 1}.svg`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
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

function sanitizeAllowedEmbedUrl(raw?: string | null): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname;

    if (
      (host === 'www.youtube-nocookie.com' ||
        host === 'youtube-nocookie.com' ||
        host === 'www.youtube.com' ||
        host === 'youtube.com') &&
      path.startsWith('/embed/')
    ) {
      return parsed.toString();
    }
    if (host === 'player.vimeo.com' && /^\/video\/\d+/.test(path)) {
      return parsed.toString();
    }
    if (host === 'player.bilibili.com' && path === '/player.html' && (parsed.searchParams.has('bvid') || parsed.searchParams.has('aid'))) {
      return parsed.toString();
    }
    if ((host === 'www.loom.com' || host === 'loom.com') && path.startsWith('/embed/')) {
      return parsed.toString();
    }
    if ((host === 'www.tiktok.com' || host === 'tiktok.com') && path.startsWith('/embed/')) {
      return parsed.toString();
    }
    if ((host === 'www.instagram.com' || host === 'instagram.com') && /^\/(p|reel|tv)\/[A-Za-z0-9_-]+\/embed\/?$/.test(path)) {
      return parsed.toString();
    }
    if (host === 'platform.twitter.com' && path === '/embed/Tweet.html' && parsed.searchParams.has('id')) {
      return parsed.toString();
    }
    if (host === 'fast.wistia.net' && path.startsWith('/embed/')) {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function deriveEmbedFromSourceUrl(
  rawUrl?: string | null,
  allowSocialEmbed = false
): { embedUrl: string | null; posterUrl?: string } {
  if (!rawUrl) return { embedUrl: null };
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return { embedUrl: null };
    const host = u.hostname.toLowerCase().replace(/^www\./, '');

    if (host === 'youtu.be') {
      const id = u.pathname.replace(/^\/+/, '').split('/')[0];
      if (/^[A-Za-z0-9_-]{6,20}$/.test(id)) {
        return {
          embedUrl: `https://www.youtube-nocookie.com/embed/${id}?rel=0`,
          posterUrl: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
        };
      }
    }

    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
      let id = u.searchParams.get('v') || '';
      if (!id) {
        const m = u.pathname.match(/^\/(?:embed|shorts|live)\/([A-Za-z0-9_-]{6,20})/);
        if (m) id = m[1];
      }
      if (/^[A-Za-z0-9_-]{6,20}$/.test(id)) {
        return {
          embedUrl: `https://www.youtube-nocookie.com/embed/${id}?rel=0`,
          posterUrl: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
        };
      }
    }

    if (host === 'bilibili.com' || host === 'm.bilibili.com') {
      const bvMatch = u.pathname.match(/\/video\/(BV[0-9A-Za-z]+)/i);
      if (bvMatch) {
        return {
          embedUrl: `https://player.bilibili.com/player.html?bvid=${encodeURIComponent(bvMatch[1])}&autoplay=0`,
        };
      }
    }

    if (host === 'vimeo.com') {
      const vimeoMatch = u.pathname.match(/^\/(\d+)/);
      if (vimeoMatch) {
        return { embedUrl: `https://player.vimeo.com/video/${vimeoMatch[1]}` };
      }
    }

    if (host === 'loom.com') {
      const loomMatch = u.pathname.match(/^\/(?:share|embed)\/([A-Za-z0-9]+)/);
      if (loomMatch) {
        return { embedUrl: `https://www.loom.com/embed/${loomMatch[1]}` };
      }
    }

    if (host === 'tiktok.com') {
      const ttMatch = u.pathname.match(/\/video\/(\d+)/);
      if (ttMatch) {
        return { embedUrl: `https://www.tiktok.com/embed/v2/${ttMatch[1]}` };
      }
    }

    if (allowSocialEmbed && (host === 'x.com' || host === 'twitter.com')) {
      const tweetMatch = u.pathname.match(/\/status\/(\d+)/);
      if (tweetMatch) {
        return {
          embedUrl: `https://platform.twitter.com/embed/Tweet.html?id=${tweetMatch[1]}&dnt=true`,
        };
      }
    }

    if (allowSocialEmbed && host === 'instagram.com') {
      const igMatch = u.pathname.match(/^\/(p|reel|tv)\/([A-Za-z0-9_-]+)/);
      if (igMatch) {
        return {
          embedUrl: `https://www.instagram.com/${igMatch[1]}/${igMatch[2]}/embed/`,
        };
      }
    }

    return { embedUrl: null };
  } catch {
    return { embedUrl: null };
  }
}

function resolveMaterialEmbedUrl(item: SavedMaterial, theme: 'light' | 'dark'): string | null {
  const directEmbed = sanitizeAllowedEmbedUrl(item.embedUrl);
  const derived = directEmbed
    ? directEmbed
    : deriveEmbedFromSourceUrl(item.sourceUrl, item.mediaType === 'video').embedUrl;
  if (!derived) return null;

  try {
    const parsed = new URL(derived);
    if (parsed.hostname.toLowerCase() === 'platform.twitter.com') {
      parsed.searchParams.set('dnt', 'true');
      parsed.searchParams.set('theme', theme === 'dark' ? 'dark' : 'light');
      return parsed.toString();
    }
    return parsed.toString();
  } catch {
    return derived;
  }
}

function isVerticalEmbedUrl(embedUrl: string): boolean {
  try {
    const host = new URL(embedUrl).hostname.toLowerCase();
    return (
      host === 'platform.twitter.com' ||
      host.endsWith('tiktok.com') ||
      host.endsWith('instagram.com')
    );
  } catch {
    return false;
  }
}

function MaterialVideoPlayer({
  videoUrl,
  embedUrl,
  posterUrl,
  title,
  sourceHref,
  videoNotice,
  playVideoLabel,
  closePlayerLabel,
  openSourceLabel,
  compact,
  autoEmbed,
}: {
  videoUrl?: string | null;
  embedUrl?: string | null;
  posterUrl?: string | null;
  title: string;
  sourceHref: string | null;
  videoNotice: string;
  playVideoLabel: string;
  closePlayerLabel: string;
  openSourceLabel: string;
  compact?: boolean;
  autoEmbed?: boolean;
}) {
  const [videoFailed, setVideoFailed] = useState(false);
  const [embedActive, setEmbedActive] = useState(Boolean(autoEmbed));

  const showDirectVideo = Boolean(videoUrl && !videoFailed);
  if (showDirectVideo && videoUrl) {
    return (
      <div className="overflow-hidden rounded-lg border border-[#E6E4E0] bg-black dark:border-[#3F3F46]">
        <video
          src={videoUrl}
          poster={posterUrl || undefined}
          controls
          playsInline
          preload="metadata"
          onError={() => setVideoFailed(true)}
          className={cn('w-full bg-black object-contain', compact ? 'max-h-56' : 'max-h-80')}
        />
      </div>
    );
  }

  if (embedUrl) {
    const vertical = isVerticalEmbedUrl(embedUrl);

    if (compact && !embedActive) {
      return (
        <div
          className={cn(
            'group relative overflow-hidden rounded-lg border border-[#E6E4E0] bg-[#121215] dark:border-[#3F3F46]',
            'h-48'
          )}
        >
          {posterUrl ? (
            <SafeImage src={posterUrl} alt={title} className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#121215] via-[#27272A] to-[#121215]" />
          )}
          <div className="absolute inset-0 flex items-center justify-center bg-black/25 transition-colors group-hover:bg-black/35">
            <button
              type="button"
              onClick={() => setEmbedActive(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-white/25 bg-black/80 px-4 py-2 text-xs font-semibold text-white shadow-sm backdrop-blur-xs transition hover:bg-black cursor-pointer"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              <span>{playVideoLabel}</span>
            </button>
          </div>
          {sourceHref && (
            <a
              href={sourceHref}
              target="_blank"
              rel="noopener noreferrer"
              className="absolute bottom-2 right-2.5 rounded-md bg-black/75 px-2 py-1 text-[12px] font-medium text-white hover:bg-black"
            >
              {openSourceLabel}
            </a>
          )}
        </div>
      );
    }

    return (
      <div className="overflow-hidden rounded-lg border border-[#E6E4E0] bg-[#121215] dark:border-[#3F3F46]">
        {compact && (
          <div className="flex items-center justify-between gap-2 border-b border-[#27272A] bg-[#0C0C0E] px-3 py-1.5 text-xs text-[#D4D4D8]">
            <button
              type="button"
              onClick={() => setEmbedActive(false)}
              className="inline-flex items-center gap-1 font-medium text-white hover:text-[#F07C56] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
              <span>{closePlayerLabel}</span>
            </button>
            {sourceHref && (
              <a
                href={sourceHref}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-[#A1A1AA] hover:text-white"
              >
                {openSourceLabel}
              </a>
            )}
          </div>
        )}
        <div
          className={cn(
            'w-full bg-black',
            vertical ? (compact ? 'h-[320px]' : 'h-[400px]') : 'aspect-video'
          )}
        >
          <iframe
            src={embedUrl}
            title={title}
            className="h-full w-full border-0"
            sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"
            allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
            allowFullScreen
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
          />
        </div>
      </div>
    );
  }

  return (
    <div className={cn('relative overflow-hidden rounded-lg border border-[#E6E4E0] dark:border-[#3F3F46]', compact ? 'h-48' : 'h-64')}>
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
            {openSourceLabel}
          </a>
        )}
      </div>
    </div>
  );
}

export function MaterialsPage() {
  const navigate = useNavigate();
  const { data, isLoading, theme, addMaterial, updateMaterial, deleteMaterial, deleteMaterials, notify } = useWorkspace();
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

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);
  const [pendingDeleteMaterial, setPendingDeleteMaterial] = useState<SavedMaterial | null>(null);
  const [lightboxSvg, setLightboxSvg] = useState<{
    src: string;
    rawSanitizedSvg: string;
    title: string;
    index: number;
  } | null>(null);

  const [translateLang, setTranslateLang] = useState(() =>
    lang === 'zh' ? 'Simplified Chinese (简体中文)' : 'English'
  );
  const [translatingMaterial, setTranslatingMaterial] = useState(false);
  const [materialTranslation, setMaterialTranslation] = useState<{
    id: string;
    lang: string;
    title: string;
    body: string;
  } | null>(null);
  const [showTranslated, setShowTranslated] = useState(false);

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

  const pagination = usePagination(filteredMaterials.length, {
    defaultPageSize: 12,
    resetKey: `${sourceFilter}|${search}`,
  });

  const pagedMaterials = useMemo(
    () => filteredMaterials.slice(pagination.startIndex, pagination.endIndex),
    [filteredMaterials, pagination.endIndex, pagination.startIndex]
  );

  const filteredIdSet = useMemo(() => new Set(filteredMaterials.map((m) => m.id)), [filteredMaterials]);
  const selectedInView = useMemo(
    () => Array.from(selectedIds).filter((id) => filteredIdSet.has(id)),
    [filteredIdSet, selectedIds]
  );
  const selectedInViewSet = useMemo(() => new Set(selectedInView), [selectedInView]);
  const allFilteredSelected = filteredMaterials.length > 0 && selectedInView.length === filteredMaterials.length;

  const toggleSelectMaterial = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const id of filteredIdSet) next.delete(id);
        return next;
      });
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const id of filteredIdSet) next.add(id);
        return next;
      });
    }
  };

  const handleConfirmBatchDelete = () => {
    if (selectedInView.length === 0) {
      setBatchDeleteOpen(false);
      return;
    }
    const toDelete = new Set(selectedInView);
    deleteMaterials(selectedInView);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const id of toDelete) next.delete(id);
      return next;
    });
    if (selectedId && toDelete.has(selectedId)) {
      setSelectedId(null);
    }
    setBatchDeleteOpen(false);
  };

  const openDetailModal = (item: SavedMaterial) => {
    setSelectedId(item.id);
    setEditNotes(item.notes || '');
    setEditTagsText((item.tags || []).join(', '));
    setShowTranslated(materialTranslation?.id === item.id);
  };

  const handleTranslateSelectedMaterial = async () => {
    if (!selectedMaterial || translatingMaterial) return;
    const sourceText = extractSvgFromText(
      (selectedMaterial.content || selectedMaterial.excerpt || '').trim()
    ).cleanedText.trim();
    if (!sourceText && !selectedMaterial.title.trim()) {
      notify(t.ai.needInputNotice, 'warning');
      return;
    }

    setTranslatingMaterial(true);
    const res = await requestAiAssist({
      action: 'translate',
      title: selectedMaterial.title,
      body: sourceText,
      targetLanguage: translateLang,
      platform: selectedMaterial.platform ?? 'general',
    });
    setTranslatingMaterial(false);

    if (!res.ok) {
      notify(res.error, 'error');
      return;
    }

    setMaterialTranslation({
      id: selectedMaterial.id,
      lang: translateLang,
      title: res.title || selectedMaterial.title,
      body: res.body || sourceText,
    });
    setShowTranslated(true);
    notify(t.ai.translatedNotice, 'success');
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
    const derivedEmbed = deriveEmbedFromSourceUrl(cleanUrl, Boolean(safeVideo));
    const finalThumb = safeThumb ?? derivedEmbed.posterUrl ?? undefined;
    const detected = detectPlatformFromUrl(cleanUrl);
    const cleanContent = newContent.trim().slice(0, 30000);
    const hasInlineSvg = extractSvgFromText(cleanContent).svgs.length > 0;
    const tags = newTagsText
      .split(',')
      .map((tag) => tag.trim().replace(/^#/, '').slice(0, 40))
      .filter(Boolean)
      .slice(0, 12);

    addMaterial({
      title: newTitle.trim().slice(0, 200),
      content: cleanContent,
      excerpt: cleanContent.slice(0, 700),
      sourceUrl: cleanUrl.slice(0, 1000),
      sourceType: detected.platform ? 'platform' : 'blog',
      platform: detected.platform,
      siteName: (newSiteName.trim() || detected.siteName).slice(0, 120),
      author: newAuthor.trim().slice(0, 120),
      thumbnailUrl: finalThumb,
      imageUrls: finalThumb ? [finalThumb] : undefined,
      videoUrl: safeVideo ?? undefined,
      embedUrl: derivedEmbed.embedUrl ?? undefined,
      mediaType: safeVideo || derivedEmbed.embedUrl ? 'video' : finalThumb || hasInlineSvg ? 'image' : 'text',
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
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#52525B] dark:text-[#A1A1AA]">
        {entries.map((entry) => {
          const Icon = entry.icon;
          return (
            <span
              key={entry.key}
              title={entry.label}
              className="inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Icon className="h-3.5 w-3.5 text-[#71717A] dark:text-[#71717A]" aria-hidden="true" />
              <span className="font-mono tabular-nums font-medium text-[#18181B] dark:text-[#E4E4E7]">
                {formatNumber(entry.value)}
              </span>
              {showLabels && <span className="text-[#71717A] dark:text-[#A1A1AA]">{entry.label}</span>}
              {!showLabels && <span className="sr-only">{entry.label}</span>}
            </span>
          );
        })}
      </div>
    );
  };

  const selectedMedia = selectedMaterial ? getMaterialMedia(selectedMaterial) : null;
  const selectedImages = selectedMedia?.images ?? [];
  const selectedCleanedContent = selectedMedia?.cleanedContent ?? '';
  const selectedVideoUrl = selectedMaterial ? safeMediaUrl(selectedMaterial.videoUrl) : null;
  const selectedEmbedUrl = selectedMaterial ? resolveMaterialEmbedUrl(selectedMaterial, theme) : null;
  const activeTranslation =
    selectedMaterial && materialTranslation?.id === selectedMaterial.id ? materialTranslation : null;
  const showingTranslated = Boolean(activeTranslation && showTranslated);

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
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#71717A]" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.materials.searchPlaceholder}
              className="pl-9"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {filteredMaterials.length > 0 && (
              <label className="inline-flex items-center gap-2 rounded-lg border border-[#E6E4E0] bg-[#FAF9F7] px-3 py-1.5 text-xs font-medium text-[#3F3F46] cursor-pointer hover:bg-[#F0EEEA] whitespace-nowrap shrink-0 dark:border-[#3F3F46] dark:bg-[#0C0C0E] dark:text-[#E4E4E7] dark:hover:bg-[#27272A]">
                <input
                  type="checkbox"
                  checked={allFilteredSelected}
                  onChange={toggleSelectAllFiltered}
                  className="h-3.5 w-3.5 rounded border-[#D8D5CF] text-[#C94B26] focus:ring-[#C94B26] cursor-pointer dark:border-[#475569] dark:bg-[#121215]"
                />
                <span>{allFilteredSelected ? t.materials.deselectAll : t.materials.selectAll}</span>
              </label>
            )}
            <div className="flex items-center gap-1 rounded-lg border border-[#E6E4E0] bg-[#FAF9F7] p-1 dark:border-[#3F3F46] dark:bg-[#0C0C0E]">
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
                        ? 'bg-white text-[#18181B] shadow-xs dark:bg-[#27272A] dark:text-[#FAFAFA]'
                        : 'text-[#71717A] hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]'
                    )}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </Surface>

      {/* Batch Selection Action Bar */}
      {selectedInView.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#F4C8B8] bg-[#FDF1EC] px-4 py-2.5 text-xs dark:border-[#431A0F] dark:bg-[#172554]/40">
          <span className="font-medium text-[#431A0F] dark:text-[#DBEAFE]">
            <span className="font-mono tabular-nums">{selectedInView.length}</span>{' '}
            {t.materials.selectedCountSuffix}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {!allFilteredSelected && (
              <Button
                variant="ghost"
                size="sm"
                onClick={toggleSelectAllFiltered}
                className="h-7 px-2 text-xs whitespace-nowrap shrink-0"
              >
                {t.materials.selectAll}
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setSelectedIds(new Set())}
              className="h-7 px-2 text-xs whitespace-nowrap shrink-0"
            >
              {t.materials.clearSelection}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setBatchDeleteOpen(true)}
              className="h-7 px-2.5 text-xs text-[#B42318] border-[#FDA29B] hover:bg-[#FEF3F2] whitespace-nowrap shrink-0 dark:border-[#7F1D1D] dark:text-[#FCA5A5] dark:hover:bg-[#7F1D1D]/30"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {t.materials.deleteSelected}
            </Button>
          </div>
        </div>
      )}

      {/* Materials Grid */}
      {isLoading ? (
        <LoadingSkeleton variant="cards" count={4} />
      ) : filteredMaterials.length === 0 ? (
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
        <div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {pagedMaterials.map((item) => {
            const href = safeExternalUrl(item.sourceUrl);
            const { images, cleanedPreviewText } = getMaterialMedia(item);
            const previewText = cleanedPreviewText;
            const videoUrl = safeMediaUrl(item.videoUrl);
            const embedUrl = resolveMaterialEmbedUrl(item, theme);
            const posterUrl = images[0]?.src || safeMediaUrl(item.thumbnailUrl);
            const isVideoPost = Boolean(videoUrl || embedUrl || item.mediaType === 'video');
            const isSelected = selectedInViewSet.has(item.id);

            return (
              <Surface
                key={item.id}
                className={cn(
                  'flex flex-col justify-between p-5 transition-colors',
                  isSelected && 'border-[#C94B26] ring-1 ring-[#C94B26]/20 dark:border-[#F07C56] dark:ring-[#F07C56]/20'
                )}
              >
                <div className="space-y-3">
                  {/* Quiet 1-line unboxed metadata + Selection checkbox */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#71717A] dark:text-[#A1A1AA]">
                      <span className="inline-flex items-center gap-1 font-medium text-[#C94B26] dark:text-[#F07C56]">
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
                      <span className="font-mono text-[12px] tabular-nums">
                        {item.publishedAt
                          ? `${t.materials.publishedAt} ${formatDateTimeInTz(item.publishedAt, data.timezone)}`
                          : `${t.materials.savedAt} ${formatDateTimeInTz(item.savedAt, data.timezone)}`}
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleSelectMaterial(item.id)}
                      aria-label={lang === 'zh' ? `选择 ${item.title}` : `Select ${item.title}`}
                      className="mt-0.5 h-4 w-4 shrink-0 rounded border-[#D8D5CF] text-[#C94B26] focus:ring-[#C94B26] cursor-pointer dark:border-[#475569] dark:bg-[#121215]"
                    />
                  </div>

                  {/* Primary Title & Text */}
                  <div className="space-y-1.5">
                    <button
                      type="button"
                      onClick={() => openDetailModal(item)}
                      className="text-left font-display text-base font-semibold leading-snug text-[#18181B] hover:text-[#C94B26] cursor-pointer dark:text-[#FAFAFA] dark:hover:text-[#F07C56]"
                    >
                      {item.title}
                    </button>
                    {previewText && <FormattedMaterialPreview text={previewText} />}
                  </div>

                  {/* Rendered Media (Direct Video, Click-to-Play Embed, or Image Gallery) */}
                  {videoUrl || embedUrl ? (
                    <MaterialVideoPlayer
                      videoUrl={videoUrl}
                      embedUrl={embedUrl}
                      posterUrl={posterUrl}
                      title={item.title}
                      sourceHref={href}
                      videoNotice={t.materials.videoNotice}
                      playVideoLabel={t.materials.playVideo}
                      closePlayerLabel={t.materials.closePlayer}
                      openSourceLabel={t.materials.openSource}
                      compact
                    />
                  ) : images.length === 1 ? (
                    <button
                      type="button"
                      onClick={() => openDetailModal(item)}
                      className={cn(
                        'relative block w-full overflow-hidden rounded-lg border border-[#E6E4E0] cursor-pointer dark:border-[#3F3F46]',
                        images[0].isSvg && 'bg-white dark:bg-[#121215]'
                      )}
                    >
                      <SafeImage
                        src={images[0].src}
                        alt={item.title}
                        className={cn(
                          'h-48 w-full',
                          images[0].isSvg ? 'object-contain p-2' : 'object-cover'
                        )}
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
                      {images.slice(0, 3).map((mediaItem, idx) => {
                        const extraCount = idx === 2 && images.length > 3 ? images.length - 3 : 0;
                        return (
                          <button
                            key={`${mediaItem.src.slice(0, 64)}-${idx}`}
                            type="button"
                            onClick={() => openDetailModal(item)}
                            className={cn(
                              'relative overflow-hidden rounded-lg border border-[#E6E4E0] cursor-pointer dark:border-[#3F3F46]',
                              mediaItem.isSvg && 'bg-white dark:bg-[#121215]'
                            )}
                          >
                            <SafeImage
                              src={mediaItem.src}
                              alt={`${item.title} (${idx + 1})`}
                              className={cn(
                                'h-32 w-full',
                                mediaItem.isSvg ? 'object-contain p-1.5' : 'object-cover'
                              )}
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
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-[#E6E4E0] bg-[#FAF9F7] px-3 py-2.5 text-xs text-[#52525B] dark:border-[#3F3F46] dark:bg-[#0C0C0E] dark:text-[#D4D4D8]">
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <Play className="h-3.5 w-3.5 shrink-0 text-[#C94B26] dark:text-[#F07C56]" />
                        <span>{t.materials.videoNotice}</span>
                      </span>
                      {href && (
                        <a
                          href={href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="shrink-0 font-medium text-[#C94B26] hover:underline dark:text-[#F07C56]"
                        >
                          {t.materials.openSource}
                        </a>
                      )}
                    </div>
                  ) : null}

                  {/* Engagement Metrics Strip */}
                  {renderMetricsRow(item)}

                  {item.notes && (
                    <div className="rounded-lg border border-[#E6E4E0] bg-[#FAF9F7] px-3 py-2 text-xs text-[#3F3F46] dark:border-[#3F3F46] dark:bg-[#0C0C0E] dark:text-[#D4D4D8]">
                      {item.notes}
                    </div>
                  )}

                  {item.tags.length > 0 && (
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#71717A] dark:text-[#A1A1AA]">
                      {item.tags.map((tag) => (
                        <span key={tag} className="font-mono">
                          #{tag}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#E6E4E0] pt-3 dark:border-[#27272A]">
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
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#D8D5CF] bg-white px-2.5 text-xs font-medium text-[#3F3F46] hover:bg-[#FAF9F7] dark:border-[#3F3F46] dark:bg-[#121215] dark:text-[#E4E4E7] dark:hover:bg-[#27272A]"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        {t.materials.openSource}
                      </a>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setPendingDeleteMaterial(item)}
                    className="rounded-lg p-1.5 text-[#71717A] hover:bg-[#FEF2F2] hover:text-[#B91C1C] cursor-pointer dark:hover:bg-[#450A0A]/40"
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
        <Pagination
          variant="standalone"
          page={pagination.page}
          pageSize={pagination.pageSize}
          totalItems={filteredMaterials.length}
          pageSizeOptions={[12, 24, 48, 96]}
          onPageChange={pagination.setPage}
          onPageSizeChange={pagination.setPageSize}
        />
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

            {(selectedVideoUrl || selectedEmbedUrl) && (
              <MaterialVideoPlayer
                key={selectedMaterial.id}
                videoUrl={selectedVideoUrl}
                embedUrl={selectedEmbedUrl}
                posterUrl={selectedImages[0]?.src || safeMediaUrl(selectedMaterial.thumbnailUrl)}
                title={selectedMaterial.title}
                sourceHref={safeExternalUrl(selectedMaterial.sourceUrl)}
                videoNotice={t.materials.videoNotice}
                playVideoLabel={t.materials.playVideo}
                closePlayerLabel={t.materials.closePlayer}
                openSourceLabel={t.materials.openSource}
                autoEmbed
              />
            )}

            {selectedImages.length > 0 && (
              <div
                className={cn(
                  'grid gap-2.5',
                  selectedImages.length === 1 ? 'grid-cols-1' : 'grid-cols-2 sm:grid-cols-3'
                )}
              >
                {selectedImages.map((mediaItem, idx) =>
                  mediaItem.isInlineSvg && mediaItem.rawSanitizedSvg ? (
                    <button
                      key={`${mediaItem.src.slice(0, 64)}-${idx}`}
                      type="button"
                      onClick={() =>
                        setLightboxSvg({
                          src: mediaItem.src,
                          rawSanitizedSvg: mediaItem.rawSanitizedSvg!,
                          title: selectedMaterial.title,
                          index: idx,
                        })
                      }
                      className="block overflow-hidden rounded-lg border border-[#E6E4E0] bg-white cursor-pointer transition-colors hover:border-[#C94B26] dark:border-[#3F3F46] dark:bg-[#121215] dark:hover:border-[#F07C56]"
                    >
                      <SafeImage
                        src={mediaItem.src}
                        alt={`${selectedMaterial.title} (SVG ${idx + 1})`}
                        className={cn(
                          'w-full object-contain p-2',
                          selectedImages.length === 1 ? 'max-h-72' : 'h-36'
                        )}
                      />
                    </button>
                  ) : (
                    <a
                      key={`${mediaItem.src.slice(0, 64)}-${idx}`}
                      href={mediaItem.src}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={cn(
                        'block overflow-hidden rounded-lg border border-[#E6E4E0] dark:border-[#3F3F46]',
                        mediaItem.isSvg && 'bg-white dark:bg-[#121215]'
                      )}
                    >
                      <SafeImage
                        src={mediaItem.src}
                        alt={`${selectedMaterial.title} (${idx + 1})`}
                        className={cn(
                          'w-full',
                          mediaItem.isSvg ? 'object-contain p-2' : 'object-cover',
                          selectedImages.length === 1 ? 'max-h-72' : 'h-36'
                        )}
                      />
                    </a>
                  )
                )}
              </div>
            )}

            {selectedCleanedContent && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E6E4E0] bg-[#FAFAFA] px-3 py-2 dark:border-[#27272A] dark:bg-[#121215]/70">
                  <div className="flex flex-wrap items-center gap-2">
                    <Languages className="h-3.5 w-3.5 shrink-0 text-[#C94B26] dark:text-[#F07C56]" />
                    <Select
                      aria-label={t.ai.targetLangLabel}
                      value={translateLang}
                      onChange={(e) => setTranslateLang(e.target.value)}
                      className="h-8 py-1 text-xs"
                    >
                      {TARGET_LANGUAGES.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {lang === 'zh' ? opt.labelZh : opt.labelEn}
                        </option>
                      ))}
                    </Select>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={translatingMaterial}
                      onClick={() => void handleTranslateSelectedMaterial()}
                    >
                      {translatingMaterial ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Languages className="h-3.5 w-3.5" />
                      )}
                      {translatingMaterial ? t.ai.translating : t.ai.translateMaterial}
                    </Button>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {activeTranslation && (
                      <div className="inline-flex rounded-lg border border-[#D8D5CF] bg-white p-0.5 dark:border-[#3F3F46] dark:bg-[#121215]">
                        <button
                          type="button"
                          onClick={() => setShowTranslated(false)}
                          className={cn(
                            'rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer',
                            !showingTranslated
                              ? 'bg-[#C94B26] text-white'
                              : 'text-[#52525B] hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]'
                          )}
                        >
                          {t.ai.showOriginal}
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowTranslated(true)}
                          className={cn(
                            'rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer',
                            showingTranslated
                              ? 'bg-[#C94B26] text-white'
                              : 'text-[#52525B] hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]'
                          )}
                        >
                          {t.ai.showTranslated}
                        </button>
                      </div>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        const text = showingTranslated && activeTranslation
                          ? `${activeTranslation.title}\n\n${activeTranslation.body}`
                          : `${selectedMaterial.title}\n\n${selectedMaterial.content || selectedMaterial.excerpt}`;
                        void copyToClipboard(text).then(() => {
                          notify(t.materials.copiedContent, 'success');
                        });
                      }}
                    >
                      <ClipboardCopy className="h-3.5 w-3.5" />
                      {t.materials.copyContent}
                    </Button>
                  </div>
                </div>

                <div className="max-h-96 overflow-y-auto rounded-lg border border-[#E6E4E0] bg-[#FAF9F7] p-4 space-y-3 dark:border-[#3F3F46] dark:bg-[#0C0C0E]">
                  {showingTranslated && activeTranslation ? (
                    <>
                      <div className="border-b border-[#E6E4E0] pb-2 dark:border-[#27272A]">
                        <div className="text-[12px] font-medium text-[#C94B26] dark:text-[#F07C56]">
                          {activeTranslation.lang}
                        </div>
                        <div className="mt-0.5 font-display text-sm font-semibold text-[#18181B] dark:text-[#FAFAFA]">
                          {activeTranslation.title}
                        </div>
                      </div>
                      <FormattedMaterialContent content={activeTranslation.body} />
                    </>
                  ) : (
                    <FormattedMaterialContent content={selectedCleanedContent} />
                  )}
                </div>
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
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
              <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                {t.materials.tagsLabel}
              </label>
              <Input
                value={editTagsText}
                onChange={(e) => setEditTagsText(e.target.value)}
                placeholder="growth, writing, workflow"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E6E4E0] pt-4 dark:border-[#27272A]">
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
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#D8D5CF] bg-white px-2.5 text-xs font-medium text-[#3F3F46] hover:bg-[#FAF9F7] dark:border-[#3F3F46] dark:bg-[#121215] dark:text-[#E4E4E7] dark:hover:bg-[#27272A]"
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
            <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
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
            <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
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
              <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                {t.materials.siteLabel}
              </label>
              <Input
                value={newSiteName}
                onChange={(e) => setNewSiteName(e.target.value)}
                placeholder="Substack, X, Blog..."
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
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
              <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                {t.materials.imageUrlLabel}
              </label>
              <Input
                type="url"
                value={newImageUrl}
                onChange={(e) => setNewImageUrl(e.target.value)}
                placeholder="https://... (.png, .jpg, .svg)"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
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
            <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
              {t.materials.contentLabel}
            </label>
            <Textarea
              rows={4}
              value={newContent}
              onChange={(e) => setNewContent(e.target.value)}
              placeholder={
                lang === 'zh'
                  ? '粘贴核心段落、观点、摘要或内联 <svg> 图形...'
                  : 'Paste key quote, excerpt, article text, or inline <svg>...'
              }
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
              {t.materials.tagsLabel}
            </label>
            <Input
              value={newTagsText}
              onChange={(e) => setNewTagsText(e.target.value)}
              placeholder="inspiration, distribution, product"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
              {lang === 'zh' ? '个人笔记（可选）' : 'Notes (optional)'}
            </label>
            <Textarea
              rows={2}
              value={newNotes}
              onChange={(e) => setNewNotes(e.target.value)}
              placeholder={t.materials.notesPlaceholder}
            />
          </div>
          <div className="flex items-center justify-end gap-2 border-t border-[#E6E4E0] pt-4 dark:border-[#27272A]">
            <Button type="button" variant="secondary" onClick={() => setAddOpen(false)}>
              {t.common.cancel}
            </Button>
            <Button type="submit" variant="primary">
              {t.common.save}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Batch Delete Confirmation Modal */}
      <Modal
        open={batchDeleteOpen}
        onClose={() => setBatchDeleteOpen(false)}
        title={t.materials.confirmBatchDeleteTitle}
        description={t.materials.confirmBatchDeleteDesc}
      >
        <div className="space-y-4">
          <p className="text-sm text-[#3F3F46] dark:text-[#E4E4E7]">
            {lang === 'zh'
              ? `即将删除 ${selectedInView.length} 条选中的素材：`
              : `${selectedInView.length} selected material${selectedInView.length === 1 ? '' : 's'} will be removed:`}
          </p>
          <ul className="space-y-1.5 rounded-lg border border-[#E6E4E0] bg-[#FAF9F7] px-3.5 py-2.5 text-xs text-[#52525B] dark:border-[#3F3F46] dark:bg-[#0C0C0E] dark:text-[#D4D4D8]">
            {filteredMaterials
              .filter((m) => selectedInViewSet.has(m.id))
              .slice(0, 4)
              .map((m) => (
                <li key={m.id} className="truncate font-medium text-[#18181B] dark:text-[#FAFAFA]">
                  • {m.title}
                </li>
              ))}
            {selectedInView.length > 4 && (
              <li className="text-[#71717A] dark:text-[#A1A1AA]">
                {lang === 'zh'
                  ? `以及另外 ${selectedInView.length - 4} 条...`
                  : `and ${selectedInView.length - 4} more...`}
              </li>
            )}
          </ul>
          <div className="flex items-center justify-end gap-2 border-t border-[#E6E4E0] pt-4 dark:border-[#27272A]">
            <Button type="button" variant="secondary" onClick={() => setBatchDeleteOpen(false)}>
              {t.common.cancel}
            </Button>
            <Button
              type="button"
              variant="danger"
              onClick={handleConfirmBatchDelete}
            >
              <Trash2 className="h-3.5 w-3.5" />
              {t.materials.confirmDeleteBtn} ({selectedInView.length})
            </Button>
          </div>
        </div>
      </Modal>

      <ConfirmModal
        open={Boolean(pendingDeleteMaterial)}
        onClose={() => setPendingDeleteMaterial(null)}
        onConfirm={() => {
          if (pendingDeleteMaterial) {
            const id = pendingDeleteMaterial.id;
            deleteMaterial(id);
            setSelectedIds((prev) => {
              if (!prev.has(id)) return prev;
              const next = new Set(prev);
              next.delete(id);
              return next;
            });
            if (selectedId === id) setSelectedId(null);
          }
          setPendingDeleteMaterial(null);
        }}
        title={lang === 'zh' ? '确认删除素材？' : 'Delete material?'}
        description={
          pendingDeleteMaterial
            ? lang === 'zh'
              ? `确定要删除素材“${pendingDeleteMaterial.title}”吗？此操作无法撤销。`
              : `Are you sure you want to delete "${pendingDeleteMaterial.title}"? This cannot be undone.`
            : ''
        }
        confirmLabel={t.common.delete}
        cancelLabel={t.common.cancel}
      />

      <Modal
        open={Boolean(lightboxSvg)}
        onClose={() => setLightboxSvg(null)}
        title={lightboxSvg ? `${lightboxSvg.title} (SVG ${lightboxSvg.index + 1})` : ''}
        wide
      >
        {lightboxSvg && (
          <div className="space-y-4">
            <div className="flex max-h-[65vh] items-center justify-center overflow-auto rounded-lg border border-[#E6E4E0] bg-white p-4 dark:border-[#3F3F46] dark:bg-[#121215]">
              <SafeImage
                src={lightboxSvg.src}
                alt={`${lightboxSvg.title} (SVG ${lightboxSvg.index + 1})`}
                className="max-h-[58vh] w-auto max-w-full object-contain"
              />
            </div>
            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() =>
                  downloadSanitizedSvg(
                    lightboxSvg.rawSanitizedSvg,
                    lightboxSvg.title,
                    lightboxSvg.index
                  )
                }
              >
                <Download className="h-3.5 w-3.5" />
                {lang === 'zh' ? '下载 SVG' : 'Download SVG'}
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => setLightboxSvg(null)}
              >
                {lang === 'zh' ? '关闭' : 'Close'}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
