/**
 * Centralized auth check hook point for TanStack Router `beforeLoad` guards.
 * Currently returns `true` so `/` redirects straight to `/dashboard` during preview.
 * Replace this body with your real session check (e.g., cookie/JWT/Worker `/api/auth/me`)
 * to route unauthenticated visitors to `/login`.
 */
export function isAuthenticated(): boolean {
  return true;
}
