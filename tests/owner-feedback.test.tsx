import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import en from '../messages/en.json';
import ar from '../messages/ar.json';
import modelNumbers from '@/data/catalog/model-numbers.json';
import downloads from '@/data/downloads.json';
import { allProducts } from '@/lib/catalog';
import { modelNumber } from '@/lib/model-number';
import { composeRequestText, mailtoHref, MAILTO_MAX } from '@/features/rfq/compose';
import { buildRfqPayload } from '@/features/rfq/payload';
import { emptyRfqForm, rfqPayloadSchema } from '@/features/rfq/schema';
import { getProductCards } from '@/lib/product-cards';
import { pickClientMessages } from '@/lib/messages';
import { siteConfig } from '@/lib/site-config';

const ROOT = path.resolve(import.meta.dirname, '..');

describe('wording agreed with the owner (2026-12)', () => {
  it.each([['en', en], ['ar', ar]] as const)('%s copy has no placeholder, partner, GCC-focus or founding-year wording', (_, m) => {
    const text = JSON.stringify(m);
    expect(text).not.toMatch(/provisional|logo pending|pending legal|PENDING|initial focus|manufacturing partner|2014|شعار نصي مؤقت|قيد المراجعة|قيد التأكيد|مع تركيز مبدئي|مع شركائنا|Import & Export/);
  });
  it('client message payload carries no "pending" keys into the page source', () => {
    expect(JSON.stringify(pickClientMessages(en))).not.toMatch(/\bpending\b|Pending|[Pp]rovisional/);
  });
  it('legal name, registers and addresses are the owner-supplied values; no tax number is published', () => {
    expect(siteConfig.legalEntity.en).toBe('Al Nasr Establishment for Import and Export');
    expect(siteConfig.registration).toEqual({ commercial: '26679', exporters: '600007174' });
    expect(JSON.stringify({ siteConfig, en, ar })).not.toMatch(/467532273|465732273/);
  });
});

describe('public model numbers', () => {
  it('every mapping points at a real product and public numbers stay unique', () => {
    for (const id of Object.keys(modelNumbers)) expect(allProducts().map((p) => p.id), id).toContain(id);
    const shown = allProducts().map(modelNumber);
    expect(new Set(shown).size).toBe(shown.length);
  });
  it('maps only confirmed pairs; other products keep their code; internal codes are untouched', () => {
    const br5 = allProducts().find((p) => p.id === 'pv-br-05')!;
    expect(modelNumber(br5)).toBe('AN-BR-002');
    expect(br5.code).toBe('PV-BR-05');
    expect(modelNumber({ id: 'pv-br-01', code: 'PV-BR-01' })).toBe('PV-BR-01');
  });
  it('search matches both the public number and the internal code', () => {
    const card = getProductCards('en').find((c) => c.id === 'pv-br-05')!;
    expect(card.code).toBe('AN-BR-002');
    expect(card.search).toContain('an-br-002');
    expect(card.search).toContain('pv-br-05');
  });
});

describe('downloads', () => {
  it('lists only files that exist under public/', () => {
    for (const d of downloads as { file: string; label: { en: string; ar: string } }[]) {
      expect(fs.existsSync(path.join(ROOT, 'public', d.file)), d.file).toBe(true);
      expect(d.label.en && d.label.ar).toBeTruthy();
    }
  });
  it('icons referenced by the layout exist', () => {
    for (const f of ['favicon.ico', 'apple-touch-icon.png', 'icon-192.png', 'brand/monogram.png']) expect(fs.existsSync(path.join(ROOT, 'public', f)), f).toBe(true);
  });
});

const form = { ...emptyRfqForm(), name: 'Test Buyer', country: 'SA', email: 'buyer@example.com', message: 'Two containers, please.', consent: true, shipTerm: 'FCA' as const };
const payload = buildRfqPayload(form, [{ id: 'pv-br-05', qty: 3, note: 'walnut' }], 'en', 'https://example.test/en/contact');

describe('request prepared for WhatsApp / e-mail', () => {
  it('the new delivery terms are accepted by the server schema', () => {
    for (const t of ['FCA', 'CPT', 'CIP']) expect(rfqPayloadSchema.safeParse({ ...payload, trade_preferences: { ...payload.trade_preferences, delivery_term: t } }).success, t).toBe(true);
  });
  it('contains what the buyer typed, with the public model number', () => {
    const text = composeRequestText(payload, en, 'en', getProductCards('en'));
    for (const s of ['Test Buyer', 'Saudi Arabia', 'buyer@example.com', 'AN-BR-002', '3 bedroom sets', 'walnut', 'FCA', 'Two containers, please.']) expect(text).toContain(s);
    expect(text).not.toMatch(/undefined|null|received/i);
  });
  it('falls back to a short e-mail body when the link would be too long', () => {
    expect(mailtoHref('a@b.co', 's', 'short', 'paste').truncated).toBe(false);
    const long = mailtoHref('a@b.co', 's', 'ط'.repeat(1000), 'paste');
    expect(long.truncated).toBe(true);
    expect(long.href.length).toBeLessThanOrEqual(MAILTO_MAX);
  });
});

describe('contact form while online submission is off', () => {
  beforeEach(() => { localStorage.clear(); vi.resetModules(); });
  afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it('stays usable: prepares a message, sends nothing to the server and never claims it was received', async () => {
    vi.stubEnv('NEXT_PUBLIC_RFQ_ENABLED', 'false');
    vi.stubEnv('NEXT_PUBLIC_WHATSAPP_NUMBER', '201070051752');
    vi.stubEnv('NEXT_PUBLIC_EXPORT_EMAIL', 'export@alnasrfurniture.com');
    vi.doMock('next/navigation', () => ({ usePathname: () => '/en/contact', useSearchParams: () => new URLSearchParams() }));
    const fetchSpy = vi.fn(); vi.stubGlobal('fetch', fetchSpy);
    const open = vi.spyOn(window, 'open').mockReturnValue(null);

    const [{ ContactView }, { NextIntlClientProvider }, { ToastProvider }, { InquiryProvider }] = await Promise.all([
      import('@/components/views/ContactView'), import('next-intl'), import('@/components/toast-provider'), import('@/features/inquiry/inquiry-provider'),
    ]);
    render(
      <NextIntlClientProvider locale="en" messages={pickClientMessages(en)}>
        <ToastProvider><InquiryProvider validIds={[]}><ContactView products={[]} /></InquiryProvider></ToastProvider>
      </NextIntlClientProvider>,
    );
    const send = screen.getByRole('button', { name: 'Send via WhatsApp' });
    expect(send).toBeEnabled();
    fireEvent.change(screen.getByLabelText(/^Full name/), { target: { value: 'Test Buyer' } });
    fireEvent.change(document.getElementById('f-country')!, { target: { value: 'SA' } });
    fireEvent.change(document.getElementById('f-email')!, { target: { value: 'buyer@example.com' } });
    fireEvent.change(document.getElementById('f-message')!, { target: { value: 'Two containers.' } });
    fireEvent.click(document.getElementById('f-consent')!);
    fireEvent.click(send);

    await waitFor(() => expect(screen.getByTestId('rfq-ready')).toBeInTheDocument());
    expect(screen.getByTestId('rfq-ready')).toHaveTextContent('It has not been sent yet');
    expect(screen.queryByText('Request received')).toBeNull();
    expect(screen.getByRole('link', { name: 'Open WhatsApp' }).getAttribute('href')).toContain('https://wa.me/201070051752?text=');
    expect(screen.getByRole('link', { name: 'Open email app' }).getAttribute('href')).toContain('mailto:export@alnasrfurniture.com?subject=');
    expect(open).toHaveBeenCalledTimes(1);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
