import { useCallback, useEffect, useRef, useState, type DragEvent, type FormEvent, type KeyboardEvent } from 'react';
import { ClipboardCopy, ExternalLink, Link2, Loader2, RotateCcw, Trash2, Upload, Video } from 'lucide-react';
import { useAuth } from '@/src/lib/auth';
import { useI18n } from '@/src/lib/i18n';
import {
  cleanupDeletedMedia,
  createExternalVideoAsset,
  listMediaAssetsPage,
  updateMediaAssetStatus,
  uploadMediaFile,
  type MediaLibrarySummary,
  type ServerMediaAsset,
} from '@/src/lib/mediaApi';
import { formatVideoDuration, parseExternalVideoUrl } from '@/src/lib/videoLinks';
import { useWorkspace } from '@/src/lib/workspaceStore';
import { cn, copyToClipboard, formatBytes, formatDateShort } from '@/src/lib/utils';
import { Button, Input, Modal, PageHeader, SafeImage, Surface } from '@/src/components/ui';
import { ConfirmModal } from '@/src/components/ConfirmModal';
import { Pagination } from '@/src/components/Pagination';

const MAX_DIRECT_UPLOAD_BYTES = 25 * 1024 * 1024;
const ACCEPTED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'application/pdf',
]);
const ACCEPTED_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'mp4', 'webm', 'mov', 'pdf']);
const ACCEPTED_INPUT_ATTR = Array.from(ACCEPTED_MIME_TYPES).join(',');

function isSupportedMediaFile(file: File): boolean {
  const mime = (file.type || '').toLowerCase();
  if (mime && ACCEPTED_MIME_TYPES.has(mime)) return true;
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  return Boolean(ext && ACCEPTED_EXTENSIONS.has(ext));
}

function hasDraggedFiles(event: DragEvent): boolean {
  return Array.from(event.dataTransfer?.types ?? []).includes('Files');
}

export function MediaLibraryPage() {
  const { lang, t } = useI18n();
  const { isAdmin } = useAuth();
  const { notify } = useWorkspace();
  const [assets, setAssets] = useState<ServerMediaAsset[]>([]);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState<MediaLibrarySummary>({
    activeCount: 0,
    trashCount: 0,
    totalBytes: 0,
    linkedVideoCount: 0,
  });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(12);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<'active' | 'trash'>('active');
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [videoUrlInput, setVideoUrlInput] = useState('');
  const [videoTitleInput, setVideoTitleInput] = useState('');
  const [videoMinutesInput, setVideoMinutesInput] = useState('');
  const [videoError, setVideoError] = useState<string | null>(null);
  const [savingLink, setSavingLink] = useState(false);
  const [cleanupModalOpen, setCleanupModalOpen] = useState(false);
  const [cleaningUp, setCleaningUp] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const dragDepthRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const resetDragState = () => {
      dragDepthRef.current = 0;
      setIsDragging(false);
    };
    window.addEventListener('dragend', resetDragState);
    window.addEventListener('drop', resetDragState);
    return () => {
      window.removeEventListener('dragend', resetDragState);
      window.removeEventListener('drop', resetDragState);
    };
  }, []);

  const loadAssets = useCallback(
    async (targetTab: 'active' | 'trash' = tab, targetPage: number = page, targetSize: number = pageSize) => {
      setLoading(true);
      setLoadError(null);
      const safePage = Math.max(1, targetPage);
      const result = await listMediaAssetsPage({
        status: targetTab,
        limit: targetSize,
        offset: (safePage - 1) * targetSize,
      });
      if (!result.ok) {
        setLoadError(result.error || 'Failed to load media library.');
        setAssets([]);
        setTotal(0);
      } else {
        const nextTotalPages = Math.max(1, Math.ceil(result.total / Math.max(1, targetSize)));
        if (safePage > nextTotalPages && result.total > 0) {
          setPage(nextTotalPages);
          setLoading(false);
          return;
        }
        setAssets(result.assets);
        setTotal(result.total);
        setSummary(result.summary);
      }
      setLoading(false);
    },
    [page, pageSize, tab]
  );

  useEffect(() => {
    void loadAssets(tab, page, pageSize);
  }, [loadAssets, page, pageSize, tab]);

  const shown = assets;
  const totalBytes = summary.totalBytes;
  const linkedVideoCount = summary.linkedVideoCount;
  const detectedVideo = parseExternalVideoUrl(videoUrlInput);

  const handleFileSelected = async (fileList: FileList | File[] | null) => {
    if (!fileList) return;
    const files = Array.from(fileList);
    if (files.length === 0) return;
    if (fileInputRef.current) fileInputRef.current.value = '';

    const validFiles: File[] = [];
    for (const file of files) {
      if (!isSupportedMediaFile(file)) {
        notify(`${file.name}: ${t.media.unsupportedFileType}`, 'warning');
        continue;
      }
      validFiles.push(file);
    }
    if (validFiles.length === 0) return;

    setUploading(true);
    try {
      let uploadedCount = 0;
      let openedLinkPrompt = false;
      const newAssets: ServerMediaAsset[] = [];
      for (const file of validFiles) {
        if (file.size > MAX_DIRECT_UPLOAD_BYTES) {
          const isVideo = file.type.startsWith('video/') || /\.(mp4|webm|mov)$/i.test(file.name);
          notify(
            `${file.name}: ${isVideo ? t.media.fileTooLargeVideo : t.media.fileTooLarge}`,
            'warning'
          );
          if (isVideo && !openedLinkPrompt) {
            openedLinkPrompt = true;
            setVideoTitleInput(file.name.replace(/\.[^.]+$/, ''));
            setLinkModalOpen(true);
          }
          continue;
        }
        const result = await uploadMediaFile(file);
        if (!result.ok || !result.asset) {
          notify(
            `${file.name}: ${result.error || (lang === 'zh' ? '上传失败' : 'Upload failed')}`,
            'error'
          );
        } else {
          uploadedCount++;
          newAssets.push(result.asset);
        }
      }
      if (newAssets.length > 0) {
        if (tab === 'active' && page === 1) {
          await loadAssets('active', 1, pageSize);
        } else {
          setTab('active');
          setPage(1);
        }
        notify(
          lang === 'zh'
            ? `已上传 ${uploadedCount} 个文件到存储桶`
            : `Uploaded ${uploadedCount} file(s) to storage`,
          'success'
        );
      }
    } finally {
      setUploading(false);
    }
  };

  const handleDragEnter = (e: DragEvent<HTMLDivElement>) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    if (!isDragging) setIsDragging(true);
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = uploading ? 'none' : 'copy';
    }
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragging(false);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDragging(false);
    if (uploading) return;
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      void handleFileSelected(e.dataTransfer.files);
    }
  };

  const handleDropzoneClick = () => {
    if (uploading) return;
    fileInputRef.current?.click();
  };

  const handleDropzoneKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (uploading) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      fileInputRef.current?.click();
    }
  };

  const handleSaveVideoLink = async (e: FormEvent) => {
    e.preventDefault();
    setVideoError(null);
    const parsed = parseExternalVideoUrl(videoUrlInput);
    if (!parsed) {
      setVideoError(t.media.invalidVideoUrl);
      return;
    }
    let durationSec: number | null = null;
    const trimmedMinutes = videoMinutesInput.trim();
    if (trimmedMinutes) {
      const minutes = Number(trimmedMinutes);
      if (!Number.isFinite(minutes) || minutes <= 0 || minutes > 1440) {
        setVideoError(
          lang === 'zh'
            ? '时长请输入 1 到 1440 分钟之间的数字。'
            : 'Duration must be between 0.1 and 1440 minutes.'
        );
        return;
      }
      durationSec = Math.round(minutes * 60);
    }
    setSavingLink(true);
    try {
      const result = await createExternalVideoAsset({
        url: parsed.canonicalUrl,
        title: videoTitleInput.trim() || undefined,
        durationSec,
      });
      if (!result.ok || !result.asset) {
        setVideoError(result.error || 'Could not save video link.');
        return;
      }
      setVideoUrlInput('');
      setVideoTitleInput('');
      setVideoMinutesInput('');
      setLinkModalOpen(false);
      if (tab === 'active' && page === 1) {
        await loadAssets('active', 1, pageSize);
      } else {
        setTab('active');
        setPage(1);
      }
      notify(t.media.linkedSaved, 'success');
    } finally {
      setSavingLink(false);
    }
  };

  const handleStatusChange = async (mediaId: string, action: 'soft_delete' | 'restore') => {
    const result = await updateMediaAssetStatus(mediaId, action);
    if (!result.ok) {
      notify(result.error || 'Action failed.', 'error');
      return;
    }
    await loadAssets(tab, page, pageSize);
    notify(
      action === 'soft_delete'
        ? lang === 'zh'
          ? '已移至待清理队列'
          : 'Moved to pending cleanup'
        : lang === 'zh'
          ? '已恢复素材'
          : 'Asset restored',
      'success'
    );
  };

  const handleCleanup = async () => {
    setCleaningUp(true);
    try {
      const result = await cleanupDeletedMedia();
      if (!result.ok) {
        notify(result.error || 'Cleanup failed.', 'error');
        return;
      }
      setCleanupModalOpen(false);
      await loadAssets(tab, 1, pageSize);
      setPage(1);
      notify(
        lang === 'zh'
          ? `已永久清理 ${result.deletedCount ?? 0} 个文件`
          : `Permanently removed ${result.deletedCount ?? 0} file(s)`,
        'success'
      );
    } finally {
      setCleaningUp(false);
    }
  };

  const summaryParts = [
    isAdmin ? t.media.descPrefix : t.media.descMember,
    `${formatBytes(totalBytes)} ${t.media.activeAcross} ${summary.activeCount} ${t.media.files}`,
  ];
  if (linkedVideoCount > 0) {
    summaryParts.push(`${linkedVideoCount} ${t.media.linkedCountSuffix}`);
  }

  return (
    <div
      className="relative space-y-6"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {isDragging && !uploading && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/25 p-6 backdrop-blur-[2px] dark:bg-[#020617]/55"
        >
          <div className="flex w-full max-w-md flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[#2563EB] bg-white/95 px-8 py-12 text-center shadow-2xl dark:border-[#60A5FA] dark:bg-[#0F172A]/95">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#EFF6FF] text-[#1D4ED8] dark:bg-[#1E3A8A]/40 dark:text-[#93C5FD]">
              <Upload className="h-7 w-7" />
            </div>
            <p className="mt-4 text-base font-semibold text-[#101828] dark:text-[#F8FAFC]">
              {t.media.dropzoneActiveTitle}
            </p>
            <p className="mt-1 text-xs text-[#475467] dark:text-[#94A3B8]">
              {t.media.dropzoneActiveHint}
            </p>
          </div>
        </div>
      )}

      <PageHeader
        title={t.media.title}
        description={`${summaryParts.join(' · ')}.`}
        actions={
          <>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={ACCEPTED_INPUT_ATTR}
              className="hidden"
              onChange={(e) => void handleFileSelected(e.target.files)}
            />
            {isAdmin && tab === 'trash' && summary.trashCount > 0 && (
              <Button variant="danger" size="sm" onClick={() => setCleanupModalOpen(true)}>
                {t.media.runCleanup}
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setVideoError(null);
                setLinkModalOpen(true);
              }}
            >
              <Link2 className="h-3.5 w-3.5" />
              {t.media.linkLongVideo}
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="h-3.5 w-3.5" />
              {uploading ? t.login.submitting : t.media.addAsset}
            </Button>
          </>
        }
      />

      <div className="flex flex-col gap-3 rounded-xl border border-[#E4E7EC] bg-[#F8FAFC] px-4 py-3 text-xs text-[#475467] sm:flex-row sm:items-center sm:justify-between dark:border-[#1E293B] dark:bg-[#0F172A]/80 dark:text-[#CBD5E1]">
        <div className="flex items-start gap-2.5">
          <Video className="mt-0.5 h-4 w-4 shrink-0 text-[#1D4ED8] dark:text-[#60A5FA]" />
          <span>{t.media.externalVideoNote}</span>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <a
            href="https://studio.youtube.com"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium text-[#1D4ED8] hover:underline dark:text-[#60A5FA]"
          >
            YouTube Studio
            <ExternalLink className="h-3 w-3" />
          </a>
          <a
            href="https://member.bilibili.com"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium text-[#1D4ED8] hover:underline dark:text-[#60A5FA]"
          >
            {lang === 'zh' ? 'B站创作中心' : 'Bilibili Creator'}
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>

      {loadError && (
        <div
          role="alert"
          className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B] dark:border-[#7F1D1D] dark:bg-[#450A0A]/40 dark:text-[#FCA5A5]"
        >
          {loadError}
        </div>
      )}

      <div className="flex items-center gap-0.5 rounded-lg bg-[#E4E7EC]/70 p-0.5 w-fit dark:bg-[#1E293B]">
        <button
          type="button"
          onClick={() => {
            setTab('active');
            setPage(1);
          }}
          className={cn(
            'rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors',
            tab === 'active'
              ? 'bg-white text-[#101828] shadow-xs dark:bg-[#0F172A] dark:text-[#F8FAFC]'
              : 'text-[#475467] hover:text-[#101828] dark:text-[#94A3B8]'
          )}
        >
          {t.media.activeTab} ({summary.activeCount})
        </button>
        <button
          type="button"
          onClick={() => {
            setTab('trash');
            setPage(1);
          }}
          className={cn(
            'rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors',
            tab === 'trash'
              ? 'bg-white text-[#101828] shadow-xs dark:bg-[#0F172A] dark:text-[#F8FAFC]'
              : 'text-[#475467] hover:text-[#101828] dark:text-[#94A3B8]'
          )}
        >
          {t.media.trashTab} ({summary.trashCount})
        </button>
      </div>

      {tab === 'active' && (shown.length > 0 || loading) && (
        <div
          role="button"
          tabIndex={uploading ? -1 : 0}
          aria-disabled={uploading}
          onClick={handleDropzoneClick}
          onKeyDown={handleDropzoneKeyDown}
          className={cn(
            'group flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-5 text-center transition-colors sm:flex-row sm:justify-between sm:text-left',
            uploading
              ? 'cursor-wait border-[#93C5FD] bg-[#EFF6FF]/60 dark:border-[#1E40AF] dark:bg-[#1E3A8A]/20'
              : isDragging
                ? 'cursor-copy border-[#2563EB] bg-[#EFF6FF] dark:border-[#60A5FA] dark:bg-[#1E3A8A]/30'
                : 'cursor-pointer border-[#D0D5DD] bg-white hover:border-[#1D4ED8] hover:bg-[#F8FAFC] dark:border-[#334155] dark:bg-[#111827] dark:hover:border-[#60A5FA] dark:hover:bg-[#1E293B]/60'
          )}
        >
          <div className="flex flex-col items-center gap-2.5 sm:flex-row sm:gap-3">
            <div
              className={cn(
                'flex h-10 w-10 shrink-0 items-center justify-center rounded-lg transition-colors',
                uploading || isDragging
                  ? 'bg-[#DBEAFE] text-[#1D4ED8] dark:bg-[#1E3A8A]/50 dark:text-[#93C5FD]'
                  : 'bg-[#F2F4F7] text-[#475467] group-hover:bg-[#EFF6FF] group-hover:text-[#1D4ED8] dark:bg-[#1E293B] dark:text-[#94A3B8] dark:group-hover:bg-[#1E3A8A]/40 dark:group-hover:text-[#93C5FD]'
              )}
            >
              {uploading ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <Upload className="h-5 w-5" />
              )}
            </div>
            <div>
              <div className="text-sm font-medium text-[#101828] dark:text-[#F1F5F9]">
                {uploading ? t.media.dropzoneUploading : t.media.dropzoneTitle}
              </div>
              <div className="mt-0.5 text-xs text-[#667085] dark:text-[#94A3B8]">
                {t.media.dropzoneHint}
              </div>
            </div>
          </div>
        </div>
      )}

      {loading ? (
        <Surface className="p-10 text-center text-sm text-[#667085] dark:text-[#94A3B8]">
          {t.login.submitting}
        </Surface>
      ) : shown.length === 0 ? (
        tab === 'active' ? (
          <div
            role="button"
            tabIndex={uploading ? -1 : 0}
            aria-disabled={uploading}
            onClick={handleDropzoneClick}
            onKeyDown={handleDropzoneKeyDown}
            className={cn(
              'group flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-14 text-center transition-colors',
              uploading
                ? 'cursor-wait border-[#93C5FD] bg-[#EFF6FF]/60 dark:border-[#1E40AF] dark:bg-[#1E3A8A]/20'
                : isDragging
                  ? 'cursor-copy border-[#2563EB] bg-[#EFF6FF] dark:border-[#60A5FA] dark:bg-[#1E3A8A]/30'
                  : 'cursor-pointer border-[#D0D5DD] bg-white hover:border-[#1D4ED8] hover:bg-[#F8FAFC] dark:border-[#334155] dark:bg-[#111827] dark:hover:border-[#60A5FA] dark:hover:bg-[#1E293B]/60'
            )}
          >
            <div
              className={cn(
                'flex h-12 w-12 items-center justify-center rounded-xl transition-colors',
                uploading || isDragging
                  ? 'bg-[#DBEAFE] text-[#1D4ED8] dark:bg-[#1E3A8A]/50 dark:text-[#93C5FD]'
                  : 'bg-[#F2F4F7] text-[#475467] group-hover:bg-[#EFF6FF] group-hover:text-[#1D4ED8] dark:bg-[#1E293B] dark:text-[#94A3B8] dark:group-hover:bg-[#1E3A8A]/40 dark:group-hover:text-[#93C5FD]'
              )}
            >
              {uploading ? (
                <Loader2 className="h-6 w-6 animate-spin" />
              ) : (
                <Upload className="h-6 w-6" />
              )}
            </div>
            <p className="mt-4 text-sm font-semibold text-[#101828] dark:text-[#F1F5F9]">
              {uploading ? t.media.dropzoneUploading : t.media.dropzoneTitle}
            </p>
            <p className="mt-1 text-xs text-[#667085] dark:text-[#94A3B8]">
              {t.media.dropzoneHint}
            </p>
            <p className="mt-3 text-xs text-[#98A2B3] dark:text-[#64748B]">
              {t.media.emptyActive}
            </p>
          </div>
        ) : (
          <Surface className="p-10 text-center text-sm text-[#667085] dark:text-[#94A3B8]">
            {isAdmin ? t.media.emptyTrash : t.media.emptyTrashMember}
          </Surface>
        )
      ) : (
        <div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((asset) => {
            const isExternal = Boolean(asset.externalUrl && asset.externalProvider);
            const providerLabel =
              asset.externalProvider === 'youtube'
                ? 'YouTube'
                : asset.externalProvider === 'bilibili'
                  ? 'Bilibili'
                  : null;
            const durationText = formatVideoDuration(asset.durationSec);

            return (
              <Surface key={asset.id} className="overflow-hidden flex flex-col">
                <div className="relative h-44 w-full overflow-hidden border-b border-[#E4E7EC] dark:border-[#1E293B]">
                  {isExternal && !asset.previewUrl ? (
                    <div
                      className={cn(
                        'flex h-full w-full flex-col items-center justify-center gap-2',
                        asset.externalProvider === 'bilibili'
                          ? 'bg-gradient-to-br from-[#FCE7F3] to-[#DBEAFE] text-[#0F172A] dark:from-[#831843]/40 dark:to-[#1E3A8A]/40 dark:text-[#F8FAFC]'
                          : 'bg-gradient-to-br from-[#FEE2E2] to-[#F1F5F9] text-[#0F172A] dark:from-[#7F1D1D]/40 dark:to-[#1E293B] dark:text-[#F8FAFC]'
                      )}
                    >
                      <Video className="h-7 w-7 opacity-80" />
                      <span className="text-xs font-semibold tracking-wide">
                        {providerLabel} · {t.media.externalBadge}
                      </span>
                    </div>
                  ) : (
                    <SafeImage
                      src={asset.previewUrl}
                      alt={asset.originalFilename}
                      fallbackLabel={
                        isExternal
                          ? `${providerLabel} · ${t.media.externalBadge}`
                          : `${asset.mediaType.toUpperCase()} · ${formatBytes(asset.byteSize)}`
                      }
                      className="h-full w-full"
                    />
                  )}
                  {providerLabel && (
                    <span
                      className={cn(
                        'absolute left-2.5 top-2.5 rounded px-2 py-0.5 text-[11px] font-semibold text-white shadow-xs',
                        asset.externalProvider === 'youtube' ? 'bg-[#DC2626]' : 'bg-[#00A1D6]'
                      )}
                    >
                      {providerLabel}
                    </span>
                  )}
                  {durationText && (
                    <span className="absolute bottom-2.5 right-2.5 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[11px] text-white tabular-nums">
                      {durationText}
                    </span>
                  )}
                </div>
                <div className="flex flex-1 flex-col p-4">
                  <div className="truncate text-sm font-semibold text-[#101828] dark:text-[#F1F5F9]">
                    {asset.originalFilename}
                  </div>
                  <div className="mt-1 font-mono text-[11px] tabular-nums text-[#667085] dark:text-[#94A3B8]">
                    {isExternal
                      ? `${t.media.externalBadge} · ${providerLabel}${durationText ? ` · ${durationText}` : ''}`
                      : `${asset.mediaType.toUpperCase()} · ${formatBytes(asset.byteSize)}${isAdmin ? ` · ${asset.storageProvider.toUpperCase()}` : ''}`}
                  </div>
                  {isExternal && asset.externalUrl ? (
                    <div className="mt-1 truncate font-mono text-[11px] text-[#667085] dark:text-[#64748B]">
                      {asset.externalUrl}
                    </div>
                  ) : (
                    isAdmin && (
                      <div className="mt-1 truncate font-mono text-[11px] text-[#667085] dark:text-[#64748B]">
                        {asset.objectKey}
                      </div>
                    )
                  )}

                  {isExternal && asset.externalUrl && tab === 'active' && (
                    <div className="mt-3 flex items-center gap-2">
                      <a
                        href={asset.externalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-md border border-[#D0D5DD] bg-white px-2.5 py-1.5 text-xs font-medium text-[#344054] hover:bg-[#F9FAFB] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#E2E8F0] dark:hover:bg-[#1E293B]"
                      >
                        <ExternalLink className="h-3 w-3" />
                        {t.media.openVideo}
                      </a>
                      <button
                        type="button"
                        onClick={async () => {
                          await copyToClipboard(asset.externalUrl!);
                          notify(t.media.linkCopied, 'success');
                        }}
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-md border border-[#D0D5DD] bg-white px-2.5 py-1.5 text-xs font-medium text-[#344054] hover:bg-[#F9FAFB] cursor-pointer dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#E2E8F0] dark:hover:bg-[#1E293B]"
                      >
                        <ClipboardCopy className="h-3 w-3" />
                        {t.media.copyLink}
                      </button>
                    </div>
                  )}

                  <div className="mt-auto flex items-center justify-between border-t border-[#E4E7EC] pt-3 mt-3 dark:border-[#1E293B]">
                    <span className="font-mono text-[11px] tabular-nums text-[#667085]">
                      {tab === 'trash'
                        ? `${t.media.deleted} ${formatDateShort(asset.deletedAt)}`
                        : `${t.media.added} ${formatDateShort(asset.createdAt)}`}
                    </span>
                    {tab === 'active' ? (
                      <button
                        type="button"
                        onClick={() => void handleStatusChange(asset.id, 'soft_delete')}
                        className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2] cursor-pointer dark:text-[#F87171] dark:hover:bg-[#450A0A]/40"
                      >
                        <Trash2 className="h-3 w-3" />
                        {t.media.softDelete}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleStatusChange(asset.id, 'restore')}
                        className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-[#1D4ED8] hover:bg-[#EFF6FF] cursor-pointer dark:text-[#60A5FA] dark:hover:bg-[#1E3A8A]/30"
                      >
                        <RotateCcw className="h-3 w-3" />
                        {t.media.restore}
                      </button>
                    )}
                  </div>
                </div>
              </Surface>
            );
          })}
        </div>
        <Pagination
          variant="standalone"
          page={page}
          pageSize={pageSize}
          totalItems={total}
          pageSizeOptions={[12, 24, 48, 96]}
          onPageChange={(nextPage) => setPage(nextPage)}
          onPageSizeChange={(nextSize) => {
            setPageSize(nextSize);
            setPage(1);
          }}
        />
        </div>
      )}

      <Modal
        open={linkModalOpen}
        onClose={() => {
          setLinkModalOpen(false);
          setVideoError(null);
        }}
        title={t.media.linkModalTitle}
        description={t.media.linkModalDesc}
      >
        <form onSubmit={(e) => void handleSaveVideoLink(e)} className="space-y-4">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <a
              href="https://studio.youtube.com"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E4E7EC] bg-[#F9FAFB] px-3 py-2 text-xs font-medium text-[#101828] hover:border-[#DC2626] hover:text-[#DC2626] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              {t.media.uploadOnYoutube}
            </a>
            <a
              href="https://member.bilibili.com"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E4E7EC] bg-[#F9FAFB] px-3 py-2 text-xs font-medium text-[#101828] hover:border-[#00A1D6] hover:text-[#00A1D6] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#F1F5F9]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              {t.media.uploadOnBilibili}
            </a>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="text-xs font-medium text-[#344054] dark:text-[#CBD5E1]">
                {t.media.videoUrlLabel}
              </label>
              {detectedVideo && (
                <span
                  className={cn(
                    'rounded px-1.5 py-0.5 text-[11px] font-semibold text-white',
                    detectedVideo.provider === 'youtube' ? 'bg-[#DC2626]' : 'bg-[#00A1D6]'
                  )}
                >
                  {detectedVideo.provider === 'youtube' ? 'YouTube' : 'Bilibili'}
                </span>
              )}
            </div>
            <Input
              type="url"
              required
              value={videoUrlInput}
              onChange={(e) => {
                setVideoUrlInput(e.target.value);
                if (videoError) setVideoError(null);
              }}
              placeholder={t.media.videoUrlPlaceholder}
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#344054] dark:text-[#CBD5E1]">
              {t.media.videoTitleLabel}
            </label>
            <Input
              value={videoTitleInput}
              onChange={(e) => setVideoTitleInput(e.target.value)}
              placeholder={t.media.videoTitlePlaceholder}
              maxLength={120}
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#344054] dark:text-[#CBD5E1]">
              {t.media.videoDurationLabel}
            </label>
            <Input
              type="number"
              min="0.1"
              max="1440"
              step="0.1"
              value={videoMinutesInput}
              onChange={(e) => setVideoMinutesInput(e.target.value)}
              placeholder="12.5"
            />
          </div>

          {videoError && (
            <div
              role="alert"
              className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B] dark:border-[#7F1D1D] dark:bg-[#450A0A]/40 dark:text-[#FCA5A5]"
            >
              {videoError}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-[#E4E7EC] pt-3 dark:border-[#1E293B]">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setLinkModalOpen(false)}
            >
              {t.common.cancel}
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={savingLink}>
              <Link2 className="h-3.5 w-3.5" />
              {savingLink ? t.login.submitting : t.media.saveVideoLink}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={cleanupModalOpen}
        onClose={() => {
          if (!cleaningUp) setCleanupModalOpen(false);
        }}
        onConfirm={() => void handleCleanup()}
        loading={cleaningUp}
        title={lang === 'zh' ? '永久清理待删除素材？' : 'Permanently delete trashed media?'}
        description={
          lang === 'zh'
            ? `此操作将从存储中永久删除当前工作空间回收站里的 ${Math.min(summary.trashCount, 50)} 个文件，无法恢复。`
            : `This will permanently remove ${Math.min(summary.trashCount, 50)} file${Math.min(summary.trashCount, 50) === 1 ? '' : 's'} from your workspace trash queue. This cannot be undone.`
        }
        confirmLabel={lang === 'zh' ? '永久删除' : 'Delete Permanently'}
        cancelLabel={t.common.cancel}
      />
    </div>
  );
}
