import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Clock, Cpu, CreditCard, Download, ExternalLink, Eye, EyeOff, Loader2, Pencil, Plus, Puzzle, RotateCcw, Shield, Trash2, Upload } from 'lucide-react';
import {
  getPlatformSyncUrl,
  type Platform,
  PLATFORM_SPECS,
  PLATFORM_VALUES,
  type SocialAccount,
} from '@/src/lib/schemas';
import {
  fetchAdminDemoAccess,
  fetchAdminSignupAccess,
  fetchAdminStack,
  fetchAdminUsers,
  updateAdminDemoAccess,
  updateAdminSignupAccess,
  updateAdminUserRole,
  useAuth,
  type AdminDemoAccessState,
  type AdminSignupAccessState,
  type AdminStackInfo,
  type AdminUserRecord,
  type UserRole,
} from '@/src/lib/auth';
import {
  AI_PROVIDER_IDS,
  AI_PROVIDER_PRESETS,
  resetAiSettings,
  saveAiSettings,
  testAiSettings,
  useAiSettings,
  type AiProviderId,
} from '@/src/lib/aiApi';
import {
  DEFAULT_PAYMENT_CACHE_TTL_MINUTES,
  MAX_PAYMENT_CACHE_TTL_MINUTES,
  MIN_PAYMENT_CACHE_TTL_MINUTES,
  PAYMENT_CACHE_PRESETS,
  fetchPaymentSettings,
  updatePaymentSettings,
} from '@/src/lib/paymentsApi';
import { AVATAR_ASSET, DEFAULT_AVATAR_PRESETS } from '@/src/lib/seedData';
import { normalizeGithubUsername } from '@/src/lib/githubApi';
import { useI18n } from '@/src/lib/i18n';
import { useWorkspace } from '@/src/lib/workspaceStore';
import { cn, downloadTextFile, formatDateTimeInTz, getTimezoneOptions } from '@/src/lib/utils';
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
  const { user, isAdmin, demoEmail, updateProfile, refreshAuthConfig } = useAuth();
  const isDemoUser =
    (user?.email ?? '').toLowerCase() === (demoEmail || 'demo@postrouter.app').toLowerCase();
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
  const [githubProfile, setGithubProfile] = useState(data.githubUsername || '');
  const timezoneOptions = useMemo(() => getTimezoneOptions(data.timezone), [data.timezone]);

  // Admin-only server-fetched stack info, demo account access, public registration, and user directory
  const [adminStack, setAdminStack] = useState<AdminStackInfo | null>(null);
  const [adminUsers, setAdminUsers] = useState<AdminUserRecord[]>([]);
  const [demoAccess, setDemoAccess] = useState<AdminDemoAccessState | null>(null);
  const [demoToggling, setDemoToggling] = useState(false);
  const [signupAccess, setSignupAccess] = useState<AdminSignupAccessState | null>(null);
  const [signupToggling, setSignupToggling] = useState(false);
  const [roleUpdatingId, setRoleUpdatingId] = useState<string | null>(null);
  const [extVersion, setExtVersion] = useState<string | null>(null);
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState('');

  const handleExportBackup = () => {
    downloadTextFile(
      'postrouter-workspace-backup.json',
      JSON.stringify(data, null, 2),
      'application/json'
    );
    notify(lang === 'zh' ? '已导出工作空间备份 JSON' : 'Workspace JSON exported', 'success');
  };

  // Per-workspace AI model configuration
  const {
    settings: aiSettings,
    isLoading: aiSettingsLoading,
    setCachedSettings: setAiCachedSettings,
  } = useAiSettings();
  const [aiProvider, setAiProvider] = useState<AiProviderId>('deepseek');
  const [aiModel, setAiModel] = useState<string>(AI_PROVIDER_PRESETS.deepseek.defaultModel);
  const [aiBaseUrl, setAiBaseUrl] = useState<string>(AI_PROVIDER_PRESETS.deepseek.endpointUrl);
  const [aiApiKey, setAiApiKey] = useState('');
  const [showAiApiKey, setShowAiApiKey] = useState(false);
  const [aiSaving, setAiSaving] = useState(false);
  const [aiTesting, setAiTesting] = useState(false);
  const [confirmClearAi, setConfirmClearAi] = useState(false);
  const [aiFeedback, setAiFeedback] = useState<{ tone: 'error' | 'success'; message: string } | null>(null);

  // Payment gateway cache snapshot TTL (defaults to 120 minutes / 2 hours)
  const queryClient = useQueryClient();
  const paymentSettingsQuery = useQuery({
    queryKey: ['payment-settings'],
    queryFn: fetchPaymentSettings,
    staleTime: 60_000,
    retry: false,
  });
  const [cacheMinutes, setCacheMinutes] = useState<number>(DEFAULT_PAYMENT_CACHE_TTL_MINUTES);
  const [cacheCustomMode, setCacheCustomMode] = useState(false);
  const [cacheSaving, setCacheSaving] = useState(false);

  useEffect(() => {
    if (paymentSettingsQuery.data) {
      const mins = paymentSettingsQuery.data.cacheTtlMinutes;
      setCacheMinutes(mins);
      setCacheCustomMode(!PAYMENT_CACHE_PRESETS.some((p) => p.minutes === mins));
    }
  }, [paymentSettingsQuery.data]);

  const handleSavePaymentCache = async (e: React.FormEvent) => {
    e.preventDefault();
    const clamped = Math.max(
      MIN_PAYMENT_CACHE_TTL_MINUTES,
      Math.min(MAX_PAYMENT_CACHE_TTL_MINUTES, Math.round(Number(cacheMinutes) || 0))
    );
    setCacheSaving(true);
    try {
      const updated = await updatePaymentSettings({ cacheTtlMinutes: clamped });
      setCacheMinutes(updated.cacheTtlMinutes);
      await queryClient.invalidateQueries({ queryKey: ['payment-settings'] });
      await queryClient.invalidateQueries({ queryKey: ['payment-connections'] });
      notify(t.payments.cacheSavedNotice, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save cache settings.', 'error');
    } finally {
      setCacheSaving(false);
    }
  };

  // Social Account add / edit modal
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<SocialAccount | null>(null);
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState(false);
  const [accPlatform, setAccPlatform] = useState<Platform>('x');
  const [accDisplayName, setAccDisplayName] = useState('');
  const [accHandle, setAccHandle] = useState('');
  const [accProfileUrl, setAccProfileUrl] = useState('');
  const [accCreatorUrl, setAccCreatorUrl] = useState('');
  const [accError, setAccError] = useState<string | null>(null);

  const openAddAccountModal = (defaultPlatform: Platform = 'x') => {
    setEditingAccount(null);
    setConfirmDeleteAccount(false);
    setAccPlatform(defaultPlatform);
    setAccDisplayName('');
    setAccHandle('');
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
          accountType: editingAccount.accountType || 'personal',
          authMode: 'extension',
          profileUrl,
          creatorUrl,
        });
      } else {
        addAccount({
          platform: accPlatform,
          displayName,
          handle,
          accountType: 'personal',
          authMode: 'extension',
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
    setWsName(data.workspaceName);
    setOwnerName(data.ownerName);
    setOwnerRole(data.ownerRole);
    setTimezone(data.timezone);
    setGithubProfile(data.githubUsername || '');
  }, [data.workspaceName, data.ownerName, data.ownerRole, data.timezone, data.githubUsername]);

  useEffect(() => {
    setAiProvider(aiSettings.provider);
    setAiModel(aiSettings.model);
    setAiBaseUrl(aiSettings.baseUrl);
  }, [aiSettings.provider, aiSettings.model, aiSettings.baseUrl, aiSettings.updatedAt]);

  useEffect(() => {
    if (!isAdmin) {
      setAdminStack(null);
      setAdminUsers([]);
      setDemoAccess(null);
      setSignupAccess(null);
      return;
    }
    let active = true;
    (async () => {
      const [stack, users, demoState, signupState] = await Promise.all([
        fetchAdminStack(),
        fetchAdminUsers(),
        fetchAdminDemoAccess(),
        fetchAdminSignupAccess(),
      ]);
      if (!active) return;
      setAdminStack(stack);
      setAdminUsers(users ?? []);
      setDemoAccess(demoState);
      setSignupAccess(signupState);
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
    const rawGithub = githubProfile.trim();
    const normalizedGithub = rawGithub ? normalizeGithubUsername(rawGithub) : '';
    if (rawGithub && !normalizedGithub) {
      notify(
        lang === 'zh'
          ? '请输入有效的 GitHub 用户名或主页链接（例如 https://github.com/octocat）。'
          : 'Enter a valid GitHub username or profile URL (e.g. https://github.com/octocat).',
        'error'
      );
      return;
    }
    setGithubProfile(normalizedGithub);
    updateWorkspaceSettings({
      workspaceName: wsName.trim(),
      ownerName: ownerName.trim() || 'Lin Chen',
      ownerRole: ownerRole.trim() || 'Marketing Manager',
      timezone,
      githubUsername: normalizedGithub,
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

  const handleToggleDemoAccess = async (nextEnabled: boolean) => {
    setDemoToggling(true);
    try {
      const res = await updateAdminDemoAccess(nextEnabled);
      if (!res.ok) {
        notify(res.error, 'error');
        return;
      }
      setDemoAccess(res.state);
      await refreshAuthConfig();
      notify(
        res.state.enabled ? t.settings.demoAccessEnabledNotice : t.settings.demoAccessDisabledNotice,
        res.state.enabled ? 'success' : 'neutral'
      );
    } finally {
      setDemoToggling(false);
    }
  };

  const handleToggleSignupAccess = async (nextEnabled: boolean) => {
    setSignupToggling(true);
    try {
      const res = await updateAdminSignupAccess(nextEnabled);
      if (!res.ok) {
        notify(res.error, 'error');
        return;
      }
      setSignupAccess(res.state);
      await refreshAuthConfig();
      notify(
        res.state.enabled
          ? t.settings.signupAccessEnabledNotice
          : t.settings.signupAccessDisabledNotice,
        res.state.enabled ? 'success' : 'neutral'
      );
    } finally {
      setSignupToggling(false);
    }
  };

  const handleProviderChange = (nextProvider: AiProviderId) => {
    setAiProvider(nextProvider);
    setAiModel(AI_PROVIDER_PRESETS[nextProvider].defaultModel);
    if (nextProvider === 'custom') {
      setAiBaseUrl((prev) => {
        const isPresetUrl = Object.values(AI_PROVIDER_PRESETS).some(
          (preset) => preset.endpointUrl && preset.endpointUrl === prev
        );
        return isPresetUrl ? '' : prev;
      });
    } else {
      setAiBaseUrl(AI_PROVIDER_PRESETS[nextProvider].endpointUrl);
    }
    setAiFeedback(null);
  };

  const handleSaveAiModelSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setAiFeedback(null);
    setAiSaving(true);
    try {
      const res = await saveAiSettings({
        provider: aiProvider,
        baseUrl: aiProvider === 'custom' ? aiBaseUrl.trim() : undefined,
        model: aiModel.trim(),
        apiKey: aiApiKey.trim() || undefined,
      });
      if (!res.ok) {
        setAiFeedback({ tone: 'error', message: res.error });
        return;
      }
      setAiCachedSettings(res.settings);
      setAiApiKey('');
      setShowAiApiKey(false);
      notify(t.settings.aiSavedNotice, 'success');
    } finally {
      setAiSaving(false);
    }
  };

  const handleTestAiModelSettings = async () => {
    setAiFeedback(null);
    setAiTesting(true);
    try {
      const res = await testAiSettings({
        provider: aiProvider,
        baseUrl: aiProvider === 'custom' ? aiBaseUrl.trim() : undefined,
        model: aiModel.trim(),
        apiKey: aiApiKey.trim() || undefined,
      });
      if (!res.ok) {
        setAiFeedback({ tone: 'error', message: res.error });
        return;
      }
      setAiFeedback({
        tone: 'success',
        message: `${t.settings.aiTestSuccess} (${res.model})`,
      });
    } finally {
      setAiTesting(false);
    }
  };

  const handleClearAiModelSettings = async () => {
    setAiFeedback(null);
    setAiSaving(true);
    try {
      const res = await resetAiSettings();
      if (!res.ok) {
        setAiFeedback({ tone: 'error', message: res.error });
        return;
      }
      setAiCachedSettings(res.settings);
      setAiApiKey('');
      setShowAiApiKey(false);
      setConfirmClearAi(false);
      notify(t.settings.aiClearedNotice, 'neutral');
    } finally {
      setAiSaving(false);
    }
  };

  const aiSuggestedModels = AI_PROVIDER_PRESETS[aiProvider].suggestedModels;
  const aiPresetValue = aiSuggestedModels.includes(aiModel) ? aiModel : '__custom__';
  const previewAvatar = profileImage.trim() || AVATAR_ASSET;

  return (
    <div className="space-y-6">
      <PageHeader
        title={t.settings.title}
        description={t.settings.desc}
        actions={
          <Button variant="secondary" size="sm" onClick={handleExportBackup}>
            <Download className="h-3.5 w-3.5" />
            {t.settings.exportBackup}
          </Button>
        }
      />

      {/* Account Profile & Avatar */}
      <Surface className="p-5">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-2 border-b border-[#E6E4E0] pb-3 dark:border-[#27272A]">
          <div>
            <h2 className="font-display text-base font-semibold text-[#18181B] dark:text-[#FAFAFA]">
              {t.settings.accountProfileTitle}
            </h2>
            <p className="mt-0.5 text-xs text-[#71717A] dark:text-[#A1A1AA]">
              {t.settings.accountProfileDesc}
            </p>
          </div>
          <span
            className={
              isAdmin
                ? 'inline-flex items-center gap-1.5 rounded-md bg-[#FDF1EC] px-2.5 py-1 text-xs font-medium text-[#B03E1E] dark:bg-[#431A0F]/35 dark:text-[#F6A082]'
                : 'inline-flex items-center gap-1.5 rounded-md bg-[#F0EEEA] px-2.5 py-1 text-xs font-medium text-[#52525B] dark:bg-[#27272A] dark:text-[#D4D4D8]'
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
              className="h-16 w-16 rounded-full border border-[#E6E4E0] shrink-0 dark:border-[#3F3F46]"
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
                value={
                  profileImage.startsWith('data:') ||
                  DEFAULT_AVATAR_PRESETS.some((p) => p.src === profileImage.trim())
                    ? ''
                    : profileImage
                }
                onChange={(e) => {
                  setProfileImage(e.target.value);
                  setProfileError(null);
                }}
                placeholder={
                  profileImage.startsWith('data:')
                    ? lang === 'zh'
                      ? '已选择本地上传图片（保存后生效）'
                      : 'Uploaded image ready (click Save Profile)'
                    : DEFAULT_AVATAR_PRESETS.some((p) => p.src === profileImage.trim())
                      ? t.settings.presetAvatarSelected
                      : t.settings.avatarUrlPlaceholder
                }
              />
              <p className="text-[12px] text-[#71717A] dark:text-[#71717A]">
                {t.settings.avatarHint}
              </p>
            </div>
          </div>

          {/* Cozy Default Avatar Presets */}
          <div className="space-y-2.5 rounded-xl border border-[#E6E4E0] bg-[#FAF9F7] p-3.5 dark:border-[#27272A] dark:bg-[#121215]">
            <div className="text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
              {t.settings.chooseDefaultAvatar}
            </div>
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
              {DEFAULT_AVATAR_PRESETS.map((preset) => {
                const selected = profileImage.trim() === preset.src;
                const label = lang === 'zh' ? preset.labelZh : preset.labelEn;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={selected}
                    aria-label={label}
                    onClick={() => {
                      setProfileImage(preset.src);
                      setProfileError(null);
                    }}
                    className={cn(
                      'group flex flex-col items-center gap-1.5 rounded-lg p-2 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C94B26]/50',
                      selected
                        ? 'bg-[#FDF1EC] dark:bg-[#431A0F]/40'
                        : 'hover:bg-[#F0EEEA] dark:hover:bg-[#27272A]/70'
                    )}
                  >
                    <div
                      className={cn(
                        'relative h-14 w-14 overflow-hidden rounded-full border transition-transform duration-150 group-hover:scale-105',
                        selected
                          ? 'border-[#C94B26] ring-2 ring-[#C94B26] ring-offset-2 ring-offset-[#FDF1EC] dark:border-[#F07C56] dark:ring-[#F07C56] dark:ring-offset-[#121215]'
                          : 'border-[#E6E4E0] dark:border-[#3F3F46]'
                      )}
                    >
                      <img
                        src={preset.src}
                        alt={label}
                        className="h-full w-full object-cover"
                        loading="lazy"
                      />
                    </div>
                    <span
                      className={cn(
                        'truncate text-[12px] font-medium whitespace-nowrap',
                        selected
                          ? 'text-[#B03E1E] dark:text-[#F6A082]'
                          : 'text-[#52525B] dark:text-[#D4D4D8]'
                      )}
                    >
                      {label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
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
              <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                {t.settings.emailLabel}
              </label>
              <Input
                value={user?.email || ''}
                readOnly
                className="bg-[#FAF9F7] text-[#71717A] dark:bg-[#0C0C0E] dark:text-[#A1A1AA]"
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
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[#E6E4E0] pb-3 dark:border-[#27272A]">
          <h2 className="font-display text-base font-semibold text-[#18181B] dark:text-[#FAFAFA]">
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
            <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
              {t.settings.workspaceName}
            </label>
            <Input value={wsName} onChange={(e) => setWsName(e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
              {t.settings.yourName}
            </label>
            <Input value={ownerName} onChange={(e) => setOwnerName(e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
              {t.settings.role}
            </label>
            <Input value={ownerRole} onChange={(e) => setOwnerRole(e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
              {t.settings.timezone}
            </label>
            <Select
              aria-label={t.settings.timezone}
              className="w-full font-mono text-xs"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
            >
              {timezoneOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>
          </div>
          <div className="sm:col-span-2 lg:col-span-4">
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="settings-github-profile"
                className="block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]"
              >
                {lang === 'zh' ? 'GitHub 主页（用于总览统计）' : 'GitHub Profile (Overview stats)'}
              </label>
              {normalizeGithubUsername(githubProfile) && (
                <a
                  href={`https://github.com/${encodeURIComponent(normalizeGithubUsername(githubProfile))}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#C94B26] hover:underline dark:text-[#F07C56]"
                >
                  {lang === 'zh' ? '查看主页' : 'View profile'}
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
            <Input
              id="settings-github-profile"
              value={githubProfile}
              onChange={(e) => setGithubProfile(e.target.value)}
              placeholder="octocat or https://github.com/octocat"
              className="font-mono text-xs"
              maxLength={120}
            />
            <p className="mt-1 text-[12px] text-[#71717A] dark:text-[#A1A1AA]">
              {lang === 'zh'
                ? '填写 GitHub 用户名或主页链接，保存后即可在总览页面查看提交动态、仓库数、Star 与近期项目。'
                : 'Accepts a username or https://github.com/username URL. Shown in Overview with commits, repos, stars, and top projects.'}
            </p>
          </div>
          <div className="sm:col-span-2 lg:col-span-4 flex justify-end">
            <Button type="submit" variant="primary" size="sm">{t.common.saveChanges}</Button>
          </div>
        </form>
      </Surface>

      {/* AI Model Setup (stored encrypted per workspace on the server) */}
      <Surface className="p-5">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-2 border-b border-[#E6E4E0] pb-3 dark:border-[#27272A]">
          <div>
            <div className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-[#C94B26] dark:text-[#F07C56]" />
              <h2 className="font-display text-base font-semibold text-[#18181B] dark:text-[#FAFAFA]">
                {t.settings.aiSetupTitle}
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-[#71717A] dark:text-[#A1A1AA]">
              {t.settings.aiSetupDesc}
            </p>
          </div>
          {aiSettings.configured ? (
            <span className="inline-flex items-center gap-1.5 rounded-md border border-[#BBF7D0] bg-[#F0FDF4] px-2.5 py-1 text-xs font-medium text-[#15803D] dark:border-[#166534] dark:bg-[#052E16]/40 dark:text-[#4ADE80]">
              <CheckCircle2 className="h-3.5 w-3.5" />
              {t.settings.aiStatusConfigured} · <span className="font-mono">{aiSettings.model}</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-md bg-[#F0EEEA] px-2.5 py-1 text-xs font-medium text-[#52525B] dark:bg-[#27272A] dark:text-[#D4D4D8]">
              {aiSettingsLoading ? (lang === 'zh' ? '加载中...' : 'Loading...') : t.settings.aiStatusNotConfigured}
            </span>
          )}
        </div>

        <form onSubmit={handleSaveAiModelSettings} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                {t.settings.aiProvider}
              </label>
              <Select
                aria-label={t.settings.aiProvider}
                className="w-full"
                value={aiProvider}
                onChange={(e) => handleProviderChange(e.target.value as AiProviderId)}
              >
                {AI_PROVIDER_IDS.map((pid) => (
                  <option key={pid} value={pid}>
                    {AI_PROVIDER_PRESETS[pid].label}
                  </option>
                ))}
              </Select>
            </div>

            {aiSuggestedModels.length > 0 && (
              <div>
                <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                  {t.settings.aiModelPreset}
                </label>
                <Select
                  aria-label={t.settings.aiModelPreset}
                  className="w-full font-mono text-xs"
                  value={aiPresetValue}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val !== '__custom__') {
                      setAiModel(val);
                    }
                    setAiFeedback(null);
                  }}
                >
                  {aiSuggestedModels.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                  <option value="__custom__">{t.settings.aiModelCustomOption}</option>
                </Select>
              </div>
            )}

            <div className={aiSuggestedModels.length === 0 ? 'sm:col-span-1 lg:col-span-2' : ''}>
              <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                {t.settings.aiModelId}
              </label>
              <Input
                value={aiModel}
                onChange={(e) => {
                  setAiModel(e.target.value);
                  setAiFeedback(null);
                }}
                placeholder={AI_PROVIDER_PRESETS[aiProvider].defaultModel}
                className="font-mono text-xs"
                maxLength={120}
                required
              />
            </div>
          </div>

          {aiProvider === 'custom' ? (
            <div>
              <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                {t.settings.aiEndpointUrl}
              </label>
              <Input
                type="url"
                value={aiBaseUrl}
                onChange={(e) => {
                  setAiBaseUrl(e.target.value);
                  setAiFeedback(null);
                }}
                placeholder="https://openrouter.ai/api/v1/chat/completions"
                className="font-mono text-xs"
                maxLength={500}
                required
              />
              <p className="mt-1 text-[12px] text-[#71717A] dark:text-[#71717A]">
                {t.settings.aiEndpointHint}
              </p>
            </div>
          ) : (
            <div className="rounded-lg border border-[#E6E4E0] bg-[#FAF9F7] px-3 py-2 text-[12px] text-[#71717A] dark:border-[#27272A] dark:bg-[#121215] dark:text-[#A1A1AA]">
              {t.settings.aiEndpointUrl}:{' '}
              <code className="font-mono text-[#3F3F46] dark:text-[#E4E4E7]">
                {AI_PROVIDER_PRESETS[aiProvider].endpointUrl}
              </code>
            </div>
          )}

          <div>
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                {t.settings.aiApiKey}
              </label>
              {aiSettings.hasApiKey && aiSettings.apiKeyMasked && (
                <span className="font-mono text-[12px] text-[#71717A] dark:text-[#A1A1AA]">
                  {aiSettings.apiKeyMasked}
                </span>
              )}
            </div>
            <div className="relative">
              <Input
                type={showAiApiKey ? 'text' : 'password'}
                autoComplete="off"
                value={aiApiKey}
                onChange={(e) => {
                  setAiApiKey(e.target.value);
                  setAiFeedback(null);
                }}
                placeholder={
                  aiSettings.hasApiKey
                    ? t.settings.aiApiKeyPlaceholderSaved
                    : t.settings.aiApiKeyPlaceholderNew
                }
                className="pr-10 font-mono text-xs"
                maxLength={500}
              />
              <button
                type="button"
                onClick={() => setShowAiApiKey((v) => !v)}
                aria-label={showAiApiKey ? 'Hide API key' : 'Show API key'}
                className="absolute inset-y-0 right-2 flex items-center px-1.5 text-[#71717A] hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5] cursor-pointer"
              >
                {showAiApiKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <p className="mt-1 text-[12px] text-[#71717A] dark:text-[#71717A]">
              {t.settings.aiApiKeyHint}
            </p>
          </div>

          {aiFeedback && (
            <div
              role={aiFeedback.tone === 'error' ? 'alert' : 'status'}
              className={
                aiFeedback.tone === 'error'
                  ? 'rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B] dark:border-[#7F1D1D] dark:bg-[#450A0A]/40 dark:text-[#FCA5A5]'
                  : 'rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-3 py-2 text-xs text-[#15803D] dark:border-[#166534] dark:bg-[#052E16]/40 dark:text-[#4ADE80]'
              }
            >
              {aiFeedback.message}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div>
              {aiSettings.hasApiKey &&
                (confirmClearAi ? (
                  <div className="inline-flex flex-wrap items-center gap-2">
                    <span className="text-xs text-[#B91C1C] dark:text-[#F87171]">
                      {lang === 'zh' ? '确认清除已保存的 API Key 与配置？' : 'Clear saved API key & config?'}
                    </span>
                    <Button
                      type="button"
                      variant="danger"
                      size="sm"
                      disabled={aiSaving || aiTesting}
                      onClick={() => void handleClearAiModelSettings()}
                    >
                      {lang === 'zh' ? '确认清除' : 'Confirm'}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={aiSaving}
                      onClick={() => setConfirmClearAi(false)}
                    >
                      {t.common.cancel}
                    </Button>
                  </div>
                ) : (
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    disabled={aiSaving || aiTesting}
                    onClick={() => setConfirmClearAi(true)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {t.settings.aiClear}
                  </Button>
                ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={aiSaving || aiTesting}
                onClick={() => void handleTestAiModelSettings()}
              >
                {aiTesting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {aiTesting ? t.settings.aiTesting : t.settings.aiTestConnection}
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={aiSaving || aiTesting}>
                {aiSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {aiSaving ? t.settings.aiSaving : t.settings.aiSave}
              </Button>
            </div>
          </div>
        </form>
      </Surface>

      {/* Payment Gateway Cache Snapshot Interval */}
      <Surface className="p-5">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-2 border-b border-[#E6E4E0] pb-3 dark:border-[#27272A]">
          <div>
            <div className="flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-[#C94B26] dark:text-[#F07C56]" />
              <h2 className="font-display text-base font-semibold text-[#18181B] dark:text-[#FAFAFA]">
                {t.payments.cacheSettingsTitle}
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-[#71717A] dark:text-[#A1A1AA]">
              {t.payments.cacheSettingsDesc}
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#52525B] tabular-nums dark:text-[#D4D4D8]">
            <Clock className="h-3.5 w-3.5 text-[#C94B26] dark:text-[#F07C56]" />
            {cacheMinutes === 0
              ? t.payments.manualOnlyLabel
              : `${cacheMinutes}m`}
          </span>
        </div>

        <form onSubmit={handleSavePaymentCache} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                {t.payments.cacheIntervalLabel}
              </label>
              <Select
                aria-label={t.payments.cacheIntervalLabel}
                className="w-full"
                value={cacheCustomMode ? '__custom__' : String(cacheMinutes)}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === '__custom__') {
                    setCacheCustomMode(true);
                  } else {
                    setCacheCustomMode(false);
                    setCacheMinutes(Number(val));
                  }
                }}
              >
                {PAYMENT_CACHE_PRESETS.map((preset) => (
                  <option key={preset.minutes} value={String(preset.minutes)}>
                    {lang === 'zh' ? preset.labelZh : preset.labelEn}
                  </option>
                ))}
                <option value="__custom__">{t.payments.cachePresetCustom}</option>
              </Select>
            </div>

            {cacheCustomMode && (
              <div>
                <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                  {t.payments.cacheCustomMinutesLabel}
                </label>
                <Input
                  type="number"
                  min={MIN_PAYMENT_CACHE_TTL_MINUTES}
                  max={MAX_PAYMENT_CACHE_TTL_MINUTES}
                  step={1}
                  value={cacheMinutes}
                  onChange={(e) => setCacheMinutes(Math.max(0, Math.min(MAX_PAYMENT_CACHE_TTL_MINUTES, Number(e.target.value) || 0)))}
                  className="font-mono text-xs tabular-nums"
                />
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[12px] text-[#71717A] dark:text-[#A1A1AA]">
              {t.payments.cacheCustomMinutesHint}
            </p>
            <Button type="submit" variant="primary" size="sm" disabled={cacheSaving}>
              {cacheSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {t.payments.cacheSaveBtn}
            </Button>
          </div>
        </form>
      </Surface>

      {/* Browser Companion Extension */}
      <Surface className="p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Puzzle className="h-4 w-4 text-[#C94B26] dark:text-[#F07C56]" />
              <h2 className="font-display text-base font-semibold text-[#18181B] dark:text-[#FAFAFA]">
                {lang === 'zh' ? '浏览器扩展（PostRouter Open & Fill）' : 'Browser Extension (PostRouter Open & Fill)'}
              </h2>
              {extVersion && (
                <span className="inline-flex items-center gap-1 rounded border border-[#BBF7D0] bg-[#F0FDF4] px-2 py-0.5 text-[12px] font-medium text-[#15803D] dark:border-[#166534] dark:bg-[#052E16]/40 dark:text-[#4ADE80]">
                  <CheckCircle2 className="h-3 w-3" />
                  {lang === 'zh' ? `已连接 v${extVersion}` : `Connected v${extVersion}`}
                </span>
              )}
            </div>
            <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
              {lang === 'zh'
                ? '下载 Chrome 扩展（MV3），在各平台创作者页面自动预填文案与媒体文件并同步已发布内容。解压后在 chrome://extensions 中开启开发者模式并加载已解压的文件夹。'
                : 'Download the Chrome extension (MV3) to auto-fill drafts and media and sync published posts from creator pages. Unzip, enable Developer mode at chrome://extensions, and click Load unpacked.'}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {isAdmin && (
              <Link
                to="/extension"
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#D8D5CF] bg-white px-3 py-2 text-xs font-medium text-[#3F3F46] transition-colors hover:bg-[#FAF9F7] dark:border-[#3F3F46] dark:bg-[#121215] dark:text-[#E4E4E7] dark:hover:bg-[#27272A]"
              >
                {lang === 'zh' ? '扩展配置' : 'Extension Setup'}
              </Link>
            )}
            <a
              href="/api/extension/download"
              download="postrouter-extension.zip"
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#C94B26] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#B03E1E] dark:bg-[#D95833] dark:hover:bg-[#C94B26]"
            >
              <Download className="h-3.5 w-3.5" />
              {lang === 'zh' ? '下载扩展 (.zip)' : 'Download Extension (.zip)'}
            </a>
          </div>
        </div>
      </Surface>

      {/* Connected Social Accounts */}
      <Surface className="overflow-hidden">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E6E4E0] px-5 py-4 dark:border-[#27272A]">
          <div>
            <h2 className="font-display text-base font-semibold text-[#18181B] dark:text-[#FAFAFA]">
              {t.settings.accountsTitle}
            </h2>
            <p className="mt-0.5 text-xs text-[#71717A] dark:text-[#A1A1AA]">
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
              <tr className="border-b border-[#E6E4E0] bg-[#FAF9F7] text-xs font-medium text-[#71717A] dark:border-[#27272A] dark:bg-[#121215] dark:text-[#A1A1AA]">
                <th className="px-5 py-3">{t.settings.colPlatform}</th>
                <th className="px-4 py-3">{t.settings.colAccount}</th>
                <th className="px-4 py-3">{t.settings.colAuthMode}</th>
                <th className="px-4 py-3">{lang === 'zh' ? '同步页面' : 'Sync Page'}</th>
                <th className="px-4 py-3 text-right">{t.settings.colLastSynced}</th>
                <th className="px-5 py-3 text-right">{lang === 'zh' ? '操作' : 'Actions'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E4E0] dark:divide-[#27272A]">
              {data.accounts.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-xs text-[#71717A] dark:text-[#A1A1AA]">
                    {lang === 'zh' ? '尚未添加社交账号，点击右上角“添加账号”开始。' : 'No accounts added yet. Click "Add Account" above to get started.'}
                  </td>
                </tr>
              ) : (
                data.accounts.map((acc) => (
                  <tr key={acc.id} className="hover:bg-[#FAF9F7] dark:hover:bg-[#27272A]/40">
                    <td className="px-5 py-3 font-medium text-[#18181B] dark:text-[#F4F4F5] whitespace-nowrap">
                      {lang === 'zh' ? PLATFORM_SPECS[acc.platform].nativeName : PLATFORM_SPECS[acc.platform].name}
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-sm text-[#18181B] dark:text-[#E4E4E7]">{acc.displayName}</div>
                      <div className="font-mono text-xs text-[#71717A] dark:text-[#71717A]">{acc.handle}</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-[#52525B] dark:text-[#D4D4D8] whitespace-nowrap">
                      {t.common.extension}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <a
                        href={getPlatformSyncUrl(acc.platform, acc.handle, acc.creatorUrl)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-md border border-[#E6E4E0] bg-[#FAF9F7] px-2 py-1 text-xs font-medium text-[#3F3F46] transition-colors hover:border-[#C94B26] hover:text-[#C94B26] dark:border-[#3F3F46] dark:bg-[#121215] dark:text-[#D4D4D8] dark:hover:border-[#F07C56] dark:hover:text-[#F07C56]"
                      >
                        <span>{lang === 'zh' ? '打开' : 'Open'}</span>
                        <ExternalLink className="h-3 w-3 opacity-70" />
                      </a>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-[#71717A] dark:text-[#A1A1AA] whitespace-nowrap">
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
                          className="rounded-md p-1.5 text-[#52525B] hover:bg-[#F0EEEA] hover:text-[#C94B26] cursor-pointer dark:text-[#A1A1AA] dark:hover:bg-[#27272A] dark:hover:text-[#F07C56]"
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
            ? '支持在同一平台添加多个账号。'
            : 'You can add multiple accounts for the same platform.'
        }
      >
        <form onSubmit={handleSaveAccount} noValidate className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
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

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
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
              <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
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
            <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
              {lang === 'zh' ? '自定义主页链接（可选）' : 'Profile URL (optional)'}
            </label>
            <Input
              value={accProfileUrl}
              onChange={(e) => setAccProfileUrl(e.target.value)}
              placeholder="https://..."
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
              {lang === 'zh' ? '自定义同步/创作者页链接（可选）' : 'Custom Sync / Creator URL (optional)'}
            </label>
            <Input
              value={accCreatorUrl}
              onChange={(e) => setAccCreatorUrl(e.target.value)}
              placeholder={getPlatformSyncUrl(accPlatform, accHandle, null)}
            />
            <p className="mt-1 text-[12px] text-[#71717A] dark:text-[#71717A]">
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

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E6E4E0] pt-3 dark:border-[#27272A]">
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

      {/* Admin-only Auth Access Controls (server-gated via /api/admin/demo-access & /api/admin/signup-access) */}
      {isAdmin && (demoAccess || signupAccess) && (
        <Surface className="divide-y divide-[#E6E4E0] dark:divide-[#27272A]">
          {demoAccess && (
            <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Shield className="h-4 w-4 text-[#C94B26] dark:text-[#F07C56]" />
                  <h2 className="font-display text-base font-semibold text-[#18181B] dark:text-[#FAFAFA]">
                    {t.settings.demoAccessTitle}
                  </h2>
                  <span
                    className={
                      demoAccess.enabled
                        ? 'inline-flex items-center rounded px-2 py-0.5 text-[12px] font-medium bg-[#F0FDF4] text-[#15803D] border border-[#BBF7D0] dark:border-[#166534] dark:bg-[#052E16]/40 dark:text-[#4ADE80]'
                        : 'inline-flex items-center rounded px-2 py-0.5 text-[12px] font-medium bg-[#F0EEEA] text-[#52525B] border border-[#E6E4E0] dark:border-[#3F3F46] dark:bg-[#27272A] dark:text-[#A1A1AA]'
                    }
                  >
                    {demoAccess.enabled ? t.settings.demoAccessEnabled : t.settings.demoAccessDisabled}
                  </span>
                </div>
                <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                  {t.settings.demoAccessDesc}
                </p>
                <div className="flex flex-wrap items-center gap-x-2 text-[12px] text-[#71717A] dark:text-[#71717A]">
                  <span className="font-mono">{demoAccess.demoEmail}</span>
                  {demoAccess.updatedAt && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {t.settings.demoAccessLastUpdated}{' '}
                        {formatDateTimeInTz(demoAccess.updatedAt, data.timezone)}
                        {demoAccess.updatedBy ? ` (${demoAccess.updatedBy})` : ''}
                      </span>
                    </>
                  )}
                </div>
                {demoAccess.enabled && user?.email.toLowerCase() === demoAccess.demoEmail.toLowerCase() && (
                  <p className="text-[12px] text-[#B45309] dark:text-[#FBBF24]">
                    {t.settings.demoAccessSelfWarn}
                  </p>
                )}
              </div>
              <div className="shrink-0">
                {demoAccess.enabled ? (
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    disabled={
                      demoToggling ||
                      user?.email.toLowerCase() === demoAccess.demoEmail.toLowerCase()
                    }
                    onClick={() => void handleToggleDemoAccess(false)}
                  >
                    {demoToggling && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    {t.settings.demoAccessDisableBtn}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    disabled={demoToggling}
                    onClick={() => void handleToggleDemoAccess(true)}
                  >
                    {demoToggling && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    {t.settings.demoAccessEnableBtn}
                  </Button>
                )}
              </div>
            </div>
          )}

          {signupAccess && (
            <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Shield className="h-4 w-4 text-[#C94B26] dark:text-[#F07C56]" />
                  <h2 className="font-display text-base font-semibold text-[#18181B] dark:text-[#FAFAFA]">
                    {t.settings.signupAccessTitle}
                  </h2>
                  <span
                    className={
                      signupAccess.enabled
                        ? 'inline-flex items-center rounded px-2 py-0.5 text-[12px] font-medium bg-[#F0FDF4] text-[#15803D] border border-[#BBF7D0] dark:border-[#166534] dark:bg-[#052E16]/40 dark:text-[#4ADE80]'
                        : 'inline-flex items-center rounded px-2 py-0.5 text-[12px] font-medium bg-[#F0EEEA] text-[#52525B] border border-[#E6E4E0] dark:border-[#3F3F46] dark:bg-[#27272A] dark:text-[#A1A1AA]'
                    }
                  >
                    {signupAccess.enabled
                      ? t.settings.signupAccessEnabled
                      : t.settings.signupAccessDisabled}
                  </span>
                </div>
                <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                  {t.settings.signupAccessDesc}
                </p>
                {signupAccess.updatedAt && (
                  <p className="font-mono text-[12px] tabular-nums text-[#71717A] dark:text-[#71717A]">
                    {t.settings.demoAccessLastUpdated}{' '}
                    {formatDateTimeInTz(signupAccess.updatedAt, data.timezone)}
                    {signupAccess.updatedBy ? ` (${signupAccess.updatedBy})` : ''}
                  </p>
                )}
              </div>
              <div className="shrink-0">
                {signupAccess.enabled ? (
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    disabled={signupToggling}
                    onClick={() => void handleToggleSignupAccess(false)}
                  >
                    {signupToggling && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    {t.settings.signupAccessDisableBtn}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    disabled={signupToggling}
                    onClick={() => void handleToggleSignupAccess(true)}
                  >
                    {signupToggling && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    {t.settings.signupAccessEnableBtn}
                  </Button>
                )}
              </div>
            </div>
          )}
        </Surface>
      )}

      {/* Admin-only Team Roles & Access */}
      {isAdmin && adminUsers.length > 0 && (
        <Surface className="overflow-hidden">
          <div className="border-b border-[#E6E4E0] px-5 py-4 dark:border-[#27272A]">
            <h2 className="font-display text-base font-semibold text-[#18181B] dark:text-[#FAFAFA]">
              {t.settings.usersTitle}
            </h2>
            <p className="mt-0.5 text-xs text-[#71717A] dark:text-[#A1A1AA]">
              {t.settings.usersDesc}
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#E6E4E0] bg-[#FAF9F7] text-xs font-medium text-[#71717A] dark:border-[#27272A] dark:bg-[#121215] dark:text-[#A1A1AA]">
                  <th className="px-5 py-3">{t.settings.colUser}</th>
                  <th className="px-4 py-3">{t.settings.emailLabel}</th>
                  <th className="px-5 py-3 text-right">{t.settings.colRole}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E4E0] dark:divide-[#27272A]">
                {adminUsers.map((entry) => {
                  const isSelf = entry.id === user?.id;
                  return (
                    <tr key={entry.id} className="hover:bg-[#FAF9F7] dark:hover:bg-[#27272A]/40">
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-2.5">
                          <SafeImage
                            src={entry.image || AVATAR_ASSET}
                            fallbackSrc={AVATAR_ASSET}
                            alt={entry.name}
                            className="h-7 w-7 rounded-full border border-[#E6E4E0] shrink-0 dark:border-[#3F3F46]"
                          />
                          <span className="font-medium text-[#18181B] dark:text-[#F4F4F5]">
                            {entry.name}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-[#71717A] dark:text-[#A1A1AA]">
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
            <h2 className="font-display text-base font-semibold text-[#18181B] dark:text-[#FAFAFA]">
              {t.settings.cfTitle}
            </h2>
            <p className="mt-0.5 text-xs text-[#71717A] dark:text-[#A1A1AA]">
              {adminStack.files.map((file, idx) => (
                <span key={file}>
                  {idx > 0 && ' · '}
                  <code>{file}</code>
                </span>
              ))}
            </p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
            <div className="rounded-lg border border-[#E6E4E0] p-3 dark:border-[#27272A]">
              <div className="text-[#71717A] dark:text-[#A1A1AA]">{t.settings.cfDatabase}</div>
              <div className="mt-1 font-semibold text-[#18181B] dark:text-[#F4F4F5]">{adminStack.database.provider}</div>
              <div className="mt-0.5 font-mono text-[12px] text-[#71717A]">
                binding: {adminStack.database.binding} · {adminStack.database.name}
              </div>
            </div>
            <div className="rounded-lg border border-[#E6E4E0] p-3 dark:border-[#27272A]">
              <div className="text-[#71717A] dark:text-[#A1A1AA]">{t.settings.cfMedia}</div>
              <div className="mt-1 font-semibold text-[#18181B] dark:text-[#F4F4F5]">{adminStack.media.provider}</div>
              <div className="mt-0.5 font-mono text-[12px] text-[#71717A]">
                binding: {adminStack.media.binding}
              </div>
            </div>
            <div className="rounded-lg border border-[#E6E4E0] p-3 dark:border-[#27272A]">
              <div className="text-[#71717A] dark:text-[#A1A1AA]">{t.settings.cfKv}</div>
              <div className="mt-1 font-semibold text-[#18181B] dark:text-[#F4F4F5]">{adminStack.kv.provider}</div>
              <div className="mt-0.5 font-mono text-[12px] text-[#71717A]">
                binding: {adminStack.kv.binding}
              </div>
            </div>
            <div className="rounded-lg border border-[#E6E4E0] p-3 dark:border-[#27272A]">
              <div className="text-[#71717A] dark:text-[#A1A1AA]">{t.settings.cfRuntime}</div>
              <div className="mt-1 font-semibold text-[#18181B] dark:text-[#F4F4F5]">{adminStack.runtime.provider}</div>
              <div className="mt-0.5 font-mono text-[12px] text-[#71717A]">{adminStack.runtime.detail}</div>
            </div>
          </div>
        </Surface>
      )}

      {/* Demo Sandbox Reset — rendered exclusively for the shared demo account with confirmation modal */}
      {isDemoUser && (
        <Surface className="p-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <h2 className="font-display text-base font-semibold text-[#18181B] dark:text-[#FAFAFA]">
                {t.settings.demoResetSectionTitle}
              </h2>
              <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                {t.settings.demoResetSectionDesc}
              </p>
            </div>
            <div className="shrink-0">
              <Button
                type="button"
                variant="danger"
                size="sm"
                onClick={() => {
                  setResetConfirmText('');
                  setResetModalOpen(true);
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {t.settings.resetDemo}
              </Button>
            </div>
          </div>
        </Surface>
      )}

      {isDemoUser && (
        <Modal
          open={resetModalOpen}
          onClose={() => {
            setResetModalOpen(false);
            setResetConfirmText('');
          }}
          title={t.settings.demoResetModalTitle}
        >
          <div className="space-y-4">
            <p className="text-sm text-[#52525B] dark:text-[#D4D4D8]">
              {t.settings.demoResetModalDesc}
            </p>
            <div className="rounded-lg border border-[#E6E4E0] bg-[#FAF9F7] p-3 text-xs dark:border-[#27272A] dark:bg-[#121215]">
              <div className="mb-2 font-medium text-[#3F3F46] dark:text-[#E4E4E7]">
                {t.settings.demoResetSummaryLabel}
              </div>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 font-mono tabular-nums text-[#52525B] dark:text-[#A1A1AA]">
                <span>
                  {lang === 'zh' ? '帖子' : 'Posts'}: {data.posts.length}
                </span>
                <span>
                  {lang === 'zh' ? '任务' : 'Tasks'}: {data.tasks.length}
                </span>
                <span>
                  {lang === 'zh' ? '账号' : 'Accounts'}: {data.accounts.length}
                </span>
                <span>
                  {lang === 'zh' ? '订阅源' : 'Feeds'}: {(data.feedSubscriptions ?? []).length}
                </span>
                <span>
                  {lang === 'zh' ? '素材' : 'Materials'}: {(data.materials ?? []).length}
                </span>
              </div>
            </div>
            <div>
              <label
                htmlFor="demo-reset-confirm"
                className="mb-1.5 block text-xs font-medium text-[#3F3F46] dark:text-[#D4D4D8]"
              >
                {t.settings.demoResetTypePrompt}
              </label>
              <Input
                id="demo-reset-confirm"
                value={resetConfirmText}
                onChange={(e) => setResetConfirmText(e.target.value)}
                placeholder="RESET"
                autoComplete="off"
                className="font-mono"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <Button type="button" variant="secondary" size="sm" onClick={handleExportBackup}>
                <Download className="h-3.5 w-3.5" />
                {t.settings.demoResetBackupFirst}
              </Button>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setResetModalOpen(false);
                    setResetConfirmText('');
                  }}
                >
                  {t.common.cancel}
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  disabled={resetConfirmText.trim() !== 'RESET'}
                  onClick={() => {
                    resetWorkspace();
                    setResetModalOpen(false);
                    setResetConfirmText('');
                  }}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  {t.settings.demoResetConfirmBtn}
                </Button>
              </div>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
