export {
  parseExternalVideoUrl,
  type ExternalVideoProvider,
  type ParsedExternalVideo,
} from '@/shared/serverCommon';

export function formatVideoDuration(durationSec?: number | null): string | null {
  if (!durationSec || !Number.isFinite(durationSec) || durationSec <= 0) return null;
  const total = Math.round(durationSec);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}
