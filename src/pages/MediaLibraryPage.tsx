import { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw, Trash2, Upload } from 'lucide-react';
import { useAuth } from '@/src/lib/auth';
import { useI18n } from '@/src/lib/i18n';
import {
  cleanupDeletedMedia,
  listMediaAssets,
  updateMediaAssetStatus,
  uploadMediaFile,
  type ServerMediaAsset,
} from '@/src/lib/mediaApi';
import { useWorkspace } from '@/src/lib/workspaceStore';
import { cn, formatBytes, formatDateShort } from '@/src/lib/utils';
import { Button, PageHeader, SafeImage, Surface } from '@/src/components/ui';

export function MediaLibraryPage() {
  const { lang, t } = useI18n();
  const { isAdmin } = useAuth();
  const { notify } = useWorkspace();
  const [assets, setAssets] = useState<ServerMediaAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<'active' | 'trash'>('active');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadAssets = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const result = await listMediaAssets();
    if (!result.ok) {
      setLoadError(result.error || 'Failed to load media library.');
      setAssets([]);
    } else {
      setAssets(result.assets);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadAssets();
  }, [loadAssets]);

  const activeAssets = assets.filter((m) => !m.deletedAt && !m.storageDeletedAt);
  const trashAssets = assets.filter((m) => m.deletedAt && !m.storageDeletedAt);
  const shown = tab === 'active' ? activeAssets : trashAssets;

  const totalBytes = activeAssets.reduce((sum, m) => sum + m.byteSize, 0);

  const handleFileSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setUploading(true);
    try {
      let uploadedCount = 0;
      const newAssets: ServerMediaAsset[] = [];
      for (const file of files) {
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
        setAssets((prev) => [...newAssets, ...prev]);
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

  const handleStatusChange = async (mediaId: string, action: 'soft_delete' | 'restore') => {
    const result = await updateMediaAssetStatus(mediaId, action);
    if (!result.ok) {
      notify(result.error || 'Action failed.', 'error');
      return;
    }
    setAssets((prev) =>
      prev.map((m) => (m.id === mediaId ? { ...m, deletedAt: result.deletedAt ?? null } : m))
    );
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
    const result = await cleanupDeletedMedia();
    if (!result.ok) {
      notify(result.error || 'Cleanup failed.', 'error');
      return;
    }
    await loadAssets();
    notify(
      lang === 'zh'
        ? `已永久清理 ${result.deletedCount ?? 0} 个文件`
        : `Permanently removed ${result.deletedCount ?? 0} file(s)`,
      'success'
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t.media.title}
        description={`${isAdmin ? t.media.descPrefix : t.media.descMember} · ${formatBytes(totalBytes)} ${t.media.activeAcross} ${activeAssets.length} ${t.media.files}.`}
        actions={
          <>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,video/quicktime,application/pdf"
              className="hidden"
              onChange={(e) => void handleFileSelected(e.target.files)}
            />
            {isAdmin && tab === 'trash' && trashAssets.length > 0 && (
              <Button variant="danger" size="sm" onClick={() => void handleCleanup()}>
                {t.media.runCleanup}
              </Button>
            )}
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
          onClick={() => setTab('active')}
          className={cn(
            'rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors',
            tab === 'active'
              ? 'bg-white text-[#101828] shadow-xs dark:bg-[#0F172A] dark:text-[#F8FAFC]'
              : 'text-[#475467] hover:text-[#101828] dark:text-[#94A3B8]'
          )}
        >
          {t.media.activeTab} ({activeAssets.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('trash')}
          className={cn(
            'rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors',
            tab === 'trash'
              ? 'bg-white text-[#101828] shadow-xs dark:bg-[#0F172A] dark:text-[#F8FAFC]'
              : 'text-[#475467] hover:text-[#101828] dark:text-[#94A3B8]'
          )}
        >
          {t.media.trashTab} ({trashAssets.length})
        </button>
      </div>

      {loading ? (
        <Surface className="p-10 text-center text-sm text-[#667085] dark:text-[#94A3B8]">
          {t.login.submitting}
        </Surface>
      ) : shown.length === 0 ? (
        <Surface className="p-10 text-center text-sm text-[#667085] dark:text-[#94A3B8]">
          {tab === 'active'
            ? t.media.emptyActive
            : isAdmin
              ? t.media.emptyTrash
              : t.media.emptyTrashMember}
        </Surface>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((asset) => (
            <Surface key={asset.id} className="overflow-hidden flex flex-col">
              <div className="h-44 w-full overflow-hidden border-b border-[#E4E7EC] dark:border-[#1E293B]">
                <SafeImage
                  src={asset.previewUrl}
                  alt={asset.originalFilename}
                  fallbackLabel={`${asset.mediaType.toUpperCase()} · ${formatBytes(asset.byteSize)}`}
                  className="h-full w-full"
                />
              </div>
              <div className="flex flex-1 flex-col p-4">
                <div className="truncate text-sm font-semibold text-[#101828] dark:text-[#F1F5F9]">
                  {asset.originalFilename}
                </div>
                <div className="mt-1 font-mono text-[11px] tabular-nums text-[#667085] dark:text-[#94A3B8]">
                  {asset.mediaType.toUpperCase()} · {formatBytes(asset.byteSize)}
                  {isAdmin ? ` · ${asset.storageProvider.toUpperCase()}` : ''}
                </div>
                {isAdmin && (
                  <div className="mt-1 truncate font-mono text-[11px] text-[#667085] dark:text-[#64748B]">
                    {asset.objectKey}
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
          ))}
        </div>
      )}
    </div>
  );
}
