/** Resolve local files beside the app, including GitHub Pages subdirectories. */
export function assetUrl(path: string): string {
  if (!path.startsWith('/') || path.startsWith('//')) return path;
  const page = typeof document !== 'undefined' ? document.baseURI
    : typeof location !== 'undefined' ? location.href : null;
  if (!page) return path;
  const pageUrl = new URL(page);
  if (!['https:', 'http:'].includes(pageUrl.protocol)) return path;
  const base = new URL('.', pageUrl);
  if (base.pathname !== '/' && path.startsWith(base.pathname)) return path;
  return base.pathname + path.slice(1);
}
