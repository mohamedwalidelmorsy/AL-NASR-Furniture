import type { Locale } from '@/i18n/routing';

/**
 * Search-result copy (<title> / meta description only). Visible page text is unchanged and lives in messages/*.json.
 * Wording follows the site's own business description: an Egyptian furniture supplier and exporter that coordinates
 * production through a manufacturing network in Egypt. It does not claim an own factory, certifications, capacity,
 * prices or export statistics. Brand suffix "— AL NASR FURNITURE" / "— النصر للأثاث" is added by pageMetadata().
 */
export const seoCopy: Record<Locale, {
  home: { title: string; description: string };
  collections: { title: string; description: (count: number) => string };
  category: { title: (name: string) => string; description: (name: string, count: number) => string };
}> = {
  en: {
    home: {
      title: 'Egyptian Furniture Supplier & Exporter',
      description: 'Wholesale Egyptian furniture for importers, distributors and showrooms: bedroom sets, kids’ rooms, sofas and dining — produced and exported from Egypt.',
    },
    collections: {
      title: 'Wholesale Furniture Collections',
      description: (n) => `Browse ${n} Egyptian furniture designs: bedroom sets, kids’ rooms, dressing rooms, sofas, china cabinets and dining. Request a wholesale quote.`,
    },
    category: {
      title: (name) => `Wholesale ${name} from Egypt`,
      description: (name, n) => `${name}: ${n} designs from Egypt for importers, wholesalers and furniture showrooms. Request a quotation with sizes, finishes and export packing.`,
    },
  },
  ar: {
    home: {
      title: 'مورد ومصدّر الأثاث المصري بالجملة',
      description: 'أثاث مصري بالجملة للمستوردين والموزعين ومعارض الأثاث: غرف نوم وغرف أطفال وكنب وأطقم سفرة — يُصنَّع ويُصدَّر من مصر.',
    },
    collections: {
      title: 'مجموعات الأثاث المصري بالجملة',
      description: () => 'تصفّح تصميمات الأثاث المصري حسب الفئة — غرف النوم وغرف الأطفال وغرف الملابس والكنب وخزائن العرض وغرف السفرة — واطلب عرض سعر بالجملة.',
    },
    category: {
      title: (name) => `${name} بالجملة من مصر`,
      description: (name) => `تصميمات ${name} من مصر للمستوردين وتجار الجملة ومعارض الأثاث. اطلب عرض سعر يشمل المقاسات والتشطيبات وتغليف التصدير.`,
    },
  },
};
