'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useLocale } from 'next-intl';
import { A } from '@/components/ui/A';
import { LOCALE_META, locales, type Locale } from '@/i18n/routing';
import { switchLocalePath } from '@/lib/links';
import { track } from '@/features/analytics/track';

/** Header language selector (globe + current code). Lists every published language in its own name; keeps the page. */
export function LangMenu({ label }: { label: string }) {
  const lang = useLocale() as Locale;
  const pathname = usePathname();
  // Open only for the page it was opened on, so navigating closes it without an effect.
  const [state, setState] = useState<{ open: boolean; path: string }>({ open: false, path: pathname });
  const open = state.open && state.path === pathname;
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = () => setState({ open: false, path: pathname });
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); button.current?.focus(); } };
    const onDown = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) close(); };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onDown);
    return () => { document.removeEventListener('keydown', onKey, true); document.removeEventListener('pointerdown', onDown); };
  }, [open, pathname]);

  return (
    <div ref={root} style={{ position: 'relative' }}>
      <button ref={button} type="button" data-testid="lang-menu" aria-expanded={open} aria-controls="lang-list" aria-label={`${LOCALE_META[lang].short} — ${label}`}
        onClick={() => setState({ open: !open, path: pathname })}
        style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5, minWidth: 44, height: 44, padding: '0 8px', borderRadius: 6, border: '1px solid #D8D2C9', background: 'transparent', color: '#584838', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9S14.5 18.4 12 21c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3Z" /></svg>
        <span data-keep-ls="">{LOCALE_META[lang].short}</span>
        <span aria-hidden="true" style={{ fontSize: 10 }}>▾</span>
      </button>
      <ul id="lang-list" hidden={!open} style={{ position: 'absolute', top: 'calc(100% + 6px)', insetInlineEnd: 0, zIndex: 60, minWidth: 160, margin: 0, padding: 4, listStyle: 'none', background: '#fff', border: '1px solid #D8D2C9', borderRadius: 8, boxShadow: '0 8px 24px rgba(37,37,37,.12)' }}>
        {locales.map((l) => {
          const current = l === lang;
          return (
            <li key={l}>
              <A href={switchLocalePath(pathname, l)} hrefLang={l} lang={l} dir={LOCALE_META[l].dir} aria-current={current ? 'true' : undefined}
                aria-label={current ? undefined : LOCALE_META[l].switchLabel} data-testid={current ? undefined : 'lang-switch'}
                onClick={() => { setState({ open: false, path: pathname }); if (!current) track('language_change', { from_locale: lang, to_locale: l, page_path: pathname }, pathname); }}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 44, padding: '0 12px', borderRadius: 6, textDecoration: 'none', color: '#252525', fontSize: 15, fontWeight: current ? 700 : 500, background: current ? '#F3EFE8' : 'transparent' }}>
                <span>{LOCALE_META[l].nativeName}</span>
                {current ? <span aria-hidden="true">✓</span> : null}
              </A>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
