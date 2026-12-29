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

      <div className="flex items-center gap-0.5 rounded-lg bg-[#E6E4E0]/70 p-0.5 w-fit dark:bg-[#27272A]">
        {(['all', 'global', 'china'] as const).map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => setRegion(r)}
            className={cn(
              'rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors',
              region === r
                ? 'bg-white text-[#18181B] shadow-xs dark:bg-[#121215] dark:text-[#FAFAFA]'
                : 'text-[#52525B] hover:text-[#18181B] dark:text-[#A1A1AA]'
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
              <tr className="border-b border-[#E6E4E0] bg-[#FAF9F7] text-xs font-medium text-[#71717A] dark:border-[#27272A] dark:bg-[#121215] dark:text-[#A1A1AA]">
                <th className="px-4 py-3">{t.platforms.colPlatform}</th>
                <th className="px-4 py-3">{t.platforms.colLimits}</th>
                <th className="px-4 py-3">{t.platforms.colTier2}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E4E0] dark:divide-[#27272A]">
              {platforms.map((key) => {
                const spec = PLATFORM_SPECS[key];
                return (
                  <tr key={key} className="hover:bg-[#FAF9F7] align-top dark:hover:bg-[#27272A]/40">
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="font-medium text-[#18181B] dark:text-[#F4F4F5]">
                        {lang === 'zh' ? spec.nativeName : spec.name}
                      </div>
                      <div className="text-xs text-[#71717A] dark:text-[#71717A]">
                        {t.common[spec.region]} · {lang === 'zh' ? spec.name : spec.nativeName}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs tabular-nums text-[#52525B] dark:text-[#D4D4D8] whitespace-nowrap">
                      {spec.titleLimit ? `${t.platforms.titleMax} ${spec.titleLimit}` : t.platforms.noTitle}
                      <div className="text-[#71717A] dark:text-[#71717A]">
                        {t.platforms.body} {spec.bodyLimit.toLocaleString()}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-[#52525B] dark:text-[#D4D4D8]">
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
