import { useEffect, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { CheckCircle2, Download, ExternalLink, Pencil, Plus, Puzzle, RotateCcw, Shield, Trash2, Upload } from 'lucide-react';
import {
  type AccountAuthMode,
  type AccountType,
  getPlatformSyncUrl,
  type Platform,
  PLATFORM_SPECS,
  PLATFORM_VALUES,
  type SocialAccount,
} from '@/src/lib/schemas';
import {
  fetchAdminStack,
  fetchAdminUsers,
  updateAdminUserRole,
  useAuth,
  type AdminStackInfo,
  type AdminUserRecord,
  type UserRole,
} from '@/src/lib/auth';
import { AVATAR_ASSET } from '@/src/lib/seedData';
import { useI18n } from '@/src/lib/i18n';
import { useWorkspace } from '@/src/lib/workspaceStore';
import { downloadTextFile, formatDateTimeInTz } from '@/src/lib/utils';
import { Button, Input, Modal, PageHeader, SafeImage, Select, Surface } from '@/src/components/ui';

function compressImageToAvatarDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported or corrupted image file.'));
      img.onload = () => {
        const size = 160;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas is unavailable in this browser.'));
          return;
        }
        const side = Math.min(img.width, img.height);
        const sx = (img.width - side) / 2;
        const sy = (img.height - side) / 2;
        ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
        let dataUrl = canvas.toDataURL('image/webp', 0.85);
        if (!dataUrl.startsWith('data:image/webp')) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.85);
        }
        resolve(dataUrl);
      };
      img.src = typeof reader.result === 'string' ? reader.result : '';
    };
    reader.readAsDataURL(file);
  });
}

export function SettingsPage() {
  const { lang, toggleLang, t } = useI18n();
  const { user, isAdmin, updateProfile } = useAuth();
  const {
    data,
    theme,
    toggleTheme,
    updateWorkspaceSettings,
    addAccount,
    updateAccount,
    deleteAccount,
    resetWorkspace,
    notify,
  } = useWorkspace();

  // Signed-in account profile & avatar editor
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const [profileName, setProfileName] = useState(user?.name || '');
  const [profileImage, setProfileImage] = useState<string>(user?.image || '');
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  // Workspace preferences
  const [wsName, setWsName] = useState(data.workspaceName);
  const [ownerName, setOwnerName] = useState(data.ownerName);
  const [ownerRole, setOwnerRole] = useState(data.ownerRole);
  const [timezone, setTimezone] = useState(data.timezone);

  // Admin-only server-fetched stack info and user directory
  const [adminStack, setAdminStack] = useState<AdminStackInfo | null>(null);
  const [adminUsers, setAdminUsers] = useState<AdminUserRecord[]>([]);
  const [roleUpdatingId, setRoleUpdatingId] = useState<string | null>(null);
  const [extVersion, setExtVersion] = useState<string | null>(null);

  // Social Account add / edit modal
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<SocialAccount | null>(null);
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState(false);
  const [accPlatform, setAccPlatform] = useState<Platform>('x');
  const [accDisplayName, setAccDisplayName] = useState('');
  const [accHandle, setAccHandle] = useState('');
  const [accType, setAccType] = useState<AccountType>('personal');
  const [accAuthMode, setAccAuthMode] = useState<AccountAuthMode>('extension');
  const [accProfileUrl, setAccProfileUrl] = useState('');
  const [accCreatorUrl, setAccCreatorUrl] = useState('');
  const [accError, setAccError] = useState<string | null>(null);

  const openAddAccountModal = (defaultPlatform: Platform = 'x') => {
    setEditingAccount(null);
    setConfirmDeleteAccount(false);
    setAccPlatform(defaultPlatform);
    setAccDisplayName('');
    setAccHandle('');
    setAccType('personal');
    setAccAuthMode('extension');
    setAccProfileUrl('');
    setAccCreatorUrl('');
    setAccError(null);
    setAccountModalOpen(true);
  };

  const openEditAccountModal = (acc: SocialAccount) => {
    setEditingAccount(acc);
    setConfirmDeleteAccount(false);
    setAccPlatform(acc.platform);
    setAccDisplayName(acc.displayName);
    setAccHandle(acc.handle);
    setAccType(acc.accountType);
    setAccAuthMode(acc.authMode);
    setAccProfileUrl(acc.profileUrl || '');
    setAccCreatorUrl(acc.creatorUrl || '');
    setAccError(null);
    setAccountModalOpen(true);
  };

  const handleSaveAccount = (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const displayName = accDisplayName.trim();
    const handle = accHandle.trim();
    if (!displayName) {
      setAccError(lang === 'zh' ? '请填写账号名称。' : 'Please enter a display name.');
      return;
    }
    if (!handle) {
      setAccError(lang === 'zh' ? '请填写账号 Handle / 用户名。' : 'Please enter a handle or username.');
      return;
    }
    const checkHttps = (raw: string) => {
      const val = raw.trim();
      if (!val) return '';
      try {
        const parsed = new URL(val);
        return parsed.protocol === 'https:' ? parsed.toString() : null;
      } catch {
        return null;
      }
    };
    const profileUrl = checkHttps(accProfileUrl);
    if (profileUrl === null) {
      setAccError(lang === 'zh' ? '主页链接必须以 https:// 开头。' : 'Profile URL must be a valid https:// link.');
      return;
    }
    const creatorUrl = checkHttps(accCreatorUrl);
    if (creatorUrl === null) {
      setAccError(lang === 'zh' ? '同步/创作者链接必须以 https:// 开头。' : 'Sync / creator URL must be a valid https:// link.');
      return;
    }
    setAccError(null);
    try {
      if (editingAccount) {
        updateAccount(editingAccount.id, {
          platform: accPlatform,
          displayName,
          handle,
          accountType: accType,
          authMode: accAuthMode,
          profileUrl,
          creatorUrl,
        });
      } else {
        addAccount({
          platform: accPlatform,
          displayName,
          handle,
          accountType: accType,
          authMode: accAuthMode,
          profileUrl,
          creatorUrl,
        });
      }
      setAccountModalOpen(false);
    } catch (err) {
      setAccError(err instanceof Error ? err.message : 'Failed to save account.');
    }
  };

  useEffect(() => {
    setProfileName(user?.name || '');
    setProfileImage(user?.image || '');
  }, [user?.name, user?.image]);

  useEffect(() => {
    if (!isAdmin) {
      setAdminStack(null);
      setAdminUsers([]);
      return;
    }
    let active = true;
    (async () => {
      const [stack, users] = await Promise.all([
        fetchAdminStack(),
        fetchAdminUsers(),
      ]);
      if (!active) return;
      setAdminStack(stack);
      setAdminUsers(users ?? []);
    })();
    return () => {
      active = false;
    };
  }, [isAdmin]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const msg = event.data;
      if (msg && typeof msg === 'object' && msg.type === 'POSTROUTER_EXTENSION_READY') {
        setExtVersion(typeof msg.version === 'string' ? msg.version : '1.0.0');
      }
    };
    window.addEventListener('message', onMessage);
    window.postMessage({ type: 'POSTROUTER_PING' }, window.location.origin);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const handleAvatarFileSelected = async (file: File | undefined) => {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) {
      setProfileError(
        lang === 'zh'
          ? '仅支持 PNG、JPEG、WebP 或 GIF 图片文件。'
          : 'Only PNG, JPEG, WebP, or GIF image files are allowed.'
      );
      return;
    }
    setProfileError(null);
    try {
      const dataUrl = await compressImageToAvatarDataUrl(file);
      setProfileImage(dataUrl);
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Unable to process image.');
    } finally {
      if (avatarInputRef.current) avatarInputRef.current.value = '';
    }
  };

  const handleSaveAccountProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError(null);
    setProfileSaving(true);
    try {
      const result = await updateProfile({
        name: profileName.trim(),
        image: profileImage.trim() || null,
      });
      if (!result.ok) {
        setProfileError(result.error || 'Could not save profile.');
        return;
      }
      notify(t.settings.profileSaved, 'success');
    } finally {
      setProfileSaving(false);
    }
  };

  const handleSaveWorkspace = (e: React.FormEvent) => {
    e.preventDefault();
    updateWorkspaceSettings({
      workspaceName: wsName.trim() || 'Northstar Studio',
      ownerName: ownerName.trim() || 'Lin Chen',
      ownerRole: ownerRole.trim() || 'Marketing Manager',
      timezone,
    });
  };

  const handleRoleChange = async (targetUserId: string, nextRole: UserRole) => {
    setRoleUpdatingId(targetUserId);
    try {
      const result = await updateAdminUserRole(targetUserId, nextRole);
      if (!result.ok) {
        notify(result.error || 'Could not update role.', 'error');
        return;
      }
      setAdminUsers((prev) =>
        prev.map((u) => (u.id === targetUserId ? { ...u, role: nextRole } : u))
      );
      notify(lang === 'zh' ? '成员角色已更新' : 'User role updated', 'success');
    } finally {
      setRoleUpdatingId(null);
    }
  };

  const previewAvatar = profileImage.trim() || AVATAR_ASSET;

  return (
    <div className="space-y-6">
      <PageHeader
        title={t.settings.title}
        description={t.settings.desc}
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                downloadTextFile(
                  'postrouter-workspace-backup.json',
                  JSON.stringify(data, null, 2),
                  'application/json'
                );
                notify(lang === 'zh' ? '已导出工作空间备份 JSON' : 'Workspace JSON exported', 'success');
              }}
            >
              <Download className="h-3.5 w-3.5" />
              {t.settings.exportBackup}
            </Button>
            {isAdmin && (
              <Button variant="danger" size="sm" onClick={resetWorkspace}>
                <RotateCcw className="h-3.5 w-3.5" />
                {t.settings.resetDemo}
              </Button>
            )}
          </>
        }
      />

      {/* Account Profile & Avatar */}
      <Surface className="p-5">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-2 border-b border-[#E4E7EC] pb-3 dark:border-[#1E293B]">
          <div>
            <h2 className="font-display text-base font-semibold text-[#101828] dark:text-[#F8FAFC]">
              {t.settings.accountProfileTitle}
            </h2>
            <p className="mt-0.5 text-xs text-[#667085] dark:text-[#94A3B8]">
              {t.settings.accountProfileDesc}
            </p>
          </div>
          <span
            className={
              isAdmin
                ? 'inline-flex items-center gap-1.5 rounded-md bg-[#EFF6FF] px-2.5 py-1 text-xs font-medium text-[#1D4ED8] dark:bg-[#1E3A8A]/35 dark:text-[#93C5FD]'
                : 'inline-flex items-center gap-1.5 rounded-md bg-[#F2F4F7] px-2.5 py-1 text-xs font-medium text-[#475467] dark:bg-[#1E293B] dark:text-[#CBD5E1]'
            }
          >
            <Shield className="h-3.5 w-3.5" />
            {isAdmin ? t.settings.roleAdmin : t.settings.roleMember}
          </span>
        </div>

        <form onSubmit={handleSaveAccountProfile} className="space-y-4">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <SafeImage
              src={previewAvatar}
              fallbackSrc={AVATAR_ASSET}
              alt={profileName || user?.name || 'User avatar'}
              className="h-16 w-16 rounded-full border border-[#E4E7EC] shrink-0 dark:border-[#334155]"
            />
            <div className="flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="hidden"
                  onChange={(e) => void handleAvatarFileSelected(e.target.files?.[0])}
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => avatarInputRef.current?.click()}
                >
                  <Upload className="h-3.5 w-3.5" />
                  {t.settings.uploadAvatar}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={!profileImage}
                  onClick={() => {
                    setProfileImage('');
                    setProfileError(null);
                  }}
                >
                  {t.settings.useDefaultAvatar}
                </Button>
              </div>
              <Input
                value={profileImage.startsWith('data:') ? '' : profileImage}
                onChange={(e) => {
                  setProfileImage(e.target.value);
                  setProfileError(null);
                }}
                placeholder={
                  profileImage.startsWith('data:')
                    ? lang === 'zh'
                      ? '已选择本地上传图片（保存后生效）'
                      : 'Uploaded image ready (click Save Profile)'
                    : t.settings.avatarUrlPlaceholder
                }
              />
              <p className="text-[11px] text-[#667085] dark:text-[#64748B]">
                {t.settings.avatarHint}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
                {t.settings.displayName}
              </label>
              <Input
                value={profileName}
                onChange={(e) => setProfileName(e.target.value)}
                maxLength={80}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
                {t.settings.emailLabel}
              </label>
              <Input
                value={user?.email || ''}
                readOnly
                className="bg-[#F9FAFB] text-[#667085] dark:bg-[#0B0F17] dark:text-[#94A3B8]"
              />
            </div>
          </div>

          {profileError && (
            <div
              role="alert"
              className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B] dark:border-[#7F1D1D] dark:bg-[#450A0A]/40 dark:text-[#FCA5A5]"
            >
              {profileError}
            </div>
          )}

          <div className="flex justify-end">
            <Button type="submit" variant="primary" size="sm" disabled={profileSaving}>
              {profileSaving ? t.login.submitting : t.settings.saveProfile}
            </Button>
          </div>
        </form>
      </Surface>

      {/* Workspace Preferences */}
      <Surface className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E7EC] pb-3 dark:border-[#1E293B]">
          <h2 className="font-display text-base font-semibold text-[#101828] dark:text-[#F8FAFC]">
            {t.settings.profileTitle}
          </h2>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={toggleLang}>
              {t.settings.languageLabel}: {lang === 'zh' ? '中文' : 'EN'}
            </Button>
            <Button variant="secondary" size="sm" onClick={toggleTheme}>
              {t.settings.themeLabel}: {theme === 'dark' ? t.settings.dark : t.settings.light}
            </Button>
          </div>
        </div>
        <form onSubmit={handleSaveWorkspace} className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
              {t.settings.workspaceName}
            </label>
            <Input value={wsName} onChange={(e) => setWsName(e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
              {t.settings.yourName}
            </label>
            <Input value={ownerName} onChange={(e) => setOwnerName(e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
              {t.settings.role}
            </label>
            <Input value={ownerRole} onChange={(e) => setOwnerRole(e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
              {t.settings.timezone}
            </label>
            <Select
              className="w-full font-mono text-xs"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
            >
              <option value="UTC">UTC</option>
              <option value="Asia/Shanghai">Asia/Shanghai</option>
              <option value="America/Los_Angeles">America/Los_Angeles</option>
              <option value="America/New_York">America/New_York</option>
              <option value="Europe/London">Europe/London</option>
            </Select>
          </div>
          <div className="sm:col-span-2 lg:col-span-4 flex justify-end">
            <Button type="submit" variant="primary" size="sm">{t.common.saveChanges}</Button>
          </div>
        </form>
      </Surface>

      {/* Browser Companion Extension */}
      <Surface className="p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Puzzle className="h-4 w-4 text-[#1D4ED8] dark:text-[#60A5FA]" />
              <h2 className="font-display text-base font-semibold text-[#101828] dark:text-[#F8FAFC]">
                {lang === 'zh' ? '浏览器扩展（PostRouter Open & Fill）' : 'Browser Extension (PostRouter Open & Fill)'}
              </h2>
              {extVersion && (
                <span className="inline-flex items-center gap-1 rounded border border-[#BBF7D0] bg-[#F0FDF4] px-2 py-0.5 text-[11px] font-medium text-[#15803D] dark:border-[#166534] dark:bg-[#052E16]/40 dark:text-[#4ADE80]">
                  <CheckCircle2 className="h-3 w-3" />
                  {lang === 'zh' ? `已连接 v${extVersion}` : `Connected v${extVersion}`}
                </span>
              )}
            </div>
            <p className="text-xs text-[#667085] dark:text-[#94A3B8]">
              {lang === 'zh'
                ? '下载 Chrome 扩展（MV3），在各平台创作者页面自动预填文案与媒体文件并同步已发布内容。解压后在 chrome://extensions 中开启开发者模式并加载已解压的文件夹。'
                : 'Download the Chrome extension (MV3) to auto-fill drafts and media and sync published posts from creator pages. Unzip, enable Developer mode at chrome://extensions, and click Load unpacked.'}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {isAdmin && (
              <Link
                to="/extension"
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-3 py-2 text-xs font-medium text-[#344054] transition-colors hover:bg-[#F9FAFB] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#E2E8F0] dark:hover:bg-[#1E293B]"
              >
                {lang === 'zh' ? '扩展配置' : 'Extension Setup'}
              </Link>
            )}
            <a
              href="/api/extension/download"
              download="postrouter-extension.zip"
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#1E40AF] dark:bg-[#2563EB] dark:hover:bg-[#1D4ED8]"
            >
              <Download className="h-3.5 w-3.5" />
              {lang === 'zh' ? '下载扩展 (.zip)' : 'Download Extension (.zip)'}
            </a>
          </div>
        </div>
      </Surface>

      {/* Connected Social Accounts */}
      <Surface className="overflow-hidden">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E4E7EC] px-5 py-4 dark:border-[#1E293B]">
          <div>
            <h2 className="font-display text-base font-semibold text-[#101828] dark:text-[#F8FAFC]">
              {t.settings.accountsTitle}
            </h2>
            <p className="mt-0.5 text-xs text-[#667085] dark:text-[#94A3B8]">
              {lang === 'zh'
                ? '同一平台支持添加多个账号，点击编辑可修改名称、Handle 和自定义同步链接。'
                : 'Add multiple accounts per platform and edit names, handles, or custom sync page URLs.'}
            </p>
          </div>
          <Button variant="primary" size="sm" onClick={() => openAddAccountModal('x')}>
            <Plus className="h-3.5 w-3.5" />
            {lang === 'zh' ? '添加账号' : 'Add Account'}
          </Button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[#E4E7EC] bg-[#F9FAFB] text-xs font-medium text-[#667085] dark:border-[#1E293B] dark:bg-[#0F172A] dark:text-[#94A3B8]">
                <th className="px-5 py-3">{t.settings.colPlatform}</th>
                <th className="px-4 py-3">{t.settings.colAccount}</th>
                <th className="px-4 py-3">{t.settings.colType}</th>
                <th className="px-4 py-3">{t.settings.colAuthMode}</th>
                <th className="px-4 py-3">{lang === 'zh' ? '同步页面' : 'Sync Page'}</th>
                <th className="px-4 py-3 text-right">{t.settings.colLastSynced}</th>
                <th className="px-5 py-3 text-right">{lang === 'zh' ? '操作' : 'Actions'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E7EC] dark:divide-[#1E293B]">
              {data.accounts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-8 text-center text-xs text-[#667085] dark:text-[#94A3B8]">
                    {lang === 'zh' ? '尚未添加社交账号，点击右上角“添加账号”开始。' : 'No accounts added yet. Click "Add Account" above to get started.'}
                  </td>
                </tr>
              ) : (
                data.accounts.map((acc) => (
                  <tr key={acc.id} className="hover:bg-[#F9FAFB] dark:hover:bg-[#1E293B]/40">
                    <td className="px-5 py-3 font-medium text-[#101828] dark:text-[#F1F5F9] whitespace-nowrap">
                      {lang === 'zh' ? PLATFORM_SPECS[acc.platform].nativeName : PLATFORM_SPECS[acc.platform].name}
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-sm text-[#101828] dark:text-[#E2E8F0]">{acc.displayName}</div>
                      <div className="font-mono text-xs text-[#667085] dark:text-[#64748B]">{acc.handle}</div>
                    </td>
                    <td className="px-4 py-3 text-xs capitalize text-[#475467] dark:text-[#CBD5E1]">
                      {acc.accountType.replace('_', ' ')}
                    </td>
                    <td className="px-4 py-3">
                      <Select
                        aria-label={`${acc.displayName} auth mode`}
                        value={acc.authMode}
                        onChange={(e) =>
                          updateAccount(acc.id, { authMode: e.target.value as AccountAuthMode })
                        }
                        className="py-1 text-xs"
                      >
                        <option value="manual">{t.common.manual}</option>
                        <option value="extension">{t.common.extension}</option>
                        <option value="oauth_api">{lang === 'zh' ? '官方 API（二期）' : 'Official API (Phase 2)'}</option>
                      </Select>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <a
                        href={getPlatformSyncUrl(acc.platform, acc.handle, acc.creatorUrl, acc.accountType)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-md border border-[#E4E7EC] bg-[#F9FAFB] px-2 py-1 text-xs font-medium text-[#344054] transition-colors hover:border-[#1D4ED8] hover:text-[#1D4ED8] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#CBD5E1] dark:hover:border-[#60A5FA] dark:hover:text-[#60A5FA]"
                      >
                        <span>{lang === 'zh' ? '打开' : 'Open'}</span>
                        <ExternalLink className="h-3 w-3 opacity-70" />
                      </a>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-[#667085] dark:text-[#94A3B8] whitespace-nowrap">
                      {acc.lastSyncedAt
                        ? formatDateTimeInTz(acc.lastSyncedAt, data.timezone)
                        : t.common.never}
                    </td>
                    <td className="px-5 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditAccountModal(acc)}
                          aria-label={`Edit ${acc.displayName}`}
                          className="rounded-md p-1.5 text-[#475467] hover:bg-[#F2F4F7] hover:text-[#1D4ED8] cursor-pointer dark:text-[#94A3B8] dark:hover:bg-[#1E293B] dark:hover:text-[#60A5FA]"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Surface>

      {/* Add / Edit Social Account Modal */}
      <Modal
        open={accountModalOpen}
        closeOnBackdropClick={false}
        onClose={() => {
          setAccountModalOpen(false);
          setConfirmDeleteAccount(false);
        }}
        title={
          editingAccount
            ? lang === 'zh'
              ? '编辑社交账号'
              : 'Edit Social Account'
            : lang === 'zh'
              ? '添加社交账号'
              : 'Add Social Account'
        }
        description={
          lang === 'zh'
            ? '支持在同一平台添加多个账号（如个人号与品牌号）。'
            : 'You can add multiple accounts for the same platform (e.g. personal and brand pages).'
        }
      >
        <form onSubmit={handleSaveAccount} noValidate className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
                {t.settings.colPlatform}
              </label>
              <Select
                className="w-full"
                value={accPlatform}
                onChange={(e) => setAccPlatform(e.target.value as Platform)}
              >
                {PLATFORM_VALUES.map((p) => (
                  <option key={p} value={p}>
                    {lang === 'zh' ? PLATFORM_SPECS[p].nativeName : PLATFORM_SPECS[p].name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
                {t.settings.colType}
              </label>
              <Select
                className="w-full"
                value={accType}
                onChange={(e) => setAccType(e.target.value as AccountType)}
              >
                <option value="personal">{lang === 'zh' ? '个人号' : 'Personal'}</option>
                <option value="creator">{lang === 'zh' ? '创作者号' : 'Creator'}</option>
                <option value="page">{lang === 'zh' ? '主页 / Page' : 'Page'}</option>
                <option value="business">{lang === 'zh' ? '商业号' : 'Business'}</option>
                <option value="official_account">{lang === 'zh' ? '公众号 / 官方号' : 'Official Account'}</option>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
                {lang === 'zh' ? '账号显示名称' : 'Display Name'}
              </label>
              <Input
                value={accDisplayName}
                onChange={(e) => setAccDisplayName(e.target.value)}
                placeholder={lang === 'zh' ? '例如：Bruce 个人号' : 'e.g. Bruce Personal'}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
                {lang === 'zh' ? 'Handle / 用户名' : 'Handle / Username'}
              </label>
              <Input
                value={accHandle}
                onChange={(e) => setAccHandle(e.target.value)}
                placeholder="@yourhandle"
                required
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
              {t.settings.colAuthMode}
            </label>
            <Select
              className="w-full"
              value={accAuthMode}
              onChange={(e) => setAccAuthMode(e.target.value as AccountAuthMode)}
            >
              <option value="extension">{t.common.extension}</option>
              <option value="manual">{t.common.manual}</option>
              <option value="oauth_api">{lang === 'zh' ? '官方 API（二期）' : 'Official API (Phase 2)'}</option>
            </Select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
              {lang === 'zh' ? '自定义主页链接（可选）' : 'Profile URL (optional)'}
            </label>
            <Input
              value={accProfileUrl}
              onChange={(e) => setAccProfileUrl(e.target.value)}
              placeholder="https://..."
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#475467] dark:text-[#94A3B8]">
              {lang === 'zh' ? '自定义同步/创作者页链接（可选）' : 'Custom Sync / Creator URL (optional)'}
            </label>
            <Input
              value={accCreatorUrl}
              onChange={(e) => setAccCreatorUrl(e.target.value)}
              placeholder={getPlatformSyncUrl(accPlatform, accHandle, null, accType)}
            />
            <p className="mt-1 text-[11px] text-[#667085] dark:text-[#64748B]">
              {lang === 'zh'
                ? '留空将自动使用平台默认同步页面。'
                : 'Leave blank to use the default platform sync page.'}
            </p>
          </div>

          {accError && (
            <div
              role="alert"
              className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B] dark:border-[#7F1D1D] dark:bg-[#450A0A]/40 dark:text-[#FCA5A5]"
            >
              {accError}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E4E7EC] pt-3 dark:border-[#1E293B]">
            <div>
              {editingAccount &&
                (confirmDeleteAccount ? (
                  <div className="inline-flex items-center gap-2">
                    <span className="text-xs text-[#B91C1C] dark:text-[#F87171]">
                      {lang === 'zh' ? '确认移除该账号？' : 'Remove account?'}
                    </span>
                    <Button
                      type="button"
                      variant="danger"
                      size="sm"
                      onClick={() => {
                        deleteAccount(editingAccount.id);
                        setAccountModalOpen(false);
                        setConfirmDeleteAccount(false);
                      }}
                    >
                      {lang === 'zh' ? '确认' : 'Confirm'}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setConfirmDeleteAccount(false)}
                    >
                      {t.common.cancel}
                    </Button>
                  </div>
                ) : (
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    onClick={() => setConfirmDeleteAccount(true)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {lang === 'zh' ? '删除账号' : 'Delete'}
                  </Button>
                ))}
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setAccountModalOpen(false)}
              >
                {t.common.cancel}
              </Button>
              <Button type="submit" variant="primary" size="sm">
                {editingAccount
                  ? t.common.saveChanges
                  : lang === 'zh'
                    ? '添加账号'
                    : 'Add Account'}
              </Button>
            </div>
          </div>
        </form>
      </Modal>

      {/* Admin-only Team Roles & Access */}
      {isAdmin && adminUsers.length > 0 && (
        <Surface className="overflow-hidden">
          <div className="border-b border-[#E4E7EC] px-5 py-4 dark:border-[#1E293B]">
            <h2 className="font-display text-base font-semibold text-[#101828] dark:text-[#F8FAFC]">
              {t.settings.usersTitle}
            </h2>
            <p className="mt-0.5 text-xs text-[#667085] dark:text-[#94A3B8]">
              {t.settings.usersDesc}
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#E4E7EC] bg-[#F9FAFB] text-xs font-medium text-[#667085] dark:border-[#1E293B] dark:bg-[#0F172A] dark:text-[#94A3B8]">
                  <th className="px-5 py-3">{t.settings.colUser}</th>
                  <th className="px-4 py-3">{t.settings.emailLabel}</th>
                  <th className="px-5 py-3 text-right">{t.settings.colRole}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E7EC] dark:divide-[#1E293B]">
                {adminUsers.map((entry) => {
                  const isSelf = entry.id === user?.id;
                  return (
                    <tr key={entry.id} className="hover:bg-[#F9FAFB] dark:hover:bg-[#1E293B]/40">
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-2.5">
                          <SafeImage
                            src={entry.image || AVATAR_ASSET}
                            fallbackSrc={AVATAR_ASSET}
                            alt={entry.name}
                            className="h-7 w-7 rounded-full border border-[#E4E7EC] shrink-0 dark:border-[#334155]"
                          />
                          <span className="font-medium text-[#101828] dark:text-[#F1F5F9]">
                            {entry.name}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-[#667085] dark:text-[#94A3B8]">
                        {entry.email}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <Select
                          aria-label={`${entry.email} role`}
                          value={entry.role}
                          disabled={isSelf || roleUpdatingId === entry.id}
                          onChange={(e) => void handleRoleChange(entry.id, e.target.value as UserRole)}
                          className="py-1 text-xs"
                        >
                          <option value="user">{t.settings.roleMember}</option>
                          <option value="admin">{t.settings.roleAdmin}</option>
                        </Select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Surface>
      )}

      {/* Admin-only Cloudflare Infrastructure (server-gated via GET /api/admin/stack) */}
      {isAdmin && adminStack && (
        <Surface className="p-5">
          <div className="mb-3">
            <h2 className="font-display text-base font-semibold text-[#101828] dark:text-[#F8FAFC]">
              {t.settings.cfTitle}
            </h2>
            <p className="mt-0.5 text-xs text-[#667085] dark:text-[#94A3B8]">
              {adminStack.files.map((file, idx) => (
                <span key={file}>
                  {idx > 0 && ' · '}
                  <code>{file}</code>
                </span>
              ))}
            </p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
            <div className="rounded-lg border border-[#E4E7EC] p-3 dark:border-[#1E293B]">
              <div className="text-[#667085] dark:text-[#94A3B8]">{t.settings.cfDatabase}</div>
              <div className="mt-1 font-semibold text-[#101828] dark:text-[#F1F5F9]">{adminStack.database.provider}</div>
              <div className="mt-0.5 font-mono text-[11px] text-[#667085]">
                binding: {adminStack.database.binding} · {adminStack.database.name}
              </div>
            </div>
            <div className="rounded-lg border border-[#E4E7EC] p-3 dark:border-[#1E293B]">
              <div className="text-[#667085] dark:text-[#94A3B8]">{t.settings.cfMedia}</div>
              <div className="mt-1 font-semibold text-[#101828] dark:text-[#F1F5F9]">{adminStack.media.provider}</div>
              <div className="mt-0.5 font-mono text-[11px] text-[#667085]">
                binding: {adminStack.media.binding}
              </div>
            </div>
            <div className="rounded-lg border border-[#E4E7EC] p-3 dark:border-[#1E293B]">
              <div className="text-[#667085] dark:text-[#94A3B8]">{t.settings.cfKv}</div>
              <div className="mt-1 font-semibold text-[#101828] dark:text-[#F1F5F9]">{adminStack.kv.provider}</div>
              <div className="mt-0.5 font-mono text-[11px] text-[#667085]">
                binding: {adminStack.kv.binding}
              </div>
            </div>
            <div className="rounded-lg border border-[#E4E7EC] p-3 dark:border-[#1E293B]">
              <div className="text-[#667085] dark:text-[#94A3B8]">{t.settings.cfRuntime}</div>
              <div className="mt-1 font-semibold text-[#101828] dark:text-[#F1F5F9]">{adminStack.runtime.provider}</div>
              <div className="mt-0.5 font-mono text-[11px] text-[#667085]">{adminStack.runtime.detail}</div>
            </div>
          </div>
        </Surface>
      )}
    </div>
  );
}
