import { useNavigate } from '@tanstack/react-router';
import { ArrowRight } from 'lucide-react';
import { Button, Surface } from '@/src/components/ui';

export function LoginPage() {
  const navigate = useNavigate();

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F7F8FA] px-4 py-12 text-[#101828] dark:bg-[#0B0F17] dark:text-[#F1F5F9]">
      <Surface className="w-full max-w-sm p-6 sm:p-7">
        <div className="mb-6">
          <div className="font-display text-xl font-bold tracking-tight text-[#101828] dark:text-[#F8FAFC]">
            PostRouter
          </div>
          <p className="mt-1.5 text-sm text-[#475467] dark:text-[#94A3B8]">
            Sign in to manage cross-border content variants, calendars, and work tasks.
          </p>
        </div>

        <div className="rounded-lg border border-[#E4E7EC] bg-[#F9FAFB] p-3.5 text-xs leading-relaxed text-[#475467] dark:border-[#1E293B] dark:bg-[#0F172A] dark:text-[#94A3B8]">
          Authentication is not connected yet. Continue below to open the workspace dashboard.
        </div>

        <Button
          variant="primary"
          className="mt-5 w-full"
          onClick={() => navigate({ to: '/dashboard' })}
        >
          Continue to Dashboard
          <ArrowRight className="h-4 w-4" />
        </Button>
      </Surface>
    </div>
  );
}
