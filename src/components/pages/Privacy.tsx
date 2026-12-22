import { A } from '@/components/ui/A';
import { siteConfig } from '@/lib/site-config';
import type { PageCtx } from '@/lib/page-ctx';

/** Describes the data flow as built: the form section follows whether online submission is switched on. */
export function Privacy({ ctx }: { ctx: PageCtx }) {
  const { t, lang } = ctx;
  const sections = [siteConfig.rfqEnabled ? t.privacy.collectOnline : t.privacy.collectCompose, ...t.privacy.sections];
  return (
    <section style={{ padding: "clamp(40px,5vw,64px) 0 clamp(56px,8vw,96px)" }}>
      <div style={{ maxWidth: "720px", margin: "0 auto", padding: "0 clamp(20px,4vw,40px)", boxSizing: "content-box", display: "flex", flexDirection: "column", gap: "28px" }}>
        <p style={{ margin: "0", fontSize: "17px" }}>{t.privacy.intro}</p>
        {sections.map((s) => (
          <div key={s.title}>
            <h2 style={{ margin: "0 0 8px", fontSize: "20px", lineHeight: "1.45", fontWeight: "600" }}>{s.title}</h2>
            <p style={{ margin: "0", fontSize: "16px", color: "#4F4943" }}>{s.body}</p>
          </div>
        ))}
        <p style={{ margin: "0", paddingTop: "20px", borderTop: "1px solid #D8D2C9" }}>
          {siteConfig.email ? <>{t.privacy.contactLabel}: <A href={`mailto:${siteConfig.email}`} dir="ltr">{siteConfig.email}</A><br /></> : null}
          {siteConfig.addresses.hq[lang]}
        </p>
      </div>
    </section>
  );
}
