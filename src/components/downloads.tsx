import { A } from '@/components/ui/A';
import files from '@/data/downloads.json';
import type { Messages } from '@/lib/messages';
import type { Locale } from '@/i18n/routing';

export interface DownloadFile { file: string; label: Record<Locale, string> }

/**
 * Approved documents (catalogue, company profile). Renders nothing until an entry exists in data/downloads.json;
 * every entry must point at a real file under public/ (enforced by tests), so there is never a broken button.
 */
export function Downloads({ t, lang, tone = 'dark' }: { t: Pick<Messages, 'downloads'>; lang: Locale; tone?: 'dark' | 'light' }) {
  const list = files as DownloadFile[];
  if (!list.length) return null;
  return (
    <div data-testid="downloads" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <span style={{ fontSize: 13, color: tone === 'light' ? '#CFC8BD' : '#625C54' }}>{t.downloads.title}</span>
      {list.map((d) => <A key={d.file} href={d.file} download style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, fontWeight: 600, color: tone === 'light' ? '#E9E4DC' : '#584838' }}>{d.label[lang]}</A>)}
    </div>
  );
}
