export type ShareResult = 'shared' | 'copied' | 'cancelled' | 'failed';

async function copy(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall through */ }
  try { // legacy path for unfocused or non-secure contexts
    const t = document.createElement('textarea');
    t.value = text; t.setAttribute('readonly', ''); t.style.cssText = 'position:fixed;opacity:0;top:0';
    document.body.appendChild(t); t.select();
    const ok = document.execCommand('copy');
    t.remove();
    return ok;
  } catch { return false; }
}

/** Native share sheet when available (mobile PWA), else copy the link. */
export async function shareArticle(a: { title: string; url: string }): Promise<ShareResult> {
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try { await navigator.share({ title: a.title, text: a.title, url: a.url }); return 'shared'; }
    catch (e) { if ((e as { name?: string })?.name === 'AbortError') return 'cancelled'; }
  }
  return (await copy(a.url)) ? 'copied' : 'failed';
}
