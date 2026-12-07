import { useEffect } from 'react';

const SITE = 'https://digital.slepvalparaiso.gob.cl';
const SUFFIX = 'SLEP Digital · SLEP Valparaíso';

function setLink(rel: string, href: string | null) {
  let el = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
  if (!href) { el?.remove(); return; }
  if (!el) { el = document.createElement('link'); el.rel = rel; document.head.appendChild(el); }
  el.href = href;
}
function setMeta(name: string, content: string | null) {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
  if (!content) { el?.remove(); return; }
  if (!el) { el = document.createElement('meta'); el.name = name; document.head.appendChild(el); }
  el.content = content;
}

/**
 * Título, URL canónica y descripción de las páginas públicas (las únicas que indexan los buscadores; ver public/robots.txt).
 * `path: null` marca la página como no indexable (por ejemplo, el resultado de verificar un documento).
 */
export function usePageMeta(title: string, path: string | null, description?: string) {
  useEffect(() => {
    const prev = document.title;
    const prevDescription = document.head.querySelector<HTMLMetaElement>('meta[name="description"]')?.content ?? null;
    document.title = `${title} · ${SUFFIX}`;
    setLink('canonical', path ? `${SITE}${path}` : null);
    setMeta('robots', path ? null : 'noindex');
    if (description) setMeta('description', description);
    return () => {
      document.title = prev;
      setLink('canonical', null);
      setMeta('robots', null);
      if (description) setMeta('description', prevDescription);
    };
  }, [title, path, description]);
}
