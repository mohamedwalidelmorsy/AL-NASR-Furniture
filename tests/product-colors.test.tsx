import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { allMessages, pickClientMessages } from '@/lib/messages';
import { DetailView, type DetailProduct } from '@/components/views/DetailView';
import { ToastProvider } from '@/components/toast-provider';
import { InquiryProvider } from '@/features/inquiry/inquiry-provider';
import type { Locale } from '@/i18n/routing';

vi.mock('next/navigation', () => ({ usePathname: () => '/en/collections/bedrooms/x' }));
vi.mock('next/image', () => ({
  // eslint-disable-next-line @next/next/no-img-element
  default: ({ src, alt }: { src: string; alt: string }) => <img src={src} alt={alt} />,
}));

const base: DetailProduct = {
  id: 'pv-br-01', name: 'Test Set', code: 'PV-BR-01', desc: 'd', style: 'Illustrative design', unit: 'set', catName: 'Bedroom Sets', catHref: '/en/collections/bedrooms', imgAlt: 'alt',
  images: [{ full: '/img-1.webp', width: 100, height: 100 }], pieces: [], materials: 'Beech wood',
};

function view(product: DetailProduct, locale: Locale = 'en') {
  return render(
    <NextIntlClientProvider locale={locale} messages={pickClientMessages(allMessages[locale])}>
      <ToastProvider>
        <InquiryProvider validIds={['pv-br-01']}>
          <DetailView product={product} related={[]} crumbs={[{ label: 'Home', href: `/${locale}` }, { label: 'Test Set' }]} />
        </InquiryProvider>
      </ToastProvider>
    </NextIntlClientProvider>,
  );
}
afterEach(cleanup);

describe('available colours (catalog sheet field)', () => {
  it('renders the colours block with a localized heading when set', () => {
    view({ ...base, colors: 'Walnut, white' });
    expect(screen.getByRole('heading', { name: 'Available colours' })).toBeTruthy();
    expect(screen.getByTestId('colors-block').textContent).toContain('Walnut, white');
    cleanup();
    view({ ...base, colors: 'جوزي، أبيض' }, 'ar');
    expect(screen.getByRole('heading', { name: 'الألوان المتاحة' })).toBeTruthy();
  });
  it('renders nothing when the product has no colours (all current products)', () => {
    view(base);
    expect(screen.queryByTestId('colors-block')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Materials & finishes' })).toBeTruthy();
  });
});
