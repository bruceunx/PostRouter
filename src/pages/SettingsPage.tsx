import { useState } from 'react';
import { Download, RotateCcw } from 'lucide-react';
import {
  type AccountAuthMode,
  PLATFORM_SPECS,
} from '@/src/lib/schemas';
import { useI18n } from '@/src/lib/i18n';
import { useWorkspace } from '@/src/lib/workspaceStore';
import { downloadTextFile, formatDateTimeInTz } from '@/src/lib/utils';
import { Button, Input, PageHeader, Select, Surface } from '@/src/components/ui';

export function SettingsPage() {
  const { lang, toggleLang, t } = useI18n();
  const {
    data,
    theme,
    toggleTheme,
    updateWorkspaceSettings,
    updateAccount,
    resetWorkspace,
    notify,
  } = useWorkspace();

  const [wsName, setWsName] = useState(data.workspaceName);
  const [ownerName, setOwnerName] = useState(data.ownerName);
  const [ownerRole, setOwnerRole] = useState(data.ownerRole);
  const [timezone, setTimezone] = useState(data.timezone);

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    updateWorkspaceSettings({
      workspaceName: wsName.trim() || 'Northstar Studio',
      ownerName: ownerName.trim() || 'Lin Chen',
      ownerRole: ownerRole.trim() || 'Marketing Manager',
      timezone,
    });
  };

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
            <Button variant="danger" size="sm" onClick={resetWorkspace}>
              <RotateCcw className="h-3.5 w-3.5" />
              {t.settings.resetDemo}
            </Button>
          </>
        }
      />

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
        <form onSubmit={handleSaveProfile} className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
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

      {/* Connected Social Accounts */}
      <Surface className="overflow-hidden">
        <div className="border-b border-[#E4E7EC] px-5 py-4 dark:border-[#1E293B]">
          <h2 className="font-display text-base font-semibold text-[#101828] dark:text-[#F8FAFC]">
            {t.settings.accountsTitle}
          </h2>
          <p className="mt-0.5 text-xs text-[#667085] dark:text-[#94A3B8]">
            {t.settings.accountsDesc}
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[#E4E7EC] bg-[#F9FAFB] text-xs font-medium text-[#667085] dark:border-[#1E293B] dark:bg-[#0F172A] dark:text-[#94A3B8]">
                <th className="px-5 py-3">{t.settings.colPlatform}</th>
                <th className="px-4 py-3">{t.settings.colAccount}</th>
                <th className="px-4 py-3">{t.settings.colType}</th>
                <th className="px-4 py-3">{t.settings.colAuthMode}</th>
                <th className="px-5 py-3 text-right">{t.settings.colLastSynced}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E7EC] dark:divide-[#1E293B]">
              {data.accounts.map((acc) => (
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
                  <td className="px-5 py-3 text-right font-mono text-xs tabular-nums text-[#667085] dark:text-[#94A3B8] whitespace-nowrap">
                    {acc.lastSyncedAt
                      ? formatDateTimeInTz(acc.lastSyncedAt, data.timezone)
                      : t.common.never}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Surface>

      {/* Cloudflare Infrastructure */}
      <Surface className="p-5">
        <div className="mb-3">
          <h2 className="font-display text-base font-semibold text-[#101828] dark:text-[#F8FAFC]">
            {t.settings.cfTitle}
          </h2>
          <p className="mt-0.5 text-xs text-[#667085] dark:text-[#94A3B8]">
            <code>wrangler.jsonc</code> · <code>db/schema.sql</code> · <code>worker/index.ts</code>
          </p>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
          <div className="rounded-lg border border-[#E4E7EC] p-3 dark:border-[#1E293B]">
            <div className="text-[#667085] dark:text-[#94A3B8]">{t.settings.cfDatabase}</div>
            <div className="mt-1 font-semibold text-[#101828] dark:text-[#F1F5F9]">Cloudflare D1</div>
            <div className="mt-0.5 font-mono text-[11px] text-[#667085]">binding: DB · postrouter-db</div>
          </div>
          <div className="rounded-lg border border-[#E4E7EC] p-3 dark:border-[#1E293B]">
            <div className="text-[#667085] dark:text-[#94A3B8]">{t.settings.cfMedia}</div>
            <div className="mt-1 font-semibold text-[#101828] dark:text-[#F1F5F9]">Cloudflare R2</div>
            <div className="mt-0.5 font-mono text-[11px] text-[#667085]">binding: MEDIA_BUCKET</div>
          </div>
          <div className="rounded-lg border border-[#E4E7EC] p-3 dark:border-[#1E293B]">
            <div className="text-[#667085] dark:text-[#94A3B8]">{t.settings.cfKv}</div>
            <div className="mt-1 font-semibold text-[#101828] dark:text-[#F1F5F9]">Cloudflare KV</div>
            <div className="mt-0.5 font-mono text-[11px] text-[#667085]">binding: SELECTORS_KV</div>
          </div>
          <div className="rounded-lg border border-[#E4E7EC] p-3 dark:border-[#1E293B]">
            <div className="text-[#667085] dark:text-[#94A3B8]">{t.settings.cfRuntime}</div>
            <div className="mt-1 font-semibold text-[#101828] dark:text-[#F1F5F9]">Workers + Cron</div>
            <div className="mt-0.5 font-mono text-[11px] text-[#667085]">Bun build · hourly/daily</div>
          </div>
        </div>
      </Surface>
    </div>
  );
}
