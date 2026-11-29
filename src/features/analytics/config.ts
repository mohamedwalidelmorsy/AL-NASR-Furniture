/**
 * GA4 configuration. Analytics is OFF unless NEXT_PUBLIC_GA_MEASUREMENT_ID holds a real-looking GA4 ID (G-XXXXXXX).
 * No placeholder or default ID exists in the code: without the env value nothing is rendered, loaded or sent.
 */
const raw = (process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID ?? '').trim();

export const GA_MEASUREMENT_ID: string | null = /^G-[A-Z0-9]{6,12}$/.test(raw) ? raw : null;
export const analyticsConfigured = GA_MEASUREMENT_ID !== null;

/** Visitor's analytics choice (basic consent mode: Google's script loads only after "accepted"). */
export const CONSENT_STORAGE_KEY = 'alnasr.consent.analytics.v1';
export type ConsentChoice = 'granted' | 'denied';
