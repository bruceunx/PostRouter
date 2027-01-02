import { Link } from '@tanstack/react-router';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { BrandMark } from '@/src/components/BrandMark';

export function PrivacyPage() {
  return (
    <div className="min-h-screen bg-[#F4F3F1] px-4 py-8 text-[#18181B] sm:py-12 dark:bg-[#0B0B0D] dark:text-[#F4F4F5]">
      <div className="mx-auto max-w-3xl">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <Link to="/" className="inline-flex items-center gap-2.5 text-[#18181B] dark:text-[#FAFAFA]">
            <BrandMark className="h-7 w-7" />
            <span className="font-display text-lg font-bold tracking-tight">PostRouter</span>
          </Link>
          <Link
            to="/login"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E4E0] bg-white px-3 py-1.5 text-xs font-medium text-[#52525B] transition-colors hover:border-[#D8D5CF] hover:text-[#18181B] dark:border-[#27272A] dark:bg-[#121215] dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to PostRouter
          </Link>
        </div>

        <article className="rounded-2xl border border-[#E6E4E0] bg-white p-6 shadow-xs sm:p-9 dark:border-[#27272A] dark:bg-[#121215]">
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#18181B] sm:text-3xl dark:text-[#FAFAFA]">
            Privacy Policy — PostRouter Open &amp; Fill
          </h1>
          <p className="mt-1.5 text-xs text-[#71717A] dark:text-[#A1A1AA]">
            Effective date: January 1, 2027 · Applies to the PostRouter Open &amp; Fill Chrome extension (Manifest V3)
          </p>

          <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-4 text-sm text-[#166534] dark:border-[#166534] dark:bg-[#052E16]/40 dark:text-[#4ADE80]">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
            <p className="leading-relaxed">
              <strong>Summary:</strong> PostRouter Open &amp; Fill is a draft-only browser companion. It stores zero
              cookies or passwords, never auto-publishes, runs zero remote executable code, and only accesses page
              content when you explicitly trigger a handoff, clip, or sync action.
            </p>
          </div>

          <div className="mt-7 space-y-7 text-sm leading-relaxed text-[#52525B] dark:text-[#D4D4D8]">
            <section>
              <h2 className="font-display text-base font-semibold text-[#18181B] dark:text-[#FAFAFA]">
                1. Information the Extension Processes
              </h2>
              <p className="mt-2">
                Depending on the features you choose to use, PostRouter Open &amp; Fill processes only the minimum data
                needed for its single purpose:
              </p>
              <ul className="mt-2 list-disc space-y-1.5 pl-5">
                <li>
                  <strong className="text-[#18181B] dark:text-[#FAFAFA]">Draft handoff data:</strong> Exchanges a
                  single-use, 5-minute handoff token (<code className="rounded bg-[#F4F3F1] px-1 py-0.5 font-mono text-xs text-[#18181B] dark:bg-[#1E1E22] dark:text-[#F4F4F5]">pr_ho_...</code>) for your draft text, hashtags, and a 2-minute scoped media download token (<code className="rounded bg-[#F4F3F1] px-1 py-0.5 font-mono text-xs text-[#18181B] dark:bg-[#1E1E22] dark:text-[#F4F4F5]">pr_mt_...</code>) to attach your real image/video files inside the target composer tab. It always stops before clicking Publish.
                </li>
                <li>
                  <strong className="text-[#18181B] dark:text-[#FAFAFA]">Website content (user-triggered):</strong> Reads the active page&apos;s visible title, text, excerpt, metadata, or visible published post details only when you click <em>Save Page as Material</em>, use the <em>Save to PostRouter Materials</em> context menu, or trigger read-only <em>Sync Current Page</em>.
                </li>
                <li>
                  <strong className="text-[#18181B] dark:text-[#FAFAFA]">Scoped URLs:</strong> Reads URLs of pages you explicitly clip or sync, and—only after you manually click Publish on a tab opened via <em>Open &amp; Fill</em>—captures the resulting published post permalink to log in your PostRouter workspace. It does <strong>not</strong> track general browsing history.
                </li>
                <li>
                  <strong className="text-[#18181B] dark:text-[#FAFAFA]">Public account identifiers:</strong> During read-only account sync, open-tab scanning, or post-publish attribution, reads the public handle, display name, and profile URL of your own logged-in creator profile.
                </li>
                <li>
                  <strong className="text-[#18181B] dark:text-[#FAFAFA]">Local extension storage:</strong> Stores your configured PostRouter server URL (<code className="rounded bg-[#F4F3F1] px-1 py-0.5 font-mono text-xs text-[#18181B] dark:bg-[#1E1E22] dark:text-[#F4F4F5]">postrouterOrigin</code>), temporary queues of clipped materials (up to 14 days) and sync batches (up to 7 days), and short-lived session state (up to 30 minutes) inside Chrome&apos;s local and session storage.
                </li>
              </ul>
            </section>

            <section className="border-t border-[#E6E4E0] pt-6 dark:border-[#27272A]">
              <h2 className="font-display text-base font-semibold text-[#18181B] dark:text-[#FAFAFA]">
                2. Information We Do Not Collect
              </h2>
              <ul className="mt-2 list-disc space-y-1.5 pl-5">
                <li>No browser cookies, passwords, or persistent social platform login sessions.</li>
                <li>No keystrokes, mouse movements, scroll behavior, or background browsing activity.</li>
                <li>No health, financial/payment, personal communication, or geolocation data.</li>
                <li>No background scraping or remote executable JavaScript — all extension scripts are bundled locally.</li>
              </ul>
            </section>

            <section className="border-t border-[#E6E4E0] pt-6 dark:border-[#27272A]">
              <h2 className="font-display text-base font-semibold text-[#18181B] dark:text-[#FAFAFA]">
                3. How Data Is Used &amp; Where It Is Sent
              </h2>
              <p className="mt-2">
                Data processed by the extension is sent <strong>only</strong> to the PostRouter server URL you configure
                (<code className="rounded bg-[#F4F3F1] px-1 py-0.5 font-mono text-xs text-[#18181B] dark:bg-[#1E1E22] dark:text-[#F4F4F5]">https://postrouter.simplecoder.dev</code> by default) over HTTPS (or localhost during local development) so you can manage drafts, materials, accounts, and published post history in your own workspace.
              </p>
              <p className="mt-2">
                Supported platforms: X (Twitter), LinkedIn, Facebook, Instagram, TikTok, Reddit, Xiaohongshu, Douyin, Bilibili, and WeChat MP.
              </p>
            </section>

            <section className="border-t border-[#E6E4E0] pt-6 dark:border-[#27272A]">
              <h2 className="font-display text-base font-semibold text-[#18181B] dark:text-[#FAFAFA]">
                4. Chrome Web Store Limited Use &amp; Data Sharing
              </h2>
              <ul className="mt-2 list-disc space-y-1.5 pl-5">
                <li>We do <strong>not</strong> sell, rent, or transfer user data to third parties, advertisers, or data brokers.</li>
                <li>We do <strong>not</strong> use or transfer user data for purposes unrelated to PostRouter Open &amp; Fill&apos;s single purpose.</li>
                <li>We do <strong>not</strong> use or transfer user data to determine creditworthiness or for lending purposes.</li>
              </ul>
            </section>

            <section className="border-t border-[#E6E4E0] pt-6 dark:border-[#27272A]">
              <h2 className="font-display text-base font-semibold text-[#18181B] dark:text-[#FAFAFA]">
                5. Data Retention &amp; Deletion
              </h2>
              <p className="mt-2">
                Queued materials expire after 14 days (or once imported), sync batches expire after 7 days (or once imported), and session records clear after 30 minutes or browser restart. Uninstalling the extension removes all local extension storage immediately. You can edit or delete workspace items inside PostRouter at any time.
              </p>
            </section>

            <section className="border-t border-[#E6E4E0] pt-6 dark:border-[#27272A]">
              <h2 className="font-display text-base font-semibold text-[#18181B] dark:text-[#FAFAFA]">
                6. Contact
              </h2>
              <p className="mt-2">
                Questions or deletion requests? Contact{' '}
                <a
                  href="mailto:bruceunx@gmail.com"
                  className="font-medium text-[#C94B26] underline-offset-2 hover:underline dark:text-[#D95833]"
                >
                  bruceunx@gmail.com
                </a>
                .
              </p>
            </section>
          </div>
        </article>

        <p className="mt-5 text-center text-xs text-[#71717A] dark:text-[#A1A1AA]">
          PostRouter Open &amp; Fill · Draft-only social composer helper · Never auto-publishes
        </p>
      </div>
    </div>
  );
}
