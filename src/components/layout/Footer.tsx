import { Fragment } from 'react';
import { A } from '@/components/ui/A';
import type { PageCtx } from '@/lib/page-ctx';
import { siteConfig } from '@/lib/site-config';
import { LangSwitch } from '@/components/lang-switch';
import { Logo } from '@/components/layout/Logo';
import { CompanyDetails } from '@/components/company-details';
import { Downloads } from '@/components/downloads';

export function Footer({ ctx }: { ctx: PageCtx }) {
  const { t, links, navItems, footerGuides, email, emailHref, emailReady, waGeneral, waNum, waReady, phones, exportEmail, exportEmailHref, exportEmailReady, website, year } = ctx;
  const ci = t.contactInfo;
  const dt = { color: "#CFC8BD", fontSize: "13px" };
  const pending = <span style={{ color: "#CFC8BD" }}>{t.footer.soon}</span>;
  return (
    <>
<footer style={{ background: "#252525", color: "#E9E4DC" }}>
  <div style={{ maxWidth: "1200px", margin: "0 auto", padding: "clamp(48px,6vw,80px) clamp(20px,4vw,40px) 32px", boxSizing: "content-box" }}>
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,200px),1fr))", gap: "40px 32px", paddingBottom: "48px", borderBottom: "1px solid #4A4540" }}>
      <div style={{ display: "flex", flexDirection: "column", gap: "20px", gridColumn: "span 1" }}>
        <div style={{ alignSelf: "flex-start" }}><Logo lang={ctx.lang} tone="light" large /></div>
        <p lang="ar" dir="rtl" style={{ margin: "0", fontFamily: "var(--font-plex-ar),sans-serif", fontSize: "16px", color: "#FAF9F6", alignSelf: "flex-start" }}>{siteConfig.brand.ar}</p>
        <p style={{ margin: "0", fontSize: "14px", color: "#CFC8BD", maxWidth: "36ch" }}>{t.footer.tagline}</p>
      </div>
      <nav aria-label={t.footer.explore}>
        <h2 style={{ margin: "0 0 16px", fontSize: "13px", fontWeight: "600", letterSpacing: ".14em", textTransform: "uppercase", color: "#A58B64" }}>{t.footer.explore}</h2>
        <ul style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexDirection: "column", gap: "4px" }}>
          {navItems.map((n, __i) => (<Fragment key={__i}><li><A href={n.href} style={{ display: "inline-flex", minHeight: "36px", alignItems: "center", color: "#E9E4DC", textDecoration: "none", fontSize: "15px" }} className="shg">{n.label}</A></li></Fragment>))}
          <li><A href={links.inquiry} style={{ display: "inline-flex", minHeight: "36px", alignItems: "center", color: "#E9E4DC", textDecoration: "none", fontSize: "15px" }} className="shg">{t.nav.inquiry}</A></li>
        </ul>
      </nav>
      <nav aria-label={t.footer.guides}>
        <h2 style={{ margin: "0 0 16px", fontSize: "13px", fontWeight: "600", letterSpacing: ".14em", textTransform: "uppercase", color: "#A58B64" }}>{t.footer.guides}</h2>
        <ul style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexDirection: "column", gap: "4px" }}>
          {footerGuides.map((g, __i) => (<Fragment key={__i}><li><A href={g.href} style={{ display: "inline-flex", minHeight: "36px", alignItems: "center", color: "#E9E4DC", textDecoration: "none", fontSize: "15px" }} className="shg">{g.label}</A></li></Fragment>))}
        </ul>
      </nav>
      <div>
        <h2 style={{ margin: "0 0 16px", fontSize: "13px", fontWeight: "600", letterSpacing: ".14em", textTransform: "uppercase", color: "#A58B64" }}>{t.footer.contact}</h2>
        <dl style={{ margin: "0", display: "flex", flexDirection: "column", gap: "14px", fontSize: "15px" }}>
          <div data-testid="footer-phones"><dt style={dt}>{ci.phoneWa}</dt>
            {phones.length > 0
              ? phones.map((ph) => (<dd key={ph.num} style={{ margin: "2px 0 0" }}><A href={ph.tel} dir="ltr" aria-label={ci.callAria.replace('{num}', ph.text)} style={{ color: "#FAF9F6" }}>{ph.text}</A> · <A href={ph.wa} target="_blank" rel="noopener noreferrer" aria-label={ci.waAria.replace('{num}', ph.text)} style={{ color: "#E9E4DC" }}>{ci.whatsapp}</A></dd>))
              : <dd style={{ margin: "2px 0 0" }}>{waReady ? <A href={waGeneral} target="_blank" rel="noopener noreferrer" dir="ltr" style={{ color: "#FAF9F6" }}>+{waNum}</A> : pending}</dd>}
          </div>
          <div><dt style={dt}>{ci.general}</dt><dd style={{ margin: "2px 0 0" }}>{emailReady ? <A href={emailHref} dir="ltr" style={{ color: "#FAF9F6" }}>{email}</A> : pending}</dd></div>
          <div><dt style={dt}>{ci.export}</dt><dd style={{ margin: "2px 0 0" }}>{exportEmailReady ? <A href={exportEmailHref} dir="ltr" style={{ color: "#FAF9F6" }}>{exportEmail}</A> : pending}</dd></div>
          <div><dt style={dt}>{ci.website}</dt><dd style={{ margin: "2px 0 0", color: "#FAF9F6" }}><span dir="ltr">{website}</span></dd></div>
        </dl>
      </div>
      <div>
        <h2 style={{ margin: "0 0 16px", fontSize: "13px", fontWeight: "600", letterSpacing: ".14em", textTransform: "uppercase", color: "#A58B64" }}>{t.footer.company}</h2>
        <div style={{ display: "flex", flexDirection: "column", gap: "12px", fontSize: "14px", color: "#CFC8BD" }}>
          <A href={links.privacy} style={{ color: "#E9E4DC", fontSize: "15px" }} className="shh">{t.footer.privacy}</A>
          <p style={{ margin: "0" }}>{t.footer.legal}</p>
          {ctx.lang === 'en' ? <p lang="ar" dir="rtl" style={{ margin: "0", alignSelf: "flex-start", fontFamily: "var(--font-plex-ar),sans-serif" }}>{siteConfig.legalEntity.ar}</p> : <p lang="en" dir="ltr" style={{ margin: "0", alignSelf: "flex-start" }}>{siteConfig.legalEntity.en}</p>}
          <CompanyDetails t={t} lang={ctx.lang} tone="light" />
          <Downloads t={t} lang={ctx.lang} tone="light" />
          <LangSwitch label={t.switchTo} style={{ alignSelf: "flex-start", display: "inline-flex", alignItems: "center", height: "40px", padding: "0 14px", border: "1px solid #4A4540", borderRadius: "6px", color: "#FAF9F6", textDecoration: "none", fontWeight: "600" }} className="shi" />
        </div>
      </div>
    </div>
    <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: "12px", paddingTop: "24px", fontSize: "13px", color: "#CFC8BD" }}>
      <span>© {year} {t.footer.rights}</span>
    </div>
  </div>
</footer>
    </>
  );
}
