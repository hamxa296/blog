const NETWORK_CODES = new Set(['unavailable', 'deadline-exceeded', 'auth/network-request-failed']);

function errorCode(error: unknown): string {
  if (typeof error !== 'object' || error === null) return '';
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : '';
}

export function isPermissionError(error: unknown): boolean {
  return errorCode(error) === 'permission-denied';
}

/** Turns a Firebase or network error into a message a reader can act on. */
export function friendlyError(
  error: unknown,
  fallback = 'Something went wrong. Please try again.',
): string {
  const code = errorCode(error);
  if (code === 'permission-denied') {
    return "You don't have permission to do that. If this looks wrong, refresh the page and sign in again.";
  }
  if (code === 'unauthenticated') return 'Please sign in and try again.';
  if (code === 'resource-exhausted') return 'The site is very busy right now. Please try again later.';
  if (NETWORK_CODES.has(code)) return "We couldn't reach the server. Check your connection and try again.";
  if (code) return fallback;
  return error instanceof Error && error.message ? error.message : fallback;
}
