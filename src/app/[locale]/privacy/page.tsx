import { setRequestLocale } from 'next-intl/server';
import type { Metadata } from 'next';
import { Privacy } from '@/components/pages/Privacy';
import { PageHeader } from '@/components/layout/PageHeader';
import { allMessages } from '@/lib/messages';
import { getPageCtx } from '@/lib/page-ctx';
import { JsonLd } from '@/components/json-ld';
import { breadcrumbJsonLd, pageMetadata } from '@/lib/seo';
import type { Locale } from '@/i18n/routing';

type Props = { params: Promise<{ locale: Locale }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = allMessages[locale];
  // Stays out of search results until the business approves the wording.
  return pageMetadata({ locale, path: 'privacy', title: t.meta.privacy, description: t.privacy.intro, noindex: true });
}

export default async function PrivacyPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const ctx = getPageCtx(locale);
  const { t, links } = ctx;
  return (
    <>
      <JsonLd data={breadcrumbJsonLd([{ label: t.crumbs.home, href: links.home }, { label: t.privacy.title }], links.privacy)} />
      <PageHeader t={t} crumbs={[{ label: t.crumbs.home, href: links.home }, { label: t.privacy.title }]} pageHead={{ title: t.privacy.title }} />
      <Privacy ctx={ctx} />
    </>
  );
}
