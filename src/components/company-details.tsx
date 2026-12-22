import { A } from '@/components/ui/A';
import { siteConfig } from '@/lib/site-config';
import type { Messages } from '@/lib/messages';
import type { Locale } from '@/i18n/routing';

/** Registered address, workshops location, map link and company register numbers. */
export function CompanyDetails({ t, lang, tone = 'dark' }: { t: Pick<Messages, 'company'>; lang: Locale; tone?: 'dark' | 'light' }) {
  const light = tone === 'light';
  const dt = { fontSize: 13, color: light ? '#CFC8BD' : '#625C54' };
  const dd = { margin: '2px 0 0', color: light ? '#FAF9F6' : '#252525' };
  const c = t.company;
  return (
    <dl data-testid="company-details" style={{ margin: 0, display: 'flex', flexDirection: 'column', gap: 12, fontSize: 14 }}>
      <div><dt style={dt}>{c.hq}</dt><dd style={dd}>{siteConfig.addresses.hq[lang]}</dd>
        <dd style={dd}><A href={siteConfig.mapUrl} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-flex', alignItems: 'center', minHeight: 32, color: light ? '#E9E4DC' : '#584838', fontWeight: 600 }}>{c.map}</A></dd></div>
      <div><dt style={dt}>{c.factory}</dt><dd style={dd}>{siteConfig.addresses.workshops[lang]}</dd></div>
      <div><dt style={dt}>{c.commercial}</dt><dd style={dd}><bdi dir="ltr">{siteConfig.registration.commercial}</bdi></dd></div>
      <div><dt style={dt}>{c.exporters}</dt><dd style={dd}><bdi dir="ltr">{siteConfig.registration.exporters}</bdi></dd></div>
    </dl>
  );
}
