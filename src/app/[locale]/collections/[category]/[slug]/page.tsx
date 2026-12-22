import { notFound } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import type { Metadata } from 'next';
import { DetailView, type DetailProduct } from '@/components/views/DetailView';
import { JsonLd } from '@/components/json-ld';
import { allProducts, categoryById, dimensionProfileOf, unitKindOf, galleryFor, loc, productBySlug, relatedProducts, styles } from '@/lib/catalog';
import { ArchivedProductView } from '@/components/pages/ArchivedProductView';
import { buildDimensions } from '@/lib/dimensions';
import { allMessages } from '@/lib/messages';
import { locales, type Locale } from '@/i18n/routing';
import { href } from '@/lib/links';
import { modelNumber } from '@/lib/model-number';
import { getPageCtx } from '@/lib/page-ctx';
import { toProductCard } from '@/lib/product-cards';
import { breadcrumbJsonLd, pageMetadata, productJsonLd } from '@/lib/seo';

type Props = { params: Promise<{ locale: Locale; category: string; slug: string }> };

export const dynamicParams = false;
export const generateStaticParams = () =>
  locales.flatMap((locale) => allProducts().filter((p) => p.status !== 'draft' && p.status !== 'merged').flatMap((p) => { const c = categoryById(p.categoryId); return c ? [{ locale, category: c.slug, slug: p.slug }] : []; }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, category, slug } = await params;
  const p = productBySlug(category, slug);
  if (!p) return {};
  const cover = galleryFor(p, locale)[0];
  const name = loc(p.name, locale);
  const image = cover ? { path: cover.full, width: cover.width, height: cover.height, alt: `${name} (${modelNumber(p)})` } : undefined;
  return pageMetadata({ locale, path: `collections/${category}/${slug}`, title: `${name} (${modelNumber(p)})`, description: loc(p.description, locale), noindex: p.status === 'archived', image });
}

export default async function ProductPage({ params }: Props) {
  const { locale, category, slug } = await params;
  setRequestLocale(locale);
  const p = productBySlug(category, slug);
  const cat = p && categoryById(p.categoryId);
  if (!p || !cat) notFound();
  const { t, links } = getPageCtx(locale);
  const catHref = href(locale, `collections/${cat.slug}`);
  if (p.status === 'archived') {
    return <ArchivedProductView ctx={getPageCtx(locale)} code={modelNumber(p)} catName={loc(cat.name, locale)} catHref={catHref} />;
  }
  const crumbs = [
    { label: t.crumbs.home, href: links.home },
    { label: t.nav.collections, href: links.collections },
    { label: loc(cat.name, locale), href: catHref },
    { label: loc(p.name, locale) },
  ];
  const product: DetailProduct = {
    id: p.id, name: loc(p.name, locale), code: modelNumber(p), desc: loc(p.description, locale),
    style: p.style ? loc(styles[p.style], locale) : t.illustrative, unit: p.unit, unitKind: unitKindOf(p),
    catName: loc(cat.name, locale), catHref, imgAlt: `${loc(p.name, locale)} — ${t.illustrativeAlt}`,
    images: galleryFor(p, locale).map((i) => ({ full: i.full, card: i.card, width: i.width, height: i.height, label: i.alt ? loc(i.alt, locale) : undefined })),
    // Category reference sizes are deliberately not shown: only the customization note reaches the page.
    dimensions: (() => { const dp = dimensionProfileOf(p); if (!dp) return null; const v = buildDimensions(dp, allMessages[locale]); return { title: v.title, customization: v.customization, ctaLabel: v.ctaLabel }; })(),
    pieces: p.pieces.map((x) => ({ name: loc(x.name, locale), qty: x.qty, dims: x.dims })),
    materials: loc(p.materials, locale),
    colors: loc(p.colors, locale),
  };
  return (
    <>
      <JsonLd data={breadcrumbJsonLd(crumbs, href(locale, `collections/${cat.slug}/${p.slug}`))} />
      <JsonLd
        data={productJsonLd({
          name: product.name, description: product.desc, code: modelNumber(p), path: href(locale, `collections/${cat.slug}/${p.slug}`),
          images: product.images.map((i) => i.full), category: product.catName, material: product.materials || undefined,
        })}
      />
      <DetailView key={product.id} product={product} related={relatedProducts(p).map((x) => toProductCard(x, locale))} crumbs={crumbs} />
    </>
  );
}
