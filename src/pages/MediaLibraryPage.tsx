import { useRef, useState } from 'react';
import { RotateCcw, Trash2, Upload } from 'lucide-react';
import { useAuth } from '@/src/lib/auth';
import { useI18n } from '@/src/lib/i18n';
import { useWorkspace } from '@/src/lib/workspaceStore';
import { cn, formatBytes, formatDateShort, pseudoSha256Hex } from '@/src/lib/utils';
import { Button, PageHeader, SafeImage, Surface } from '@/src/components/ui';

export function MediaLibraryPage() {
  const { t } = useI18n();
  const { isAdmin } = useAuth();
  const { data, addMediaAsset, softDeleteMedia, restoreMedia, purgeDeletedMedia } = useWorkspace();
  const [tab, setTab] = useState<'active' | 'trash'>('active');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeAssets = data.media.filter((m) => !m.deletedAt);
  const trashAssets = data.media.filter((m) => m.deletedAt && !m.storageDeletedAt);
  const shown = tab === 'active' ? activeAssets : trashAssets;

  const totalBytes = activeAssets.reduce((sum, m) => sum + m.byteSize, 0);

  const handleFileSelected = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    Array.from(fileList).forEach((file) => {
      const mediaType = file.type.startsWith('video/')
        ? 'video'
        : file.type.startsWith('image/')
          ? 'image'
          : 'document';
      const previewUrl = mediaType === 'image' ? URL.createObjectURL(file) : null;
      addMediaAsset({
        storageProvider: 'r2',
        objectKey: `ws_northstar/2026-12/${file.name.replace(/\s+/g, '-').toLowerCase()}`,
        originalFilename: file.name,
        mimeType: file.type || 'application/octet-stream',
        mediaType,
        byteSize: file.size,
        sha256: pseudoSha256Hex(`${file.name}:${file.size}`),
        previewUrl,
      });
    });
    if (fileInputRef.current) fileInputRef.current.value = '';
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
              accept="image/*,video/*,.pdf"
              className="hidden"
              onChange={(e) => handleFileSelected(e.target.files)}
            />
            {isAdmin && tab === 'trash' && trashAssets.length > 0 && (
              <Button variant="danger" size="sm" onClick={purgeDeletedMedia}>
                {t.media.runCleanup}
              </Button>
            )}
            <Button variant="primary" size="sm" onClick={() => fileInputRef.current?.click()}>
              <Upload className="h-3.5 w-3.5" />
              {t.media.addAsset}
            </Button>
          </>
        }
      />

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

      {shown.length === 0 ? (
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
                  {asset.storageProvider.toUpperCase()} · {formatBytes(asset.byteSize)}
                  {asset.width && asset.height ? ` · ${asset.width}x${asset.height}` : ''}
                </div>
                <div className="mt-1 truncate font-mono text-[11px] text-[#667085] dark:text-[#64748B]">
                  {asset.objectKey}
                </div>
                <div className="mt-auto flex items-center justify-between border-t border-[#E4E7EC] pt-3 mt-3 dark:border-[#1E293B]">
                  <span className="font-mono text-[11px] tabular-nums text-[#667085]">
                    {tab === 'trash'
                      ? `${t.media.deleted} ${formatDateShort(asset.deletedAt)}`
                      : `${t.media.added} ${formatDateShort(asset.createdAt)}`}
                  </span>
                  {tab === 'active' ? (
                    <button
                      type="button"
                      onClick={() => softDeleteMedia(asset.id)}
                      className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2] cursor-pointer dark:text-[#F87171] dark:hover:bg-[#450A0A]/40"
                    >
                      <Trash2 className="h-3 w-3" />
                      {t.media.softDelete}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => restoreMedia(asset.id)}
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
