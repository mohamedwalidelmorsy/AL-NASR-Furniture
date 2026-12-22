import countries from '@/data/countries.json';
import { type Messages } from '@/lib/messages';
import { unitLabel } from '@/lib/unit-label';
import type { ProductCard } from '@/lib/product-cards';
import type { Locale } from '@/i18n/routing';
import type { RfqPayload } from './schema';

/** Longest mailto: link we hand to an e-mail app; some clients truncate or ignore longer ones. */
export const MAILTO_MAX = 1800;

/**
 * Plain-text version of a quote request, for the buyer to send from their own WhatsApp or e-mail app while online
 * submission is switched off. Written in the buyer's language; only filled fields are included.
 */
export function composeRequestText(p: RfqPayload, t: Pick<Messages, 'form' | 'card' | 'detail' | 'contactInfo'>, lang: Locale, products: ProductCard[]): string {
  const f = t.form;
  const label = (list: { v: string; l: string }[], v: string | null) => (v ? (list.find((o) => o.v === v)?.l ?? v) : null);
  const line = (k: string, v: string | null | undefined) => (v ? `${k}: ${v}` : null);
  const c = p.contact;
  const items = p.items.map((i) => {
    const card = products.find((x) => x.id === i.collection_id);
    const name = card ? `${card.name} (${t.card.ref} ${card.code})` : i.code;
    const qty = `${i.quantity} ${unitLabel(t.detail, card?.unitKind ?? 'bedroom-set', i.quantity)}`;
    return `• ${name} — ${qty}${i.notes ? ` — ${i.notes}` : ''}`;
  });
  return [
    f.compose.intro,
    '',
    line(f.name, c.name),
    line(f.company, c.company),
    line(f.buyerType, label(f.buyerTypes, c.buyer_type)),
    line(f.country, countries.find((x) => x.code === p.destination_country)?.[lang]),
    line(f.email, c.email),
    line(t.contactInfo.phoneWa, c.phone),
    line(f.pref, f.prefs[c.preferred_method]),
    line(f.inquiryType, label(f.inquiryTypes, p.inquiry_type)),
    line(f.shipTerm, label(f.shipTerms, p.trade_preferences.delivery_term)),
    line(f.payTerm, label(f.payTerms, p.trade_preferences.payment_term)),
    line(f.destPort, p.trade_preferences.destination_port_city),
    items.length ? `\n${f.compose.items}:\n${items.join('\n')}` : null,
    p.message ? `\n${f.message}:\n${p.message}` : null,
  ].filter((x) => x !== null && x !== undefined).join('\n');
}

export function mailtoHref(to: string, subject: string, body: string, fallbackBody: string): { href: string; truncated: boolean } {
  const make = (b: string) => `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(b)}`;
  const full = make(body);
  return full.length <= MAILTO_MAX ? { href: full, truncated: false } : { href: make(fallbackBody), truncated: true };
}
