/**
 * Where to continue after signing in. The value comes from the address bar, so anything
 * that is not a path inside this app falls back to the start page.
 */
export function safeReturnUrl(url: string | null | undefined): string {
  if (!url || !/^\/(?![/\\])/.test(url) || /[\\\u0000-\u001f]/.test(url)) return '/';
  if (/^\/anmelden(?:[?#/;]|$)/.test(url)) return '/';
  return url;
}
