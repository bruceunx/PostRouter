// Detect stale lazy-loaded route chunks after a redeploy and reload safely once.

const CHUNK_RELOAD_KEY = 'postrouter_chunk_reload_at';
const RELOAD_COOLDOWN_MS = 30_000;

export function isStaleChunkError(error: unknown): boolean {
  const message =
    error instanceof Error
      ? `${error.name} ${error.message}`
      : typeof error === 'string'
        ? error
        : '';
  if (!message) return false;
  return /failed to fetch dynamically imported module|importing a module script failed|error loading dynamically imported module|loading chunk [\w-]+ failed|chunkloaderror/i.test(
    message
  );
}

export function attemptStaleChunkReload(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const lastRaw = window.sessionStorage.getItem(CHUNK_RELOAD_KEY);
    const lastMs = lastRaw ? Number(lastRaw) : 0;
    const now = Date.now();
    if (Number.isFinite(lastMs) && lastMs > 0 && now - lastMs < RELOAD_COOLDOWN_MS) {
      return false;
    }
    window.sessionStorage.setItem(CHUNK_RELOAD_KEY, String(now));
  } catch {
    // If sessionStorage is blocked, avoid looping automatically.
    return false;
  }
  window.location.reload();
  return true;
}
