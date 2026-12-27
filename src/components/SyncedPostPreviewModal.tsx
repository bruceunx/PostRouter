import { useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { Calendar, ExternalLink, FileEdit, RefreshCw, Trash2, User } from 'lucide-react';
import { PLATFORM_SPECS, type SyncedExternalPost } from '@/src/lib/schemas';
import { useI18n } from '@/src/lib/i18n';
import { resolveSyncedPostThumbnail, useWorkspace } from '@/src/lib/workspaceStore';
import { formatDateShort, formatDateTimeInTz, formatNumber } from '@/src/lib/utils';
import { Button, Modal, SafeImage, Select } from '@/src/components/ui';

export function resolveSyncedPostAccount(
  item: Pick<SyncedExternalPost, 'socialAccountId' | 'accountHandle' | 'accountName' | 'platform'>,
  accounts: ReturnType<typeof useWorkspace>['data']['accounts']
) {
  const acc = accounts.find((a) => a.id === item.socialAccountId);
  if (acc) {
    return {
      account: acc,
      label: acc.displayName,
      handle: acc.handle,
    };
  }
  const fallbackLabel = item.accountName || item.accountHandle || '';
  return {
    account: null,
    label: fallbackLabel,
    handle: item.accountName && item.accountHandle ? item.accountHandle : '',
  };
}

export function SyncedPostPreviewModal({
  post,
  onClose,
}: {
  post: SyncedExternalPost | null;
  onClose: () => void;
}) {
  const { lang } = useI18n();
  const { data, updateSyncedPost, deleteSyncedPost } = useWorkspace();
  const [confirmRemove, setConfirmRemove] = useState(false);

  useEffect(() => {
    setConfirmRemove(false);
  }, [post?.id]);

  if (!post) return null;

  const spec = PLATFORM_SPECS[post.platform];
  const thumb = resolveSyncedPostThumbnail(post, data.posts, data.media);
  const platformAccounts = data.accounts.filter((a) => a.platform === post.platform);
  const { account, label, handle } = resolveSyncedPostAccount(post, data.accounts);

  // Check if there is a linked draft variant for richer body text and edit link
  let linkedPostId: string | null = null;
  let linkedVariantBody: string | null = null;
  if (post.linkedVariantId) {
    for (const mp of data.posts) {
      const found = mp.variants.find((v) => v.id === post.linkedVariantId);
      if (found) {
        linkedPostId = mp.id;
        linkedVariantBody = found.body;
        break;
      }
    }
  }

  const previewText =
    linkedVariantBody && linkedVariantBody.trim().length > (post.excerpt || '').trim().length
      ? linkedVariantBody.trim()
      : (post.excerpt || '').trim();

  const hasPublishedDate = Boolean(post.publishedAt && Number.isFinite(Date.parse(post.publishedAt)));

  return (
    <Modal
      open={Boolean(post)}
      onClose={onClose}
      title={post.title || (lang === 'zh' ? spec.nativeName : spec.name)}
      description={`${lang === 'zh' ? spec.nativeName : spec.name} · ${post.platformStatus.replace(/_/g, ' ')} · ${post.source.replace(/_/g, ' ')}`}
      wide
    >
      <div className="space-y-4">
        {thumb && (
          <div className="overflow-hidden rounded-lg border border-[#E4E7EC] bg-[#F9FAFB] dark:border-[#334155] dark:bg-[#0F172A]">
            <SafeImage
              src={thumb}
              alt={post.title}
              fallbackLabel={lang === 'zh' ? spec.nativeName : spec.name}
              className="max-h-72 w-full object-contain"
            />
          </div>
        )}

        {/* Account & Dates */}
        <div className="grid grid-cols-1 gap-3 rounded-lg border border-[#E4E7EC] bg-[#F9FAFB] p-3.5 text-xs sm:grid-cols-3 dark:border-[#334155] dark:bg-[#0F172A]">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1 text-[#667085] dark:text-[#94A3B8]">
              <User className="h-3.5 w-3.5" />
              <span>{lang === 'zh' ? '所属账号' : 'Account'}</span>
            </div>
            {platformAccounts.length > 0 ? (
              <Select
                aria-label="Assigned account"
                value={account?.id ?? ''}
                onChange={(e) => {
                  const nextAcc = platformAccounts.find((a) => a.id === e.target.value);
                  if (!nextAcc) return;
                  updateSyncedPost(post.id, {
                    socialAccountId: nextAcc.id,
                    accountHandle: nextAcc.handle,
                    accountName: nextAcc.displayName,
                  });
                }}
                className="w-full py-1 text-xs"
              >
                {!account && (
                  <option value="">
                    {label || (lang === 'zh' ? '未关联账号' : 'Unmatched account')}
                  </option>
                )}
                {platformAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.displayName} ({acc.handle})
                  </option>
                ))}
              </Select>
            ) : (
              <div className="font-medium text-[#101828] dark:text-[#F1F5F9]">
                {label || (lang === 'zh' ? '未配置账号' : 'No account configured')}
                {handle && (
                  <span className="ml-1 font-mono font-normal text-[#667085] dark:text-[#94A3B8]">
                    {handle}
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="space-y-1">
            <div className="inline-flex items-center gap-1 text-[#667085] dark:text-[#94A3B8]">
              <Calendar className="h-3.5 w-3.5" />
              <span>{lang === 'zh' ? '发布时间' : 'Published'}</span>
            </div>
            <div className="font-mono tabular-nums font-medium text-[#101828] dark:text-[#F1F5F9]">
              {hasPublishedDate
                ? `${formatDateShort(post.publishedAt)} (${formatDateTimeInTz(post.publishedAt, data.timezone)})`
                : lang === 'zh'
                  ? '平台未提供'
                  : 'Not provided'}
            </div>
          </div>

          <div className="space-y-1">
            <div className="inline-flex items-center gap-1 text-[#667085] dark:text-[#94A3B8]">
              <RefreshCw className="h-3.5 w-3.5" />
              <span>{lang === 'zh' ? '最近同步' : 'Last Synced'}</span>
            </div>
            <div className="font-mono tabular-nums text-[#475467] dark:text-[#CBD5E1]">
              {formatDateTimeInTz(post.syncedAt, data.timezone)}
            </div>
          </div>
        </div>

        {/* Content Preview */}
        <div className="space-y-1.5">
          <div className="text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
            {lang === 'zh' ? '内容预览' : 'Content Preview'}
          </div>
          {previewText ? (
            <div className="max-h-64 overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-[#E4E7EC] bg-white p-4 text-sm leading-relaxed text-[#101828] dark:border-[#334155] dark:bg-[#0B0F17] dark:text-[#E2E8F0]">
              {previewText}
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-[#D0D5DD] px-4 py-6 text-center text-xs text-[#667085] dark:border-[#334155] dark:text-[#94A3B8]">
              {lang === 'zh'
                ? '此同步条目暂无正文预览内容。'
                : 'No body text preview was captured for this post.'}
            </div>
          )}
        </div>

        {/* Metrics Row */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-lg border border-[#E4E7EC] p-3 dark:border-[#1E293B]">
            <div className="text-[11px] text-[#667085] dark:text-[#94A3B8]">{lang === 'zh' ? '浏览' : 'Views'}</div>
            <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[#101828] dark:text-[#F8FAFC]">
              {formatNumber(post.metrics.views)}
            </div>
          </div>
          <div className="rounded-lg border border-[#E4E7EC] p-3 dark:border-[#1E293B]">
            <div className="text-[11px] text-[#667085] dark:text-[#94A3B8]">{lang === 'zh' ? '点赞' : 'Likes'}</div>
            <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[#101828] dark:text-[#F8FAFC]">
              {formatNumber(post.metrics.likes)}
            </div>
          </div>
          <div className="rounded-lg border border-[#E4E7EC] p-3 dark:border-[#1E293B]">
            <div className="text-[11px] text-[#667085] dark:text-[#94A3B8]">{lang === 'zh' ? '评论' : 'Comments'}</div>
            <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[#101828] dark:text-[#F8FAFC]">
              {formatNumber(post.metrics.comments)}
            </div>
          </div>
          <div className="rounded-lg border border-[#E4E7EC] p-3 dark:border-[#1E293B]">
            <div className="text-[11px] text-[#667085] dark:text-[#94A3B8]">{lang === 'zh' ? '转发' : 'Shares'}</div>
            <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[#101828] dark:text-[#F8FAFC]">
              {formatNumber(post.metrics.shares)}
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E4E7EC] pt-3 dark:border-[#1E293B]">
          <div className="flex flex-wrap items-center gap-2">
            {post.externalUrl && (
              <a
                href={post.externalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1E40AF]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                {lang === 'zh' ? '打开原帖' : 'Open Live Post'}
              </a>
            )}
            {linkedPostId && (
              <Link to="/posts/$postId" params={{ postId: linkedPostId }} onClick={onClose}>
                <Button variant="secondary" size="sm">
                  <FileEdit className="h-3.5 w-3.5" />
                  {lang === 'zh' ? '编辑关联草稿' : 'Edit Linked Draft'}
                </Button>
              </Link>
            )}
          </div>
          <div className="flex items-center gap-2">
            {confirmRemove ? (
              <>
                <span className="text-xs text-[#B91C1C] dark:text-[#F87171]">
                  {lang === 'zh' ? '确认移除？' : 'Remove?'}
                </span>
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => {
                    deleteSyncedPost(post.id);
                    setConfirmRemove(false);
                    onClose();
                  }}
                >
                  {lang === 'zh' ? '确认' : 'Confirm'}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setConfirmRemove(false)}>
                  {lang === 'zh' ? '取消' : 'Cancel'}
                </Button>
              </>
            ) : (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setConfirmRemove(true)}
                  className="text-[#B42318] hover:bg-[#FEF3F2] hover:text-[#912018] dark:text-[#FCA5A5] dark:hover:bg-[#7F1D1D]/30"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {lang === 'zh' ? '删除' : 'Remove'}
                </Button>
                <Button variant="secondary" size="sm" onClick={onClose}>
                  {lang === 'zh' ? '关闭' : 'Close'}
                </Button>
              </>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
