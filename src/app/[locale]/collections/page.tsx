import { setRequestLocale } from 'next-intl/server';
import type { Metadata } from 'next';
import { CollectionsView } from '@/components/views/CollectionsView';
import { PageHeader } from '@/components/layout/PageHeader';
import { getPageCtx } from '@/lib/page-ctx';
import { getProductCards } from '@/lib/product-cards';
import { JsonLd } from '@/components/json-ld';
import { breadcrumbJsonLd, pageMetadata } from '@/lib/seo';
import { seoCopy } from '@/lib/seo-copy';
import { fmt } from '@/lib/messages';
import { activeProducts } from '@/lib/catalog';
import type { Locale } from '@/i18n/routing';

type Props = { params: Promise<{ locale: Locale }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const s = seoCopy[locale].collections;
  return pageMetadata({ locale, path: 'collections', title: s.title, description: s.description(activeProducts().length) });
}

export default async function CollectionsPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const ctx = getPageCtx(locale);
  const { t, links } = ctx;
  return (
    <>
      <JsonLd data={breadcrumbJsonLd([{ label: t.crumbs.home, href: links.home }, { label: t.nav.collections }], links.collections)} />
      <PageHeader t={t} crumbs={[{ label: t.crumbs.home, href: links.home }, { label: t.nav.collections }]} pageHead={{ title: t.collections.title, intro: `${t.collections.intro} ${fmt(t.collections.total, { n: activeProducts().length })}` }} />
      <CollectionsView allCats={ctx.allCats} products={getProductCards(locale)} />
    </>
  );
}
