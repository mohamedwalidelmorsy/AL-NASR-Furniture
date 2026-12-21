import { setRequestLocale } from 'next-intl/server';
import type { Metadata } from 'next';
import { Home } from '@/components/pages/Home';
import { JsonLd } from '@/components/json-ld';
import { getPageCtx } from '@/lib/page-ctx';
import { organizationJsonLd, pageMetadata, websiteJsonLd } from '@/lib/seo';
import { seoCopy } from '@/lib/seo-copy';
import type { Locale } from '@/i18n/routing';

type Props = { params: Promise<{ locale: Locale }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const s = seoCopy[locale].home;
  return pageMetadata({ locale, title: s.title, description: s.description, brandFirst: true });
}

export default async function HomePage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <>
      <JsonLd data={organizationJsonLd()} />
      <JsonLd data={websiteJsonLd()} />
      <Home ctx={getPageCtx(locale)} />
    </>
  );
}
