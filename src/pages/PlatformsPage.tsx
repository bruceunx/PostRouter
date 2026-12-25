import { useState } from 'react';
import { CHINA_PLATFORMS, GLOBAL_PLATFORMS, PLATFORM_SPECS } from '@/src/lib/schemas';
import { useI18n } from '@/src/lib/i18n';
import { cn } from '@/src/lib/utils';
import { PageHeader, Surface } from '@/src/components/ui';

export function PlatformsPage() {
  const { lang, t } = useI18n();
  const [region, setRegion] = useState<'all' | 'global' | 'china'>('all');
  const platforms =
    region === 'global'
      ? GLOBAL_PLATFORMS
      : region === 'china'
        ? CHINA_PLATFORMS
        : [...GLOBAL_PLATFORMS, ...CHINA_PLATFORMS];

  return (
    <div className="space-y-6">
      <PageHeader
        title={t.platforms.title}
        description={t.platforms.desc}
      />

      <div className="flex items-center gap-0.5 rounded-lg bg-[#E4E7EC]/70 p-0.5 w-fit dark:bg-[#1E293B]">
        {(['all', 'global', 'china'] as const).map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => setRegion(r)}
            className={cn(
              'rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors',
              region === r
                ? 'bg-white text-[#101828] shadow-xs dark:bg-[#0F172A] dark:text-[#F8FAFC]'
                : 'text-[#475467] hover:text-[#101828] dark:text-[#94A3B8]'
            )}
          >
            {r === 'all' ? t.platforms.allNine : t.common[r]}
          </button>
        ))}
      </div>

      <Surface className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[#E4E7EC] bg-[#F9FAFB] text-xs font-medium text-[#667085] dark:border-[#1E293B] dark:bg-[#0F172A] dark:text-[#94A3B8]">
                <th className="px-4 py-3">{t.platforms.colPlatform}</th>
                <th className="px-4 py-3">{t.platforms.colLimits}</th>
                <th className="px-4 py-3">{t.platforms.colTier2}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E7EC] dark:divide-[#1E293B]">
              {platforms.map((key) => {
                const spec = PLATFORM_SPECS[key];
                return (
                  <tr key={key} className="hover:bg-[#F9FAFB] align-top dark:hover:bg-[#1E293B]/40">
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="font-medium text-[#101828] dark:text-[#F1F5F9]">
                        {lang === 'zh' ? spec.nativeName : spec.name}
                      </div>
                      <div className="text-xs text-[#667085] dark:text-[#64748B]">
                        {t.common[spec.region]} · {lang === 'zh' ? spec.name : spec.nativeName}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs tabular-nums text-[#475467] dark:text-[#CBD5E1] whitespace-nowrap">
                      {spec.titleLimit ? `${t.platforms.titleMax} ${spec.titleLimit}` : t.platforms.noTitle}
                      <div className="text-[#667085] dark:text-[#64748B]">
                        {t.platforms.body} {spec.bodyLimit.toLocaleString()}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-[#475467] dark:text-[#CBD5E1]">
                      {spec.extensionFillNote}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Surface>
    </div>
  );
}
