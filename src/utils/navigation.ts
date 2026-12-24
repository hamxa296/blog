/**
 * Where to go after signing in, from the `next` part of the address.
 * Only paths on this site are accepted, so a crafted link can't send people elsewhere.
 */
export function safeNextPath(next: string | null, fallback = '/'): string {
  if (!next || !/^\/(?![/\\])/.test(next)) return fallback;
  return next;
}
